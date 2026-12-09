import test from 'node:test';
import assert from 'node:assert/strict';
import { validateAndAdvanceInterviewTurn } from '../src/validators/interviewValidator.js';

function makeSession(priorTurns = [], questionText = 'What is your target launch date?') {
  return {
    id: 'sess-guard-1',
    briefId: 'brief-guard-1',
    status: 'in_progress',
    version: 1,
    currentQuestion: {
      id: 'q-cur',
      turnNumber: priorTurns.length + 1,
      question: questionText,
      plainExplanation: 'Clarifies requirement.',
      priority: 'high',
      targetSummary: 'Requirement',
    },
    turns: priorTurns,
    report: null,
  };
}

function makeAiCompletePayload({
  answerQuote,
  factStatement,
  unresolvedItems = [],
  stillUnresolved = [],
  aiRecommendations = [],
} = {}) {
  return JSON.stringify({
    extractedFacts: answerQuote
      ? [
          {
            statement: factStatement,
            evidenceQuote: answerQuote,
            status: 'confirmed',
            ambiguity: null,
          },
        ]
      : [],
    answerAssessment: 'clear',
    assessmentNote: 'Client answered clearly.',
    decision: 'complete',
    nextQuestion: null,
    reportSummary: {
      stillUnresolved,
      unresolvedItems,
      aiRecommendations,
      suggestedTitle: 'Project Brief',
      suggestedSummary: 'Grounded project summary.',
      suggestedDeliverables: [],
    },
  });
}

test('Completion Guard 1: All important gaps answered -> completion allowed', () => {
  const findings = {
    confirmed: [],
    unclear: [],
    missing: [
      { topic: 'Authentication and Security', reason: 'Need login method.' },
      { topic: 'Payment Gateway', reason: 'Need payment preference.' },
    ],
  };
  const priorTurns = [
    {
      id: 't1',
      turnNumber: 1,
      question: 'How should patients log in?',
      answer: 'Use SMS one-time passcode login.',
      answerAssessment: 'clear',
      extractedFacts: [
        {
          id: 'f1',
          statement: 'Patients will log in using SMS one-time passcode.',
          status: 'confirmed',
          evidenceQuote: 'SMS one-time passcode login',
        },
      ],
    },
  ];
  const res = validateAndAdvanceInterviewTurn({
    rawAiText: makeAiCompletePayload({
      answerQuote: 'handle payments in person',
      factStatement: 'Clinic will handle payments in person with no online payment gateway.',
    }),
    session: makeSession(priorTurns, 'Do patients pay online?'),
    answer: 'We handle payments in person at the front desk.',
    idempotencyKey: 'g1',
    strict: false,
    findings,
  });

  assert.equal(res.status, 'completed');
  assert.deepEqual(res.report.stillUnresolved, []);
});

test('Completion Guard 2 & 6: Authentication gap unanswered + Gemini says complete -> prevents false completion', () => {
  const findings = {
    confirmed: [],
    unclear: [],
    missing: [
      { topic: 'Authentication and Compliance', reason: 'PHI requires defined login flow.' },
      { topic: 'Payment Gateway', reason: 'Need payment preference.' },
    ],
  };
  const clarificationQuestions = [
    {
      priority: 'high',
      question: 'How will patients log in and verify HIPAA requirements?',
      rationale: 'Protects PHI.',
      target: { kind: 'missing', index: 0 },
    },
  ];

  const res = validateAndAdvanceInterviewTurn({
    rawAiText: makeAiCompletePayload({
      answerQuote: 'handle payments in person',
      factStatement: 'Clinic will handle payments in person.',
    }),
    session: makeSession([], 'Do patients pay online?'),
    answer: 'We handle payments in person.',
    idempotencyKey: 'g2',
    strict: false,
    findings,
    clarificationQuestions,
  });

  assert.equal(res.status, 'needs_freelancer_review');
  assert.ok(
    res.report.stillUnresolved.some((t) => /Authentication and Compliance/i.test(t)),
    'Unanswered authentication gap must remain in stillUnresolved'
  );
});

