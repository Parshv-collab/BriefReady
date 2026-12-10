import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';
import { createTestAuthService } from './helpers/testAuth.js';
import { buildDeveloperToClientHandover } from '../src/services/geminiInteractions.js';
import { INTERVIEW_TURN_PROMPT } from '../src/services/nvidiaNim.js';
import { validateAndAdvanceInterviewTurn } from '../src/validators/interviewValidator.js';

function makeBriefContext() {
  return {
    id: 'brief-t4-1',
    originalRequest: 'Build a dental portal with 5 off pricing and a patient login.',
    intakeContext: { projectType: 'healthcare', targetAudience: 'everyone' },
    findings: {
      confirmed: [{ statement: 'Dental portal needed.', sourceQuote: 'dental portal' }],
      unclear: [
        {
          statement: '5 off pricing discount is ambiguous.',
          ambiguity: 'Unclear whether 5% or $5 fixed discount.',
          sourceQuote: '5 off pricing',
        },
      ],
      missing: [{ topic: 'Authentication Method', reason: 'Login method undefined.' }],
    },
    clarificationQuestions: [
      {
        priority: 'high',
        question: 'How should patients log in?',
        rationale: 'Protects PHI.',
        target: { kind: 'missing', index: 0 },
      },
      {
        priority: 'medium',
        question: 'Does "5 off" mean 5% or $5?',
        rationale: 'Prevents billing errors.',
        target: { kind: 'unclear', index: 0 },
      },
      {
        priority: 'medium',
        question: 'Which specific patient groups will use the portal?',
        rationale: 'Clarifies broad audience.',
        target: { kind: 'context', field: 'targetAudience' },
      },
    ],
    editableBrief: { title: 'Dental Portal', summary: 'Dental portal.', deliverables: [] },
    clarifiedFacts: [],
    developerHistory: [],
    projectTitle: 'Dental Portal',
  };
}

test('Task 4 (2 & 3): Handover preserves medium-priority and context-targeted clarification questions', () => {
  const handover = buildDeveloperToClientHandover(makeBriefContext(), [], {
    enabled: false,
    loadedCount: 0,
    libraryVersion: 'v2',
  });

  assert.equal(handover.unresolvedQuestionsAndMissingInfo.highPriorityClarificationQuestions.length, 1);
  assert.equal(handover.unresolvedQuestionsAndMissingInfo.clarificationQuestions.length, 3);
  assert.ok(
    handover.unresolvedQuestionsAndMissingInfo.clarificationQuestions.some(
      (q) => q.priority === 'medium' && q.target?.kind === 'unclear'
    ),
    'Medium-priority question must be preserved in handover'
  );
  assert.ok(
    handover.unresolvedQuestionsAndMissingInfo.clarificationQuestions.some(
      (q) => q.target?.kind === 'context' && q.target?.field === 'targetAudience'
    ),
    'Context-targeted question must be preserved in handover'
  );
});

test('Task 4 (4, 5, 6, 7): Standalone important findings.unclear prevents premature completion while keeping AI proposals separate', () => {
  const findings = {
    confirmed: [],
    unclear: [
      {
        statement: 'Authentication and compliance expectations are unclear.',
        ambiguity: 'No login method or HIPAA confirmation provided.',
        sourceQuote: 'login',
      },
    ],
    missing: [],
  };

  const res = validateAndAdvanceInterviewTurn({
    rawAiText: JSON.stringify({
      extractedFacts: [
        {
          statement: 'Target launch is November 1, 2027.',
          evidenceQuote: 'November 1, 2027',
          status: 'confirmed',
          ambiguity: null,
        },
      ],
      answerAssessment: 'clear',
      assessmentNote: 'Launch date confirmed.',
      decision: 'complete',
      nextQuestion: null,
      reportSummary: {
        stillUnresolved: [],
        aiRecommendations: [
          {
            category: 'Security',
            recommendation: 'Use SMS OTP login.',
            rationale: 'Improves security.',
            impact: 'high',
            status: 'awaiting_freelancer_decision',
            basedOn: 'Portal scope',
          },
        ],
        suggestedTitle: 'Dental Portal',
        suggestedSummary: 'Dental portal targeting November 1, 2027.',
        suggestedDeliverables: [],
      },
    }),
    session: {
      id: 'sess-t4',
      briefId: 'brief-t4',
      status: 'in_progress',
      version: 1,
      currentQuestion: {
        id: 'q1',
        turnNumber: 1,
        question: 'When do you want to launch?',
        plainExplanation: 'Scheduling.',
        priority: 'medium',
        targetSummary: 'Launch date',
      },
      turns: [],
      report: null,
    },
    answer: 'We want to launch by November 1, 2027.',
    idempotencyKey: 't4-unclear',
    strict: false,
    findings,
    clarificationQuestions: [],
  });

  assert.equal(res.status, 'needs_freelancer_review', 'Standalone unclear auth must block false completion');
  assert.ok(
    res.report.stillUnresolved.some((t) => /Authentication and compliance/i.test(t)),
    'Standalone unclear finding must appear in stillUnresolved'
  );
  assert.equal(res.report.aiRecommendations.length, 1);
  assert.ok(!res.report.confirmedFromInterview.some((f) => /SMS OTP/i.test(f.statement)));
});

