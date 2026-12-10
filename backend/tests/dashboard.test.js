import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';
import { createTestAuthService } from './helpers/testAuth.js';
import { computeDashboardMetrics } from '../src/utils/dashboardMetrics.js';

function createDashboardTestRepository() {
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
      for (const key of [
        'editableBrief',
        'clientLabel',
        'outcomeNotes',
        'outcomeVerifiedAt',
        'outcomeStatus',
        'rejectionReason',
        'rejectionNote',
        'briefReviewedAt',
      ]) {
        if (updates[key] !== undefined) e.brief[key] = updates[key];
      }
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
      Object.assign(entry.session, updates);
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

test('computeDashboardMetrics calculates real overview, funnel, and rejection insights without counting pending projects', () => {
  const now = new Date('2026-12-08T12:00:00Z');
  const future = '2026-12-20T12:00:00Z';
  const past = '2026-12-01T12:00:00Z';

  const briefs = [
    {
      id: 'b1',
      clientLabel: 'Alpha',
      editableBrief: { title: 'Alpha App' },
      outcomeStatus: 'converted',
      briefReviewedAt: '2026-12-08T11:00:00Z',
      createdAt: '2026-12-08T09:00:00Z',
      updatedAt: '2026-12-08T11:00:00Z',
    },
    {
      id: 'b2',
      clientLabel: 'Beta',
      editableBrief: { title: 'Beta Portal' },
      outcomeStatus: 'rejected',
      rejectionReason: 'budget_disagreement',
      rejectionNote: 'Client budget was half of estimate.',
      briefReviewedAt: '2026-12-08T10:30:00Z',
      createdAt: '2026-12-08T08:00:00Z',
      updatedAt: '2026-12-08T10:30:00Z',
    },
    {
      id: 'b3',
      clientLabel: 'Gamma',
      editableBrief: { title: 'Gamma Site' },
      outcomeStatus: null, // pending project
      createdAt: '2026-12-08T07:00:00Z',
      updatedAt: '2026-12-08T07:00:00Z',
    },
  ];

  const sessions = [
    {
      id: 's1',
      briefId: 'b1',
      status: 'completed',
      turns: [{ id: 't1' }],
      firstOpenedAt: '2026-12-08T09:30:00Z',
      startedAt: '2026-12-08T09:35:00Z',
      expiresAt: future,
      updatedAt: '2026-12-08T09:40:00Z',
    },
    {
      id: 's2-old',
      briefId: 'b2',
      status: 'closed',
      turns: [],
      firstOpenedAt: null,
      startedAt: null,
      expiresAt: future,
      updatedAt: '2026-12-08T08:10:00Z',
    },
    {
      id: 's2',
      briefId: 'b2',
      status: 'completed',
      turns: [{ id: 't2' }],
      firstOpenedAt: '2026-12-08T08:20:00Z',
      startedAt: '2026-12-08T08:25:00Z',
      expiresAt: future,
      updatedAt: '2026-12-08T08:30:00Z',
    },
    {
      id: 's3',
      briefId: 'b3',
      status: 'pending',
      turns: [],
      firstOpenedAt: null,
      startedAt: null,
      expiresAt: past, // expired link -> needs_attention
      updatedAt: '2026-12-08T07:05:00Z',
    },
  ];

  const metrics = computeDashboardMetrics(briefs, sessions, now);

  assert.equal(metrics.overview.totalProjects, 3);
  assert.equal(metrics.overview.interviewLinksCreated, 4);
  assert.equal(metrics.overview.linksUsed, 2);
  assert.equal(metrics.overview.linksOpened, 2);
  assert.equal(metrics.overview.linksRevokedOrExpired, 2); // s2-old closed + s3 expired
  assert.equal(metrics.overview.convertedClients, 1);
  assert.equal(metrics.overview.rejectedProjects, 1);
  assert.equal(metrics.overview.conversionRate, 50); // 1 / (1 + 1), pending b3 excluded

  assert.deepEqual(metrics.funnel, {
    linkGenerated: 3,
    clientOpened: 2,
    clientCompleted: 2,
    freelancerReviewed: 2,
    converted: 1,
  });

  assert.deepEqual(metrics.rejectionBreakdown, [
    { reason: 'budget_disagreement', count: 1 },
  ]);

  assert.equal(metrics.projects[2].pipelineStatus, 'needs_attention');
  assert.equal(metrics.projects[2].linkState, 'expired');
});

test('GET /api/dashboard, PATCH outcomes/rejection validation, and clientSummary privacy', async () => {
  const repository = createDashboardTestRepository();
  const app = createApp({ authService: createTestAuthService(),
    repository,
    analyzeWithAI: async () =>
      JSON.stringify({
        findings: {
          confirmed: [{ statement: 'Portal needed.', sourceQuote: 'web portal' }],
          unclear: [],
          missing: [{ topic: 'Auth', reason: 'Missing.' }],
        },
        clarificationQuestions: [
          {
            priority: 'high',
            question: 'How should users log in?',
            rationale: 'Access control.',
            target: { kind: 'missing', index: 0 },
          },
        ],
        editableBrief: {
          title: 'Client Portal',
          summary: 'A web portal.',
          deliverables: [{ title: 'Portal UI', sourceConfirmedIndex: 0, notes: '' }],
        },
      }),
    processClarificationsWithAI: async () => '{}',
    startInterviewWithAI: async () =>
      JSON.stringify({
        question: 'How should users sign in?',
        plainExplanation: 'Email code or password.',
        priority: 'high',
        targetSummary: 'Sign-in',
      }),
    evaluateInterviewTurnWithAI: async () =>
      JSON.stringify({
        extractedFacts: [
          {
            statement: 'Users sign in with an email code.',
            evidenceClauseIndex: 0,
            status: 'confirmed',
          },
        ],
        answerAssessment: 'clear',
        assessmentNote: 'Internal AI note that client must never see.',
        decision: 'complete',
        nextQuestion: null,
        reportSummary: {
          stillUnresolved: [],
          suggestedTitle: 'Portal with Email Code',
          suggestedSummary: 'Portal with email code login.',
          suggestedDeliverables: [],
        },
      }),
  });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${server.address().port}`;
  const owner = crypto.randomUUID();

  try {
    const brief = await (
      await fetch(`${baseUrl}/api/analyze`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer test-${owner}` },
        body: JSON.stringify({
          originalRequest: 'We need a web portal for our clinic patients.',
          clientLabel: 'Clinic A',
        }),
      })
    ).json();

    // Reject without rejectionReason -> 400
    const badReject = await fetch(`${baseUrl}/api/briefs/${brief.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', authorization: `Bearer test-${owner}` },
      body: JSON.stringify({ expectedVersion: brief.version, outcomeStatus: 'rejected' }),
    });
    assert.equal(badReject.status, 400);

    // Create interview, open it, and complete it
    const iv = await (
      await fetch(`${baseUrl}/api/briefs/${brief.id}/interview`, {
        method: 'POST',
        headers: { authorization: `Bearer test-${owner}` },
      })
    ).json();
    const token = iv.interviewUrl.replace('/interview/', '');

    await fetch(`${baseUrl}/api/interview/${token}`);
    const completed = await (
      await fetch(`${baseUrl}/api/interview/${token}/answer`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': 'done-1' },
        body: JSON.stringify({
          expectedVersion: 1,
          answer: 'Users should sign in with an email code.',
        }),
      })
    ).json();

    assert.equal(completed.status, 'completed');
    assert.deepEqual(completed.clientSummary.confirmedPoints, [
      'Users sign in with an email code.',
    ]);
    assert.equal('assessmentNote' in completed, false);

    // Mark reviewed & rejected with reason
    const rejected = await (
      await fetch(`${baseUrl}/api/briefs/${brief.id}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', authorization: `Bearer test-${owner}` },
        body: JSON.stringify({
          expectedVersion: brief.version,
          briefReviewedAt: new Date().toISOString(),
          outcomeStatus: 'rejected',
          rejectionReason: 'budget_disagreement',
          rejectionNote: 'Out of budget.',
        }),
      })
    ).json();
    assert.equal(rejected.outcomeStatus, 'rejected');
    assert.equal(rejected.rejectionReason, 'budget_disagreement');

    const dash = await (
      await fetch(`${baseUrl}/api/dashboard`, {
        headers: { authorization: `Bearer test-${owner}` },
      })
    ).json();
    assert.equal(dash.overview.totalProjects, 1);
    assert.equal(dash.overview.linksOpened, 1);
    assert.equal(dash.overview.linksUsed, 1);
    assert.equal(dash.overview.rejectedProjects, 1);
    assert.equal(dash.overview.conversionRate, 0);
    assert.equal(dash.funnel.clientCompleted, 1);
    assert.equal(dash.funnel.freelancerReviewed, 1);
    assert.deepEqual(dash.rejectionBreakdown, [
      { reason: 'budget_disagreement', count: 1 },
    ]);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
