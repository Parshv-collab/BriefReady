import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';
import { createTestAuthService } from './helpers/testAuth.js';

const sampleRequest =
  'Build an internal inventory dashboard for warehouse staff to track stock levels and reorder alerts.';

function mapBrief(brief) {
  return structuredClone(brief);
}

/**
 * In-memory repository mirroring the Supabase repository contract: every read
 * and write is scoped by the owner id supplied by the route (which is derived
 * only from the verified session).
 */
function createRepository() {
  const briefs = new Map(); // id -> { brief, ownerId }
  const sessions = new Map(); // id -> { session, tokenHash }

  return {
    briefs,
    sessions,
    async createBrief(brief, ownerId) {
      briefs.set(brief.id, { brief: structuredClone(brief), ownerId });
      return mapBrief(brief);
    },
    async listBriefsByOwner(ownerId) {
      return [...briefs.values()]
        .filter((entry) => entry.ownerId === ownerId)
        .map(({ brief }) => ({
          id: brief.id,
          clientLabel: brief.clientLabel,
          title: brief.editableBrief?.title,
          createdAt: brief.createdAt,
          updatedAt: brief.updatedAt,
        }));
    },
    async getBriefById(id, ownerId) {
      const entry = briefs.get(id);
      if (!entry || entry.ownerId !== ownerId) return null;
      return mapBrief(entry.brief);
    },
    async updateEditableBrief(id, ownerId, expectedVersion, updates) {
      const entry = briefs.get(id);
      if (!entry || entry.ownerId !== ownerId) return { conflict: true, brief: null };
      if (entry.brief.version !== expectedVersion) return { conflict: true, brief: null };
      if (updates.editableBrief !== undefined) entry.brief.editableBrief = updates.editableBrief;
      if (updates.clientLabel !== undefined) entry.brief.clientLabel = updates.clientLabel;
      if (updates.outcomeNotes !== undefined) entry.brief.outcomeNotes = updates.outcomeNotes;
      entry.brief.version += 1;
      entry.brief.updatedAt = updates.updatedAt;
      return { conflict: false, brief: mapBrief(entry.brief) };
    },
    async saveClarificationUpdate(id, ownerId, expectedVersion) {
      const entry = briefs.get(id);
      if (!entry || entry.ownerId !== ownerId) return { conflict: true, brief: null };
      if (entry.brief.version !== expectedVersion) return { conflict: true, brief: null };
      entry.brief.version += 1;
      return { conflict: false, brief: mapBrief(entry.brief) };
    },
    async getDashboardRecords(ownerId) {
      const owned = [...briefs.values()].filter((entry) => entry.ownerId === ownerId);
      return {
        briefs: owned.map(({ brief }) => mapBrief(brief)),
        sessions: [...sessions.values()]
          .filter((entry) => owned.some(({ brief }) => brief.id === entry.session.briefId))
          .map((entry) => structuredClone(entry.session)),
      };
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
      const matches = [...sessions.values()].filter((e) => e.session.briefId === briefId);
      return matches.length ? structuredClone(matches[matches.length - 1].session) : null;
    },
    async listInterviewSessionsByBriefId(briefId) {
      return [...sessions.values()]
        .filter((e) => e.session.briefId === briefId)
        .map((e) => structuredClone(e.session));
    },
    async getInterviewSessionByTokenHash(tokenHash) {
      for (const entry of sessions.values()) {
        if (entry.tokenHash === tokenHash) return structuredClone(entry.session);
      }
      return null;
    },
    async getPublicBriefContext(briefId) {
      const entry = briefs.get(briefId);
      if (!entry) return null;
      return {
        id: entry.brief.id,
        originalRequest: entry.brief.originalRequest,
        intakeContext: entry.brief.intakeContext,
        findings: entry.brief.findings,
        clarificationQuestions: entry.brief.clarificationQuestions ?? [],
        editableBrief: entry.brief.editableBrief,
        clarifiedFacts: entry.brief.clarifiedFacts ?? [],
        developerHistory: [],
        projectTitle: entry.brief.editableBrief?.title ?? 'Project Brief',
      };
    },
    async updateInterviewSession(id, expectedVersion, updates) {
      const entry = sessions.get(id);
      if (!entry || entry.session.version !== expectedVersion) {
        return { conflict: true, session: null };
      }
      entry.session = { ...entry.session, ...updates, version: expectedVersion + 1 };
      return { conflict: false, session: structuredClone(entry.session) };
    },
    async updateInterviewReport(id, expectedVersion, report) {
      const entry = sessions.get(id);
      if (!entry || entry.session.version !== expectedVersion) {
        return { conflict: true, session: null };
      }
      entry.session = { ...entry.session, report, version: expectedVersion + 1 };
      return { conflict: false, session: structuredClone(entry.session) };
    },
    async markInterviewOpened() {},
  };
}

