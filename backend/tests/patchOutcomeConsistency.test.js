import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';
import { createTestAuthService } from './helpers/testAuth.js';

function createRepo() {
  const briefs = new Map();
  return {
    briefs,
    async createBrief(brief) {
      briefs.set(brief.id, { brief: structuredClone(brief), ownerTokenHash: 'o' });
      return structuredClone(brief);
    },
    async listBriefsByOwner() {
      return [];
    },
    async getBriefById(id) {
      const e = briefs.get(id);
      return e ? structuredClone(e.brief) : null;
    },
    async updateEditableBrief(id, ownerTokenHash, expectedVersion, updates) {
      const e = briefs.get(id);
      if (!e || e.brief.version !== expectedVersion) {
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
  };
}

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
  const base = `http://127.0.0.1:${server.address().port}`;
  return { repo, base, brief, server };
}

test('R2-F1: rejectionReason alone is rejected (400)', async (t) => {
  const { repo, base, brief, server } = await setup();
  t.after(() => server.close());
  const r = await patchBrief(base, brief.id, { rejectionReason: 'other' });
  assert.equal(r.status, 400);
  assert.equal(r.json.error, 'INVALID_PATCH_BODY');
  const stored = repo.briefs.get(brief.id).brief;
  assert.equal(stored.rejectionReason, null);
});

test('R2-F1: rejected status with a valid reason is accepted (200)', async (t) => {
  const { base, brief, server } = await setup();
  t.after(() => server.close());
  const r = await patchBrief(base, brief.id, { outcomeStatus: 'rejected', rejectionReason: 'other' });
  assert.equal(r.status, 200);
  assert.equal(r.json.outcomeStatus, 'rejected');
  assert.equal(r.json.rejectionReason, 'other');
});

test('R2-F1: rejected status without a reason is rejected (400)', async (t) => {
  const { base, brief, server } = await setup();
  t.after(() => server.close());
  const r = await patchBrief(base, brief.id, { outcomeStatus: 'rejected' });
  assert.equal(r.status, 400);
});

test('R2-F1: clearing a previous rejection via outcomeStatus null works', async (t) => {
  const { base, brief, server } = await setup();
  t.after(() => server.close());
  await patchBrief(base, brief.id, { outcomeStatus: 'rejected', rejectionReason: 'other' });
  const r = await patchBrief(base, brief.id, { outcomeStatus: null });
  assert.equal(r.status, 200);
  assert.equal(r.json.outcomeStatus, null);
  assert.equal(r.json.rejectionReason, null);
});

test('R2-F1: clearing the reason while keeping outcomeStatus rejected is rejected (400)', async (t) => {
  const { base, brief, server } = await setup();
  t.after(() => server.close());
  await patchBrief(base, brief.id, { outcomeStatus: 'rejected', rejectionReason: 'other' });
  const r = await patchBrief(base, brief.id, { rejectionReason: null });
  assert.equal(r.status, 400);
});

test('R2-F1: changing a previous rejection (re-assert rejected with new reason) is accepted', async (t) => {
  const { base, brief, server } = await setup();
  t.after(() => server.close());
  await patchBrief(base, brief.id, { outcomeStatus: 'rejected', rejectionReason: 'other' });
  const r = await patchBrief(base, brief.id, { outcomeStatus: 'rejected', rejectionReason: 'timeline_disagreement' });
  assert.equal(r.status, 200);
  assert.equal(r.json.outcomeStatus, 'rejected');
  assert.equal(r.json.rejectionReason, 'timeline_disagreement');
});
