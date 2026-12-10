import crypto from 'node:crypto';
import { aiAnalysisOutputSchema } from '../schemas/briefSchemas.js';
import { unwrapAiEnvelope } from '../schemas/aiEnvelope.js';
import { segmentClientAnswer } from './interviewValidator.js';
import { detectVagueTerms } from './vagueTermRules.js';

const VAGUE_AUDIENCE_TERMS = [
  'everyone',
  'anyone',
  'everybody',
  'general public',
  'the general public',
  'whole world',
  'the whole world',
  'all users',
  'all people',
  'people',
  'customers',
  'users',
  'consumers',
  'young people',
  'youth',
  'adults',
  'businesses',
  'companies',
];

export class ValidationGateError extends Error {
  constructor(code, message, statusCode = 502, details = undefined) {
    super(message);
    this.name = 'ValidationGateError';
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

/**
 * Strips optional markdown code fences around JSON output from an LLM.
 */
export function stripMarkdownFences(rawText) {
  if (typeof rawText !== 'string') return '';
  const trimmed = rawText.trim();
  const fenceMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenceMatch ? fenceMatch[1].trim() : trimmed;
}

/**
 * Parses AI output that may be a JSON object, or a JSON string that itself
 * contains the JSON text (the AI sometimes double-encodes the response).
 * Throws when the text is not valid JSON or does not resolve to an object.
 */
export function parseLooseAiJson(rawText) {
  let text = stripMarkdownFences(String(rawText));
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error('AI response was not valid JSON.');
  }
  let depth = 0;
  while (typeof parsed === 'string') {
    depth += 1;
    if (depth > 5) throw new Error('AI response JSON nesting too deep.');
    try {
      parsed = JSON.parse(stripMarkdownFences(parsed));
    } catch {
      throw new Error('AI response was not valid JSON.');
    }
  }
  if (parsed === null || typeof parsed !== 'object') {
    throw new Error('AI response was not a JSON object.');
  }
  return parsed;
}

/**
 * Detects whether a targetAudience string is overly broad or underspecified.
 */
export function isVagueTargetAudience(targetAudience) {
  if (!targetAudience || typeof targetAudience !== 'string') return false;
  const normalized = targetAudience.trim().toLowerCase().replace(/[.,!?;:]+$/g, '');
  if (!normalized) return false;

  if (VAGUE_AUDIENCE_TERMS.includes(normalized)) {
    return true;
  }

  // Short generic phrases (<= 3 words) containing a broad audience noun without domain/role detail
  const words = normalized.split(/\s+/);
  if (words.length <= 3) {
    const hasGenericCore = VAGUE_AUDIENCE_TERMS.some((term) => normalized.includes(term));
    const hasSpecificQualifier =
      /\b(b2b|b2c|saas|enterprise|clinic|patient|student|teacher|developer|admin|freelance|ecommerce|retail|age\s*\d+|\d+-\d+)\b/i.test(
        normalized
      );
    if (hasGenericCore && !hasSpecificQualifier) {
      return true;
    }
  }

  return false;
}

function findDuplicates(items, selector) {
  const seen = new Set();
  for (const item of items) {
    const key = selector(item).trim().toLowerCase();
    if (seen.has(key)) {
      return key;
    }
    seen.add(key);
  }
  return null;
}

/**
 * Extracts specific currency or date-like tokens from text to detect unconfirmed leaks.
 */
function extractSpecificTokens(text) {
  if (!text || typeof text !== 'string') return [];
  const matches = text.match(/(\$[\d,.]+|\b\d{4}\b|\bQ[1-4]\b|\b\d+\s*(?:weeks?|months?|days?)\b)/gi);
  return matches ? matches.map((m) => m.toLowerCase()) : [];
}

/**
 * Validates raw AI text against all grounding, schema, reference, and duplicate gates,
 * then assembles the backend-owned Complete Stored Brief.
 */
export function validateAndAssembleBrief({
  rawAiText,
  originalRequest,
  intakeContext,
  clientLabel = null,
}) {
  // 1. JSON Parse Gate
  let parsed;
  try {
    parsed = parseLooseAiJson(rawAiText);
  } catch {
    throw new ValidationGateError(
      'AI_MALFORMED_JSON',
      'AI response was not valid JSON.',
      502
    );
  }

  // 1b. Core Envelope Unwrapping (supports versioned envelope or legacy flat JSON)
  const unwrapped = unwrapAiEnvelope(parsed, 'analysis');
  if (!unwrapped.valid) {
    throw new ValidationGateError(
      'AI_INCOMPLETE_SCHEMA',
      unwrapped.error,
      502,
      unwrapped.details
    );
  }

  // 2. Strict Schema Gate on core payload
  const schemaResult = aiAnalysisOutputSchema.safeParse(unwrapped.payload);
  if (!schemaResult.success) {
    throw new ValidationGateError(
      'AI_INCOMPLETE_SCHEMA',
      'AI response failed strict schema validation.',
      502,
      schemaResult.error.flatten()
    );
  }

  const ai = schemaResult.data;

  // 3. Exact Source-Evidence Gate (never silently alter quotes)
  const requestClauses = segmentClientAnswer(originalRequest);

  const resolveFindingQuote = (item, label) => {
    if (item.sourceQuote !== undefined && !originalRequest.includes(item.sourceQuote)) {
      throw new ValidationGateError(
        'AI_UNSUPPORTED_QUOTE',
        `${label} referenced a sourceQuote not found verbatim in originalRequest.`,
        502,
        { sourceQuote: item.sourceQuote }
      );
    }

    if (item.sourceClauseIndex !== undefined) {
      if (item.sourceClauseIndex >= requestClauses.length) {
        throw new ValidationGateError(
          'AI_INVALID_REFERENCE',
          `${label} referenced an out-of-bounds sourceClauseIndex.`,
          502
        );
      }
      return item.sourceQuote ?? requestClauses[item.sourceClauseIndex].text;
    }

    return item.sourceQuote;
  };

  const resolvedConfirmedQuotes = ai.findings.confirmed.map((item) =>
    resolveFindingQuote(item, 'A confirmed finding')
  );
  const resolvedUnclearQuotes = ai.findings.unclear.map((item) =>
    resolveFindingQuote(item, 'An unclear finding')
  );

  // 4. Reference Bounds Gate
  for (const q of ai.clarificationQuestions) {
    if (q.target.kind === 'unclear' && q.target.index >= ai.findings.unclear.length) {
      throw new ValidationGateError(
        'AI_INVALID_REFERENCE',
        'Clarification question references an out-of-bounds unclear finding index.',
        502
      );
    }
    if (q.target.kind === 'missing' && q.target.index >= ai.findings.missing.length) {
      throw new ValidationGateError(
        'AI_INVALID_REFERENCE',
        'Clarification question references an out-of-bounds missing finding index.',
        502
      );
    }
  }

  for (const d of ai.editableBrief.deliverables) {
    if (d.sourceConfirmedIndex >= ai.findings.confirmed.length) {
      throw new ValidationGateError(
        'AI_INVALID_REFERENCE',
        'Deliverable references an out-of-bounds confirmed finding index.',
        502
      );
    }
  }

  // 5. Duplicate Detection Gate
  const dupConfirmed = findDuplicates(ai.findings.confirmed, (x) => x.statement);
  const dupUnclear = findDuplicates(ai.findings.unclear, (x) => x.statement);
  const dupMissing = findDuplicates(ai.findings.missing, (x) => x.topic);
  const dupQuestion = findDuplicates(ai.clarificationQuestions, (x) => x.question);

  if (dupConfirmed || dupUnclear || dupMissing || dupQuestion) {
    throw new ValidationGateError(
      'AI_DUPLICATE_CONTENT',
      'AI response contained duplicate findings or clarification questions.',
      502
    );
  }

  // 6. Grounding of title, summary, and deliverables
  if (ai.findings.confirmed.length === 0 && ai.editableBrief.deliverables.length > 0) {
    throw new ValidationGateError(
      'AI_UNGROUNDED_DELIVERABLE',
      'Deliverables cannot be generated when there are no confirmed requirements.',
      502
    );
  }

  const confirmedQuotesText = ai.findings.confirmed
    .map((c, idx) => `${resolvedConfirmedQuotes[idx]} ${c.statement}`)
    .join(' ')
    .toLowerCase();

  const contextTokens = [
    ...extractSpecificTokens(intakeContext.budget),
    ...extractSpecificTokens(intakeContext.deadline),
  ];

  const briefText = `${ai.editableBrief.title} ${ai.editableBrief.summary}`.toLowerCase();
  for (const token of contextTokens) {
    if (briefText.includes(token) && !confirmedQuotesText.includes(token)) {
      throw new ValidationGateError(
        'AI_UNGROUNDED_SUMMARY',
        'Brief title or summary introduced unconfirmed budget or deadline details from intakeContext.',
        502,
        { token }
      );
    }
  }

  // 7. Assign backend-owned IDs and resolve references
  const now = new Date().toISOString();
  const confirmed = ai.findings.confirmed.map((item, idx) => ({
    id: `c${idx + 1}`,
    statement: item.statement,
    sourceQuote: resolvedConfirmedQuotes[idx],
  }));

  const unclear = ai.findings.unclear.map((item, idx) => ({
    id: `u${idx + 1}`,
    statement: item.statement,
    ambiguity: item.ambiguity,
    sourceQuote: resolvedUnclearQuotes[idx],
  }));

  const missing = ai.findings.missing.map((item, idx) => ({
    id: `m${idx + 1}`,
    topic: item.topic,
    reason: item.reason,
  }));

  const clarificationQuestions = ai.clarificationQuestions.map((q, idx) => {
    let target;
    if (q.target.kind === 'unclear') {
      target = { kind: 'unclear', findingId: unclear[q.target.index].id };
    } else if (q.target.kind === 'missing') {
      target = { kind: 'missing', findingId: missing[q.target.index].id };
    } else {
      target = { kind: 'context', field: q.target.field };
    }

    return {
      id: `q${idx + 1}`,
      priority: q.priority,
      question: q.question,
      rationale: q.rationale,
      target,
    };
  });

  // 8. Two-layer vague targetAudience fallback
  const hasAudienceQuestion = clarificationQuestions.some(
    (q) => q.target.kind === 'context' && q.target.field === 'targetAudience'
  );
  if (
    isVagueTargetAudience(intakeContext.targetAudience) &&
    !hasAudienceQuestion &&
    clarificationQuestions.length < 12
  ) {
    clarificationQuestions.unshift({
      id: `q${clarificationQuestions.length + 1}`,
      priority: 'high',
      question:
        'Who are the specific primary users for this project (for example, their role, industry, or age group), and what main problem are they trying to solve?',
      rationale:
        'The stated target audience is too broad to make concrete design, onboarding, or feature decisions.',
      target: { kind: 'context', field: 'targetAudience' },
    });
  }

  // 8b. Explicit vague-term rules. Detections are appended as ordinary unclear
  // findings with a verbatim source quote, then linked to a clarification
  // question. They never create or alter deliverables.
  const vagueCoverageText = [
    ...clarificationQuestions.map((q) => `${q.question} ${q.rationale}`),
    ...unclear.map((u) => `${u.statement} ${u.ambiguity}`),
  ]
    .join(' ')
    .toLowerCase();

  for (const detection of detectVagueTerms(originalRequest, {
    existingText: vagueCoverageText,
  })) {
    if (clarificationQuestions.length >= 12 || unclear.length >= 18) break;

    const findingId = `u${unclear.length + 1}`;
    unclear.push({
      id: findingId,
      statement: detection.statement,
      ambiguity: detection.why,
      sourceQuote: detection.sourceQuote,
      detectedBy: 'vague_term_rule',
      ruleId: detection.ruleId,
      term: detection.term,
    });
    clarificationQuestions.push({
      id: `q${clarificationQuestions.length + 1}`,
      priority: detection.priority,
      question: detection.question,
      rationale: detection.rationale,
      target: { kind: 'unclear', findingId },
      detectedBy: 'vague_term_rule',
      ruleId: detection.ruleId,
    });
  }

  // Gap ids are derived from each question's persisted `target` at interview time
  // (buildGapRegistry). L-01: no shadow `gapId` is written onto clarification questions.
  const deliverables = ai.editableBrief.deliverables.map((d) => ({
    id: crypto.randomUUID(),
    title: d.title,
    requirementStatus: 'confirmed',
    completionStatus: 'not_started',
    sourceType: 'original_request',
    sourceId: confirmed[d.sourceConfirmedIndex].id,
    notes: d.notes,
  }));

  return {
    id: crypto.randomUUID(),
    schemaVersion: unwrapped.schemaVersion,
    version: 1,
    clientLabel,
    createdAt: now,
    updatedAt: now,
    originalRequest,
    intakeContext,
    findings: {
      confirmed,
      unclear,
      missing,
    },
    clarificationQuestions,
    clarificationAnswers: [],
    clarifiedFacts: [],
    followUpQuestions: [],
    editableBrief: {
      title: ai.editableBrief.title,
      summary: ai.editableBrief.summary,
      manualEdits: {
        title: false,
        summary: false,
      },
      pendingSuggestions: null,
      deliverables,
    },
    ...(ai.aiRecommendations ? { aiRecommendations: ai.aiRecommendations } : {}),
    ...(ai.additionalInsights ? { additionalInsights: ai.additionalInsights } : {}),
    outcomeNotes: null,
    outcomeVerifiedAt: null,
  };
}

/**
 * Validates deliverable updates on PATCH against confirmed original findings,
 * confirmed clarified facts, and confirmed interview facts.
 */
export function validateDeliverableSources(
  deliverables,
  existingBrief,
  confirmedInterviewFacts = [],
  aiRecommendationIds = []
) {
  const confirmedOriginalIds = new Set(
    (existingBrief.findings?.confirmed ?? []).map((c) => c.id)
  );
  const recommendationIds = new Set(aiRecommendationIds);
  const confirmedClarifiedIds = new Set([
    ...(existingBrief.clarifiedFacts ?? [])
      .filter((f) => f.status === 'confirmed')
      .map((f) => f.id),
    ...confirmedInterviewFacts.map((f) => f.id),
  ]);

  for (const d of deliverables) {
    if (d.sourceType === 'original_request' && !confirmedOriginalIds.has(d.sourceId)) {
      throw new ValidationGateError(
        'INVALID_DELIVERABLE_SOURCE',
        `Deliverable "${d.title}" references an unconfirmed or unknown original finding (${d.sourceId}).`,
        400
      );
    }
    if (d.sourceType === 'client_clarification' && !confirmedClarifiedIds.has(d.sourceId)) {
      throw new ValidationGateError(
        'INVALID_DELIVERABLE_SOURCE',
        `Deliverable "${d.title}" references an unconfirmed or unknown clarified fact (${d.sourceId}).`,
        400
      );
    }
    if (d.sourceType === 'ai_recommendation' && !recommendationIds.has(d.sourceId)) {
      throw new ValidationGateError(
        'INVALID_DELIVERABLE_SOURCE',
        `Deliverable "${d.title}" references an unknown AI recommendation (${d.sourceId}).`,
        400
      );
    }
  }
}
