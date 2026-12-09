import test from 'node:test';
import assert from 'node:assert/strict';
import { validateAndAdvanceInterviewTurn } from '../src/validators/interviewValidator.js';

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

function makeSession(findings) {
  return {
    id: 'sess-relevance',
    briefId: 'brief-relevance',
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

function gapStatus(result, gapId) {
  return (result.report.gapStatuses || []).find((g) => g.gapId === gapId);
}

test('H-01.1 verbatim evidence about a different topic cannot resolve a gap', () => {
  const result = run({
    findings: GAPS.payment,
    answer: 'Send new leads to sales@example.com.',
    payload: {
      extractedFacts: [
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
          evidenceQuote: 'sales@example.com',
          supportingFactIndices: [0],
          reasoning: 'Verbatim, but about email routing rather than payments.',
        },
      ],
    },
  });

  assert.equal(gapStatus(result, 'missing:0').status, 'unresolved');
  assert.equal(result.report.confirmedFromInterview.length, 1);
  assert.equal(result.status, 'needs_freelancer_review');
  assert.ok(result.report.stillUnresolved.some((t) => /Payment gateway/i.test(t)));
});

test('H-01.2 a relevant confirmed fact with irrelevant cited evidence cannot resolve a gap', () => {
  const result = run({
    findings: GAPS.payment,
    answer: 'Stripe is being considered. Send leads to sales@example.com.',
    payload: {
      extractedFacts: [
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
          reasoning: 'Evidence mentions the provider, but the fact is about email.',
        },
      ],
    },
  });

  assert.equal(gapStatus(result, 'missing:0').status, 'unresolved');
  assert.equal(result.status, 'needs_freelancer_review');
});

test('H-01.3 evidence relevant to the gap still resolves even with a short quote (Stripe)', () => {
  const result = run({
    findings: GAPS.payment,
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
          reasoning: 'Stripe is the payment provider.',
        },
      ],
    },
  });

  assert.equal(gapStatus(result, 'missing:0').status, 'resolved');
  assert.equal(result.status, 'completed');
});

test('H-01.4 an email address is relevant evidence for a destination gap', () => {
  const result = run({
    findings: GAPS.email,
    answer: 'Send new leads to sales@example.com.',
    payload: {
      extractedFacts: [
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
          evidenceQuote: 'sales@example.com',
          supportingFactIndices: [0],
          reasoning: 'Sales inbox is the email destination.',
        },
      ],
    },
  });

  assert.equal(gapStatus(result, 'missing:0').status, 'resolved');
  assert.equal(result.status, 'completed');
});

test('H-01.5 relevance is checked per gap when two gaps are evaluated together', () => {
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
          reasoning: 'Stripe settles the payment provider.',
        },
        {
          gapId: 'missing:1',
          status: 'resolved',
          // Payment evidence and the payment fact cannot settle the email gap.
          evidenceClauseIndices: [0],
          supportingFactIndices: [0],
          reasoning: 'Borrowed the payment evidence for the email gap.',
        },
      ],
    },
  });

  assert.equal(gapStatus(result, 'missing:0').status, 'resolved');
  assert.equal(gapStatus(result, 'missing:1').status, 'unresolved');
  assert.equal(result.status, 'needs_freelancer_review');
  assert.ok(result.report.stillUnresolved.some((t) => /Email destination/i.test(t)));
});
