import test from 'node:test';
import assert from 'node:assert/strict';
import { validateAndAssembleBrief } from '../src/validators/analysisValidator.js';
import {
  detectVagueTerms,
  VAGUE_TERM_RULES,
} from '../src/validators/vagueTermRules.js';
import { intakeContextSchema } from '../src/schemas/briefSchemas.js';

const context = intakeContextSchema.parse({
  targetAudience: 'Existing clinic patients',
});

function aiPayload({
  request = 'We need a modern booking portal with a simple checkout, and the client wants it ASAP.',
  unclear = [],
  questions = [],
} = {}) {
  return {
    request,
    text: JSON.stringify({
      findings: {
        confirmed: [
          {
            statement: 'The project needs a booking portal.',
            sourceQuote: 'booking portal',
          },
        ],
        unclear,
        missing: [
          {
            topic: 'Payment provider',
            reason: 'No payment provider or checkout flow is specified.',
          },
        ],
      },
      clarificationQuestions: questions,
      editableBrief: {
        title: 'Booking Portal',
        summary: 'A booking portal with a checkout.',
        deliverables: [
          {
            title: 'Booking portal',
            sourceConfirmedIndex: 0,
            notes: '',
          },
        ],
      },
    }),
  };
}

test('vague terms: rules are data, not scattered string checks', () => {
  assert.ok(Array.isArray(VAGUE_TERM_RULES));
  const ids = VAGUE_TERM_RULES.map((rule) => rule.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const rule of VAGUE_TERM_RULES) {
    assert.ok(rule.pattern instanceof RegExp, `${rule.id} needs a pattern`);
    assert.ok(rule.priority, `${rule.id} needs a priority`);
    assert.ok(rule.why, `${rule.id} needs an explanation`);
    assert.ok(rule.question, `${rule.id} needs a follow-up question`);
    assert.ok(Array.isArray(rule.ignorePhrases));
  }
});

test('vague terms: positive terms are detected with their sentence as evidence', () => {
  const request =
    'We need a modern booking portal with a simple checkout, and the client wants it ASAP.';
  const detections = detectVagueTerms(request);

  assert.equal(detections.length, 3);
  assert.deepEqual(
    detections.map((d) => d.term.toLowerCase()),
    ['modern', 'simple', 'asap'],
  );
  for (const detection of detections) {
    assert.ok(request.includes(detection.sourceQuote));
    assert.ok(detection.why.length > 20);
    assert.ok(detection.question.includes(detection.term));
  }
  assert.equal(detections[2].priority, 'high');
});

test('vague terms: negative and domain phrases are not flagged', () => {
  assert.deepEqual(detectVagueTerms('Build an internal inventory dashboard for warehouse staff.'), []);
  assert.deepEqual(detectVagueTerms('The loan calculator must support simple interest.'), []);
  assert.deepEqual(detectVagueTerms('Redesign the modern art gallery website.'), []);
  assert.deepEqual(detectVagueTerms(''), []);
  assert.deepEqual(detectVagueTerms(null), []);
});

test('vague terms: contextual occurrences with a concrete date are not flagged', () => {
  assert.deepEqual(
    detectVagueTerms('Launch is urgent — we need it ASAP, by 15 January 2027.'),
    [],
  );
  assert.deepEqual(
    detectVagueTerms('We need the first build ASAP within 3 weeks.'),
    [],
  );
  const urgent = detectVagueTerms('We need it ASAP.');
  assert.equal(urgent.length, 1);
  assert.equal(urgent[0].term, 'ASAP');
});

test('vague terms: one detection per rule even when the word repeats', () => {
  const detections = detectVagueTerms(
    'The modern dashboard should look modern. A simple login is enough; keep it simple.',
  );
  assert.equal(detections.filter((d) => d.ruleId === 'modern-aesthetic').length, 1);
  assert.equal(detections.filter((d) => d.ruleId === 'simple-scope').length, 1);
});

test('vague terms: terms already raised by the analysis are not duplicated', () => {
  const detections = detectVagueTerms(
    'We need a modern portal.',
    { existingText: 'what does "modern" mean for this portal?' },
  );
  assert.deepEqual(detections, []);
});

test('vague terms: assembled brief gains evidence-linked unclear findings and questions only', () => {
  const payload = aiPayload();
  const brief = validateAndAssembleBrief({
    rawAiText: payload.text,
    originalRequest: payload.request,
    intakeContext: context,
  });

  const ruleFindings = brief.findings.unclear.filter(
    (finding) => finding.detectedBy === 'vague_term_rule',
  );
  assert.equal(ruleFindings.length, 3);
  assert.ok(brief.originalRequest === payload.request);

  for (const finding of ruleFindings) {
    assert.ok(payload.request.includes(finding.sourceQuote));
    assert.ok(finding.id);
    assert.ok(finding.ruleId);
    assert.ok(finding.term);
  }

  const ruleQuestions = brief.clarificationQuestions.filter(
    (question) => question.detectedBy === 'vague_term_rule',
  );
  assert.equal(ruleQuestions.length, 3);
  for (const question of ruleQuestions) {
    assert.equal(question.target.kind, 'unclear');
    assert.ok(
      brief.findings.unclear.some(
        (finding) => finding.id === question.target.findingId,
      ),
      'question target must reference a persisted finding id',
    );
  }

  // Subjective terms never become requirements or deliverables on their own.
  assert.equal(brief.editableBrief.deliverables.length, 1);
  assert.equal(brief.editableBrief.deliverables[0].title, 'Booking portal');
  assert.equal(brief.editableBrief.deliverables[0].requirementStatus, 'confirmed');
});

test('vague terms: analysis that already flagged a term is respected', () => {
  const payload = aiPayload({
    unclear: [
      {
        statement: 'The meaning of modern is unspecified.',
        ambiguity: 'No visual reference or technology is named.',
        sourceQuote: 'modern booking portal',
      },
    ],
    questions: [
      {
        priority: 'medium',
        question: 'What does modern mean for this portal?',
        rationale: 'Defines the expected visual direction.',
        target: { kind: 'unclear', index: 0 },
      },
    ],
  });

  const brief = validateAndAssembleBrief({
    rawAiText: payload.text,
    originalRequest: payload.request,
    intakeContext: context,
  });

  const aiFindings = brief.findings.unclear.filter(
    (finding) => !finding.detectedBy,
  );
  assert.equal(aiFindings.length, 1);
  assert.match(aiFindings[0].statement, /modern/i);
  assert.equal(
    brief.findings.unclear.filter((finding) => finding.term === 'modern').length,
    0,
  );
  assert.equal(
    brief.clarificationQuestions.filter((q) =>
      q.question.toLowerCase().includes('modern'),
    ).length,
    1,
  );
  assert.equal(
    brief.findings.unclear.filter(
      (finding) => finding.detectedBy === 'vague_term_rule',
    ).length,
    2,
  );
});
