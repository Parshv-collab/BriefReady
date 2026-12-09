import crypto from 'node:crypto';
import { callNvidiaNimJson } from '../services/nvidiaNim.js';

const ARCHETYPES = [
  'straightforward',
  'vague_incomplete',
  'complex',
  'contradictory',
  'unusual_challenging',
];

const BEHAVIOUR_POOLS = [
  ['clear_communicator', 'high_tech_literacy'],
  ['non_technical', 'vague', 'deferred_decisions'],
  ['multi_clause', 'typo_heavy', 'changing_mind'],
  ['contradictory', 'ambiguous_pricing', 'scope_creep'],
  ['intelligent', 'unusual_domain', 'strict_constraints'],
];

const TRAINER_PROMPT = `You are the BriefReady AI Trainer generating realistic synthetic freelance software/web projects for training conversational business-analyst reasoning (NOT answer memorization).

Return ONLY valid JSON:
{
  "projects": [
    {
      "archetype": "...",
      "behaviour_tags": ["..."],
      "client_profile": { "communication_style": "...", "tech_literacy": "low|medium|high", "personality": "..." },
      "original_request": "realistic client message (may have typos, missing info, or contradictions)",
      "intake_context": { "projectType": null, "budget": null, "deadline": null, "targetAudience": null },
      "simulated_turns": [
        {
          "turn_number": 1,
          "question": "...",
          "client_answer": "...",
          "expected_action": "ask|clarify|confirm|recommend|complete",
          "expected_decision_reason": "why this next action is optimal"
        }
      ],
      "expected_output": {
        "confirmed_requirements": [
          { "statement": "...", "verbatim_quote": "EXACT substring from original_request or a client_answer" }
        ],
        "unclear_items": ["..."],
        "ai_recommendations": [
          { "category": "...", "recommendation": "...", "rationale": "..." }
        ],
        "turn_decisions": [
          { "turn_number": 1, "expected_action": "ask|clarify|confirm|recommend|complete", "reason": "..." }
        ]
      }
    }
  ]
}

CRITICAL RULES:
- Every verbatim_quote MUST be an exact character-for-character substring of original_request or a simulated client_answer.
- Ambiguous numbers (e.g. "5 off" without % or currency) MUST be in unclear_items, NEVER confirmed_requirements.
- Include at least 2-3 simulated_turns ending with a turn where expected_action is "complete" (deciding NOT to ask unnecessary questions).`;

/**
 * Generates a batch of synthetic projects (default 80 train / 20 unseen_eval) using NVIDIA NIM.
 */
export async function generateSyntheticBatch({
  repository,
  batchCode,
  purpose = 'initial_benchmark',
  trainPerArchetype = 16,
  unseenPerArchetype = 4,
  chunkSize = 5,
  generateFn = null,
}) {
  const batch = await repository.createBatch({
    id: crypto.randomUUID(),
    batch_code: batchCode,
    purpose,
    generation_strategy: {
      generator: process.env.NVIDIA_NIM_MODEL || 'nvidia/nemotron-3.5-bolt-e4b',
      trainPerArchetype,
      unseenPerArchetype,
      archetypes: ARCHETYPES,
    },
    target_weaknesses: [],
    schema_version: 2,
  });

  const plan = [];
  for (let aIdx = 0; aIdx < ARCHETYPES.length; aIdx++) {
    const archetype = ARCHETYPES[aIdx];
    const behaviours = BEHAVIOUR_POOLS[aIdx % BEHAVIOUR_POOLS.length];
    for (let i = 0; i < trainPerArchetype; i++) {
      plan.push({ split: 'train', archetype, behaviours });
    }
    for (let i = 0; i < unseenPerArchetype; i++) {
      plan.push({ split: 'unseen_eval', archetype, behaviours });
    }
  }

  const createdProjects = [];
  for (let offset = 0; offset < plan.length; offset += chunkSize) {
    const slice = plan.slice(offset, offset + chunkSize);
    const raw = generateFn
      ? await generateFn(slice)
      : await callNvidiaNimJson({
          systemPrompt: TRAINER_PROMPT,
          userPayload: {
            count: slice.length,
            specs: slice,
            instruction: `Generate ${slice.length} distinct, realistic freelance project cases matching each spec's archetype and behaviour_tags.`,
          },
          defaultTimeoutMs: 60000,
          maxTokens: 4096,
        });

    const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
    const rows = (parsed.projects || []).slice(0, slice.length).map((proj, idx) => {
      const spec = slice[idx];
      return {
        id: crypto.randomUUID(),
        batch_id: batch.id,
        schema_version: 2,
        split: spec.split,
        holdout_cohort: 'v1',
        archetype: proj.archetype || spec.archetype,
        behaviour_tags: Array.isArray(proj.behaviour_tags) && proj.behaviour_tags.length
          ? proj.behaviour_tags
          : spec.behaviours,
        client_profile: proj.client_profile || {},
        original_request: proj.original_request,
        intake_context: proj.intake_context || {},
        simulated_turns: proj.simulated_turns || [],
        expected_output: proj.expected_output || {},
        validation_status: 'pending',
      };
    });

    if (rows.length > 0) {
      const inserted = await repository.insertTrainingProjects(rows);
      createdProjects.push(...inserted);
    }
  }

  return { batch, projects: createdProjects };
}
