import crypto from 'node:crypto';
import {
  aiEvaluateTurnSchema,
  aiStartInterviewSchema,
} from '../schemas/interviewSchemas.js';
import {
  extractSafeExtensions,
  unwrapAiEnvelope,
} from '../schemas/aiEnvelope.js';
import {
  ValidationGateError,
  stripMarkdownFences,
} from './analysisValidator.js';

const NON_DELIVERABLE_PATTERN =
  /\b(launch by|target launch|deadline|due date|milestone|q[1-4]\s*\d{4}|simple and fast)\b/i;

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'to', 'of', 'for', 'in', 'on', 'with', 'is',
  'are', 'be', 'will', 'should', 'must', 'that', 'this', 'from', 'by', 'as',
  'at', 'it', 'client', 'user', 'users', 'website', 'site',
]);

function normalizeText(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stemToken(word) {
  return word.replace(/(?:ing|ed|es|s)$/i, '');
}

function tokenizeContent(text) {
  return new Set(
    normalizeText(text)
      .split(' ')
      .filter((w) => w.length > 2 && !STOP_WORDS.has(w))
      .map(stemToken)
      .filter((w) => w.length > 2)
  );
}

function isSimilarStatement(a, b, threshold = 0.65) {
  const normA = normalizeText(a);
  const normB = normalizeText(b);
  if (!normA || !normB) return false;
  if (normA === normB) return true;
  if (normA.includes(normB) || normB.includes(normA)) {
    const shorter = Math.min(normA.length, normB.length);
    const longer = Math.max(normA.length, normB.length);
    if (shorter / longer >= 0.72) return true;
  }
  const setA = tokenizeContent(a);
  const setB = tokenizeContent(b);
  if (setA.size === 0 || setB.size === 0) return false;
  let intersection = 0;
  for (const w of setA) {
    if (setB.has(w)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  const minSize = Math.min(setA.size, setB.size);
  return (
    (union > 0 && intersection / union >= threshold) ||
    (minSize >= 2 && intersection / minSize >= 0.75)
  );
}

/**
 * Detects when the AI turns an ambiguous number/discount (e.g. "5 off the original")
 * into a specific unit (e.g. "5% off") without explicit unit evidence in the quote.
 */
function hasUnclarifiedUnitAssumption(statement, evidenceQuote) {
  const quote = String(evidenceQuote || '');
  const stmt = String(statement || '');
  const ambiguousOffInQuote =
    /\b\d+\s+off\b/i.test(quote) &&
    !/\d+\s*(?:%|percent\b|rupees\b|rs\.?|inr\b|usd\b|\$)/i.test(quote);
  const assumedPercentInStmt = /\b\d+\s*(?:%|percent\b)/i.test(stmt);
  return ambiguousOffInQuote && assumedPercentInStmt;
}

/**
 * Deterministically segments a client answer into exact, verbatim clause substrings.
 * Every returned clause is guaranteed to satisfy `answer.includes(clause.text)`.
 */
export function segmentClientAnswer(answer) {
  if (typeof answer !== 'string' || !answer.trim()) return [];
  const rawParts = answer.split(/(?<=[.!?])\s+|;\s+|,\s+(?=(?:and|but|so)\b)/i);
  const clauses = [];
  for (const part of rawParts) {
    const trimmed = part.trim();
    if (trimmed.length > 0 && answer.includes(trimmed)) {
      clauses.push({ index: clauses.length, text: trimmed });
    }
  }
  if (clauses.length === 0) {
    clauses.push({ index: 0, text: answer });
  }
  return clauses;
}

/**
 * Validates the AI-generated first interview question and assigns a backend UUID.
 */
export function validateAndBuildFirstQuestion(rawAiText) {
  let parsed;
  try {
    parsed = JSON.parse(stripMarkdownFences(rawAiText));
  } catch {
    throw new ValidationGateError(
      'AI_MALFORMED_JSON',
      'AI interview start response was not valid JSON.',
      502
    );
  }

  const unwrapped = unwrapAiEnvelope(parsed, 'interview_start');
  if (!unwrapped.valid) {
    throw new ValidationGateError(
      'AI_INCOMPLETE_SCHEMA',
      unwrapped.error,
      502,
      unwrapped.details
    );
  }

  const check = aiStartInterviewSchema.safeParse(unwrapped.payload);
  if (!check.success) {
    throw new ValidationGateError(
      'AI_INCOMPLETE_SCHEMA',
      'AI interview start response failed strict schema validation.',
      502,
      check.error.flatten()
    );
  }

  return {
    id: crypto.randomUUID(),
    turnNumber: 1,
    ...check.data,
  };
}

const TOPIC_STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'have', 'need', 'must',
  'what', 'which', 'where', 'when', 'how', 'does', 'your', 'will', 'should',
  'into', 'about', 'only', 'just', 'more', 'some', 'want', 'portal', 'system',
  'site', 'website', 'project', 'client', 'users', 'user', 'data',
]);

const TOPIC_SYNONYMS = {
  authentication: ['login', 'sign', 'signin', 'otp', 'mfa', 'sms', 'password', 'sso', '2fa', 'auth', 'passcode', 'verification', 'code'],
  auth: ['login', 'sign', 'signin', 'otp', 'mfa', 'sms', 'password', 'sso', '2fa', 'authentication', 'passcode', 'verification', 'code', 'email'],
  login: ['sign', 'signin', 'otp', 'mfa', 'sms', 'password', 'sso', '2fa', 'auth', 'authentication', 'code', 'email'],
  security: ['hipaa', 'gdpr', 'encryption', 'compliance', 'ssl', 'tls', 'audit', 'baa', 'privacy'],
  compliance: ['hipaa', 'gdpr', 'baa', 'pci', 'soc2', 'regulation', 'regulatory', 'privacy'],
  payment: ['pay', 'gateway', 'stripe', 'paypal', 'invoice', 'billing', 'person', 'checkout', 'cash', 'card'],
  destination: ['email', 'address', 'inbox', 'mailto', 'forward', 'recipient', 'send'],
  hosting: ['host', 'netlify', 'vercel', 'aws', 'server', 'deploy', 'deployment', 'domain', 'dns'],
  integration: ['api', 'sync', 'ehr', 'fhir', 'erp', 'crm', 'standalone', 'manual', 'pms'],
  timeline: ['launch', 'deadline', 'date', 'week', 'weeks', 'month', 'november', 'october', '2026', '2027'],
};

function extractTopicTokens(text) {
  const raw = String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !TOPIC_STOPWORDS.has(w));
  const set = new Set(raw);
  for (const w of raw) {
    if (TOPIC_SYNONYMS[w]) {
      for (const syn of TOPIC_SYNONYMS[w]) set.add(syn);
    }
  }
  return set;
}

