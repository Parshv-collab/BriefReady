import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateInterviewTurn } from '../src/services/nvidiaNim.js';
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

const TURNS = [
  {
    id: 't1',
    turnNumber: 1,
    questionId: 'q-1',
    question: 'How will clients pay?',
    answer: 'We will take card payments through Stripe.',
    answerAssessment: 'clear',
    extractedFacts: [
      {
        id: 'f1',
        turnId: 't1',
        statement: 'Card payments will use Stripe.',
        evidenceQuote: 'Stripe',
        status: 'confirmed',
      },
    ],
    gapEvaluations: [
      {
        gapId: 'missing:0',
        status: 'resolved',
        evidenceQuote: 'Stripe',
        supportingFactIds: ['f1'],
        reasoning: 'Stripe is the payment provider.',
      },
    ],
    resolvedGapIds: ['missing:0'],
    declinedGapIds: [],
  },
  {
    id: 't2',
    turnNumber: 2,
    questionId: 'q-2',
    question: 'Anything else?',
    answer: 'Nothing else.',
    answerAssessment: 'clear',
    extractedFacts: [],
    gapEvaluations: [
      {
        gapId: 'missing:0',
        status: 'unresolved',
        reasoning: 'Regression attempt that must be ignored.',
      },
    ],
    resolvedGapIds: [],
    declinedGapIds: [],
  },
];

const CURRENT_QUESTION = {
  id: 'q-3',
  turnNumber: 3,
  question: 'Anything else to add?',
  plainExplanation: 'Wrap-up.',
  priority: 'high',
  targetSummary: 'Wrap-up',
};

function withNimFetchStub(fn) {
  const originalFetch = globalThis.fetch;
  const originalKey = process.env.NVIDIA_NIM_API_KEY;
  const captured = [];
  process.env.NVIDIA_NIM_API_KEY = 'test-key';
  globalThis.fetch = async (_url, options) => {
    captured.push(JSON.parse(options.body));
    return {
      ok: true,
      json: async () => ({ choices: [{ message: { content: '{}' } }] }),
    };
  };
  return Promise.resolve()
    .then(fn)
    .then(
      (result) => ({ result, captured }),
      (err) => {
        throw err;
      }
    )
    .finally(() => {
      globalThis.fetch = originalFetch;
      if (originalKey === undefined) delete process.env.NVIDIA_NIM_API_KEY;
      else process.env.NVIDIA_NIM_API_KEY = originalKey;
    });
}

async function captureNimTurnPayload() {
  const { captured } = await withNimFetchStub(async () => {
    await evaluateInterviewTurn({
      originalRequest: 'Build a booking site.',
      intakeContext: {},
      findings: FINDINGS,
      turns: TURNS,
      currentQuestion: CURRENT_QUESTION,
      answer: 'Nothing else.',
      clarificationQuestions: [],
    });
  });
  return JSON.parse(captured[0].messages[1].content);
}

test('M-04.1 NIM turn payload includes authoritative previousGapStatuses', async () => {
  const payload = await captureNimTurnPayload();

  assert.ok(Array.isArray(payload.gapRegistry), 'gapRegistry must be sent');
  assert.ok(
    Array.isArray(payload.previousGapStatuses),
    'previousGapStatuses must be sent for parity with Gemini'
  );
  assert.deepEqual(payload.previousGapStatuses, [
    { gapId: 'missing:0', status: 'resolved' },
  ]);
});

test('M-04.2 Gemini and NIM receive identical gap ids and statuses for the same session', async () => {
  const nimPayload = await captureNimTurnPayload();

  const capturedGemini = [];
  const fakeGemini = {
    interactions: {
      async get(id) {
        return { id };
      },
      async create(input) {
        capturedGemini.push(JSON.parse(input.input));
        return { id: 'next-interaction', output_text: '{}' };
      },
    },
  };

  await continueClientInterviewWithGemini({
    session: {
      id: 'sess-parity',
      clientInteractionId: 'existing-interaction',
      currentQuestion: CURRENT_QUESTION,
      turns: TURNS,
      handoverContext: null,
    },
    briefContext: {
      findings: FINDINGS,
      clarificationQuestions: [],
      originalRequest: 'Build a booking site.',
      intakeContext: {},
    },
    answer: 'Nothing else.',
    turnPromptInstructions: 'instructions',
    geminiClientProvider: () => fakeGemini,
  });

  const geminiPayload = capturedGemini[0];
  assert.deepEqual(
    geminiPayload.gapRegistry.map((g) => g.gapId).sort(),
    nimPayload.gapRegistry.map((g) => g.gapId).sort()
  );
  assert.deepEqual(geminiPayload.previousGapStatuses, nimPayload.previousGapStatuses);
});
