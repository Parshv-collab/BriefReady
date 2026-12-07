const DEFAULT_BASE_URL = 'https://integrate.api.nvidia.com/v1';
const DEFAULT_MODEL = 'meta/llama-3.1-70b-instruct';
const DEFAULT_TIMEOUT_MS = 30000;

const SYSTEM_PROMPT = `You are BriefReady, a requirements analyst that converts raw project requests into structured, strictly grounded JSON.

CRITICAL RULES:
1. Return ONLY valid JSON matching the exact schema below. Do not include markdown fences or extra text.
2. Do NOT generate IDs, timestamps, or owner fields.
3. Preserve evidence strictly:
   - Every item in findings.confirmed and findings.unclear MUST include a "sourceQuote" that is an EXACT, verbatim, character-for-character substring of originalRequest (same casing and punctuation).
   - Never treat intakeContext (budget, deadline, targetAudience, etc.) as confirmed requirements unless explicitly stated in originalRequest.
4. Separate findings cleanly:
   - confirmed: explicitly and unambiguously stated in originalRequest.
   - unclear: mentioned in originalRequest but ambiguous, underspecified, or open to interpretation.
   - missing: important decisions/details not mentioned in originalRequest at all. Do NOT invent assumptions as facts.
5. Plain-language communication:
   - Write clarificationQuestions, rationale, ambiguity, and reason in clear, plain, jargon-free language for a non-technical client.
6. Traceability in clarificationQuestions:
   - Each question MUST include "target":
     - { "kind": "unclear", "index": <0-based index in findings.unclear> }
     - OR { "kind": "missing", "index": <0-based index in findings.missing> }
     - OR { "kind": "context", "field": "<one of intakeContext keys>" }
   - If intakeContext.targetAudience is broad or underspecified (e.g., "everyone", "customers", "young people", "general public"), you MUST include a clarification question targeting { "kind": "context", "field": "targetAudience" } without inventing a narrower audience.
7. Grounded editableBrief:
   - title and summary MUST ONLY reflect findings.confirmed (do NOT invent features, deadlines, budgets, or responsibilities from unclear, missing, or intakeContext).
   - If findings.confirmed is empty, deliverables MUST be [] and summary must state that no confirmed requirements were found yet.
   - Each deliverable MUST include "sourceConfirmedIndex" (0-based index in findings.confirmed).

REQUIRED JSON SHAPE:
{
  "findings": {
    "confirmed": [{ "statement": "...", "sourceQuote": "..." }],
    "unclear": [{ "statement": "...", "ambiguity": "...", "sourceQuote": "..." }],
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

async function callNvidiaNimJson({ systemPrompt, userPayload }) {
  const apiKey = process.env.NVIDIA_NIM_API_KEY;
  if (!apiKey || apiKey.startsWith('your_')) {
    const err = new Error('NVIDIA NIM API key is not configured on the server.');
    err.code = 'AI_NOT_CONFIGURED';
    err.statusCode = 503;
    throw err;
  }

  const baseUrl = (process.env.NVIDIA_NIM_BASE_URL || DEFAULT_BASE_URL).replace(/\/+$/, '');
  const model = process.env.NVIDIA_NIM_MODEL || DEFAULT_MODEL;
  const timeoutMs = Number(process.env.NVIDIA_NIM_TIMEOUT_MS || DEFAULT_TIMEOUT_MS);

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
        max_tokens: 2500,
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

/**
 * Calls the NVIDIA NIM chat completions API to analyze a project request.
 */
export async function analyzeProjectRequest({ originalRequest, intakeContext }) {
  return callNvidiaNimJson({
    systemPrompt: SYSTEM_PROMPT,
    userPayload: { originalRequest, intakeContext },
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
