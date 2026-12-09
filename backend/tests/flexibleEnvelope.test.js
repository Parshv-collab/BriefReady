import test from 'node:test';
import assert from 'node:assert/strict';
import { validateAndAssembleBrief } from '../src/validators/analysisValidator.js';
import { validateAndAdvanceInterviewTurn } from '../src/validators/interviewValidator.js';
import { extractSafeExtensions } from '../src/schemas/aiEnvelope.js';

test('1. Flexible core envelope (v2) preserves extensible fields on analysis while enforcing verbatim quotes', () => {
  const originalRequest = 'We need a custom booking portal for our studio with online payments.';
  const envelopePayload = {
    schemaVersion: 2,
    type: 'analysis',
    payload: {
      findings: {
        confirmed: [
          {
            statement: 'Custom booking portal with online payments',
            sourceQuote: 'custom booking portal for our studio with online payments',
          },
        ],
        unclear: [],
        missing: [],
      },
      clarificationQuestions: [],
      editableBrief: {
        title: 'Studio Booking Portal',
        summary: 'Custom booking portal with online payments.',
        deliverables: [
          {
            title: 'Online Booking & Payment Flow',
            sourceConfirmedIndex: 0,
            notes: '',
          },
        ],
      },
      aiRecommendations: [
        {
          category: 'Custom Payment Architecture',
          recommendation: 'Use Stripe Checkout for PCI-compliant online payments',
          rationale: 'Reduces compliance overhead for a studio MVP.',
          estimatedEffort: '2 days',
        },
      ],
      additionalInsights: {
        riskNote: 'Timezone handling needed if studio serves remote clients.',
      },
    },
  };

  const assembled = validateAndAssembleBrief({
    rawAiText: JSON.stringify(envelopePayload),
    originalRequest,
    intakeContext: {},
  });

  assert.equal(assembled.schemaVersion, 2);
  assert.equal(assembled.aiRecommendations.length, 1);
  assert.equal(assembled.aiRecommendations[0].category, 'Custom Payment Architecture');
  assert.equal(assembled.aiRecommendations[0].estimatedEffort, '2 days');
  assert.match(assembled.additionalInsights.riskNote, /Timezone handling/);
});

test('2. Rejects mismatched envelope type and fabricated sourceQuote inside v2 envelope', () => {
  const originalRequest = 'Build a simple portfolio website.';
  assert.throws(
    () =>
      validateAndAssembleBrief({
        rawAiText: JSON.stringify({
          schemaVersion: 2,
          type: 'wrong_type',
          payload: {},
        }),
        originalRequest,
        intakeContext: {},
      }),
    (err) => err.code === 'AI_INCOMPLETE_SCHEMA' && err.statusCode === 502
  );

  assert.throws(
    () =>
      validateAndAssembleBrief({
        rawAiText: JSON.stringify({
          schemaVersion: 2,
          type: 'analysis',
          payload: {
            findings: {
              confirmed: [
                {
                  statement: 'Enterprise SSO',
                  sourceQuote: 'Enterprise SSO with SAML',
                },
              ],
              unclear: [],
              missing: [],
            },
            clarificationQuestions: [],
            editableBrief: { title: 'Portfolio', summary: 'Portfolio.', deliverables: [] },
          },
        }),
        originalRequest,
        intakeContext: {},
      }),
    (err) => err.code === 'AI_UNSUPPORTED_QUOTE' && err.statusCode === 502
  );
});

test('3. Interview turn v2 envelope preserves evolving categories and unknown insight fields while blocking confirmedFromInterview injection', () => {
  const session = {
    id: 'sess-flex',
    briefId: 'brief-flex',
    status: 'in_progress',
    version: 1,
    maxTurns: 25,
    turns: [],
    currentQuestion: {
      id: 'q1',
      turnNumber: 1,
      question: 'What kind of 3D experience do you want?',
      plainExplanation: 'Helps choose a fast approach.',
    },
    report: null,
  };
  const answer = 'I want a lightweight 3D tarot card flip on hover.';

  const validTurn = {
    schemaVersion: 2,
    type: 'interview_turn',
    payload: {
      extractedFacts: [
        {
          statement: 'Lightweight 3D tarot card flip on hover',
          evidenceClauseIndex: 0,
          status: 'confirmed',
        },
      ],
      answerAssessment: 'clear',
      assessmentNote: 'Clear interactive preference.',
      decision: 'ask_next',
      nextQuestion: {
        question: 'What is your target launch timeline?',
        plainExplanation: 'Helps plan delivery.',
        priority: 'medium',
        targetSummary: 'Timeline',
      },
      reportSummary: {
        stillUnresolved: ['Target launch timeline'],
        aiRecommendations: [
          {
            category: '3D Performance Strategy',
            recommendation: 'Use CSS 3D transforms with preloaded WebP card textures instead of heavy WebGL scenes',
            rationale: 'Delivers smooth 3D card flips while keeping initial page load fast.',
            impact: 'medium',
            status: 'awaiting_freelancer_decision',
            performanceBudgetMs: 1200,
          },
        ],
        suggestedTitle: '3D Tarot Card Website',
        suggestedSummary: 'Tarot card website with lightweight 3D card flip.',
        suggestedDeliverables: [],
        domainTip: 'Preload card back texture for instant hover response.',
      },
    },
  };

  const state = validateAndAdvanceInterviewTurn({
    rawAiText: JSON.stringify(validTurn),
    session,
    answer,
    idempotencyKey: 'k-flex',
    strict: false,
  });

  assert.equal(state.report.schemaVersion, 2);
  assert.equal(state.report.aiRecommendations[0].category, '3D Performance Strategy');
  assert.equal(state.report.aiRecommendations[0].extensions.performanceBudgetMs, 1200);
  assert.match(state.report.additionalInsights.domainTip, /Preload card back texture/);

  // Injecting confirmedFromInterview inside reportSummary must still be blocked
  const injected = JSON.parse(JSON.stringify(validTurn));
  injected.payload.reportSummary.confirmedFromInterview = [{ statement: 'Fake' }];
  assert.throws(
    () =>
      validateAndAdvanceInterviewTurn({
        rawAiText: JSON.stringify(injected),
        session,
        answer,
        idempotencyKey: 'k-inject',
        strict: false,
      }),
    (err) => err.code === 'AI_INCOMPLETE_SCHEMA' && err.statusCode === 502
  );
});

test('4. extractSafeExtensions blocks prototype pollution keys', () => {
  const malicious = JSON.parse('{"known":1,"__proto__":{"polluted":true},"constructor":"bad","safeInsight":"ok"}');
  const ext = extractSafeExtensions(malicious, ['known']);
  assert.deepEqual(ext, { safeInsight: 'ok' });
  assert.equal(Object.prototype.hasOwnProperty.call(ext, '__proto__'), false);
  assert.equal(Object.prototype.hasOwnProperty.call(ext, 'constructor'), false);
});
