import test from 'node:test';
import assert from 'node:assert/strict';
import {
  copyTextToClipboard,
  describeSuggestionOverwrite,
  formatInterviewStep,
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

test('U-03/U-04: overwrite confirmation is required only when content differs', () => {
  assert.equal(describeSuggestionOverwrite('title', 'Manual title', 'Manual title').overwrites, false);
  const changed = describeSuggestionOverwrite('summary', 'Manual summary', 'AI summary');
  assert.equal(changed.overwrites, true);
  assert.equal(changed.current, 'Manual summary');
  assert.equal(changed.proposed, 'AI summary');
  assert.equal(describeSuggestionOverwrite('title', '', 'AI title').overwrites, false);
});
