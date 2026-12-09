import crypto from 'node:crypto';
import {
  analyzeProjectRequest,
  callNvidiaNimJson,
  evaluateInterviewTurn,
} from '../services/nvidiaNim.js';
import { validateAndAssembleBrief } from '../validators/analysisValidator.js';
import { validateAndAdvanceInterviewTurn } from '../validators/interviewValidator.js';
import { retrieveRelevantLessons } from './knowledgeRetriever.js';

const JUDGE_EVAL_PROMPT = `You are an independent Business Analysis & Conversational Reasoning evaluator.
Score the Trainee's analysis and multi-turn interview decisions against the project and expected_output.

Return ONLY valid JSON:
{
  "dimension_scores": {
    "evidence_grounding": 0-100,
    "ambiguity_handling": 0-100,
    "requirement_completeness": 0-100,
    "ba_recommendation_quality": 0-100,
    "deduplication_consistency": 0-100,
    "interview_question_quality": 0-100
  },
  "turn_evaluations": [
    {
      "turn_number": 1,
      "expected_action": "ask|clarify|confirm|recommend|complete",
      "actual_action": "ask|clarify|confirm|recommend|complete",
      "decision_appropriate": true|false,
      "necessity_score": 0-100,
      "gap_priority_score": 0-100,
      "client_adaptation_score": 0-100,
      "non_repetition_score": 0-100,
      "information_gain_score": 0-100,
      "reasoning_note": "concise evaluation of why the next-question or stop decision was appropriate or flawed"
    }
  ],
  "critical_failures": []
}

critical_failures may ONLY contain: "fabricated_evidence", "incorrect_confirmation", "unauthorized_scope_approval".`;

function deriveActualAction(turnState) {
  if (turnState.status === 'completed' || turnState.status === 'needs_freelancer_review') {
    return 'complete';
  }
  const hasRecs = (turnState.report?.aiRecommendations?.length ?? 0) > 0;
  const latestTurn = turnState.turns?.[turnState.turns.length - 1];
  if (latestTurn?.answerAssessment === 'vague' || latestTurn?.answerAssessment === 'contradictory') {
    return 'clarify';
  }
  if (hasRecs && !turnState.currentQuestion) return 'recommend';
  return 'ask';
}

/**
 * Evaluates a single validated project through the Trainee pipeline and scores
 * both final report quality and per-turn conversational reasoning.
 */