function analyzeStub() {
  return JSON.stringify({
    findings: {
      confirmed: [
        { statement: 'Dashboard must track stock levels.', sourceQuote: 'track stock levels' },
      ],
      unclear: [
        {
          statement: 'Reorder alert delivery channel is unspecified.',
          ambiguity: 'Email, SMS, or in-app alerts are not specified.',
          sourceQuote: 'reorder alerts',
        },
      ],
      missing: [{ topic: 'Data source integration', reason: 'No system is specified.' }],
    },
    clarificationQuestions: [
      {
        priority: 'high',
        question: 'How should reorder alerts be delivered?',
        rationale: 'Determines notification integration.',
        target: { kind: 'unclear', index: 0 },
      },
    ],
    editableBrief: {
      title: 'Warehouse Inventory Dashboard',
      summary: 'Internal dashboard for warehouse staff to track stock levels.',
      deliverables: [
        { title: 'Stock level tracking view', sourceConfirmedIndex: 0, notes: '' },
      ],
    },
  });
}

function startQuestionStub() {
  return JSON.stringify({
    question: 'How would you like staff to receive reorder alerts?',
    plainExplanation: 'For example email, SMS, or in-app notifications.',
    priority: 'high',
    targetSummary: 'Alert delivery channel',
  });
}

async function startServer() {
  const repository = createRepository();
  const authService = createTestAuthService();
  const app = createApp({
    repository,
    authService,
    analyzeWithAI: async () => analyzeStub(),
    processClarificationsWithAI: async () => '{}',
    startInterviewWithAI: async () => startQuestionStub(),
    evaluateInterviewTurnWithAI: async () =>
      JSON.stringify({
        extractedFacts: [
          { statement: 'Alerts go by email.', evidenceQuote: 'email', status: 'confirmed' },
        ],
        answerAssessment: 'clear',
        assessmentNote: 'Clear answer.',
        decision: 'ask_next',
        nextQuestion: {
          question: 'Which address receives the alerts?',
          plainExplanation: 'Operations mailbox.',
          priority: 'medium',
          targetSummary: 'Recipient address',
        },
        reportSummary: {
          stillUnresolved: ['Alert recipient address'],
          suggestedTitle: 'Warehouse Inventory Dashboard',
          suggestedSummary: 'Dashboard tracking stock levels with email alerts.',
          suggestedDeliverables: [],
        },
      }),
  });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  return {
    repository,
    authService,
    baseUrl: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

async function api(baseUrl, path, { method = 'GET', token, body, headers = {} } = {}) {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: res.status, json };
}

async function signUp(baseUrl, email, password = 'sup3r-secret-pw') {
  const res = await api(baseUrl, '/api/auth/signup', {
    method: 'POST',
    body: { email, password },
  });
  assert.equal(res.status, 201, `signup failed: ${JSON.stringify(res.json)}`);
  return res.json;
}

async function createBrief(baseUrl, token, overrides = {}) {
  const res = await api(baseUrl, '/api/analyze', {
    method: 'POST',
    token,
    body: { originalRequest: sampleRequest, ...overrides },
  });
  assert.equal(res.status, 201, `analyze failed: ${JSON.stringify(res.json)}`);
  return res.json;
}

test('Signup issues a session, rejects duplicate accounts and weak input', async () => {
  const srv = await startServer();
  try {
    const created = await signUp(srv.baseUrl, 'freelancer-a@example.com');
    assert.match(created.session.accessToken, /^test-/);
    assert.equal(created.user.email, 'freelancer-a@example.com');

    const me = await api(srv.baseUrl, '/api/auth/session', {
      token: created.session.accessToken,
    });
    assert.equal(me.status, 200);
    assert.equal(me.json.user.email, 'freelancer-a@example.com');
    assert.equal(me.json.user.id, created.user.id);

    const duplicate = await api(srv.baseUrl, '/api/auth/signup', {
      method: 'POST',
      body: { email: 'freelancer-a@example.com', password: 'sup3r-secret-pw' },
    });
    assert.equal(duplicate.status, 409);
    assert.equal(duplicate.json.error, 'EMAIL_TAKEN');

    const weak = await api(srv.baseUrl, '/api/auth/signup', {
      method: 'POST',
      body: { email: 'weak@example.com', password: 'short' },
    });
    assert.equal(weak.status, 400);
    assert.equal(weak.json.error, 'INVALID_SIGNUP_INPUT');

    const malformed = await api(srv.baseUrl, '/api/auth/signup', {
      method: 'POST',
      body: { email: 'not-an-email', password: 'sup3r-secret-pw' },
    });
    assert.equal(malformed.status, 400);
  } finally {
    await srv.close();
  }
});

test('Login succeeds with valid credentials and rejects invalid ones', async () => {
  const srv = await startServer();
  try {
    await signUp(srv.baseUrl, 'login@example.com', 'correct-password');

    const wrong = await api(srv.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'login@example.com', password: 'wrong-password' },
    });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.json.error, 'INVALID_CREDENTIALS');

    const unknown = await api(srv.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'nobody@example.com', password: 'whatever-pw' },
    });
    assert.equal(unknown.status, 401);

    const ok = await api(srv.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'login@example.com', password: 'correct-password' },
    });
    assert.equal(ok.status, 200);
    assert.ok(ok.json.session.accessToken);
    assert.ok(ok.json.session.refreshToken);

    const refreshed = await api(srv.baseUrl, '/api/auth/refresh', {
      method: 'POST',
      body: { refreshToken: ok.json.session.refreshToken },
    });
    assert.equal(refreshed.status, 200);
    assert.equal(refreshed.json.user.email, 'login@example.com');

    const badRefresh = await api(srv.baseUrl, '/api/auth/refresh', {
      method: 'POST',
      body: { refreshToken: 'not-a-real-refresh-token' },
    });
    assert.equal(badRefresh.status, 401);
  } finally {
    await srv.close();
  }
});

