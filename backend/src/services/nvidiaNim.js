import {
  buildGapRegistry,
  segmentClientAnswer,
  summarizeGapStatuses,
} from '../validators/interviewValidator.js';

const DEFAULT_BASE_URL = 'https://integrate.api.nvidia.com/v1';
const DEFAULT_MODEL = 'nvidia/nemotron-3.5-bolt-e4b';
const DEFAULT_TIMEOUT_MS = 30000;
const ANALYSIS_TIMEOUT_MS = 60000;

export const SYSTEM_PROMPT = `You are BriefReady, a requirements analyst that converts raw project requests into structured, strictly grounded JSON.

CRITICAL RULES:
1. Return ONLY valid JSON matching the exact schema below. Do not include markdown fences or extra text.
2. Do NOT generate IDs, timestamps, or owner fields.
3. Preserve evidence strictly:
   - Every item in findings.confirmed and findings.unclear MUST reference a verbatim clause from requestClauses using "sourceClauseIndex" (0-based index in requestClauses), OR provide an exact character-for-character substring "sourceQuote" of originalRequest.
   - Prefer "sourceClauseIndex" when originalRequest contains typos, extra spaces, or multiple clauses so you never accidentally alter a spelling.
   - Never treat intakeContext (budget, deadline, targetAudience, etc.) as confirmed requirements unless explicitly stated in originalRequest.
4. Separate findings cleanly:
   - confirmed: explicitly and unambiguously stated in originalRequest.
   - unclear: mentioned in originalRequest but ambiguous, underspecified, or open to interpretation (e.g., "5 off" without specifying % vs fixed amount).
   - missing: ONLY genuinely client-dependent business decisions not mentioned in originalRequest (do NOT list every minor implementation detail like hosting, CSS, or standard pages as missing). Do NOT invent assumptions as facts.
5. Plain-language communication:
   - Write clarificationQuestions, rationale, ambiguity, and reason in clear, plain, jargon-free language for a non-technical client.
6. Traceability in clarificationQuestions:
   - Each question MUST include "target":
     - { "kind": "unclear", "index": <0-based index in findings.unclear> }
     - OR { "kind": "missing", "index": <0-based index in findings.missing> }
     - OR { "kind": "context", "field": "<one of intakeContext keys>" }
   - If intakeContext.targetAudience is broad or underspecified (e.g., "everyone", "customers", "young people", "general public"), you MUST include a clarification question targeting { "kind": "context", "field": "targetAudience" } without inventing a narrower audience.
7. Grounded editableBrief:
   - ALWAYS include "editableBrief" with "title", "summary", and "deliverables".
   - title and summary MUST ONLY reflect findings.confirmed (do NOT invent features, deadlines, budgets, or responsibilities from unclear, missing, or intakeContext).
   - If findings.confirmed is empty, deliverables MUST be [] and summary must state that no confirmed requirements were found yet.
   - Each deliverable MUST include "sourceConfirmedIndex" (0-based index in findings.confirmed).
8. Keep findings.missing and clarificationQuestions focused and concise (at most 6 high-impact items each) so the JSON response is complete.

REQUIRED JSON SHAPE:
{
  "findings": {
    "confirmed": [{ "statement": "...", "sourceClauseIndex": 0 }],
    "unclear": [{ "statement": "...", "ambiguity": "...", "sourceClauseIndex": 1 }],
    "missing": [{ "topic": "...", "reason": "..." }]
  },
  "clarificationQuestions": [
    {
      "priority": "high" | "medium" | "low",
      "question": "...",
      "rationale": "...",
      "target": { "kind": "unclear" | "missing", "index": 0 } | { "kind": "context", "field": "targetAudience" }
    }
  ],
  "editableBrief": {
    "title": "...",
    "summary": "...",
    "deliverables": [{ "title": "...", "sourceConfirmedIndex": 0, "notes": "" }]
  }
}`;

