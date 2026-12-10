import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';
import { createTestAuthService } from './helpers/testAuth.js';
import { loadFullKnowledgeLibrary } from '../src/training/knowledgeRetriever.js';

function build90LessonsFixture() {
  const domains = ['healthcare', 'fintech', 'ecommerce', 'logistics', 'edtech', 'nonprofit'];
  let domainCursor = 0;
  return Array.from({ length: 90 }, (_, i) => {
    const num = String(i + 1).padStart(3, '0');
    const isDomain = i % 3 !== 0;
    const tag = isDomain ? domains[domainCursor++ % domains.length] : null;
    return {
      id: crypto.randomUUID(),
      scope: isDomain ? 'domain' : 'general',
      domain_tags: isDomain ? [tag] : [],
      pattern_type: `pattern_${num}`,
      lesson_guidance: `Guidance ${num}: clarify constraints and explain options plainly.`,
      validated_example: {
        scenarioId: `adaption-5389ba98-row-${String(i).padStart(4, '0')}`,
        clientSignal: `Signal ${num}`,
        goodReasoningMove: `Reasoning move ${num}`,
      },
      validation_score: 74 + (i % 20),
      independent_validation: {
        externalLessonId: `lesson-${num}`,
        title: `Lesson Title ${num}`,
        principle: `Principle ${num}`,
        reasoning: `Reasoning ${num}`,
        recommended_action: `Recommended action ${num}`,
        when_to_apply: [`When ${num}`],
        exceptions: [`Exception ${num}`],
      },
    };
  });
}

function createMemoryRepo() {
  const briefs = new Map();
  const sessions = new Map();
  return {
    async createBrief(brief, ownerTokenHash) {
      briefs.set(brief.id, { brief: structuredClone(brief), ownerTokenHash });
      return structuredClone(brief);
    },
    async listBriefsByOwner(ownerTokenHash) {
      return Array.from(briefs.values())
        .filter((e) => e.ownerTokenHash === ownerTokenHash)
        .map((e) => ({ id: e.brief.id, title: e.brief.editableBrief.title }));
    },
    async getBriefById(id, ownerTokenHash) {
      const e = briefs.get(id);
      return e && e.ownerTokenHash === ownerTokenHash ? structuredClone(e.brief) : null;
    },
    async closeOpenInterviewSessions(briefId) {
      for (const entry of sessions.values()) {
        if (entry.session.briefId === briefId) entry.session.status = 'closed';
      }
    },
    async createInterviewSession(session, tokenHash) {
      const stored = { ...structuredClone(session), tokenHash };
      sessions.set(session.id, { session: stored, tokenHash });
      return structuredClone(stored);
    },
    async getLatestInterviewSessionByBriefId(briefId) {
      let latest = null;
      for (const entry of sessions.values()) {
        if (entry.session.briefId === briefId) latest = entry.session;
      }
      return latest ? structuredClone(latest) : null;
    },
    async getInterviewSessionByTokenHash(tokenHash) {
      for (const entry of sessions.values()) {
        if (entry.tokenHash === tokenHash) return structuredClone(entry.session);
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
        editableBrief: e.brief.editableBrief,
        clarifiedFacts: e.brief.clarifiedFacts || [],
        developerInteractionId: e.brief.developerInteractionId || null,
        developerHistory: e.brief.developerHistory || [],
        projectTitle: e.brief.editableBrief?.title ?? 'Project Brief',
      };
    },
    async markInterviewOpened(id, openedAt) {
      const entry = sessions.get(id);
      if (entry && !entry.session.firstOpenedAt) entry.session.firstOpenedAt = openedAt;
    },
    async updateInterviewSession(id, expectedVersion, updates) {
      const entry = sessions.get(id);
      if (!entry || entry.session.version !== expectedVersion) {
        return { conflict: true, session: null };
      }
      const next = { ...entry.session, ...updates, version: entry.session.version + 1 };
      entry.session = structuredClone(next);
      return { conflict: false, session: structuredClone(next) };
    },
  };
}

