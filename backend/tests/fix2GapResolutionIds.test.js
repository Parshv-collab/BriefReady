import test from 'node:test';
import assert from 'node:assert/strict';
import { validateAndAdvanceInterviewTurn } from '../src/validators/interviewValidator.js';

const FINDINGS = {
  confirmed: [],
  unclear: [],
  missing: [{ topic: 'HIPAA Business Associate Agreement', reason: 'Required for US PHI.' }],
};

function baseSession(turns = []) {
  return {
    id: 'sess-f2',
    briefId: 'brief-f2',
    status: 'in_progress',
    version: 1,
    currentQuestion: {
      id: 'q1',
      turnNumber: turns.length + 1,
      question: 'Do you handle regulated records?',
      plainExplanation: 'Checks compliance.',
      priority: 'high',
      targetSummary: 'Compliance',
    },
    turns,
    report: null,
  };
}

test('Fix 2: resolvedGapIds with confirmed evidence resolves gap even with unusual phrasing', () => {
  const res = validateAndAdvanceInterviewTurn({
    rawAiText: JSON.stringify({
      extractedFacts: [
        {
          statement: 'Clinic already holds a signed vendor agreement covering patient paperwork.',
          evidenceQuote: 'signed vendor agreement',
          status: 'confirmed',
          ambiguity: null,
        },
      ],
      answerAssessment: 'clear',
      assessmentNote: 'Clear.',
      decision: 'complete',
      resolvedGapIds: ['missing:0'],
      nextQuestion: null,
      reportSummary: {
        stillUnresolved: [],
        suggestedTitle: 'Clinic Portal',
        suggestedSummary: 'Clinic portal.',
        suggestedDeliverables: [],
      },
    }),
    session: baseSession(),
    answer: 'Yes, we already have a signed vendor agreement in place.',
    idempotencyKey: 'f2-1',
    strict: false,
    findings: FINDINGS,
  });

  assert.equal(res.status, 'completed');
  assert.deepEqual(res.report.stillUnresolved, []);
});

test('Fix 2: resolvedGapIds without confirmed evidence (vague turn) cannot resolve gap', () => {
  const res = validateAndAdvanceInterviewTurn({
    rawAiText: JSON.stringify({
      extractedFacts: [
        {
          statement: 'Client is unsure about paperwork.',
          evidenceQuote: 'not sure yet',
          status: 'unclear',
          ambiguity: 'No concrete compliance decision provided.',
        },
      ],
      answerAssessment: 'vague',
      assessmentNote: 'Vague.',
      decision: 'complete',
      resolvedGapIds: ['missing:0'],
      nextQuestion: null,
      reportSummary: {
        stillUnresolved: [],
        suggestedTitle: 'Clinic Portal',
        suggestedSummary: 'Clinic portal.',
        suggestedDeliverables: [],
      },
    }),
    session: baseSession(),
    answer: 'I am not sure yet.',
    idempotencyKey: 'f2-2',
    strict: false,
    findings: FINDINGS,
  });

  assert.equal(res.status, 'needs_freelancer_review');
  assert.ok(res.report.stillUnresolved.some((t) => /HIPAA Business Associate Agreement/i.test(t)));
});

test('Fix 2: declinedGapIds marks gap declined without creating confirmed requirement', () => {
  const res = validateAndAdvanceInterviewTurn({
    rawAiText: JSON.stringify({
      extractedFacts: [],
      answerAssessment: 'clear',
      assessmentNote: 'Client declined.',
      decision: 'complete',
      declinedGapIds: ['missing:0'],
      nextQuestion: null,
      reportSummary: {
        stillUnresolved: [],
        suggestedTitle: 'Clinic Portal',
        suggestedSummary: 'Clinic portal.',
        suggestedDeliverables: [],
      },
    }),
    session: baseSession(),
    // H-03: a declinedGapId is only honoured when the client's ANSWER actually
    // addresses the gap. The previous fixture declined the HIPAA gap while never
    // mentioning it, which is precisely the unsafe turn-scoped decline being fixed.
    answer:
      'No, we do not need a HIPAA Business Associate Agreement — we are an informational site only and will not store any patient data.',
    idempotencyKey: 'f2-3',
    strict: false,
    findings: FINDINGS,
  });

  assert.equal(res.status, 'completed');
  assert.equal(res.report.confirmedFromInterview.length, 0);
});

test('Fix 2: legacy persisted session without resolvedGapIds still resolves via keyword/synonym fallback', () => {
  const legacyTurns = [
    {
      id: 'old-t1',
      turnNumber: 1,
      question: 'How should patients log in?',
      answer: 'Use SMS OTP login.',
      answerAssessment: 'clear',
      extractedFacts: [
        { id: 'f1', statement: 'Patients log in with SMS OTP.', status: 'confirmed', evidenceQuote: 'SMS OTP login' },
      ],
    },
  ];
  const res = validateAndAdvanceInterviewTurn({
    rawAiText: JSON.stringify({
      extractedFacts: [
        {
          statement: 'Launch target is October 1, 2027.',
          evidenceQuote: 'October 1, 2027',
          status: 'confirmed',
          ambiguity: null,
        },
      ],
      answerAssessment: 'clear',
      assessmentNote: 'Clear.',
      decision: 'complete',
      nextQuestion: null,
      reportSummary: {
        stillUnresolved: [],
        suggestedTitle: 'Clinic Portal',
        suggestedSummary: 'Clinic portal.',
        suggestedDeliverables: [],
      },
    }),
    session: baseSession(legacyTurns),
    answer: 'Launch by October 1, 2027.',
    idempotencyKey: 'f2-4',
    strict: false,
    findings: {
      confirmed: [],
      unclear: [],
      missing: [{ topic: 'Authentication Method', reason: 'Login needed.' }],
    },
  });

  assert.equal(res.status, 'completed');
});