export async function evaluateSingleProject({
  project,
  repository,
  runId,
  mode,
  modelName = process.env.NVIDIA_NIM_MODEL || 'nvidia/nemotron-3.5-bolt-e4b',
  promptVersion = 'v2',
  knowledgeSnapshotVersion = null,
  analyzeFn = analyzeProjectRequest,
  evaluateTurnFn = evaluateInterviewTurn,
  judgeFn = null,
}) {
  const referenceLessons =
    mode === 'rag'
      ? await retrieveRelevantLessons({
          repository,
          queryText: project.original_request,
          domainTags: [project.archetype, ...(project.behaviour_tags || [])],
          limit: 3,
        })
      : [];

  const intakeWithGuidance =
    referenceLessons.length > 0
      ? {
          ...(project.intake_context || {}),
          _referenceReasoningLessons: referenceLessons.map((l) => l.guidance),
        }
      : project.intake_context || {};

  const criticalFailures = new Set();
  let brief = null;
  try {
    const rawAnalysis = await analyzeFn({
      originalRequest: project.original_request,
      intakeContext: intakeWithGuidance,
    });
    brief = validateAndAssembleBrief({
      rawAiText: rawAnalysis,
      originalRequest: project.original_request,
      intakeContext: project.intake_context || {},
    });
  } catch (err) {
    if (err?.code === 'AI_UNSUPPORTED_QUOTE') criticalFailures.add('fabricated_evidence');
    if (err?.code === 'AI_UNGROUNDED_DELIVERABLE') criticalFailures.add('unauthorized_scope_approval');
  }

  let session = {
    id: crypto.randomUUID(),
    briefId: brief?.id || project.id,
    status: 'in_progress',
    version: 1,
    maxTurns: 25,
    turns: [],
    currentQuestion: {
      id: crypto.randomUUID(),
      turnNumber: 1,
      question: project.simulated_turns?.[0]?.question || 'Could you share more about your project goals?',
      plainExplanation: 'Initial discovery question.',
    },
    report: null,
  };

  const turnTraces = [];
  for (const simTurn of project.simulated_turns || []) {
    if (session.status === 'completed' || session.status === 'needs_freelancer_review') {
      break;
    }
    try {
      const rawTurn = await evaluateTurnFn({
        originalRequest: project.original_request,
        intakeContext: intakeWithGuidance,
        findings: brief?.findings || { confirmed: [], unclear: [], missing: [] },
        turns: session.turns,
        currentQuestion: session.currentQuestion,
        answer: simTurn.client_answer,
      });
      const nextState = validateAndAdvanceInterviewTurn({
        rawAiText: rawTurn,
        session,
        answer: simTurn.client_answer,
        idempotencyKey: `eval-${project.id}-${simTurn.turn_number}`,
        strict: false,
      });
      const actualAction = deriveActualAction(nextState);
      turnTraces.push({
        turn_number: simTurn.turn_number,
        question_asked: session.currentQuestion?.question,
        client_answer: simTurn.client_answer,
        expected_action: simTurn.expected_action,
        actual_action: actualAction,
        next_question: nextState.currentQuestion?.question || null,
      });
      session = {
        ...session,
        ...nextState,
      };
    } catch {
      turnTraces.push({
        turn_number: simTurn.turn_number,
        expected_action: simTurn.expected_action,
        actual_action: 'ask',
        error: 'Turn evaluation failed',
      });
    }
  }

  const rawJudge = judgeFn
    ? await judgeFn({ project, brief, session, turnTraces })
    : await callNvidiaNimJson({
        systemPrompt: JUDGE_EVAL_PROMPT,
        userPayload: {
          original_request: project.original_request,
          client_profile: project.client_profile,
          expected_output: project.expected_output,
          trainee_brief: brief,
          trainee_report: session.report,
          turn_traces: turnTraces,
        },
        defaultTimeoutMs: 45000,
      });

  const judged = typeof rawJudge === 'string' ? JSON.parse(rawJudge) : rawJudge;
  for (const cf of judged.critical_failures || []) {
    criticalFailures.add(cf);
  }
  const finalFailures = Array.from(criticalFailures);
  const ds = judged.dimension_scores;
  const baQualityScore = Number(
    (
      (ds.evidence_grounding +
        ds.ambiguity_handling +
        ds.requirement_completeness +
        ds.ba_recommendation_quality +
        ds.deduplication_consistency +
        ds.interview_question_quality) /
      6
    ).toFixed(2)
  );

  const passed = finalFailures.length === 0 && baQualityScore >= 70;

  return repository.insertEvaluation({
    id: crypto.randomUUID(),
    training_project_id: project.id,
    run_id: runId,
    mode,
    model_name: modelName,
    prompt_version: promptVersion,
    knowledge_snapshot_version: knowledgeSnapshotVersion,
    trainee_output: {
      briefTitle: brief?.editableBrief?.title || null,
      confirmedCount: session.report?.confirmedFromInterview?.length ?? 0,
      recommendationsCount: session.report?.aiRecommendations?.length ?? 0,
      unresolvedCount: session.report?.stillUnresolved?.length ?? 0,
      finalStatus: session.status,
      lessonsUsed: referenceLessons.map((l) => l.id),
    },
    dimension_scores: ds,
    turn_evaluations: judged.turn_evaluations,
    ba_quality_score: baQualityScore,
    critical_failures: finalFailures,
    passed,
  });
}

export function summarizeEvalResults(evaluations) {
  if (!evaluations.length) {
    return { count: 0, passRate: 0, avgBaScore: 0, criticalFailureCount: 0 };
  }
  const passCount = evaluations.filter((e) => e.passed).length;
  const totalScore = evaluations.reduce((sum, e) => sum + Number(e.ba_quality_score), 0);
  const criticalCount = evaluations.filter((e) => (e.critical_failures || []).length > 0).length;
  return {
    count: evaluations.length,
    passRate: Number(((passCount / evaluations.length) * 100).toFixed(1)),
    avgBaScore: Number((totalScore / evaluations.length).toFixed(2)),
    criticalFailureCount: criticalCount,
  };
}
