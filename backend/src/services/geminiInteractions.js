import { GoogleGenAI } from '@google/genai';
import {
  EXPECTED_ACTIVE_LESSONS,
  loadFullKnowledgeLibrary,
} from '../training/knowledgeRetriever.js';
import {
  buildGapRegistry,
  segmentClientAnswer,
  summarizeGapStatuses,
} from '../validators/interviewValidator.js';

const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

function getDefaultGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey.startsWith('your_')) {
    const err = new Error('GEMINI_API_KEY is not configured on the server.');
    err.code = 'AI_NOT_CONFIGURED';
    err.statusCode = 503;
    throw err;
  }
  return new GoogleGenAI({ apiKey });
}

function getGeminiModel() {
  return process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL;
}

/**
 * Classifies Gemini Interactions errors into genuine expiry/missing vs. transient outage.
 */
export function isInteractionExpiredError(err) {
  const status = err?.status ?? err?.statusCode;
  const code = String(err?.code || err?.error?.code || '').toLowerCase();
  const msg = String(err?.message || '').toLowerCase();
  if (status === 404 || status === 410) return true;
  if (code === 'not_found' || code === 'expired') return true;
  if (msg.includes('not found') || msg.includes('expired') || msg.includes('does not exist')) {
    return true;
  }
  return false;
}

/**
 * Builds the read-only Developer-to-Client handover context + shared knowledge lessons.
 * Explicitly separates original requirements, developer context, approved brief,
 * unapproved AI suggestions, and shared reasoning lessons.
 */
export function buildDeveloperToClientHandover(
  briefContext,
  sharedLessons = [],
  libraryMetadata = null
) {
  const editable = briefContext.editableBrief || {};
  const findings = briefContext.findings || {};
  const intake = Object.fromEntries(
    Object.entries(briefContext.intakeContext || {}).filter(
      ([, v]) => v !== null && v !== undefined && v !== ''
    )
  );

  return {
    originalClientRequest: briefContext.originalRequest,
    gapTrackingVersion: 2,
    gapRegistry: buildGapRegistry({
      findings,
      clarificationQuestions: briefContext.clarificationQuestions || [],
    }),
    latestApprovedBrief: {
      title: editable.title || briefContext.projectTitle || 'Project Brief',
      summary: editable.summary || '',
      approvedDeliverables: editable.deliverables || [],
    },
    confirmedRequirements: {
      fromOriginalRequest: findings.confirmed || [],
      fromDeveloperClarifications: (briefContext.clarifiedFacts || []).filter(
        (f) => f.status === 'confirmed'
      ),
    },
    proposedUnapprovedSuggestions: editable.pendingSuggestions || null,
    unresolvedQuestionsAndMissingInfo: {
      unclearFromOriginalRequest: findings.unclear || [],
      missingFromOriginalRequest: findings.missing || [],
      highPriorityClarificationQuestions: (briefContext.clarificationQuestions || []).filter(
        (q) => q.priority === 'high'
      ),
      clarificationQuestions: [...(briefContext.clarificationQuestions || [])].sort((a, b) => {
        const rank = { high: 0, medium: 1, low: 2 };
        return (rank[a.priority] ?? 1) - (rank[b.priority] ?? 1);
      }),
    },
    intakeConstraints: intake,
    developerConversationContext: (briefContext.developerHistory || []).slice(-10),
    knowledgeLibraryUsageNote:
      'Use sharedReasoningLessons as transferable reasoning guidance only—never as mandatory rules or fixed scripts. domain_tags are descriptive metadata only.',
    libraryMetadata: libraryMetadata || {
      enabled: sharedLessons.length > 0,
      loadedCount: sharedLessons.length,
      libraryVersion: 'v2',
    },
    sharedReasoningLessons: sharedLessons.map((l) => ({
      id: l.id,
      scope: l.scope,
      domain_tags: l.domain_tags || [],
      patternType: l.patternType,
      title: l.title,
      principle: l.principle || l.guidance,
      reasoning: l.reasoning,
      recommended_action: l.recommended_action,
      when_to_apply: l.when_to_apply,
      exceptions: l.exceptions,
      guidance: l.guidance,
      example: l.example || null,
    })),
    lessonIds: sharedLessons.map((l) => l.id),
  };
}