function isTopicCoveredByText(topicText, candidateTexts = []) {
  const topicTokens = extractTopicTokens(topicText);
  if (topicTokens.size === 0) return false;
  for (const cand of candidateTexts) {
    const candTokens = extractTopicTokens(cand);
    let hits = 0;
    for (const t of topicTokens) {
      if (candTokens.has(t)) hits += 1;
    }
    if (hits >= 1 && (topicTokens.size <= 3 || hits >= 2 || [...topicTokens].some((t) => TOPIC_SYNONYMS[t] && candTokens.has(t)))) {
      return true;
    }
  }
  return false;
}

function isExplicitlyDeclinedInTurns(topicText, turns = []) {
  for (const t of turns) {
    const signal = detectDecisionSignal(t.answer || '');
    // A deferral (e.g. "later", "next phase") must never count as a decline. The
    // association is made against the client's ANSWER, not the AI question: a question
    // mentioning the topic must not turn an unrelated refusal into a decline (H-03).
    if (
      signal.decline &&
      !signal.deferral &&
      isTopicCoveredByText(topicText, [t.answer || ''])
    ) {
      return true;
    }
  }
  return false;
}

/**
 * M-01: gap inclusion must not depend on a hardcoded list of "important" keywords.
 * Every developer-identified missing/unclear finding is material unless it is explicitly
 * described as optional or cosmetic. This prevents real gaps such as refund policy,
 * content migration, ownership or legal terms from being silently dropped just because
 * their wording is not on a whitelist.
 */
function isMaterialGap(topic, reason = '') {
  const text = `${topic} ${reason}`.toLowerCase();
  return !/\b(optional|nice to have|minor|cosmetic|font|color palette)\b/i.test(text);
}

/**
 * Deterministically detects explicit decline vs. deferral language in a client answer.
 * Used only to police terminal gap states — never to associate an answer with a gap.
 *
 * Idioms that contain "no" but carry no refusal ("no problem", "no worries") are
 * neutralised first so an answer like "No problem, the budget is 5k" is not read as a
 * decline (H-03). The caller decides what text to inspect: for gap-scoped decisions this
 * must be the cited evidence, never the whole turn.
 */
export function detectDecisionSignal(answer = '') {
  const text = String(answer || '')
    .toLowerCase()
    .replace(/\bno\s+(?:problem|worries|worry|rush|issue|doubt|need to worry)\b/g, ' ')
    .replace(/\bnot a problem\b/g, ' ');
  const deferral =
    /\b(later|not now|not right now|for now|next phase|phase 2|phase two|defer|deferred|postpone|postponed|revisit|come back|down the road|in the future|future release|after launch|someday|eventually|we'll see|we will see|tbd|to be decided|decide later|not at this time|have not decided|haven't decided|has not decided|hasn't decided|not decided|undecided|still deciding|still to decide)\b/i.test(
      text
    );
  const decline =
    /\b(no|nope|not needed|don't need|do not need|don't want|do not want|skip|skip it|exclude|without|none|not required|won't|will not|never|drop it|out of scope|no requirement)\b/i.test(
      text
    );
  return { deferral, decline };
}

/**
 * Builds the text a decision (decline/deferral) must be proven from. Only evidence the
 * model actually cited for THIS gap counts; the surrounding turn text is never used.
 */
function resolveGapEvidence({
  evidenceQuote,
  evidenceClauseIndices = [],
  answerClauses = [],
} = {}) {
  const parts = [];
  if (typeof evidenceQuote === 'string' && evidenceQuote.trim()) {
    parts.push(evidenceQuote.trim());
  }
  for (const idx of evidenceClauseIndices) {
    const clause = answerClauses[idx];
    if (clause?.text) parts.push(clause.text);
  }
  return parts.join(' ');
}

const EMAIL_ADDRESS_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;
const MONEY_RE = /(?:\d|\u20b9|\$|\brs\.?\s|\busd\b|\binr\b)/i;
const DATE_TERM_RE =
  /\b(?:\d|january|february|march|april|june|july|august|september|october|november|december|q[1-4])\b/i;

/**
 * H-01: a resolved gap requires evidence and a supporting fact that are actually about
 * the gap, not merely verbatim. Lexical overlap (with the existing topic synonyms) plus a
 * small set of concrete entity types (email address, amount, date) is used as a fail-closed
 * gate: when it cannot establish a link, the gap stays unresolved for freelancer review.
 * It never upgrades evidence; it can only reject a resolution.
 */
