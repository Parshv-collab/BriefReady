import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createApp } from '../src/app.js';
import { createTestAuthService } from './helpers/testAuth.js';
import { processClarificationAnswers } from '../src/services/nvidiaNim.js';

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
      if (!entry || entry.ownerTokenHash !== ownerTokenHash || entry.brief.version !== expectedVersion) {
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
      if (!entry || entry.ownerTokenHash !== ownerTokenHash || entry.brief.version !== expectedVersion) {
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

function stubInitialAiResponse() {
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
      {
        priority: 'medium',
        question: 'Which existing system holds your current stock data?',
        rationale: 'Needed to plan data sync.',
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

function stubClarificationAiResponse() {
  return JSON.stringify({
    clarifiedFacts: [
      {
        answerIndex: 0,
        statement: 'Reorder alerts should be sent via email to warehouse managers.',
        status: 'confirmed',
      },
      {
        answerIndex: 1,
        statement: 'Stock data is in spreadsheets, exact format not yet confirmed.',
        status: 'unclear',
        ambiguity: 'Client mentioned spreadsheets but did not specify CSV, Excel, or Google Sheets.',
      },
    ],
    followUpQuestions: [
      {
        priority: 'high',
        question: 'Which spreadsheet format or tool do you currently use for stock data?',
        rationale: 'Determines the import pipeline.',
        basedOnAnswerIndex: 1,
      },
    ],
    updatedBrief: {
      title: 'Warehouse Inventory & Email Alert Dashboard',
      summary:
        'Internal dashboard for warehouse staff to track stock levels and send email reorder alerts.',
      newDeliverables: [
        {
          title: 'Email reorder alert notifications',
          sourceClarifiedFactIndex: 0,
          notes: 'Sent to warehouse managers.',
        },
      ],
    },
  });
}

async function startServer(processClarificationsWithAI = async () => stubClarificationAiResponse()) {
  const repository = createInMemoryRepository();
  const app = createApp({ authService: createTestAuthService(),
    repository,
    analyzeWithAI: async () => stubInitialAiResponse(),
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

async function createSeedBrief(baseUrl, ownerToken) {
  const res = await fetch(`${baseUrl}/api/analyze`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: `Bearer test-${ownerToken}`,
    },
    body: JSON.stringify({
      originalRequest: sampleRequest,
      intakeContext: { budget: '$20,000', targetAudience: 'Warehouse staff' },
    }),
  });
  assert.equal(res.status, 201);
  return res.json();
}

test('Valid clarification submission persists answers, clarified facts, provenance, follow-ups, and preserves immutable evidence', async () => {
  const srv = await startServer();
  const owner = crypto.randomUUID();

  try {
    const initial = await createSeedBrief(srv.baseUrl, owner);
    const res = await fetch(`${srv.baseUrl}/api/briefs/${initial.id}/clarifications`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer test-${owner}`,
      },
      body: JSON.stringify({
        answers: [
          { questionId: 'q1', answer: 'Send reorder alerts by email to warehouse managers.' },
          { questionId: 'q2', answer: 'We keep stock in spreadsheets right now.' },
        ],
      }),
    });

    assert.equal(res.status, 200);
    const updated = await res.json();

    // Immutable evidence preserved
    assert.equal(updated.originalRequest, initial.originalRequest);
    assert.deepEqual(updated.findings, initial.findings);

    // Answers stored with backend UUIDs & timestamps
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    assert.equal(updated.clarificationAnswers.length, 2);
    assert.match(updated.clarificationAnswers[0].id, uuidRegex);
    assert.equal(updated.clarificationAnswers[0].questionId, 'q1');
    assert.ok(updated.clarificationAnswers[0].answeredAt);

    // Clarified facts reference originating answerId and separate confirmed vs unclear
    assert.equal(updated.clarifiedFacts.length, 2);
    assert.match(updated.clarifiedFacts[0].id, uuidRegex);
    assert.equal(updated.clarifiedFacts[0].answerId, updated.clarificationAnswers[0].id);
    assert.equal(updated.clarifiedFacts[0].status, 'confirmed');
    assert.equal(updated.clarifiedFacts[1].status, 'unclear');

    // Adaptive follow-up question generated for round 2
    assert.equal(updated.followUpQuestions.length, 1);
    assert.match(updated.followUpQuestions[0].id, uuidRegex);
    assert.equal(updated.followUpQuestions[0].round, 2);
    assert.equal(updated.followUpQuestions[0].basedOnAnswerId, updated.clarificationAnswers[1].id);

    // Deliverables preserve provenance (original_request vs client_clarification)
    assert.equal(updated.editableBrief.deliverables.length, 2);
    assert.equal(updated.editableBrief.deliverables[0].sourceType, 'original_request');
    assert.equal(updated.editableBrief.deliverables[0].sourceId, 'c1');
    assert.equal(updated.editableBrief.deliverables[1].sourceType, 'client_clarification');
    assert.equal(updated.editableBrief.deliverables[1].sourceId, updated.clarifiedFacts[0].id);

    // Can also answer round-2 follow-up question fq1 when info becomes sufficient (0 follow-ups)
    const fetchPersisted = await fetch(`${srv.baseUrl}/api/briefs/${initial.id}`, {
      headers: { authorization: `Bearer test-${owner}` },
    });
    const persisted = await fetchPersisted.json();
    assert.equal(persisted.clarificationAnswers.length, 2);
    assert.equal(persisted.clarifiedFacts.length, 2);
  } finally {
    await srv.close();
  }
});

test('Rejects invalid question IDs, duplicate batch submissions, already-answered questions, and malformed payloads', async () => {
  const srv = await startServer(async () =>
    JSON.stringify({
      clarifiedFacts: [
        { answerIndex: 0, statement: 'Alerts will use email.', status: 'confirmed' },
      ],
      followUpQuestions: [],
      updatedBrief: {
        title: 'Warehouse Inventory Dashboard',
        summary: 'Internal dashboard to track stock levels and send email alerts.',
        newDeliverables: [],
      },
    })
  );
  const owner = crypto.randomUUID();

  try {
    const initial = await createSeedBrief(srv.baseUrl, owner);

    // Invalid question ID
    const badId = await fetch(`${srv.baseUrl}/api/briefs/${initial.id}/clarifications`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer test-${owner}` },
      body: JSON.stringify({ answers: [{ questionId: 'q999', answer: 'Something' }] }),
    });
    assert.equal(badId.status, 400);
    assert.equal((await badId.json()).error, 'INVALID_QUESTION_ID');

    // Duplicate question ID in same request
    const dupBatch = await fetch(`${srv.baseUrl}/api/briefs/${initial.id}/clarifications`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer test-${owner}` },
      body: JSON.stringify({
        answers: [
          { questionId: 'q1', answer: 'Email' },
          { questionId: 'q1', answer: 'SMS' },
        ],
      }),
    });
    assert.equal(dupBatch.status, 400);
    assert.equal((await dupBatch.json()).error, 'DUPLICATE_QUESTION_SUBMISSION');

    // Malformed empty answer
    const emptyAnswer = await fetch(`${srv.baseUrl}/api/briefs/${initial.id}/clarifications`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer test-${owner}` },
      body: JSON.stringify({ answers: [{ questionId: 'q1', answer: '   ' }] }),
    });
    assert.equal(emptyAnswer.status, 400);

    // Submit valid answer for q1, then attempt to answer q1 again
    const first = await fetch(`${srv.baseUrl}/api/briefs/${initial.id}/clarifications`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer test-${owner}` },
      body: JSON.stringify({ answers: [{ questionId: 'q1', answer: 'Email' }] }),
    });
    assert.equal(first.status, 200);

    const alreadyAnswered = await fetch(`${srv.baseUrl}/api/briefs/${initial.id}/clarifications`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer test-${owner}` },
      body: JSON.stringify({ answers: [{ questionId: 'q1', answer: 'Changed my mind' }] }),
    });
    assert.equal(alreadyAnswered.status, 400);
    assert.equal((await alreadyAnswered.json()).error, 'QUESTION_ALREADY_ANSWERED');
  } finally {
    await srv.close();
  }
});

