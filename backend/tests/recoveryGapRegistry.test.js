import test from 'node:test';
import assert from 'node:assert/strict';
import { continueClientInterviewWithGemini } from '../src/services/geminiInteractions.js';

const FINDINGS = {
  confirmed: [],
  unclear: [],
  missing: [
    {
      id: 'm1',
      topic: 'Payment gateway and provider',
      reason: 'Required to take card payments.',
    },
  ],
};

function buildLessons(count = 90) {
  return Array.from({ length: count }, (_, i) => ({
    id: `lesson-${i}`,
    scope: 'general',
    pattern_type: `pattern_${i}`,
    lesson_guidance: `Guidance ${i}: clarify constraints and explain options plainly.`,
    domain_tags: [],
    validation_score: 80,
  }));
}

function makeKnowledgeRepository() {
  const lessons = buildLessons(90);
  return {
    async getControlFlag(name) {
      return name === 'knowledge_retrieval_enabled';
    },
    async listActiveLessons() {
      return structuredClone(lessons);
    },
  };
}

function makeFakeGemini(captured) {
  return {
    interactions: {
      async get() {
        const err = new Error('Interaction not found');
        err.status = 404;
        throw err;
      },
      async create(input) {
        captured.push(JSON.parse(input.input));
        return { id: `interaction-${captured.length}`, output_text: '{}' };
      },
    },
  };
}

async function runRecoveryWithHandover(handoverContext) {
  const captured = [];
  await continueClientInterviewWithGemini({
    session: {
      id: 'sess-recovery',
      clientInteractionId: 'expired-interaction',
      currentQuestion: {
        id: 'q1',
        turnNumber: 1,
        question: 'How will clients pay?',
        plainExplanation: 'Checks the payment flow.',
        priority: 'high',
        targetSummary: 'Payment',
      },
      turns: [],
      handoverContext,
    },
    briefContext: {
      originalRequest: 'Build a booking portal.',
      findings: FINDINGS,
      clarificationQuestions: [],
      intakeContext: {},
    },
    answer: 'We will use Stripe for payments.',
    turnPromptInstructions: 'instructions',
    knowledgeRepository: makeKnowledgeRepository(),
    geminiClientProvider: () => makeFakeGemini(captured),
  });
  return captured;
}

test('L-03.1 recovery rebuilds a gap registry for a handover that predates gap tracking', async () => {
  const captured = await runRecoveryWithHandover({
    originalClientRequest: 'Build a booking portal.',
    gapTrackingVersion: 1,
  });

  assert.equal(captured.length, 2, 'recovery then turn interaction');
  const recovery = captured[0];
  assert.equal(recovery.role, 'client_interview_recovery');
  assert.deepEqual(
    recovery.gapRegistry.map((g) => g.gapId),
    ['missing:0']
  );
  assert.deepEqual(recovery.previousGapStatuses, [
    { gapId: 'missing:0', status: 'unresolved' },
  ]);
  assert.deepEqual(captured[1].gapRegistry.map((g) => g.gapId), ['missing:0']);
});

test('L-03.2 an empty stored gap registry is replaced with the authoritative one', async () => {
  const captured = await runRecoveryWithHandover({
    originalClientRequest: 'Build a booking portal.',
    gapTrackingVersion: 2,
    gapRegistry: [],
  });

  assert.deepEqual(
    captured[0].gapRegistry.map((g) => g.gapId),
    ['missing:0']
  );
});
