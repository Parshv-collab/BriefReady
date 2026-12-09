import test from 'node:test';
import assert from 'node:assert/strict';
import { generateSyntheticBatch } from '../src/training/trainer.js';
import {
  deterministicProjectCheck,
  validateLessonIndependently,
  validateProjectIndependently,
} from '../src/training/independentValidator.js';
import { evaluateSingleProject, summarizeEvalResults } from '../src/training/evaluator.js';
import { distillLessonsFromTrainRun } from '../src/training/distiller.js';
import { retrieveRelevantLessons } from '../src/training/knowledgeRetriever.js';

function createInMemoryTrainingRepo() {
  const controls = new Map([
    ['training_writes_enabled', true],
    ['knowledge_retrieval_enabled', true],
  ]);
  const batches = [];
  const projects = [];
  const evaluations = [];
  const lessons = [];
  const lessonSources = [];

  return {
    controls,
    projects,
    evaluations,
    lessons,
    lessonSources,
    async getControlFlag(key) {
      return controls.get(key) ?? false;
    },
    async createBatch(b) {
      batches.push(b);
      return b;
    },
    async insertTrainingProjects(rows) {
      projects.push(...rows);
      return rows;
    },
    async updateProjectValidation(id, patch) {
      const idx = projects.findIndex((p) => p.id === id);
      projects[idx] = { ...projects[idx], ...patch };
      return projects[idx];
    },
    async listValidatedProjects({ batchId, split } = {}) {
      return projects.filter(
        (p) =>
          p.validation_status === 'validated' &&
          (!batchId || p.batch_id === batchId) &&
          (!split || p.split === split)
      );
    },
    async insertEvaluation(row) {
      evaluations.push(row);
      return row;
    },
    async listEvaluationsForTrainProjects({ runId, mode }) {
      return evaluations
        .filter((e) => e.run_id === runId && e.mode === mode)
        .map((e) => ({
          ...e,
          training_projects: projects.find((p) => p.id === e.training_project_id),
        }))
        .filter((e) => e.training_projects?.split === 'train');
    },
    async insertLessonWithSources({ lesson, sources }) {
      const saved = {
        ...lesson,
        active: lesson.independent_validation?.approved === true && sources.length > 0,
      };
      lessons.push(saved);
      lessonSources.push(...sources.map((s) => ({ ...s, lesson_id: lesson.id })));
      return saved;
    },
    async listActiveLessons() {
      return lessons.filter((l) => l.active);
    },
  };
}

test('1. Trainer generates 80/20 split with pending status and overlapping behaviour tags', async () => {
  const repo = createInMemoryTrainingRepo();
  const { projects } = await generateSyntheticBatch({
    repository: repo,
    batchCode: 'batch-test-100',
    trainPerArchetype: 16,
    unseenPerArchetype: 4,
    chunkSize: 20,
    generateFn: async (slice) => ({
      projects: slice.map((s, idx) => ({
        archetype: s.archetype,
        behaviour_tags: s.behaviours,
        client_profile: { tech_literacy: 'low', communication_style: 'casual' },
        original_request: `Need a custom portal for case ${idx} with online booking.`,
        simulated_turns: [
          {
            turn_number: 1,
            question: 'What is your budget?',
            client_answer: 'Around $5,000 and launch next month.',
            expected_action: 'complete',
          },
        ],
        expected_output: {
          confirmed_requirements: [
            {
              statement: 'Online booking portal',
              verbatim_quote: 'portal for case',
            },
          ],
          turn_decisions: [{ turn_number: 1, expected_action: 'complete', reason: 'Sufficient' }],
        },
      })),
    }),
  });

  assert.equal(projects.length, 100);
  assert.equal(projects.filter((p) => p.split === 'train').length, 80);
  assert.equal(projects.filter((p) => p.split === 'unseen_eval').length, 20);
  assert.ok(projects.every((p) => p.validation_status === 'pending'));
});

test('2. Independent validator rejects ungrounded quotes and ambiguous discount assumptions', async () => {
  const badProject = {
    original_request: 'We want offers with 5 off the original price.',
    simulated_turns: [
      { turn_number: 1, client_answer: 'Yes 5 off.', expected_action: 'clarify' },
    ],
    expected_output: {
      confirmed_requirements: [
        { statement: 'Applies 5% off discount', verbatim_quote: '5 off the original' },
      ],
    },
  };

  const det = deterministicProjectCheck(badProject);
  assert.equal(det.passed, false);

  const res = await validateProjectIndependently(badProject);
  assert.equal(res.validation_status, 'needs_revision');
});

