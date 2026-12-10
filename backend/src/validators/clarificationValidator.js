import crypto from 'node:crypto';
import { aiClarificationOutputSchema } from '../schemas/briefSchemas.js';
import {
  ValidationGateError,
  stripMarkdownFences,
  parseLooseAiJson,
} from './analysisValidator.js';

function normalizeDeliverableTitle(title) {
  return title.trim().toLowerCase().replace(/\s+/g, ' ');
}

function extractSpecificTokens(text) {
  if (!text || typeof text !== 'string') return [];
  const matches = text.match(/(\$[\d,.]+|\b\d{4}\b|\bQ[1-4]\b|\b\d+\s*(?:weeks?|months?|days?)\b)/gi);
  return matches ? matches.map((m) => m.toLowerCase()) : [];
}

/**
 * Validates submitted answers against the brief's existing questions and prior answers.
 * Returns normalized answer objects with backend-generated IDs and timestamps.
 */
export function validateClarificationAnswers({ answers, existingBrief }) {
  const validQuestionIds = new Set([
    ...(existingBrief.clarificationQuestions ?? []).map((q) => q.id),
    ...(existingBrief.followUpQuestions ?? []).map((q) => q.id),
  ]);

  const alreadyAnsweredIds = new Set(
    (existingBrief.clarificationAnswers ?? []).map((a) => a.questionId)
  );

  const seenInBatch = new Set();
  const now = new Date().toISOString();

  return answers.map((item) => {
    if (seenInBatch.has(item.questionId)) {
      throw new ValidationGateError(
        'DUPLICATE_QUESTION_SUBMISSION',
        `Question "${item.questionId}" was submitted multiple times in the same request.`,
        400
      );
    }
    seenInBatch.add(item.questionId);

    if (!validQuestionIds.has(item.questionId)) {
      throw new ValidationGateError(
        'INVALID_QUESTION_ID',
        `Question "${item.questionId}" does not exist on this brief.`,
        400
      );
    }

    if (alreadyAnsweredIds.has(item.questionId)) {
      throw new ValidationGateError(
        'QUESTION_ALREADY_ANSWERED',
        `Question "${item.questionId}" has already been answered.`,
        400
      );
    }

    return {
      id: crypto.randomUUID(),
      questionId: item.questionId,
      answer: item.answer,
      answeredAt: now,
    };
  });
}

/**
 * Validates AI clarification output and merges new answers, clarified facts,
 * follow-up questions, and grounded deliverables without mutating originalRequest or findings.
 */