function stripHeavyLibraryForStorage(handover) {
  if (!handover) return null;
  const { sharedReasoningLessons: _omitted, ...lean } = handover;
  return lean;
}

/**
 * Developer-side conversation: analyzes project request in its own Gemini interaction
 * (completely separate from any client interview interaction).
 */
export async function runDeveloperAnalysisWithGemini(
  { originalRequest, intakeContext, knowledgeRepository = null },
  { geminiClientProvider = getDefaultGeminiClient, systemPrompt } = {}
) {
  const ai = geminiClientProvider();
  const { lessons, libraryMetadata } = await loadFullKnowledgeLibrary({
    repository: knowledgeRepository,
    expectedMinCount: EXPECTED_ACTIVE_LESSONS,
  });

  const cleanContext = Object.fromEntries(
    Object.entries(intakeContext || {}).filter(([, v]) => v !== null && v !== undefined && v !== '')
  );

  const interaction = await ai.interactions.create({
    model: getGeminiModel(),
    store: true,
    input: JSON.stringify({
      role: 'developer_analysis',
      systemInstructions: systemPrompt,
      knowledgeLibraryUsageNote:
        'Use sharedReasoningLessons as transferable reasoning guidance only—never as mandatory rules or fixed scripts. domain_tags are descriptive metadata only.',
      libraryMetadata,
      sharedReasoningLessons: lessons.map((l) => ({
        id: l.id,
        scope: l.scope,
        domain_tags: l.domain_tags || [],
        patternType: l.patternType,
        title: l.title,
        principle: l.principle || l.guidance,
        reasoning: l.reasoning,
        recommended_action: l.recommended_action,
        when_to_apply: l.when_to_apply,
        exceptions: l.exceptions,
        guidance: l.guidance,
        example: l.example || null,
      })),
      originalRequest,
      requestClauses: segmentClientAnswer(originalRequest),
      intakeContext: cleanContext,
    }),
  });

  return {
    rawText: interaction.output_text,
    developerInteractionId: interaction.id,
    developerHistoryEntry: {
      role: 'developer_analysis',
      interactionId: interaction.id,
      timestamp: new Date().toISOString(),
      libraryMetadata,
      lessonsApplied: lessons.map((l) => l.id),
    },
  };
}

/**
 * Generates the opening client interview question using Gemini and the complete
 * shared knowledge library (stateless store:false so the persistent client conversation
 * is still created only when the client opens the interview link).
 */
export async function startInterviewWithGemini(
  {
    originalRequest,
    intakeContext,
    findings,
    clarificationQuestions = [],
    knowledgeRepository = null,
  },
  { geminiClientProvider = getDefaultGeminiClient, interviewStartPrompt = '' } = {}
) {
  const ai = geminiClientProvider();
  const { lessons, libraryMetadata } = await loadFullKnowledgeLibrary({
    repository: knowledgeRepository,
    expectedMinCount: EXPECTED_ACTIVE_LESSONS,
  });

  const cleanContext = Object.fromEntries(
    Object.entries(intakeContext || {}).filter(([, v]) => v !== null && v !== undefined && v !== '')
  );

  const interaction = await ai.interactions.create({
    model: getGeminiModel(),
    store: false,
    input: JSON.stringify({
      role: 'client_first_question',
      instructions: interviewStartPrompt,
      knowledgeLibraryUsageNote:
        'Use sharedReasoningLessons as transferable reasoning guidance only—never as mandatory rules or fixed scripts.',
      libraryMetadata,
      sharedReasoningLessons: lessons.map((l) => ({
        id: l.id,
        scope: l.scope,
        domain_tags: l.domain_tags || [],
        patternType: l.patternType,
        title: l.title,
        principle: l.principle || l.guidance,
        reasoning: l.reasoning,
        recommended_action: l.recommended_action,
        when_to_apply: l.when_to_apply,
        exceptions: l.exceptions,
        guidance: l.guidance,
        example: l.example || null,
      })),
      originalRequest,
      intakeContext: cleanContext,
      findings,
      clarificationQuestions,
      gapRegistry: buildGapRegistry({ findings, clarificationQuestions }),
    }),
  });

  return interaction.output_text;
}