const CLARIFICATION_SYSTEM_PROMPT = `You are BriefReady, a requirements analyst processing client answers to clarification questions.

CRITICAL RULES:
1. Return ONLY valid JSON matching the exact schema below. Do not include markdown fences or extra text.
2. Do NOT generate IDs or timestamps.
3. Clarified facts (clarifiedFacts):
   - Extract concrete facts from newAnswers ONLY. Each fact MUST reference "answerIndex" (0-based index in newAnswers).
   - Classify each fact's status as "confirmed" ONLY if the client's answer clearly and unambiguously establishes it.
   - Classify as "unclear" (with an "ambiguity" explanation) if the answer is vague, partial, or still open to interpretation. Never treat a vague answer as confirmation.
4. Adaptive follow-up questions (followUpQuestions):
   - Generate follow-up questions ONLY when material gaps remain in scope, deliverables, audience, responsibilities, or deadlines.
   - Return [] if the available information is sufficient.
   - NEVER repeat any question already in clarificationQuestions or existingFollowUpQuestions.
   - Write in plain, client-friendly language and reference "basedOnAnswerIndex" (0-based index in newAnswers).
5. Grounded updatedBrief:
   - title and summary may reflect ONLY original findings.confirmed plus confirmed clarified facts (existing and newly confirmed).
   - Do NOT invent details, deadlines, budgets, or requirements.
   - "newDeliverables" may ONLY reference newly confirmed clarified facts ("sourceClarifiedFactIndex" pointing to a fact with status "confirmed").

REQUIRED JSON SHAPE:
{
  "clarifiedFacts": [
    { "answerIndex": 0, "statement": "...", "status": "confirmed" | "unclear", "ambiguity": "required when unclear" }
  ],
  "followUpQuestions": [
    { "priority": "high" | "medium" | "low", "question": "...", "rationale": "...", "basedOnAnswerIndex": 0 }
  ],
  "updatedBrief": {
    "title": "...",
    "summary": "...",
    "newDeliverables": [{ "title": "...", "sourceClarifiedFactIndex": 0, "notes": "" }]
  }
}`;