test('Task 4 (1 & 8): First-question handover forwards clarificationQuestions on both NVIDIA and Gemini paths', async () => {
  let capturedStartPayload = null;
  const briefs = new Map();
  const sessions = new Map();

  const repository = {
    async createBrief(b, owner) {
      briefs.set(b.id, { brief: structuredClone(b), owner });
      return structuredClone(b);
    },
    async getBriefById(id, owner) {
      const e = briefs.get(id);
      return e && e.owner === owner ? structuredClone(e.brief) : null;
    },
    async closeOpenInterviewSessions() {},
    async createInterviewSession(s, tokenHash) {
      sessions.set(s.id, { session: structuredClone(s), tokenHash });
      return structuredClone(s);
    },
    async getLatestInterviewSessionByBriefId() { return null; },
  };

  const app = createApp({ authService: createTestAuthService(),
    repository,
    analyzeWithAI: async () =>
      JSON.stringify({
        findings: {
          confirmed: [{ statement: 'Dental portal needed.', sourceQuote: 'dental portal' }],
          unclear: [],
          missing: [{ topic: 'Login method', reason: 'Missing.' }],
        },
        clarificationQuestions: [
          {
            priority: 'high',
            question: 'How should patients log in?',
            rationale: 'Security.',
            target: { kind: 'missing', index: 0 },
          },
          {
            priority: 'medium',
            question: 'Who is your main audience?',
            rationale: 'Audience.',
            target: { kind: 'context', field: 'targetAudience' },
          },
        ],
        editableBrief: {
          title: 'Dental Portal',
          summary: 'Dental portal.',
          deliverables: [{ title: 'Portal UI', sourceConfirmedIndex: 0, notes: '' }],
        },
      }),
    startInterviewWithAI: async (payload) => {
      capturedStartPayload = payload;
      return JSON.stringify({
        question: 'How should patients sign in?',
        plainExplanation: 'Protects clinic data.',
        priority: 'high',
        targetSummary: 'Sign-in method',
      });
    },
    evaluateInterviewTurnWithAI: async () => '{}',
  });

  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const ws = crypto.randomUUID();

  try {
    const aRes = await fetch(`${baseUrl}/api/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', authorization: `Bearer test-${ws}` },
      body: JSON.stringify({
        originalRequest: 'We need a dental portal for our clinic.',
        intakeContext: { targetAudience: 'everyone' },
      }),
    });
    assert.equal(aRes.status, 201);
    const brief = await aRes.json();

    const iRes = await fetch(`${baseUrl}/api/briefs/${brief.id}/interview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', authorization: `Bearer test-${ws}` },
      body: JSON.stringify({}),
    });
    assert.equal(iRes.status, 201);
    assert.ok(Array.isArray(capturedStartPayload?.clarificationQuestions));
    assert.ok(capturedStartPayload.clarificationQuestions.length >= 2);
    assert.match(INTERVIEW_TURN_PROMPT, /findings\.missing.*findings\.unclear.*clarificationQuestions/);
  } finally {
    await new Promise((r) => server.close(r));
  }
});
