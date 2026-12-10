import crypto from 'node:crypto';
import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { uuidParamSchema } from '../schemas/briefSchemas.js';
import {
  createInterviewInputSchema,
  interviewAnswerInputSchema,
  interviewSuggestionActionSchema,
} from '../schemas/interviewSchemas.js';
import {
  generateInterviewToken,
  hashInterviewToken,
  isValidInterviewToken,
} from '../utils/interviewToken.js';
import { createRequireAuth } from '../auth/requireAuth.js';
import {
  validateAndAdvanceInterviewTurn,
  validateAndBuildFirstQuestion,
} from '../validators/interviewValidator.js';
import {
  continueClientInterviewWithGemini,
  ensureClientInteractionOnOpen,
  startInterviewWithGemini,
} from '../services/geminiInteractions.js';
import {
  INTERVIEW_START_PROMPT,
  INTERVIEW_TURN_PROMPT,
} from '../services/nvidiaNim.js';

export function formatPublicInterviewView(session, projectTitle) {
  const isFinished =
    session.status === 'completed' || session.status === 'needs_freelancer_review';

  return {
    status: session.status,
    projectTitle,
    currentQuestion: session.currentQuestion,
    conversationHistory: (session.turns ?? []).map((t) => ({
      id: t.id,
      question: t.question,
      answer: t.answer,
    })),
    turnNumber: session.currentQuestion?.turnNumber ?? (session.turns?.length ?? 0),
    turnsCompleted: session.turns?.length ?? 0,
    maxTurns: session.maxTurns ?? 12,
    version: session.version,
    expiresAt: session.expiresAt,
    completedAt: session.completedAt ?? null,
    ...(isFinished
      ? {
          clientSummary: {
            confirmedPoints: (session.report?.confirmedFromInterview ?? []).map(
              (f) => f.statement
            ),
          },
        }
      : {}),
  };
}

function checkSessionAvailability(session, { allowFinished = false } = {}) {
  if (!session) {
    return { status: 404, error: 'INTERVIEW_NOT_FOUND', message: 'Interview link not found.' };
  }
  if (session.status === 'closed') {
    return {
      status: 410,
      error: 'INTERVIEW_REVOKED',
      message: 'This interview link has been revoked by the project owner.',
    };
  }
  if (new Date(session.expiresAt).getTime() <= Date.now()) {
    return {
      status: 410,
      error: 'INTERVIEW_EXPIRED',
      message: 'This interview link has expired.',
    };
  }
  if (
    !allowFinished &&
    (session.status === 'completed' || session.status === 'needs_freelancer_review')
  ) {
    return {
      status: 409,
      error: 'INTERVIEW_ALREADY_FINISHED',
      message: 'This interview has already concluded.',
    };
  }
  return null;
}

