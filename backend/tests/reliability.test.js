import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';
import { createTestAuthService } from './helpers/testAuth.js';
import { analyzeProjectRequest } from '../src/services/nvidiaNim.js';

function createConcurrentInMemoryRepository({ failNextClarificationSave = false } = {}) {
  const store = new Map();
  let failSave = failNextClarificationSave;

  return {
    async createBrief(brief, ownerTokenHash) {
      store.set(brief.id, { brief: structuredClone(brief), ownerTokenHash });
      return structuredClone(brief);
    },
    async listBriefsByOwner(ownerTokenHash) {
      const results = [];
      for (const entry of store.values()) {
        if (entry.ownerTokenHash === ownerTokenHash) {
          results.push({
            id: entry.brief.id,
            clientLabel: entry.brief.clientLabel,
            title: entry.brief.editableBrief.title,
            createdAt: entry.brief.createdAt,
            updatedAt: entry.brief.updatedAt,
            outcomeVerifiedAt: entry.brief.outcomeVerifiedAt,
          });
        }
      }
      return results;
    },
    async getBriefById(id, ownerTokenHash) {
      const entry = store.get(id);
      if (!entry || entry.ownerTokenHash !== ownerTokenHash) return null;
      return structuredClone(entry.brief);
    },
    async updateEditableBrief(id, ownerTokenHash, expectedVersion, updates) {
      const entry = store.get(id);
      if (
        !entry ||
        entry.ownerTokenHash !== ownerTokenHash ||
        entry.brief.version !== expectedVersion
      ) {
        return { conflict: true, brief: null };
      }
      if (updates.editableBrief !== undefined) entry.brief.editableBrief = updates.editableBrief;
      if (updates.clientLabel !== undefined) entry.brief.clientLabel = updates.clientLabel;
      if (updates.outcomeNotes !== undefined) entry.brief.outcomeNotes = updates.outcomeNotes;
      if (updates.outcomeVerifiedAt !== undefined) {
        entry.brief.outcomeVerifiedAt = updates.outcomeVerifiedAt;
      }
      entry.brief.version += 1;
      entry.brief.updatedAt = updates.updatedAt;
      return { conflict: false, brief: structuredClone(entry.brief) };
    },
    async saveClarificationUpdate(id, ownerTokenHash, expectedVersion, updates) {
      if (failSave) {
        failSave = false;
        const err = new Error('Failed to save clarification update.');
        err.code = 'DB_WRITE_FAILED';
        err.statusCode = 500;
        throw err;
      }
      const entry = store.get(id);
      if (
        !entry ||
        entry.ownerTokenHash !== ownerTokenHash ||
        entry.brief.version !== expectedVersion
      ) {
        return { conflict: true, brief: null };
      }
      entry.brief.version += 1;
      entry.brief.clarificationAnswers = updates.clarificationAnswers;
      entry.brief.clarifiedFacts = updates.clarifiedFacts;
      entry.brief.followUpQuestions = updates.followUpQuestions;
      entry.brief.editableBrief = updates.editableBrief;
      entry.brief.updatedAt = updates.updatedAt;
      return { conflict: false, brief: structuredClone(entry.brief) };
    },
  };
}

const sampleRequest =
  'Build an internal inventory dashboard for warehouse staff to track stock levels and reorder alerts.';

function stubInitialAi() {
  return JSON.stringify({
    findings: {
      confirmed: [
        {
          statement: 'Dashboard must track stock levels.',
          sourceQuote: 'track stock levels',
        },
      ],
      unclear: [
        {
          statement: 'Reorder alert channel is unspecified.',
          ambiguity: 'Does not specify email or SMS.',
          sourceQuote: 'reorder alerts',
        },
      ],
      missing: [
        {
          topic: 'Data source',
          reason: 'No stock data source is specified.',
        },
      ],
    },
    clarificationQuestions: [
      {
        priority: 'high',
        question: 'How should warehouse staff receive reorder alerts?',
        rationale: 'Determines notification integrations.',
        target: { kind: 'unclear', index: 0 },
      },
      {
        priority: 'medium',
        question: 'Where is your current stock data stored?',
        rationale: 'Needed for data sync.',
        target: { kind: 'missing', index: 0 },
      },
    ],
    editableBrief: {
      title: 'Warehouse Inventory Dashboard',
      summary: 'Internal dashboard for warehouse staff to track stock levels.',
      deliverables: [
        {
          title: 'Stock level tracking view',
          sourceConfirmedIndex: 0,
          notes: '',
        },
      ],
    },
  });
}

