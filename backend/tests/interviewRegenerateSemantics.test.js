import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';
import { createTestAuthService } from './helpers/testAuth.js';

const OWNER = 'o';

function baseBrief() {
  return {
    id: crypto.randomUUID(),
    version: 1,
    ownerTokenHash: OWNER,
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

function createRepo() {
  const briefs = new Map();
  const sessions = new Map();
  const calls = { closeOpen: 0, createSession: 0 };

  return {
    calls,
    briefs,
    sessions,
    async createBrief(brief) {
      const b = structuredClone(brief);
      b.ownerTokenHash = OWNER;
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
    async closeOpenInterviewSessions(briefId) {
      calls.closeOpen += 1;
      for (const s of sessions.values()) {
        if (s.briefId === briefId && (s.status === 'pending' || s.status === 'in_progress')) {
          s.status = 'closed';
        }
      }
    },
    async createInterviewSession(session) {
      const s = { ...structuredClone(session) };
      sessions.set(s.id, s);
      calls.createSession += 1;
      return structuredClone(s);
    },
  };
}

const startStub = async () =>
  JSON.stringify({ question: 'What is the primary goal?', plainExplanation: 'Some explanation.', priority: 'high', targetSummary: 'A portal' });

const TOKEN = crypto.randomUUID();

async function postInterview(base, id, body) {
  const res = await fetch(`${base}/api/briefs/${id}/interview`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', authorization: `Bearer test-${TOKEN}` },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json };
}

async function setup() {
  const repo = createRepo();
  const brief = baseBrief();
  await repo.createBrief(brief);
  const app = createApp({ authService: createTestAuthService(),
    repository: repo,
    analyzeWithAI: async () => ({}),
    processClarificationsWithAI: async () => ({}),
    startInterviewWithAI: startStub,
  });
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  return { repo, base: `http://127.0.0.1:${server.address().port}`, brief, server };
}

function seedOpenSession(repo, briefId) {
  const s = {
    id: crypto.randomUUID(),
    briefId,
    status: 'pending',
    currentQuestion: { id: crypto.randomUUID(), turnNumber: 1, question: 'Q1?', plainExplanation: 'P', priority: 'high', targetSummary: 'T' },
    turns: [],
    report: null,
    version: 1,
    maxTurns: 25,
    expiresAt: new Date(Date.now() + 86400000).toISOString(),
    startedAt: null,
    completedAt: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  repo.sessions.set(s.id, s);
  return s;
}

test('R2-F2: regenerate:false with an existing open session reuses it (200, no new session)', async (t) => {
  const { repo, base, brief, server } = await setup();
  t.after(() => server.close());
  const seeded = seedOpenSession(repo, brief.id);
  const r = await postInterview(base, brief.id, { regenerate: false });
  assert.equal(r.status, 200);
  assert.equal(r.json.session.id, seeded.id);
  assert.equal(repo.calls.createSession, 0);
  assert.equal(repo.calls.closeOpen, 0);
  assert.equal(repo.sessions.get(seeded.id).status, 'pending');
});

test('R2-F2: regenerate:true with an existing open session creates a new one and closes the old', async (t) => {
  const { repo, base, brief, server } = await setup();
  t.after(() => server.close());
  const seeded = seedOpenSession(repo, brief.id);
  const r = await postInterview(base, brief.id, { regenerate: true });
  assert.equal(r.status, 201);
  assert.notEqual(r.json.session.id, seeded.id);
  assert.equal(repo.calls.createSession, 1);
  assert.equal(repo.calls.closeOpen, 1);
  assert.equal(repo.sessions.get(seeded.id).status, 'closed');
});

test('R2-F2: regenerate:false with no open session creates a session', async (t) => {
  const { repo, base, brief, server } = await setup();
  t.after(() => server.close());
  const r = await postInterview(base, brief.id, { regenerate: false });
  assert.equal(r.status, 201);
  assert.ok(r.json.session);
  assert.equal(repo.calls.createSession, 1);
});

test('R2-F2: omitted regenerate keeps legacy behaviour (closes open sessions, creates new)', async (t) => {
  const { repo, base, brief, server } = await setup();
  t.after(() => server.close());
  const seeded = seedOpenSession(repo, brief.id);
  const r = await postInterview(base, brief.id, {});
  assert.equal(r.status, 201);
  assert.notEqual(r.json.session.id, seeded.id);
  assert.equal(repo.calls.createSession, 1);
  assert.equal(repo.calls.closeOpen, 1);
  assert.equal(repo.sessions.get(seeded.id).status, 'closed');
});