test('Completion Guard 3: Contact-form destination unanswered -> remains unresolved', () => {
  const findings = {
    confirmed: [],
    unclear: [],
    missing: [
      { topic: 'Domain and Hosting', reason: 'Need domain & host.' },
      { topic: 'Contact Form Destination', reason: 'Need recipient email.' },
    ],
  };

  const res = validateAndAdvanceInterviewTurn({
    rawAiText: makeAiCompletePayload({
      answerQuote: 'portlandbakes.example',
      factStatement: 'Client owns domain portlandbakes.example and needs simple static hosting.',
    }),
    session: makeSession([], 'Do you have a domain and hosting?'),
    answer: 'We own portlandbakes.example and want simple static hosting.',
    idempotencyKey: 'g3',
    strict: false,
    findings,
  });

  assert.equal(res.status, 'needs_freelancer_review');
  assert.ok(
    res.report.stillUnresolved.some((t) => /Contact Form Destination/i.test(t)),
    'Missing contact form destination must remain unresolved'
  );
});

test('Completion Guard 4: Client explicitly declines an optional feature -> not treated as unanswered', () => {
  const findings = {
    confirmed: [],
    unclear: [],
    missing: [
      { topic: 'Online Payment Gateway', reason: 'Optional payment support.' },
      { topic: 'Custom Font Palette', reason: 'Minor visual preference.' },
    ],
  };

  const res = validateAndAdvanceInterviewTurn({
    rawAiText: makeAiCompletePayload({
      answerQuote: 'do not need online payments',
      factStatement: 'Online payment gateway is excluded.',
    }),
    session: makeSession([], 'Do you want an online payment gateway?'),
    answer: 'No, we do not need online payments for this project.',
    idempotencyKey: 'g4',
    strict: false,
    findings,
  });

  assert.equal(res.status, 'completed');
  assert.deepEqual(res.report.stillUnresolved, []);
});

test('Completion Guard 5: Unapproved AI recommendation remains a proposal and cannot resolve missing auth gap', () => {
  const findings = {
    confirmed: [],
    unclear: [],
    missing: [{ topic: 'Authentication Method', reason: 'Login method undefined.' }],
  };

  const res = validateAndAdvanceInterviewTurn({
    rawAiText: makeAiCompletePayload({
      answerQuote: 'November 15, 2027',
      factStatement: 'Target launch date is November 15, 2027.',
      aiRecommendations: [
        {
          category: 'Security',
          recommendation: 'Implement SMS-based Multi-Factor Authentication.',
          rationale: 'Protects patient records.',
          impact: 'high',
          status: 'awaiting_freelancer_decision',
          basedOn: 'Patient portal scope',
        },
      ],
    }),
    session: makeSession([], 'When do you want to launch?'),
    answer: 'We want to launch by November 15, 2027.',
    idempotencyKey: 'g5',
    strict: false,
    findings,
  });

  assert.equal(res.status, 'needs_freelancer_review');
  assert.ok(res.report.stillUnresolved.some((t) => /Authentication Method/i.test(t)));
  assert.equal(res.report.aiRecommendations.length, 1);
  assert.equal(res.report.aiRecommendations[0].status, 'awaiting_freelancer_decision');
  assert.ok(
    !res.report.confirmedFromInterview.some((f) => /SMS|Multi-Factor/i.test(f.statement)),
    'Unapproved AI recommendation must never appear in confirmedFromInterview'
  );
});

test('Completion Guard 7: Freelancer decision required is distinguished from client clarification', () => {
  const findings = {
    confirmed: [],
    unclear: [],
    missing: [{ topic: 'Authentication Method', reason: 'Login method undefined.' }],
  };

  const res = validateAndAdvanceInterviewTurn({
    rawAiText: makeAiCompletePayload({
      answerQuote: 'November 15, 2027',
      factStatement: 'Target launch date is November 15, 2027.',
      unresolvedItems: [
        {
          topic: 'Choose between Netlify or Vercel hosting stack',
          status: 'awaiting_freelancer_decision',
          impact: 'medium',
        },
      ],
    }),
    session: makeSession([], 'When do you want to launch?'),
    answer: 'Target date is November 15, 2027.',
    idempotencyKey: 'g7',
    strict: false,
    findings,
  });

  assert.equal(res.status, 'needs_freelancer_review');
  const clientClar = res.report.unresolvedItems.find((u) => /Authentication Method/i.test(u.topic));
  const freelancerDec = res.report.unresolvedItems.find((u) => /Netlify or Vercel/i.test(u.topic));
  assert.equal(clientClar.status, 'awaiting_client_clarification');
  assert.equal(freelancerDec.status, 'awaiting_freelancer_decision');
});