test('Rejects cross-workspace clarification submissions with 404', async () => {
  const srv = await startServer();
  const ownerA = crypto.randomUUID();
  const ownerB = crypto.randomUUID();

  try {
    const initial = await createSeedBrief(srv.baseUrl, ownerA);
    const res = await fetch(`${srv.baseUrl}/api/briefs/${initial.id}/clarifications`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer test-${ownerB}` },
      body: JSON.stringify({ answers: [{ questionId: 'q1', answer: 'Email' }] }),
    });
    assert.equal(res.status, 404);
  } finally {
    await srv.close();
  }
});

test('Rejects duplicate follow-up questions generated by AI', async () => {
  const srv = await startServer(async () =>
    JSON.stringify({
      clarifiedFacts: [
        { answerIndex: 0, statement: 'Alerts will use email.', status: 'confirmed' },
      ],
      followUpQuestions: [
        {
          priority: 'high',
          question: 'How should warehouse staff receive reorder alerts?', // exact repeat of q1
          rationale: 'Repeated question.',
          basedOnAnswerIndex: 0,
        },
      ],
      updatedBrief: {
        title: 'Warehouse Inventory Dashboard',
        summary: 'Dashboard to track stock levels and send email alerts.',
        newDeliverables: [],
      },
    })
  );
  const owner = crypto.randomUUID();

  try {
    const initial = await createSeedBrief(srv.baseUrl, owner);
    const res = await fetch(`${srv.baseUrl}/api/briefs/${initial.id}/clarifications`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer test-${owner}` },
      body: JSON.stringify({ answers: [{ questionId: 'q1', answer: 'Email' }] }),
    });
    assert.equal(res.status, 502);
    assert.equal((await res.json()).error, 'AI_DUPLICATE_CONTENT');
  } finally {
    await srv.close();
  }
});

