const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'have', 'has', 'had',
  'will', 'would', 'could', 'should', 'they', 'them', 'their', 'there', 'then',
  'when', 'what', 'which', 'where', 'who', 'how', 'why', 'are', 'was', 'were',
  'been', 'being', 'into', 'onto', 'upon', 'about', 'after', 'before', 'also',
  'just', 'only', 'some', 'more', 'most', 'very', 'such', 'like', 'need', 'want',
  'make', 'made', 'can', 'not', 'but', 'all', 'any', 'our', 'your', 'you', 'use',
  'using', 'used', 'new', 'one', 'two', 'get', 'set', 'way', 'may', 'might',
]);

const GENERIC_PROJECT_TYPES = new Set([
  'webapp',
  'mobileapp',
  'internaltool',
  'website',
  'webportal',
  'portal',
  'dashboard',
  'software',
  'saas',
  'platform',
  'app',
  'api',
  'mvp',
  'system',
  'tool',
  'application',
  'service',
]);

const DOMAIN_SIGNAL_RULES = [
  {
    domain: 'healthcare',
    patterns: [/\b(clinic|patient|patients|dental|medical|doctor|ehr|fhir|hipaa|phi|health|hospital|pharmacy)\b/i],
  },
  {
    domain: 'fintech',
    patterns: [/\b(payment|payments|fintech|kyc|aml|banking|bank|ledger|invoice|invoices|billing|stripe|payout|trading)\b/i],
  },
  {
    domain: 'ecommerce',
    patterns: [/\b(ecommerce|e-commerce|checkout|store|storefront|cart|sku|skus|catalog|retail|merchant|shop|order|orders)\b/i],
  },
  {
    domain: 'logistics',
    patterns: [/\b(warehouse|logistics|inventory|scanner|scanners|barcode|shipping|freight|supply|dock|docks|fleet|delivery)\b/i],
  },
  {
    domain: 'manufacturing',
    patterns: [/\b(cnc|manufacturing|factory|industrial|machinery|tolerance|aerospace|spindle|plc)\b/i],
  },
  {
    domain: 'iot',
    patterns: [/\b(iot|sensor|sensors|telemetry|firmware|hardware|rfid|device|devices|edge|wifi|wi-fi)\b/i],
  },
  {
    domain: 'nonprofit',
    patterns: [/\b(nonprofit|non-profit|donor|donors|volunteer|grant|charity|humanitarian)\b/i],
  },
  {
    domain: 'edtech',
    patterns: [/\b(lms|student|students|course|courses|academic|university|school|edtech|assessment)\b/i],
  },
  {
    domain: 'cybersecurity',
    patterns: [/\b(vulnerability|scanner|encryption|soc2|gdpr|drm|security|audit|compliance|auth|mfa)\b/i],
  },
];

export function normalizeDomainTag(tag) {
  return String(tag || '')
    .toLowerCase()
    .replace(/[\s_-]+/g, '')
    .trim();
}

export function tokenizeText(text) {
  const rawTokens = String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));

  const tokens = new Set();
  for (const t of rawTokens) {
    tokens.add(t);
    if (t.length > 4 && t.endsWith('s') && !t.endsWith('ss')) {
      tokens.add(t.slice(0, -1));
    }
  }
  return tokens;
}

export function inferDomainTags({ queryText, explicitTags = [] }) {
  const effective = new Set();

  for (const tag of explicitTags) {
    const norm = normalizeDomainTag(tag);
    if (norm && !GENERIC_PROJECT_TYPES.has(norm)) {
      effective.add(norm);
    }
  }

  for (const rule of DOMAIN_SIGNAL_RULES) {
    if (rule.patterns.some((rx) => rx.test(queryText || ''))) {
      effective.add(normalizeDomainTag(rule.domain));
    }
  }

  return effective;
}

/**
 * Domain-aware Top-K knowledge retriever.
 * Reads ONLY active validated lessons from knowledge_lessons (never training_projects or unseen_eval).
 */
export async function retrieveRelevantLessons({
  repository,
  queryText,
  domainTags = [],
  limit = 3,
}) {
  const enabled = await repository.getControlFlag('knowledge_retrieval_enabled');
  if (!enabled) return [];

  const activeLessons = await repository.listActiveLessons();
  if (!activeLessons.length) return [];

  const queryTokens = tokenizeText(queryText);
  if (queryTokens.size === 0) return [];

  const effectiveDomains = inferDomainTags({ queryText, explicitTags: domainTags });

  const scored = activeLessons.map((lesson) => {
    const lessonDomains = (lesson.domain_tags || []).map(normalizeDomainTag).filter(Boolean);
    const domainMatched =
      lesson.scope === 'domain' && lessonDomains.some((d) => effectiveDomains.has(d));

    const triggerTokens = tokenizeText(`${lesson.trigger_summary || ''} ${lesson.pattern_type || ''}`);
    const guidanceTokens = tokenizeText(lesson.lesson_guidance || '');

    let triggerHits = 0;
    let guidanceHits = 0;
    for (const token of queryTokens) {
      if (triggerTokens.has(token)) triggerHits += 1;
      else if (guidanceTokens.has(token)) guidanceHits += 1;
    }
    const totalHits = triggerHits + guidanceHits;

    // Gate 1: Domain-specific lessons require either a matching domain tag (with >=1 keyword hit)
    // or strong direct content overlap (>=3 keyword hits) when no domain matched.
    if (lesson.scope === 'domain') {
      if (effectiveDomains.size > 0 && !domainMatched) {
        return { lesson, score: -1 };
      }
      if (!domainMatched && totalHits < 3) {
        return { lesson, score: -1 };
      }
      if (domainMatched && totalHits < 1) {
        return { lesson, score: -1 };
      }
    } else {
      // Gate 2: General lessons require at least 2 meaningful keyword hits so unrelated/trivial
      // queries return [] instead of noise.
      if (totalHits < 2) {
        return { lesson, score: -1 };
      }
    }

    const domainBonus = domainMatched ? 1.2 : 0.4;
    const keywordScore = triggerHits * 2.0 + guidanceHits * 1.1;
    const qualityWeight = (Number(lesson.validation_score || 0) / 100) * 0.5;
    const score = domainBonus + keywordScore + qualityWeight;

    return { lesson, score };
  });

  return scored
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => ({
      id: entry.lesson.id,
      scope: entry.lesson.scope,
      patternType: entry.lesson.pattern_type,
      guidance: entry.lesson.lesson_guidance,
      example: entry.lesson.validated_example || null,
    }));
}

