import test from 'node:test';
import assert from 'node:assert/strict';
import { validateAndAdvanceInterviewTurn } from '../src/validators/interviewValidator.js';

function makeSession(overrides = {}) {
  return {
    id: 'sess-1',
    briefId: 'brief-1',
    status: 'in_progress',
    version: 1,
    maxTurns: 25,
    turns: [],
    currentQuestion: {
      id: 'q1',
      turnNumber: 1,
      question: 'What features do you need on the website?',
      plainExplanation: 'This helps us list what to build.',
    },
    report: null,
    ...overrides,
  };
}

test('1. Deduplicates repeated confirmed facts across turns while preserving all evidenceQuotes', () => {
  const sessionTurn1 = makeSession();
  const ans1 = 'Users should be able to book tarot sessions online.';
  const ai1 = JSON.stringify({
    extractedFacts: [
      {
        statement: 'Users can book tarot sessions online',
        evidenceClauseIndex: 0,
        status: 'confirmed',
      },
    ],
    answerAssessment: 'clear',
    assessmentNote: 'Clear booking requirement.',
    decision: 'ask_next',
    nextQuestion: {
      question: 'How should pricing work?',
      plainExplanation: 'Helps set up checkout.',
      priority: 'high',
      targetSummary: 'Pricing',
    },
    reportSummary: {
      stillUnresolved: ['Pricing structure'],
      suggestedTitle: 'Tarot Booking Website',
      suggestedSummary: 'Website for booking tarot sessions online.',
      suggestedDeliverables: [
        { title: 'Online session booking system', sourceConfirmedFactIndex: 0, notes: '' },
      ],
    },
  });

  const state1 = validateAndAdvanceInterviewTurn({
    rawAiText: ai1,
    session: sessionTurn1,
    answer: ans1,
    idempotencyKey: 'k1',
    strict: false,
  });

  assert.equal(state1.report.confirmedFromInterview.length, 1);

  const sessionTurn2 = {
    ...sessionTurn1,
    turns: state1.turns,
    currentQuestion: state1.currentQuestion,
    report: state1.report,
  };
  const ans2 = 'Yes, online booking for tarot sessions is the main priority.';
  const ai2 = JSON.stringify({
    extractedFacts: [
      {
        statement: 'Online booking for tarot sessions is required',
        evidenceClauseIndex: 0,
        status: 'confirmed',
      },
    ],
    answerAssessment: 'clear',
    assessmentNote: 'Reiterated booking requirement.',
    decision: 'ask_next',
    nextQuestion: {
      question: 'What is your target launch date?',
      plainExplanation: 'Helps plan schedule.',
      priority: 'medium',
      targetSummary: 'Timeline',
    },
    reportSummary: {
      stillUnresolved: ['Pricing structure', 'Target launch date'],
      suggestedTitle: 'Tarot Booking Website',
      suggestedSummary: 'Website for booking tarot sessions online.',
      suggestedDeliverables: [
        { title: 'Online session booking', sourceConfirmedFactIndex: 0, notes: '' },
      ],
    },
  });

  const state2 = validateAndAdvanceInterviewTurn({
    rawAiText: ai2,
    session: sessionTurn2,
    answer: ans2,
    idempotencyKey: 'k2',
    strict: false,
  });

  // Deduplicated to 1 confirmed fact, with both quotes preserved
  assert.equal(state2.report.confirmedFromInterview.length, 1);
  assert.equal(state2.report.confirmedFromInterview[0].evidenceQuotes.length, 2);
  // Overlapping deliverable ("Online session booking" vs "Online session booking system") deduplicated
  assert.equal(state2.report.pendingBriefSuggestions.deliverables.length, 1);
  // Duplicate "Pricing structure" merged in stillUnresolved
  assert.equal(state2.report.stillUnresolved.length, 2);
});

