import test from 'node:test';
import assert from 'node:assert/strict';
import { formatPublicInterviewView } from '../src/routes/interview.js';

test('public interview view exposes only the client-facing projection', () => {
  const session = {
    id: 'session-id',
    briefId: 'brief-id',
    status: 'in_progress',
    version: 7,
    maxTurns: 12,
    expiresAt: '2026-12-10T12:00:00.000Z',
    currentQuestion: { turnNumber: 1, question: 'How would you like patients to sign in?' },
    turns: [{ id: 'turn-1', question: 'How would you like patients to sign in?', answer: 'Email and password.' }],
    tokenHash: 'secret-token-hash',
    interviewToken: 'secret-interview-token',
    apiKey: 'secret-api-key',
    report: { secretReport: true },
    lastSubmission: { secretSubmission: true },
  };

  const view = formatPublicInterviewView(session, 'Clinic Portal');

  assert.deepEqual(Object.keys(view), [
    'status',
    'projectTitle',
    'currentQuestion',
    'conversationHistory',
    'turnNumber',
    'turnsCompleted',
    'maxTurns',
    'version',
    'expiresAt',
    'completedAt',
  ]);
  assert.equal(view.projectTitle, 'Clinic Portal');
  assert.equal(view.turnsCompleted, 1);
  assert.ok(JSON.stringify(view).indexOf('secret-token') === -1);
  assert.ok(JSON.stringify(view).indexOf('secret-token-hash') === -1);
  assert.ok(JSON.stringify(view).indexOf('secret-api-key') === -1);
  assert.ok(JSON.stringify(view).indexOf('secretReport') === -1);
  assert.ok(JSON.stringify(view).indexOf('secretSubmission') === -1);
});