/**
 * The production knowledge library contains 90 active, validated lessons
 * (docs/knowledge_library/consolidated_lessons_v2.json). Loading fewer is a partial
 * library and must fail closed rather than silently degrading every conversation (D-06).
 */
export const EXPECTED_ACTIVE_LESSONS = 90;

/**
 * Full-library loader for Gemini Interactions.
 * Loads ALL active lessons without domain filtering or Top-K truncation so every
 * conversation receives the complete transferable reasoning library at start/recovery.
 * Preserves domain_tags as descriptive provenance metadata only.
 */
export async function loadFullKnowledgeLibrary({
  repository,
  expectedMinCount = EXPECTED_ACTIVE_LESSONS,
  libraryVersion = 'v2',
} = {}) {
  const loadedAt = new Date().toISOString();
  if (!repository) {
    return {
      enabled: false,
      lessons: [],
      libraryMetadata: { enabled: false, loadedCount: 0, libraryVersion, loadedAt },
    };
  }

  let enabled;
  try {
    enabled = await repository.getControlFlag('knowledge_retrieval_enabled');
  } catch (err) {
    const loadErr = new Error(`Failed to read knowledge retrieval control flag: ${err.message}`);
    loadErr.code = 'KNOWLEDGE_LOAD_FAILED';
    loadErr.statusCode = 503;
    throw loadErr;
  }

  if (!enabled) {
    return {
      enabled: false,
      lessons: [],
      libraryMetadata: { enabled: false, loadedCount: 0, libraryVersion, loadedAt },
    };
  }

  let activeLessons;
  try {
    activeLessons = await repository.listActiveLessons();
  } catch (err) {
    const loadErr = new Error(`Failed to load knowledge library: ${err.message}`);
    loadErr.code = 'KNOWLEDGE_LOAD_FAILED';
    loadErr.statusCode = 503;
    throw loadErr;
  }

  if (!Array.isArray(activeLessons) || activeLessons.length < expectedMinCount) {
    const countErr = new Error(
      `Knowledge library incomplete: expected at least ${expectedMinCount} active lessons, got ${
        Array.isArray(activeLessons) ? activeLessons.length : 0
      }.`
    );
    countErr.code = 'KNOWLEDGE_LIBRARY_INCOMPLETE';
    countErr.statusCode = 503;
    throw countErr;
  }

  const normalized = [...activeLessons]
    .sort((a, b) => {
      const scoreDiff = Number(b.validation_score || 0) - Number(a.validation_score || 0);
      if (scoreDiff !== 0) return scoreDiff;
      return String(a.id || '').localeCompare(String(b.id || ''));
    })
    .map((lesson) => {
      const meta = lesson.independent_validation || {};
      const guidance = lesson.lesson_guidance || meta.principle || '';
      if (!lesson.id || !guidance) {
        const corruptErr = new Error(
          `Knowledge lesson ${lesson.id || '<missing-id>'} is missing required fields.`
        );
        corruptErr.code = 'KNOWLEDGE_LIBRARY_INCOMPLETE';
        corruptErr.statusCode = 503;
        throw corruptErr;
      }

      return {
        id: meta.externalLessonId || lesson.id,
        dbId: lesson.id,
        scope: lesson.scope,
        domain_tags: Array.isArray(lesson.domain_tags) ? lesson.domain_tags : [],
        patternType: lesson.pattern_type,
        title: meta.title || lesson.pattern_type,
        principle: meta.principle || guidance,
        reasoning: meta.reasoning || undefined,
        recommended_action: meta.recommended_action || undefined,
        when_to_apply: Array.isArray(meta.when_to_apply) ? meta.when_to_apply : undefined,
        exceptions: Array.isArray(meta.exceptions) ? meta.exceptions : undefined,
        guidance,
        example: lesson.validated_example || null,
      };
    });

  return {
    enabled: true,
    lessons: normalized,
    libraryMetadata: {
      enabled: true,
      loadedCount: normalized.length,
      libraryVersion,
      loadedAt,
    },
  };
}