async function startServer({ repository, processClarificationsWithAI }) {
  const app = createApp({ authService: createTestAuthService(),
    repository,
    analyzeWithAI: async () => stubInitialAi(),
    processClarificationsWithAI,
  });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const { port } = server.address();
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

async function seedBrief(baseUrl, owner) {
  const res = await fetch(`${baseUrl}/api/analyze`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer test-${owner}` },
    body: JSON.stringify({ originalRequest: sampleRequest, clientLabel: 'Keep Me Label' }),
  });
  assert.equal(res.status, 201);
  const body = await res.json();
  assert.equal(body.version, 1);
  return body;
}

test('Two simultaneous clarification submissions: one succeeds (200) and one returns 409 without lost updates', async () => {
  const repository = createConcurrentInMemoryRepository();
  const srv = await startServer({
    repository,
    processClarificationsWithAI: async ({ newAnswers }) => {
      // Simulate AI latency so both requests read version 1 before either writes
      await new Promise((r) => setTimeout(r, 40));
      return JSON.stringify({
        clarifiedFacts: [
          {
            answerIndex: 0,
            statement: `Confirmed from ${newAnswers[0].questionId}: ${newAnswers[0].answer}`,
            status: 'confirmed',
          },
        ],
        followUpQuestions: [],
        updatedBrief: {
          title: 'Warehouse Inventory Dashboard',
          summary: 'Internal dashboard for warehouse staff to track stock levels.',
          newDeliverables: [
            {
              title: `Deliverable for ${newAnswers[0].questionId}`,
              sourceClarifiedFactIndex: 0,
              notes: '',
            },
          ],
        },
      });
    },
  });

  const owner = crypto.randomUUID();
  try {
    const brief = await seedBrief(srv.baseUrl, owner);

    const [res1, res2] = await Promise.all([
      fetch(`${srv.baseUrl}/api/briefs/${brief.id}/clarifications`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer test-${owner}` },
        body: JSON.stringify({ answers: [{ questionId: 'q1', answer: 'Email alerts' }] }),
      }),
      fetch(`${srv.baseUrl}/api/briefs/${brief.id}/clarifications`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer test-${owner}` },
        body: JSON.stringify({ answers: [{ questionId: 'q2', answer: 'PostgreSQL DB' }] }),
      }),
    ]);

    const statuses = [res1.status, res2.status].sort();
    assert.deepEqual(statuses, [200, 409]);

    const latestRes = await fetch(`${srv.baseUrl}/api/briefs/${brief.id}`, {
      headers: { authorization: `Bearer test-${owner}` },
    });
    const latest = await latestRes.json();
    assert.equal(latest.version, 2);
    assert.equal(latest.clarificationAnswers.length, 1);
    assert.equal(latest.editableBrief.deliverables.length, 2);
  } finally {
    await srv.close();
  }
});

test('PATCH racing with an in-flight clarification submission returns 409 for the stale AI write', async () => {
  const repository = createConcurrentInMemoryRepository();
  let releaseAi;
  const aiGate = new Promise((resolve) => {
    releaseAi = resolve;
  });

  const srv = await startServer({
    repository,
    processClarificationsWithAI: async () => {
      await aiGate;
      return JSON.stringify({
        clarifiedFacts: [
          { answerIndex: 0, statement: 'Email alerts confirmed.', status: 'confirmed' },
        ],
        followUpQuestions: [],
        updatedBrief: {
          title: 'AI Suggested Title',
          summary: 'AI Suggested Summary',
          newDeliverables: [],
        },
      });
    },
  });

  const owner = crypto.randomUUID();
  try {
    const brief = await seedBrief(srv.baseUrl, owner);

    // Start clarification request (pauses inside AI call)
    const clarificationPromise = fetch(`${srv.baseUrl}/api/briefs/${brief.id}/clarifications`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer test-${owner}` },
      body: JSON.stringify({ answers: [{ questionId: 'q1', answer: 'Email' }] }),
    });

    await new Promise((r) => setTimeout(r, 20));

    // Concurrent PATCH completes while AI is in flight
    const patchRes = await fetch(`${srv.baseUrl}/api/briefs/${brief.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', authorization: `Bearer test-${owner}` },
      body: JSON.stringify({ title: 'Manually Edited Title', expectedVersion: 1 }),
    });
    assert.equal(patchRes.status, 200);
    const patched = await patchRes.json();
    assert.equal(patched.version, 2);

    // Release AI call -> clarification should hit 409 CONFLICT
    releaseAi();
    const clarificationRes = await clarificationPromise;
    assert.equal(clarificationRes.status, 409);
    assert.equal((await clarificationRes.json()).error, 'BRIEF_VERSION_CONFLICT');

    // Manual edit remains intact
    const latest = await (
      await fetch(`${srv.baseUrl}/api/briefs/${brief.id}`, {
        headers: { authorization: `Bearer test-${owner}` },
      })
    ).json();
    assert.equal(latest.editableBrief.title, 'Manually Edited Title');
  } finally {
    await srv.close();
  }
});

test('Stale expectedVersion on PATCH returns 409 CONFLICT', async () => {
  const repository = createConcurrentInMemoryRepository();
  const srv = await startServer({
    repository,
    processClarificationsWithAI: async () => '{}',
  });
  const owner = crypto.randomUUID();

  try {
    const brief = await seedBrief(srv.baseUrl, owner);
    const first = await fetch(`${srv.baseUrl}/api/briefs/${brief.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', authorization: `Bearer test-${owner}` },
      body: JSON.stringify({ title: 'V2 Title', expectedVersion: 1 }),
    });
    assert.equal(first.status, 200);

    const stale = await fetch(`${srv.baseUrl}/api/briefs/${brief.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', authorization: `Bearer test-${owner}` },
      body: JSON.stringify({ title: 'Stale Title', expectedVersion: 1 }),
    });
    assert.equal(stale.status, 409);
    assert.equal((await stale.json()).error, 'BRIEF_VERSION_CONFLICT');

    const staleClarification = await fetch(
      `${srv.baseUrl}/api/briefs/${brief.id}/clarifications`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer test-${owner}` },
        body: JSON.stringify({
          expectedVersion: 1,
          answers: [{ questionId: 'q1', answer: 'Email alerts' }],
        }),
      }
    );
    assert.equal(staleClarification.status, 409);
    assert.equal((await staleClarification.json()).error, 'BRIEF_VERSION_CONFLICT');
  } finally {
    await srv.close();
  }
});

