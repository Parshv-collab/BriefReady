import test from 'node:test';
import assert from 'node:assert/strict';
import {
  segmentClientAnswer,
  validateAndAdvanceInterviewTurn,
} from '../src/validators/interviewValidator.js';

const baseSession = {
  id: '00000000-0000-4000-8000-000000000001',
  briefId: '00000000-0000-4000-8000-000000000002',
  status: 'in_progress',
  version: 1,
  maxTurns: 12,
  turns: [],
  currentQuestion: {
    id: '00000000-0000-4000-8000-000000000003',
    turnNumber: 1,
    question: 'How should patients sign in?',
    plainExplanation: 'Email code or password.',
    priority: 'high',
    targetSummary: 'Patient login',
  },
  report: null,
  startedAt: null,
};

function makePayload(overrides = {}) {
  return JSON.stringify({
    extractedFacts: [
      {
        statement: 'Patients sign in with an email code.',
        evidenceQuote: 'email code',
        status: 'confirmed',
      },
    ],
    answerAssessment: 'clear',
    assessmentNote: 'Client clearly specified email code.',
    decision: 'ask_next',
    nextQuestion: {
      question: 'Should patients pay invoices online?',
      plainExplanation: 'Online card payments vs PDF viewing only.',
      priority: 'medium',
      targetSummary: 'Online payments',
    },
    reportSummary: {
      stillUnresolved: ['Invoice payment'],
      suggestedTitle: 'Patient Portal',
      suggestedSummary: 'Portal with email code login.',
      suggestedDeliverables: [
        {
          title: 'Email code login flow',
          sourceConfirmedFactIndex: 0,
          notes: '',
        },
      ],
    },
    ...overrides,
  });
}

test('1. Exact evidenceQuote is accepted and provenance is attached to report', () => {
  const answer = 'Patients should sign in using an email code.';
  const result = validateAndAdvanceInterviewTurn({
    rawAiText: makePayload(),
    session: baseSession,
    answer,
    idempotencyKey: 'k1',
  });

  assert.equal(result.turns[0].answer, answer);
  assert.equal(result.report.confirmedFromInterview.length, 1);
  assert.equal(result.report.confirmedFromInterview[0].evidenceQuote, 'email code');
  assert.equal(result.report.confirmedFromInterview[0].turnId, result.turns[0].id);
});

test('2. Fabricated or altered evidenceQuote is rejected with 502 AI_UNSUPPORTED_QUOTE', () => {
  assert.throws(
    () =>
      validateAndAdvanceInterviewTurn({
        rawAiText: makePayload(),
        session: baseSession,
        answer: 'Patients should sign in using an Email Code.', // altered casing
        idempotencyKey: 'k2',
      }),
    (err) => err.code === 'AI_UNSUPPORTED_QUOTE' && err.statusCode === 502
  );
});

test('3. Missing evidenceQuote is rejected with 502 AI_INCOMPLETE_SCHEMA', () => {
  const payload = JSON.parse(makePayload());
  delete payload.extractedFacts[0].evidenceQuote;

  assert.throws(
    () =>
      validateAndAdvanceInterviewTurn({
        rawAiText: JSON.stringify(payload),
        session: baseSession,
        answer: 'Patients should sign in using an email code.',
        idempotencyKey: 'k3',
      }),
    (err) => err.code === 'AI_INCOMPLETE_SCHEMA' && err.statusCode === 502
  );
});

test('4. Vague answer cannot produce confirmed facts (downgraded to unclear)', () => {
  const answer = 'Just make it simple and fast.';
  const payload = makePayload({
    extractedFacts: [
      {
        statement: 'Client prefers a simple and fast experience.',
        evidenceQuote: 'simple and fast',
        status: 'confirmed', // AI wrongly marked confirmed on vague answer
      },
    ],
    answerAssessment: 'vague',
    assessmentNote: 'Does not specify a concrete login method.',
    reportSummary: {
      stillUnresolved: ['Patient login method'],
      suggestedTitle: 'Patient Portal',
      suggestedSummary: 'Patient portal.',
      suggestedDeliverables: [],
    },
  });

  const result = validateAndAdvanceInterviewTurn({
    rawAiText: payload,
    session: baseSession,
    answer,
    idempotencyKey: 'k4',
  });

  assert.equal(result.turns[0].extractedFacts[0].status, 'unclear');
  assert.ok(result.turns[0].extractedFacts[0].ambiguity);
  assert.equal(result.report.confirmedFromInterview.length, 0);
  assert.equal(
    result.report.stillUnresolved.includes('Client prefers a simple and fast experience.'),
    true
  );
});

