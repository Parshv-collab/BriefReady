import test from 'node:test';
import assert from 'node:assert/strict';
import {
  summarizeGapStatuses,
  validateAndAdvanceInterviewTurn,
} from '../src/validators/interviewValidator.js';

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

const REGISTRY = [
  {
    gapId: 'missing:0',
    kind: 'missing',
    topic: 'Payment gateway and provider',
    description: 'Required to take card payments.',
    impact: 'high',
    priority: 'high',
    questionIds: [],
  },
];

function makeSession(turns) {
  return {
    id: 'sess-monotonic',
    briefId: 'brief-monotonic',
    status: 'in_progress',
    version: 1,
    maxTurns: 12,
    currentQuestion: {
      id: `q-${turns.length + 1}`,
      turnNumber: turns.length + 1,
      question: 'How should this work?',
      plainExplanation: 'Checks the requirement.',
      priority: 'high',
      targetSummary: 'Requirement',
    },
    turns,
    report: null,
    findings: FINDINGS,
  };
}

function aiPayload(overrides = {}) {
  return JSON.stringify({
    extractedFacts: [],
    answerAssessment: 'clear',
    assessmentNote: 'Assessed.',
    decision: 'complete',
    nextQuestion: null,
    gapEvaluations: [],
    reportSummary: {
      stillUnresolved: [],
      unresolvedItems: [],
      aiRecommendations: [],
      suggestedTitle: 'Project',
      suggestedSummary: 'Project summary.',
      suggestedDeliverables: [],
    },
    ...overrides,
  });
}

function run({ turns, answer, payload }) {
  return validateAndAdvanceInterviewTurn({
    rawAiText: aiPayload(payload),
    session: makeSession(turns),
    answer,
    idempotencyKey: `k-${Math.random()}`,
    strict: false,
    findings: FINDINGS,
    clarificationQuestions: [],
  });
}

function gapStatus(result) {
  return (result.report.gapStatuses || []).find((g) => g.gapId === 'missing:0');
}

function resolvedTurn() {
  return {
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
  };
}

function declinedTurn() {
  return {
    id: 't1',
    turnNumber: 1,
    questionId: 'q-1',
    question: 'How will clients pay?',
    answer: "No, we don't need card payments.",
    answerAssessment: 'clear',
    extractedFacts: [],
    gapEvaluations: [
      {
        gapId: 'missing:0',
        status: 'declined',
        evidenceQuote: "No, we don't need card payments.",
        supportingFactIds: [],
        reasoning: 'Client explicitly declined card payments.',
      },
    ],
    resolvedGapIds: [],
    declinedGapIds: ['missing:0'],
  };
}

test('H-04.1 a later unresolved evaluation cannot regress an already resolved gap', () => {
  const result = run({
    turns: [resolvedTurn()],
    answer: 'Nothing else to add.',
    payload: {
      gapEvaluations: [
        {
          gapId: 'missing:0',
          status: 'unresolved',
          reasoning: 'Model changed its mind on a later turn.',
        },
      ],
    },
  });

  const gap = gapStatus(result);
  assert.equal(gap.status, 'resolved');
  assert.deepEqual(gap.supportingFactIds, ['f1']);
  assert.equal(gap.evidenceQuote, 'Stripe');
  assert.equal(result.status, 'completed');
  assert.equal(result.report.stillUnresolved.length, 0);
});

test('H-04.2 a later resolved attempt cannot overturn an already declined gap', () => {
  const result = run({
    turns: [declinedTurn()],
    answer: 'We will use Stripe for card payments.',
    payload: {
      extractedFacts: [
        {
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
          supportingFactIndices: [0],
          reasoning: 'Attempted to re-open a terminal decline.',
        },
      ],
    },
  });

  assert.equal(gapStatus(result).status, 'declined');
  assert.equal(result.status, 'completed');
});

test('H-04.3 an open gap can still progress from unresolved to resolved', () => {
  const openTurn = {
    id: 't1',
    turnNumber: 1,
    questionId: 'q-1',
    question: 'How will clients pay?',
    answer: 'Not decided yet.',
    answerAssessment: 'incomplete',
    extractedFacts: [],
    gapEvaluations: [
      {
        gapId: 'missing:0',
        status: 'unresolved',
        reasoning: 'Payment provider still open.',
      },
    ],
    resolvedGapIds: [],
    declinedGapIds: [],
  };

  const result = run({
    turns: [openTurn],
    answer: 'We will take card payments through Stripe.',
    payload: {
      extractedFacts: [
        {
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
          supportingFactIndices: [0],
          reasoning: 'Stripe settles the provider.',
        },
      ],
    },
  });

  assert.equal(gapStatus(result).status, 'resolved');
  assert.equal(result.status, 'completed');
});

test('H-04.4 a later deferral cannot regress an already resolved gap', () => {
  const result = run({
    turns: [resolvedTurn()],
    answer: "We'll revisit the provider later.",
    payload: {
      gapEvaluations: [
        {
          gapId: 'missing:0',
          status: 'deferred',
          evidenceClauseIndices: [0],
          reasoning: 'Model tried to postpone a settled gap.',
        },
      ],
    },
  });

  assert.equal(gapStatus(result).status, 'resolved');
  assert.equal(result.status, 'completed');
});

test('H-04.5 summarizeGapStatuses preserves the first terminal evaluation and its provenance', () => {
  const gapStatuses = summarizeGapStatuses({
    gapRegistry: REGISTRY,
    turns: [
      resolvedTurn(),
      {
        id: 't2',
        turnNumber: 2,
        answer: 'Nothing else.',
        gapEvaluations: [
          {
            gapId: 'missing:0',
            status: 'unresolved',
            evidenceQuote: null,
            supportingFactIds: [],
            reasoning: 'Regression attempt.',
          },
        ],
      },
    ],
  });

  assert.equal(gapStatuses.length, 1);
  assert.equal(gapStatuses[0].status, 'resolved');
  assert.equal(gapStatuses[0].evidenceQuote, 'Stripe');
  assert.deepEqual(gapStatuses[0].supportingFactIds, ['f1']);
  assert.equal(gapStatuses[0].turnNumber, 1);
});
