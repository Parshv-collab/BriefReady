import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';
import { createTestAuthService } from './helpers/testAuth.js';

function createInterviewTestRepository() {
  const briefs = new Map();
  const sessions = new Map(); // id -> { session, tokenHash }

  return {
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
      sessions.set(session.id, { session: structuredClone(session), tokenHash });
      return structuredClone(session);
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
        projectTitle: e.brief.editableBrief?.title ?? 'Project Brief',
      };
    },
    async updateInterviewSession(id, expectedVersion, updates) {
      const entry = sessions.get(id);
      if (!entry || entry.session.version !== expectedVersion) {
        return { conflict: true, session: null };
      }
      entry.session.version += 1;
      entry.session.status = updates.status;
      entry.session.currentQuestion = updates.currentQuestion;
      entry.session.turns = updates.turns;
      entry.session.report = updates.report;
      entry.session.lastSubmission = updates.lastSubmission;
      entry.session.startedAt = updates.startedAt;
      entry.session.completedAt = updates.completedAt;
      entry.session.updatedAt = updates.updatedAt;
      return { conflict: false, session: structuredClone(entry.session) };
    },
    async updateInterviewReport(id, expectedVersion, report) {
      const entry = sessions.get(id);
      if (!entry || entry.session.version !== expectedVersion) {
        return { conflict: true, session: null };
      }
      entry.session.version += 1;
      entry.session.report = report;
      return { conflict: false, session: structuredClone(entry.session) };
    },
  };
}

const sampleRequest =
  'We need a web portal for clinic patients to book appointments and download past invoices.';

function stubAnalyze() {
  return JSON.stringify({
    findings: {
      confirmed: [
        {
          statement: 'Patients can book appointments.',
          sourceQuote: 'book appointments',
        },
      ],
      unclear: [
        {
          statement: 'Invoice format is not specified.',
          ambiguity: 'Does not specify PDF or web view.',
          sourceQuote: 'download past invoices',
        },
      ],
      missing: [{ topic: 'Login method', reason: 'No sign-in flow specified.' }],
    },
    clarificationQuestions: [
      {
        priority: 'high',
        question: 'How should patients sign in?',
        rationale: 'Protects patient records.',
        target: { kind: 'missing', index: 0 },
      },
    ],
    editableBrief: {
      title: 'Clinic Patient Portal',
      summary: 'Portal for clinic patients to book appointments.',
      deliverables: [
        { title: 'Appointment booking', sourceConfirmedIndex: 0, notes: 'Manual note' },
      ],
    },
  });
}

function stubStartQuestion() {
  return JSON.stringify({
    question: 'How would you like patients to sign in to the portal?',
    plainExplanation: 'For example, using email and password or a one-time code.',
    priority: 'high',
    targetSummary: 'Patient sign-in method',
  });
}

