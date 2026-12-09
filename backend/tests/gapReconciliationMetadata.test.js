import test from 'node:test';
import assert from 'node:assert/strict';
import { validateAndAdvanceInterviewTurn } from '../src/validators/interviewValidator.js';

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

function makeSession() {
  return {
    id: 'sess-metadata',
    briefId: 'brief-metadata',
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

function run(payloadOverrides) {
  return validateAndAdvanceInterviewTurn({
    rawAiText: aiPayload(payloadOverrides),
    session: makeSession(),
    answer: 'Not decided yet.',
    idempotencyKey: `k-${Math.random()}`,
    strict: false,
    findings: FINDINGS,
    clarificationQuestions: [],
  });
}

test('M-03.1 a raw unresolved item gains gap id and resolution status on dedupe', () => {
  const result = run({
    gapEvaluations: [
      {
        gapId: 'missing:0',
        status: 'unresolved',
        reasoning: 'Client has not chosen a provider.',
      },
    ],
    reportSummary: {
      stillUnresolved: ['Payment gateway and provider'],
      unresolvedItems: [],
      aiRecommendations: [],
      suggestedTitle: 'Project',
      suggestedSummary: 'Project summary.',
      suggestedDeliverables: [],
    },
  });

  const matches = result.report.unresolvedItems.filter((u) =>
    /Payment gateway/i.test(u.topic)
  );
  assert.equal(matches.length, 1, 'dedupe must not drop or duplicate the gap');
  assert.equal(matches[0].gapId, 'missing:0');
  assert.equal(matches[0].resolutionStatus, 'unresolved');
  assert.equal(matches[0].impact, 'high');
  assert.equal(matches[0].reasoning, 'Client has not chosen a provider.');
  assert.equal(result.status, 'needs_freelancer_review');
});

test('M-03.2 an existing tracked gap keeps its id and gains deferred status', () => {
  const result = run({
    gapEvaluations: [
      {
        gapId: 'missing:0',
        status: 'deferred',
        evidenceClauseIndices: [0],
        reasoning: 'Client postponed the decision.',
      },
    ],
    reportSummary: {
      stillUnresolved: [],
      unresolvedItems: [
        {
          topic: 'Payment gateway and provider',
          status: 'awaiting_client_clarification',
          impact: 'medium',
        },
      ],
      aiRecommendations: [],
      suggestedTitle: 'Project',
      suggestedSummary: 'Project summary.',
      suggestedDeliverables: [],
    },
  });

  const matches = result.report.unresolvedItems.filter((u) =>
    /Payment gateway/i.test(u.topic)
  );
  assert.equal(matches.length, 1);
  assert.equal(matches[0].gapId, 'missing:0');
  assert.equal(matches[0].resolutionStatus, 'deferred');
  assert.equal(matches[0].impact, 'high', 'backend high impact must win');
  assert.equal(result.status, 'needs_freelancer_review');
});

test('M-03.3 metadata is not duplicated when the gap id already matches', () => {
  const result = run({
    gapEvaluations: [
      {
        gapId: 'missing:0',
        status: 'unresolved',
        reasoning: 'Still open.',
      },
    ],
  });

  const withGapId = result.report.unresolvedItems.filter(
    (u) => u.gapId === 'missing:0'
  );
  assert.equal(withGapId.length, 1);
  assert.equal(withGapId[0].resolutionStatus, 'unresolved');
  assert.equal(result.report.stillUnresolved.length, 1);
});
