import { callNvidiaNimJson } from '../services/nvidiaNim.js';

const VALID_ACTIONS = new Set(['ask', 'clarify', 'confirm', 'recommend', 'complete']);

const CRITIC_PROJECT_PROMPT = `You are an independent QA & Business Analysis critic challenging a synthetic training case.
Verify:
1. Every confirmed requirement is explicitly stated in original_request or simulated_turns (never inferred).
2. Ambiguous statements (e.g. "5 off" without unit, vague phrases) are NOT marked confirmed.
3. expected_output.turn_decisions are sound (necessity, priority, client adaptation, and stopping when sufficient).

Return ONLY JSON:
{ "approved": true | false, "score": 0-100, "issues": ["..."] }`;

const CRITIC_LESSON_PROMPT = `You are an independent QA critic validating a distilled Business Analysis reasoning lesson.
Verify:
1. The lesson teaches conversational reasoning or BA decision-making (NOT answer memorization).
2. It is generalizable, accurate, and does not fabricate client facts or bypass evidence grounding.

Return ONLY JSON:
{ "approved": true | false, "score": 0-100, "issues": ["..."] }`;

/**
 * Deterministically checks synthetic project grounding and structure before critic review.
 */
export function deterministicProjectCheck(project) {
  const issues = [];
  const fullEvidenceCorpus = [
    project.original_request || '',
    ...(project.simulated_turns || []).map((t) => t.client_answer || ''),
  ].join('\n');

  if (!project.original_request || project.original_request.trim().length < 10) {
    issues.push('original_request is too short.');
  }

  const confirmed = project.expected_output?.confirmed_requirements ?? [];
  for (const item of confirmed) {
    if (!item.verbatim_quote || !fullEvidenceCorpus.includes(item.verbatim_quote)) {
      issues.push(`Expected confirmed quote not found verbatim: "${item.verbatim_quote || ''}"`);
    }
    if (
      /\b\d+\s+off\b/i.test(item.verbatim_quote || '') &&
      !/\d+\s*(?:%|percent\b|rupees\b|rs\.?|inr\b|usd\b|\$)/i.test(item.verbatim_quote || '') &&
      /\b\d+\s*(?:%|percent\b)/i.test(item.statement || '')
    ) {
      issues.push('Ambiguous discount unit converted to percentage in confirmed_requirements.');
    }
  }

  const turns = project.simulated_turns ?? [];
  if (turns.length === 0) {
    issues.push('simulated_turns must not be empty.');
  }
  for (const t of turns) {
    if (!VALID_ACTIONS.has(t.expected_action)) {
      issues.push(`Invalid expected_action "${t.expected_action}" on turn ${t.turn_number}`);
    }
  }

  return { passed: issues.length === 0, issues };
}

/**
 * Runs deterministic + independent critic validation on a synthetic project.
 */
export async function validateProjectIndependently(project, { criticFn = null } = {}) {
  const det = deterministicProjectCheck(project);
  if (!det.passed) {
    return {
      validation_status: 'needs_revision',
      validator_notes: { stage: 'deterministic', approved: false, issues: det.issues },
    };
  }

  const rawCritic = criticFn
    ? await criticFn(project)
    : await callNvidiaNimJson({
        systemPrompt: CRITIC_PROJECT_PROMPT,
        userPayload: {
          original_request: project.original_request,
          simulated_turns: project.simulated_turns,
          expected_output: project.expected_output,
        },
        defaultTimeoutMs: 30000,
      });

  const critic = typeof rawCritic === 'string' ? JSON.parse(rawCritic) : rawCritic;
  const approved = Boolean(critic?.approved) && Number(critic?.score ?? 0) >= 70;

  return {
    validation_status: approved ? 'validated' : 'needs_revision',
    validator_notes: {
      stage: 'independent_critic',
      approved,
      score: Number(critic?.score ?? 0),
      issues: critic?.issues ?? [],
      validated_at: new Date().toISOString(),
    },
  };
}

/**
 * Independently validates a distilled knowledge lesson before it can be activated.
 */
export async function validateLessonIndependently(lesson, { criticFn = null } = {}) {
  if (!lesson.trigger_summary || !lesson.lesson_guidance || lesson.lesson_guidance.length < 15) {
    return {
      approved: false,
      score: 0,
      issues: ['Lesson guidance is too brief or incomplete.'],
      validated_at: new Date().toISOString(),
    };
  }

  const rawCritic = criticFn
    ? await criticFn(lesson)
    : await callNvidiaNimJson({
        systemPrompt: CRITIC_LESSON_PROMPT,
        userPayload: {
          scope: lesson.scope,
          pattern_type: lesson.pattern_type,
          trigger_summary: lesson.trigger_summary,
          lesson_guidance: lesson.lesson_guidance,
        },
        defaultTimeoutMs: 30000,
      });

  const critic = typeof rawCritic === 'string' ? JSON.parse(rawCritic) : rawCritic;
  const approved = Boolean(critic?.approved) && Number(critic?.score ?? 0) >= 75;

  return {
    approved,
    score: Number(critic?.score ?? 0),
    issues: critic?.issues ?? [],
    validated_at: new Date().toISOString(),
  };
}