test('Preserves manual title, summary, deliverable notes, and completionStatus across clarification rounds', async () => {
  const repository = createConcurrentInMemoryRepository();
  const srv = await startServer({
    repository,
    processClarificationsWithAI: async () =>
      JSON.stringify({
        clarifiedFacts: [
          { answerIndex: 0, statement: 'Email alerts confirmed.', status: 'confirmed' },
        ],
        followUpQuestions: [
          {
            priority: 'medium',
            question: 'Which email addresses should receive alerts?',
            rationale: 'Needed for alert recipients.',
            basedOnAnswerIndex: 0,
          },
        ],
        updatedBrief: {
          title: 'AI Proposed Title',
          summary: 'AI Proposed Summary',
          newDeliverables: [
            {
              title: 'Email alert sender',
              sourceClarifiedFactIndex: 0,
              notes: 'Initial AI note',
            },
          ],
        },
      }),
  });
  const owner = crypto.randomUUID();

  try {
    const brief = await seedBrief(srv.baseUrl, owner);
    const editedDeliverable = {
      ...brief.editableBrief.deliverables[0],
      title: 'Custom Stock Tracker',
      completionStatus: 'in_progress',
      notes: 'User note kept',
    };

    const patchRes = await fetch(`${srv.baseUrl}/api/briefs/${brief.id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json', authorization: `Bearer test-${owner}` },
      body: JSON.stringify({
        title: 'My Custom Title',
        summary: 'My Custom Summary',
        deliverables: [editedDeliverable],
      }),
    });
    assert.equal(patchRes.status, 200);

    const clarRes = await fetch(`${srv.baseUrl}/api/briefs/${brief.id}/clarifications`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer test-${owner}` },
      body: JSON.stringify({ answers: [{ questionId: 'q1', answer: 'Email alerts' }] }),
    });
    assert.equal(clarRes.status, 200);
    const updated = await clarRes.json();

    // Manual title and summary preserved; clientLabel preserved when omitted from PATCH
    assert.equal(updated.clientLabel, 'Keep Me Label');
    assert.equal(updated.editableBrief.title, 'My Custom Title');
    assert.equal(updated.editableBrief.summary, 'My Custom Summary');
    assert.deepEqual(updated.editableBrief.pendingSuggestions, {
      title: 'AI Proposed Title',
      summary: 'AI Proposed Summary',
    });

    // Existing deliverable edits preserved + new deliverable appended with unique UUID
    assert.equal(updated.editableBrief.deliverables.length, 2);
    assert.equal(updated.editableBrief.deliverables[0].title, 'Custom Stock Tracker');
    assert.equal(updated.editableBrief.deliverables[0].completionStatus, 'in_progress');
    assert.equal(updated.editableBrief.deliverables[0].notes, 'User note kept');
    assert.equal(updated.editableBrief.deliverables[1].sourceType, 'client_clarification');

    // UUID uniqueness across all generated entities
    const allIds = [
      updated.id,
      ...updated.clarificationAnswers.map((a) => a.id),
      ...updated.clarifiedFacts.map((f) => f.id),
      ...updated.followUpQuestions.map((q) => q.id),
      ...updated.editableBrief.deliverables.map((d) => d.id),
    ];
    assert.equal(new Set(allIds).size, allIds.length);
  } finally {
    await srv.close();
  }
});