function isTopicallyRelevantToGap(gap, text) {
  if (!gap || typeof text !== 'string' || !text.trim()) return false;
  const topicText = `${gap.topic || ''} ${gap.description || ''}`;
  const topicTokens = extractTopicTokens(topicText);
  if (topicTokens.size === 0) return false;
  const candidateTokens = extractTopicTokens(text);
  for (const token of topicTokens) {
    if (candidateTokens.has(token)) return true;
  }
  if (EMAIL_ADDRESS_RE.test(text)) {
    if (/\b(?:email|e-mail|destination|inbox|contact|lead|leads|address|mail)\b/i.test(topicText)) {
      return true;
    }
  }
  if (MONEY_RE.test(text)) {
    if (/\b(?:budget|cost|price|pricing|amount|fee|fees|payment|payments)\b/i.test(topicText)) {
      return true;
    }
  }
  if (DATE_TERM_RE.test(text)) {
    if (/\b(?:timeline|deadline|launch|date|dates|schedule|when)\b/i.test(topicText)) {
      return true;
    }
  }
  return false;
}


function findFindingIndex(list, findingId) {
  if (!Array.isArray(list)) return -1;
  if (!findingId) return -1;
  return list.findIndex((f) => f && f.id === findingId);
}

function resolveTargetGapId(target, findings) {
  if (!target) return null;
  if (target.gapId) return target.gapId;
  if (target.kind === 'missing' || target.kind === 'unclear') {
    const list = target.kind === 'missing' ? findings?.missing : findings?.unclear;
    const byFindingId = findFindingIndex(list, target.findingId);
    if (byFindingId >= 0) return `${target.kind}:${byFindingId}`;
    if (Number.isInteger(target.index) && Array.isArray(list) && list[target.index]) {
      return `${target.kind}:${target.index}`;
    }
    // L-02: never fabricate `${kind}:${findingId}`. Registry ids are index-based, so such
    // an id could never match a real gap and would silently create a phantom entry.
    return null;
  }
  if (target.kind === 'context' && target.field) return `context:${target.field}`;
  return null;
}

/**
 * Builds the authoritative, backend-owned gap registry for a brief. Gap ids are
 * deterministic (`missing:<index>`, `unclear:<index>`, `context:<field>`) and are
 * resolved from persisted `findingId` targets as well as legacy `index` targets.
 * Only gaps the completion guard already cares about are listed, so the model is
 * never asked to classify irrelevant findings.
 */
export function buildGapRegistry({ findings, clarificationQuestions = [] } = {}) {
  const registry = new Map();
  if (!findings) return [];

  const addGap = ({ gapId, kind, topic, description, impact, questionId, priority }) => {
    if (!gapId || !topic) return;
    const existing = registry.get(gapId);
    if (existing) {
      if (questionId && !existing.questionIds.includes(questionId)) {
        existing.questionIds.push(questionId);
      }
      if (impact === 'high') existing.impact = 'high';
      if (!existing.description && description) existing.description = description;
      return;
    }
    registry.set(gapId, {
      gapId,
      kind,
      topic: String(topic),
      description: String(description || ''),
      impact: impact || 'high',
      priority: priority || 'high',
      questionIds: questionId ? [questionId] : [],
    });
  };

  (findings.missing || []).forEach((m, idx) => {
    if (!isMaterialGap(m.topic, m.reason)) return;
    addGap({
      gapId: `missing:${idx}`,
      kind: 'missing',
      topic: m.topic,
      description: m.reason,
      impact: 'high',
    });
  });

  (findings.unclear || []).forEach((u, idx) => {
    if (!isMaterialGap(u.statement, u.ambiguity || '')) return;
    addGap({
      gapId: `unclear:${idx}`,
      kind: 'unclear',
      topic: u.statement,
      description: u.ambiguity,
      impact: 'high',
    });
  });

  for (const q of clarificationQuestions) {
    if (q.priority !== 'high') continue;
    const gapId = resolveTargetGapId(q.target, findings);
    if (!gapId) continue;
    let topic = q.question;
    let description = q.rationale || q.question;
    if (q.target?.kind === 'missing' || q.target?.kind === 'unclear') {
      const list = q.target.kind === 'missing' ? findings.missing : findings.unclear;
      const idx = findFindingIndex(list, q.target.findingId);
      if (idx >= 0) {
        topic = q.target.kind === 'missing' ? list[idx].topic : list[idx].statement;
        description =
          (q.target.kind === 'missing' ? list[idx].reason : list[idx].ambiguity) || description;
      }
    }
    addGap({
      gapId,
      kind: q.target?.kind || 'context',
      topic,
      description,
      impact: 'high',
      questionId: q.id,
      priority: q.priority,
    });
  }

  return [...registry.values()];
}

/**
 * Recomputes the authoritative structured status for every registry gap.
 *
 * H-04: status is monotonic. Once a gap reaches a terminal decision (`resolved` or
 * `declined`), a later evaluation cannot regress it to `unresolved`/`deferred` (or swap
 * a resolution for a decline). Non-terminal progress is still allowed, so an unevaluated,
 * unresolved or deferred gap can later be resolved or declined. Gaps never evaluated
 * stay `unresolved`.
 */
export function summarizeGapStatuses({ gapRegistry = [], turns = [] } = {}) {
  const statuses = new Map();
  for (const gap of gapRegistry) {
    statuses.set(gap.gapId, {
      ...gap,
      status: 'unresolved',
      evaluated: false,
      evidenceQuote: null,
      evidenceClauseIndices: [],
      supportingFactIds: [],
      reasoning: null,
      turnNumber: null,
      questionId: null,
      answer: null,
    });
  }

  for (const t of turns) {
    for (const ev of t.gapEvaluations || []) {
      const entry = statuses.get(ev.gapId);
      if (!entry) continue;
      // Terminal decisions are final for the session; ignore later regressions.
      if (entry.status === 'resolved' || entry.status === 'declined') continue;
      entry.status = ev.status;
      entry.evaluated = true;
      entry.evidenceQuote = ev.evidenceQuote ?? null;
      entry.evidenceClauseIndices = ev.evidenceClauseIndices ?? [];
      entry.supportingFactIds = ev.supportingFactIds ?? [];
      entry.reasoning = ev.reasoning ?? null;
      entry.turnNumber = t.turnNumber ?? null;
      entry.questionId = t.questionId ?? null;
      entry.answer = t.answer ?? null;
    }
  }

  return [...statuses.values()];
}

