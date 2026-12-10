// Explicit, configurable vague-term rules.
//
// These rules only flag subjective wording that changes what gets built. Each
// detection keeps the exact sentence as evidence, explains why the phrase is
// unresolved, and proposes a question for the client. Nothing here turns a
// subjective word into a requirement; the finding and question are added next
// to the AI analysis and stay open until the client clarifies.
//
// To add a term, append a rule. `ignorePhrases` suppresses domain phrases that
// are not subjective (for example "simple interest"), and `resolvedBy`
// suppresses occurrences that already contain the missing detail.

export const MAX_VAGUE_TERM_DETECTIONS = 4;

export const VAGUE_TERM_RULES = [
  {
    id: "modern-aesthetic",
    term: "modern",
    pattern: /\bmodern\b/i,
    priority: "medium",
    category: "design",
    statement: 'The word "modern" is used without a defined meaning.',
    why: '"Modern" can describe a visual style, current technology, a redesign, or simply "not old". Without a reference, any implementation could be judged wrong.',
    question:
      'What does "modern" mean here — a specific visual style, a current technology stack, or a redesign of an existing interface?',
    rationale:
      "The phrase is subjective until the client names the reference, style or technology they expect.",
    ignorePhrases: [
      "modern art",
      "modern history",
      "modern languages",
      "modern dance",
      "modern family",
    ],
  },
  {
    id: "simple-scope",
    term: "simple",
    pattern: /\bsimple\b/i,
    priority: "high",
    category: "scope",
    statement: 'The word "simple" is used without a defined scope.',
    why: '"Simple" hides scope decisions: a single form and a multi-step workflow can both be called simple. It cannot be priced or accepted without naming the screens, roles and edge cases included.',
    question:
      'What should the "simple" version include and exclude — which screens, user roles and edge cases are in scope?',
    rationale:
      '"Simple" is a judgement, not a scope boundary, so the included and excluded work must be stated explicitly.',
    ignorePhrases: [
      "simple interest",
      "simple syrup",
      "simple majority",
      "simple mail transfer",
      "simple linear regression",
    ],
  },
  {
    id: "asap-timeline",
    term: "ASAP",
    pattern: /\basap\b/i,
    priority: "high",
    category: "timeline",
    statement: 'The timeline is expressed only as "ASAP".',
    why: '"ASAP" communicates urgency but not a delivery date, milestone or review window, so the schedule and price cannot be agreed.',
    question:
      'What is the actual delivery date or milestone, and what does "ASAP" mean in weeks?',
    rationale:
      "A concrete date or milestone is required before the schedule, review time and scope can be planned.",
    ignorePhrases: [],
    // Already carries a date or an explicit duration: no clarification needed.
    resolvedBy:
      /\b(?:by|before|on|due)\s+(?:\d{1,2}(?:st|nd|rd|th)?\s+\w+|\w+\s+\d{1,2}|\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)\b|\bwithin\s+\d+\s+(?:days?|weeks?|months?)\b/i,
  },
];

function splitIntoSentences(text) {
  const matches = text.match(/[^.!?\n]+[.!?]*/g);
  if (!matches) return [];
  return matches.map((sentence) => sentence.trim()).filter(Boolean);
}

/**
 * Returns at most `maxDetections` vague-term detections, one per rule and one
 * per request. `existingText` (existing findings and questions) suppresses a
 * rule when the analysis already raised the same term, so a word is never
 * flagged twice or in every sentence it appears in.
 */
export function detectVagueTerms(
  text,
  { existingText = "", maxDetections = MAX_VAGUE_TERM_DETECTIONS } = {},
) {
  if (typeof text !== "string" || !text.trim()) return [];

  const normalizedExisting = String(existingText).toLowerCase();
  const sentences = splitIntoSentences(text);
  const detections = [];

  for (const rule of VAGUE_TERM_RULES) {
    if (detections.length >= maxDetections) break;

    if (
      normalizedExisting &&
      normalizedExisting.includes(rule.term.toLowerCase())
    ) {
      continue;
    }

    for (const sentence of sentences) {
      const lower = sentence.toLowerCase();
      if (rule.ignorePhrases?.some((phrase) => lower.includes(phrase))) {
        continue;
      }
      if (rule.resolvedBy && rule.resolvedBy.test(sentence)) {
        continue;
      }
      if (!rule.pattern.test(sentence)) {
        continue;
      }

      detections.push({
        ruleId: rule.id,
        term: rule.term,
        category: rule.category,
        priority: rule.priority,
        statement: rule.statement,
        why: rule.why,
        question: rule.question,
        rationale: rule.rationale,
        // The full sentence is preserved verbatim as the evidence quote.
        sourceQuote: sentence.slice(0, 500),
      });
      break;
    }
  }

  return detections;
}
