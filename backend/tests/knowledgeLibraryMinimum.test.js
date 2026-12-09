import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  EXPECTED_ACTIVE_LESSONS,
  loadFullKnowledgeLibrary,
} from '../src/training/knowledgeRetriever.js';
import { startInterviewWithGemini } from '../src/services/geminiInteractions.js';

function buildLessons(count) {
  return Array.from({ length: count }, (_, i) => ({
    id: `lesson-${i}`,
    scope: 'general',
    pattern_type: `pattern_${i}`,
    lesson_guidance: `Guidance ${i}: clarify constraints and explain options plainly.`,
    domain_tags: [],
    validation_score: 80,
  }));
}

function repoWith(lessons) {
  return {
    async getControlFlag(name) {
      return name === 'knowledge_retrieval_enabled';
    },
    async listActiveLessons() {
      return structuredClone(lessons);
    },
  };
}

test('D-06.1 the real knowledge library contains the required 90 unique lessons', () => {
  const raw = fs.readFileSync(
    new URL('../../docs/knowledge_library/consolidated_lessons_v2.json', import.meta.url),
    'utf8'
  );
  const library = JSON.parse(raw);
  assert.equal(EXPECTED_ACTIVE_LESSONS, 90);
  assert.equal(library.lessons.length, 90);
  const ids = new Set(library.lessons.map((l) => l.id));
  assert.equal(ids.size, 90, 'lesson ids must be unique');
  for (const lesson of library.lessons) {
    assert.ok(lesson.id);
    assert.ok(lesson.principle);
    assert.ok(lesson.scope);
  }
});

test('D-06.2 loading 89 lessons fails closed', async () => {
  await assert.rejects(
    () =>
      loadFullKnowledgeLibrary({
        repository: repoWith(buildLessons(89)),
      }),
    (err) => err.code === 'KNOWLEDGE_LIBRARY_INCOMPLETE' && err.statusCode === 503
  );
});

test('D-06.3 loading the full 90 lessons succeeds and reports the full count', async () => {
  const { lessons, libraryMetadata } = await loadFullKnowledgeLibrary({
    repository: repoWith(buildLessons(90)),
  });
  assert.equal(lessons.length, 90);
  assert.equal(libraryMetadata.loadedCount, 90);
});

test('D-06.4 Gemini call sites enforce the 90-lesson minimum, not the loader default alone', async () => {
  const fakeGemini = () => ({
    interactions: {
      async create() {
        return { id: 'interaction-1', output_text: '{}' };
      },
    },
  });

  await assert.rejects(
    () =>
      startInterviewWithGemini(
        {
          originalRequest: 'Build a booking portal.',
          intakeContext: {},
          findings: { confirmed: [], unclear: [], missing: [] },
          clarificationQuestions: [],
          knowledgeRepository: repoWith(buildLessons(89)),
        },
        { geminiClientProvider: fakeGemini }
      ),
    (err) => err.code === 'KNOWLEDGE_LIBRARY_INCOMPLETE'
  );

  const output = await startInterviewWithGemini(
    {
      originalRequest: 'Build a booking portal.',
      intakeContext: {},
      findings: { confirmed: [], unclear: [], missing: [] },
      clarificationQuestions: [],
      knowledgeRepository: repoWith(buildLessons(90)),
    },
    { geminiClientProvider: fakeGemini }
  );
  assert.equal(output, '{}');
});
