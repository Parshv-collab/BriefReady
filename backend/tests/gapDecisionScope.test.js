import test from 'node:test';
import assert from 'node:assert/strict';
import {
  collectLegacyGapOutcomes,
  validateAndAdvanceInterviewTurn,
} from '../src/validators/interviewValidator.js';

const GAPS = {
  payment: {
    confirmed: [],
    unclear: [],
    missing: [
      {
        id: 'm1',
        topic: 'Payment gateway and provider',
        reason: 'Required to take card payments.',
      },
    ],
  },
  paymentAndEmail: {
    confirmed: [],
    unclear: [],
    missing: [
      {
        id: 'm1',
        topic: 'Payment gateway and provider',
        reason: 'Required to take card payments.',
      },
      {
        id: 'm2',
        topic: 'Email destination for quote requests',
        reason: 'Required to route new leads.',
      },
    ],
  },
};

function makeSession(findings, turns = []) {
  return {
    id: 'sess-decision',
    briefId: 'brief-decision',
    status: 'in_progress',
    version: 1,
    maxTurns: 12,
    currentQuestion: {
      id: 'q1',
      turnNumber: turns.length + 1,
      question: 'How should this work?',
      plainExplanation: 'Checks the requirement.',
      priority: 'high',
      targetSummary: 'Requirement',
    },
    turns,
    report: null,
    findings,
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

function run({ findings, answer, payload, turns = [] }) {
  return validateAndAdvanceInterviewTurn({
    rawAiText: aiPayload(payload),
    session: makeSession(findings, turns),
    answer,
    idempotencyKey: `k-${Math.random()}`,
    strict: false,
    findings,
    clarificationQuestions: [],
  });
}

function gapStatus(result, gapId) {
  return (result.report.gapStatuses || []).find((g) => g.gapId === gapId);
}

test('H-03.1 a decline with no cited gap evidence stays unresolved', () => {
  const result = run({
    findings: GAPS.payment,
    answer: "No, we don't need card payments.",
    payload: {
      gapEvaluations: [
        {
          gapId: 'missing:0',
          status: 'declined',
          reasoning: 'Model declined the gap without citing evidence.',
        },
      ],
    },
  });

  assert.equal(gapStatus(result, 'missing:0').status, 'unresolved');
  assert.equal(result.status, 'needs_freelancer_review');
  assert.ok(result.report.stillUnresolved.some((t) => /Payment gateway/i.test(t)));
});

test('H-03.2 decline language outside the cited clause cannot decline that gap', () => {
  const result = run({
    findings: GAPS.paymentAndEmail,
    answer:
      "No, we don't need quotes emailed anywhere. Stripe will handle card payments.",
    payload: {
      gapEvaluations: [
        {
          gapId: 'missing:1',
          status: 'declined',
          evidenceClauseIndices: [0],
          reasoning: 'Client refused emailed quotes in clause 0.',
        },
        {
          gapId: 'missing:0',
          status: 'declined',
          // Clause 1 is about implementing Stripe; the refusal lives in clause 0.
          evidenceClauseIndices: [1],
          reasoning: 'Borrowed decline language from another gap.',
        },
      ],
    },
  });

  assert.equal(gapStatus(result, 'missing:1').status, 'declined');
  assert.equal(gapStatus(result, 'missing:0').status, 'unresolved');
  assert.equal(result.status, 'needs_freelancer_review');
  assert.ok(result.report.stillUnresolved.some((t) => /Payment gateway/i.test(t)));
  assert.ok(!result.report.stillUnresolved.some((t) => /Email destination/i.test(t)));
});

test('H-03.3 deferral requires cited deferral evidence, not a deferral elsewhere in the turn', () => {
  const result = run({
    findings: GAPS.paymentAndEmail,
    answer:
      "We'll decide the payment provider later. Send new leads to sales@example.com.",
    payload: {
      gapEvaluations: [
        {
          gapId: 'missing:0',
          status: 'deferred',
          // Clause 1 is the email instruction, not the postponement.
          evidenceClauseIndices: [1],
          reasoning: 'Borrowed deferral language from the other clause.',
        },
      ],
    },
  });

  assert.equal(gapStatus(result, 'missing:0').status, 'unresolved');
  assert.equal(result.status, 'needs_freelancer_review');
});

test('H-03.4 idioms such as "no problem" are not treated as a decline', () => {
  const result = run({
    findings: GAPS.payment,
    answer: 'No problem, we will take card payments through Stripe.',
    payload: {
      gapEvaluations: [
        {
          gapId: 'missing:0',
          status: 'declined',
          evidenceClauseIndices: [0],
          reasoning: 'Model read the idiom as a refusal.',
        },
      ],
    },
  });

  assert.equal(gapStatus(result, 'missing:0').status, 'unresolved');
  assert.equal(result.status, 'needs_freelancer_review');
});

test('H-03.5 "haven\'t decided" citing the gap evidence is a deferral, not a decline', () => {
  const result = run({
    findings: GAPS.payment,
    answer: "We haven't decided on a payment provider yet.",
    payload: {
      gapEvaluations: [
        {
          gapId: 'missing:0',
          status: 'declined',
          evidenceClauseIndices: [0],
          reasoning: 'Client postponed the payment decision.',
        },
      ],
    },
  });

  assert.equal(gapStatus(result, 'missing:0').status, 'deferred');
  assert.equal(result.status, 'needs_freelancer_review');
  assert.ok(result.report.stillUnresolved.some((t) => /Payment gateway/i.test(t)));
});

test('H-03.6 an unrelated legacy decline cannot close a legacy gap', () => {
  // The AI question mentions card payments; the client's answer only declines email.
  // The decline must be associated with the answer, not the question.
  const legacyTurns = [
    {
      id: 't1',
      turnNumber: 1,
      question: 'Can you accept card payments?',
      answer: "No, we don't need quotes emailed anywhere.",
      answerAssessment: 'clear',
      extractedFacts: [],
      declinedGapIds: ['missing:0'],
    },
  ];

  const result = run({
    findings: GAPS.payment,
    turns: legacyTurns,
    answer: "Thanks, that's all.",
    payload: {},
  });

  assert.equal(result.status, 'needs_freelancer_review');
  assert.ok(
    result.report.stillUnresolved.some((t) => /Payment gateway/i.test(t)),
    'Unrelated legacy decline must not remove the open gap from review'
  );
});

test('H-03.7 legacy decline without backend metadata for the gap cannot authorise a decline', () => {
  const turn = {
    answer: "No, we don't need card payments.",
    answerAssessment: 'clear',
    declinedGapIds: ['missing:0'],
  };

  const withoutRegistry = collectLegacyGapOutcomes([turn], []);
  assert.equal(withoutRegistry.declined.size, 0);

  const wrongGapRegistry = [
    {
      gapId: 'missing:1',
      topic: 'Email destination for quote requests',
      description: 'Required to route new leads.',
    },
  ];
  const mismatched = collectLegacyGapOutcomes([turn], wrongGapRegistry);
  assert.equal(mismatched.declined.size, 0);

  const matching = collectLegacyGapOutcomes([turn], [
    {
      gapId: 'missing:0',
      topic: 'Payment gateway and provider',
      description: 'Required to take card payments.',
    },
  ]);
  assert.deepEqual([...matching.declined], ['missing:0']);
});

test('H-03.8 a related, explicit legacy decline still closes its gap', () => {
  const legacyTurns = [
    {
      id: 't1',
      turnNumber: 1,
      question: 'Can you accept card payments?',
      answer: "No, we don't need card payments for this project.",
      answerAssessment: 'clear',
      extractedFacts: [],
      declinedGapIds: ['missing:0'],
    },
  ];

  const result = run({
    findings: GAPS.payment,
    turns: legacyTurns,
    answer: "Thanks, that's all.",
    payload: {},
  });

  assert.equal(result.status, 'completed');
  assert.equal(result.report.stillUnresolved.length, 0);
});
