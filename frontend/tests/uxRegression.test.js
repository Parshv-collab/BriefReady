import test from 'node:test';
import assert from 'node:assert/strict';
import {
  copyTextToClipboard,
  describeSuggestionOverwrite,
  formatInterviewStep,
  getAttentionItems,
  getClarificationQueue,
  getIntakeLengthHint,
  getInterviewResponseNotice,
  getOutcomeErrorMessage,
  getOutcomeFormState,
  getRegenerateButtonLabel,
  isSessionOpen,
  resolveDisplayedInterviewUrl,
  resolveInterviewUrlFromResponse,
} from '../src/utils/uiHelpers.js';

const NOW = new Date('2026-12-10T12:00:00.000Z').getTime();
const openSession = { status: 'pending', expiresAt: '2026-12-11T12:00:00.000Z' };

test('F-01: reuse response without interviewUrl preserves the cached link', () => {
  assert.equal(
    resolveInterviewUrlFromResponse({ session: {} }, '/interview/cached'),
    '/interview/cached'
  );
  assert.equal(
    resolveInterviewUrlFromResponse({ interviewUrl: '/interview/new' }, '/interview/cached'),
    '/interview/new'
  );
  assert.equal(resolveInterviewUrlFromResponse({ session: {} }, null), null);
});

test('F-04: cached links are only shown for open, unexpired sessions', () => {
  assert.equal(
    resolveDisplayedInterviewUrl({ savedUrl: '/interview/abc', session: openSession, now: NOW }),
    '/interview/abc'
  );
  assert.equal(isSessionOpen({ status: 'pending', expiresAt: '2026-12-09T00:00:00Z' }, NOW), false);
  assert.equal(
    resolveDisplayedInterviewUrl({
      savedUrl: '/interview/abc',
      session: { status: 'closed', expiresAt: '2026-12-20T00:00:00Z' },
      now: NOW,
    }),
    null
  );
  assert.equal(
    resolveDisplayedInterviewUrl({
      savedUrl: '/interview/abc',
      session: null,
      now: NOW,
    }),
    null
  );
});

test('F-02: reuse is distinguished from a newly issued link', () => {
  assert.match(getInterviewResponseNotice({ session: {} }), /reused/i);
  assert.match(getInterviewResponseNotice({ interviewUrl: '/interview/x' }), /generated/i);
});

test('F-13: legacy rejected rows do not get a fabricated reason', () => {
  const legacy = getOutcomeFormState({
    outcomeStatus: 'rejected',
    rejectionReason: null,
    rejectionNote: null,
  });
  assert.equal(legacy.status, 'rejected');
  assert.equal(legacy.rejectionReason, '');
  assert.equal(legacy.missingRejectionReason, true);

  const valid = getOutcomeFormState({
    outcomeStatus: 'rejected',
    rejectionReason: 'budget_disagreement',
  });
  assert.equal(valid.rejectionReason, 'budget_disagreement');
  assert.equal(valid.missingRejectionReason, false);

  assert.equal(getOutcomeFormState({}).status, 'converted');
});

test('F-14: version conflicts produce a reload-oriented message', () => {
  assert.match(getOutcomeErrorMessage({ status: 409, message: 'raw' }), /reload/i);
  assert.equal(getOutcomeErrorMessage({ status: 500, message: 'Server failed' }), 'Server failed');
});

test('U-01: intake length rule is explained before and after submission', () => {
  assert.match(getIntakeLengthHint('Hi'), /At least 10 characters/);
  assert.match(getIntakeLengthHint('Hi'), /8 more/);
  assert.equal(getIntakeLengthHint('A valid request'), null);
  assert.match(getIntakeLengthHint('x'.repeat(8001)), /Too long by 1 character/);
});

test('U-06: client progress includes the total number of steps', () => {
  assert.equal(formatInterviewStep(2, 5), 'Step 2 of 5');
  assert.equal(formatInterviewStep(1, 0), 'Step 1');
});

test('U-13: clipboard failures are surfaced, not swallowed', async () => {
  const ok = await copyTextToClipboard({ writeText: async () => {} }, 'link');
  assert.deepEqual(ok, { ok: true, error: null });
  const failed = await copyTextToClipboard(
    {
      writeText: async () => {
        throw new Error('denied');
      },
    },
    'link'
  );
  assert.equal(failed.ok, false);
  assert.match(failed.error, /copy/i);
  const missing = await copyTextToClipboard(undefined, 'link');
  assert.equal(missing.ok, false);
});