test('2. Preserves ambiguous pricing ("5 off the original") as unclear and blocks percentage assumption', () => {
  const session = makeSession();
  const answer = 'If there is an offer, it should apply 5 off the original price.';
  const aiResponse = JSON.stringify({
    extractedFacts: [
      {
        statement: 'Promotional offers apply a 5% off discount on the original price',
        evidenceClauseIndex: 0,
        status: 'confirmed',
      },
    ],
    answerAssessment: 'clear',
    assessmentNote: 'Discount mentioned.',
    decision: 'ask_next',
    nextQuestion: {
      question: 'Does "5 off" mean 5% or a flat 5 currency units?',
      plainExplanation: 'We need exact discount units.',
      priority: 'high',
      targetSummary: 'Discount unit',
    },
    reportSummary: {
      stillUnresolved: [],
      suggestedTitle: 'Tarot Website',
      suggestedSummary: 'Tarot website.',
      suggestedDeliverables: [
        { title: '5% discount calculator', sourceConfirmedFactIndex: 0, notes: '' },
      ],
    },
  });

  const state = validateAndAdvanceInterviewTurn({
    rawAiText: aiResponse,
    session,
    answer,
    idempotencyKey: 'k-ambig',
    strict: false,
  });

  // Downgraded to unclear -> NOT in confirmedFromInterview, IS in unresolvedItems, deliverable dropped
  assert.equal(state.turns[0].extractedFacts[0].status, 'unclear');
  assert.match(state.turns[0].extractedFacts[0].ambiguity, /Ambiguous discount/i);
  assert.equal(state.report.confirmedFromInterview.length, 0);
  assert.equal(state.report.pendingBriefSuggestions.deliverables.length, 0);
  assert.ok(state.report.stillUnresolved.length >= 1);
});

test('3. AI recommendations remain AI-proposed (never converted to confirmed) and unresolved items are prioritized', () => {
  const session = makeSession();
  const answer = 'I do not know which pages I need, and I have no budget decided yet.';
  const aiResponse = JSON.stringify({
    extractedFacts: [],
    answerAssessment: 'incomplete',
    assessmentNote: 'Client deferred page structure and has no budget yet.',
    decision: 'ask_next',
    nextQuestion: {
      question: 'Do you have a rough budget range in mind?',
      plainExplanation: 'Helps recommend the right scope.',
      priority: 'high',
      targetSummary: 'Budget',
    },
    reportSummary: {
      stillUnresolved: ['Project budget range'],
      unresolvedItems: [
        { topic: 'Minor button color preference', status: 'awaiting_client_clarification', impact: 'low' },
        { topic: 'Project budget range', status: 'critical_blocker', impact: 'high' },
      ],
      aiRecommendations: [
        {
          category: 'Information Architecture',
          recommendation: 'Include Home, Services & Pricing, Booking Calendar, About, and Contact pages',
          rationale: 'Standard structure for a service booking website when the client has no preset sitemap.',
          impact: 'medium',
          status: 'awaiting_freelancer_decision',
          basedOn: 'Tarot card booking business',
        },
      ],
      suggestedTitle: 'Tarot Website',
      suggestedSummary: 'Tarot website.',
      suggestedDeliverables: [],
    },
  });

  const state = validateAndAdvanceInterviewTurn({
    rawAiText: aiResponse,
    session,
    answer,
    idempotencyKey: 'k-rec',
    strict: false,
  });

  // Recommendation preserved as awaiting_freelancer_decision, never converted to confirmedFromInterview
  assert.equal(state.report.confirmedFromInterview.length, 0);
  assert.equal(state.report.aiRecommendations.length, 1);
  assert.equal(state.report.aiRecommendations[0].status, 'awaiting_freelancer_decision');
  assert.ok(state.report.aiRecommendations[0].rationale.length > 10);

  // High-impact critical_blocker sorted first, duplicate "Project budget range" merged
  assert.equal(state.report.unresolvedItems[0].status, 'critical_blocker');
  assert.equal(state.report.unresolvedItems[0].impact, 'high');
  assert.equal(state.report.unresolvedItems.length, 2);
});
