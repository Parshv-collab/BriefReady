import { useState } from "react";
import {
  copyTextToClipboard,
  getRegenerateButtonLabel,
  isSessionOpen,
} from "../utils/uiHelpers.js";

const STATUS_BADGES = {
  pending: {
    label: "Pending Client Start",
    style: "border-info/30 bg-info-soft text-info",
  },
  in_progress: {
    label: "In Progress",
    style: "border-warning/30 bg-warning-soft text-warning",
  },
  completed: {
    label: "Completed",
    style: "border-success/30 bg-success-soft text-success",
  },
  needs_freelancer_review: {
    label: "Needs Freelancer Review",
    style: "border-danger/30 bg-danger-soft text-danger",
  },
  closed: {
    label: "Closed / Revoked",
    style: "border-line bg-surface-muted text-muted",
  },
};

const ASSESSMENT_BADGES = {
  clear: "border-success/30 bg-success-soft text-success",
  vague: "border-warning/30 bg-warning-soft text-warning",
  contradictory: "border-danger/30 bg-danger-soft text-danger",
  incomplete: "border-info/30 bg-info-soft text-info",
};

export default function InterviewPanel({
  brief,
  session,
  interviewUrl,
  isLoading,
  isGenerating,
  error,
  notice,
  onCreateOrRegenerate,
  onRefresh,
  onOpenReport,
}) {
  const [copyState, setCopyState] = useState({ copied: false, error: null });
  const [confirmRegenerate, setConfirmRegenerate] = useState(false);
  const [showQuotes, setShowQuotes] = useState(false);

  const sessionOpen = isSessionOpen(session);
  // F-04: never present a raw link when the current session is no longer open.
  const fullShareUrl =
    interviewUrl && sessionOpen
      ? `${window.location.origin}${interviewUrl}`
      : null;

  const handleCopy = async () => {
    if (!fullShareUrl) return;
    setCopyState({ copied: false, error: null });
    const result = await copyTextToClipboard(navigator.clipboard, fullShareUrl);
    if (result.ok) {
      setCopyState({ copied: true, error: null });
      setTimeout(() => setCopyState({ copied: false, error: null }), 2000);
    } else {
      // U-13: clipboard failures are reported instead of silently ignored.
      setCopyState({ copied: false, error: result.error });
    }
  };

  const handleRegenerateClick = () => {
    if (!confirmRegenerate) {
      setConfirmRegenerate(true);
      return;
    }
    setConfirmRegenerate(false);
    onCreateOrRegenerate({ regenerate: true });
  };

  const statusMeta = session
    ? STATUS_BADGES[session.status] || STATUS_BADGES.pending
    : null;

  const report = session?.report;
  const rejectedIds = new Set(report?.rejectedSuggestionKeys ?? []);
  const turns = session?.turns ?? [];
  const pending = report?.pendingBriefSuggestions;
  const existingDeliverableTitles = new Set(
    (brief.editableBrief?.deliverables ?? []).map((d) =>
      d.title.trim().toLowerCase(),
    ),
  );
  const pendingCount = pending
    ? [
        pending.title &&
          pending.title !== brief.editableBrief?.title &&
          !rejectedIds.has("suggestion-title"),
        pending.summary &&
          pending.summary !== brief.editableBrief?.summary &&
          !rejectedIds.has("suggestion-summary"),
        ...(pending.deliverables ?? []).filter(
          (d) =>
            !rejectedIds.has(`deliv-${d.id}`) &&
            !existingDeliverableTitles.has(d.title.trim().toLowerCase()),
        ),
      ].filter(Boolean).length
    : 0;

  return (
    <div className="space-y-6">
      {/* Stage 1: Private Client Interview Link & Status */}
      <section className="card space-y-4 p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <span className="eyebrow">Shareable Client Interview</span>
            <h2 className="mt-1 text-lg font-semibold text-ink">
              Client Interview Link &amp; Status
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              Send a private link so your client answers one adaptive question
              at a time without accessing your dashboard.
            </p>
          </div>

          {statusMeta && (
            <span
              className={`rounded-full border px-3 py-1 text-xs font-medium ${statusMeta.style}`}
            >
              {statusMeta.label}
            </span>
          )}
        </div>

        {isLoading && (
          <p className="text-xs text-muted">Checking interview session...</p>
        )}

        {!isLoading && !session && (
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-md border border-line bg-surface-muted p-5">
            <p className="text-xs text-ink-2">
              No client interview link has been generated for this brief yet.
            </p>
            <button
              type="button"
              onClick={() => onCreateOrRegenerate({})}
              disabled={isGenerating}
              className="btn-primary"
            >
              {isGenerating
                ? "Generating Question 1..."
                : "Generate Client Interview Link"}
            </button>
          </div>
        )}

        {!isLoading && session && (
          <div className="space-y-4">
            <div className="space-y-3 rounded-md border border-line bg-surface-muted p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-muted">
                  Turns completed:{" "}
                  <strong className="text-ink">{turns.length}</strong> /{" "}
                  {session.maxTurns}
                </span>
                <span className="text-muted">
                  Expires {new Date(session.expiresAt).toLocaleDateString()}
                </span>
              </div>

              {fullShareUrl ? (
                <div className="space-y-2">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    <input
                      type="text"
                      readOnly
                      value={fullShareUrl}
                      aria-label="Client interview link"
                      onFocus={(event) => event.target.select()}
                      className="field-input w-full min-w-0 font-mono text-xs sm:flex-1"
                    />
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={handleCopy}
                        className="btn-primary"
                      >
                        {copyState.copied ? "Copied!" : "Copy Link"}
                      </button>
                      <a
                        href={interviewUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="btn-secondary"
                      >
                        Open Page
                      </a>
                    </div>
                  </div>
                  {copyState.error && (
                    <p role="alert" className="text-xs text-danger">
                      {copyState.error}
                    </p>
                  )}
                </div>
              ) : sessionOpen ? (
                <p className="text-xs text-muted">
                  The raw link is only stored in the browser that created it.
                  Use <strong className="text-ink">Reuse Active Session</strong>{" "}
                  to keep this session without revoking it, or regenerate to
                  issue a fresh copyable link.
                </p>
              ) : session.status === "completed" ? (
                <p className="text-xs text-muted">
                  This interview is complete. The client link has closed and
                  cannot be reopened; the transcript below is the record of what
                  the client confirmed.
                </p>
              ) : (
                <p className="text-xs text-warning">
                  This session is closed or expired, so the previous link is no
                  longer valid. Regenerate a new link to resume the client
                  interview.
                </p>
              )}
            </div>

            {notice && (
              <p
                role="status"
                className="rounded-md border border-success/30 bg-success-soft px-4 py-2.5 text-xs text-success"
              >
                {notice}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onRefresh}
                  className="btn-secondary"
                >
                  Refresh Status
                </button>
                {sessionOpen && (
                  <button
                    type="button"
                    onClick={() => onCreateOrRegenerate({ regenerate: false })}
                    disabled={isGenerating}
                    className="btn-secondary"
                  >
                    {isGenerating ? "Checking..." : "Reuse Active Session"}
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {confirmRegenerate ? (
                  <>
                    <span className="text-xs text-warning">
                      This will immediately revoke the previous link.
                    </span>
                    <button
                      type="button"
                      onClick={handleRegenerateClick}
                      disabled={isGenerating}
                      className="btn-danger"
                    >
                      {getRegenerateButtonLabel({ armed: true, isGenerating })}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmRegenerate(false)}
                      className="btn-secondary"
                    >
                      Cancel
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={handleRegenerateClick}
                    disabled={isGenerating}
                    className="btn-secondary"
                  >
                    {getRegenerateButtonLabel({ isGenerating })}
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-md border border-danger/30 bg-danger-soft px-4 py-3 text-xs text-danger"
          >
            {error}
          </div>
        )}
      </section>

      {/* U-03: a single canonical approval surface lives in the Final Requirements Report. */}
      {pendingCount > 0 && (
        <section className="card flex flex-wrap items-center justify-between gap-4 p-5">
          <div>
            <span className="eyebrow text-brand">Pending Suggestions</span>
            <p className="mt-1 text-sm text-ink">
              {pendingCount} interview suggestion{pendingCount === 1 ? "" : "s"}{" "}
              awaiting your decision.
            </p>
            <p className="mt-0.5 text-xs text-muted">
              Review, compare against your manual edits, and approve or reject
              them in one place.
            </p>
          </div>
          <button type="button" onClick={onOpenReport} className="btn-primary">
            Review in Final Requirements Report
          </button>
        </section>
      )}

      {/* Open Decisions & Clean Conversation Transcript */}
      {report && (report.stillUnresolved ?? []).length > 0 && (
        <section className="card space-y-3 p-6">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-semibold text-ink">
              Open Questions &amp; Decisions Needed (
              {report.stillUnresolved.length})
            </h3>
            <span className="rounded-full border border-warning/30 bg-warning-soft px-2.5 py-0.5 text-[11px] font-medium text-warning">
              Needs Resolution
            </span>
          </div>
          <ul className="space-y-2">
            {report.stillUnresolved.map((item, idx) => (
              <li
                key={idx}
                className="flex items-start gap-2.5 rounded-md border border-warning/20 bg-warning-soft px-3.5 py-2.5 text-xs text-ink-2"
              >
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-warning" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {turns.length > 0 && (
        <section className="card space-y-4 p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-ink">
                Interview Conversation ({turns.length})
              </h2>
              <p className="text-xs text-muted">
                Full client Q&amp;A with verified takeaways per response.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowQuotes((v) => !v)}
              className="btn-secondary"
            >
              {showQuotes ? "Hide Evidence Quotes" : "Show Evidence Quotes"}
            </button>
          </div>

          <div className="space-y-3">
            {turns.map((turn) => {
              const confirmedFacts = (turn.extractedFacts ?? []).filter(
                (f) => f.status === "confirmed",
              );
              return (
                <article key={turn.id} className="card-muted space-y-2.5 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-brand">
                      Question {turn.turnNumber}
                    </span>
                    <span
                      className={`rounded-full border px-2.5 py-0.5 text-[10px] font-medium capitalize ${
                        ASSESSMENT_BADGES[turn.answerAssessment] ||
                        ASSESSMENT_BADGES.incomplete
                      }`}
                    >
                      {turn.answerAssessment}
                    </span>
                  </div>

                  <p className="text-sm font-medium text-ink">
                    {turn.question}
                  </p>

                  <div className="rounded-md border border-line bg-surface-muted px-3.5 py-2.5 text-xs leading-relaxed text-ink-2">
                    {turn.answer}
                  </div>

                  {confirmedFacts.length > 0 && (
                    <div className="space-y-1 pt-1">
                      <p className="text-[11px] font-medium text-success">
                        Confirmed takeaways:
                      </p>
                      <ul className="space-y-1 text-xs text-muted">
                        {confirmedFacts.map((f) => (
                          <li key={f.id} className="flex items-start gap-2">
                            <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-success" />
                            <span>
                              {f.statement}
                              {showQuotes && f.evidenceQuote && (
                                <span className="ml-1.5 text-[11px] italic text-muted">
                                  (&ldquo;{f.evidenceQuote}&rdquo;)
                                </span>
                              )}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