test('5. Contradictory answer cannot produce confirmed facts', () => {
  const answer = 'Actually no login, wait maybe password login.';
  const payload = makePayload({
    extractedFacts: [
      {
        statement: 'Password login requested.',
        evidenceQuote: 'password login',
        status: 'confirmed',
      },
    ],
    answerAssessment: 'contradictory',
    assessmentNote: 'Client contradicted themselves about login.',
    reportSummary: {
      stillUnresolved: ['Whether login is required'],
      suggestedTitle: 'Patient Portal',
      suggestedSummary: 'Patient portal.',
      suggestedDeliverables: [],
    },
  });

  const result = validateAndAdvanceInterviewTurn({
    rawAiText: payload,
    session: baseSession,
    answer,
    idempotencyKey: 'k5',
  });

  assert.equal(result.turns[0].extractedFacts[0].status, 'unclear');
  assert.equal(result.report.confirmedFromInterview.length, 0);
});

test('6. Incomplete answer can produce directly supported confirmed facts while keeping unanswered parts unresolved', () => {
  const answer = 'Use an email code for login, not sure about invoices yet.';
  const payload = makePayload({
    extractedFacts: [
      {
        statement: 'Patients sign in with an email code.',
        evidenceQuote: 'email code',
        status: 'confirmed',
      },
    ],
    answerAssessment: 'incomplete',
    assessmentNote: 'Login confirmed; invoice handling still open.',
  });

  const result = validateAndAdvanceInterviewTurn({
    rawAiText: payload,
    session: baseSession,
    answer,
    idempotencyKey: 'k6',
  });

  assert.equal(result.report.confirmedFromInterview.length, 1);
  assert.equal(result.report.stillUnresolved.includes('Invoice payment'), true);
});

test('7 & 8. AI cannot fabricate confirmedFromInterview or inject original-request items into reportSummary', () => {
  const payload = JSON.parse(makePayload());
  // Attempting to smuggle an arbitrary confirmedFromInterview field fails strict schema
  payload.reportSummary.confirmedFromInterview = ['Fabricated from original request'];

  assert.throws(
    () =>
      validateAndAdvanceInterviewTurn({
        rawAiText: JSON.stringify(payload),
        session: baseSession,
        answer: 'Patients should sign in using an email code.',
        idempotencyKey: 'k7',
      }),
    (err) => err.code === 'AI_INCOMPLETE_SCHEMA' && err.statusCode === 502
  );
});

test('9. Unsupported deliverables (referencing unclear fact) are rejected with 502 AI_UNGROUNDED_DELIVERABLE', () => {
  const payload = makePayload({
    extractedFacts: [
      {
        statement: 'Maybe email code.',
        evidenceQuote: 'email code',
        status: 'unclear',
        ambiguity: 'Tentative.',
      },
    ],
    answerAssessment: 'vague',
    reportSummary: {
      stillUnresolved: ['Login'],
      suggestedTitle: 'Patient Portal',
      suggestedSummary: 'Patient portal.',
      suggestedDeliverables: [
        {
          title: 'Email code login',
          sourceConfirmedFactIndex: 0,
          notes: '',
        },
      ],
    },
  });

  assert.throws(
    () =>
      validateAndAdvanceInterviewTurn({
        rawAiText: payload,
        session: baseSession,
        answer: 'Maybe email code.',
        idempotencyKey: 'k9',
      }),
    (err) => err.code === 'AI_UNGROUNDED_DELIVERABLE' && err.statusCode === 502
  );
});

test('10. Milestones and deadlines cannot be classified as functional deliverables', () => {
  const answer = 'We want to launch by September 15, 2027.';
  const payload = makePayload({
    extractedFacts: [
      {
        statement: 'Target launch date is September 15, 2027.',
        evidenceQuote: 'September 15, 2027',
        status: 'confirmed',
      },
    ],
    reportSummary: {
      stillUnresolved: [],
      suggestedTitle: 'Patient Portal',
      suggestedSummary: 'Patient portal.',
      suggestedDeliverables: [
        {
          title: 'Launch by September 15, 2027',
          sourceConfirmedFactIndex: 0,
          notes: '',
        },
      ],
    },
  });

  assert.throws(
    () =>
      validateAndAdvanceInterviewTurn({
        rawAiText: payload,
        session: baseSession,
        answer,
        idempotencyKey: 'k10',
      }),
    (err) => err.code === 'AI_UNGROUNDED_DELIVERABLE' && err.statusCode === 502
  );
});