test('Invalid, expired, and revoked sessions are rejected; logout revokes the token', async () => {
  const srv = await startServer();
  try {
    const { session } = await signUp(srv.baseUrl, 'sessions@example.com');
    const userId = session.accessToken.replace('test-', '');

    const expired = await api(srv.baseUrl, '/api/briefs', {
      token: `test-expired-${userId}`,
    });
    assert.equal(expired.status, 401);
    assert.equal(expired.json.error, 'INVALID_SESSION');

    const invalid = await api(srv.baseUrl, '/api/briefs', { token: 'garbage-token' });
    assert.equal(invalid.status, 401);

    const logout = await api(srv.baseUrl, '/api/auth/logout', {
      method: 'POST',
      token: session.accessToken,
    });
    assert.equal(logout.status, 204);

    const afterLogout = await api(srv.baseUrl, '/api/auth/session', {
      token: session.accessToken,
    });
    assert.equal(afterLogout.status, 401);
  } finally {
    await srv.close();
  }
});

test('Every protected freelancer route rejects unauthenticated access', async () => {
  const srv = await startServer();
  const briefId = crypto.randomUUID();
  try {
    const routes = [
      ['GET', '/api/briefs'],
      ['GET', '/api/dashboard'],
      ['POST', '/api/analyze'],
      ['GET', `/api/briefs/${briefId}`],
      ['PATCH', `/api/briefs/${briefId}`],
      ['POST', `/api/briefs/${briefId}/clarifications`],
      ['POST', `/api/briefs/${briefId}/interview`],
      ['GET', `/api/briefs/${briefId}/interview`],
      ['PATCH', `/api/briefs/${briefId}/interview`],
      ['GET', '/api/auth/session'],
    ];

    for (const [method, path] of routes) {
      const res = await api(srv.baseUrl, path, {
        method,
        body: method === 'GET' ? undefined : {},
      });
      assert.equal(res.status, 401, `${method} ${path} should require authentication`);
      assert.equal(res.json.error, 'AUTH_REQUIRED');
    }
  } finally {
    await srv.close();
  }
});

