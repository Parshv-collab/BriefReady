import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGapRegistry } from '../src/validators/interviewValidator.js';

const FINDINGS = {
  confirmed: [],
  unclear: [{ id: 'u1', statement: 'Authentication method', ambiguity: 'Login approach unclear.' }],
  missing: [
    { id: 'm1', topic: 'Payment gateway and provider', reason: 'Required to take card payments.' },
  ],
};

function question(target) {
  return {
    id: 'q1',
    priority: 'high',
    question: 'Clarify this?',
    rationale: 'Needed.',
    target,
  };
}

test('L-02.1 a matching findingId resolves to its index-based gap id', () => {
  const registry = buildGapRegistry({
    findings: FINDINGS,
    clarificationQuestions: [question({ kind: 'missing', findingId: 'm1' })],
  });

  assert.ok(registry.some((g) => g.gapId === 'missing:0'));
  assert.equal(
    registry.some((g) => g.gapId === 'missing:m1'),
    false,
    'finding-id-shaped gap ids must never be created'
  );
});

test('L-02.2 an unknown findingId does not create a phantom gap', () => {
  const registry = buildGapRegistry({
    findings: { confirmed: [], unclear: [], missing: [] },
    clarificationQuestions: [question({ kind: 'missing', findingId: 'ghost' })],
  });

  assert.deepEqual(registry, []);
});

test('L-02.3 an out-of-range target without a resolvable finding is dropped', () => {
  const registry = buildGapRegistry({
    findings: { confirmed: [], unclear: [], missing: [] },
    clarificationQuestions: [question({ kind: 'unclear', index: 5 })],
  });

  assert.deepEqual(registry, []);
});

test('L-02.4 legacy numeric index targets still resolve', () => {
  const registry = buildGapRegistry({
    findings: FINDINGS,
    clarificationQuestions: [question({ kind: 'unclear', index: 0 })],
  });

  assert.ok(registry.some((g) => g.gapId === 'unclear:0'));
});

test('L-02.5 context targets still resolve deterministically', () => {
  const registry = buildGapRegistry({
    findings: FINDINGS,
    clarificationQuestions: [question({ kind: 'context', field: 'targetAudience' })],
  });

  assert.ok(registry.some((g) => g.gapId === 'context:targetAudience'));
});
