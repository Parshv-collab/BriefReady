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
  const declineRx = /\b(no|not needed|don't need|do not need|skip|exclude|without|phase 2|later|none|standalone|not required)\b/i;
  for (const t of turns) {
    const combined = `${t.question || ''} ${t.answer || ''}`;
    if (declineRx.test(t.answer || '') && isTopicCoveredByText(topicText, [combined])) {
      return true;
    }
  }
  return false;
}

function isCriticalOrHighImpactGap(topic, reason = '') {
  const text = `${topic} ${reason}`.toLowerCase();
  if (/\b(optional|nice to have|minor|cosmetic|font|color palette)\b/i.test(text)) {
    return false;
  }
  return /\b(auth|authentication|login|security|compliance|hipaa|gdpr|payment|gateway|destination|email|integration|pms|ehr|hosting|domain|timeline|deadline|budget|scope|database|privacy)\b/i.test(
    text
  );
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
}) {
  if (!findings) return [];

  const confirmedTexts = confirmedFromInterview.map((f) => f.statement);
  const verifiedResolvedGapIds = new Set();
  const verifiedDeclinedGapIds = new Set();

  for (const t of turns) {
    const hasConfirmedFact = (t.extractedFacts || []).some((f) => f.status === 'confirmed');
    const isClearOrIncomplete = t.answerAssessment === 'clear' || t.answerAssessment === 'incomplete';
    if (hasConfirmedFact && isClearOrIncomplete) {
      for (const gid of t.resolvedGapIds || []) verifiedResolvedGapIds.add(gid);
    }
    if (String(t.answer || '').trim().length > 0 && t.answerAssessment !== 'contradictory') {
      for (const gid of t.declinedGapIds || []) verifiedDeclinedGapIds.add(gid);
    }
  }

  const candidateGaps = [];

  // 1. High-priority clarification questions mapped to their target finding/topic & deterministic gapId
  for (const q of clarificationQuestions) {
    if (q.priority !== 'high') continue;
    let topic = q.question;
    let gapId = null;
    if (q.target?.kind === 'missing' && findings.missing?.[q.target.index]) {
      topic = findings.missing[q.target.index].topic;
      gapId = `missing:${q.target.index}`;
    } else if (q.target?.kind === 'unclear' && findings.unclear?.[q.target.index]) {
      topic = findings.unclear[q.target.index].statement;
      gapId = `unclear:${q.target.index}`;
    } else if (q.target?.kind === 'context' && q.target?.field) {
      gapId = `context:${q.target.field}`;
    }
    candidateGaps.push({ topic, gapId, impact: 'high' });
  }

  // 2. High-impact missing findings (even if clarificationQuestions omitted them)
  (findings.missing || []).forEach((m, idx) => {
    if (isCriticalOrHighImpactGap(m.topic, m.reason)) {
      candidateGaps.push({ topic: m.topic, gapId: `missing:${idx}`, impact: 'high' });
    }
  });

  // 3. Important standalone unclear findings (e.g., ambiguous auth, pricing, scope, compliance)
  (findings.unclear || []).forEach((u, idx) => {
    if (isCriticalOrHighImpactGap(u.statement, u.ambiguity || '')) {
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
    resolvedGapIds: ai.resolvedGapIds ?? [],
    declinedGapIds: ai.declinedGapIds ?? [],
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

  if (isFinishing && findings) {
    const gapAdditions = reconcileDeveloperGaps({
      findings,
      clarificationQuestions,
      confirmedFromInterview,
      turns: nextTurns,
      unresolvedItems,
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
