import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';
import { createTestAuthService } from './helpers/testAuth.js';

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

function createRepo() {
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
    async listBriefsByOwner() {
      return [];
    },
    async getBriefById(id) {
      const b = briefs.get(id);
      return b ? structuredClone(b) : null;
    },
    async listInterviewSessionsByBriefId(briefId) {
      return Array.from(sessions.values())
        .filter((s) => s.briefId === briefId)
        .map((s) => structuredClone(s));
    },
    async getLatestInterviewSessionByBriefId(briefId) {
      let latest = null;
      for (const s of sessions.values()) {
        if (s.briefId === briefId && (!latest || s.createdAt > latest.createdAt)) latest = s;
      }
      return latest ? structuredClone(latest) : null;
    },
    async updateEditableBrief(id, ownerTokenHash, expectedVersion, updates) {
      const b = briefs.get(id);
      if (!b || b.version !== expectedVersion) return { conflict: true, brief: null };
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
        if (updates[key] !== undefined) b[key] = updates[key];
      }
      b.version += 1;
      b.updatedAt = updates.updatedAt;
      return { conflict: false, brief: structuredClone(b) };
    },
  };
}

function makeReport({ facts = [], recommendations = [] } = {}) {
  return {
    schemaVersion: 2,
    generatedAt: new Date().toISOString(),
    totalTurns: 1,
    confirmedFromInterview: facts,
    stillUnresolved: [],
    unresolvedItems: [],
    gapStatuses: [],
    aiRecommendations: recommendations,
    rejectedSuggestionKeys: [],
    pendingBriefSuggestions: { title: null, summary: null, deliverables: [] },
  };
}

function addSession(repo, briefId, report) {
  const session = {
    id: crypto.randomUUID(),
    briefId,
    status: 'completed',
    currentQuestion: null,
    turns: [],
    version: 1,
    report,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  repo.sessions.set(session.id, session);
  return session;
}

function deliv(id, title, sourceType, sourceId) {
  return {
    id,
    title,
    requirementStatus: 'confirmed',
    completionStatus: 'completed',
    sourceType,
    sourceId,
    notes: '',
  };
}

const TOKEN = crypto.randomUUID();

async function patchBrief(base, id, body) {
  const res = await fetch(`${base}/api/briefs/${id}`, {
    method: 'PATCH',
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
    startInterviewWithAI: async () => '{}',
  });
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  return { repo, base: `http://127.0.0.1:${server.address().port}`, brief, server };
}

// Two sessions for brief: earlier (with a recommendation + confirmed fact) and latest (empty).
async function setupWithSessions() {
  const { repo, base, brief, server } = await setup();
  const earlierReport = makeReport({
    facts: [{ id: 'fact-A1', statement: 'Fact A1' }],
    recommendations: [{ id: 'rec-A1', category: 'c', recommendation: 'r', rationale: 'r' }],
  });
  addSession(repo, brief.id, earlierReport);
  addSession(repo, brief.id, makeReport());
  return { repo, base, brief, server };
}

test('D-08: recommendation from an earlier session remains a valid deliverable source', async (t) => {
  const { base, brief, server } = await setupWithSessions();
  t.after(() => server.close());
  const r = await patchBrief(base, brief.id, {
    deliverables: [deliv('d1', 'Use recommendation from earlier session', 'ai_recommendation', 'rec-A1')],
  });
  assert.equal(r.status, 200);
  assert.equal(r.json.editableBrief.deliverables[0].sourceId, 'rec-A1');
});

test('D-08: fabricated recommendation id is rejected', async (t) => {
  const { base, brief, server } = await setupWithSessions();
  t.after(() => server.close());
  const r = await patchBrief(base, brief.id, {
    deliverables: [deliv('d1', 'Use fabricated recommendation', 'ai_recommendation', 'rec-bogus')],
  });
  assert.equal(r.status, 400);
  assert.equal(r.json.error, 'INVALID_DELIVERABLE_SOURCE');
});

test('D-08: confirmed fact from an earlier session remains a valid client_clarification source', async (t) => {
  const { base, brief, server } = await setupWithSessions();
  t.after(() => server.close());
  const r = await patchBrief(base, brief.id, {
    deliverables: [deliv('d1', 'Use fact from earlier session', 'client_clarification', 'fact-A1')],
  });
  assert.equal(r.status, 200);
});

test('D-08: recommendation from another brief is rejected', async (t) => {
  const { repo, base, brief, server } = await setupWithSessions();
  t.after(() => server.close());
  // second brief with its own recommendation
  const otherBrief = baseBrief();
  await repo.createBrief(otherBrief);
  addSession(repo, otherBrief.id, makeReport({ recommendations: [{ id: 'rec-B1', category: 'c', recommendation: 'r', rationale: 'r' }] }));
  const r = await patchBrief(base, brief.id, {
    deliverables: [deliv('d1', 'Use recommendation from another brief', 'ai_recommendation', 'rec-B1')],
  });
  assert.equal(r.status, 400);
  assert.equal(r.json.error, 'INVALID_DELIVERABLE_SOURCE');
});

test('D-08: current-session recommendation still works', async (t) => {
  const { repo, base, brief, server } = await setupWithSessions();
  t.after(() => server.close());
  let latest = null;
  for (const s of repo.sessions.values()) {
    if (s.briefId === brief.id && (!latest || s.createdAt > latest.createdAt)) latest = s;
  }
  latest.report = makeReport({ recommendations: [{ id: 'rec-B1', category: 'c', recommendation: 'r', rationale: 'r' }] });
  const r = await patchBrief(base, brief.id, {
    deliverables: [deliv('d1', 'Use current recommendation', 'ai_recommendation', 'rec-B1')],
  });
  assert.equal(r.status, 200);
});

test('D-08: previously approved deliverables remain editable (re-send same array)', async (t) => {
  const { base, brief, server } = await setupWithSessions();
  t.after(() => server.close());
  const first = await patchBrief(base, brief.id, {
    deliverables: [deliv('d1', 'Use recommendation from earlier session', 'ai_recommendation', 'rec-A1')],
  });
  assert.equal(first.status, 200);
  const second = await patchBrief(base, brief.id, {
    deliverables: first.json.editableBrief.deliverables,
  });
  assert.equal(second.status, 200);
  assert.equal(second.json.editableBrief.deliverables.length, 1);
  assert.equal(second.json.editableBrief.deliverables[0].sourceId, 'rec-A1');
});
