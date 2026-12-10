import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';
import { createTestAuthService } from './helpers/testAuth.js';

function make90Lessons() {
  return Array.from({ length: 90 }, (_, i) => ({
    id: crypto.randomUUID(),
    scope: i % 2 === 0 ? 'general' : 'domain',
    domain_tags: i % 2 === 0 ? [] : ['fintech'],
    pattern_type: `p_${i + 1}`,
    lesson_guidance: `Guidance ${i + 1}`,
    validation_score: 85,
    independent_validation: {
      externalLessonId: `lesson-${String(i + 1).padStart(3, '0')}`,
      title: `Title ${i + 1}`,
      principle: `Principle ${i + 1}`,
    },
  }));
}

function makeRepo() {
  const briefs = new Map();
  const sessions = new Map();
  return {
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
      const stored = { ...structuredClone(s), tokenHash };
      sessions.set(s.id, { session: stored, tokenHash });
      return structuredClone(stored);
    },
    async getLatestInterviewSessionByBriefId(briefId) {
      for (const e of sessions.values()) {
        if (e.session.briefId === briefId) return structuredClone(e.session);
      }
      return null;
    },
    async getInterviewSessionByTokenHash(tokenHash) {
      for (const e of sessions.values()) {
        if (e.tokenHash === tokenHash) return structuredClone(e.session);
      }
      return null;
    },
    async getPublicBriefContext(briefId) {
      const e = briefs.get(briefId);
      if (!e) return null;
      return {
        id: e.brief.id,
        originalRequest: e.brief.originalRequest,
        intakeContext: e.brief.intakeContext,
        findings: e.brief.findings,
        clarificationQuestions: e.brief.clarificationQuestions ?? [],
        editableBrief: e.brief.editableBrief,
        clarifiedFacts: [],
        developerHistory: e.brief.developerHistory ?? [],
        projectTitle: e.brief.editableBrief.title,
      };
    },
    async markInterviewOpened() {},
    async updateInterviewSession(id, expectedVersion, updates) {
      const e = sessions.get(id);
      if (!e || e.session.version !== expectedVersion) return { conflict: true, session: null };
      const next = { ...e.session, ...updates, version: e.session.version + 1 };
      e.session = structuredClone(next);
      return { conflict: false, session: structuredClone(next) };
    },
  };
}

