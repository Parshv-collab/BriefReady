import { z } from 'zod';

export const INTAKE_CONTEXT_FIELDS = [
  'projectType',
  'budget',
  'deadline',
  'targetAudience',
  'mainObjective',
  'existingMaterials',
  'additionalNotes',
];

const nullableBoundedString = (max) =>
  z.string().trim().max(max).nullable().optional().transform((val) => {
    if (val === undefined) return undefined;
    if (val === null || val === '') return null;
    return val;
  });

export const intakeContextSchema = z
  .object({
    projectType: nullableBoundedString(200),
    budget: nullableBoundedString(200),
    deadline: nullableBoundedString(200),
    targetAudience: nullableBoundedString(300),
    mainObjective: nullableBoundedString(500),
    existingMaterials: nullableBoundedString(500),
    additionalNotes: nullableBoundedString(1000),
  })
  .strict();

export const analyzeInputSchema = z
  .object({
    originalRequest: z
      .string()
      .max(8000, 'originalRequest must not exceed 8000 characters')
      .refine((val) => val.trim().length >= 10, {
        message: 'originalRequest must contain at least 10 non-whitespace characters',
      }),
    intakeContext: intakeContextSchema.optional(),
    clientLabel: nullableBoundedString(120),
  })
  .strict();

export const aiAnalysisOutputSchema = z
  .object({
    findings: z
      .object({
        confirmed: z
          .array(
            z
              .object({
                statement: z.string().trim().min(3).max(400),
                sourceQuote: z.string().min(1).max(500).optional(),
                sourceClauseIndex: z.number().int().min(0).max(50).optional(),
              })
              .strict()
              .refine(
                (item) => Boolean(item.sourceQuote) || item.sourceClauseIndex !== undefined,
                { message: 'Either sourceQuote or sourceClauseIndex is required.' }
              )
          )
          .max(15),
        unclear: z
          .array(
            z
              .object({
                statement: z.string().trim().min(3).max(400),
                ambiguity: z.string().trim().min(3).max(400),
                sourceQuote: z.string().min(1).max(500).optional(),
                sourceClauseIndex: z.number().int().min(0).max(50).optional(),
              })
              .strict()
              .refine(
                (item) => Boolean(item.sourceQuote) || item.sourceClauseIndex !== undefined,
                { message: 'Either sourceQuote or sourceClauseIndex is required.' }
              )
          )
          .max(15),
        missing: z
          .array(
            z
              .object({
                topic: z.string().trim().min(2).max(200),
                reason: z.string().trim().min(3).max(400),
              })
              .strict()
          )
          .max(15),
      })
      .strict(),

    clarificationQuestions: z
      .array(
        z
          .object({
            priority: z.enum(['high', 'medium', 'low']),
            question: z.string().trim().min(5).max(400),
            rationale: z.string().trim().min(3).max(400),
            target: z.discriminatedUnion('kind', [
              z
                .object({
                  kind: z.literal('unclear'),
                  index: z.number().int().min(0),
                })
                .strict(),
              z
                .object({
                  kind: z.literal('missing'),
                  index: z.number().int().min(0),
                })
                .strict(),
              z
                .object({
                  kind: z.literal('context'),
                  field: z.enum([
                    'projectType',
                    'budget',
                    'deadline',
                    'targetAudience',
                    'mainObjective',
                    'existingMaterials',
                    'additionalNotes',
                  ]),
                })
                .strict(),
            ]),
          })
          .strict()
      )
      .max(12),

    editableBrief: z
      .object({
        title: z.string().trim().min(1).max(120),
        summary: z.string().trim().min(1).max(1000),
        deliverables: z
          .array(
            z
              .object({
                title: z.string().trim().min(2).max(200),
                sourceConfirmedIndex: z.number().int().min(0),
                notes: z.string().trim().max(500),
              })
              .strict()
          )
          .max(15),
      })
      .strict(),

    aiRecommendations: z
      .array(
        z
          .object({
            category: z.string().trim().min(2).max(100),
            recommendation: z.string().trim().min(5).max(500),
            rationale: z.string().trim().min(5).max(500),
          })
          .passthrough()
      )
      .max(15)
      .optional(),

    additionalInsights: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();

// Clarified-information layer schemas (separate from immutable initial findings)
export const clarificationAnswerSchema = z
  .object({
    id: z.string().min(1).max(64),
    questionId: z.string().min(1).max(64),
    answer: z.string().trim().min(1).max(1000),
    answeredAt: z.string().datetime(),
  })
  .strict();

export const clarifiedFactSchema = z
  .object({
    id: z.string().min(1).max(64),
    answerId: z.string().min(1).max(64),
    statement: z.string().trim().min(3).max(400),
    status: z.enum(['confirmed', 'unclear']),
    ambiguity: z.string().trim().min(3).max(400).optional(),
  })
  .strict();

export const deliverableUpdateSchema = z
  .object({
    id: z.string().min(1).max(64),
    title: z.string().trim().min(2).max(200),
    requirementStatus: z.literal('confirmed'),
    completionStatus: z.enum(['not_started', 'in_progress', 'completed']),
    // D-08: freelancer approval of an AI recommendation is its own provenance type.
    // It is validated against the persisted interview recommendations, never treated
    // as a client-confirmed fact.
    sourceType: z.enum(['original_request', 'client_clarification', 'ai_recommendation']),
    sourceId: z.string().min(1).max(64),
    notes: z.string().trim().max(500),
  })
  .strict();

export const REJECTION_REASONS = [
  'budget_disagreement',
  'timeline_disagreement',
  'chose_another_provider',
  'requirements_unsuitable',
  'stopped_responding',
  'other',
];

export const patchBriefSchema = z
  .object({
    expectedVersion: z.number().int().min(1).optional(),
    title: z.string().trim().min(1).max(120).optional(),
    summary: z.string().trim().min(1).max(1000).optional(),
    clearPendingSuggestions: z.boolean().optional(),
    deliverables: z.array(deliverableUpdateSchema).max(25).optional(),
    clientLabel: nullableBoundedString(120),
    outcomeNotes: nullableBoundedString(1000),
    outcomeVerifiedAt: z.string().datetime().nullable().optional(),
    outcomeStatus: z.enum(['converted', 'rejected']).nullable().optional(),
    rejectionReason: z.enum(REJECTION_REASONS).nullable().optional(),
    rejectionNote: nullableBoundedString(500),
    briefReviewedAt: z.string().datetime().nullable().optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.title !== undefined ||
      data.summary !== undefined ||
      data.clearPendingSuggestions !== undefined ||
      data.deliverables !== undefined ||
      data.clientLabel !== undefined ||
      data.outcomeNotes !== undefined ||
      data.outcomeVerifiedAt !== undefined ||
      data.outcomeStatus !== undefined ||
      data.rejectionReason !== undefined ||
      data.rejectionNote !== undefined ||
      data.briefReviewedAt !== undefined,
    { message: 'At least one editable field must be provided.' }
  )
  .refine(
    (data) => data.outcomeStatus !== 'rejected' || Boolean(data.rejectionReason),
    { message: 'A rejection reason is required when marking a project as rejected.' }
  )
  .refine(
    (data) =>
      data.rejectionReason === undefined ||
      data.rejectionReason === null ||
      data.outcomeStatus === 'rejected',
    { message: 'A rejection reason can only be set when outcomeStatus is "rejected".' }
  );

export const uuidParamSchema = z.string().uuid();

export const clarificationsInputSchema = z
  .object({
    expectedVersion: z.number().int().min(1).optional(),
    answers: z
      .array(
        z
          .object({
            questionId: z.string().trim().min(1).max(64),
            answer: z.string().trim().min(1).max(1000),
          })
          .strict()
      )
      .min(1, 'At least one clarification answer is required.')
      .max(12, 'At most 12 answers may be submitted at once.'),
  })
  .strict();

export const aiClarificationOutputSchema = z
  .object({
    clarifiedFacts: z
      .array(
        z
          .object({
            answerIndex: z.number().int().min(0),
            statement: z.string().trim().min(3).max(400),
            status: z.enum(['confirmed', 'unclear']),
            ambiguity: z.string().trim().min(3).max(400).optional(),
          })
          .strict()
          .refine((fact) => fact.status !== 'unclear' || Boolean(fact.ambiguity), {
            message: 'Unclear clarified facts must include an ambiguity explanation.',
          })
      )
      .max(20),

    followUpQuestions: z
      .array(
        z
          .object({
            priority: z.enum(['high', 'medium', 'low']),
            question: z.string().trim().min(5).max(400),
            rationale: z.string().trim().min(3).max(400),
            basedOnAnswerIndex: z.number().int().min(0),
          })
          .strict()
      )
      .max(6),

    updatedBrief: z
      .object({
        title: z.string().trim().min(1).max(120),
        summary: z.string().trim().min(1).max(1000),
        newDeliverables: z
          .array(
            z
              .object({
                title: z.string().trim().min(2).max(200),
                sourceClarifiedFactIndex: z.number().int().min(0),
                notes: z.string().trim().max(500),
              })
              .strict()
          )
          .max(15),
      })
      .strict(),
  })
  .strict();
