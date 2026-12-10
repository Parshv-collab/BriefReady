import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';
import { createTestAuthService } from './helpers/testAuth.js';
import { analyzeProjectRequest } from '../src/services/nvidiaNim.js';

function createInMemoryRepository() {
  const store = new Map();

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
      if (!entry || entry.ownerTokenHash !== ownerTokenHash) {
        return { conflict: true, brief: null };
      }
      if (entry.brief.version !== expectedVersion) {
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
  };
}

const sampleRequest =
  'Build an internal inventory dashboard for warehouse staff to track stock levels and reorder alerts.';

function stubAiResponse() {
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
          statement: 'Reorder alert delivery channel is unspecified.',
          ambiguity: 'Does not specify email, SMS, or in-app alerts.',
          sourceQuote: 'reorder alerts',
        },
      ],
      missing: [
        {
          topic: 'Data source integration',
          reason: 'No existing ERP or database source is specified.',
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

async function startTestServer(analyzeWithAI = async () => stubAiResponse()) {
  const repository = createInMemoryRepository();
  const app = createApp({ authService: createTestAuthService(), repository, analyzeWithAI });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const { port } = server.address();
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

test('GET /api/health returns 200 ok', async () => {
  const srv = await startTestServer();
  try {
    const res = await fetch(`${srv.baseUrl}/api/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'ok');
  } finally {
    await srv.close();
  }
});

test('Rejects missing, malformed, and non-verifiable sessions with 401', async () => {
  const srv = await startTestServer();
  try {
    const resMissing = await fetch(`${srv.baseUrl}/api/briefs`);
    assert.equal(resMissing.status, 401);
    assert.equal((await resMissing.json()).error, 'AUTH_REQUIRED');

    const resMalformed = await fetch(`${srv.baseUrl}/api/briefs`, {
      headers: { authorization: 'Bearer' },
    });
    assert.equal(resMalformed.status, 401);

    const resUnverifiable = await fetch(`${srv.baseUrl}/api/briefs`, {
      headers: { authorization: 'Bearer not-a-valid-session' },
    });
    assert.equal(resUnverifiable.status, 401);
    assert.equal((await resUnverifiable.json()).error, 'INVALID_SESSION');
  } finally {
    await srv.close();
  }
});

test('POST /api/analyze, GET /api/briefs/:id, PATCH /api/briefs/:id and ownership isolation', async () => {
  const srv = await startTestServer();
  const ownerA = crypto.randomUUID();
  const ownerB = crypto.randomUUID();

  try {
    // Create brief as Owner A
    const createRes = await fetch(`${srv.baseUrl}/api/analyze`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer test-${ownerA}`,
      },
      body: JSON.stringify({
        originalRequest: sampleRequest,
        intakeContext: { targetAudience: 'Warehouse staff' },
        clientLabel: 'Warehouse Ops',
      }),
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    assert.equal(created.originalRequest, sampleRequest);
    assert.equal('ownerTokenHash' in created, false);

    // Owner A can list and fetch it
    const listA = await fetch(`${srv.baseUrl}/api/briefs`, {
      headers: { authorization: `Bearer test-${ownerA}` },
    });
    assert.equal(listA.status, 200);
    const listABody = await listA.json();
    assert.equal(listABody.briefs.length, 1);

    // Owner B cannot list or fetch Owner A's brief
    const listB = await fetch(`${srv.baseUrl}/api/briefs`, {
      headers: { authorization: `Bearer test-${ownerB}` },
    });
    const listBBody = await listB.json();
    assert.equal(listBBody.briefs.length, 0);

    const fetchByB = await fetch(`${srv.baseUrl}/api/briefs/${created.id}`, {
      headers: { authorization: `Bearer test-${ownerB}` },
    });
    assert.equal(fetchByB.status, 404);

    // Owner A cannot PATCH immutable fields
    const badPatch = await fetch(`${srv.baseUrl}/api/briefs/${created.id}`, {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer test-${ownerA}`,
      },
      body: JSON.stringify({
        originalRequest: 'Attempted rewrite',
      }),
    });
    assert.equal(badPatch.status, 400);

    // Owner A can PATCH editableBrief & outcomeNotes
    const goodPatch = await fetch(`${srv.baseUrl}/api/briefs/${created.id}`, {
      method: 'PATCH',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer test-${ownerA}`,
      },
      body: JSON.stringify({
        title: 'Updated Warehouse Dashboard',
        outcomeNotes: 'Client confirmed scope in kickoff call.',
      }),
    });
    assert.equal(goodPatch.status, 200);
    const updated = await goodPatch.json();
    assert.equal(updated.editableBrief.title, 'Updated Warehouse Dashboard');
    assert.equal(updated.outcomeNotes, 'Client confirmed scope in kickoff call.');
    assert.equal(updated.originalRequest, sampleRequest);
  } finally {
    await srv.close();
  }
});

test('POST /api/analyze returns 502 on malformed AI JSON and 400 on invalid input', async () => {
  const srv = await startTestServer(async () => 'not-json');
  const owner = crypto.randomUUID();
  try {
    const badInput = await fetch(`${srv.baseUrl}/api/analyze`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer test-${owner}`,
      },
      body: JSON.stringify({ originalRequest: 'too short' }),
    });
    assert.equal(badInput.status, 400);

    const badAi = await fetch(`${srv.baseUrl}/api/analyze`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer test-${owner}`,
      },
      body: JSON.stringify({ originalRequest: sampleRequest }),
    });
    assert.equal(badAi.status, 502);
    const body = await badAi.json();
    assert.equal(body.error, 'AI_MALFORMED_JSON');
  } finally {
    await srv.close();
  }
});

test('NVIDIA NIM service fails cleanly with 503 when API key is not configured', async () => {
  const prevKey = process.env.NVIDIA_NIM_API_KEY;
  delete process.env.NVIDIA_NIM_API_KEY;
  try {
    await assert.rejects(
      () =>
        analyzeProjectRequest({
          originalRequest: sampleRequest,
          intakeContext: {},
        }),
      (err) => err.code === 'AI_NOT_CONFIGURED' && err.statusCode === 503
    );
  } finally {
    if (prevKey !== undefined) process.env.NVIDIA_NIM_API_KEY = prevKey;
  }
});