test('U-14: regeneration advertises its destructive effect on first click', () => {
  assert.match(getRegenerateButtonLabel({}), /revokes current link/i);
  assert.equal(getRegenerateButtonLabel({ armed: true }), 'Confirm Regenerate');
});

test('attention list surfaces only actionable projects, most urgent first', () => {
  assert.deepEqual(getAttentionItems(null), []);
  assert.deepEqual(getAttentionItems([{ pipelineStatus: 'new_project' }]), []);

  const items = getAttentionItems([
    {
      id: 'ready',
      pipelineStatus: 'brief_ready',
      lastActivityAt: '2026-12-09T10:00:00.000Z',
    },
    {
      id: 'expired',
      pipelineStatus: 'needs_attention',
      linkState: 'expired',
      interviewStatus: 'pending',
      lastActivityAt: '2026-12-08T10:00:00.000Z',
    },
    { id: 'new', pipelineStatus: 'new_project' },
    {
      id: 'review',
      pipelineStatus: 'needs_attention',
      interviewStatus: 'needs_freelancer_review',
      lastActivityAt: '2026-12-10T10:00:00.000Z',
    },
  ]);

  assert.deepEqual(items.map((i) => i.project.id), ['review', 'expired', 'ready']);
  assert.match(items[0].reason, /open decisions/i);
  assert.match(items[1].reason, /expired/i);
  assert.match(items[2].reason, /ready to review/i);
  assert.equal(items[2].action, 'Review brief');
  assert.equal(getAttentionItems([{ pipelineStatus: 'brief_ready' }], 0).length, 0);
});

test('clarification queue combines analysis questions with follow-ups and matches answers', () => {
  const empty = getClarificationQueue(null);
  assert.equal(empty.openCount, 0);
  assert.equal(empty.isComplete, false);

  const queue = getClarificationQueue({
    clarificationQuestions: [
      { id: 'q1', priority: 'high', question: 'Who is the audience?', rationale: 'Scope', target: { kind: 'context', field: 'targetAudience' } },
      { id: 'q2', priority: 'medium', question: 'Which channel?', rationale: 'Integration', target: { kind: 'unclear', findingId: 'u1' } },
    ],
    followUpQuestions: [
      { id: 'fq1', round: 2, priority: 'low', question: 'Which mailbox?', rationale: 'Setup' },
    ],
    clarificationAnswers: [{ id: 'a1', questionId: 'q1', answer: 'Clinic staff', answeredAt: '2026-12-10T00:00:00.000Z' }],
    clarifiedFacts: [{ id: 'cf1', statement: 'Clinic staff are the users.', status: 'confirmed' }],
  });

  assert.equal(queue.questions.length, 3);
  assert.equal(queue.questions[0].round, 1);
  assert.equal(queue.questions[2].round, 2);
  assert.equal(queue.openCount, 2);
  assert.equal(queue.answeredCount, 1);
  assert.deepEqual(queue.openQuestions.map((q) => q.id), ['q2', 'fq1']);
  assert.equal(queue.clarifiedFacts.length, 1);
  assert.equal(queue.isComplete, false);

  const complete = getClarificationQueue({
    clarificationQuestions: [{ id: 'q1', question: 'Q?' }],
    clarificationAnswers: [{ id: 'a1', questionId: 'q1', answer: 'A' }],
  });
  assert.equal(complete.openCount, 0);
  assert.equal(complete.isComplete, true);
});

test('U-03/U-04: overwrite confirmation is required only when content differs', () => {
  assert.equal(describeSuggestionOverwrite('title', 'Manual title', 'Manual title').overwrites, false);
  const changed = describeSuggestionOverwrite('summary', 'Manual summary', 'AI summary');
  assert.equal(changed.overwrites, true);
  assert.equal(changed.current, 'Manual summary');
  assert.equal(changed.proposed, 'AI summary');
  assert.equal(describeSuggestionOverwrite('title', '', 'AI title').overwrites, false);
});