test('Rejects deliverables derived from unclear clarified facts and unconfirmed budget leaks', async () => {
  const srvUnclearDeliverable = await startServer(async () =>
    JSON.stringify({
      clarifiedFacts: [
        {
          answerIndex: 0,
          statement: 'Maybe email or Slack.',
          status: 'unclear',
          ambiguity: 'Channel is not finalized.',
        },
      ],
      followUpQuestions: [],
      updatedBrief: {
        title: 'Warehouse Inventory Dashboard',
        summary: 'Dashboard to track stock levels.',
        newDeliverables: [
          {
            title: 'Slack integration',
            sourceClarifiedFactIndex: 0, // points to unclear fact!
            notes: '',
          },
        ],
      },
    })
  );

  const owner = crypto.randomUUID();
  try {
    const initial = await createSeedBrief(srvUnclearDeliverable.baseUrl, owner);
    const res = await fetch(`${srvUnclearDeliverable.baseUrl}/api/briefs/${initial.id}/clarifications`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer test-${owner}` },
      body: JSON.stringify({ answers: [{ questionId: 'q1', answer: 'Maybe email or Slack.' }] }),
    });
    assert.equal(res.status, 502);
    assert.equal((await res.json()).error, 'AI_UNGROUNDED_DELIVERABLE');
  } finally {
    await srvUnclearDeliverable.close();
  }

  const srvBudgetLeak = await startServer(async () =>
    JSON.stringify({
      clarifiedFacts: [
        { answerIndex: 0, statement: 'Alerts will use email.', status: 'confirmed' },
      ],
      followUpQuestions: [],
      updatedBrief: {
        title: 'Warehouse Inventory Dashboard',
        summary: 'Dashboard to track stock levels within $20,000.', // leaks intakeContext.budget
        newDeliverables: [],
      },
    })
  );

  try {
    const initial = await createSeedBrief(srvBudgetLeak.baseUrl, owner);
    const res = await fetch(`${srvBudgetLeak.baseUrl}/api/briefs/${initial.id}/clarifications`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer test-${owner}` },
      body: JSON.stringify({ answers: [{ questionId: 'q1', answer: 'Email' }] }),
    });
    assert.equal(res.status, 502);
    assert.equal((await res.json()).error, 'AI_UNGROUNDED_SUMMARY');
  } finally {
    await srvBudgetLeak.close();
  }
});

test('Returns 502 on malformed AI JSON and 503 when NVIDIA NIM key is missing', async () => {
  const srv = await startServer(async () => 'not-valid-json');
  const owner = crypto.randomUUID();

  try {
    const initial = await createSeedBrief(srv.baseUrl, owner);
    const res = await fetch(`${srv.baseUrl}/api/briefs/${initial.id}/clarifications`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer test-${owner}` },
      body: JSON.stringify({ answers: [{ questionId: 'q1', answer: 'Email' }] }),
    });
    assert.equal(res.status, 502);
    assert.equal((await res.json()).error, 'AI_MALFORMED_JSON');
  } finally {
    await srv.close();
  }

  const prevKey = process.env.NVIDIA_NIM_API_KEY;
  delete process.env.NVIDIA_NIM_API_KEY;
  try {
    await assert.rejects(
      () =>
        processClarificationAnswers({
          originalRequest: sampleRequest,
          intakeContext: {},
          findings: { confirmed: [], unclear: [], missing: [] },
          clarificationQuestions: [],
          existingFollowUpQuestions: [],
          existingClarifiedFacts: [],
          newAnswers: [],
        }),
      (err) => err.code === 'AI_NOT_CONFIGURED' && err.statusCode === 503
    );
  } finally {
    if (prevKey !== undefined) process.env.NVIDIA_NIM_API_KEY = prevKey;
  }
});