test('3. Evaluator scores conversational reasoning per turn (including complete/NOT asking) and enforces critical failures', async () => {
  const repo = createInMemoryTrainingRepo();
  const project = {
    id: 'p1',
    split: 'train',
    archetype: 'straightforward',
    behaviour_tags: ['clear_communicator'],
    original_request: 'Build a simple dental clinic booking website with email login.',
    simulated_turns: [
      {
        turn_number: 1,
        question: 'What is your budget and timeline?',
        client_answer: 'Budget is $4,000, launch by June 1, 2027. Nothing else to add.',
        expected_action: 'complete',
      },
    ],
    expected_output: {},
  };

  const evalRow = await evaluateSingleProject({
    project,
    repository: repo,
    runId: 'run-1',
    mode: 'baseline',
    analyzeFn: async () =>
      JSON.stringify({
        findings: {
          confirmed: [{ statement: 'Dental clinic booking website', sourceQuote: 'dental clinic booking website' }],
          unclear: [],
          missing: [],
        },
        clarificationQuestions: [],
        editableBrief: { title: 'Dental Clinic Site', summary: 'Dental clinic booking website.', deliverables: [] },
      }),
    evaluateTurnFn: async () =>
      JSON.stringify({
        extractedFacts: [{ statement: 'Budget is $4,000', evidenceClauseIndex: 0, status: 'confirmed' }],
        answerAssessment: 'clear',
        assessmentNote: 'All details clear.',
        decision: 'complete',
        nextQuestion: null,
        reportSummary: {
          stillUnresolved: [],
          suggestedTitle: 'Dental Clinic Booking Website',
          suggestedSummary: 'Dental clinic booking website.',
          suggestedDeliverables: [],
        },
      }),
    judgeFn: async () => ({
      dimension_scores: {
        evidence_grounding: 95,
        ambiguity_handling: 90,
        requirement_completeness: 92,
        ba_recommendation_quality: 88,
        deduplication_consistency: 94,
        interview_question_quality: 96,
      },
      turn_evaluations: [
        {
          turn_number: 1,
          expected_action: 'complete',
          actual_action: 'complete',
          decision_appropriate: true,
          necessity_score: 95,
          gap_priority_score: 95,
          client_adaptation_score: 90,
          non_repetition_score: 100,
          information_gain_score: 95,
          reasoning_note: 'Appropriately stopped without unnecessary follow-ups.',
        },
      ],
      critical_failures: ['fabricated_evidence'],
    }),
  });

  // High BA score cannot override critical_failures
  assert.ok(evalRow.ba_quality_score > 90);
  assert.equal(evalRow.passed, false);
  assert.equal(evalRow.turn_evaluations[0].actual_action, 'complete');
});

test('4. Distiller isolates unseen_eval, blocks unapproved lessons, and retriever respects control flag & domains', async () => {
  const repo = createInMemoryTrainingRepo();
  repo.projects.push(
    { id: 'train-1', batch_id: 'b1', split: 'train', archetype: 'vague_incomplete', behaviour_tags: ['vague'], validation_status: 'validated' },
    { id: 'unseen-1', batch_id: 'b1', split: 'unseen_eval', archetype: 'vague_incomplete', behaviour_tags: ['vague'], validation_status: 'validated' }
  );
  repo.evaluations.push(
    { id: 'e-train', training_project_id: 'train-1', run_id: 'r1', mode: 'baseline', ba_quality_score: 65, passed: false, dimension_scores: {}, turn_evaluations: [], critical_failures: [] },
    { id: 'e-unseen', training_project_id: 'unseen-1', run_id: 'r1', mode: 'baseline', ba_quality_score: 40, passed: false, dimension_scores: {}, turn_evaluations: [], critical_failures: [] }
  );

  // Distiller should only see train-1, and unapproved critic keeps lesson inactive
  const unapproved = await distillLessonsFromTrainRun({
    repository: repo,
    runId: 'r1',
    distillFn: async (cases) => {
      assert.equal(cases.length, 1);
      assert.equal(cases[0].training_project_id, 'train-1');
      return {
        lessons: [
          {
            scope: 'general',
            domain_tags: ['booking'],
            pattern_type: 'conversational_reasoning',
            trigger_summary: 'Client defers page structure decision',
            lesson_guidance: 'Propose an initial sitemap in aiRecommendations and ask about budget instead.',
          },
        ],
      };
    },
    criticFn: async () => ({ approved: false, score: 50, issues: ['Needs clearer rationale'] }),
  });
  assert.equal(unapproved[0].active, false);

  // Approved lesson activates & retrieves cleanly, respecting control flag
  const approved = await distillLessonsFromTrainRun({
    repository: repo,
    runId: 'r1',
    distillFn: async () => ({
      lessons: [
        {
          scope: 'general',
          domain_tags: ['booking'],
          pattern_type: 'conversational_reasoning',
          trigger_summary: 'Client defers page structure',
          lesson_guidance: 'Recommend a standard sitemap and pivot to commercial constraints.',
        },
      ],
    }),
    criticFn: async () => ({ approved: true, score: 90, issues: [] }),
  });
  assert.equal(approved[0].active, true);

  const hits = await retrieveRelevantLessons({
    repository: repo,
    queryText: 'Client needs booking page structure',
    domainTags: ['booking'],
    limit: 3,
  });
  assert.equal(hits.length, 1);

  repo.controls.set('knowledge_retrieval_enabled', false);
  const disabledHits = await retrieveRelevantLessons({
    repository: repo,
    queryText: 'Client needs booking page structure',
    domainTags: ['booking'],
    limit: 3,
  });
  assert.equal(disabledHits.length, 0);
});
