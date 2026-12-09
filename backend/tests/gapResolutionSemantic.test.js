import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGapRegistry,
  validateAndAdvanceInterviewTurn,
} from '../src/validators/interviewValidator.js';

const GAPS = {
  payment: {
    confirmed: [],
    unclear: [],
    missing: [
      { id: 'm1', topic: 'Payment gateway and provider', reason: 'Required to take card payments.' },
    ],
  },
  paymentAndEmail: {
    confirmed: [],
    unclear: [],
    missing: [
      { id: 'm1', topic: 'Payment gateway and provider', reason: 'Required to take card payments.' },
      { id: 'm2', topic: 'Email destination for quote requests', reason: 'Required to route new leads.' },
    ],
  },
  auth: {
    confirmed: [],
    unclear: [
      { id: 'u1', statement: 'Authentication method', ambiguity: 'Login approach is unclear.' },
    ],
    missing: [],
  },
};

function makeSession(findings, turns = []) {
  return {
    id: 'sess-semantic',
    briefId: 'brief-semantic',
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
    // Unused by the validator; kept for shape parity with persisted sessions.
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

test('1. A gap can be resolved using completely different client wording', () => {
  const result = run({
    findings: GAPS.payment,
    answer: "We'll take card payments through Stripe.",
    payload: {
      extractedFacts: [
        {
          statement: 'Client will take card payments through Stripe.',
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
          reasoning: 'Stripe settles the payment provider question.',
        },
      ],
    },
  });

  assert.equal(gapStatus(result, 'missing:0').status, 'resolved');
  assert.equal(result.status, 'completed');
  assert.equal(result.report.stillUnresolved.length, 0);
});

test('2. Two gaps can be resolved in one answer with separate evidence', () => {
  const result = run({
    findings: GAPS.paymentAndEmail,
    answer: 'Use Stripe for payments. Send new leads to sales@example.com.',
    payload: {
      extractedFacts: [
        {
          statement: 'Payments will use Stripe.',
          evidenceQuote: 'Use Stripe for payments',
          status: 'confirmed',
        },
        {
          statement: 'Leads should go to sales@example.com.',
          evidenceQuote: 'sales@example.com',
          status: 'confirmed',
        },
      ],
      gapEvaluations: [
        {
          gapId: 'missing:0',
          status: 'resolved',
          evidenceClauseIndices: [0],
          supportingFactIndices: [0],
          reasoning: 'Stripe is the payment provider.',
        },
        {
          gapId: 'missing:1',
          status: 'resolved',
          evidenceClauseIndices: [1],
          supportingFactIndices: [1],
          reasoning: 'Sales inbox is the destination.',
        },
      ],
    },
  });

  assert.equal(gapStatus(result, 'missing:0').status, 'resolved');
  assert.equal(gapStatus(result, 'missing:1').status, 'resolved');
  assert.equal(result.status, 'completed');
});

test('3. An unrelated answer cannot silently close an open gap even if a keyword appears', () => {
  const result = run({
    findings: GAPS.paymentAndEmail,
    answer: 'We will use Stripe for payments and email the destination to our sales inbox.',
    payload: {
      extractedFacts: [
        {
          statement: 'Payments will use Stripe.',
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
          reasoning: 'Payment provider settled.',
        },
        {
          gapId: 'missing:1',
          status: 'unresolved',
          supportingFactIndices: [],
          reasoning: 'No destination address was supplied, only an incidental mention of email.',
        },
      ],
    },
  });

  assert.equal(gapStatus(result, 'missing:0').status, 'resolved');
  assert.equal(gapStatus(result, 'missing:1').status, 'unresolved');
  assert.equal(result.status, 'needs_freelancer_review');
  assert.ok(
    result.report.stillUnresolved.some((t) => /Email destination/i.test(t)),
    'Open gap must remain visible'
  );
});

test('4. An explicit decline marks the gap declined without creating a requirement', () => {
  const result = run({
    findings: GAPS.paymentAndEmail,
    answer: "No, we don't need quotes emailed anywhere.",
    payload: {
      gapEvaluations: [
        {
          gapId: 'missing:1',
          status: 'declined',
          // H-03: terminal states must cite evidence for this gap.
          evidenceClauseIndices: [0],
          reasoning: 'Client explicitly refused emailed quotes.',
        },
        {
          gapId: 'missing:0',
          status: 'unresolved',
          reasoning: 'Payment provider not discussed.',
        },
      ],
    },
  });

  assert.equal(gapStatus(result, 'missing:1').status, 'declined');
  assert.equal(result.report.confirmedFromInterview.length, 0);
  // The decline is recorded, but the still-open payment gap requires review.
  assert.equal(result.status, 'needs_freelancer_review');
});

test('5. A deferred decision stays open and is not treated as a decline', () => {
  const result = run({
    findings: GAPS.payment,
    answer: "We'll decide the payment provider later.",
    payload: {
      gapEvaluations: [
        {
          gapId: 'missing:0',
          status: 'deferred',
          // H-03: deferrals must cite evidence for this gap as well.
          evidenceClauseIndices: [0],
          reasoning: 'Client postponed the decision.',
        },
      ],
    },
  });

  const gap = gapStatus(result, 'missing:0');
  assert.equal(gap.status, 'deferred');
  assert.equal(result.status, 'needs_freelancer_review');
  assert.ok(result.report.stillUnresolved.some((t) => /Payment gateway/i.test(t)));
});

test('6. A vague answer can neither resolve nor decline a gap', () => {
  const result = run({
    findings: GAPS.payment,
    answer: 'Maybe, not sure yet, could be something simple.',
    payload: {
      answerAssessment: 'vague',
      extractedFacts: [
        {
          statement: 'Client is unsure about payments.',
          evidenceQuote: 'not sure yet',
          status: 'confirmed',
        },
      ],
      gapEvaluations: [
        {
          gapId: 'missing:0',
          status: 'resolved',
          evidenceQuote: 'not sure yet',
          supportingFactIndices: [0],
          reasoning: 'Should be downgraded.',
        },
        {
          gapId: 'missing:1',
          status: 'declined',
          reasoning: 'Should never be treated as declined.',
        },
      ],
    },
  });

  assert.equal(gapStatus(result, 'missing:0').status, 'unresolved');
  assert.equal(result.report.confirmedFromInterview.length, 0);
  assert.equal(result.status, 'needs_freelancer_review');
});

test('7. Fabricated evidence cannot resolve a gap', () => {
  const result = run({
    findings: GAPS.payment,
    answer: 'We take card payments through Stripe.',
    payload: {
      extractedFacts: [
        {
          statement: 'Payments will use Stripe.',
          evidenceQuote: 'Stripe',
          status: 'confirmed',
        },
      ],
      gapEvaluations: [
        {
          gapId: 'missing:0',
          status: 'resolved',
          evidenceQuote: 'We will definitely use PayPal',
          supportingFactIndices: [0],
          reasoning: 'Quote does not exist in the answer.',
        },
      ],
    },
  });

  assert.equal(gapStatus(result, 'missing:0').status, 'unresolved');
  assert.equal(result.status, 'needs_freelancer_review');
});

test('8. An unknown gap id is ignored and cannot affect another gap', () => {
  const result = run({
    findings: GAPS.paymentAndEmail,
    answer: 'Use Stripe for payments.',
    payload: {
      extractedFacts: [
        {
          statement: 'Payments will use Stripe.',
          evidenceQuote: 'Stripe',
          status: 'confirmed',
        },
      ],
      gapEvaluations: [
        {
          gapId: 'missing:99',
          status: 'resolved',
          evidenceQuote: 'Stripe',
          supportingFactIndices: [0],
          reasoning: 'Invented gap id.',
        },
        {
          gapId: 'missing:0',
          status: 'unresolved',
          reasoning: 'Not settled.',
        },
      ],
    },
  });

  assert.equal(gapStatus(result, 'missing:99'), undefined);
  assert.equal(gapStatus(result, 'missing:0').status, 'unresolved');
  assert.equal(result.status, 'needs_freelancer_review');
});

test('9. Legacy sessions without structured evaluations keep working', () => {
  const legacyTurns = [
    {
      id: 't1',
      turnNumber: 1,
      question: 'How will clients pay?',
      answer: 'We will use Stripe for card payments.',
      answerAssessment: 'clear',
      extractedFacts: [
        {
          id: 'f1',
          turnId: 't1',
          statement: 'Payments will use Stripe.',
          status: 'confirmed',
          evidenceQuote: 'Stripe',
        },
      ],
      resolvedGapIds: ['missing:0'],
    },
  ];

  const result = run({
    findings: GAPS.payment,
    turns: legacyTurns,
    answer: 'Yes, Stripe is confirmed.',
    payload: {
      extractedFacts: [
        {
          statement: 'Stripe is confirmed as the payment provider.',
          evidenceQuote: 'Stripe is confirmed',
          status: 'confirmed',
        },
      ],
    },
  });

  assert.equal(result.status, 'completed');
  assert.equal(result.report.stillUnresolved.length, 0);
});

test('10. AI recommendations never become confirmed requirements through gap resolution', () => {
  const result = run({
    findings: GAPS.payment,
    answer: 'Not sure yet.',
    payload: {
      answerAssessment: 'vague',
      gapEvaluations: [
        {
          gapId: 'missing:0',
          status: 'resolved',
          reasoning: 'Model claims the recommendation settles it.',
        },
      ],
      reportSummary: {
        stillUnresolved: [],
        unresolvedItems: [],
        aiRecommendations: [
          {
            category: 'Payments',
            recommendation: 'Use Stripe Checkout as the default provider.',
            rationale: 'Lowest effort for a small launch.',
            impact: 'medium',
            status: 'awaiting_freelancer_decision',
            basedOn: 'No client decision yet.',
          },
        ],
        suggestedTitle: 'Project',
        suggestedSummary: 'Project summary.',
        suggestedDeliverables: [],
      },
    },
  });

  assert.equal(gapStatus(result, 'missing:0').status, 'unresolved');
  assert.equal(result.report.confirmedFromInterview.length, 0);
  assert.equal(result.report.aiRecommendations.length, 1);
  assert.equal(result.report.aiRecommendations[0].status, 'awaiting_freelancer_decision');
  assert.equal(result.status, 'needs_freelancer_review');
});

// --- H-02: gap evidence is fail-closed -------------------------------------------------

test('H-02.1 fabricated evidenceQuote plus a valid clause index is downgraded to unresolved', () => {
  const result = run({
    findings: GAPS.payment,
    answer: 'We take card payments through Stripe.',
    payload: {
      extractedFacts: [
        {
          statement: 'Payments use Stripe.',
          evidenceQuote: 'Stripe',
          status: 'confirmed',
        },
      ],
      gapEvaluations: [
        {
          gapId: 'missing:0',
          status: 'resolved',
          evidenceQuote: 'We will use PayPal definitely',
          evidenceClauseIndices: [0],
          supportingFactIndices: [0],
          reasoning: 'Fabricated quote smuggled through a valid clause index.',
        },
      ],
    },
  });

  const gap = gapStatus(result, 'missing:0');
  assert.equal(gap.status, 'unresolved');
  assert.equal(gap.evidenceQuote, null);
  assert.deepEqual(gap.supportingFactIds, []);
  assert.equal(result.status, 'needs_freelancer_review');
  assert.ok(result.report.stillUnresolved.some((t) => /Payment gateway/i.test(t)));
});

test('H-02.2 fabricated evidenceQuote with a valid confirmed fact is downgraded to unresolved', () => {
  const result = run({
    findings: GAPS.payment,
    answer: 'We take card payments through Stripe.',
    payload: {
      extractedFacts: [
        {
          statement: 'Payments use Stripe.',
          evidenceQuote: 'Stripe',
          status: 'confirmed',
        },
      ],
      gapEvaluations: [
        {
          gapId: 'missing:0',
          status: 'resolved',
          evidenceQuote: 'PayPal is the provider',
          supportingFactIndices: [0],
          reasoning: 'Quote is absent from the answer.',
        },
      ],
    },
  });

  assert.equal(gapStatus(result, 'missing:0').status, 'unresolved');
  assert.equal(result.status, 'needs_freelancer_review');
});

test('H-02.3 verbatim evidenceQuote with a valid clause index still resolves', () => {
  const result = run({
    findings: GAPS.payment,
    answer: 'We take card payments through Stripe.',
    payload: {
      extractedFacts: [
        {
          statement: 'Payments use Stripe.',
          evidenceQuote: 'Stripe',
          status: 'confirmed',
        },
      ],
      gapEvaluations: [
        {
          gapId: 'missing:0',
          status: 'resolved',
          evidenceQuote: 'Stripe',
          evidenceClauseIndices: [0],
          supportingFactIndices: [0],
          reasoning: 'Stripe is named in the answer.',
        },
      ],
    },
  });

  const gap = gapStatus(result, 'missing:0');
  assert.equal(gap.status, 'resolved');
  assert.equal(gap.evidenceQuote, 'Stripe');
  assert.equal(gap.supportingFactIds.length, 1);
  assert.equal(
    gap.supportingFactIds[0],
    result.report.confirmedFromInterview[0].id,
    'Resolved gap must cite the confirmed interview fact id'
  );
  assert.equal(result.status, 'completed');
});

test('H-02.4 out-of-range clause index without a quote cannot resolve a gap', () => {
  const result = run({
    findings: GAPS.payment,
    answer: 'We take card payments through Stripe.',
    payload: {
      extractedFacts: [
        {
          statement: 'Payments use Stripe.',
          evidenceQuote: 'Stripe',
          status: 'confirmed',
        },
      ],
      gapEvaluations: [
        {
          gapId: 'missing:0',
          status: 'resolved',
          evidenceClauseIndices: [7],
          supportingFactIndices: [0],
          reasoning: 'Only an out-of-bounds index was supplied.',
        },
      ],
    },
  });

  assert.equal(gapStatus(result, 'missing:0').status, 'unresolved');
  assert.equal(result.status, 'needs_freelancer_review');
});

test('H-02.5 valid clause evidence without an optional quote still follows the clause policy', () => {
  const result = run({
    findings: GAPS.payment,
    answer: 'Use Stripe for payments. Send new leads to sales@example.com.',
    payload: {
      extractedFacts: [
        {
          statement: 'Payments use Stripe.',
          evidenceQuote: 'Use Stripe for payments',
          status: 'confirmed',
        },
      ],
      gapEvaluations: [
        {
          gapId: 'missing:0',
          status: 'resolved',
          evidenceClauseIndices: [0],
          supportingFactIndices: [0],
          reasoning: 'Clause 0 names the payment provider.',
        },
      ],
    },
  });

  assert.equal(gapStatus(result, 'missing:0').status, 'resolved');
  assert.equal(result.status, 'completed');
});

test('H-02.6 fabricated extracted-fact quotes are still rejected with 502 AI_UNSUPPORTED_QUOTE', () => {
  assert.throws(
    () =>
      validateAndAdvanceInterviewTurn({
        rawAiText: aiPayload({
          extractedFacts: [
            {
              statement: 'Payments use PayPal.',
              evidenceQuote: 'PayPal is definitely the provider',
              status: 'confirmed',
            },
          ],
          gapEvaluations: [
            {
              gapId: 'missing:0',
              status: 'resolved',
              evidenceClauseIndices: [0],
              supportingFactIndices: [0],
              reasoning: 'Fact quote is not in the answer.',
            },
          ],
        }),
        session: makeSession(GAPS.payment),
        answer: 'We take card payments through Stripe.',
        idempotencyKey: 'h02-fact-quote',
        strict: true,
        findings: GAPS.payment,
        clarificationQuestions: [],
      }),
    (err) => err.code === 'AI_UNSUPPORTED_QUOTE' && err.statusCode === 502
  );
});

test('H-02.7 A resolved classification still needs at least one valid evidence form', () => {
  const result = run({
    findings: GAPS.payment,
    answer: 'We take card payments through Stripe.',
    payload: {
      extractedFacts: [
        {
          statement: 'Payments use Stripe.',
          evidenceQuote: 'Stripe',
          status: 'confirmed',
        },
      ],
      gapEvaluations: [
        {
          gapId: 'missing:0',
          status: 'resolved',
          supportingFactIndices: [0],
          reasoning: 'No quote and no clause indices were supplied.',
        },
      ],
    },
  });

  assert.equal(gapStatus(result, 'missing:0').status, 'unresolved');
  assert.equal(result.status, 'needs_freelancer_review');
});

test('Registry resolves persisted findingId targets into deterministic gap ids', () => {
  const findings = GAPS.paymentAndEmail;
  const questions = [
    {
      id: 'q1',
      priority: 'high',
      question: 'Which payment provider?',
      rationale: 'Needed.',
      target: { kind: 'missing', findingId: 'm1' },
    },
    {
      id: 'q2',
      priority: 'high',
      question: 'Where should leads go?',
      rationale: 'Needed.',
      target: { kind: 'missing', findingId: 'm2' },
    },
  ];

  const registry = buildGapRegistry({ findings, clarificationQuestions: questions });
  assert.deepEqual(
    registry.map((g) => g.gapId).sort(),
    ['missing:0', 'missing:1']
  );
  assert.deepEqual(registry.find((g) => g.gapId === 'missing:0').questionIds, ['q1']);
  assert.deepEqual(registry.find((g) => g.gapId === 'missing:1').questionIds, ['q2']);
});