async function startServer({
  repository = createInterviewTestRepository(),
  startInterviewWithAI = async () => stubStartQuestion(),
  evaluateInterviewTurnWithAI,
} = {}) {
  const app = createApp({ authService: createTestAuthService(),
    repository,
    analyzeWithAI: async () => stubAnalyze(),
    processClarificationsWithAI: async () => '{}',
    startInterviewWithAI,
    evaluateInterviewTurnWithAI:
      evaluateInterviewTurnWithAI ||
      (async ({ turns }) => {
        if (turns.length === 0) {
          return JSON.stringify({
            extractedFacts: [
              {
                statement: 'Client wants something simple for login, exact method unclear.',
                evidenceQuote: 'something simple',
                status: 'unclear',
                ambiguity: '"something simple" does not specify email/password vs SMS code.',
              },
            ],
            answerAssessment: 'vague',
            assessmentNote: 'Answer is too broad to choose a login method.',
            decision: 'ask_next',
            nextQuestion: {
              question: 'Would you prefer patients sign in with an email code or a password?',
              plainExplanation: 'Email codes avoid forgotten passwords.',
              priority: 'high',
              targetSummary: 'Clarify login flow',
            },
            reportSummary: {
              stillUnresolved: ['Patient login method'],
              suggestedTitle: 'Clinic Patient Portal',
              suggestedSummary: 'Portal for clinic patients to book appointments.',
              suggestedDeliverables: [],
            },
          });
        }
        return JSON.stringify({
          extractedFacts: [
            {
              statement: 'Patients will sign in with a one-time email code.',
              evidenceQuote: 'One-time email code',
              status: 'confirmed',
            },
            {
              // M-01: the previously keyword-filtered invoice-format gap is now material,
              // so a genuinely complete answer must address it.
              statement: 'Invoices should be downloadable as PDFs.',
              evidenceQuote: 'downloadable PDFs',
              status: 'confirmed',
            },
          ],
          answerAssessment: 'clear',
          assessmentNote: 'Client clearly chose one-time email codes and PDF invoices.',
          decision: 'complete',
          resolvedGapIds: ['unclear:0'],
          nextQuestion: null,
          reportSummary: {
            stillUnresolved: [],
            suggestedTitle: 'Clinic Patient Portal with Email Code Login',
            suggestedSummary:
              'Portal for clinic patients to book appointments using email code login.',
            suggestedDeliverables: [
              {
                title: 'One-time email code login',
                sourceConfirmedFactIndex: 0,
                notes: 'Confirmed by client',
              },
            ],
          },
        });
      }),
  });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const { port } = server.address();
  return {
    repository,
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

async function createSeedBrief(baseUrl, owner) {
  const res = await fetch(`${baseUrl}/api/analyze`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer test-${owner}` },
    body: JSON.stringify({ originalRequest: sampleRequest }),
  });
  assert.equal(res.status, 201);
  return res.json();
}

test('Full adaptive interview lifecycle: creation, vague follow-up, completion report, and brief integrity', async () => {
  const srv = await startServer();
  const owner = crypto.randomUUID();
  const otherOwner = crypto.randomUUID();

  try {
    const brief = await createSeedBrief(srv.baseUrl, owner);

    // Unauthorized access blocked
    const unauth = await fetch(`${srv.baseUrl}/api/briefs/${brief.id}/interview`, {
      method: 'POST',
    });
    assert.equal(unauth.status, 401);

    const wrongOwner = await fetch(`${srv.baseUrl}/api/briefs/${brief.id}/interview`, {
      method: 'POST',
      headers: { authorization: `Bearer test-${otherOwner}` },
    });
    assert.equal(wrongOwner.status, 404);

    // Create interview link
    const createRes = await fetch(`${srv.baseUrl}/api/briefs/${brief.id}/interview`, {
      method: 'POST',
      headers: { authorization: `Bearer test-${owner}` },
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.match(created.interviewUrl, /^\/interview\/[A-Za-z0-9_-]{32,64}$/);
    assert.equal(created.session.status, 'pending');
    assert.equal(created.session.currentQuestion.turnNumber, 1);

    const token = created.interviewUrl.replace('/interview/', '');

    // Public client loads question 1 (without workspace token)
    const getClient = await fetch(`${srv.baseUrl}/api/interview/${token}`);
    assert.equal(getClient.status, 200);
    const clientState1 = await getClient.json();
    assert.equal(clientState1.turnNumber, 1);
    assert.equal('interviewTokenHash' in clientState1, false);
    assert.equal('ownerTokenHash' in clientState1, false);

    // Turn 1: vague answer -> adaptive follow-up question 2
    const turn1Res = await fetch(`${srv.baseUrl}/api/interview/${token}/answer`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'idempotency-key': 'turn1-key',
      },
      body: JSON.stringify({
        expectedVersion: clientState1.version,
        answer: 'Just something simple',
      }),
    });
    assert.equal(turn1Res.status, 200);
    const clientState2 = await turn1Res.json();
    assert.equal(clientState2.status, 'in_progress');
    assert.equal(clientState2.turnNumber, 2);

    // Turn 2: clear answer -> completes interview
    const turn2Res = await fetch(`${srv.baseUrl}/api/interview/${token}/answer`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'idempotency-key': 'turn2-key',
      },
      body: JSON.stringify({
        expectedVersion: clientState2.version,
        answer: 'One-time email code is best. Invoices should be downloadable PDFs.',
      }),
    });
    assert.equal(turn2Res.status, 200);
    const finalClient = await turn2Res.json();
    assert.equal(finalClient.status, 'completed');
    assert.equal(finalClient.currentQuestion, null);

    // Freelancer monitors report
    const monitorRes = await fetch(`${srv.baseUrl}/api/briefs/${brief.id}/interview`, {
      headers: { authorization: `Bearer test-${owner}` },
    });
    assert.equal(monitorRes.status, 200);
    const { session } = await monitorRes.json();
    assert.equal(session.turns.length, 2);
    assert.equal(session.turns[0].answer, 'Just something simple');
    assert.equal(session.turns[0].answerAssessment, 'vague');
    assert.equal(session.report.confirmedFromInterview.length, 2);
    assert.equal(session.report.pendingBriefSuggestions.deliverables.length, 1);

    // Freelancer can persist suggestion rejection
    const rejectRes = await fetch(`${srv.baseUrl}/api/briefs/${brief.id}/interview`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', authorization: `Bearer test-${owner}` },
      body: JSON.stringify({ rejectedKey: 'suggestion-title' }),
    });
    assert.equal(rejectRes.status, 200);
    const rejectedData = await rejectRes.json();
    assert.deepEqual(rejectedData.session.report.rejectedSuggestionKeys, ['suggestion-title']);

    // Freelancer's brief was NOT silently overwritten
    const briefAfter = await (
      await fetch(`${srv.baseUrl}/api/briefs/${brief.id}`, {
        headers: { authorization: `Bearer test-${owner}` },
      })
    ).json();
    assert.equal(briefAfter.editableBrief.title, 'Clinic Patient Portal');
    assert.equal(briefAfter.editableBrief.deliverables.length, 1);
    assert.deepEqual(briefAfter.findings, brief.findings);
  } finally {
    await srv.close();
  }
});

test('Enforces revoked (410), expired (410), and invalid (400/404) interview tokens', async () => {
  const srv = await startServer();
  const owner = crypto.randomUUID();

  try {
    const brief = await createSeedBrief(srv.baseUrl, owner);

    const invalidRes = await fetch(`${srv.baseUrl}/api/interview/bad`);
    assert.equal(invalidRes.status, 400);

    const missingRes = await fetch(
      `${srv.baseUrl}/api/interview/${crypto.randomBytes(32).toString('base64url')}`
    );
    assert.equal(missingRes.status, 404);

    // Create link 1, then regenerate link 2 -> link 1 must be 410 INTERVIEW_REVOKED
    const res1 = await fetch(`${srv.baseUrl}/api/briefs/${brief.id}/interview`, {
      method: 'POST',
      headers: { authorization: `Bearer test-${owner}` },
    });
    const link1Token = (await res1.json()).interviewUrl.replace('/interview/', '');

    const res2 = await fetch(`${srv.baseUrl}/api/briefs/${brief.id}/interview`, {
      method: 'POST',
      headers: { authorization: `Bearer test-${owner}` },
    });
    const link2 = await res2.json();

    const revokedCheck = await fetch(`${srv.baseUrl}/api/interview/${link1Token}`);
    assert.equal(revokedCheck.status, 410);
    assert.equal((await revokedCheck.json()).error, 'INTERVIEW_REVOKED');

    // Force expiry on link 2 -> must return 410 INTERVIEW_EXPIRED
    srv.repository.sessions.get(link2.session.id).session.expiresAt = new Date(
      Date.now() - 1000
    ).toISOString();
    const link2Token = link2.interviewUrl.replace('/interview/', '');
    const expiredCheck = await fetch(`${srv.baseUrl}/api/interview/${link2Token}`);
    assert.equal(expiredCheck.status, 410);
    assert.equal((await expiredCheck.json()).error, 'INTERVIEW_EXPIRED');
  } finally {
    await srv.close();
  }
});

test('Idempotency prevents duplicate AI calls and concurrent requests trigger 409 conflict', async () => {
  let aiCallCount = 0;
  const srv = await startServer({
    evaluateInterviewTurnWithAI: async ({ answer }) => {
      aiCallCount += 1;
      await new Promise((r) => setTimeout(r, 30));
      return JSON.stringify({
        extractedFacts: [
          { statement: `Confirmed: ${answer}`, evidenceQuote: answer, status: 'confirmed' },
        ],
        answerAssessment: 'clear',
        assessmentNote: 'Clear.',
        decision: 'ask_next',
        nextQuestion: {
          question: `Follow-up ${aiCallCount}?`,
          plainExplanation: 'Details.',
          priority: 'medium',
          targetSummary: 'Follow-up',
        },
        reportSummary: {
          stillUnresolved: [],
          suggestedTitle: 'Clinic Portal',
          suggestedSummary: 'Portal for clinic patients.',
          suggestedDeliverables: [],
        },
      });
    },
  });
  const owner = crypto.randomUUID();

  try {
    const brief = await createSeedBrief(srv.baseUrl, owner);
    const created = await (
      await fetch(`${srv.baseUrl}/api/briefs/${brief.id}/interview`, {
        method: 'POST',
        headers: { authorization: `Bearer test-${owner}` },
      })
    ).json();
    const token = created.interviewUrl.replace('/interview/', '');

    // Concurrent requests with different idempotency keys -> one 200, one 409
    const [r1, r2] = await Promise.all([
      fetch(`${srv.baseUrl}/api/interview/${token}/answer`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': 'k1' },
        body: JSON.stringify({ expectedVersion: 1, answer: 'Email code' }),
      }),
      fetch(`${srv.baseUrl}/api/interview/${token}/answer`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': 'k2' },
        body: JSON.stringify({ expectedVersion: 1, answer: 'Password' }),
      }),
    ]);
    assert.deepEqual([r1.status, r2.status].sort(), [200, 409]);

    // Replay with winning idempotency key returns 200 without calling AI again
    const countBeforeReplay = aiCallCount;
    const winnerKey = r1.status === 200 ? 'k1' : 'k2';
    const replay = await fetch(`${srv.baseUrl}/api/interview/${token}/answer`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': winnerKey },
      body: JSON.stringify({ expectedVersion: 1, answer: 'Email code' }),
    });
    assert.equal(replay.status, 200);
    assert.equal(aiCallCount, countBeforeReplay);
  } finally {
    await srv.close();
  }
});

test('AI failure preserves previous session state and retry succeeds; turn limit marks needs_freelancer_review', async () => {
  let failNext = true;
  const srv = await startServer({
    evaluateInterviewTurnWithAI: async () => {
      if (failNext) {
        failNext = false;
        return 'not-json';
      }
      return JSON.stringify({
        extractedFacts: [
          {
            statement: 'Contradictory timeline provided.',
            evidenceQuote: 'Next week',
            status: 'unclear',
            ambiguity: 'Conflicts with original request.',
          },
        ],
        answerAssessment: 'contradictory',
        assessmentNote: 'Contradicts earlier statement.',
        decision: 'ask_next',
        nextQuestion: {
          question: 'Can you clarify the timeline?',
          plainExplanation: 'Exact target date.',
          priority: 'high',
          targetSummary: 'Timeline',
        },
        reportSummary: {
          stillUnresolved: ['Timeline'],
          suggestedTitle: 'Clinic Portal',
          suggestedSummary: 'Portal for clinic patients.',
          suggestedDeliverables: [],
        },
      });
    },
  });
  const owner = crypto.randomUUID();

  try {
    const brief = await createSeedBrief(srv.baseUrl, owner);
    const created = await (
      await fetch(`${srv.baseUrl}/api/briefs/${brief.id}/interview`, {
        method: 'POST',
        headers: { authorization: `Bearer test-${owner}` },
      })
    ).json();
    const token = created.interviewUrl.replace('/interview/', '');

    // Set maxTurns = 1 to test turn-limit handling
    srv.repository.sessions.get(created.session.id).session.maxTurns = 1;

    // 1. AI fails -> 502, session state preserved at version 1
    const failed = await fetch(`${srv.baseUrl}/api/interview/${token}/answer`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ expectedVersion: 1, answer: 'Next week' }),
    });
    assert.equal(failed.status, 502);

    const stateAfterFail = await (await fetch(`${srv.baseUrl}/api/interview/${token}`)).json();
    assert.equal(stateAfterFail.version, 1);
    assert.equal(stateAfterFail.turnsCompleted, 0);

    // 2. Retry succeeds and hits maxTurns=1 with unresolved items -> needs_freelancer_review
    const retried = await fetch(`${srv.baseUrl}/api/interview/${token}/answer`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ expectedVersion: 1, answer: 'Next week' }),
    });
    assert.equal(retried.status, 200);
    const finalState = await retried.json();
    assert.equal(finalState.status, 'needs_freelancer_review');
    assert.equal(finalState.currentQuestion, null);
  } finally {
    await srv.close();
  }
});
