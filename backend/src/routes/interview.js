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
import { requireWorkspaceToken } from '../utils/workspaceToken.js';
import {
  validateAndAdvanceInterviewTurn,
  validateAndBuildFirstQuestion,
} from '../validators/interviewValidator.js';

function formatPublicInterviewView(session, projectTitle) {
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

  // Freelancer: Create (or regenerate) a private client interview link
  router.post('/briefs/:id/interview', requireWorkspaceToken, async (req, res, next) => {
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

      const brief = await repository.getBriefById(idCheck.data, req.ownerTokenHash);
      if (!brief) {
        return res.status(404).json({
          error: 'BRIEF_NOT_FOUND',
          message: 'Brief not found.',
        });
      }

      const rawAiText = await startInterviewWithAI({
        originalRequest: brief.originalRequest,
        intakeContext: brief.intakeContext,
        findings: brief.findings,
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
  router.get('/briefs/:id/interview', requireWorkspaceToken, async (req, res, next) => {
    try {
      const idCheck = uuidParamSchema.safeParse(req.params.id);
      if (!idCheck.success) {
        return res.status(400).json({
          error: 'INVALID_BRIEF_ID',
          message: 'Brief ID must be a valid UUID.',
        });
      }

      const brief = await repository.getBriefById(idCheck.data, req.ownerTokenHash);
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
  router.patch('/briefs/:id/interview', requireWorkspaceToken, async (req, res, next) => {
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

      const brief = await repository.getBriefById(idCheck.data, req.ownerTokenHash);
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
      const session = await repository.getInterviewSessionByTokenHash(tokenHash);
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
      const session = await repository.getInterviewSessionByTokenHash(tokenHash);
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
      try {
        const rawAiText = await evaluateInterviewTurnWithAI({
          originalRequest: ctx.originalRequest,
          intakeContext: ctx.intakeContext,
          findings: ctx.findings,
          turns: session.turns ?? [],
          currentQuestion: session.currentQuestion,
          answer: inputCheck.data.answer,
        });

        nextState = validateAndAdvanceInterviewTurn({
          rawAiText,
          session,
          answer: inputCheck.data.answer,
          idempotencyKey,
          strict: false,
        });
      } catch (firstErr) {
        if (firstErr?.name === 'ValidationGateError' && firstErr.code === 'AI_INCOMPLETE_SCHEMA') {
          const retryAiText = await evaluateInterviewTurnWithAI({
            originalRequest: ctx.originalRequest,
            intakeContext: ctx.intakeContext,
            findings: ctx.findings,
            turns: session.turns ?? [],
            currentQuestion: session.currentQuestion,
            answer: inputCheck.data.answer,
          });
          nextState = validateAndAdvanceInterviewTurn({
            rawAiText: retryAiText,
            session,
            answer: inputCheck.data.answer,
            idempotencyKey,
            strict: false,
          });
        } else {
          throw firstErr;
        }
      }

      const responsePayload = formatPublicInterviewView(
        {
          ...session,
          ...nextState,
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