test('11. Handles nullable ambiguity on confirmed facts and nullable deliverable notes gracefully', () => {
  const answer = 'Patients should sign in using an email code.';
  const payload = makePayload({
    extractedFacts: [
      {
        statement: 'Patients sign in with an email code.',
        evidenceQuote: 'email code',
        status: 'confirmed',
        ambiguity: null,
      },
    ],
    reportSummary: {
      stillUnresolved: [],
      suggestedTitle: 'Patient Portal',
      suggestedSummary: 'Portal with email code login.',
      suggestedDeliverables: [
        {
          title: 'Email code login flow',
          sourceConfirmedFactIndex: 0,
          notes: null,
        },
      ],
    },
  });

  const result = validateAndAdvanceInterviewTurn({
    rawAiText: payload,
    session: baseSession,
    answer,
    idempotencyKey: 'k11',
  });
  assert.equal(result.turns[0].extractedFacts[0].status, 'confirmed');
  assert.equal(result.report.pendingBriefSuggestions.deliverables[0].notes, '');
});

test('12. Multi-clause answer with multiple features and a date resolves exact verbatim clauses independently', () => {
  const answer =
    'We offer Bath & Brush, Full Groom, and Nail Trim selected from a simple dropdown menu, and we want to launch by October 1, 2027.';
  const clauses = segmentClientAnswer(answer);
  assert.ok(clauses.length >= 2);
  for (const c of clauses) {
    assert.equal(answer.includes(c.text), true);
  }

  const payload = JSON.stringify({
    extractedFacts: [
      {
        statement: 'Services include Bath & Brush, Full Groom, and Nail Trim.',
        evidenceClauseIndex: 0,
        status: 'confirmed',
      },
      {
        statement: 'Target launch date is October 1, 2027.',
        evidenceClauseIndex: clauses.length - 1,
        status: 'confirmed',
      },
    ],
    answerAssessment: 'clear',
    assessmentNote: 'Services and target launch date provided.',
    decision: 'ask_next',
    nextQuestion: {
      question: 'Do staff need to approve bookings manually?',
      plainExplanation: 'Clarifies booking workflow.',
      priority: 'medium',
      targetSummary: 'Booking approval',
    },
    reportSummary: {
      stillUnresolved: ['Booking approval'],
      suggestedTitle: 'Pet Grooming Portal',
      suggestedSummary: 'Portal for booking grooming services.',
      suggestedDeliverables: [
        {
          title: 'Service dropdown selection',
          sourceConfirmedFactIndex: 0,
          notes: '',
        },
      ],
    },
  });

  const result = validateAndAdvanceInterviewTurn({
    rawAiText: payload,
    session: baseSession,
    answer,
    idempotencyKey: 'k12',
  });

  assert.equal(result.report.confirmedFromInterview.length, 2);
  for (const fact of result.report.confirmedFromInterview) {
    assert.equal(answer.includes(fact.evidenceQuote), true);
  }
});

test('13. Fabricated evidenceQuote is still rejected even when paired with a valid evidenceClauseIndex', () => {
  const answer = 'We want to launch by October 1, 2027.';
  const payload = JSON.stringify({
    extractedFacts: [
      {
        statement: 'Target launch is October 1, 2027.',
        evidenceClauseIndex: 0,
        evidenceQuote: 'Fabricated quote not in answer',
        status: 'confirmed',
      },
    ],
    answerAssessment: 'clear',
    assessmentNote: 'Clear.',
    decision: 'complete',
    nextQuestion: null,
    reportSummary: {
      stillUnresolved: [],
      suggestedTitle: 'Portal',
      suggestedSummary: 'Portal.',
      suggestedDeliverables: [],
    },
  });

  assert.throws(
    () =>
      validateAndAdvanceInterviewTurn({
        rawAiText: payload,
        session: baseSession,
        answer,
        idempotencyKey: 'k13',
      }),
    (err) => err.code === 'AI_UNSUPPORTED_QUOTE' && err.statusCode === 502
  );
});