test('Two accounts have separate workspaces and cannot read each other records', async () => {
  const srv = await startServer();
  try {
    const a = await signUp(srv.baseUrl, 'dev-a@example.com');
    const b = await signUp(srv.baseUrl, 'dev-b@example.com');
    const tokenA = a.session.accessToken;
    const tokenB = b.session.accessToken;

    const briefA = await createBrief(srv.baseUrl, tokenA, { clientLabel: 'Client A' });
    const briefB = await createBrief(srv.baseUrl, tokenB, { clientLabel: 'Client B' });

    assert.notEqual(briefA.id, briefB.id);

    const listA = await api(srv.baseUrl, '/api/briefs', { token: tokenA });
    const listB = await api(srv.baseUrl, '/api/briefs', { token: tokenB });
    assert.deepEqual(
      listA.json.briefs.map((x) => x.id),
      [briefA.id]
    );
    assert.deepEqual(
      listB.json.briefs.map((x) => x.id),
      [briefB.id]
    );

    assert.equal((await api(srv.baseUrl, `/api/briefs/${briefA.id}`, { token: tokenA })).status, 200);
    assert.equal((await api(srv.baseUrl, `/api/briefs/${briefB.id}`, { token: tokenB })).status, 200);

    // Cross-account reads are not found (never a 403 that confirms existence).
    assert.equal((await api(srv.baseUrl, `/api/briefs/${briefB.id}`, { token: tokenA })).status, 404);
    assert.equal((await api(srv.baseUrl, `/api/briefs/${briefA.id}`, { token: tokenB })).status, 404);

    const dashboardA = await api(srv.baseUrl, '/api/dashboard', { token: tokenA });
    const dashboardB = await api(srv.baseUrl, '/api/dashboard', { token: tokenB });
    assert.equal(dashboardA.status, 200);
    assert.equal(dashboardB.status, 200);
    assert.notDeepEqual(dashboardA.json, dashboardB.json);
  } finally {
    await srv.close();
  }
});

test('Cross-account updates and deletes are rejected and never mutate the record', async () => {
  const srv = await startServer();
  try {
    const a = await signUp(srv.baseUrl, 'owner-a@example.com');
    const b = await signUp(srv.baseUrl, 'owner-b@example.com');
    const briefA = await createBrief(srv.baseUrl, a.session.accessToken);

    const hijack = await api(srv.baseUrl, `/api/briefs/${briefA.id}`, {
      method: 'PATCH',
      token: b.session.accessToken,
      body: { expectedVersion: briefA.version, title: 'Hijacked title' },
    });
    assert.equal(hijack.status, 404);

    const hijackClarifications = await api(
      srv.baseUrl,
      `/api/briefs/${briefA.id}/clarifications`,
      {
        method: 'POST',
        token: b.session.accessToken,
        body: { answers: [{ questionId: 'q1', answer: 'Injected answer' }] },
      }
    );
    assert.equal(hijackClarifications.status, 404);

    // No delete route exists; the record must survive even an authenticated guess.
    const deleteAttempt = await api(srv.baseUrl, `/api/briefs/${briefA.id}`, {
      method: 'DELETE',
      token: b.session.accessToken,
    });
    assert.ok(deleteAttempt.status === 404);

    const reloaded = await api(srv.baseUrl, `/api/briefs/${briefA.id}`, {
      token: a.session.accessToken,
    });
    assert.equal(reloaded.status, 200);
    assert.notEqual(reloaded.json.editableBrief.title, 'Hijacked title');
    assert.equal(reloaded.json.version, briefA.version);
    assert.equal(srv.repository.briefs.get(briefA.id).ownerId, a.user.id);
  } finally {
    await srv.close();
  }
});

