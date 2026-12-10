import { useState } from "react";
import { REJECTION_REASON_LABELS } from "./DashboardView.jsx";
import ConfirmDialog from "./ConfirmDialog.jsx";
import { describeSuggestionOverwrite } from "../utils/uiHelpers.js";

const PROVENANCE_BADGES = {
  original_request: {
    label: "From Original Request",
    style: "border-line bg-surface-muted text-ink-2",
  },
  client_clarification: {
    label: "Confirmed by Client",
    style: "border-success/30 bg-success-soft text-success",
  },
  ai_suggestion: {
    label: "Suggested by AI",
    style: "border-info/30 bg-info-soft text-info",
  },
  freelancer_approved: {
    label: "Approved by Freelancer",
    style: "border-success/30 bg-success-soft text-success",
  },
  unresolved: {
    label: "Still Unresolved",
    style: "border-warning/30 bg-warning-soft text-warning",
  },
};

function ProvenanceChip({ kind }) {
  const meta = PROVENANCE_BADGES[kind] || PROVENANCE_BADGES.original_request;
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] font-medium ${meta.style}`}
    >
      {meta.label}
    </span>
  );
}

export default function FinalRequirementsReport({
  brief,
  session,
  isSaving,
  onMarkReviewed,
  onApproveSuggestion,
  onRejectSuggestion,
  onOpenTranscript,
  onOpenEditor,
  onOpenClarifications,
  error,
}) {
  const [showQuotes, setShowQuotes] = useState(false);
  const [actionNotice, setActionNotice] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const ctx = brief.intakeContext || {};
  const confirmedOriginal = brief.findings?.confirmed ?? [];
  const unclearOriginal = brief.findings?.unclear ?? [];
  const missingOriginal = brief.findings?.missing ?? [];

  const confirmedInterview = session?.report?.confirmedFromInterview ?? [];
  const stillUnresolved = session?.report?.stillUnresolved ?? [];
  const unresolvedItems = session?.report?.unresolvedItems ?? [];
  const aiRecommendations = session?.report?.aiRecommendations ?? [];
  const rejectedKeys = new Set(session?.report?.rejectedSuggestionKeys ?? []);
  const pending = session?.report?.pendingBriefSuggestions;

  const visibleRecommendations = aiRecommendations.filter(
    (rec) => !rejectedKeys.has(`rec-${rec.id}`),
  );

  const safeInsightEntries = Object.entries(
    session?.report?.additionalInsights || {},
  )
    .filter(([, val]) => {
      if (typeof val === "string" && val.trim()) return true;
      if (typeof val === "number" || typeof val === "boolean") return true;
      if (
        Array.isArray(val) &&
        val.every((x) => typeof x === "string" && x.trim())
      )
        return val.length > 0;
      return false;
    })
    .slice(0, 8);

  const unclearInterviewFacts = (session?.turns ?? []).flatMap((t) =>
    (t.extractedFacts ?? []).filter((f) => f.status === "unclear"),
  );

  const openDecisionItems = (() => {
    const items = [];
    const seen = new Set();
    const pushUnique = (
      topic,
      detail,
      status = "awaiting_client_clarification",
      impact = "medium",
    ) => {
      const key = topic
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, "")
        .replace(/\s+/g, " ");
      if (!key || seen.has(key)) return;
      seen.add(key);
      items.push({ topic, detail, status, impact });
    };

    if (unresolvedItems.length > 0) {
      for (const u of unresolvedItems) {
        pushUnique(u.topic, null, u.status, u.impact);
      }
    } else {
      for (const s of stillUnresolved) {
        pushUnique(s, null, "awaiting_client_clarification", "medium");
      }
    }
    for (const u of unclearInterviewFacts) {
      pushUnique(
        u.statement,
        u.ambiguity || null,
        "awaiting_client_clarification",
        "medium",
      );
    }
    if (items.length === 0) {
      for (const m of missingOriginal) {
        pushUnique(
          `${m.topic}: ${m.reason}`,
          null,
          "awaiting_client_clarification",
          "medium",
        );
      }
      for (const u of unclearOriginal) {
        pushUnique(
          u.statement,
          u.ambiguity,
          "awaiting_client_clarification",
          "medium",
        );
      }
    }
    return items;
  })();

  const deliverables = brief.editableBrief?.deliverables ?? [];
  const existingDeliverableTitles = new Set(
    deliverables.map((d) => d.title.trim().toLowerCase()),
  );
  const pendingDeliverables = (pending?.deliverables ?? []).filter(
    (d) =>
      !rejectedKeys.has(`deliv-${d.id}`) &&
      !existingDeliverableTitles.has(d.title.trim().toLowerCase()),
  );

  const uxMatches = [
    ...confirmedOriginal.filter((f) =>
      /\b(mobile|responsive|simple|easy|ux|design|portal|dropdown|ui)\b/i.test(
        f.statement,
      ),
    ),
    ...confirmedInterview.filter((f) =>
      /\b(mobile|responsive|simple|easy|ux|design|portal|dropdown|ui)\b/i.test(
        f.statement,
      ),
    ),
  ];

  const techMatches = [
    ...confirmedOriginal.filter((f) =>
      /\b(api|auth|login|email code|pdf|web|database|integration|ssl|security)\b/i.test(
        f.statement,
      ),
    ),
    ...confirmedInterview.filter((f) =>
      /\b(api|auth|login|email code|pdf|web|database|integration|ssl|security)\b/i.test(
        f.statement,
      ),
    ),
  ];

  const hasTitleSuggestion =
    pending && pending.title && pending.title !== brief.editableBrief?.title
      ? !rejectedKeys.has("suggestion-title")
      : false;
  const hasSummarySuggestion =
    pending &&
    pending.summary &&
    pending.summary !== brief.editableBrief?.summary
      ? !rejectedKeys.has("suggestion-summary")
      : false;

  const sectionLinks = [
    { id: "report-overview", label: "Overview" },
    { id: "report-deliverables", label: "Deliverables" },
    { id: "report-requirements", label: "Requirements" },
    ...(visibleRecommendations.length > 0
      ? [{ id: "report-recommendations", label: "AI Recommendations" }]
      : []),
    ...(openDecisionItems.length > 0
      ? [{ id: "report-open-questions", label: "Open Questions" }]
      : []),
    ...(safeInsightEntries.length > 0
      ? [{ id: "report-insights", label: "Additional Insights" }]
      : []),
  ];

  const finishAction = ({ notice, errorMessage } = {}) => {
    setActionError(errorMessage || null);
    setActionNotice(notice || null);
  };

  const approveTitle = async () => {
    const ok = await onApproveSuggestion({ title: pending.title });
    if (ok) {
      await onRejectSuggestion("suggestion-title");
      finishAction({ notice: "Suggested title applied to the brief." });
    } else {
      finishAction({ errorMessage: "Could not apply the suggested title." });
    }
  };

  const approveSummary = async () => {
    const ok = await onApproveSuggestion({ summary: pending.summary });
    if (ok) {
      await onRejectSuggestion("suggestion-summary");
      finishAction({ notice: "Suggested summary applied to the brief." });
    } else {
      finishAction({ errorMessage: "Could not apply the suggested summary." });
    }
  };

  const approveDeliverable = async (d) => {
    const ok = await onApproveSuggestion({
      deliverables: [
        ...deliverables,
        {
          id: crypto.randomUUID(),
          title: d.title,
          requirementStatus: "confirmed",
          completionStatus: "not_started",
          sourceType: "client_clarification",
          sourceId: d.sourceFactId,
          notes: d.notes || "",
        },
      ],
    });
    if (ok) {
      await onRejectSuggestion(`deliv-${d.id}`);
      finishAction({ notice: `Added "${d.title}" to scope.` });
    } else {
      finishAction({ errorMessage: "Could not add the deliverable to scope." });
    }
  };

  const approveRecommendation = async (rec) => {
    const ok = await onApproveSuggestion({
      deliverables: [
        ...deliverables,
        {
          id: crypto.randomUUID(),
          title: rec.recommendation.slice(0, 200),
          requirementStatus: "confirmed",
          completionStatus: "not_started",
          // D-08: approval sources the persisted AI recommendation, not a client fact.
          sourceType: "ai_recommendation",
          sourceId: rec.id,
          notes: `AI Recommendation (${rec.category}): ${rec.rationale}`.slice(
            0,
            500,
          ),
        },
      ],
    });
    if (ok) {
      await onRejectSuggestion(`rec-${rec.id}`);
      finishAction({ notice: "Recommendation added to scope." });
    } else {
      finishAction({
        errorMessage: "Could not add the recommendation to scope.",
      });
    }
  };

  const rejectSuggestion = async (key, label) => {
    const ok = await onRejectSuggestion(key);
    if (ok) {
      finishAction({ notice: `"${label}" dismissed.` });
    } else {
      finishAction({ errorMessage: `Could not dismiss "${label}".` });
    }
  };

  const openRejectConfirm = (key, label) => {
    setConfirm({
      title: "Dismiss this suggestion?",
      description: `"${label}" will be permanently removed and cannot be restored without regenerating the interview report.`,
      confirmLabel: "Dismiss suggestion",
      tone: "danger",
      onConfirm: () => rejectSuggestion(key, label),
    });
  };

  const requestApproveTitle = () => {
    const overwrite = describeSuggestionOverwrite(
      "title",
      brief.editableBrief?.title,
      pending.title,
    );
    if (!overwrite.overwrites) {
      approveTitle();
      return;
    }
    setConfirm({
      title: "Replace the current brief title?",
      description:
        "Approving this suggestion overwrites your current title. Compare the values:",
      confirmLabel: "Replace title",
      tone: "default",
      detail: (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-md border border-line bg-surface-muted p-3">
            <span className="eyebrow text-[10px]">Current</span>
            <p className="mt-1 text-xs text-ink-2">{overwrite.current}</p>
          </div>
          <div className="rounded-md border border-brand/30 bg-brand-soft p-3">
            <span className="eyebrow text-[10px] text-brand">Proposed</span>
            <p className="mt-1 text-xs text-ink">{overwrite.proposed}</p>
          </div>
        </div>
      ),
      onConfirm: approveTitle,
    });
  };

  const requestApproveSummary = () => {
    const overwrite = describeSuggestionOverwrite(
      "summary",
      brief.editableBrief?.summary,
      pending.summary,
    );
    if (!overwrite.overwrites) {
      approveSummary();
      return;
    }
    setConfirm({
      title: "Replace the current scope summary?",
      description:
        "Approving this suggestion overwrites your current summary. Compare the values:",
      confirmLabel: "Replace summary",
      tone: "default",
      detail: (
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-md border border-line bg-surface-muted p-3">
            <span className="eyebrow text-[10px]">Current</span>
            <p className="mt-1 max-h-40 overflow-y-auto text-xs text-ink-2">
              {overwrite.current}
            </p>
          </div>
          <div className="rounded-md border border-brand/30 bg-brand-soft p-3">
            <span className="eyebrow text-[10px] text-brand">Proposed</span>
            <p className="mt-1 max-h-40 overflow-y-auto text-xs text-ink">
              {overwrite.proposed}
            </p>
          </div>
        </div>
      ),
      onConfirm: approveSummary,
    });
  };

  const handleConfirm = async () => {
    if (!confirm) return;
    setConfirmBusy(true);
    try {
      await confirm.onConfirm();
    } finally {
      setConfirmBusy(false);
      setConfirm(null);
    }
  };

  const showApprovalError = error || actionError;

  return (
    <div className="space-y-6">
      {/* Report Header & Actions */}
      <section className="card flex flex-wrap items-start justify-between gap-4 p-6">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="eyebrow">Final Client Requirements Report</span>
            {brief.briefReviewedAt ? (
              <span className="rounded-full border border-success/30 bg-success-soft px-2.5 py-0.5 text-[10px] font-medium text-success">
                Reviewed {new Date(brief.briefReviewedAt).toLocaleDateString()}
              </span>
            ) : (
              <span className="rounded-full border border-warning/30 bg-warning-soft px-2.5 py-0.5 text-[10px] font-medium text-warning">
                Pending Freelancer Review
              </span>
            )}
            {brief.outcomeStatus && (
              <span className="rounded-full border border-line bg-surface-muted px-2.5 py-0.5 text-[10px] font-medium text-ink-2">
                Outcome:{" "}
                {brief.outcomeStatus === "converted" ? "Converted" : "Rejected"}
                {brief.rejectionReason
                  ? ` (${REJECTION_REASON_LABELS[brief.rejectionReason] || brief.rejectionReason})`
                  : ""}
              </span>
            )}
          </div>
          <h2 className="text-xl font-semibold text-ink">
            {brief.editableBrief?.title}
          </h2>
          <p className="max-w-2xl text-xs text-muted">
            Synthesized from immutable request evidence, client interview
            responses, and freelancer-approved scope.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!brief.briefReviewedAt && (
            <button
              type="button"
              disabled={isSaving}
              onClick={onMarkReviewed}
              className="rounded-md border border-success/30 bg-success-soft px-3.5 py-2 text-xs font-medium text-success hover:bg-success-soft disabled:opacity-50"
            >
              Mark Brief Reviewed
            </button>
          )}
          <button
            type="button"
            onClick={onOpenEditor}
            className="btn-secondary"
          >
            Edit Brief
          </button>
          <button
            type="button"
            onClick={onOpenTranscript}
            className="btn-primary"
          >
            Interview &amp; Transcript
          </button>
        </div>
      </section>

      {actionNotice && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-md border border-success/30 bg-success-soft px-4 py-2.5 text-xs text-success"
        >
          <span>{actionNotice}</span>
          <button
            type="button"
            onClick={() => setActionNotice(null)}
            className="text-success/80 hover:text-success"
            aria-label="Dismiss confirmation"
          >
            Close
          </button>
        </div>
      )}

      {showApprovalError && (
        <div
          role="alert"
          className="rounded-md border border-danger/30 bg-danger-soft px-4 py-3 text-xs text-danger"
        >
          {showApprovalError}
        </div>
      )}

      {/* U-12: in-page section navigation for a long report */}
      <nav
        aria-label="Report sections"
        className="card flex flex-wrap gap-1.5 p-2.5"
      >
        {sectionLinks.map((section) => (
          <a
            key={section.id}
            href={`#${section.id}`}
            className="rounded-md px-3 py-1.5 text-[11px] font-medium text-muted transition hover:bg-surface-muted hover:text-ink"
          >
            {section.label}
          </a>
        ))}
      </nav>

      {/* Pending AI Suggestions Banner (single canonical approval surface) */}
      {(hasTitleSuggestion || hasSummarySuggestion) && (
        <section className="space-y-3 rounded-md border border-brand/30 bg-brand-soft p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="eyebrow text-brand">
              AI Suggestions · Approval Required
            </span>
            <ProvenanceChip kind="ai_suggestion" />
          </div>

          {hasTitleSuggestion && (
            <div className="card-muted flex flex-wrap items-center justify-between gap-3 bg-surface-muted p-3.5">
              <div className="text-xs">
                <span className="eyebrow text-[10px]">Suggested Title</span>
                <p className="mt-0.5 text-sm font-medium text-ink">
                  {pending.title}
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={requestApproveTitle}
                  className="btn-approve"
                >
                  Approve
                </button>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() =>
                    openRejectConfirm("suggestion-title", "Suggested Title")
                  }
                  className="btn-secondary"
                >
                  Reject
                </button>
              </div>
            </div>
          )}

          {hasSummarySuggestion && (
            <div className="card-muted flex flex-wrap items-start justify-between gap-3 bg-surface-muted p-3.5">
              <div className="max-w-2xl text-xs">
                <span className="eyebrow text-[10px]">Suggested Summary</span>
                <p className="mt-0.5 text-sm text-ink-2">{pending.summary}</p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={requestApproveSummary}
                  className="btn-approve"
                >
                  Approve
                </button>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() =>
                    openRejectConfirm("suggestion-summary", "Suggested Summary")
                  }
                  className="btn-secondary"
                >
                  Reject
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* 1. Project Overview & Established Context */}
      <section id="report-overview" className="card scroll-mt-24 space-y-4 p-6">
        <div>
          <h3 className="text-base font-semibold text-ink">Project Overview</h3>
          <p className="mt-2 text-sm leading-relaxed text-ink-2">
            {brief.editableBrief?.summary}
          </p>
        </div>

        {(ctx.mainObjective ||
          ctx.targetAudience ||
          ctx.projectType ||
          ctx.deadline ||
          ctx.budget ||
          ctx.existingMaterials) && (
          <div className="grid grid-cols-1 gap-3 border-t border-line pt-4 text-xs sm:grid-cols-2 lg:grid-cols-3">
            {ctx.projectType && (
              <div className="rounded-md bg-surface-muted px-3.5 py-2.5">
                <span className="text-[11px] font-medium text-muted">
                  Project Type
                </span>
                <p className="mt-0.5 font-medium text-ink">{ctx.projectType}</p>
              </div>
            )}
            {ctx.mainObjective && (
              <div className="rounded-md bg-surface-muted px-3.5 py-2.5">
                <span className="text-[11px] font-medium text-muted">
                  Business Goal
                </span>
                <p className="mt-0.5 font-medium text-ink">
                  {ctx.mainObjective}
                </p>
              </div>
            )}
            {ctx.targetAudience && (
              <div className="rounded-md bg-surface-muted px-3.5 py-2.5">
                <span className="text-[11px] font-medium text-muted">
                  Target Audience
                </span>
                <p className="mt-0.5 font-medium text-ink">
                  {ctx.targetAudience}
                </p>
              </div>
            )}
            {ctx.deadline && (
              <div className="rounded-md bg-surface-muted px-3.5 py-2.5">
                <span className="text-[11px] font-medium text-muted">
                  Target Timeline
                </span>
                <p className="mt-0.5 font-medium text-ink">{ctx.deadline}</p>
              </div>
            )}
            {ctx.budget && (
              <div className="rounded-md bg-surface-muted px-3.5 py-2.5">
                <span className="text-[11px] font-medium text-muted">
                  Stated Budget
                </span>
                <p className="mt-0.5 font-medium text-ink">{ctx.budget}</p>
              </div>
            )}
            {ctx.existingMaterials && (
              <div className="rounded-md bg-surface-muted px-3.5 py-2.5">
                <span className="text-[11px] font-medium text-muted">
                  Existing Materials
                </span>
                <p className="mt-0.5 font-medium text-ink">
                  {ctx.existingMaterials}
                </p>
              </div>
            )}
          </div>
        )}
      </section>

      {/* 2. Deliverables & Approved Scope */}
      <section
        id="report-deliverables"
        className="card scroll-mt-24 space-y-4 p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-ink">
              Deliverables ({deliverables.length})
            </h3>
            <p className="text-xs text-muted">
              Only confirmed, freelancer-approved deliverables appear in the
              active scope.
            </p>
          </div>
        </div>

        {deliverables.length === 0 ? (
          <p className="text-xs text-muted">No approved deliverables yet.</p>
        ) : (
          <ul className="divide-y divide-line rounded-md border border-line bg-surface-muted">
            {deliverables.map((d) => (
              <li
                key={d.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              >
                <div className="space-y-0.5">
                  <p className="text-sm font-medium text-ink">{d.title}</p>
                  {d.notes && <p className="text-xs text-muted">{d.notes}</p>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full border border-line bg-surface-muted px-2.5 py-0.5 text-[10px] font-medium text-ink-2">
                    {d.sourceType === "client_clarification"
                      ? "Confirmed: Client Interview"
                      : d.sourceType === "ai_recommendation"
                        ? "Freelancer-Approved AI Recommendation"
                        : "Confirmed: Original Request"}
                  </span>
                  <ProvenanceChip kind="freelancer_approved" />
                  <span className="rounded-full bg-surface-sunken px-2.5 py-0.5 text-[11px] capitalize text-ink-2">
                    {d.completionStatus.replace("_", " ")}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}

        {pendingDeliverables.length > 0 && (
          <div className="space-y-2.5 border-t border-line pt-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-info">
                Suggested Deliverables from Interview (Needs Your Approval)
              </span>
              <ProvenanceChip kind="ai_suggestion" />
            </div>
            {pendingDeliverables.map((d) => (
              <div
                key={d.id}
                className="card-muted flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              >
                <div className="space-y-0.5">
                  <p className="text-sm font-medium text-ink">{d.title}</p>
                  {d.notes && <p className="text-xs text-muted">{d.notes}</p>}
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => approveDeliverable(d)}
                    className="btn-approve"
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => openRejectConfirm(`deliv-${d.id}`, d.title)}
                    className="btn-secondary"
                  >
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 3. Confirmed Client Requirements */}
      <section
        id="report-requirements"
        className="card scroll-mt-24 space-y-4 p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-ink">
              Confirmed Client Requirements (
              {confirmedOriginal.length + confirmedInterview.length})
            </h3>
            <p className="text-xs text-muted">
              Verified points from the initial request and client interview.
            </p>
          </div>
          {(confirmedOriginal.length > 0 || confirmedInterview.length > 0) && (
            <button
              type="button"
              onClick={() => setShowQuotes((v) => !v)}
              className="btn-secondary"
            >
              {showQuotes ? "Hide Quotes" : "Show Source Quotes"}
            </button>
          )}
        </div>

        {confirmedOriginal.length === 0 && confirmedInterview.length === 0 ? (
          <p className="text-xs text-muted">No confirmed requirements yet.</p>
        ) : (
          <ul className="space-y-2.5">
            {confirmedOriginal.map((item) => (
              <li
                key={item.id}
                className="flex flex-col gap-1 rounded-md border border-line bg-surface-muted px-4 py-3 text-sm text-ink"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>{item.statement}</span>
                  <ProvenanceChip kind="original_request" />
                </div>
                {showQuotes && item.sourceQuote && (
                  <p className="text-xs italic text-muted">
                    &ldquo;{item.sourceQuote}&rdquo;
                  </p>
                )}
              </li>
            ))}
            {confirmedInterview.map((item) => (
              <li
                key={item.id}
                className="flex flex-col gap-1 rounded-md border border-success/20 bg-success-soft px-4 py-3 text-sm text-ink"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>{item.statement}</span>
                  <ProvenanceChip kind="client_clarification" />
                </div>
                {showQuotes &&
                  (item.evidenceQuotes?.length > 0 || item.evidenceQuote) && (
                    <div className="space-y-0.5">
                      {(item.evidenceQuotes?.length > 0
                        ? item.evidenceQuotes
                        : [
                            {
                              turnNumber: item.turnNumber,
                              quote: item.evidenceQuote,
                            },
                          ]
                      ).map((q, qIdx) => (
                        <p key={qIdx} className="text-xs italic text-muted">
                          {q.turnNumber ? `Turn ${q.turnNumber}: ` : ""}&ldquo;
                          {q.quote}&rdquo;
                        </p>
                      ))}
                    </div>
                  )}
              </li>
            ))}
          </ul>
        )}

        {(uxMatches.length > 0 || techMatches.length > 0) && (
          <div className="grid grid-cols-1 gap-4 border-t border-line pt-4 text-xs sm:grid-cols-2">
            {uxMatches.length > 0 && (
              <div className="space-y-1.5">
                <span className="font-semibold text-ink-2">
                  Design &amp; UX Notes
                </span>
                <ul className="list-disc space-y-1 pl-4 text-muted">
                  {uxMatches.map((m) => (
                    <li key={m.id}>{m.statement}</li>
                  ))}
                </ul>
              </div>
            )}
            {techMatches.length > 0 && (
              <div className="space-y-1.5">
                <span className="font-semibold text-ink-2">
                  Technical Notes
                </span>
                <ul className="list-disc space-y-1 pl-4 text-muted">
                  {techMatches.map((m) => (
                    <li key={m.id}>{m.statement}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </section>

      {/* 4. AI Business Analyst Recommendations */}
      {visibleRecommendations.length > 0 && (
        <section
          id="report-recommendations"
          className="card scroll-mt-24 space-y-4 p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-ink">
                AI Recommendations ({visibleRecommendations.length})
              </h3>
              <p className="text-xs text-muted">
                Practical defaults and implementation proposals for incomplete
                details. Clearly AI-proposed, not client-confirmed.
              </p>
            </div>
            <ProvenanceChip kind="ai_suggestion" />
          </div>

          <div className="space-y-3">
            {visibleRecommendations.map((rec) => (
              <div
                key={rec.id}
                className="card-muted flex flex-wrap items-start justify-between gap-3 p-4"
              >
                <div className="max-w-2xl space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full border border-info/30 bg-info-soft px-2.5 py-0.5 text-[10px] font-semibold text-info">
                      {rec.category}
                    </span>
                    <span className="rounded-full border border-line bg-surface-muted px-2.5 py-0.5 text-[10px] font-medium text-muted">
                      {rec.status === "ai_resolved"
                        ? "AI-Resolved Default"
                        : "Awaiting Freelancer Decision"}
                    </span>
                  </div>
                  <p className="text-sm font-medium text-ink">
                    {rec.recommendation}
                  </p>
                  <p className="text-xs text-muted">
                    <strong className="text-ink-2">Why:</strong> {rec.rationale}
                  </p>
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => approveRecommendation(rec)}
                    className="btn-approve"
                  >
                    Approve to Scope
                  </button>
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() =>
                      openRejectConfirm(
                        `rec-${rec.id}`,
                        rec.recommendation.slice(0, 60),
                      )
                    }
                    className="btn-secondary"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 5. Consolidated Open Questions & Decisions Needed */}
      {openDecisionItems.length > 0 && (
        <section
          id="report-open-questions"
          className="card scroll-mt-24 space-y-3 p-6"
        >
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold text-ink">
                Open Questions &amp; Decisions Needed (
                {openDecisionItems.length})
              </h3>
              <p className="text-xs text-muted">
                Genuinely unresolved items prioritized by impact.
              </p>
            </div>
            <ProvenanceChip kind="unresolved" />
          </div>

          {onOpenClarifications && (
            <button
              type="button"
              onClick={onOpenClarifications}
              className="btn-secondary"
            >
              Record client answers
            </button>
          )}

          <ul className="space-y-2 text-xs text-ink-2">
            {openDecisionItems.map((item, idx) => (
              <li
                key={`u-dec-${idx}`}
                className="flex flex-wrap items-start justify-between gap-2 rounded-md border border-warning/20 bg-warning-soft px-3.5 py-2.5"
              >
                <div className="flex items-start gap-2.5">
                  <span
                    className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                      item.status === "critical_blocker" ||
                      item.impact === "high"
                        ? "bg-danger"
                        : "bg-warning"
                    }`}
                  />
                  <span>
                    <strong className="text-ink">{item.topic}</strong>
                    {item.detail ? ` — ${item.detail}` : ""}
                  </span>
                </div>
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                    item.status === "critical_blocker"
                      ? "border-danger/30 bg-danger-soft text-danger"
                      : "border-warning/30 bg-surface-muted text-warning"
                  }`}
                >
                  {item.status === "critical_blocker"
                    ? "Critical Blocker"
                    : "Awaiting Client Clarification"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* 6. Safe Extensible Additional Insights */}
      {safeInsightEntries.length > 0 && (
        <section
          id="report-insights"
          className="card scroll-mt-24 space-y-3 p-6"
        >
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold text-ink">
                Additional Insights
              </h3>
              <p className="text-xs text-muted">
                Supplementary observations surfaced by AI (informational only,
                not confirmed scope).
              </p>
            </div>
            <ProvenanceChip kind="ai_suggestion" />
          </div>
          <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
            {safeInsightEntries.map(([key, val]) => (
              <div
                key={key}
                className="rounded-md border border-line bg-surface-muted px-3.5 py-2.5"
              >
                <span className="font-semibold capitalize text-ink-2">
                  {key.replace(/([A-Z])/g, " $1").replace(/_/g, " ")}
                </span>
                <p className="mt-1 text-muted">
                  {Array.isArray(val) ? val.join(" · ") : String(val)}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      <ConfirmDialog
        isOpen={Boolean(confirm)}
        title={confirm?.title}
        description={confirm?.description}
        detail={confirm?.detail}
        confirmLabel={confirm?.confirmLabel}
        tone={confirm?.tone}
        isBusy={confirmBusy || isSaving}
        onConfirm={handleConfirm}
        onCancel={() => setConfirm(null)}
      />
    </div>
  );
}
