import { useState } from 'react';

const STATUS_BADGES = {
  pending: {
    label: 'Pending Client Start',
    style: 'border-sky-200 bg-sky-50 text-sky-700',
  },
  in_progress: {
    label: 'In Progress',
    style: 'border-amber-200 bg-amber-50 text-amber-700',
  },
  completed: {
    label: 'Completed',
    style: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  },
  needs_freelancer_review: {
    label: 'Needs Freelancer Review',
    style: 'border-rose-200 bg-rose-50 text-rose-700',
  },
  closed: {
    label: 'Closed / Revoked',
    style: 'border-slate-200 bg-slate-100 text-slate-600',
  },
};

const ASSESSMENT_BADGES = {
  clear: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  vague: 'border-amber-200 bg-amber-50 text-amber-700',
  contradictory: 'border-rose-200 bg-rose-50 text-rose-700',
  incomplete: 'border-sky-200 bg-sky-50 text-sky-700',
};

export default function InterviewPanel({
  brief,
  session,
  interviewUrl,
  isLoading,
  isGenerating,
  isSavingApproval,
  error,
  onCreateOrRegenerate,
  onRefresh,
  onApproveSuggestion,
  onRejectSuggestion,
}) {
  const [copied, setCopied] = useState(false);
  const [confirmRegenerate, setConfirmRegenerate] = useState(false);
  const [approvalNotice, setApprovalNotice] = useState(null);
  const [showQuotes, setShowQuotes] = useState(false);

  const fullShareUrl = interviewUrl
    ? `${window.location.origin}${interviewUrl}`
    : null;

  const handleCopy = async () => {
    if (!fullShareUrl) return;
    try {
      await navigator.clipboard.writeText(fullShareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback ignored if clipboard unavailable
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

  const handleReject = async (key) => {
    await onRejectSuggestion?.(key);
  };

  const handleApprove = async (key, patchPayload, label) => {
    setApprovalNotice(null);
    const ok = await onApproveSuggestion(patchPayload);
    if (ok) {
      await onRejectSuggestion?.(key);
      setApprovalNotice(`Applied "${label}" to Editable Brief.`);
    }
  };

  const statusMeta = session
    ? STATUS_BADGES[session.status] || STATUS_BADGES.pending
    : null;

  const report = session?.report;
  const rejectedIds = new Set(report?.rejectedSuggestionKeys ?? []);
  const turns = session?.turns ?? [];
  const pending = report?.pendingBriefSuggestions;
  const existingDeliverableTitles = new Set(
    (brief.editableBrief?.deliverables ?? []).map((d) => d.title.trim().toLowerCase())
  );

  return (
    <div className="space-y-6">
      {/* Stage 1: Private Client Interview Link & Status */}
      <section className="glass-panel p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <span className="section-label">Shareable Client Interview</span>
            <h2 className="mt-1 text-lg font-semibold text-slate-900">
              Client Interview Link &amp; Status
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Send a private link so your client answers one adaptive question at a time without accessing your dashboard.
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
          <p className="text-xs text-slate-500">Checking interview session...</p>
        )}

        {!isLoading && !session && (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 flex flex-wrap items-center justify-between gap-4">
            <p className="text-xs text-slate-600">
              No client interview link has been generated for this brief yet.
            </p>
            <button
              type="button"
              onClick={() => onCreateOrRegenerate({})}
              disabled={isGenerating}
              className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-medium text-white shadow-sm transition hover:bg-slate-800 disabled:opacity-50"
            >
              {isGenerating ? 'Generating Question 1...' : 'Generate Client Interview Link'}
            </button>
          </div>
        )}

        {!isLoading && session && (
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-500">
                  Turns Completed:{' '}
                  <strong className="text-slate-900">{turns.length}</strong> /{' '}
                  {session.maxTurns}
                </span>
                <span className="text-slate-400">
                  Expires {new Date(session.expiresAt).toLocaleDateString()}
                </span>
              </div>

              {fullShareUrl ? (
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <input
                    type="text"
                    readOnly
                    value={fullShareUrl}
                    aria-label="Client interview link"
                    className="glass-input w-full min-w-0 sm:flex-1 font-mono text-xs"
                  />
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCopy}
                      className="rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800"
                    >
                      {copied ? 'Copied!' : 'Copy Link'}
                    </button>
                    <a
                      href={interviewUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Open Page
                    </a>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-500">
                  The raw link is only shown in the browser that created it. Regenerate a new link below if you need a fresh copyable URL.
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={onRefresh}
                className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Refresh Status
              </button>

              <div className="flex flex-wrap items-center gap-2">
                {confirmRegenerate ? (
                  <>
                    <span className="text-xs text-amber-700">
                      This will immediately revoke the previous link.
                    </span>
                    <button
                      type="button"
                      onClick={handleRegenerateClick}
                      disabled={isGenerating}
                      className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-medium text-rose-700 hover:bg-rose-100"
                    >
                      {isGenerating ? 'Regenerating...' : 'Confirm Regenerate'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmRegenerate(false)}
                      className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-600"
                    >
                      Cancel
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={handleRegenerateClick}
                    disabled={isGenerating}
                    className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Regenerate Link
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700"
          >
            {error}
          </div>
        )}
      </section>

      {/* Stage 3: Pending Suggestions Approval (Never Silently Overwrites Manual Edits) */}
      {report && pending && (
        <section className="glass-panel p-6 space-y-4">
          <div>
            <span className="section-label text-sky-700">
              Pending Interview Suggestions · Explicit Approval Required
            </span>
            <h2 className="mt-1 text-lg font-semibold text-slate-900">
              Suggested Brief Updates
            </h2>
            <p className="mt-0.5 text-xs text-slate-500">
              Review each suggestion from the client interview before applying it to your Editable Brief.
            </p>
          </div>

          {approvalNotice && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-700">
              {approvalNotice}
            </div>
          )}

          <div className="space-y-3">
            {pending.title &&
              pending.title !== brief.editableBrief?.title &&
              !rejectedIds.has('suggestion-title') && (
                <div className="glass-card p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs space-y-1">
                    <span className="section-label text-[10px]">Suggested Title</span>
                    <p className="text-sm font-medium text-slate-900">{pending.title}</p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={isSavingApproval}
                      onClick={() =>
                        handleApprove(
                          'suggestion-title',
                          { title: pending.title },
                          'Suggested Title'
                        )
                      }
                      className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReject('suggestion-title')}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-50"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              )}

            {pending.summary &&
              pending.summary !== brief.editableBrief?.summary &&
              !rejectedIds.has('suggestion-summary') && (
                <div className="glass-card p-4 flex flex-wrap items-start justify-between gap-3">
                  <div className="max-w-2xl text-xs space-y-1">
                    <span className="section-label text-[10px]">Suggested Summary</span>
                    <p className="text-sm text-slate-700">{pending.summary}</p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={isSavingApproval}
                      onClick={() =>
                        handleApprove(
                          'suggestion-summary',
                          { summary: pending.summary },
                          'Suggested Summary'
                        )
                      }
                      className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReject('suggestion-summary')}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-50"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              )}

            {(pending.deliverables ?? [])
              .filter(
                (d) =>
                  !rejectedIds.has(`deliv-${d.id}`) &&
                  !existingDeliverableTitles.has(d.title.trim().toLowerCase())
              )
              .map((d) => (
                <div
                  key={d.id}
                  className="glass-card p-4 flex flex-wrap items-start justify-between gap-3"
                >
                  <div className="max-w-2xl space-y-1">
                    <span className="section-label text-[10px] text-emerald-700">
                      Suggested Deliverable
                    </span>
                    <p className="text-sm font-medium text-slate-900">{d.title}</p>
                    {d.notes && <p className="text-xs text-slate-500">{d.notes}</p>}
                  </div>

                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={isSavingApproval}
                      onClick={() =>
                        handleApprove(
                          `deliv-${d.id}`,
                          {
                            deliverables: [
                              ...(brief.editableBrief?.deliverables ?? []),
                              {
                                id: crypto.randomUUID(),
                                title: d.title,
                                requirementStatus: 'confirmed',
                                completionStatus: 'not_started',
                                sourceType: 'client_clarification',
                                sourceId: d.sourceFactId,
                                notes: d.notes || '',
                              },
                            ],
                          },
                          d.title
                        )
                      }
                      className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
                    >
                      Approve Deliverable
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReject(`deliv-${d.id}`)}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-50"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              ))}
          </div>
        </section>
      )}

      {/* Stage 3: Open Decisions & Clean Conversation Transcript */}
      {report && (report.stillUnresolved ?? []).length > 0 && (
        <section className="glass-panel p-6 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-semibold text-slate-900">
              Open Questions &amp; Decisions Needed ({report.stillUnresolved.length})
            </h3>
            <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-medium text-amber-700">
              Needs Resolution
            </span>
          </div>
          <ul className="space-y-2">
            {report.stillUnresolved.map((item, idx) => (
              <li
                key={idx}
                className="flex items-start gap-2.5 rounded-xl border border-amber-200/70 bg-amber-50/40 px-3.5 py-2.5 text-xs text-slate-700"
              >
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {turns.length > 0 && (
        <section className="glass-panel p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-semibold text-slate-900">
                Interview Conversation ({turns.length})
              </h2>
              <p className="text-xs text-slate-500">
                Full client Q&amp;A with verified takeaways per response.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowQuotes((v) => !v)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              {showQuotes ? 'Hide Evidence Quotes' : 'Show Evidence Quotes'}
            </button>
          </div>

          <div className="space-y-3">
            {turns.map((turn) => {
              const confirmedFacts = (turn.extractedFacts ?? []).filter(
                (f) => f.status === 'confirmed'
              );
              return (
                <article key={turn.id} className="glass-card p-4 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-sky-700">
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

                  <p className="text-sm font-medium text-slate-900">{turn.question}</p>

                  <div className="rounded-xl border border-slate-200/80 bg-white/80 px-3.5 py-2.5 text-xs leading-relaxed text-slate-700">
                    {turn.answer}
                  </div>

                  {confirmedFacts.length > 0 && (
                    <div className="pt-1 space-y-1">
                      <p className="text-[11px] font-medium text-emerald-700">
                        Confirmed takeaways:
                      </p>
                      <ul className="space-y-1 text-xs text-slate-600">
                        {confirmedFacts.map((f) => (
                          <li key={f.id} className="flex items-start gap-2">
                            <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-emerald-500" />
                            <span>
                              {f.statement}
                              {showQuotes && f.evidenceQuote && (
                                <span className="ml-1.5 text-[11px] italic text-slate-400">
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