/**
 * Validates model-proposed per-gap classifications. The backend is authoritative:
 * unknown ids are dropped, resolved gaps need distinct confirmed facts plus verbatim
 * evidence from this answer, declines/deferrals require explicit language, and vague
 * answers can neither resolve nor decline.
 */
function validateGapClassifications({
  rawEvaluations = [],
  gapRegistry = [],
  extractedFacts = [],
  answer,
  answerAssessment,
}) {
  const registryById = new Map(gapRegistry.map((g) => [g.gapId, g]));
  const answerClauses = segmentClientAnswer(answer);
  const usedFactIndices = new Set();
  const seenGapIds = new Set();
  const accepted = [];

  for (const raw of rawEvaluations) {
    if (!raw || !raw.gapId || seenGapIds.has(raw.gapId)) continue;
    if (!registryById.has(raw.gapId)) continue;
    seenGapIds.add(raw.gapId);

    let status = raw.status;
    let supportingFactIndices = [
      ...new Set(raw.supportingFactIndices || []),
    ].filter((i) => Number.isInteger(i) && i >= 0 && i < extractedFacts.length);

    // Evidence is fail-closed: a supplied quote must appear verbatim in THIS answer,
    // and every supplied clause index must point at a real clause of THIS answer.
    // Invalid evidence downgrades the classification instead of being discarded while
    // the remaining (possibly unrelated) evidence still resolves the gap (H-02).
    const rawClauseIndices = [...new Set(raw.evidenceClauseIndices || [])];
    const evidenceClauseIndices = rawClauseIndices.filter(
      (i) => Number.isInteger(i) && i >= 0 && i < answerClauses.length
    );
    const suppliedQuote =
      typeof raw.evidenceQuote === 'string' ? raw.evidenceQuote.trim() : '';
    const quoteIsVerbatim =
      suppliedQuote.length > 0 && String(answer || '').includes(suppliedQuote);
    const quoteIsFabricated = suppliedQuote.length > 0 && !quoteIsVerbatim;
    const clauseIndexIsInvalid = evidenceClauseIndices.length !== rawClauseIndices.length;
    const invalidEvidenceSupplied = quoteIsFabricated || clauseIndexIsInvalid;
    const evidenceQuote = quoteIsVerbatim ? suppliedQuote : undefined;
    const hasVerbatimEvidence = quoteIsVerbatim || evidenceClauseIndices.length > 0;

    if (status === 'resolved') {
      const assessmentAllowsResolution =
        answerAssessment === 'clear' || answerAssessment === 'incomplete';
      const confirmedIndices = supportingFactIndices.filter(
        (i) => extractedFacts[i]?.status === 'confirmed' && !usedFactIndices.has(i)
      );
      const gapEntry = registryById.get(raw.gapId);
      const gapEvidenceText = resolveGapEvidence({
        evidenceQuote,
        evidenceClauseIndices,
        answerClauses,
      });
      // H-01: verbatim evidence that is unrelated to the gap cannot resolve it, and
      // neither can an unrelated confirmed fact. Both must be about the gap.
      const evidenceIsRelevant = isTopicallyRelevantToGap(gapEntry, gapEvidenceText);
      const factIsRelevant = confirmedIndices.some((i) =>
        isTopicallyRelevantToGap(gapEntry, extractedFacts[i]?.statement)
      );
      if (
        !assessmentAllowsResolution ||
        confirmedIndices.length === 0 ||
        !hasVerbatimEvidence ||
        invalidEvidenceSupplied ||
        !evidenceIsRelevant ||
        !factIsRelevant
      ) {
        status = 'unresolved';
        supportingFactIndices = [];
      } else {
        for (const i of confirmedIndices) usedFactIndices.add(i);
        supportingFactIndices = confirmedIndices;
      }
    } else if (status === 'declined' || status === 'deferred') {
      // H-03: terminal decisions must be proven by evidence cited for THIS gap.
      // A decline/deferral phrase elsewhere in the turn is not enough. Association
      // with the gap comes from the model citing this evidence for this gap; broader
      // semantic relevance of resolved evidence is validated separately (H-01).
      const evidenceSupplied =
        Boolean(evidenceQuote) || evidenceClauseIndices.length > 0;
      const gapEvidence = resolveGapEvidence({
        evidenceQuote,
        evidenceClauseIndices,
        answerClauses,
      });
      const gapSignal = detectDecisionSignal(gapEvidence);
      const assessmentAllowsDecision =
        answerAssessment !== 'vague' && answerAssessment !== 'contradictory';

      if (!evidenceSupplied || !assessmentAllowsDecision) {
        status = 'unresolved';
      } else if (status === 'declined') {
        if (gapSignal.deferral) {
          status = 'deferred';
        } else if (!gapSignal.decline) {
          status = 'unresolved';
        }
      } else if (!gapSignal.deferral) {
        status = 'unresolved';
      }
      supportingFactIndices = [];
    } else {
      status = 'unresolved';
      supportingFactIndices = [];
    }

    accepted.push({
      gapId: raw.gapId,
      status,
      evidenceClauseIndices,
      ...(evidenceQuote ? { evidenceQuote } : {}),
      supportingFactIds:
        status === 'resolved'
          ? supportingFactIndices.map((i) => extractedFacts[i].id)
          : [],
      reasoning: raw.reasoning,
    });
  }

  return accepted;
}

