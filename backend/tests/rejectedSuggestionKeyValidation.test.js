import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';
import { createTestAuthService } from './helpers/testAuth.js';

const TOKEN = crypto.randomUUID();

function baseBrief() {
  return {
    id: crypto.randomUUID(),
    version: 1,
    ownerTokenHash: 'o',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    originalRequest: 'Build an internal portal for staff.',
    intakeContext: {},
    findings: { confirmed: [], unclear: [], missing: [] },
    clarificationQuestions: [],
    clarificationAnswers: [],
    clarifiedFacts: [],
    followUpQuestions: [],
    editableBrief: { title: 'T', summary: 'S', deliverables: [] },
    clientLabel: null,
    outcomeNotes: null,
    outcomeStatus: null,
    rejectionReason: null,
    rejectionNote: null,
    briefReviewedAt: null,
    outcomeVerifiedAt: null,
    developerInteractionId: null,
    developerHistory: [],
  };
}

function makeRepo() {
  const briefs = new Map();
  const sessions = new Map();
  return {
    briefs,
    sessions,
    async createBrief(brief) {
      const b = structuredClone(brief);
      b.ownerTokenHash = 'o';
      briefs.set(b.id, b);
      return structuredClone(b);
    },
    async getBriefById(id) {
      const b = briefs.get(id);
      return b ? structuredClone(b) : null;
    },
    async getLatestInterviewSessionByBriefId(briefId) {
      let latest = null;
      for (const s of sessions.values()) {
        if (s.briefId === briefId && (!latest || s.createdAt > latest.createdAt)) latest = s;
      }
      return latest ? structuredClone(latest) : null;
    },
    async updateInterviewReport(id, expectedVersion, report) {
      const s = sessions.get(id);
      if (!s || s.version !== expectedVersion) return { conflict: true, session: null };
      s.report = structuredClone(report);
      s.version += 1;
      return { conflict: false, session: structuredClone(s) };
    },
  };
}

function makeReport() {
  return {
    schemaVersion: 2,
    generatedAt: new Date().toISOString(),
    totalTurns: 1,
    confirmedFromInterview: [],
    stillUnresolved: [],
    unresolvedItems: [],
    gapStatuses: [],
    aiRecommendations: [{ id: 'rec-1', category: 'cat', recommendation: 'Rec', rationale: 'r' }],
    rejectedSuggestionKeys: [],
    pendingBriefSuggestions: {
      title: 'New Title',
      summary: 'New summary',
      deliverables: [{ id: 'deliv-1', title: 'D1', notes: '' }],
    },
  };
}

async function setup() {
  const repo = makeRepo();
  const brief = baseBrief();
  await repo.createBrief(brief);
  const session = {
    id: crypto.randomUUID(),
    briefId: brief.id,
    status: 'completed',
    currentQuestion: null,
    turns: [],
    version: 1,
    report: makeReport(),
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  repo.sessions.set(session.id, session);
  const app = createApp({ authService: createTestAuthService(),
    repository: repo,
    analyzeWithAI: async () => ({}),
    processClarificationsWithAI: async () => ({}),
    startInterviewWithAI: async () => '{}',
  });
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  return { repo, base: `http://127.0.0.1:${server.address().port}`, brief, server };
}

async function patchReject(base, id, rejectedKey) {
  const res = await fetch(`${base}/api/briefs/${id}/interview`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', authorization: `Bearer test-${TOKEN}` },
    body: JSON.stringify({ rejectedKey }),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json };
}

test('R2-F3: valid suggestion key is accepted and persisted', async (t) => {
  const { base, brief, server } = await setup();
  t.after(() => server.close());
  const r = await patchReject(base, brief.id, 'suggestion-title');
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.session.report.rejectedSuggestionKeys, ['suggestion-title']);
});

test('R2-F3: repeated valid key is idempotent (no duplicates)', async (t) => {
  const { base, brief, server } = await setup();
  t.after(() => server.close());
  await patchReject(base, brief.id, 'suggestion-title');
  const r = await patchReject(base, brief.id, 'suggestion-title');
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.session.report.rejectedSuggestionKeys, ['suggestion-title']);
});

test('R2-F3: unknown key is rejected (400 INVALID_SUGGESTION_KEY)', async (t) => {
  const { base, brief, server } = await setup();
  t.after(() => server.close());
  const r = await patchReject(base, brief.id, 'bogus-key');
  assert.equal(r.status, 400);
  assert.equal(r.json.error, 'INVALID_SUGGESTION_KEY');
  assert.equal(r.json.session, undefined);
});

test('R2-F3: keys for recommendations and deliverables are valid', async (t) => {
  const { base, brief, server } = await setup();
  t.after(() => server.close());
  const r1 = await patchReject(base, brief.id, 'deliv-deliv-1');
  const r2 = await patchReject(base, brief.id, 'rec-rec-1');
  assert.equal(r1.status, 200);
  assert.equal(r2.status, 200);
  assert.deepEqual(r2.json.session.report.rejectedSuggestionKeys, ['deliv-deliv-1', 'rec-rec-1']);
});

test('R2-F3: with empty suggestion data, no key is valid', async (t) => {
  const { repo, base, brief, server } = await setup();
  t.after(() => server.close());
  // overwrite the report with one that has no pending suggestions
  const session = [...repo.sessions.values()][0];
  session.report = {
    ...session.report,
    aiRecommendations: [],
    pendingBriefSuggestions: { title: null, summary: null, deliverables: [] },
  };
  const r = await patchReject(base, brief.id, 'suggestion-title');
  assert.equal(r.status, 400);
  assert.equal(r.json.error, 'INVALID_SUGGESTION_KEY');
});
