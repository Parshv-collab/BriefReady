import crypto from 'node:crypto';
import { callNvidiaNimJson } from '../services/nvidiaNim.js';
import { validateLessonIndependently } from './independentValidator.js';

const DISTILLER_PROMPT = `You are a Principal Business Analyst distilling reusable conversational-reasoning lessons from evaluated training runs.
Focus on HOW to think through a client conversation (when to ask, clarify, recommend defaults, or stop), NOT memorizing specific project answers.

Return ONLY valid JSON:
{
  "lessons": [
    {
      "scope": "general" | "domain",
      "domain_tags": ["..."],
      "pattern_type": "conversational_reasoning | ambiguity_handling | ba_recommendation | stopping_decision | domain_pattern",
      "trigger_summary": "when this situation occurs",
      "lesson_guidance": "clear actionable reasoning heuristic",
      "validated_example": { "situation": "...", "recommended_action": "..." }
    }
  ]
}`;

/**
 * Distills reusable lessons strictly from validated 'train' evaluations (never unseen_eval),
 * validates each lesson independently, and activates only approved lessons.
 */
export async function distillLessonsFromTrainRun({
  repository,
  runId,
  mode = 'baseline',
  maxLessons = 8,
  distillFn = null,
  criticFn = null,
}) {
  // Strictly queries split = 'train' only
  const trainEvals = await repository.listEvaluationsForTrainProjects({ runId, mode });
  if (!trainEvals.length) return [];

  const weakOrFailed = trainEvals.filter(
    (e) => !e.passed || Number(e.ba_quality_score) < 82
  );
  const targetCases = (weakOrFailed.length > 0 ? weakOrFailed : trainEvals).slice(0, 15);

  const raw = distillFn
    ? await distillFn(targetCases)
    : await callNvidiaNimJson({
        systemPrompt: DISTILLER_PROMPT,
        userPayload: {
          maxLessons,
          cases: targetCases.map((e) => ({
            projectId: e.training_project_id,
            evaluationId: e.id,
            archetype: e.training_projects?.archetype,
            behaviourTags: e.training_projects?.behaviour_tags,
            dimensionScores: e.dimension_scores,
            turnEvaluations: e.turn_evaluations,
            criticalFailures: e.critical_failures,
          })),
        },
        defaultTimeoutMs: 45000,
      });

  const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
  const createdLessons = [];

  for (const candidate of (parsed.lessons || []).slice(0, maxLessons)) {
    const validation = await validateLessonIndependently(candidate, { criticFn });
    const sourceEval = targetCases[0];
    const sourceBatchId = sourceEval.training_projects?.batch_id || null;

    const saved = await repository.insertLessonWithSources({
      lesson: {
        id: crypto.randomUUID(),
        schema_version: 2,
        lesson_version: 1,
        scope: candidate.scope === 'domain' ? 'domain' : 'general',
        domain_tags: Array.isArray(candidate.domain_tags) ? candidate.domain_tags : [],
        pattern_type: candidate.pattern_type || 'conversational_reasoning',
        trigger_summary: candidate.trigger_summary,
        lesson_guidance: candidate.lesson_guidance,
        validated_example: candidate.validated_example || null,
        source_batch_id: sourceBatchId,
        source_split: 'train',
        validation_score: validation.score,
        independent_validation: validation,
      },
      sources: [
        {
          training_project_id: sourceEval.training_project_id,
          evaluation_id: sourceEval.id,
          source_role: sourceEval.passed ? 'positive_exemplar' : 'diagnostic_failure',
          diagnostic_notes: (sourceEval.critical_failures || []).join(', ') || 'Distilled from train evaluation',
        },
      ],
    });
    createdLessons.push(saved);
  }

  return createdLessons;
}
