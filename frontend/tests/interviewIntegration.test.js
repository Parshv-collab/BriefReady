import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createApp } from '../../backend/src/app.js';
import { createTestAuthService } from '../../backend/tests/helpers/testAuth.js';
import {
  analyzeRequest,
  createInterviewSession,
  getBrief,
  getDashboard,
  getInterviewSession,
  getPublicInterview,
  getSavedInterviewUrlForBrief,
  patchBrief,
  rejectInterviewSuggestion,
  saveInterviewUrlForBrief,
  submitPublicInterviewAnswer,
} from '../src/api/briefsApi.js';
import { signUp } from '../src/api/authApi.js';
import {
  getInterviewResponseNotice,
  resolveInterviewUrlFromResponse,
} from '../src/utils/uiHelpers.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
  };
}

function createFullInMemoryRepository() {
  const briefs = new Map();
  const sessions = new Map();

  return {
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
      if (updates.outcomeNotes !== undefined) e.brief.outcomeNotes = updates.outcomeNotes;
      if (updates.outcomeStatus !== undefined) e.brief.outcomeStatus = updates.outcomeStatus;
      if (updates.rejectionReason !== undefined) e.brief.rejectionReason = updates.rejectionReason;
      if (updates.rejectionNote !== undefined) e.brief.rejectionNote = updates.rejectionNote;
      if (updates.briefReviewedAt !== undefined) e.brief.briefReviewedAt = updates.briefReviewedAt;
      e.brief.version += 1;
      e.brief.updatedAt = updates.updatedAt;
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
    async markInterviewOpened(id, openedAt) {
      const entry = sessions.get(id);
      if (entry && !entry.session.firstOpenedAt) {
        entry.session.firstOpenedAt = openedAt;
      }
    },
    async getDashboardRecords(ownerTokenHash) {
      const ownerBriefs = [];
      const ownerBriefIds = new Set();
      for (const e of briefs.values()) {
        if (e.ownerTokenHash === ownerTokenHash) {
          ownerBriefs.push(structuredClone(e.brief));
          ownerBriefIds.add(e.brief.id);
        }
      }
      const ownerSessions = [];
      for (const entry of sessions.values()) {
        if (ownerBriefIds.has(entry.session.briefId)) {
          ownerSessions.push(structuredClone(entry.session));
        }
      }
      ownerSessions.reverse();
      return { briefs: ownerBriefs, sessions: ownerSessions };
    },
  };
}

const sampleRequest =
  'We need a web portal for clinic patients to book appointments and view invoices.';

async function startPhaseBServer() {
  const repository = createFullInMemoryRepository();
  const app = createApp({
    authService: createTestAuthService(),
    repository,
    analyzeWithAI: async () =>
      JSON.stringify({
        findings: {
          confirmed: [
            { statement: 'Patients can book appointments.', sourceQuote: 'book appointments' },
          ],
          unclear: [],
          missing: [{ topic: 'Login method', reason: 'No sign-in flow specified.' }],
        },
        clarificationQuestions: [
          {
            priority: 'high',
            question: 'How should patients sign in?',
            rationale: 'Protects patient data.',
            target: { kind: 'missing', index: 0 },
          },
        ],
        editableBrief: {
          title: 'Clinic Patient Portal',
          summary: 'Portal for clinic patients to book appointments.',
          deliverables: [
            { title: 'Appointment booking', sourceConfirmedIndex: 0, notes: '' },
          ],
        },
      }),
    processClarificationsWithAI: async () => '{}',
    startInterviewWithAI: async () =>
      JSON.stringify({
        question: 'How should patients sign in to the portal?',
        plainExplanation: 'For example, with an email code or password.',
        priority: 'high',
        targetSummary: 'Patient sign-in',
      }),
    evaluateInterviewTurnWithAI: async ({ turns }) => {
      if (turns.length === 0) {
        return JSON.stringify({
          extractedFacts: [
            {
              statement: 'Client wants something easy.',
              evidenceQuote: 'something easy',
              status: 'unclear',
              ambiguity: 'Does not specify email code or password.',
            },
          ],
          answerAssessment: 'vague',
          assessmentNote: 'Too broad.',
          decision: 'ask_next',
          nextQuestion: {
            question: 'Would a one-time email code work for patients?',
            plainExplanation: 'Patients enter a code sent to their email.',
            priority: 'high',
            targetSummary: 'Confirm email code login',
          },
          reportSummary: {
            stillUnresolved: ['Sign-in method'],
            suggestedTitle: 'Clinic Patient Portal',
            suggestedSummary: 'Portal for clinic patients to book appointments.',
            suggestedDeliverables: [],
          },
        });
      }
      return JSON.stringify({
        extractedFacts: [
          {
            statement: 'Patients sign in with a one-time email code.',
            evidenceQuote: 'one-time email code',
            status: 'confirmed',
          },
        ],
        answerAssessment: 'clear',
        assessmentNote: 'Confirmed one-time email code.',
        decision: 'complete',
        nextQuestion: null,
        reportSummary: {
          stillUnresolved: [],
          suggestedTitle: 'Clinic Portal with Email Code Login',
          suggestedSummary: 'Portal for clinic patients with one-time email code login.',
          suggestedDeliverables: [
            {
              title: 'One-time email code login',
              sourceConfirmedFactIndex: 0,
              notes: 'Confirmed by client',
            },
          ],
        },
      });
    },
  });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const { port } = server.address();
  globalThis.__BRIEFREADY_API_BASE_URL__ = `http://127.0.0.1:${port}`;
  return { close: () => new Promise((resolve) => server.close(resolve)) };
}

