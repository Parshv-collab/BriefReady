import { z } from 'zod';

export const createInterviewInputSchema = z
  .object({
    regenerate: z.boolean().optional(),
    expiresInDays: z.number().int().min(1).max(30).optional(),
  })
  .strict();

export const interviewAnswerInputSchema = z
  .object({
    expectedVersion: z.number().int().min(1),
    answer: z.string().trim().min(1, 'Answer cannot be empty.').max(1500),
    idempotencyKey: z.string().trim().min(1).max(128).optional(),
  })
  .strict();

export const aiStartInterviewSchema = z
  .object({
    question: z.string().trim().min(5).max(600),
    plainExplanation: z.string().trim().min(5).max(600),
    priority: z.enum(['high', 'medium', 'low']),
    targetSummary: z.string().trim().min(2).max(300),
  })
  .passthrough();

export const aiRecommendationSchema = z
  .object({
    category: z.string().trim().min(2).max(100),
    recommendation: z.string().trim().min(5).max(500),
    rationale: z.string().trim().min(5).max(500),
    impact: z.enum(['low', 'medium', 'high']).optional().default('medium'),
    status: z
      .enum(['ai_resolved', 'awaiting_freelancer_decision'])
      .optional()
      .default('awaiting_freelancer_decision'),
    basedOn: z
      .string()
      .trim()
      .max(300)
      .nullable()
      .optional()
      .transform((v) => v ?? ''),
  })
  .passthrough();

export const unresolvedItemSchema = z
  .object({
    topic: z.string().trim().min(3).max(400),
    status: z
      .enum([
        'awaiting_client_clarification',
        'critical_blocker',
        'awaiting_freelancer_decision',
      ])
      .optional()
      .default('awaiting_client_clarification'),
    impact: z.enum(['low', 'medium', 'high']).optional().default('medium'),
  })
  .passthrough();

export const gapEvaluationSchema = z
  .object({
    gapId: z.string().trim().min(1).max(120),
    status: z.enum(['resolved', 'declined', 'deferred', 'unresolved']),
    evidenceClauseIndices: z.array(z.number().int().min(0)).max(10).optional().default([]),
    evidenceQuote: z.string().min(1).max(600).optional(),
    supportingFactIndices: z.array(z.number().int().min(0)).max(15).optional().default([]),
    reasoning: z.string().trim().min(3).max(600),
  })
  .passthrough();

export const aiEvaluateTurnSchema = z
  .object({
    extractedFacts: z
      .array(
        z
          .object({
            statement: z.string().trim().min(3).max(500),
            evidenceClauseIndex: z.number().int().min(0).optional(),
            evidenceQuote: z.string().min(1).max(600).optional(),
            status: z.enum(['confirmed', 'unclear']),
            ambiguity: z
              .string()
              .trim()
              .max(500)
              .nullable()
              .optional()
              .transform((v) => (v === null || v === '' ? undefined : v)),
          })
          .passthrough()
          .refine(
            (f) => f.evidenceClauseIndex !== undefined || Boolean(f.evidenceQuote),
            {
              message:
                'Each extracted fact must include evidenceClauseIndex or evidenceQuote.',
            }
          )
          .refine((f) => f.status !== 'unclear' || (f.ambiguity && f.ambiguity.length >= 3), {
            message: 'Unclear extracted facts must include an ambiguity explanation.',
          })
      )
      .max(15),
    answerAssessment: z.enum(['clear', 'vague', 'contradictory', 'incomplete']),
    assessmentNote: z.string().trim().min(3).max(600),
    decision: z.enum(['ask_next', 'complete']),
    gapEvaluations: z.array(gapEvaluationSchema).max(20).optional().default([]),
    resolvedGapIds: z.array(z.string().trim().min(1).max(120)).max(20).optional().default([]),
    declinedGapIds: z.array(z.string().trim().min(1).max(120)).max(20).optional().default([]),
    nextQuestion: aiStartInterviewSchema.nullable().optional().transform((v) => v ?? null),
    reportSummary: z
      .object({
        stillUnresolved: z.array(z.string().trim().min(3).max(500)).max(30),
        unresolvedItems: z.array(unresolvedItemSchema).max(20).optional().default([]),
        aiRecommendations: z.array(aiRecommendationSchema).max(15).optional().default([]),
        suggestedTitle: z.string().trim().min(1).max(300).transform((s) => s.slice(0, 120)),
        suggestedSummary: z.string().trim().min(1).max(1500).transform((s) => s.slice(0, 1000)),
        suggestedDeliverables: z
          .array(
            z
              .object({
                title: z.string().trim().min(2).max(250).transform((s) => s.slice(0, 200)),
                sourceConfirmedFactIndex: z.number().int().min(0),
                notes: z
                  .string()
                  .trim()
                  .max(600)
                  .nullable()
                  .optional()
                  .transform((v) => (v ?? '').slice(0, 500)),
              })
              .passthrough()
          )
          .max(20),
        additionalInsights: z.record(z.string(), z.unknown()).optional(),
      })
      .passthrough()
      .refine(
        (r) => !Object.prototype.hasOwnProperty.call(r, 'confirmedFromInterview'),
        { message: 'AI cannot provide confirmedFromInterview directly.' }
      ),
  })
  .passthrough();

export const interviewSuggestionActionSchema = z
  .object({
    rejectedKey: z.string().trim().min(1).max(128),
  })
  .strict();