export function validateAndMergeClarificationResult({
  rawAiText,
  newAnswers,
  existingBrief,
}) {
  // 1. JSON Parse Gate
  let parsed;
  try {
    parsed = parseLooseAiJson(rawAiText);
  } catch {
    throw new ValidationGateError(
      'AI_MALFORMED_JSON',
      'AI clarification response was not valid JSON.',
      502
    );
  }

  // 2. Strict Schema Gate
  const schemaResult = aiClarificationOutputSchema.safeParse(parsed);
  if (!schemaResult.success) {
    throw new ValidationGateError(
      'AI_INCOMPLETE_SCHEMA',
      'AI clarification response failed strict schema validation.',
      502,
      schemaResult.error.flatten()
    );
  }

  const ai = schemaResult.data;

  // 3. Reference Bounds Gate
  for (const fact of ai.clarifiedFacts) {
    if (fact.answerIndex >= newAnswers.length) {
      throw new ValidationGateError(
        'AI_INVALID_REFERENCE',
        'Clarified fact references an out-of-bounds answer index.',
        502
      );
    }
  }

  for (const q of ai.followUpQuestions) {
    if (q.basedOnAnswerIndex >= newAnswers.length) {
      throw new ValidationGateError(
        'AI_INVALID_REFERENCE',
        'Follow-up question references an out-of-bounds answer index.',
        502
      );
    }
  }

  for (const d of ai.updatedBrief.newDeliverables) {
    if (d.sourceClarifiedFactIndex >= ai.clarifiedFacts.length) {
      throw new ValidationGateError(
        'AI_INVALID_REFERENCE',
        'New deliverable references an out-of-bounds clarified fact index.',
        502
      );
    }
    const targetFact = ai.clarifiedFacts[d.sourceClarifiedFactIndex];
    if (targetFact.status !== 'confirmed') {
      throw new ValidationGateError(
        'AI_UNGROUNDED_DELIVERABLE',
        'Unclear clarified facts cannot be converted into confirmed deliverables.',
        502
      );
    }
  }

  // 4. Duplicate Detection (against existing + within batch)
  const existingQuestionTexts = new Set([
    ...(existingBrief.clarificationQuestions ?? []).map((q) =>
      q.question.trim().toLowerCase()
    ),
    ...(existingBrief.followUpQuestions ?? []).map((q) =>
      q.question.trim().toLowerCase()
    ),
  ]);

  for (const q of ai.followUpQuestions) {
    const normalized = q.question.trim().toLowerCase();
    if (existingQuestionTexts.has(normalized)) {
      throw new ValidationGateError(
        'AI_DUPLICATE_CONTENT',
        'AI generated a duplicate follow-up question.',
        502
      );
    }
    existingQuestionTexts.add(normalized);
  }

  const existingFactTexts = new Set(
    (existingBrief.clarifiedFacts ?? []).map((f) => f.statement.trim().toLowerCase())
  );
  for (const f of ai.clarifiedFacts) {
    const normalized = f.statement.trim().toLowerCase();
    if (existingFactTexts.has(normalized)) {
      throw new ValidationGateError(
        'AI_DUPLICATE_CONTENT',
        'AI generated a duplicate clarified fact.',
        502
      );
    }
    existingFactTexts.add(normalized);
  }

  // Duplicate deliverable check against existing deliverables and within batch
  const existingDeliverableTitles = new Set(
    (existingBrief.editableBrief?.deliverables ?? []).map((d) =>
      normalizeDeliverableTitle(d.title)
    )
  );
  for (const d of ai.updatedBrief.newDeliverables) {
    const normalizedTitle = normalizeDeliverableTitle(d.title);
    if (existingDeliverableTitles.has(normalizedTitle)) {
      throw new ValidationGateError(
        'AI_DUPLICATE_DELIVERABLE',
        'AI proposed a deliverable that duplicates an existing deliverable.',
        502
      );
    }
    existingDeliverableTitles.add(normalizedTitle);
  }

  // 5. Updated Brief Grounding Gate
  const existingConfirmedFacts = (existingBrief.clarifiedFacts ?? []).filter(
    (f) => f.status === 'confirmed'
  );
  const newConfirmedFacts = ai.clarifiedFacts.filter((f) => f.status === 'confirmed');
  const totalConfirmedCount =
    (existingBrief.findings?.confirmed?.length ?? 0) +
    existingConfirmedFacts.length +
    newConfirmedFacts.length;

  if (totalConfirmedCount === 0 && ai.updatedBrief.newDeliverables.length > 0) {
    throw new ValidationGateError(
      'AI_UNGROUNDED_DELIVERABLE',
      'Deliverables cannot be generated when there are no confirmed requirements.',
      502
    );
  }

  const confirmedText = [
    ...(existingBrief.findings?.confirmed ?? []).map(
      (c) => `${c.sourceQuote} ${c.statement}`
    ),
    ...existingConfirmedFacts.map((f) => f.statement),
    ...newConfirmedFacts.map((f) => f.statement),
  ]
    .join(' ')
    .toLowerCase();

  const contextTokens = [
    ...extractSpecificTokens(existingBrief.intakeContext?.budget),
    ...extractSpecificTokens(existingBrief.intakeContext?.deadline),
  ];

  const briefText = `${ai.updatedBrief.title} ${ai.updatedBrief.summary}`.toLowerCase();
  for (const token of contextTokens) {
    if (briefText.includes(token) && !confirmedText.includes(token)) {
      throw new ValidationGateError(
        'AI_UNGROUNDED_SUMMARY',
        'Updated brief title or summary introduced unconfirmed budget or deadline details.',
        502,
        { token }
      );
    }
  }

  // 6. Assemble backend-owned UUIDs and merge while preserving manual edits
  const newFacts = ai.clarifiedFacts.map((f) => ({
    id: crypto.randomUUID(),
    answerId: newAnswers[f.answerIndex].id,
    statement: f.statement,
    status: f.status,
    ...(f.ambiguity ? { ambiguity: f.ambiguity } : {}),
  }));

  const existingFollowUps = existingBrief.followUpQuestions ?? [];
  const nextRound =
    existingFollowUps.reduce((max, q) => Math.max(max, q.round ?? 1), 1) + 1;

  const newFollowUps = ai.followUpQuestions.map((q) => ({
    id: crypto.randomUUID(),
    round: nextRound,
    priority: q.priority,
    question: q.question,
    rationale: q.rationale,
    basedOnAnswerId: newAnswers[q.basedOnAnswerIndex].id,
  }));

  const existingDeliverables = existingBrief.editableBrief?.deliverables ?? [];
  const addedDeliverables = ai.updatedBrief.newDeliverables.map((d) => ({
    id: crypto.randomUUID(),
    title: d.title,
    requirementStatus: 'confirmed',
    completionStatus: 'not_started',
    sourceType: 'client_clarification',
    sourceId: newFacts[d.sourceClarifiedFactIndex].id,
    notes: d.notes,
  }));

  const manualEdits = existingBrief.editableBrief?.manualEdits ?? {
    title: false,
    summary: false,
  };
  const nextTitle = manualEdits.title
    ? existingBrief.editableBrief.title
    : ai.updatedBrief.title;
  const nextSummary = manualEdits.summary
    ? existingBrief.editableBrief.summary
    : ai.updatedBrief.summary;

  const nextPendingSuggestions = {};
  if (manualEdits.title && ai.updatedBrief.title !== existingBrief.editableBrief.title) {
    nextPendingSuggestions.title = ai.updatedBrief.title;
  }
  if (manualEdits.summary && ai.updatedBrief.summary !== existingBrief.editableBrief.summary) {
    nextPendingSuggestions.summary = ai.updatedBrief.summary;
  }

  return {
    clarificationAnswers: [
      ...(existingBrief.clarificationAnswers ?? []),
      ...newAnswers,
    ],
    clarifiedFacts: [...(existingBrief.clarifiedFacts ?? []), ...newFacts],
    followUpQuestions: [...existingFollowUps, ...newFollowUps],
    editableBrief: {
      title: nextTitle,
      summary: nextSummary,
      manualEdits,
      pendingSuggestions:
        Object.keys(nextPendingSuggestions).length > 0
          ? nextPendingSuggestions
          : existingBrief.editableBrief?.pendingSuggestions ?? null,
      deliverables: [...existingDeliverables, ...addedDeliverables],
    },
    updatedAt: new Date().toISOString(),
  };
}