test('Phase B: link creation, regeneration, one-question-at-a-time client flow, completion, and explicit freelancer approval', async () => {
  globalThis.window = { localStorage: createMemoryStorage() };
  const srv = await startPhaseBServer();
  await signUp({ email: 'phase-b@example.com', password: 'sup3r-secret-pw' });

  try {
    // 1. Freelancer creates brief with clientLabel and customizes title without wiping clientLabel
    const brief = await analyzeRequest({
      originalRequest: sampleRequest,
      clientLabel: 'Clinic Audit Label',
    });
    const patched = await patchBrief(brief.id, {
      expectedVersion: brief.version,
      title: 'Freelancer Custom Portal Title',
    });
    assert.equal(patched.clientLabel, 'Clinic Audit Label');

    // 2. Link creation & local cache
    const iv1 = await createInterviewSession(brief.id);
    assert.match(iv1.interviewUrl, /^\/interview\/[A-Za-z0-9_-]{32,64}$/);
    saveInterviewUrlForBrief(brief.id, iv1.interviewUrl);
    assert.equal(getSavedInterviewUrlForBrief(brief.id), iv1.interviewUrl);
    const oldToken = iv1.interviewUrl.replace('/interview/', '');

    // 3. Link regeneration revokes old link
    const iv2 = await createInterviewSession(brief.id, { regenerate: true });
    saveInterviewUrlForBrief(brief.id, iv2.interviewUrl);
    const token = iv2.interviewUrl.replace('/interview/', '');
    await assert.rejects(
      () => getPublicInterview(oldToken),
      (err) => err.status === 410 && err.code === 'INTERVIEW_REVOKED'
    );

    // 4. Invalid token fails cleanly
    await assert.rejects(
      () => getPublicInterview('bad-token'),
      (err) => err.status === 400 && err.code === 'INVALID_INTERVIEW_TOKEN'
    );

    // 5. Client loads Question 1 (one question at a time)
    const state1 = await getPublicInterview(token);
    assert.equal(state1.turnNumber, 1);
    assert.equal(state1.currentQuestion.question, 'How should patients sign in to the portal?');

    // 6. Client submits vague Turn 1 -> adaptive Question 2
    const state2 = await submitPublicInterviewAnswer(token, {
      expectedVersion: state1.version,
      answer: 'Just something easy',
      idempotencyKey: crypto.randomUUID(),
    });
    assert.equal(state2.status, 'in_progress');
    assert.equal(state2.turnNumber, 2);
    assert.equal(
      state2.currentQuestion.question,
      'Would a one-time email code work for patients?'
    );

    // 7. Client submits clear Turn 2 -> completes interview
    const state3 = await submitPublicInterviewAnswer(token, {
      expectedVersion: state2.version,
      answer: 'Yes, a one-time email code works great.',
      idempotencyKey: crypto.randomUUID(),
    });
    assert.equal(state3.status, 'completed');
    assert.equal(state3.currentQuestion, null);

    // 8. Completed session rejects further answers
    await assert.rejects(
      () =>
        submitPublicInterviewAnswer(token, {
          expectedVersion: state3.version,
          answer: 'One more thing',
          idempotencyKey: crypto.randomUUID(),
        }),
      (err) => err.status === 409 && err.code === 'INTERVIEW_ALREADY_FINISHED'
    );

    // 9. Freelancer inspects transcript & report; manual title is still untouched
    const { session } = await getInterviewSession(brief.id);
    assert.equal(session.turns.length, 2);
    assert.equal(session.report.confirmedFromInterview.length, 1);
    const briefBeforeApprove = await getBrief(brief.id);
    assert.equal(briefBeforeApprove.editableBrief.title, 'Freelancer Custom Portal Title');
    assert.equal(briefBeforeApprove.editableBrief.deliverables.length, 1);

    // 10. Freelancer explicitly approves suggested deliverable via PATCH (keeping manual title)
    const suggested = session.report.pendingBriefSuggestions.deliverables[0];
    const approvedBrief = await patchBrief(brief.id, {
      expectedVersion: briefBeforeApprove.version,
      deliverables: [
        ...briefBeforeApprove.editableBrief.deliverables,
        {
          id: crypto.randomUUID(),
          title: suggested.title,
          requirementStatus: 'confirmed',
          completionStatus: 'not_started',
          sourceType: 'client_clarification',
          sourceId: suggested.sourceFactId,
          notes: suggested.notes,
        },
      ],
    });
    assert.equal(approvedBrief.editableBrief.title, 'Freelancer Custom Portal Title');
    assert.equal(approvedBrief.editableBrief.deliverables.length, 2);
    assert.equal(approvedBrief.editableBrief.deliverables[1].sourceType, 'client_clarification');
    assert.equal(approvedBrief.editableBrief.deliverables[1].sourceId, suggested.sourceFactId);

    // 11. Rejecting a suggestion persists across getInterviewSession reloads
    await rejectInterviewSuggestion(brief.id, 'suggestion-title');
    const reloadedSession = await getInterviewSession(brief.id);
    assert.deepEqual(reloadedSession.session.report.rejectedSuggestionKeys, ['suggestion-title']);

    // 12. Dashboard metrics & outcome persistence
    await patchBrief(brief.id, {
      expectedVersion: approvedBrief.version,
      briefReviewedAt: new Date().toISOString(),
      outcomeStatus: 'converted',
    });
    const dash = await getDashboard();
    assert.equal(dash.overview.totalProjects, 1);
    assert.equal(dash.overview.linksOpened, 1);
    assert.equal(dash.overview.linksUsed, 1);
    assert.equal(dash.overview.convertedClients, 1);
    assert.equal(dash.overview.conversionRate, 100);
    assert.equal(dash.funnel.freelancerReviewed, 1);
    assert.equal(dash.funnel.converted, 1);
  } finally {
    await srv.close();
  }
});