test('Fix 1: useGeminiInteractions=true routes Question 1 through Gemini with all 90 lessons and unifies client interaction', async () => {
  const repository = makeRepo();
  const lessons90 = make90Lessons();
  const knowledgeRepository = {
    async getControlFlag(k) { return k === 'knowledge_retrieval_enabled'; },
    async listActiveLessons() { return lessons90; },
  };

  let nvidiaFallbackCalled = false;
  let seq = 0;
  const createCalls = [];
  const stored = new Map();

  const geminiProvider = () => ({
    interactions: {
      async create(params) {
        seq += 1;
        const id = `fix1_${seq}`;
        createCalls.push({ id, ...params });
        const input = JSON.parse(params.input);
        let out;
        if (input.role === 'developer_analysis') {
          out = {
            findings: {
              confirmed: [{ statement: 'Clinic portal', sourceQuote: 'clinic portal' }],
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
            ],
            editableBrief: {
              title: 'Clinic Portal',
              summary: 'Clinic portal.',
              deliverables: [{ title: 'Portal', sourceConfirmedIndex: 0, notes: '' }],
            },
          };
        } else if (input.role === 'client_first_question') {
          out = {
            question: 'How should patients sign in to the portal?',
            plainExplanation: 'Protects patient info.',
            priority: 'high',
            targetSummary: 'Login method',
          };
        } else if (input.role === 'client_interview_init') {
          out = { ok: true };
        } else {
          out = {
            extractedFacts: [
              {
                statement: 'Patients sign in with SMS code.',
                evidenceQuote: 'SMS code',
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
              suggestedSummary: 'Clinic portal with SMS code.',
              suggestedDeliverables: [],
            },
          };
        }
        const rec = { id, status: 'completed', output_text: JSON.stringify(out) };
        stored.set(id, rec);
        return rec;
      },
      async get(id) { return stored.get(id); },
    },
  });

  const app = createApp({ authService: createTestAuthService(),
    repository,
    knowledgeRepository,
    geminiClientProvider: geminiProvider,
    useGeminiInteractions: true,
    startInterviewWithAI: async () => {
      nvidiaFallbackCalled = true;
      return '{}';
    },
  });

  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const ws = crypto.randomUUID();
  const headers = { 'Content-Type': 'application/json', authorization: `Bearer test-${ws}` };

  try {
    const aRes = await fetch(`${baseUrl}/api/analyze`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ originalRequest: 'We need a clinic portal for patients.' }),
    });
    assert.equal(aRes.status, 201);
    const brief = await aRes.json();

    const iRes = await fetch(`${baseUrl}/api/briefs/${brief.id}/interview`, {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
    });
    assert.equal(iRes.status, 201);
    assert.equal(nvidiaFallbackCalled, false, 'Must use Gemini instead of NVIDIA NIM fallback');

    const q1Call = createCalls.find((c) => JSON.parse(c.input).role === 'client_first_question');
    assert.ok(q1Call, 'Gemini must be called for Question 1');
    assert.equal(q1Call.store, false, 'Link generation must not create persistent client interaction');
    assert.equal(JSON.parse(q1Call.input).sharedReasoningLessons.length, 90);

    const { interviewUrl } = await iRes.json();
    const token = interviewUrl.split('/').pop();
    const openRes = await fetch(`${baseUrl}/api/interview/${token}`);
    assert.equal(openRes.status, 200);
    const openBody = await openRes.json();

    const initCall = createCalls.find((c) => JSON.parse(c.input).role === 'client_interview_init');
    assert.equal(
      JSON.parse(initCall.input).openingQuestion.question,
      'How should patients sign in to the portal?'
    );
    assert.equal(JSON.parse(initCall.input).handoverContext.sharedReasoningLessons.length, 90);

    const ansRes = await fetch(`${baseUrl}/api/interview/${token}/answer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        expectedVersion: openBody.version,
        answer: 'Use SMS code.',
        idempotencyKey: 'f1-1',
      }),
    });
    assert.equal(ansRes.status, 200);
    const turnCall = createCalls[createCalls.length - 1];
    assert.equal(turnCall.previous_interaction_id, initCall.id);
  } finally {
    await new Promise((r) => server.close(r));
  }
});

test('Fix 1 Fallback: useGeminiInteractions=false preserves NVIDIA NIM fallback for Question 1', async () => {
  const repository = makeRepo();
  let nimCalled = false;

  const app = createApp({ authService: createTestAuthService(),
    repository,
    useGeminiInteractions: false,
    analyzeWithAI: async () =>
      JSON.stringify({
        findings: {
          confirmed: [{ statement: 'Clinic portal', sourceQuote: 'clinic portal' }],
          unclear: [],
          missing: [],
        },
        clarificationQuestions: [],
        editableBrief: {
          title: 'Clinic Portal',
          summary: 'Clinic portal.',
          deliverables: [{ title: 'Portal', sourceConfirmedIndex: 0, notes: '' }],
        },
      }),
    startInterviewWithAI: async () => {
      nimCalled = true;
      return JSON.stringify({
        question: 'When would you like to launch?',
        plainExplanation: 'Scheduling.',
        priority: 'medium',
        targetSummary: 'Timeline',
      });
    },
    evaluateInterviewTurnWithAI: async () => '{}',
  });

  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const ws = crypto.randomUUID();
  const headers = { 'Content-Type': 'application/json', authorization: `Bearer test-${ws}` };

  try {
    const aRes = await fetch(`${baseUrl}/api/analyze`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ originalRequest: 'We need a clinic portal for patients.' }),
    });
    const brief = await aRes.json();
    const iRes = await fetch(`${baseUrl}/api/briefs/${brief.id}/interview`, {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
    });
    assert.equal(iRes.status, 201);
    assert.equal(nimCalled, true);
  } finally {
    await new Promise((r) => server.close(r));
  }
});