/**
 * Legacy turns have no per-gap evidence fields, so a declined gap id is associated with
 * its answer only when the answer text is topically about that backend-owned gap. This is
 * an association gate for legacy decline authority, not the evidence-relevance validation
 * applied to resolved gaps (H-01).
 */
function isGapAssociatedWithText(gap, text) {
  if (!gap) return false;
  const topicText = `${gap.topic || ''} ${gap.description || ''}`.trim();
  if (!topicText || !String(text || '').trim()) return false;
  return isTopicCoveredByText(topicText, [text]);
}

/**
 * Legacy structured ids (resolvedGapIds/declinedGapIds) evaluated with the historical
 * turn-level gates. Used only for sessions that never emitted per-gap evaluations.
 */
export function collectLegacyGapOutcomes(turns = [], gapRegistry = []) {
  const registryById = new Map((gapRegistry || []).map((g) => [g.gapId, g]));
  const resolved = new Set();
  const declined = new Set();
  for (const t of turns) {
    const hasConfirmedFact = (t.extractedFacts || []).some((f) => f.status === 'confirmed');
    const isClearOrIncomplete = t.answerAssessment === 'clear' || t.answerAssessment === 'incomplete';
    if (hasConfirmedFact && isClearOrIncomplete) {
      for (const gid of t.resolvedGapIds || []) resolved.add(gid);
    }

    // Legacy sessions have no per-gap evidence, so a decline is only honoured when the
    // turn itself contains explicit refusal language. Association with a specific gap
    // still requires backend metadata for that gap: an unknown/unregistered gap id fails
    // closed rather than authorising a decline (H-03).
    const signal = detectDecisionSignal(t.answer || '');
    const declinesAllowed =
      String(t.answer || '').trim().length > 0 &&
      t.answerAssessment !== 'contradictory' &&
      t.answerAssessment !== 'vague' &&
      signal.decline &&
      !signal.deferral;
    if (declinesAllowed) {
      for (const gid of t.declinedGapIds || []) {
        const gap = registryById.get(gid);
        if (!gap) continue;
        if (!isGapAssociatedWithText(gap, t.answer)) continue;
        declined.add(gid);
      }
    }
  }
  return { resolved, declined };
}

/**
 * Reconciles developer-identified gaps against confirmed interview facts and explicit
 * client declines before allowing interview completion. Never treats unapproved AI
 * recommendations as resolved requirements.
 */
function reconcileDeveloperGaps({
  findings,
  clarificationQuestions = [],
  confirmedFromInterview = [],
  turns = [],
  unresolvedItems = [],
  gapStatuses = null,
  gapRegistry = [],
  structured = false,
}) {
  if (!findings) return [];

  // Structured mode: the backend's per-gap statuses are authoritative. No keyword
  // or synonym matching is used; gaps without a structured evaluation stay open.
  if (structured) {
    const additions = [];
    const confirmedTexts = confirmedFromInterview.map((f) => f.statement);
    for (const gap of gapStatuses || []) {
      if (gap.status !== 'unresolved' && gap.status !== 'deferred') continue;
      // M-02: restore the legacy confirmed-topics fallback for gaps the model never
      // evaluated. A gap the model explicitly left unresolved is authoritative and is
      // NOT closed by keyword overlap alone; fail-closed review wins there.
      if (!gap.evaluated && isTopicCoveredByText(gap.topic, confirmedTexts)) continue;
      // M-03: when a gap is already tracked (same id or a similar raw topic), merge the
      // backend metadata into that item instead of dropping it on dedupe.
      const tracked =
        unresolvedItems.find(
          (u) =>
            u.gapId === gap.gapId ||
            isSimilarStatement(u.topic, gap.topic, 0.6)
        ) ||
        additions.find(
          (a) => a.gapId === gap.gapId || isSimilarStatement(a.topic, gap.topic, 0.6)
        );
      if (tracked) {
        if (!tracked.gapId) tracked.gapId = gap.gapId;
        if (!tracked.resolutionStatus) tracked.resolutionStatus = gap.status;
        if (gap.impact === 'high') tracked.impact = 'high';
        if (!tracked.reasoning && gap.reasoning) tracked.reasoning = gap.reasoning;
        if (!tracked.evidenceQuote && gap.evidenceQuote) {
          tracked.evidenceQuote = gap.evidenceQuote;
        }
        continue;
      }
      additions.push({
        id: crypto.randomUUID(),
        gapId: gap.gapId,
        topic: gap.topic,
        status: 'awaiting_client_clarification',
        resolutionStatus: gap.status,
        impact: gap.impact || 'high',
        ...(gap.reasoning ? { reasoning: gap.reasoning } : {}),
        ...(gap.evidenceQuote ? { evidenceQuote: gap.evidenceQuote } : {}),
      });
    }
    return additions;
  }

  const confirmedTexts = confirmedFromInterview.map((f) => f.statement);
  const { resolved: verifiedResolvedGapIds, declined: verifiedDeclinedGapIds } =
    collectLegacyGapOutcomes(turns, gapRegistry);

  const candidateGaps = [];

  // 1. High-priority clarification questions mapped to their target finding/topic & deterministic gapId
  for (const q of clarificationQuestions) {
    if (q.priority !== 'high') continue;
    let topic = q.question;
    const gapId = resolveTargetGapId(q.target, findings);
    if (q.target?.kind === 'missing' || q.target?.kind === 'unclear') {
      const list = q.target.kind === 'missing' ? findings.missing : findings.unclear;
      const idx = findFindingIndex(list, q.target.findingId);
      if (idx >= 0) {
        topic = q.target.kind === 'missing' ? list[idx].topic : list[idx].statement;
      }
    }
    candidateGaps.push({ topic, gapId, impact: 'high' });
  }

  // 2. High-impact missing findings (even if clarificationQuestions omitted them)
  (findings.missing || []).forEach((m, idx) => {
    if (isMaterialGap(m.topic, m.reason)) {
      candidateGaps.push({ topic: m.topic, gapId: `missing:${idx}`, impact: 'high' });
    }
  });

  // 3. Important standalone unclear findings (e.g., ambiguous auth, pricing, scope, compliance)
  (findings.unclear || []).forEach((u, idx) => {
    if (isMaterialGap(u.statement, u.ambiguity || '')) {
      candidateGaps.push({ topic: u.statement, gapId: `unclear:${idx}`, impact: 'high' });
    }
  });

  const additions = [];
  for (const gap of candidateGaps) {
    if (gap.gapId && (verifiedResolvedGapIds.has(gap.gapId) || verifiedDeclinedGapIds.has(gap.gapId))) {
      continue;
    }
    if (isTopicCoveredByText(gap.topic, confirmedTexts)) continue;
    if (isExplicitlyDeclinedInTurns(gap.topic, turns)) continue;

    const alreadyTracked =
      unresolvedItems.some((u) => isSimilarStatement(u.topic, gap.topic, 0.55) || isTopicCoveredByText(gap.topic, [u.topic])) ||
      additions.some((a) => isSimilarStatement(a.topic, gap.topic, 0.55));
    if (alreadyTracked) continue;

    additions.push({
      id: crypto.randomUUID(),
      gapId: gap.gapId ?? undefined,
      topic: gap.topic,
      status: 'awaiting_client_clarification',
      impact: gap.impact,
    });
  }

  return additions;
}

