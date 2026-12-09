import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isVagueTargetAudience,
  validateAndAssembleBrief,
  validateDeliverableSources,
} from '../src/validators/analysisValidator.js';
import { intakeContextSchema } from '../src/schemas/briefSchemas.js';

const baseRequest =
  'We need a mobile-friendly customer portal for booking appointments and viewing invoices. Launch target is soon.';

const baseContext = intakeContextSchema.parse({
  budget: '$15,000',
  deadline: 'Q2 2027',
  targetAudience: 'Existing clinic patients',
});

function validAiPayload(overrides = {}) {
  return JSON.stringify({
    findings: {
      confirmed: [
        {
          statement: 'The portal must support booking appointments.',
          sourceQuote: 'booking appointments',
        },
        {
          statement: 'The portal must support viewing invoices.',
          sourceQuote: 'viewing invoices',
        },
      ],
      unclear: [
        {
          statement: 'Launch timeline is not specific.',
          ambiguity: '"soon" does not specify a target date.',
          sourceQuote: 'Launch target is soon.',
        },
      ],
      missing: [
        {
          topic: 'Authentication method',
          reason: 'No login or patient verification flow is mentioned.',
        },
      ],
    },
    clarificationQuestions: [
      {
        priority: 'high',
        question: 'What target launch date are you aiming for?',
        rationale: 'Helps plan milestones and scope.',
        target: { kind: 'unclear', index: 0 },
      },
      {
        priority: 'high',
        question: 'How should patients sign in to view their appointments and invoices?',
        rationale: 'Needed to design account access securely.',
        target: { kind: 'missing', index: 0 },
      },
    ],
    editableBrief: {
      title: 'Customer Appointment and Invoice Portal',
      summary: 'A portal for booking appointments and viewing invoices.',
      deliverables: [
        {
          title: 'Appointment booking flow',
          sourceConfirmedIndex: 0,
          notes: '',
        },
      ],
    },
    ...overrides,
  });
}

test('validateAndAssembleBrief assembles backend-owned IDs and clarified-information layer', () => {
  const brief = validateAndAssembleBrief({
    rawAiText: validAiPayload(),
    originalRequest: baseRequest,
    intakeContext: baseContext,
    clientLabel: 'Acme Clinic',
  });

  assert.match(brief.id, /^[0-9a-f-]{36}$/i);
  assert.equal(brief.originalRequest, baseRequest);
  assert.equal(brief.clientLabel, 'Acme Clinic');
  assert.equal(brief.findings.confirmed[0].id, 'c1');
  assert.equal(brief.findings.unclear[0].id, 'u1');
  assert.equal(brief.findings.missing[0].id, 'm1');
  assert.deepEqual(brief.clarificationQuestions[0].target, {
    kind: 'unclear',
    findingId: 'u1',
  });
  assert.deepEqual(brief.clarificationQuestions[1].target, {
    kind: 'missing',
    findingId: 'm1',
  });
  assert.equal(brief.editableBrief.deliverables[0].requirementStatus, 'confirmed');
  assert.equal(brief.editableBrief.deliverables[0].completionStatus, 'not_started');
  assert.equal(brief.editableBrief.deliverables[0].sourceType, 'original_request');
  assert.equal(brief.editableBrief.deliverables[0].sourceId, 'c1');
  assert.deepEqual(brief.clarificationAnswers, []);
  assert.deepEqual(brief.clarifiedFacts, []);
});

test('L-01 clarification questions persist only their target, not a shadow gapId', () => {
  const brief = validateAndAssembleBrief({
    rawAiText: validAiPayload(),
    originalRequest: baseRequest,
    intakeContext: baseContext,
  });

  for (const q of brief.clarificationQuestions) {
    assert.equal(
      Object.prototype.hasOwnProperty.call(q, 'gapId'),
      false,
      'gap ids must be derived from target at interview time, not written here'
    );
    assert.ok(q.target, 'the authoritative target must be preserved');
  }
});

test('rejects malformed JSON from AI', () => {
  assert.throws(
    () =>
      validateAndAssembleBrief({
        rawAiText: '{not valid json',
        originalRequest: baseRequest,
        intakeContext: baseContext,
      }),
    (err) => err.code === 'AI_MALFORMED_JSON' && err.statusCode === 502
  );
});