test('Full Knowledge Library (90 lessons): fail-safe checks, developer/client start, turn continuity & recovery', async () => {
  const lessons90 = build90LessonsFixture();

  // 1. Fail-safe: retrieval disabled returns []
  const disabled = await loadFullKnowledgeLibrary({
    repository: {
      async getControlFlag() { return false; },
      async listActiveLessons() { return lessons90; },
    },
  });
  assert.equal(disabled.enabled, false);
  assert.equal(disabled.lessons.length, 0);

  // 2. Fail-safe: retrieval enabled with 0 active lessons throws KNOWLEDGE_LIBRARY_INCOMPLETE (503)
  await assert.rejects(
    () =>
      loadFullKnowledgeLibrary({
        repository: {
          async getControlFlag() { return true; },
          async listActiveLessons() { return []; },
        },
      }),
    (err) => err.code === 'KNOWLEDGE_LIBRARY_INCOMPLETE' && err.statusCode === 503
  );

  // 3. Fail-safe: DB error throws KNOWLEDGE_LOAD_FAILED (503)
  await assert.rejects(
    () =>
      loadFullKnowledgeLibrary({
        repository: {
          async getControlFlag() { return true; },
          async listActiveLessons() { throw new Error('DB connection failed'); },
        },
      }),
    (err) => err.code === 'KNOWLEDGE_LOAD_FAILED' && err.statusCode === 503
  );

  // 4. End-to-end 90-lesson loading across developer start, client start, subsequent turn, and 404 recovery
  const repository = createMemoryRepo();
  const knowledgeRepository = {
    async getControlFlag(key) { return key === 'knowledge_retrieval_enabled'; },
    async listActiveLessons() { return lessons90; },
  };

  let seq = 0;
  let turnIdx = 0;
  const expiredIds = new Set();
  const createCalls = [];
  const stored = new Map();

  const turnPayloads = [
    {
      answerAssessment: 'clear',
      assessmentNote: 'Launch target confirmed.',
      extractedFacts: [
        {
          statement: 'Launch date is December 1, 2027.',
          status: 'confirmed',
          evidenceQuote: 'December 1, 2027',
          ambiguity: null,
        },
      ],
      decision: 'ask_next',
      nextQuestion: {
        question: 'Do you need online payments?',
        plainExplanation: 'Checks payment scope.',
        priority: 'high',
        targetSummary: 'Payments',
      },
      reportSummary: {
        stillUnresolved: ['Payments'],
        suggestedTitle: 'Dental Booking Site',
        suggestedSummary: 'Dental booking site targeting December 1, 2027.',
        suggestedDeliverables: [],
      },
    },
    {
      answerAssessment: 'clear',
      assessmentNote: 'No online payments needed.',
      extractedFacts: [
        {
          statement: 'Patients pay in person.',
          status: 'confirmed',
          evidenceQuote: 'Patients pay in person',
          ambiguity: null,
        },
      ],
      decision: 'complete',
      nextQuestion: null,
      reportSummary: {
        stillUnresolved: [],
        suggestedTitle: 'Dental Booking Site',
        suggestedSummary: 'Dental booking site with in-person payment.',
        suggestedDeliverables: [],
      },
    },
  ];

  const geminiProvider = () => ({
    interactions: {
      async create(params) {
        seq += 1;
        const id = `full_lib_${seq}`;
        createCalls.push({ id, ...params });
        const parsed = JSON.parse(params.input);
        let out;
        if (parsed.role === 'developer_analysis') {
          out = {
            findings: {
              confirmed: [{ statement: 'Dental booking site', sourceQuote: 'dental booking site' }],
              unclear: [],
              missing: [{ topic: 'Launch date', reason: 'Missing target date' }],
            },
            clarificationQuestions: [
              {
                priority: 'high',
                question: 'When would you like to launch?',
                rationale: 'Needed for planning.',
                target: { kind: 'missing', index: 0 },
              },
            ],
            editableBrief: {
              title: 'Dental Booking Site',
              summary: 'A dental booking site.',
              deliverables: [{ title: 'Booking Flow', notes: 'Book appointments.', sourceConfirmedIndex: 0 }],
            },
          };
        } else if (parsed.role === 'client_interview_init' || parsed.role === 'client_interview_recovery') {
          out = { ok: true };
        } else {
          out = turnPayloads[turnIdx++];
        }
        const rec = { id, status: 'completed', output_text: JSON.stringify(out) };
        stored.set(id, rec);
        return rec;
      },
      async get(id) {
        if (expiredIds.has(id) || !stored.has(id)) {
          const err = new Error('Expired');
          err.status = 404;
          throw err;
        }
        return stored.get(id);
      },
    },
  });

  const app = createApp({ authService: createTestAuthService(),
    repository,
    knowledgeRepository,
    geminiClientProvider: geminiProvider,
    startInterviewWithAI: async () =>
      JSON.stringify({
        question: 'When would you like to launch?',
        plainExplanation: 'Needed for scheduling.',
        priority: 'high',
        targetSummary: 'Launch date',
      }),
  });

  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const wsToken = crypto.randomUUID();
  const headers = { 'Content-Type': 'application/json', authorization: `Bearer test-${wsToken}` };

  try {
    // Developer start
    const analyzeRes = await fetch(`${baseUrl}/api/analyze`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        originalRequest: 'We need a dental booking site for our clinic.',
        intakeContext: { projectType: 'healthcare' },
      }),
    });
    assert.equal(analyzeRes.status, 201);
    const brief = await analyzeRes.json();

    const devInput = JSON.parse(createCalls[0].input);
    assert.equal(devInput.sharedReasoningLessons.length, 90, 'Developer start must receive all 90 lessons');
    assert.equal(devInput.libraryMetadata.loadedCount, 90);
    assert.ok(
      devInput.sharedReasoningLessons.some((l) => l.domain_tags.includes('fintech')) &&
        devInput.sharedReasoningLessons.some((l) => l.domain_tags.includes('logistics')),
      'No domain filtering: healthcare project still receives fintech/logistics/general lessons'
    );
    assert.ok(devInput.sharedReasoningLessons[0].reasoning, 'Reasoning field preserved');
    assert.ok(devInput.sharedReasoningLessons[0].example, 'Validated example preserved');

    // Generate link
    const genRes = await fetch(`${baseUrl}/api/briefs/${brief.id}/interview`, {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
    });
    const { interviewUrl } = await genRes.json();
    const token = interviewUrl.split('/').pop();

    // Client open
    const openRes = await fetch(`${baseUrl}/api/interview/${token}`);
    assert.equal(openRes.status, 200);
    const openBody = await openRes.json();

    const clientInitInput = JSON.parse(createCalls[1].input);
    assert.equal(
      clientInitInput.handoverContext.sharedReasoningLessons.length,
      90,
      'Client open must receive all 90 lessons'
    );
    assert.equal(clientInitInput.handoverContext.libraryMetadata.loadedCount, 90);
    assert.notEqual(createCalls[0].id, createCalls[1].id, 'Developer & client interaction IDs isolated');

    // Stored session handoverContext should stay lean (metadata recorded, 90 texts not duplicated in DB)
    const savedSession = await repository.getLatestInterviewSessionByBriefId(brief.id);
    assert.equal(savedSession.handoverContext.libraryMetadata.loadedCount, 90);
    assert.equal(savedSession.handoverContext.sharedReasoningLessons, undefined);

    // Normal Turn 1: must NOT resend 90 lessons
    const t1Res = await fetch(`${baseUrl}/api/interview/${token}/answer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        expectedVersion: openBody.version,
        answer: 'We want to launch by December 1, 2027.',
        idempotencyKey: 't1',
      }),
    });
    assert.equal(t1Res.status, 200);
    const t1Body = await t1Res.json();
    const turn1Call = createCalls[2];
    assert.equal(turn1Call.previous_interaction_id, createCalls[1].id);
    const turn1Input = JSON.parse(turn1Call.input);
    assert.equal(turn1Input.sharedReasoningLessons, undefined, 'Subsequent turn must NOT resend full library');

    // Simulate expiry (404) before Turn 2 -> recovery MUST restore all 90 lessons + persisted turns
    expiredIds.add(turn1Call.id);
    const t2Res = await fetch(`${baseUrl}/api/interview/${token}/answer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        expectedVersion: t1Body.version,
        answer: 'Patients pay in person.',
        idempotencyKey: 't2',
      }),
    });
    assert.equal(t2Res.status, 200);

    const recoveryCall = createCalls[3];
    const recoveryInput = JSON.parse(recoveryCall.input);
    assert.equal(recoveryInput.role, 'client_interview_recovery');
    assert.equal(
      recoveryInput.handoverContext.sharedReasoningLessons.length,
      90,
      'Recovery after expiry must restore all 90 lessons'
    );
    assert.equal(recoveryInput.persistedTurns.length, 1, 'Recovery must restore persisted turns');
  } finally {
    await new Promise((r) => server.close(r));
  }
});
