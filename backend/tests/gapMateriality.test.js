import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGapRegistry,
  validateAndAdvanceInterviewTurn,
} from '../src/validators/interviewValidator.js';

const FINDINGS = {
  refund: {
    confirmed: [],
    unclear: [],
    missing: [
      {
        id: 'm1',
        topic: 'Refund and cancellation policy',
        reason: 'Determines what happens when a booking is cancelled.',
      },
    ],
  },
  mixed: {
    confirmed: [],
    unclear: [],
    missing: [
      {
        id: 'm1',
        topic: 'Content migration plan',
        reason: 'Needed to move existing pages safely.',
      },
      {
        id: 'm2',
        topic: 'Optional dark mode toggle',
        reason: 'Nice to have, purely cosmetic.',
      },
    ],
  },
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
};

function makeSession(findings) {
  return {
    id: 'sess-materiality',
    briefId: 'brief-materiality',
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

test('M-01.1 a material gap without whitelisted keywords is registered', () => {
  const registry = buildGapRegistry({ findings: FINDINGS.refund });
  assert.deepEqual(
    registry.map((g) => g.gapId),
    ['missing:0']
  );
  assert.equal(registry[0].topic, 'Refund and cancellation policy');
});

test('M-01.2 explicitly optional/cosmetic findings are still excluded', () => {
  const registry = buildGapRegistry({ findings: FINDINGS.mixed });
  assert.deepEqual(
    registry.map((g) => g.gapId),
    ['missing:0']
  );
  assert.equal(registry[0].topic, 'Content migration plan');
});

test('M-01.3 a non-whitelisted material gap reaches freelancer review', () => {
  const result = run({
    findings: FINDINGS.refund,
    answer: 'Nothing to add on that.',
    payload: {
      gapEvaluations: [
        {
          gapId: 'missing:0',
          status: 'unresolved',
          reasoning: 'Refund policy was never settled.',
        },
      ],
    },
  });

  assert.equal(result.status, 'needs_freelancer_review');
  assert.ok(result.report.stillUnresolved.some((t) => /Refund and cancellation/i.test(t)));
});

test('M-01.4 the legacy reconciliation path also keeps a non-whitelisted gap open', () => {
  const result = run({
    findings: FINDINGS.refund,
    answer: "Thanks, that's all.",
    payload: {},
  });

  assert.equal(result.status, 'needs_freelancer_review');
  assert.ok(result.report.stillUnresolved.some((t) => /Refund and cancellation/i.test(t)));
});

test('M-01.5 keyword-bearing gaps keep their previous behaviour', () => {
  const registry = buildGapRegistry({ findings: FINDINGS.payment });
  assert.deepEqual(
    registry.map((g) => g.gapId),
    ['missing:0']
  );
});
