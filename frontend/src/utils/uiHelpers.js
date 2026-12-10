// Pure, testable UI logic shared by several components. Keeping these rules
// here (rather than inline in JSX) makes the audit regressions verifiable with
// plain node:test without a browser or a DOM testing dependency.

const OPEN_SESSION_STATUSES = new Set(["pending", "in_progress"]);

export function isSessionOpen(session, now = Date.now()) {
  if (!session || !OPEN_SESSION_STATUSES.has(session.status)) return false;
  if (!session.expiresAt) return true;
  const expiry = new Date(session.expiresAt).getTime();
  if (Number.isNaN(expiry)) return true;
  return expiry > now;
}

/**
 * F-04: a cached raw link may only be shown while the current session is
 * actually open (pending/in_progress) and not expired. Closed/revoked/expired
 * sessions must not keep exposing a dead link.
 */
export function resolveDisplayedInterviewUrl({
  savedUrl,
  session,
  now = Date.now(),
}) {
  if (!savedUrl) return null;
  if (!isSessionOpen(session, now)) return null;
  return savedUrl;
}

/** F-01: a reuse response (`{ session }`) carries no URL; keep the cached one. */
export function resolveInterviewUrlFromResponse(response, fallbackUrl = null) {
  if (
    response &&
    typeof response.interviewUrl === "string" &&
    response.interviewUrl
  ) {
    return response.interviewUrl;
  }
  return fallbackUrl ?? null;
}

/** F-02: distinguish a genuinely reused session from a newly issued link. */
export function getInterviewResponseNotice(response) {
  if (
    response &&
    typeof response.interviewUrl === "string" &&
    response.interviewUrl
  ) {
    return "New interview link generated.";
  }
  return "Existing interview session reused. The previous link remains active.";
}

/**
 * F-13: never fabricate a rejection reason for a legacy inconsistent row.
 * Returns an empty reason plus a warning flag so the UI can ask the freelancer
 * to repair the record instead of silently persisting invented data.
 */
export function getOutcomeFormState(project) {
  const isRejected = project?.outcomeStatus === "rejected";
  return {
    status: isRejected ? "rejected" : "converted",
    rejectionReason: project?.rejectionReason || "",
    rejectionNote: project?.rejectionNote || "",
    missingRejectionReason: isRejected && !project?.rejectionReason,
  };
}

/** F-14: classify an outcome-save failure for the correct UI affordance. */
export function getOutcomeErrorMessage(error) {
  if (!error) return null;
  if (error.status === 409) {
    return "This project was updated elsewhere. Reload the latest version before saving the outcome.";
  }
  return error.message || "The outcome could not be saved. Please try again.";
}

/** U-01: explain the 10–8,000 character rule instead of a silently disabled button. */
export function getIntakeLengthHint(rawValue) {
  const value = typeof rawValue === "string" ? rawValue : "";
  const trimmedLength = value.trim().length;
  if (trimmedLength < 10) {
    const remaining = 10 - trimmedLength;
    return `At least 10 characters are required (${remaining} more).`;
  }
  if (value.length > 8000) {
    return `Too long by ${value.length - 8000} character${value.length - 8000 === 1 ? "" : "s"}.`;
  }
  return null;
}

/** U-06: tell the client how much of the interview remains. */
export function formatInterviewStep(turnNumber, maxTurns) {
  const turn = Number.isFinite(turnNumber) ? turnNumber : 0;
  const max = Number.isFinite(maxTurns) ? maxTurns : 0;
  if (max > 0) return `Step ${turn} of ${max}`;
  return `Step ${turn}`;
}

/** U-14: destructive intent must be visible on the first click. */
export function getRegenerateButtonLabel({
  armed = false,
  isGenerating = false,
} = {}) {
  if (isGenerating) return armed ? "Regenerating..." : "Generating...";
  return armed
    ? "Confirm Regenerate"
    : "Regenerate Link (revokes current link)";
}

/** U-13: clipboard failures must be reported, not swallowed. */
export async function copyTextToClipboard(clipboardLike, text) {
  try {
    if (!clipboardLike || typeof clipboardLike.writeText !== "function") {
      throw new Error("Clipboard unavailable");
    }
    await clipboardLike.writeText(text);
    return { ok: true, error: null };
  } catch {
    return {
      ok: false,
      error: "Could not copy the link. Select the link and copy it manually.",
    };
  }
}

/**
 * Surfaces the projects that actually need the freelancer next. Only states
 * with a concrete action qualify, so this is never a decorative "activity"
 * widget: expired links, interviews awaiting review, and briefs ready to read.
 */
export function getAttentionItems(projects, limit = 3) {
  const items = [];
  for (const project of projects ?? []) {
    if (project.pipelineStatus === "needs_attention") {
      items.push({
        project,
        priority: 0,
        reason:
          project.interviewStatus === "needs_freelancer_review"
            ? "Interview finished with open decisions"
            : "Client link expired before completion",
        action: "Review",
      });
    } else if (project.pipelineStatus === "brief_ready") {
      items.push({
        project,
        priority: 1,
        reason: project.briefReviewedAt
          ? "Interview complete — brief already reviewed"
          : "Client interview complete — brief ready to review",
        action: "Review brief",
      });
    }
  }

  return items
    .sort((a, b) => {
      if (a.priority !== b.priority) return a.priority - b.priority;
      return (
        new Date(b.project.lastActivityAt ?? 0).getTime() -
        new Date(a.project.lastActivityAt ?? 0).getTime()
      );
    })
    .slice(0, Math.max(0, limit));
}

/**
 * Builds the clarification queue from both analysis questions and adaptive
 * follow-ups. Answers are matched by questionId, so only questions without a
 * persisted answer are presented as open.
 */
export function getClarificationQueue(brief) {
  const questions = [
    ...(brief?.clarificationQuestions ?? []).map((q) => ({ ...q, round: 1 })),
    ...(brief?.followUpQuestions ?? []).map((q) => ({ ...q, round: q.round ?? 2 })),
  ];
  const answers = brief?.clarificationAnswers ?? [];
  const answeredQuestionIds = new Set(answers.map((a) => a.questionId));
  const openQuestions = questions.filter(
    (q) => !answeredQuestionIds.has(q.id),
  );
  const answeredCount = questions.filter((q) =>
    answeredQuestionIds.has(q.id),
  ).length;

  return {
    questions,
    answers,
    clarifiedFacts: brief?.clarifiedFacts ?? [],
    openQuestions,
    openCount: openQuestions.length,
    answeredCount,
    isComplete: questions.length > 0 && openQuestions.length === 0,
  };
}

/** U-03/U-04: one canonical approval path; only offer confirmation when it overwrites. */
export function describeSuggestionOverwrite(
  field,
  currentValue,
  proposedValue,
) {
  const label = field === "title" ? "title" : "summary";
  const current = (currentValue || "").trim();
  const proposed = (proposedValue || "").trim();
  return {
    label,
    overwrites: current.length > 0 && current !== proposed,
    current,
    proposed,
  };
}
