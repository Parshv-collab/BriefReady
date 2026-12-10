import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import {
  analyzeInputSchema,
  clarificationsInputSchema,
  intakeContextSchema,
  patchBriefSchema,
  uuidParamSchema,
} from '../schemas/briefSchemas.js';
import {
  validateAndAssembleBrief,
  validateDeliverableSources,
} from '../validators/analysisValidator.js';
import {
  validateAndMergeClarificationResult,
  validateClarificationAnswers,
} from '../validators/clarificationValidator.js';
import { createRequireAuth } from '../auth/requireAuth.js';
import { computeDashboardMetrics } from '../utils/dashboardMetrics.js';
import { runDeveloperAnalysisWithGemini } from '../services/geminiInteractions.js';
import { SYSTEM_PROMPT } from '../services/nvidiaNim.js';

export function createBriefsRouter({
  repository,
  authService = null,
  analyzeWithAI,
  processClarificationsWithAI,
  knowledgeRepository = null,
  geminiClientProvider = null,
  useGeminiInteractions = false,
}) {
  const router = Router();

  const analyzeLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      error: 'RATE_LIMIT_EXCEEDED',
      message: 'Too many analysis requests. Please wait a minute and try again.',
    },
  });

  // Every brief/workspace route requires a verified Supabase Auth session.
  router.use(createRequireAuth({ authService }));

  // POST /api/analyze
  router.post('/analyze', analyzeLimiter, async (req, res, next) => {
    try {
      const parsedInput = analyzeInputSchema.safeParse(req.body);
      if (!parsedInput.success) {
        return res.status(400).json({
          error: 'INVALID_INPUT',
          message: 'Request validation failed.',
          details: parsedInput.error.flatten(),
        });
      }

      const normalizedContext = intakeContextSchema.parse(
        parsedInput.data.intakeContext ?? {}
      );

      let rawAiText;
      let developerInteractionId = null;
      let developerHistory = [];

      if (geminiClientProvider || useGeminiInteractions) {
        const geminiResult = await runDeveloperAnalysisWithGemini(
          {
            originalRequest: parsedInput.data.originalRequest,
            intakeContext: normalizedContext,
            knowledgeRepository,
          },
          {
            ...(geminiClientProvider ? { geminiClientProvider } : {}),
            systemPrompt: SYSTEM_PROMPT,
          }
        );
        rawAiText = geminiResult.rawText;
        developerInteractionId = geminiResult.developerInteractionId;
        developerHistory = geminiResult.developerHistoryEntry
          ? [geminiResult.developerHistoryEntry]
          : [];
      } else {
        rawAiText = await analyzeWithAI({
          originalRequest: parsedInput.data.originalRequest,
          intakeContext: normalizedContext,
        });
      }

      const assembledBrief = validateAndAssembleBrief({
        rawAiText,
        originalRequest: parsedInput.data.originalRequest,
        intakeContext: normalizedContext,
        clientLabel: parsedInput.data.clientLabel ?? null,
      });

      const saved = await repository.createBrief(
        {
          ...assembledBrief,
          developerInteractionId,
          developerHistory,
        },
        req.ownerId
      );
      return res.status(201).json(saved);
    } catch (error) {
      return next(error);
    }
  });

  // GET /api/dashboard (real workspace metrics, funnel, rejection insights, and pipeline)
  router.get('/dashboard', async (req, res, next) => {
    try {
      const { briefs, sessions } = await repository.getDashboardRecords(req.ownerId);
      return res.status(200).json(computeDashboardMetrics(briefs, sessions));
    } catch (error) {
      return next(error);
    }
  });

  // GET /api/briefs (workspace-scoped summary list)
  router.get('/briefs', async (req, res, next) => {
    try {
      const briefs = await repository.listBriefsByOwner(req.ownerId);
      return res.status(200).json({ briefs });
    } catch (error) {
      return next(error);
    }
  });

  // GET /api/briefs/:id
  router.get('/briefs/:id', async (req, res, next) => {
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

      return res.status(200).json(brief);
    } catch (error) {
      return next(error);
    }
  });

  // PATCH /api/briefs/:id (strictly editable brief fields & outcome notes only)
  router.patch('/briefs/:id', async (req, res, next) => {
    try {
      const idCheck = uuidParamSchema.safeParse(req.params.id);
      if (!idCheck.success) {
        return res.status(400).json({
          error: 'INVALID_BRIEF_ID',
          message: 'Brief ID must be a valid UUID.',
        });
      }

      const patchCheck = patchBriefSchema.safeParse(req.body);
      if (!patchCheck.success) {
        return res.status(400).json({
          error: 'INVALID_PATCH_BODY',
          message: 'Invalid or disallowed fields in update payload.',
          details: patchCheck.error.flatten(),
        });
      }

      const existing = await repository.getBriefById(idCheck.data, req.ownerId);
      if (!existing) {
        return res.status(404).json({
          error: 'BRIEF_NOT_FOUND',
          message: 'Brief not found.',
        });
      }

      const patch = patchCheck.data;
      const expectedVersion = patch.expectedVersion ?? existing.version;
      if (patch.expectedVersion !== undefined && patch.expectedVersion !== existing.version) {
        return res.status(409).json({
          error: 'BRIEF_VERSION_CONFLICT',
          message: 'Brief was modified by another request. Please refresh and try again.',
        });
      }

      // R2-F1: enforce the invariant `rejectionReason !== null` implies
      // `outcomeStatus === 'rejected'`, and `outcomeStatus === 'rejected'`
      // requires a rejection reason (covers clearing the reason while the
      // outcome status is still "rejected").
      const outcomeStatusAfter =
        patch.outcomeStatus !== undefined ? patch.outcomeStatus : existing.outcomeStatus;
      const rejectionReasonAfter =
        patch.rejectionReason !== undefined ? patch.rejectionReason : existing.rejectionReason;
      if (
        outcomeStatusAfter === 'rejected' &&
        (rejectionReasonAfter === undefined || rejectionReasonAfter === null)
      ) {
        return res.status(400).json({
          error: 'INVALID_PATCH_BODY',
          message: 'A rejection reason is required when outcomeStatus is "rejected".',
        });
      }

      const existingManualEdits = existing.editableBrief?.manualEdits ?? {
        title: false,
        summary: false,
      };
      const nextManualEdits = {
        title: patch.title !== undefined ? true : existingManualEdits.title,
        summary: patch.summary !== undefined ? true : existingManualEdits.summary,
      };

      const nextEditableBrief = {
        ...existing.editableBrief,
        ...(patch.title !== undefined ? { title: patch.title } : {}),
        ...(patch.summary !== undefined ? { summary: patch.summary } : {}),
        manualEdits: nextManualEdits,
        ...(patch.clearPendingSuggestions ? { pendingSuggestions: null } : {}),
      };

      if (patch.deliverables !== undefined) {
        const latestInterview = repository.getLatestInterviewSessionByBriefId
          ? await repository.getLatestInterviewSessionByBriefId(idCheck.data)
          : null;
        // D-08: validate deliverable sources against every persisted interview
        // report for this brief (not only the latest session), so provenance
        // recorded in earlier sessions remains valid. Fabricated ids and ids
        // belonging to other briefs are still rejected.
        let interviewSessions = [];
        if (typeof repository.listInterviewSessionsByBriefId === 'function') {
          interviewSessions = await repository.listInterviewSessionsByBriefId(idCheck.data);
        } else if (latestInterview) {
          interviewSessions = [latestInterview];
        }
        const confirmedInterviewFacts = [];
        const aiRecommendationIds = [];
        const seenFactIds = new Set();
        const seenRecommendationIds = new Set();
        for (const s of interviewSessions) {
          for (const f of s?.report?.confirmedFromInterview ?? []) {
            if (!seenFactIds.has(f.id)) {
              seenFactIds.add(f.id);
              confirmedInterviewFacts.push(f);
            }
          }
          for (const rec of s?.report?.aiRecommendations ?? []) {
            if (!seenRecommendationIds.has(rec.id)) {
              seenRecommendationIds.add(rec.id);
              aiRecommendationIds.push(rec.id);
            }
          }
        }
        validateDeliverableSources(
          patch.deliverables,
          existing,
          confirmedInterviewFacts,
          aiRecommendationIds
        );
        nextEditableBrief.deliverables = patch.deliverables;
      }

      const outcomeUpdates = {};
      if (patch.outcomeStatus !== undefined) {
        outcomeUpdates.outcomeStatus = patch.outcomeStatus;
        if (patch.outcomeStatus === 'converted' || patch.outcomeStatus === null) {
          outcomeUpdates.rejectionReason = null;
          outcomeUpdates.rejectionNote = null;
        }
      }
      if (patch.rejectionReason !== undefined && patch.outcomeStatus !== 'converted') {
        outcomeUpdates.rejectionReason = patch.rejectionReason;
      }
      if (patch.rejectionNote !== undefined && patch.outcomeStatus !== 'converted') {
        outcomeUpdates.rejectionNote = patch.rejectionNote;
      }
      if (patch.briefReviewedAt !== undefined) {
        outcomeUpdates.briefReviewedAt = patch.briefReviewedAt;
      }

      const result = await repository.updateEditableBrief(
        idCheck.data,
        req.ownerId,
        expectedVersion,
        {
          editableBrief: nextEditableBrief,
          clientLabel: patch.clientLabel,
          outcomeNotes: patch.outcomeNotes,
          outcomeVerifiedAt: patch.outcomeVerifiedAt,
          ...outcomeUpdates,
          updatedAt: new Date().toISOString(),
        }
      );

      if (result.conflict || !result.brief) {
        return res.status(409).json({
          error: 'BRIEF_VERSION_CONFLICT',
          message: 'Brief was modified by another request. Please refresh and try again.',
        });
      }

      return res.status(200).json(result.brief);
    } catch (error) {
      return next(error);
    }
  });

  // POST /api/briefs/:id/clarifications (adaptive follow-up & clarified-information layer)
  router.post('/briefs/:id/clarifications', analyzeLimiter, async (req, res, next) => {
    try {
      const idCheck = uuidParamSchema.safeParse(req.params.id);
      if (!idCheck.success) {
        return res.status(400).json({
          error: 'INVALID_BRIEF_ID',
          message: 'Brief ID must be a valid UUID.',
        });
      }

      const inputCheck = clarificationsInputSchema.safeParse(req.body);
      if (!inputCheck.success) {
        return res.status(400).json({
          error: 'INVALID_CLARIFICATIONS_INPUT',
          message: 'Clarification answers validation failed.',
          details: inputCheck.error.flatten(),
        });
      }

      const existing = await repository.getBriefById(idCheck.data, req.ownerId);
      if (!existing) {
        return res.status(404).json({
          error: 'BRIEF_NOT_FOUND',
          message: 'Brief not found.',
        });
      }

      if (
        inputCheck.data.expectedVersion !== undefined &&
        inputCheck.data.expectedVersion !== existing.version
      ) {
        return res.status(409).json({
          error: 'BRIEF_VERSION_CONFLICT',
          message: 'Brief was modified by another request. Please refresh and try again.',
        });
      }

      const expectedVersion = inputCheck.data.expectedVersion ?? existing.version;

      const newAnswers = validateClarificationAnswers({
        answers: inputCheck.data.answers,
        existingBrief: existing,
      });

      const rawAiText = await processClarificationsWithAI({
        originalRequest: existing.originalRequest,
        intakeContext: existing.intakeContext,
        findings: existing.findings,
        clarificationQuestions: existing.clarificationQuestions,
        existingFollowUpQuestions: existing.followUpQuestions ?? [],
        existingClarifiedFacts: existing.clarifiedFacts ?? [],
        newAnswers,
      });

      const mergedUpdate = validateAndMergeClarificationResult({
        rawAiText,
        newAnswers,
        existingBrief: existing,
      });

      const result = await repository.saveClarificationUpdate(
        idCheck.data,
        req.ownerId,
        expectedVersion,
        mergedUpdate
      );

      if (result.conflict || !result.brief) {
        return res.status(409).json({
          error: 'BRIEF_VERSION_CONFLICT',
          message: 'Brief was modified while processing clarifications. Please refresh and try again.',
        });
      }

      return res.status(200).json(result.brief);
    } catch (error) {
      return next(error);
    }
  });

  return router;
}