test('rejects AI response with extra unknown properties', () => {
  const payload = JSON.parse(validAiPayload());
  payload.id = 'ai-should-not-set-id';

  assert.throws(
    () =>
      validateAndAssembleBrief({
        rawAiText: JSON.stringify(payload),
        originalRequest: baseRequest,
        intakeContext: baseContext,
      }),
    (err) => err.code === 'AI_INCOMPLETE_SCHEMA' && err.statusCode === 502
  );
});

test('rejects non-verbatim sourceQuote (exact substring required)', () => {
  const payload = JSON.parse(validAiPayload());
  payload.findings.confirmed[0].sourceQuote = 'Booking Appointments'; // altered casing

  assert.throws(
    () =>
      validateAndAssembleBrief({
        rawAiText: JSON.stringify(payload),
        originalRequest: baseRequest,
        intakeContext: baseContext,
      }),
    (err) => err.code === 'AI_UNSUPPORTED_QUOTE' && err.statusCode === 502
  );
});

test('rejects out-of-bounds clarification target index', () => {
  const payload = JSON.parse(validAiPayload());
  payload.clarificationQuestions[0].target = { kind: 'unclear', index: 5 };

  assert.throws(
    () =>
      validateAndAssembleBrief({
        rawAiText: JSON.stringify(payload),
        originalRequest: baseRequest,
        intakeContext: baseContext,
      }),
    (err) => err.code === 'AI_INVALID_REFERENCE' && err.statusCode === 502
  );
});

test('rejects duplicate findings or questions', () => {
  const payload = JSON.parse(validAiPayload());
  payload.findings.confirmed.push({
    statement: 'the portal must support booking appointments.',
    sourceQuote: 'booking appointments',
  });

  assert.throws(
    () =>
      validateAndAssembleBrief({
        rawAiText: JSON.stringify(payload),
        originalRequest: baseRequest,
        intakeContext: baseContext,
      }),
    (err) => err.code === 'AI_DUPLICATE_CONTENT' && err.statusCode === 502
  );
});

test('rejects unconfirmed budget/deadline leaking into brief summary', () => {
  const payload = JSON.parse(validAiPayload());
  payload.editableBrief.summary =
    'A portal for booking appointments with a $15,000 budget due Q2 2027.';

  assert.throws(
    () =>
      validateAndAssembleBrief({
        rawAiText: JSON.stringify(payload),
        originalRequest: baseRequest,
        intakeContext: baseContext,
      }),
    (err) => err.code === 'AI_UNGROUNDED_SUMMARY' && err.statusCode === 502
  );
});

test('vague audience detector flags broad terms and appends clarification question if missing', () => {
  for (const term of ['everyone', 'customers', 'young people', 'general public']) {
    assert.equal(isVagueTargetAudience(term), true);
  }
  assert.equal(isVagueTargetAudience('Existing clinic patients aged 30-65'), false);

  const vagueContext = intakeContextSchema.parse({
    targetAudience: 'young people',
  });

  const brief = validateAndAssembleBrief({
    rawAiText: validAiPayload(),
    originalRequest: baseRequest,
    intakeContext: vagueContext,
  });

  assert.equal(
    brief.clarificationQuestions.some(
      (q) => q.target.kind === 'context' && q.target.field === 'targetAudience'
    ),
    true
  );
});

test('validateDeliverableSources blocks unconfirmed or unknown requirement sources', () => {
  const brief = validateAndAssembleBrief({
    rawAiText: validAiPayload(),
    originalRequest: baseRequest,
    intakeContext: baseContext,
  });

  assert.throws(
    () =>
      validateDeliverableSources(
        [
          {
            id: 'd1',
            title: 'Invented deliverable',
            requirementStatus: 'confirmed',
            completionStatus: 'not_started',
            sourceType: 'original_request',
            sourceId: 'u1',
            notes: '',
          },
        ],
        brief
      ),
    (err) => err.code === 'INVALID_DELIVERABLE_SOURCE' && err.statusCode === 400
  );
});