/**
 * Creates the client's independent Gemini conversation ONLY when the interview link is opened.
 * Uses optimistic locking (session.version) so concurrent link opens do not create duplicate
 * initial conversations.
 */
export async function ensureClientInteractionOnOpen({
  session,
  briefContext,
  repository,
  knowledgeRepository = null,
  geminiClientProvider = getDefaultGeminiClient,
  interviewStartPrompt = '',
}) {
  if (session.clientInteractionId) {
    return session;
  }

  const ai = geminiClientProvider();
  const { lessons, libraryMetadata } = await loadFullKnowledgeLibrary({
    repository: knowledgeRepository,
    expectedMinCount: EXPECTED_ACTIVE_LESSONS,
  });

  const handover = buildDeveloperToClientHandover(briefContext, lessons, libraryMetadata);
  const storedHandover = stripHeavyLibraryForStorage(handover);
  const now = new Date().toISOString();

  const initPrompt = {
    role: 'client_interview_init',
    instructions:
      interviewStartPrompt ||
      'You are BriefReady AI interviewing the client. Use sharedReasoningLessons as reasoning guidance (never fixed scripts). Respect the distinction between confirmed requirements, unapproved suggestions, and unresolved decisions.',
    handoverContext: handover,
    openingQuestion: session.currentQuestion,
  };

  const interaction = await ai.interactions.create({
    model: getGeminiModel(),
    store: true,
    input: JSON.stringify(initPrompt),
  });

  const initialMessages = session.currentQuestion
    ? [
        {
          role: 'assistant',
          content: session.currentQuestion.question,
          turnNumber: session.currentQuestion.turnNumber ?? 1,
          timestamp: now,
        },
      ]
    : [];

  const updateRes = await repository.updateInterviewSession(session.id, session.version, {
    status: session.status,
    currentQuestion: session.currentQuestion,
    turns: session.turns ?? [],
    report: session.report ?? null,
    lastSubmission: session.lastSubmission ?? null,
    startedAt: session.startedAt ?? null,
    completedAt: session.completedAt ?? null,
    updatedAt: now,
    clientInteractionId: interaction.id,
    handoverContext: storedHandover,
    conversationMessages:
      session.conversationMessages?.length > 0 ? session.conversationMessages : initialMessages,
    interactionCreatedAt: now,
    interactionRecoveredCount: session.interactionRecoveredCount ?? 0,
  });

  if (updateRes.conflict || !updateRes.session) {
    // Another simultaneous open already initialized the client interaction; return the winner
    const latest =
      session.tokenHash && repository.getInterviewSessionByTokenHash
        ? await repository.getInterviewSessionByTokenHash(session.tokenHash)
        : null;
    return latest || session;
  }

  return updateRes.session;
}

/**
 * Checks if a stored Gemini interaction is still alive. If genuinely expired/missing,
 * reconstructs a replacement interaction from Supabase's persisted history without
 * losing or duplicating messages. Never triggers recovery on temporary outages.
 */
