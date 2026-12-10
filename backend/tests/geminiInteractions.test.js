import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';
import { createTestAuthService } from './helpers/testAuth.js';

function createGeminiTestRepository() {
  const briefs = new Map();
  const sessions = new Map();

  return {
    briefs,
    sessions,
    async createBrief(brief, ownerTokenHash) {
      briefs.set(brief.id, { brief: structuredClone(brief), ownerTokenHash });
      return structuredClone(brief);
    },
    async listBriefsByOwner(ownerTokenHash) {
      const res = [];
      for (const e of briefs.values()) {
        if (e.ownerTokenHash === ownerTokenHash) {
          res.push({ id: e.brief.id, title: e.brief.editableBrief.title });
        }
      }
      return res;
    },
    async getBriefById(id, ownerTokenHash) {
      const e = briefs.get(id);
      if (!e || e.ownerTokenHash !== ownerTokenHash) return null;
      return structuredClone(e.brief);
    },
    async updateEditableBrief(id, ownerTokenHash, expectedVersion, updates) {
      const e = briefs.get(id);
      if (!e || e.ownerTokenHash !== ownerTokenHash || e.brief.version !== expectedVersion) {
        return { conflict: true, brief: null };
      }
      if (updates.editableBrief !== undefined) e.brief.editableBrief = updates.editableBrief;
      if (updates.clientLabel !== undefined) e.brief.clientLabel = updates.clientLabel;
      e.brief.version += 1;
      return { conflict: false, brief: structuredClone(e.brief) };
    },
    async closeOpenInterviewSessions(briefId) {
      for (const entry of sessions.values()) {
        if (
          entry.session.briefId === briefId &&
          (entry.session.status === 'pending' || entry.session.status === 'in_progress')
        ) {
          entry.session.status = 'closed';
          entry.session.currentQuestion = null;
        }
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
        if (entry.session.briefId === briefId) {
          latest = entry.session;
        }
      }
      return latest ? structuredClone(latest) : null;
    },
    async getInterviewSessionByTokenHash(tokenHash) {
      for (const entry of sessions.values()) {
        if (entry.tokenHash === tokenHash) {
          return structuredClone(entry.session);
        }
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
      if (entry && !entry.session.firstOpenedAt) {
        entry.session.firstOpenedAt = openedAt;
      }
    },
    async updateInterviewSession(id, expectedVersion, updates) {
      const entry = sessions.get(id);
      if (!entry || entry.session.version !== expectedVersion) {
        return { conflict: true, session: null };
      }
      const next = {
        ...entry.session,
        ...updates,
        version: entry.session.version + 1,
      };
      entry.session = structuredClone(next);
      return { conflict: false, session: structuredClone(next) };
    },
  };
}

function createKnowledgeRepoMock(lessons = []) {
  // D-06: production requires the full 90-lesson library. This provider-lifecycle
  // fixture pads its focused lessons to that contract instead of weakening the loader.
  const fullLibrary = [...lessons];
  while (fullLibrary.length < 90) {
    const i = fullLibrary.length;
    fullLibrary.push({
      id: `filler_lesson_${i}`,
      scope: 'general',
      pattern_type: 'filler',
      lesson_guidance: `Filler guidance ${i}: clarify constraints and explain options plainly.`,
      domain_tags: [],
      validation_score: 50 + (i % 10),
    });
  }
  return {
    async getControlFlag(name) {
      return name === 'knowledge_retrieval_enabled';
    },
    async listActiveLessons() {
      return structuredClone(fullLibrary);
    },
  };
}

function createFakeGeminiProvider({
  analysisResponse,
  turnResponses = [],
  expiredIds = new Set(),
  outageIds = new Set(),
} = {}) {
  let seq = 0;
  let turnIdx = 0;
  const createCalls = [];
  const getCalls = [];
  const storedInteractions = new Map();

  const client = {
    interactions: {
      async create(params) {
        seq += 1;
        const id = `inter_${seq}`;
        createCalls.push({ id, ...params });
        const parsedInput = JSON.parse(params.input);

        let outputObj;
        if (parsedInput.role === 'developer_analysis') {
          outputObj = analysisResponse;
        } else if (parsedInput.role === 'client_interview_init') {
          outputObj = { acknowledged: true };
        } else if (parsedInput.role === 'client_interview_recovery') {
          outputObj = { recovered: true };
        } else {
          outputObj =
            turnResponses[turnIdx] ??
            turnResponses[turnResponses.length - 1] ?? {
              answerAssessment: 'clear',
              assessmentNote: 'Client provided details.',
              extractedFacts: [],
              decision: 'complete',
              nextQuestion: null,
              reportSummary: {
                stillUnresolved: [],
                suggestedTitle: 'Clinic Portal',
                suggestedSummary: 'Clinic booking portal.',
                suggestedDeliverables: [],
              },
            };
          turnIdx += 1;
        }

        const record = {
          id,
          status: 'completed',
          output_text: JSON.stringify(outputObj),
        };
        storedInteractions.set(id, record);
        return record;
      },
      async get(id) {
        getCalls.push(id);
        if (outageIds.has(id)) {
          const err = new Error('503 Service Unavailable');
          err.status = 503;
          throw err;
        }
        if (expiredIds.has(id) || !storedInteractions.has(id)) {
          const err = new Error('Interaction not found or expired');
          err.status = 404;
          throw err;
        }
        return storedInteractions.get(id);
      },
    },
  };

  return {
    provider: () => client,
    createCalls,
    getCalls,
    expiredIds,
    outageIds,
    storedInteractions,
  };
}

async function startTestServer(app) {
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const { port } = server.address();
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

const DEFAULT_ANALYSIS = {
  findings: {
    confirmed: [
      {
        statement: 'Client needs a booking portal for clinic appointments.',
        sourceQuote: 'We need a booking portal for clinic appointments',
      },
    ],
    unclear: [
      {
        statement: 'Timeline is vague.',
        ambiguity: 'No specific target launch date provided.',
        sourceQuote: 'soon',
      },
    ],
    missing: [{ topic: 'Payment method', reason: 'Need to know if online payment is required.' }],
  },
  clarificationQuestions: [
    {
      priority: 'high',
      question: 'When would you like to launch?',
      rationale: 'Helps plan milestones.',
      target: { kind: 'unclear', index: 0 },
    },
  ],
  editableBrief: {
    title: 'Clinic Appointment Booking Portal',
    summary: 'A booking portal for clinic appointments.',
    deliverables: [
      {
        title: 'Appointment Booking Flow',
        notes: 'Allow patients to book clinic appointments.',
        sourceConfirmedIndex: 0,
      },
    ],
  },
};

const SHARED_LESSONS = [
  {
    id: 'lesson_general_1',
    scope: 'general',
    pattern_type: 'ambiguity_probe',
    trigger_summary: 'booking portal appointments timeline soon',
    lesson_guidance: 'Ask for concrete dates and operational constraints when timeline is vague.',
    domain_tags: [],
    validation_score: 92,
  },
  {
    id: 'lesson_domain_1',
    scope: 'domain',
    pattern_type: 'clinic_compliance',
    trigger_summary: 'clinic appointments patient booking',
    lesson_guidance: 'Clarify whether patient intake collects sensitive health records.',
    domain_tags: ['healthcare'],
    validation_score: 90,
  },
];

test('Gemini Interactions Suite (15 tests): Two-chat lifecycle, handover, shared knowledge, continuity, recovery & concurrency', async () => {
  const repository = createGeminiTestRepository();
  const knowledgeRepository = createKnowledgeRepoMock(SHARED_LESSONS);

  const gemini = createFakeGeminiProvider({
    analysisResponse: DEFAULT_ANALYSIS,
    turnResponses: [
      {
        answerAssessment: 'clear',
        assessmentNote: 'Client wants to launch by October 15, 2027.',
        extractedFacts: [
          {
            statement: 'Target launch date is October 15, 2027.',
            status: 'confirmed',
            evidenceQuote: 'October 15, 2027',
            ambiguity: null,
          },
        ],
        decision: 'ask_next',
        nextQuestion: {
          question: 'Do patients need to pay online when booking?',
          plainExplanation: 'Determines whether payment integration is needed.',
          priority: 'high',
          targetSummary: 'Payment method',
        },
        reportSummary: {
          stillUnresolved: ['Payment method'],
          suggestedTitle: 'Clinic Appointment Booking Portal',
          suggestedSummary: 'A booking portal for clinic appointments targeting October 15, 2027.',
          suggestedDeliverables: [],
        },
      },
      {
        answerAssessment: 'clear',
        assessmentNote: 'Patients pay at the clinic.',
        extractedFacts: [
          {
            statement: 'Patients pay at the clinic, no online payment needed.',
            status: 'confirmed',
            evidenceQuote: 'Patients pay at the clinic',
            ambiguity: null,
          },
        ],
        decision: 'complete',
        nextQuestion: null,
        reportSummary: {
          stillUnresolved: [],
          suggestedTitle: 'Clinic Appointment Booking Portal',
          suggestedSummary: 'A booking portal for clinic appointments with in-clinic payment.',
          suggestedDeliverables: [],
        },
      },
    ],
  });

  const app = createApp({ authService: createTestAuthService(),
    repository,
    knowledgeRepository,
    geminiClientProvider: gemini.provider,
    startInterviewWithAI: async () =>
      JSON.stringify({
        question: 'When would you like to launch the booking portal?',
        plainExplanation: 'Helps us schedule the work.',
        priority: 'high',
        targetSummary: 'Timeline',
      }),
  });

  const { baseUrl, close } = await startTestServer(app);
  const wsToken = crypto.randomUUID();
  const headers = { 'Content-Type': 'application/json', authorization: `Bearer test-${wsToken}` };

  try {
    // Analyze brief (Developer interaction #1)
    const analyzeRes = await fetch(`${baseUrl}/api/analyze`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        originalRequest: 'We need a booking portal for clinic appointments soon.',
        intakeContext: { projectType: 'healthcare' },
      }),
    });
    assert.equal(analyzeRes.status, 201);
    const brief = await analyzeRes.json();
    assert.ok(brief.developerInteractionId, 'Developer interaction ID should be saved on brief');
    const devCreateCount = gemini.createCalls.length;
    assert.equal(devCreateCount, 1);

    // Edit approved brief title before generating interview link
    const patchRes = await fetch(`${baseUrl}/api/briefs/${brief.id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({
        expectedVersion: brief.version,
        title: 'Approved Clinic Portal Brief',
      }),
    });
    assert.equal(patchRes.status, 200);

    // Test 1: Link generation does NOT create Gemini client conversation
    const genRes = await fetch(`${baseUrl}/api/briefs/${brief.id}/interview`, {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
    });
    assert.equal(genRes.status, 201);
    const { interviewUrl } = await genRes.json();
    const interviewToken = interviewUrl.split('/').pop();
    assert.equal(
      gemini.createCalls.length,
      devCreateCount,
      'Test 1: Generating interview link must NOT create a Gemini client interaction'
    );

    // Test 2: Opening link creates client conversation
    const open1 = await fetch(`${baseUrl}/api/interview/${interviewToken}`);
    assert.equal(open1.status, 200);
    const open1Body = await open1.json();
    assert.equal(
      gemini.createCalls.length,
      devCreateCount + 1,
      'Test 2: Opening interview link must create client Gemini interaction'
    );
    const clientInitCall = gemini.createCalls[gemini.createCalls.length - 1];
    const clientInitInput = JSON.parse(clientInitCall.input);

    // Test 4: Developer & client have different interaction IDs
    assert.notEqual(
      clientInitCall.id,
      brief.developerInteractionId,
      'Test 4: Developer and client must have distinct interaction IDs'
    );

    // Test 5: Client receives approved brief & developer history
    assert.equal(
      clientInitInput.handoverContext.latestApprovedBrief.title,
      'Approved Clinic Portal Brief',
      'Test 5: Client handover must include approved brief title'
    );
    assert.ok(
      Array.isArray(clientInitInput.handoverContext.developerConversationContext) &&
        clientInitInput.handoverContext.developerConversationContext.length > 0,
      'Test 5: Client handover must include developer history'
    );

    // Test 6: Client receives shared Supabase reasoning lessons
    assert.ok(
      clientInitInput.handoverContext.sharedReasoningLessons.length >= 2,
      'Test 6: Client handover must include shared Supabase reasoning lessons'
    );

    // Test 3: Reopening link does NOT create another Gemini conversation
    const open2 = await fetch(`${baseUrl}/api/interview/${interviewToken}`);
    assert.equal(open2.status, 200);
    assert.equal(
      gemini.createCalls.length,
      devCreateCount + 1,
      'Test 3: Reopening link must NOT create a duplicate Gemini interaction'
    );

    // Test 8 & 9: Normal turn uses previous_interaction_id without resending full history, and persists latest ID
    const turn1Res = await fetch(`${baseUrl}/api/interview/${interviewToken}/answer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        expectedVersion: open1Body.version,
        answer: 'We want to launch by October 15, 2027.',
        idempotencyKey: 'turn-1',
      }),
    });
    assert.equal(turn1Res.status, 200);
    const turn1Body = await turn1Res.json();
    const turn1Call = gemini.createCalls[gemini.createCalls.length - 1];
    assert.equal(
      turn1Call.previous_interaction_id,
      clientInitCall.id,
      'Test 8: Normal turn must chain previous_interaction_id'
    );
    const turn1Input = JSON.parse(turn1Call.input);
    assert.equal(
      turn1Input.persistedTurns,
      undefined,
      'Test 8: Normal turn must NOT resend full conversation history'
    );

    const savedAfterTurn1 = await repository.getLatestInterviewSessionByBriefId(brief.id);
    assert.equal(
      savedAfterTurn1.clientInteractionId,
      turn1Call.id,
      'Test 9: Latest clientInteractionId must be persisted after turn'
    );

    // Test 13: Temporary outage (503) does NOT trigger recovery
    gemini.outageIds.add(turn1Call.id);
    const outageRes = await fetch(`${baseUrl}/api/interview/${interviewToken}/answer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        expectedVersion: turn1Body.version,
        answer: 'Patients pay at the clinic.',
        idempotencyKey: 'turn-outage',
      }),
    });
    assert.equal(outageRes.status, 502, 'Test 13: Temporary 503 outage must fail cleanly without recovery');
    const savedAfterOutage = await repository.getLatestInterviewSessionByBriefId(brief.id);
    assert.equal(
      savedAfterOutage.clientInteractionId,
      turn1Call.id,
      'Test 13: Outage must NOT replace valid clientInteractionId'
    );
    assert.equal(savedAfterOutage.interactionRecoveredCount, 0);
    gemini.outageIds.delete(turn1Call.id);

    // Test 10, 11, 12: Expired (404) interaction triggers recovery with full context & seamless continuation
    gemini.expiredIds.add(turn1Call.id);
    const callsBeforeRecovery = gemini.createCalls.length;
    const turn2Res = await fetch(`${baseUrl}/api/interview/${interviewToken}/answer`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        expectedVersion: turn1Body.version,
        answer: 'Patients pay at the clinic.',
        idempotencyKey: 'turn-2',
      }),
    });
    assert.equal(turn2Res.status, 200, 'Test 12: Client continues seamlessly after recovery');
    const turn2Body = await turn2Res.json();
    assert.equal(turn2Body.status, 'completed');

    const recoveryCall = gemini.createCalls[callsBeforeRecovery];
    const recoveryInput = JSON.parse(recoveryCall.input);
    assert.equal(
      recoveryInput.role,
      'client_interview_recovery',
      'Test 10: Expired interaction must trigger recovery interaction creation'
    );
    assert.equal(
      recoveryInput.persistedTurns.length,
      1,
      'Test 11: Recovery must restore persisted client turns'
    );
    assert.equal(
      recoveryInput.handoverContext.latestApprovedBrief.title,
      'Approved Clinic Portal Brief',
      'Test 11: Recovery must restore original handover context'
    );

    const savedAfterRecovery = await repository.getLatestInterviewSessionByBriefId(brief.id);
    assert.equal(savedAfterRecovery.interactionRecoveredCount, 1);

    // Test 7 & 14: Two clients receive same shared knowledge with isolated histories + concurrent open safety
    const analyzeRes2 = await fetch(`${baseUrl}/api/analyze`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        originalRequest: 'We need a booking portal for clinic appointments soon.',
        intakeContext: { projectType: 'healthcare' },
      }),
    });
    const brief2 = await analyzeRes2.json();
    const genRes2 = await fetch(`${baseUrl}/api/briefs/${brief2.id}/interview`, {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
    });
    const { interviewUrl: interviewUrl2 } = await genRes2.json();
    const token2 = interviewUrl2.split('/').pop();

    // Concurrent open on token2
    const [cOpen1, cOpen2] = await Promise.all([
      fetch(`${baseUrl}/api/interview/${token2}`),
      fetch(`${baseUrl}/api/interview/${token2}`),
    ]);
    assert.equal(cOpen1.status, 200);
    assert.equal(cOpen2.status, 200);

    const session2 = await repository.getLatestInterviewSessionByBriefId(brief2.id);
    assert.ok(session2.clientInteractionId, 'Test 14: Concurrent open initializes cleanly');
    assert.notEqual(
      session2.clientInteractionId,
      savedAfterRecovery.clientInteractionId,
      'Test 7: Two clients must have completely isolated interaction IDs'
    );
    assert.ok(
      session2.handoverContext.lessonIds.includes('lesson_general_1'),
      'Test 7: Second client also receives shared Supabase knowledge'
    );
    assert.equal(
      session2.turns.length,
      0,
      'Test 7: Second client has isolated empty history'
    );

    // Test 15: Existing BriefReady functionality remains intact (freelancer report & brief listing)
    const reportRes = await fetch(`${baseUrl}/api/briefs/${brief.id}/interview`, { headers });
    assert.equal(reportRes.status, 200);
    const reportBody = await reportRes.json();
    assert.equal(reportBody.session.status, 'completed');
    assert.equal(reportBody.session.turns.length, 2);

    const listRes = await fetch(`${baseUrl}/api/briefs`, { headers });
    assert.equal(listRes.status, 200);
    const listBody = await listRes.json();
    assert.equal(listBody.briefs.length, 2);
  } finally {
    await close();
  }
});