test('Rejects duplicate deliverables across clarification rounds (502 AI_DUPLICATE_DELIVERABLE)', async () => {
  const repository = createConcurrentInMemoryRepository();
  const srv = await startServer({
    repository,
    processClarificationsWithAI: async () =>
      JSON.stringify({
        clarifiedFacts: [
          { answerIndex: 0, statement: 'Stock level tracking confirmed.', status: 'confirmed' },
        ],
        followUpQuestions: [],
        updatedBrief: {
          title: 'Warehouse Inventory Dashboard',
          summary: 'Internal dashboard for warehouse staff.',
          newDeliverables: [
            {
              title: '  stock   level tracking VIEW ', // matches existing 'Stock level tracking view'
              sourceClarifiedFactIndex: 0,
              notes: '',
            },
          ],
        },
      }),
  });
  const owner = crypto.randomUUID();

  try {
    const brief = await seedBrief(srv.baseUrl, owner);
    const res = await fetch(`${srv.baseUrl}/api/briefs/${brief.id}/clarifications`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer test-${owner}` },
      body: JSON.stringify({ answers: [{ questionId: 'q1', answer: 'Email alerts' }] }),
    });
    assert.equal(res.status, 502);
    assert.equal((await res.json()).error, 'AI_DUPLICATE_DELIVERABLE');
  } finally {
    await srv.close();
  }
});

test('Handles DB persistence failure after successful AI call and sanitizes 500 errors in production', async () => {
  const repository = createConcurrentInMemoryRepository({ failNextClarificationSave: true });
  const srv = await startServer({
    repository,
    processClarificationsWithAI: async () =>
      JSON.stringify({
        clarifiedFacts: [
          { answerIndex: 0, statement: 'Email alerts confirmed.', status: 'confirmed' },
        ],
        followUpQuestions: [],
        updatedBrief: {
          title: 'Warehouse Inventory Dashboard',
          summary: 'Internal dashboard for warehouse staff.',
          newDeliverables: [],
        },
      }),
  });
  const owner = crypto.randomUUID();
  const prevNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';

  try {
    const brief = await seedBrief(srv.baseUrl, owner);
    const res = await fetch(`${srv.baseUrl}/api/briefs/${brief.id}/clarifications`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer test-${owner}` },
      body: JSON.stringify({ answers: [{ questionId: 'q1', answer: 'Email alerts' }] }),
    });
    assert.equal(res.status, 500);
    const body = await res.json();
    assert.equal(body.error, 'DB_WRITE_FAILED');
    assert.equal(body.message, 'An internal server error occurred.');
  } finally {
    process.env.NODE_ENV = prevNodeEnv;
    await srv.close();
  }
});

test('NVIDIA NIM service aborts and throws 504 AI_TIMEOUT when request exceeds timeout', async () => {
  const prevKey = process.env.NVIDIA_NIM_API_KEY;
  const prevTimeout = process.env.NVIDIA_NIM_TIMEOUT_MS;
  const prevFetch = globalThis.fetch;

  process.env.NVIDIA_NIM_API_KEY = 'test-key-for-timeout-unit-test';
  process.env.NVIDIA_NIM_TIMEOUT_MS = '25';
  globalThis.fetch = (_url, { signal }) =>
    new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => {
        const err = new Error('The operation was aborted.');
        err.name = 'AbortError';
        reject(err);
      });
    });

  try {
    await assert.rejects(
      () =>
        analyzeProjectRequest({
          originalRequest: sampleRequest,
          intakeContext: {},
        }),
      (err) => err.code === 'AI_TIMEOUT' && err.statusCode === 504
    );
  } finally {
    globalThis.fetch = prevFetch;
    if (prevKey !== undefined) process.env.NVIDIA_NIM_API_KEY = prevKey;
    else delete process.env.NVIDIA_NIM_API_KEY;
    if (prevTimeout !== undefined) process.env.NVIDIA_NIM_TIMEOUT_MS = prevTimeout;
    else delete process.env.NVIDIA_NIM_TIMEOUT_MS;
  }
});
