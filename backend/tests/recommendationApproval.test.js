import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';
import { createTestAuthService } from './helpers/testAuth.js';

const RECOMMENDATION_ID = crypto.randomUUID();
const INTERVIEW_FACT_ID = crypto.randomUUID();

function buildBrief() {
  return {
    id: crypto.randomUUID(),
    schemaVersion: '1.0',
    version: 1,
    clientLabel: 'Acme',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    originalRequest: 'Build a booking portal.',
    intakeContext: {},
    findings: { confirmed: [], unclear: [], missing: [] },
    clarificationQuestions: [],
    clarificationAnswers: [],
    clarifiedFacts: [],
    followUpQuestions: [],
    editableBrief: {
      title: 'Booking Portal',
      summary: 'A portal.',
      manualEdits: { title: false, summary: false },
      pendingSuggestions: null,
      deliverables: [],
    },
  };
}

function buildInterviewSession() {
  return {
    id: crypto.randomUUID(),
    status: 'needs_freelancer_review',
    version: 1,
    report: {
      confirmedFromInterview: [
        {
          id: INTERVIEW_FACT_ID,
          statement: 'Patients sign in with an email code.',
          evidenceQuote: 'email code',
        },
      ],
      aiRecommendations: [
        {
          id: RECOMMENDATION_ID,
          category: 'Payments',
          recommendation: 'Use Stripe Checkout as the default provider.',
          rationale: 'Lowest effort for a small launch.',
          impact: 'medium',
          status: 'awaiting_freelancer_decision',
          basedOn: 'No client decision yet.',
        },
      ],
    },
  };
}

function createRepository(brief, session) {
  return {
    async getBriefById(id) {
      return id === brief.id ? structuredClone(brief) : null;
    },
    async updateEditableBrief(id, _ownerTokenHash, expectedVersion, updates) {
      if (id !== brief.id || brief.version !== expectedVersion) {
        return { conflict: true, brief: null };
      }
      if (updates.editableBrief !== undefined) brief.editableBrief = updates.editableBrief;
      brief.version += 1;
      brief.updatedAt = updates.updatedAt ?? brief.updatedAt;
      return { conflict: false, brief: structuredClone(brief) };
    },
    async getLatestInterviewSessionByBriefId() {
      return structuredClone(session);
    },
  };
}

async function startServer() {
  const brief = buildBrief();
  const session = buildInterviewSession();
  const app = createApp({ authService: createTestAuthService(),
    repository: createRepository(brief, session),
    analyzeWithAI: async () => '{}',
    processClarificationsWithAI: async () => '{}',
    startInterviewWithAI: async () => '{}',
    evaluateInterviewTurnWithAI: async () => '{}',
  });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const { port } = server.address();
  return {
    brief,
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

function deliverable({ sourceType, sourceId, title = 'Approved scope item' }) {
  return {
    id: crypto.randomUUID(),
    title,
    requirementStatus: 'confirmed',
    completionStatus: 'not_started',
    sourceType,
    sourceId,
    notes: '',
  };
}

async function patchDeliverables(baseUrl, owner, deliverables) {
  return fetch(`${baseUrl}/api/briefs/${owner.briefId}`, {
    method: 'PATCH',
    headers: { 'content-type': 'application/json', authorization: `Bearer test-${owner.token}` },
    body: JSON.stringify({ deliverables }),
  });
}

function ownerFor(srv) {
  return { briefId: srv.brief.id, token: crypto.randomUUID() };
}

test('D-08.1 approving an AI recommendation persists with its own provenance', async () => {
  const srv = await startServer();
  try {
    const owner = ownerFor(srv);
    const res = await patchDeliverables(srv.baseUrl, owner, [
      deliverable({ sourceType: 'ai_recommendation', sourceId: RECOMMENDATION_ID }),
    ]);
    assert.equal(res.status, 200);
    const updated = await res.json();
    assert.equal(updated.editableBrief.deliverables.length, 1);
    assert.equal(updated.editableBrief.deliverables[0].sourceType, 'ai_recommendation');
    assert.equal(updated.editableBrief.deliverables[0].sourceId, RECOMMENDATION_ID);
    assert.equal(updated.editableBrief.deliverables[0].requirementStatus, 'confirmed');
  } finally {
    await srv.close();
  }
});

test('D-08.2 an unknown AI recommendation id is rejected', async () => {
  const srv = await startServer();
  try {
    const owner = ownerFor(srv);
    const res = await patchDeliverables(srv.baseUrl, owner, [
      deliverable({ sourceType: 'ai_recommendation', sourceId: crypto.randomUUID() }),
    ]);
    assert.equal(res.status, 400);
    const body = await res.json();
    assert.equal(body.error, 'INVALID_DELIVERABLE_SOURCE');
  } finally {
    await srv.close();
  }
});

test('D-08.3 an interview fact id does not silently pass as an AI recommendation', async () => {
  const srv = await startServer();
  try {
    const owner = ownerFor(srv);
    const res = await patchDeliverables(srv.baseUrl, owner, [
      deliverable({ sourceType: 'ai_recommendation', sourceId: INTERVIEW_FACT_ID }),
    ]);
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error, 'INVALID_DELIVERABLE_SOURCE');
  } finally {
    await srv.close();
  }
});

test('D-08.4 client-clarification validation is unchanged for both valid and invalid ids', async () => {
  const srv = await startServer();
  try {
    const owner = ownerFor(srv);
    const validRes = await patchDeliverables(srv.baseUrl, owner, [
      deliverable({
        sourceType: 'client_clarification',
        sourceId: INTERVIEW_FACT_ID,
        title: 'Email code sign-in',
      }),
    ]);
    assert.equal(validRes.status, 200);

    const invalidRes = await patchDeliverables(srv.baseUrl, owner, [
      deliverable({ sourceType: 'client_clarification', sourceId: RECOMMENDATION_ID }),
    ]);
    assert.equal(invalidRes.status, 400);
    assert.equal((await invalidRes.json()).error, 'INVALID_DELIVERABLE_SOURCE');
  } finally {
    await srv.close();
  }
});
