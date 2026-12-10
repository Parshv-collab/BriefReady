import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../../backend/src/app.js';
import { createTestAuthService } from '../../backend/tests/helpers/testAuth.js';
import { analyzeProjectRequest } from '../../backend/src/services/nvidiaNim.js';
import {
  analyzeRequest,
  checkHealth,
  getBrief,
  listBriefs,
  patchBrief,
  submitClarifications,
} from '../src/api/briefsApi.js';
import { getStoredUser, signOut, signUp, validateSession } from '../src/api/authApi.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
  };
}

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

async function startIntegrationServer({ analyzeWithAI, processClarificationsWithAI } = {}) {
  let clarificationRound = 0;
  const repository = createInMemoryRepository();

  const app = createApp({
    repository,
    authService: createTestAuthService(),
    analyzeWithAI:
      analyzeWithAI ||
      (async () =>
        JSON.stringify({
          findings: {
            confirmed: [
              { statement: 'Dashboard must track stock levels.', sourceQuote: 'track stock levels' },
            ],
            unclear: [
              {
                statement: 'Alert delivery channel is unspecified.',
                ambiguity: 'Does not specify email or SMS.',
                sourceQuote: 'reorder alerts',
              },
            ],
            missing: [{ topic: 'Data source', reason: 'No database specified.' }],
          },
          clarificationQuestions: [
            {
              priority: 'high',
              question: 'How should warehouse staff receive reorder alerts?',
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
        })),
    processClarificationsWithAI:
      processClarificationsWithAI ||
      (async () => {
        clarificationRound += 1;
        if (clarificationRound === 1) {
          return JSON.stringify({
            clarifiedFacts: [
              { answerIndex: 0, statement: 'Reorder alerts use email.', status: 'confirmed' },
            ],
            followUpQuestions: [
              {
                priority: 'medium',
                question: 'Which team email address should receive alerts?',
                rationale: 'Needed for alert configuration.',
                basedOnAnswerIndex: 0,
              },
            ],
            updatedBrief: {
              title: 'AI Suggested Email Dashboard',
              summary: 'Dashboard to track stock levels and send email alerts.',
              newDeliverables: [
                {
                  title: 'Email alert notifications',
                  sourceClarifiedFactIndex: 0,
                  notes: '',
                },
              ],
            },
          });
        }
        return JSON.stringify({
          clarifiedFacts: [
            {
              answerIndex: 0,
              statement: 'Alerts go to ops@warehouse.local.',
              status: 'confirmed',
            },
          ],
          followUpQuestions: [],
          updatedBrief: {
            title: 'AI Suggested Final Title',
            summary: 'Dashboard tracking stock levels with email alerts to ops.',
            newDeliverables: [],
          },
        });
      }),
  });

  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  globalThis.__BRIEFREADY_API_BASE_URL__ = baseUrl;

  return {
    baseUrl,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

test('Frontend API integration: full lifecycle, multi-round clarifications, manual edits, 409 conflicts, and workspace isolation', async () => {
  globalThis.window = { localStorage: createMemoryStorage() };
  const srv = await startIntegrationServer();

  try {
    // 1. Health & account signup (the session is persisted for later requests)
    const health = await checkHealth();
    assert.equal(health.status, 'ok');

    const accountA = await signUp({
      email: 'integration-a@example.com',
      password: 'sup3r-secret-pw',
    });
    assert.ok(accountA.session.accessToken);
    assert.equal(getStoredUser().email, 'integration-a@example.com');
    const verified = await validateSession();
    assert.equal(verified.email, 'integration-a@example.com');
    const tokenA = accountA.session.accessToken;

    // 2. Create brief via POST /api/analyze
    const created = await analyzeRequest({
      originalRequest: sampleRequest,
      intakeContext: { targetAudience: 'Warehouse staff' },
      clientLabel: 'Warehouse Ops',
    });
    assert.equal(created.version, 1);
    assert.equal(created.originalRequest, sampleRequest);

    // 3. History & retrieval
    const history = await listBriefs();
    assert.equal(history.briefs.length, 1);
    assert.equal(history.briefs[0].id, created.id);
    const fetched = await getBrief(created.id);
    assert.equal(fetched.id, created.id);

    // 4. Manual edit + outcome notes via PATCH
    const editedDeliverable = {
      ...fetched.editableBrief.deliverables[0],
      completionStatus: 'in_progress',
      notes: 'User custom note',
    };
    const patched = await patchBrief(created.id, {
      expectedVersion: fetched.version,
      title: 'My Manual Title',
      deliverables: [editedDeliverable],
      outcomeNotes: 'Kickoff scheduled.',
    });
    assert.equal(patched.version, 2);
    assert.equal(patched.editableBrief.title, 'My Manual Title');

    // 5. Stale version PATCH triggers 409 conflict
    await assert.rejects(
      () =>
        patchBrief(created.id, {
          expectedVersion: 1,
          title: 'Stale overwrite',
        }),
      (err) => err.status === 409 && err.code === 'BRIEF_VERSION_CONFLICT'
    );

    // 6. Round 1 clarification with stale expectedVersion returns 409 conflict
    await assert.rejects(
      () =>
        submitClarifications(
          created.id,
          [{ questionId: 'q1', answer: 'Send alerts by email.' }],
          1 // stale: current version is 2
        ),
      (err) => err.status === 409 && err.code === 'BRIEF_VERSION_CONFLICT'
    );

    // 7. Round 1 clarification with current expectedVersion preserves manual title & deliverable edits
    const round1 = await submitClarifications(
      created.id,
      [{ questionId: 'q1', answer: 'Send alerts by email.' }],
      patched.version
    );
    assert.equal(round1.version, 3);
    assert.equal(round1.editableBrief.title, 'My Manual Title');
    assert.equal(round1.editableBrief.pendingSuggestions.title, 'AI Suggested Email Dashboard');
    assert.equal(round1.editableBrief.deliverables[0].completionStatus, 'in_progress');
    assert.equal(round1.editableBrief.deliverables[0].notes, 'User custom note');
    assert.equal(round1.followUpQuestions.length, 1);

    // 8. Round 2 adaptive follow-up submission
    const round2 = await submitClarifications(
      created.id,
      [{ questionId: round1.followUpQuestions[0].id, answer: 'ops@warehouse.local' }],
      round1.version
    );
    assert.equal(round2.version, 4);
    assert.equal(round2.clarificationAnswers.length, 2);
    assert.equal(round2.clarifiedFacts.length, 2);

    // 9. Account isolation: a second freelancer account sees an empty workspace
    await signOut();
    assert.equal(getStoredUser(), null);
    const accountB = await signUp({
      email: 'integration-b@example.com',
      password: 'sup3r-secret-pw',
    });
    assert.notEqual(accountB.session.accessToken, tokenA);
    const historyB = await listBriefs();
    assert.equal(historyB.briefs.length, 0);
    await assert.rejects(
      () => getBrief(created.id),
      (err) => err.status === 404
    );

    // 10. Invalid input error (400)
    await assert.rejects(
      () => analyzeRequest({ originalRequest: 'short' }),
      (err) => err.status === 400
    );
  } finally {
    await srv.close();
  }
});

test('Frontend API integration: surfaces 503 when NVIDIA NIM credentials are missing', async () => {
  globalThis.window = { localStorage: createMemoryStorage() };
  const prevKey = process.env.NVIDIA_NIM_API_KEY;
  delete process.env.NVIDIA_NIM_API_KEY;

  const srv = await startIntegrationServer({
    analyzeWithAI: analyzeProjectRequest,
  });

  try {
    await signUp({ email: 'nvidia-missing@example.com', password: 'sup3r-secret-pw' });
    await assert.rejects(
      () => analyzeRequest({ originalRequest: sampleRequest }),
      (err) =>
        err.status === 503 &&
        err.code === 'AI_NOT_CONFIGURED' &&
        err.message.includes('NVIDIA NIM')
    );
  } finally {
    if (prevKey !== undefined) process.env.NVIDIA_NIM_API_KEY = prevKey;
    await srv.close();
  }
});

test('Frontend auth: unauthenticated calls are refused and a 401 clears the stored session', async () => {
  const storage = createMemoryStorage();
  globalThis.window = { localStorage: storage };
  await signOut();

  // No session: the API layer refuses before any network call.
  await assert.rejects(
    () => listBriefs(),
    (err) => err.status === 401 && err.code === 'AUTH_REQUIRED' && /sign in/i.test(err.message)
  );

  const srv = await startIntegrationServer();
  const realFetch = globalThis.fetch;
  try {
    await signUp({ email: 'session-clears@example.com', password: 'sup3r-secret-pw' });
    assert.ok(storage.getItem('briefready_session'));

    // A rejected session is discarded so the UI returns to the sign-in screen.
    globalThis.fetch = async () => ({
      ok: false,
      status: 401,
      json: async () => ({ error: 'INVALID_SESSION' }),
    });
    await assert.rejects(
      () => listBriefs(),
      (err) => err.status === 401 && /session has expired/i.test(err.message)
    );
    assert.equal(storage.getItem('briefready_session'), null);

    // 500 server error returns a friendly, non-technical message.
    globalThis.fetch = realFetch;
    await signUp({ email: 'server-error@example.com', password: 'sup3r-secret-pw' });
    globalThis.fetch = async () => ({
      ok: false,
      status: 500,
      json: async () => ({ error: 'DB_WRITE_FAILED', message: 'Internal stack' }),
    });
    await assert.rejects(
      () => listBriefs(),
      (err) =>
        err.status === 500 &&
        err.message === 'A server error occurred while processing your request. Please try again.'
    );

    // Network error returns a friendly connectivity message.
    globalThis.fetch = async () => {
      throw new TypeError('Failed to fetch');
    };
    await assert.rejects(
      () => listBriefs(),
      (err) =>
        err.status === 0 &&
        err.code === 'NETWORK_ERROR' &&
        err.message.includes('Unable to reach the BriefReady server')
    );
  } finally {
    globalThis.fetch = realFetch;
    await srv.close();
  }
});