test('F-01/F-02: reuse response keeps the cached link and reports reuse', async () => {
  globalThis.window = { localStorage: createMemoryStorage() };
  const srv = await startPhaseBServer();
  await signUp({ email: 'f01@example.com', password: 'sup3r-secret-pw' });

  try {
    const brief = await analyzeRequest({ originalRequest: sampleRequest });

    const created = await createInterviewSession(brief.id);
    assert.match(created.interviewUrl, /^\/interview\//);
    saveInterviewUrlForBrief(brief.id, created.interviewUrl);
    const cached = getSavedInterviewUrlForBrief(brief.id);
    assert.equal(cached, created.interviewUrl);

    // R2-F2: an explicit reuse must not revoke or replace the open session.
    const reused = await createInterviewSession(brief.id, { regenerate: false });
    assert.equal(reused.session.id, created.session.id);
    assert.equal(reused.interviewUrl, undefined);

    // The frontend must keep the cached URL rather than overwriting it with undefined.
    const resolved = resolveInterviewUrlFromResponse(reused, cached);
    assert.equal(resolved, cached);
    assert.equal(getSavedInterviewUrlForBrief(brief.id), cached);
    assert.match(getInterviewResponseNotice(reused), /reused/i);

    // The reused token is still the active public interview.
    const publicState = await getPublicInterview(created.interviewUrl.replace('/interview/', ''));
    assert.equal(publicState.turnNumber, 1);
  } finally {
    await srv.close();
  }
});