async function ensureActiveOrRecoveredInteraction({
  session,
  briefContext,
  knowledgeRepository = null,
  ai,
}) {
  if (session.clientInteractionId) {
    try {
      const existing = await ai.interactions.get(session.clientInteractionId);
      if (existing && existing.id) {
        return {
          interactionId: existing.id,
          recovered: false,
          handoverContext: session.handoverContext,
        };
      }
    } catch (err) {
      if (!isInteractionExpiredError(err)) {
        // Temporary network/API outage: do NOT replace the valid interaction ID
        const outage = new Error('Temporary Gemini service error while checking conversation.');
        outage.code = 'AI_UPSTREAM_ERROR';
        outage.statusCode = 502;
        throw outage;
      }
    }
  }

  // Genuine expiry or missing interaction -> reconstruct from Supabase authoritative state + full knowledge library
  const { lessons, libraryMetadata } = await loadFullKnowledgeLibrary({
    repository: knowledgeRepository,
    expectedMinCount: EXPECTED_ACTIVE_LESSONS,
  });

  const baseHandover =
    session.handoverContext || buildDeveloperToClientHandover(briefContext, lessons, libraryMetadata);
  // L-03: sessions created before gap tracking persisted a handover without a
  // gapRegistry (or with an empty one). Recovery must rebuild the authoritative
  // registry from the brief context so the model can still classify every gap.
  const recoveryGapRegistry = buildGapRegistry({
    findings: briefContext.findings,
    clarificationQuestions: briefContext.clarificationQuestions || [],
  });
  const handoverForRecovery = {
    ...baseHandover,
    gapTrackingVersion: 2,
    gapRegistry: recoveryGapRegistry,
    libraryMetadata,
    sharedReasoningLessons: lessons.map((l) => ({
      id: l.id,
      scope: l.scope,
      domain_tags: l.domain_tags || [],
      patternType: l.patternType,
      title: l.title,
      principle: l.principle || l.guidance,
      reasoning: l.reasoning,
      recommended_action: l.recommended_action,
      when_to_apply: l.when_to_apply,
      exceptions: l.exceptions,
      guidance: l.guidance,
      example: l.example || null,
    })),
    lessonIds: lessons.map((l) => l.id),
  };

  const recoveryPayload = {
    role: 'client_interview_recovery',
    note: 'Previous Gemini interaction expired. Continue seamlessly from persisted BriefReady state without repeating answered questions.',
    handoverContext: handoverForRecovery,
    persistedTurns: (session.turns || []).map((t) => ({
      turnNumber: t.turnNumber,
      question: t.question,
      answer: t.answer,
      answerAssessment: t.answerAssessment,
      gapEvaluations: t.gapEvaluations || [],
    })),
    gapRegistry: recoveryGapRegistry,
    previousGapStatuses: summarizeGapStatuses({
      gapRegistry: recoveryGapRegistry,
      turns: session.turns || [],
    }).map((g) => ({ gapId: g.gapId, status: g.status })),
    confirmedFromInterview: session.report?.confirmedFromInterview || [],
    stillUnresolved: session.report?.stillUnresolved || [],
    currentQuestion: session.currentQuestion,
  };

  const recoveredInteraction = await ai.interactions.create({
    model: getGeminiModel(),
    store: true,
    input: JSON.stringify(recoveryPayload),
  });

  return {
    interactionId: recoveredInteraction.id,
    recovered: true,
    handoverContext: stripHeavyLibraryForStorage(handoverForRecovery),
  };
}

/**
 * Continues the client's Gemini conversation using previous_interaction_id (without resending
 * the entire transcript on normal turns). Automatically recovers if the interaction expired.
 */
export async function continueClientInterviewWithGemini({
  session,
  briefContext,
  answer,
  turnPromptInstructions,
  knowledgeRepository = null,
  geminiClientProvider = getDefaultGeminiClient,
}) {
  const ai = geminiClientProvider();
  const { interactionId, recovered, handoverContext } =
    await ensureActiveOrRecoveredInteraction({
      session,
      briefContext,
      knowledgeRepository,
      ai,
    });

  // Subsequent turns rely on previous_interaction_id context retention and do NOT
  // resend the full library. The authoritative gap registry and prior statuses are
  // resent every turn so gap ids never have to be guessed.
  const gapRegistry = buildGapRegistry({
    findings: briefContext.findings,
    clarificationQuestions: briefContext.clarificationQuestions || [],
  });
  const previousGapStatuses = summarizeGapStatuses({
    gapRegistry,
    turns: session.turns || [],
  }).map((g) => ({ gapId: g.gapId, status: g.status }));

  const turnInput = {
    instructions: turnPromptInstructions,
    currentQuestion: session.currentQuestion,
    clientAnswer: answer,
    answerClauses: segmentClientAnswer(answer),
    gapRegistry,
    previousGapStatuses,
  };

  const nextInteraction = await ai.interactions.create({
    model: getGeminiModel(),
    store: true,
    previous_interaction_id: interactionId,
    input: JSON.stringify(turnInput),
  });

  return {
    rawAiText: nextInteraction.output_text,
    nextInteractionId: nextInteraction.id,
    recovered,
    updatedHandover: handoverContext,
  };
}