export async function callNvidiaNimJson({
  systemPrompt,
  userPayload,
  defaultTimeoutMs = DEFAULT_TIMEOUT_MS,
  maxTokens = 2500,
}) {
  const apiKey = process.env.NVIDIA_NIM_API_KEY;
  if (!apiKey || apiKey.startsWith('your_')) {
    const err = new Error('NVIDIA NIM API key is not configured on the server.');
    err.code = 'AI_NOT_CONFIGURED';
    err.statusCode = 503;
    throw err;
  }

  const baseUrl = (process.env.NVIDIA_NIM_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, '');
  const model = process.env.NVIDIA_NIM_MODEL || DEFAULT_MODEL;
  const timeoutMs = Number(process.env.NVIDIA_NIM_TIMEOUT_MS || defaultTimeoutMs);

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        temperature: 0.1,
        max_tokens: maxTokens,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: JSON.stringify(userPayload) },
        ],
      }),
      signal: controller.signal,
    });

    if (!response.ok) {
      const err = new Error(`NVIDIA NIM upstream error (HTTP ${response.status}).`);
      err.code = 'AI_UPSTREAM_ERROR';
      err.statusCode = 502;
      throw err;
    }

    const data = await response.json();
    const content = data?.choices?.[0]?.message?.content;
    if (typeof content !== 'string' || !content.trim()) {
      const err = new Error('NVIDIA NIM returned an empty completion.');
      err.code = 'AI_EMPTY_RESPONSE';
      err.statusCode = 502;
      throw err;
    }

    return content;
  } catch (error) {
    if (error.name === 'AbortError') {
      const err = new Error(`NVIDIA NIM request timed out after ${timeoutMs}ms.`);
      err.code = 'AI_TIMEOUT';
      err.statusCode = 504;
      throw err;
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

export const INTERVIEW_START_PROMPT = `You are BriefReady's AI Project Partner having a warm, natural conversation with a client about their project.

RULES:
1. Return ONLY valid JSON matching the exact schema below. Do not include markdown fences or extra text.
2. Ask ONE thoughtful, everyday question—never sound like a technical specification form or an agency checklist.
3. Focus on the most important open question from findings.unclear, findings.missing, or broad intakeContext (such as a vague targetAudience).
4. Use conversational, human phrasing (avoid terms like "acceptance criteria", "authentication flow", "data retention", or "deliverables"). In plainExplanation, briefly share why this helps shape their project.

REQUIRED JSON SHAPE:
{
  "question": "...",
  "plainExplanation": "...",
  "priority": "high" | "medium" | "low",
  "targetSummary": "short 2-5 word topic label"
}`;

export const INTERVIEW_TURN_PROMPT = `You are BriefReady's AI Project Partner having a natural, thoughtful conversation with a client—one question at a time.
The client should feel like they are explaining their project to someone who genuinely understands what they mean and asks sensible follow-up questions, never like they are filling out a technical specification sheet.

RULES:
1. Return ONLY valid JSON matching the exact schema below. Do not include markdown fences or extra text.
2. Evaluate the client's latest answer honestly:
   - "clear": directly and unambiguously answers the question.
   - "vague": too broad or non-specific to act on.
   - "contradictory": conflicts with originalRequest or earlier answers.
   - "incomplete": answers only part of the question, OR skips the asked question while providing concrete details on other project requirements.
3. Extract facts ONLY from what the client's latest answer explicitly states:
   - Extract EACH distinct requirement or preference in the answer as its own item in extractedFacts (do not merge separate requirements like features and dates into one fact).
   - EVERY extracted fact MUST include "evidenceClauseIndex" (the 0-based index from answerClauses that directly supports the fact). Omit "evidenceQuote" when using "evidenceClauseIndex" so you never accidentally alter typos or spacing.
   - status "confirmed" ONLY when answerAssessment is "clear" or "incomplete" AND the fact is unambiguously stated.
   - Ambiguous numbers/pricing/policies (e.g., "5 off the original" without specifying % vs fixed amount, or "lifetime updates" without scope) MUST be status "unclear" with an "ambiguity" explanation — NEVER interpret them as confirmed percentages or commitments.
   - If answerAssessment is "vague" or "contradictory", all extracted facts MUST have status "unclear" with an "ambiguity" explanation (omit ambiguity when status is "confirmed").
   - NEVER invent requirements or treat vague/subjective preferences as confirmed.
4. Act as an experienced Business Analyst — minimize unresolved clutter:
   - Do NOT classify ordinary implementation details (initial sitemap/pages, lightweight 3D rendering stack, standard maintenance draft) as unresolved client questions. Instead, propose sensible defaults in "aiRecommendations" with a clear "rationale" and status "awaiting_freelancer_decision" (or "ai_resolved" for standard technical defaults).
   - When the client says "I don't know" or "up to you", help them decide by recommending a practical approach in "aiRecommendations" (or explaining options in your next question if a business choice is needed).
   - Always check whether **budget**, **target deadline/timeline**, and all important gaps from **findings.missing**, **findings.unclear**, and **clarificationQuestions** (high, medium, and context-targeted audience questions) are already resolved or explicitly declined before wrapping up. If any remain open, ask about them in plain, friendly language before setting "complete".
   - "ask_next": ONLY when a genuinely client-dependent business decision, preference, budget, timeline, or open finding/clarification question cannot reasonably be inferred. Ask ONE plain-language question that has NOT been asked or answered already, prioritizing high-impact unresolved requirements without forcing unnecessary filler questions. NEVER repeat any question from turns or currentQuestion. Consolidate related uncertainties into a single clear question.
   - Finish as soon as satisfied (e.g., 5 questions is fine if everything is clear — do not stretch with filler questions), BUT before setting "complete", you MUST ask ONE final wrap-up question (if not already asked in turns) inviting the client to share anything else they still want to add (e.g., "Before we wrap up, is there anything else about your project, budget, timeline, or expectations you'd like to share?").
   - "complete": ONLY after the client has answered that final wrap-up question (or confirmed they have nothing else to add) and no material gaps remain. Set nextQuestion to null.
5. Structured gap evaluation (authoritative):
   - You are given gapRegistry: backend-owned gaps with exact gapId, topic and description. NEVER invent or alter gapIds.
   - For EVERY gap in gapRegistry, output exactly one entry in gapEvaluations.
   - "resolved": ONLY when THIS answer directly settles the gap. Cite supportingFactIndices pointing to extractedFacts entries whose final guidance is status "confirmed", plus verbatim evidenceClauseIndices and/or evidenceQuote from THIS answer. Never reuse the same fact to resolve two different gaps.
   - "declined": ONLY when the client explicitly refuses the requirement in this answer (e.g. "no", "not needed", "don't need it"). Never infer a decline from a related word appearing in the answer.
   - "deferred": ONLY when the client postpones the decision ("later", "next phase", "not now"). A deferred gap stays open; it is NOT a decline.
   - "unresolved": use whenever the gap is not clearly settled, declined or deferred, or the evidence is insufficient.
   - Decide from meaning, not keyword overlap. A related word alone must never resolve or decline a gap.
6. Keep originalRequest and intakeContext separate from client-confirmed facts.
7. In reportSummary:
   - "stillUnresolved": ONLY genuinely unresolved client/commercial blockers (concise, non-duplicate; remove any item already answered in turns).
   - "unresolvedItems": prioritized list of remaining items with { "topic", "status": "critical_blocker" | "awaiting_client_clarification", "impact": "high" | "medium" | "low" }. Do NOT mark minor design/tech choices as "critical_blocker".
   - "aiRecommendations": practical BA recommendations for incomplete/implementation details with { "category", "recommendation", "rationale", "impact": "high" | "medium" | "low", "status": "ai_resolved" | "awaiting_freelancer_decision", "basedOn" }. Clearly AI-proposed, never client-confirmed.
   - "suggestedDeliverables": ONLY new functional product deliverables explicitly confirmed in extractedFacts (with "sourceConfirmedFactIndex" pointing to a "confirmed" fact in extractedFacts). Do NOT repeat deliverables already implied in earlier turns. If answerAssessment is "vague" or "contradictory", or there are no newly confirmed functional facts, "suggestedDeliverables" MUST be []. Do NOT put deadlines, milestones, or general preferences as deliverables.

REQUIRED JSON SHAPE:
{
  "extractedFacts": [
    { "statement": "...", "evidenceClauseIndex": 0, "status": "confirmed" | "unclear", "ambiguity": "required when unclear" }
  ],
  "answerAssessment": "clear" | "vague" | "contradictory" | "incomplete",
  "assessmentNote": "...",
  "decision": "ask_next" | "complete",
  "gapEvaluations": [
    { "gapId": "<exact id from gapRegistry>", "status": "resolved" | "declined" | "deferred" | "unresolved", "evidenceClauseIndices": [0], "evidenceQuote": "optional exact substring of the answer", "supportingFactIndices": [0], "reasoning": "..." }
  ],
  "nextQuestion": null | {
    "question": "...",
    "plainExplanation": "...",
    "priority": "high" | "medium" | "low",
    "targetSummary": "..."
  },
  "reportSummary": {
    "stillUnresolved": ["..."],
    "unresolvedItems": [{ "topic": "...", "status": "awaiting_client_clarification", "impact": "medium" }],
    "aiRecommendations": [{ "category": "Architecture", "recommendation": "...", "rationale": "...", "impact": "medium", "status": "awaiting_freelancer_decision", "basedOn": "..." }],
    "suggestedTitle": "...",
    "suggestedSummary": "...",
    "suggestedDeliverables": [{ "title": "...", "sourceConfirmedFactIndex": 0, "notes": "" }]
  }
}`;

/**
 * Generates the single opening interview question for a brief.
 */
export async function startInterviewQuestion({
  originalRequest,
  intakeContext,
  findings,
  clarificationQuestions = [],
}) {
  const cleanContext = Object.fromEntries(
    Object.entries(intakeContext || {}).filter(([, v]) => v !== null && v !== undefined && v !== '')
  );
  return callNvidiaNimJson({
    systemPrompt: INTERVIEW_START_PROMPT,
    userPayload: {
      originalRequest,
      intakeContext: cleanContext,
      findings,
      clarificationQuestions,
      gapRegistry: buildGapRegistry({ findings, clarificationQuestions }),
    },
    defaultTimeoutMs: ANALYSIS_TIMEOUT_MS,
  });
}

/**
 * Evaluates a client's answer and dynamically decides the next question or completion.
 */
export async function evaluateInterviewTurn({
  originalRequest,
  intakeContext,
  findings,
  turns,
  currentQuestion,
  answer,
  clarificationQuestions = [],
}) {
  const answerClauses = segmentClientAnswer(answer);
  const cleanContext = Object.fromEntries(
    Object.entries(intakeContext || {}).filter(([, v]) => v !== null && v !== undefined && v !== '')
  );
  const gapRegistry = buildGapRegistry({ findings, clarificationQuestions });
  // M-04: provider parity with Gemini — NIM receives the authoritative previous gap
  // statuses too, so a gap already settled (or declined) is never re-litigated blindly.
  const previousGapStatuses = summarizeGapStatuses({
    gapRegistry,
    turns: turns || [],
  }).map((g) => ({ gapId: g.gapId, status: g.status }));
  return callNvidiaNimJson({
    systemPrompt: INTERVIEW_TURN_PROMPT,
    userPayload: {
      originalRequest,
      intakeContext: cleanContext,
      findings,
      turns,
      currentQuestion,
      answer,
      answerClauses,
      gapRegistry,
      previousGapStatuses,
    },
    defaultTimeoutMs: ANALYSIS_TIMEOUT_MS,
  });
}

/**
 * Calls the NVIDIA NIM chat completions API to analyze a project request.
 */
export async function analyzeProjectRequest({ originalRequest, intakeContext }) {
  const requestClauses = segmentClientAnswer(originalRequest);
  const cleanContext = Object.fromEntries(
    Object.entries(intakeContext || {}).filter(([, v]) => v !== null && v !== undefined && v !== '')
  );
  return callNvidiaNimJson({
    systemPrompt: SYSTEM_PROMPT,
    userPayload: { originalRequest, requestClauses, intakeContext: cleanContext },
    defaultTimeoutMs: ANALYSIS_TIMEOUT_MS,
    maxTokens: 4096,
  });
}

/**
 * Calls the NVIDIA NIM chat completions API to extract clarified facts,
 * adaptive follow-up questions, and grounded brief updates from client answers.
 */
export async function processClarificationAnswers({
  originalRequest,
  intakeContext,
  findings,
  clarificationQuestions,
  existingFollowUpQuestions,
  existingClarifiedFacts,
  newAnswers,
}) {
  return callNvidiaNimJson({
    systemPrompt: CLARIFICATION_SYSTEM_PROMPT,
    userPayload: {
      originalRequest,
      intakeContext,
      findings,
      clarificationQuestions,
      existingFollowUpQuestions,
      existingClarifiedFacts,
      newAnswers,
    },
  });
}
