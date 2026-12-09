import test from 'node:test';
import assert from 'node:assert/strict';
import { validateAndAdvanceInterviewTurn } from '../src/validators/interviewValidator.js';

const FINDINGS = {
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
  email: {
    confirmed: [],
    unclear: [],
    missing: [
      {
        id: 'm1',
        topic: 'Email destination for quote requests',
        reason: 'Required to route new leads.',
      },
    ],
  },
};

function makeSession(findings) {
  return {
    id: 'sess-fallback',
    briefId: 'brief-fallback',
    status: 'in_progress',
    version: 1,
    maxTurns: 12,
    currentQuestion: {
      id: 'q1',
      turnNumber: 1,
      question: 'How should this work?',
      plainExplanation: 'Checks the requirement.',
      priority: 'high',
      targetSummary: 'Requirement',
    },
    turns: [],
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

function run({ findings, answer, payload }) {
  return validateAndAdvanceInterviewTurn({
    rawAiText: aiPayload(payload),
    session: makeSession(findings),
    answer,
    idempotencyKey: `k-${Math.random()}`,
    strict: false,
    findings,
    clarificationQuestions: [],
  });
}

const CONFIRMED_FACTS = [
  {
    statement: 'Payments will use Stripe.',
    evidenceQuote: 'Use Stripe for payments',
    status: 'confirmed',
  },
  {
    statement: 'New quote requests should be emailed to sales@example.com.',
    evidenceQuote: 'sales@example.com',
    status: 'confirmed',
  },
];

const ANSWER =
  'Use Stripe for payments. New quote requests should be emailed to sales@example.com.';

test('M-02.1 an unevaluated gap covered by confirmed interview facts is not re-opened', () => {
  const result = run({
    findings: FINDINGS.paymentAndEmail,
    answer: ANSWER,
    payload: {
      extractedFacts: CONFIRMED_FACTS,
      gapEvaluations: [
        {
          gapId: 'missing:0',
          status: 'resolved',
          evidenceClauseIndices: [0],
          supportingFactIndices: [0],
          reasoning: 'Stripe settles the payment provider.',
        },
        // missing:1 is not evaluated by the model at all.
      ],
    },
  });

  const emailGap = result.report.gapStatuses.find((g) => g.gapId === 'missing:1');
  assert.equal(emailGap.evaluated, false);
  assert.equal(result.status, 'completed');
  assert.equal(result.report.stillUnresolved.length, 0);
});

test('M-02.2 an explicitly unresolved gap is still fail-closed despite keyword overlap', () => {
  const result = run({
    findings: FINDINGS.paymentAndEmail,
    answer: ANSWER,
    payload: {
      extractedFacts: CONFIRMED_FACTS,
      gapEvaluations: [
        {
          gapId: 'missing:0',
          status: 'resolved',
          evidenceClauseIndices: [0],
          supportingFactIndices: [0],
          reasoning: 'Stripe settles the payment provider.',
        },
        {
          gapId: 'missing:1',
          status: 'unresolved',
          reasoning: 'Model says the email destination is still open.',
        },
      ],
    },
  });

  assert.equal(
    result.report.gapStatuses.find((g) => g.gapId === 'missing:1').status,
    'unresolved'
  );
  assert.equal(result.status, 'needs_freelancer_review');
  assert.ok(result.report.stillUnresolved.some((t) => /Email destination/i.test(t)));
});

test('M-02.3 the legacy path keeps its existing confirmed-topics fallback', () => {
  const result = run({
    findings: FINDINGS.email,
    answer: 'New quote requests should be emailed to sales@example.com.',
    payload: {
      extractedFacts: [
        {
          statement: 'New quote requests should be emailed to sales@example.com.',
          evidenceQuote: 'sales@example.com',
          status: 'confirmed',
        },
      ],
    },
  });

  assert.equal(result.status, 'completed');
  assert.equal(result.report.stillUnresolved.length, 0);
});