export function createInterviewRouter({
  repository,
  authService = null,
  knowledgeRepository = null,
  geminiClientProvider = null,
  useGeminiInteractions = false,
  startInterviewWithAI,
  evaluateInterviewTurnWithAI,
}) {
  const router = Router();

  const publicReadLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: 'RATE_LIMIT_EXCEEDED',
      message: 'Too many requests. Please wait a moment.',
    },
  });

  const publicAnswerLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: 'RATE_LIMIT_EXCEEDED',
      message: 'Too many answers submitted. Please wait a minute.',
    },
  });

  // Freelancer-only routes: verified Supabase Auth session required.
  const requireAuth = createRequireAuth({ authService });

  // Freelancer: Create (or regenerate) a private client interview link
  router.post('/briefs/:id/interview', requireAuth, async (req, res, next) => {
    try {
      const idCheck = uuidParamSchema.safeParse(req.params.id);
      if (!idCheck.success) {
        return res.status(400).json({
          error: 'INVALID_BRIEF_ID',
          message: 'Brief ID must be a valid UUID.',
        });
      }

      const bodyCheck = createInterviewInputSchema.safeParse(req.body ?? {});
      if (!bodyCheck.success) {
        return res.status(400).json({
          error: 'INVALID_INTERVIEW_INPUT',
          message: 'Invalid interview creation parameters.',
          details: bodyCheck.error.flatten(),
        });
      }

      const brief = await repository.getBriefById(idCheck.data, req.ownerId);
      if (!brief) {
        return res.status(404).json({
          error: 'BRIEF_NOT_FOUND',
          message: 'Brief not found.',
        });
      }

      // R2-F2: `regenerate: false` reuses an existing open session for the brief
      // without closing it or creating a replacement. If no open session exists,
      // a new session is created (legacy behaviour for omitted `regenerate`).
      const latestSession =
        typeof repository.getLatestInterviewSessionByBriefId === 'function'
          ? await repository.getLatestInterviewSessionByBriefId(brief.id)
          : null;
      const isOpenSession = (s) =>
        Boolean(s) &&
        (s.status === 'pending' || s.status === 'in_progress') &&
        new Date(s.expiresAt).getTime() > Date.now();
      if (bodyCheck.data.regenerate === false && isOpenSession(latestSession)) {
        return res.status(200).json({ session: latestSession });
      }

      const useGeminiForStart =
        Boolean(useGeminiInteractions) || (Boolean(geminiClientProvider) && !startInterviewWithAI);

      const rawAiText = useGeminiForStart
        ? await startInterviewWithGemini(
            {
              originalRequest: brief.originalRequest,
              intakeContext: brief.intakeContext,
              findings: brief.findings,
              clarificationQuestions: brief.clarificationQuestions ?? [],
              knowledgeRepository,
            },
            {
              ...(geminiClientProvider ? { geminiClientProvider } : {}),
              interviewStartPrompt: INTERVIEW_START_PROMPT,
            }
          )
        : await startInterviewWithAI({
            originalRequest: brief.originalRequest,
            intakeContext: brief.intakeContext,
            findings: brief.findings,
            clarificationQuestions: brief.clarificationQuestions ?? [],
          });

      const firstQuestion = validateAndBuildFirstQuestion(rawAiText);

      // Revoke any prior open interview sessions for this brief
      await repository.closeOpenInterviewSessions(brief.id);

      const rawToken = generateInterviewToken();
      const tokenHash = hashInterviewToken(rawToken);
      const now = new Date();
      const expiresInDays = bodyCheck.data.expiresInDays ?? 14;
      const expiresAt = new Date(
        now.getTime() + expiresInDays * 24 * 60 * 60 * 1000
      ).toISOString();

      const session = await repository.createInterviewSession(
        {
          id: crypto.randomUUID(),
          briefId: brief.id,
          status: 'pending',
          currentQuestion: firstQuestion,
          turns: [],
          report: null,
          version: 1,
          maxTurns: 25,
          expiresAt,
          startedAt: null,
          completedAt: null,
          createdAt: now.toISOString(),
          updatedAt: now.toISOString(),
        },
        tokenHash
      );

      return res.status(201).json({
        interviewUrl: `/interview/${rawToken}`,
        session,
      });
    } catch (error) {
      return next(error);
    }
  });

  // Freelancer: Monitor interview status, turns, and pending report
  router.get('/briefs/:id/interview', requireAuth, async (req, res, next) => {
    try {
      const idCheck = uuidParamSchema.safeParse(req.params.id);
      if (!idCheck.success) {
        return res.status(400).json({
          error: 'INVALID_BRIEF_ID',
          message: 'Brief ID must be a valid UUID.',
        });
      }

      const brief = await repository.getBriefById(idCheck.data, req.ownerId);
      if (!brief) {
        return res.status(404).json({
          error: 'BRIEF_NOT_FOUND',
          message: 'Brief not found.',
        });
      }

      const session = await repository.getLatestInterviewSessionByBriefId(brief.id);
      if (!session) {
        return res.status(404).json({
          error: 'INTERVIEW_NOT_FOUND',
          message: 'No interview session exists for this brief.',
        });
      }

      return res.status(200).json({ session });
    } catch (error) {
      return next(error);
    }
  });

  // Freelancer: Persist rejection of a pending interview suggestion
  router.patch('/briefs/:id/interview', requireAuth, async (req, res, next) => {
    try {
      const idCheck = uuidParamSchema.safeParse(req.params.id);
      if (!idCheck.success) {
        return res.status(400).json({
          error: 'INVALID_BRIEF_ID',
          message: 'Brief ID must be a valid UUID.',
        });
      }

      const bodyCheck = interviewSuggestionActionSchema.safeParse(req.body);
      if (!bodyCheck.success) {
        return res.status(400).json({
          error: 'INVALID_SUGGESTION_ACTION',
          message: 'Invalid suggestion rejection payload.',
          details: bodyCheck.error.flatten(),
        });
      }

      const brief = await repository.getBriefById(idCheck.data, req.ownerId);
      if (!brief) {
        return res.status(404).json({
          error: 'BRIEF_NOT_FOUND',
          message: 'Brief not found.',
        });
      }

      const session = await repository.getLatestInterviewSessionByBriefId(brief.id);
      if (!session || !session.report) {
        return res.status(404).json({
          error: 'INTERVIEW_NOT_FOUND',
          message: 'No interview report exists for this brief.',
        });
      }

      // R2-F3: only accept keys that correspond to genuine pending suggestions
      // in the latest interview report.
      const validKeys = new Set();
      if (session.report.pendingBriefSuggestions?.title) {
        validKeys.add('suggestion-title');
      }
      if (session.report.pendingBriefSuggestions?.summary) {
        validKeys.add('suggestion-summary');
      }
      for (const d of session.report.pendingBriefSuggestions?.deliverables ?? []) {
        validKeys.add(`deliv-${d.id}`);
      }
      for (const rec of session.report.aiRecommendations ?? []) {
        validKeys.add(`rec-${rec.id}`);
      }
      if (!validKeys.has(bodyCheck.data.rejectedKey)) {
        return res.status(400).json({
          error: 'INVALID_SUGGESTION_KEY',
          message: 'Rejected key does not match any pending suggestion.',
        });
      }

      const existingKeys = new Set(session.report.rejectedSuggestionKeys ?? []);
      existingKeys.add(bodyCheck.data.rejectedKey);

      const updatedReport = {
        ...session.report,
        rejectedSuggestionKeys: Array.from(existingKeys),
      };

      const result = await repository.updateInterviewReport(
        session.id,
        session.version,
        updatedReport
      );

      if (result.conflict || !result.session) {
        return res.status(409).json({
          error: 'INTERVIEW_VERSION_CONFLICT',
          message: 'Interview report was updated concurrently. Please refresh.',
        });
      }

      return res.status(200).json({ session: result.session });
    } catch (error) {
      return next(error);
    }
  });

  // Client (Public Token): Load current interview question
  router.get('/interview/:token', publicReadLimiter, async (req, res, next) => {
    try {
      const token = req.params.token;
      if (!isValidInterviewToken(token)) {
        return res.status(400).json({
          error: 'INVALID_INTERVIEW_TOKEN',
          message: 'Interview link token is invalid.',
        });
      }

      const tokenHash = hashInterviewToken(token);
      let session = await repository.getInterviewSessionByTokenHash(tokenHash);
      const unavailable = checkSessionAvailability(session, { allowFinished: true });
      if (unavailable) {
        return res.status(unavailable.status).json({
          error: unavailable.error,
          message: unavailable.message,
        });
      }

      const ctx = await repository.getPublicBriefContext(session.briefId);
      if (!ctx) {
        return res.status(404).json({
          error: 'INTERVIEW_NOT_FOUND',
          message: 'Interview context not found.',
        });
      }

      if (!session.firstOpenedAt && repository.markInterviewOpened) {
        const nowIso = new Date().toISOString();
        await repository.markInterviewOpened(session.id, nowIso);
        session.firstOpenedAt = nowIso;
      }

      if ((geminiClientProvider || useGeminiInteractions) && !session.clientInteractionId) {
        session = await ensureClientInteractionOnOpen({
          session,
          briefContext: ctx,
          repository,
          knowledgeRepository,
          ...(geminiClientProvider ? { geminiClientProvider } : {}),
          interviewStartPrompt: INTERVIEW_START_PROMPT,
        });
      }

      return res.status(200).json(formatPublicInterviewView(session, ctx.projectTitle));
    } catch (error) {
      return next(error);
    }
  });

  // Client (Public Token): Submit answer and advance adaptive interview
  router.post('/interview/:token/answer', publicAnswerLimiter, async (req, res, next) => {
    try {
      const token = req.params.token;
      if (!isValidInterviewToken(token)) {
        return res.status(400).json({
          error: 'INVALID_INTERVIEW_TOKEN',
          message: 'Interview link token is invalid.',
        });
      }

      const inputCheck = interviewAnswerInputSchema.safeParse(req.body);
      if (!inputCheck.success) {
        return res.status(400).json({
          error: 'INVALID_ANSWER_INPUT',
          message: 'Answer validation failed.',
          details: inputCheck.error.flatten(),
        });
      }

      const tokenHash = hashInterviewToken(token);
      let session = await repository.getInterviewSessionByTokenHash(tokenHash);
      const idempotencyKey =
        req.get('idempotency-key')?.trim() || inputCheck.data.idempotencyKey || null;

      // Idempotency replay protection (even if session already finished on the first try)
      if (
        session &&
        idempotencyKey &&
        session.lastSubmission?.idempotencyKey === idempotencyKey
      ) {
        return res.status(200).json(session.lastSubmission.response);
      }

      const unavailable = checkSessionAvailability(session, { allowFinished: false });
      if (unavailable) {
        return res.status(unavailable.status).json({
          error: unavailable.error,
          message: unavailable.message,
        });
      }

      if (inputCheck.data.expectedVersion !== session.version) {
        return res.status(409).json({
          error: 'INTERVIEW_VERSION_CONFLICT',
          message: 'This interview step was already updated. Please reload.',
        });
      }

      const ctx = await repository.getPublicBriefContext(session.briefId);
      if (!ctx) {
        return res.status(404).json({
          error: 'INTERVIEW_NOT_FOUND',
          message: 'Interview context not found.',
        });
      }

      let nextState;
      let geminiMeta = null;
      const runTurnEvaluation = async (activeSession) => {
        if (geminiClientProvider || useGeminiInteractions) {
          const geminiRes = await continueClientInterviewWithGemini({
            session: activeSession,
            briefContext: ctx,
            answer: inputCheck.data.answer,
            turnPromptInstructions: INTERVIEW_TURN_PROMPT,
            knowledgeRepository,
            ...(geminiClientProvider ? { geminiClientProvider } : {}),
          });
          geminiMeta = geminiRes;
          return geminiRes.rawAiText;
        }
        return evaluateInterviewTurnWithAI({
          originalRequest: ctx.originalRequest,
          intakeContext: ctx.intakeContext,
          findings: ctx.findings,
          turns: activeSession.turns ?? [],
          currentQuestion: activeSession.currentQuestion,
          answer: inputCheck.data.answer,
          clarificationQuestions: ctx.clarificationQuestions ?? [],
        });
      };

      try {
        const rawAiText = await runTurnEvaluation(session);

        nextState = validateAndAdvanceInterviewTurn({
          rawAiText,
          session,
          answer: inputCheck.data.answer,
          idempotencyKey,
          strict: false,
          findings: ctx.findings,
          clarificationQuestions: ctx.clarificationQuestions ?? [],
          originalRequest: ctx.originalRequest,
        });
      } catch (firstErr) {
        if (firstErr?.name === 'ValidationGateError' && firstErr.code === 'AI_INCOMPLETE_SCHEMA') {
          const retrySession = geminiMeta
            ? {
                ...session,
                clientInteractionId: geminiMeta.nextInteractionId,
                handoverContext: geminiMeta.updatedHandover,
              }
            : session;
          const retryAiText = await runTurnEvaluation(retrySession);
          nextState = validateAndAdvanceInterviewTurn({
            rawAiText: retryAiText,
            session,
            answer: inputCheck.data.answer,
            idempotencyKey,
            strict: false,
            findings: ctx.findings,
            clarificationQuestions: ctx.clarificationQuestions ?? [],
            originalRequest: ctx.originalRequest,
          });
        } else {
          throw firstErr;
        }
      }

      const geminiFields = geminiMeta
        ? (() => {
            const nowIso = new Date().toISOString();
            const turnNum = session.currentQuestion?.turnNumber ?? (session.turns?.length ?? 0) + 1;
            const appendedMessages = [
              ...(session.conversationMessages || []),
              {
                role: 'user',
                content: inputCheck.data.answer,
                turnNumber: turnNum,
                timestamp: nowIso,
              },
              ...(nextState.currentQuestion
                ? [
                    {
                      role: 'assistant',
                      content: nextState.currentQuestion.question,
                      turnNumber: nextState.currentQuestion.turnNumber,
                      timestamp: nowIso,
                    },
                  ]
                : []),
            ];
            return {
              clientInteractionId: geminiMeta.nextInteractionId,
              handoverContext: geminiMeta.updatedHandover,
              conversationMessages: appendedMessages,
              interactionRecoveredCount:
                (session.interactionRecoveredCount ?? 0) + (geminiMeta.recovered ? 1 : 0),
            };
          })()
        : {};

      const responsePayload = formatPublicInterviewView(
        {
          ...session,
          ...nextState,
          ...geminiFields,
          version: session.version + 1,
        },
        ctx.projectTitle
      );

      const lastSubmission = idempotencyKey
        ? { idempotencyKey, response: responsePayload }
        : null;

      const updateResult = await repository.updateInterviewSession(
        session.id,
        session.version,
        {
          ...nextState,
          ...geminiFields,
          lastSubmission,
        }
      );

      if (updateResult.conflict || !updateResult.session) {
        return res.status(409).json({
          error: 'INTERVIEW_VERSION_CONFLICT',
          message: 'This interview step was already updated. Please reload.',
        });
      }

      return res.status(200).json(responsePayload);
    } catch (error) {
      return next(error);
    }
  });

  return router;
}