/**
 * Validates the AI turn evaluation, enforces exact evidenceQuote provenance,
 * conservative fact classification, grounded deliverable rules, and deterministic reporting.
 */
export function validateAndAdvanceInterviewTurn({
  rawAiText,
  session,
  answer,
  idempotencyKey,
  strict = true,
  findings = null,
  clarificationQuestions = [],
}) {
  let parsed;
  try {
    parsed = JSON.parse(stripMarkdownFences(rawAiText));
  } catch {
    throw new ValidationGateError(
      'AI_MALFORMED_JSON',
      'AI interview evaluation was not valid JSON.',
      502
    );
  }

  const unwrapped = unwrapAiEnvelope(parsed, 'interview_turn');
  if (!unwrapped.valid) {
    throw new ValidationGateError(
      'AI_INCOMPLETE_SCHEMA',
      unwrapped.error,
      502,
      unwrapped.details
    );
  }

  const check = aiEvaluateTurnSchema.safeParse(unwrapped.payload);
  if (!check.success) {
    throw new ValidationGateError(
      'AI_INCOMPLETE_SCHEMA',
      'AI interview evaluation failed strict schema validation.',
      502,
      check.error.flatten()
    );
  }

  const ai = check.data;
  const gapRegistry = buildGapRegistry({ findings, clarificationQuestions });
  const existingTurns = session.turns ?? [];
  const currentQ = session.currentQuestion;
  const currentTurnNumber = currentQ?.turnNumber ?? existingTurns.length + 1;

  // 1. Exact evidenceQuote / clause-index substring check for every extracted fact
  const answerClauses = segmentClientAnswer(answer);
  const resolvedQuotes = [];
  const quoteNonVerbatim = [];

  for (const fact of ai.extractedFacts) {
    const hasExactQuote =
      fact.evidenceQuote !== undefined && answer.includes(fact.evidenceQuote);

    if (fact.evidenceQuote !== undefined && !hasExactQuote && strict) {
      throw new ValidationGateError(
        'AI_UNSUPPORTED_QUOTE',
        'An extracted interview fact referenced an evidenceQuote not found verbatim in the client answer.',
        502
      );
    }

    if (fact.evidenceClauseIndex !== undefined) {
      if (fact.evidenceClauseIndex >= answerClauses.length) {
        if (strict) {
          throw new ValidationGateError(
            'AI_INVALID_REFERENCE',
            'An extracted interview fact referenced an out-of-bounds answer clause index.',
            502
          );
        }
        resolvedQuotes.push(hasExactQuote ? fact.evidenceQuote : answer.slice(0, 200));
        quoteNonVerbatim.push(!hasExactQuote);
      } else {
        resolvedQuotes.push(
          hasExactQuote ? fact.evidenceQuote : answerClauses[fact.evidenceClauseIndex].text
        );
        quoteNonVerbatim.push(false);
      }
    } else if (hasExactQuote) {
      resolvedQuotes.push(fact.evidenceQuote);
      quoteNonVerbatim.push(false);
    } else {
      resolvedQuotes.push(answer.slice(0, 200));
      quoteNonVerbatim.push(true);
    }
  }

  // 2. Prevent repeating previously asked questions
  let forceCompleteDueToDuplicate = false;
  if (ai.decision === 'ask_next' && ai.nextQuestion) {
    const askedQuestions = new Set(
      [
        ...existingTurns.map((t) => t.question),
        ...(currentQ ? [currentQ.question] : []),
      ].map((q) => q.trim().toLowerCase())
    );
    if (askedQuestions.has(ai.nextQuestion.question.trim().toLowerCase())) {
      if (strict) {
        throw new ValidationGateError(
          'AI_DUPLICATE_CONTENT',
          'AI attempted to repeat a previously asked interview question.',
          502
        );
      }
      forceCompleteDueToDuplicate = true;
    }
  }

  const now = new Date().toISOString();
  const turnId = crypto.randomUUID();
  const isVagueOrContradictory =
    ai.answerAssessment === 'vague' || ai.answerAssessment === 'contradictory';

  // 3. Conservative fact classification: vague/contradictory/non-verbatim/unclarified-unit answers never produce confirmed facts
  const extractedFacts = ai.extractedFacts.map((f, idx) => {
    const unitAssumed = hasUnclarifiedUnitAssumption(f.statement, resolvedQuotes[idx]);
    const forceUnclear =
      (isVagueOrContradictory || quoteNonVerbatim[idx] || unitAssumed) &&
      f.status === 'confirmed';
    const finalStatus = forceUnclear ? 'unclear' : f.status;
    const ambiguity =
      finalStatus === 'unclear'
        ? unitAssumed
          ? f.ambiguity ||
            'Ambiguous discount/amount wording (e.g., percentage vs fixed currency amount not specified).'
          : f.ambiguity ||
            (quoteNonVerbatim[idx]
              ? 'Needs confirmation — paraphrase from client answer.'
              : ai.assessmentNote)
        : undefined;

    return {
      id: crypto.randomUUID(),
      turnId,
      statement: f.statement,
      evidenceQuote: resolvedQuotes[idx],
      status: finalStatus,
      ...(ambiguity ? { ambiguity } : {}),
    };
  });

  // 3b. Per-gap semantic classifications: backend validates ids, evidence and
  // terminal states. Unknown ids are ignored and cannot affect any other gap.
  const gapEvaluations = validateGapClassifications({
    rawEvaluations: ai.gapEvaluations,
    gapRegistry,
    extractedFacts,
    answer,
    answerAssessment: ai.answerAssessment,
  });
  const hasStructuredEvaluations = gapEvaluations.length > 0;
  const structuredGapMode =
    existingTurns.some(
      (t) => Array.isArray(t.gapEvaluations) && t.gapEvaluations.length > 0
    ) || hasStructuredEvaluations;

  // 4. Grounded deliverable suggestions validation
  const validSuggestedDeliverables = [];
  for (const d of ai.reportSummary.suggestedDeliverables) {
    if (d.sourceConfirmedFactIndex >= extractedFacts.length) {
      continue;
    }
    const referencedFact = extractedFacts[d.sourceConfirmedFactIndex];
    if (referencedFact.status !== 'confirmed') {
      if (strict) {
        throw new ValidationGateError(
          'AI_UNGROUNDED_DELIVERABLE',
          'Suggested deliverable must reference a confirmed interview fact.',
          502
        );
      }
      continue;
    }
    if (NON_DELIVERABLE_PATTERN.test(d.title)) {
      if (strict) {
        throw new ValidationGateError(
          'AI_UNGROUNDED_DELIVERABLE',
          'Deadlines, milestones, or general preferences cannot be classified as functional deliverables.',
          502
        );
      }
      continue;
    }
    validSuggestedDeliverables.push(d);
  }

  const newTurn = {
    id: turnId,
    turnNumber: currentTurnNumber,
    questionId: currentQ.id,
    question: currentQ.question,
    answer,
    answeredAt: now,
    answerAssessment: ai.answerAssessment,
    assessmentNote: ai.assessmentNote,
    extractedFacts,
    gapEvaluations,
    resolvedGapIds: hasStructuredEvaluations
      ? gapEvaluations.filter((g) => g.status === 'resolved').map((g) => g.gapId)
      : ai.resolvedGapIds ?? [],
    declinedGapIds: hasStructuredEvaluations
      ? gapEvaluations.filter((g) => g.status === 'declined').map((g) => g.gapId)
      : ai.declinedGapIds ?? [],
  };

  const nextTurns = [...existingTurns, newTurn];
  const reachedMaxTurns = nextTurns.length >= (session.maxTurns ?? 12);

  // 5. Deterministic report construction from validated turn facts (deduplicated with full provenance)
  const confirmedFromInterview = [];
  for (const t of nextTurns) {
    for (const f of t.extractedFacts ?? []) {
      if (f.status !== 'confirmed') continue;
      const existing = confirmedFromInterview.find((item) =>
        isSimilarStatement(item.statement, f.statement, 0.78)
      );
      const quoteEntry = {
        turnId: f.turnId,
        turnNumber: t.turnNumber,
        quote: f.evidenceQuote,
      };
      if (existing) {
        if (!existing.evidenceQuotes.some((q) => q.quote === f.evidenceQuote)) {
          existing.evidenceQuotes.push(quoteEntry);
        }
      } else {
        confirmedFromInterview.push({
          id: f.id,
          turnId: f.turnId,
          turnNumber: t.turnNumber,
          statement: f.statement,
          evidenceQuote: f.evidenceQuote,
          evidenceQuotes: [quoteEntry],
        });
      }
    }
  }

  // Backend-authoritative per-gap statuses. For structured sessions, legacy ids
  // recorded on old turns are honoured only for gaps with no structured evaluation.
  const gapStatuses = summarizeGapStatuses({ gapRegistry, turns: nextTurns });
  if (structuredGapMode) {
    const legacyOutcomes = collectLegacyGapOutcomes(nextTurns, gapRegistry);
    for (const gap of gapStatuses) {
      if (gap.evaluated) continue;
      if (legacyOutcomes.resolved.has(gap.gapId)) {
        gap.status = 'resolved';
      } else if (legacyOutcomes.declined.has(gap.gapId)) {
        gap.status = 'declined';
      }
    }
  }

  // Consolidate and deduplicate unresolved items, dropping any already confirmed
  const rawUnresolved = [];
  for (const f of extractedFacts) {
    if (f.status === 'unclear') {
      rawUnresolved.push({
        topic: f.statement,
        status: 'awaiting_client_clarification',
        impact: 'medium',
      });
    }
  }
  for (const item of ai.reportSummary.unresolvedItems ?? []) {
    rawUnresolved.push(item);
  }
  for (const text of ai.reportSummary.stillUnresolved) {
    rawUnresolved.push({
      topic: text,
      status: 'awaiting_client_clarification',
      impact: 'medium',
    });
  }

  const unresolvedItems = [];
  for (const entry of rawUnresolved) {
    const alreadyConfirmed = confirmedFromInterview.some((c) =>
      isSimilarStatement(c.statement, entry.topic, 0.78)
    );
    if (alreadyConfirmed) continue;

    const dup = unresolvedItems.find((u) => isSimilarStatement(u.topic, entry.topic, 0.72));
    if (!dup) {
      unresolvedItems.push({
        id: crypto.randomUUID(),
        topic: entry.topic,
        status: entry.status ?? 'awaiting_client_clarification',
        impact: entry.impact ?? 'medium',
      });
    }
  }

  const isFinishing =
    reachedMaxTurns || ai.decision === 'complete' || !ai.nextQuestion || forceCompleteDueToDuplicate;

  if (findings && (structuredGapMode || isFinishing)) {
    const gapAdditions = reconcileDeveloperGaps({
      findings,
      clarificationQuestions,
      confirmedFromInterview,
      turns: nextTurns,
      unresolvedItems,
      gapStatuses: structuredGapMode ? gapStatuses : null,
      gapRegistry,
      structured: structuredGapMode,
    });
    for (const add of gapAdditions) {
      unresolvedItems.push(add);
    }
  }

  const IMPACT_RANK = { high: 0, medium: 1, low: 2 };
  unresolvedItems.sort((a, b) => (IMPACT_RANK[a.impact] ?? 1) - (IMPACT_RANK[b.impact] ?? 1));
  const stillUnresolved = unresolvedItems.map((u) => u.topic);

  let nextStatus = 'in_progress';
  let nextQuestion = null;
  let completedAt = null;

  const hasUnresolved = stillUnresolved.length > 0;
  const answerWasUnclear = ai.answerAssessment !== 'clear';

  if (reachedMaxTurns) {
    if (ai.decision === 'complete' && !hasUnresolved && !answerWasUnclear) {
      nextStatus = 'completed';
    } else {
      nextStatus = 'needs_freelancer_review';
    }
    completedAt = now;
  } else if (ai.decision === 'complete' || !ai.nextQuestion || forceCompleteDueToDuplicate) {
    if (isVagueOrContradictory || hasUnresolved || forceCompleteDueToDuplicate) {
      nextStatus = 'needs_freelancer_review';
    } else {
      nextStatus = 'completed';
    }
    completedAt = now;
  } else {
    nextStatus = 'in_progress';
    nextQuestion = {
      id: crypto.randomUUID(),
      turnNumber: currentTurnNumber + 1,
      ...ai.nextQuestion,
    };
  }

  // Accumulate grounded suggested deliverables across turns (deduplicated by similarity)
  const priorDeliverables =
    session.report?.pendingBriefSuggestions?.deliverables ?? [];
  const newDeliverables = [];
  for (const d of validSuggestedDeliverables) {
    const isDuplicate =
      priorDeliverables.some((p) => isSimilarStatement(p.title, d.title, 0.75)) ||
      newDeliverables.some((n) => isSimilarStatement(n.title, d.title, 0.75));
    if (!isDuplicate) {
      newDeliverables.push({
        id: crypto.randomUUID(),
        title: d.title,
        notes: d.notes,
        sourceType: 'client_clarification',
        sourceFactId: extractedFacts[d.sourceConfirmedFactIndex].id,
      });
    }
  }

  // Accumulate AI recommendations across turns (clearly AI-proposed, never client-confirmed)
  const priorRecommendations = session.report?.aiRecommendations ?? [];
  const nextRecommendations = [...priorRecommendations];
  for (const rec of ai.reportSummary.aiRecommendations ?? []) {
    const dup = nextRecommendations.some((existing) =>
      isSimilarStatement(existing.recommendation, rec.recommendation, 0.72)
    );
    if (!dup) {
      const recExtensions = extractSafeExtensions(rec, [
        'category',
        'recommendation',
        'rationale',
        'impact',
        'status',
        'basedOn',
      ]);
      nextRecommendations.push({
        id: crypto.randomUUID(),
        category: rec.category,
        recommendation: rec.recommendation,
        rationale: rec.rationale,
        impact: rec.impact ?? 'medium',
        status: rec.status ?? 'awaiting_freelancer_decision',
        basedOn: rec.basedOn ?? '',
        ...(recExtensions ? { extensions: recExtensions } : {}),
      });
    }
  }

  const reportExtensions = extractSafeExtensions(ai.reportSummary, [
    'stillUnresolved',
    'unresolvedItems',
    'aiRecommendations',
    'suggestedTitle',
    'suggestedSummary',
    'suggestedDeliverables',
    'additionalInsights',
  ]);
  const mergedInsights = {
    ...(session.report?.additionalInsights ?? {}),
    ...(ai.reportSummary.additionalInsights ?? {}),
    ...(reportExtensions ?? {}),
  };

  const report = {
    schemaVersion: unwrapped.schemaVersion,
    generatedAt: now,
    totalTurns: nextTurns.length,
    confirmedFromInterview,
    stillUnresolved,
    unresolvedItems,
    gapStatuses,
    aiRecommendations: nextRecommendations,
    ...(Object.keys(mergedInsights).length > 0 ? { additionalInsights: mergedInsights } : {}),
    rejectedSuggestionKeys: session.report?.rejectedSuggestionKeys ?? [],
    pendingBriefSuggestions: {
      title: ai.reportSummary.suggestedTitle,
      summary: ai.reportSummary.suggestedSummary,
      deliverables: [...priorDeliverables, ...newDeliverables],
    },
  };

  return {
    status: nextStatus,
    currentQuestion: nextQuestion,
    turns: nextTurns,
    report,
    startedAt: session.startedAt || now,
    completedAt,
    updatedAt: now,
    idempotencyKey,
  };
}