test('A user id supplied by the client is ignored as proof of ownership', async () => {
  const srv = await startServer();
  try {
    const a = await signUp(srv.baseUrl, 'spoof-a@example.com');
    const b = await signUp(srv.baseUrl, 'spoof-b@example.com');

    const spoofed = await createBrief(srv.baseUrl, a.session.accessToken, {
      clientLabel: 'Spoof attempt',
    });

    // The record belongs to A (verified session).
    assert.equal(srv.repository.briefs.get(spoofed.id).ownerId, a.user.id);
    assert.equal(
      (await api(srv.baseUrl, `/api/briefs/${spoofed.id}`, { token: b.session.accessToken }))
        .status,
      404
    );

    // Ownership fields are not part of any accepted request body: sending them
    // is rejected instead of being interpreted as an ownership claim.
    const bodySpoof = await api(srv.baseUrl, `/api/briefs/${spoofed.id}`, {
      method: 'PATCH',
      token: a.session.accessToken,
      body: { owner_user_id: b.user.id, expectedVersion: spoofed.version },
    });
    assert.equal(bodySpoof.status, 400);
    assert.equal(
      srv.repository.briefs.get(spoofed.id).ownerId,
      a.user.id,
      'ownership must not change after a rejected spoof attempt'
    );

    // A spoofed user-id header does not substitute for a session.
    const headerSpoof = await api(srv.baseUrl, '/api/briefs', {
      headers: { 'x-user-id': b.user.id },
    });
    assert.equal(headerSpoof.status, 401);
  } finally {
    await srv.close();
  }
});

test('Client interview links work without a freelancer account and never expose the workspace', async () => {
  const srv = await startServer();
  try {
    const a = await signUp(srv.baseUrl, 'interview-owner@example.com');
    const b = await signUp(srv.baseUrl, 'interview-other@example.com');
    const brief = await createBrief(srv.baseUrl, a.session.accessToken, {
      clientLabel: 'Confidential Client Ltd',
    });

    const created = await api(srv.baseUrl, `/api/briefs/${brief.id}/interview`, {
      method: 'POST',
      token: a.session.accessToken,
    });
    assert.equal(created.status, 201);
    const token = created.json.interviewUrl.replace('/interview/', '');

    // Cross-account interview management is blocked.
    const crossAccountCalls = [
      ['POST', {}],
      ['GET', undefined],
      ['PATCH', { rejectedKey: 'suggestion-title' }],
    ];
    for (const [method, body] of crossAccountCalls) {
      const res = await api(srv.baseUrl, `/api/briefs/${brief.id}/interview`, {
        method,
        token: b.session.accessToken,
        ...(body !== undefined ? { body } : {}),
      });
      assert.equal(res.status, 404, `${method} interview cross-account should be 404`);
    }

    // The client needs no account at all.
    const clientView = await api(srv.baseUrl, `/api/interview/${token}`);
    assert.equal(clientView.status, 200);
    assert.equal(clientView.json.projectTitle, 'Warehouse Inventory Dashboard');
    const serialized = JSON.stringify(clientView.json);
    assert.equal(serialized.includes('Confidential Client Ltd'), false);
    assert.equal(serialized.includes('owner_user_id'), false);
    assert.equal(serialized.includes('developer_interaction_id'), false);
    assert.equal('report' in clientView.json, false);

    const answer = await api(srv.baseUrl, `/api/interview/${token}/answer`, {
      method: 'POST',
      body: { expectedVersion: clientView.json.version, answer: 'Email please.' },
    });
    assert.equal(answer.status, 200);
    assert.equal(answer.json.turnsCompleted, 1);

    // The freelancer still sees the transcript; the other account still cannot.
    const ownerView = await api(srv.baseUrl, `/api/briefs/${brief.id}/interview`, {
      token: a.session.accessToken,
    });
    assert.equal(ownerView.status, 200);
    assert.equal(ownerView.json.session.turns.length, 1);
    assert.equal(
      (
        await api(srv.baseUrl, `/api/briefs/${brief.id}/interview`, {
          token: b.session.accessToken,
        })
      ).status,
      404
    );

    // Unknown interview tokens are rejected without authentication.
    const bogus = await api(srv.baseUrl, `/api/interview/${'a'.repeat(43)}`);
    assert.equal(bogus.status, 404);
  } finally {
    await srv.close();
  }
});

test('Without a configured auth service protected routes fail closed', async () => {
  const app = createApp({
    repository: createRepository(),
    authService: null,
    analyzeWithAI: async () => analyzeStub(),
  });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  try {
    const res = await api(baseUrl, '/api/briefs', { token: 'anything' });
    assert.equal(res.status, 503);
    assert.equal(res.json.error, 'AUTH_NOT_CONFIGURED');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
