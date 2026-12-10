import { useMemo, useRef, useState } from "react";
import { getAttentionItems, getOutcomeFormState } from "../utils/uiHelpers.js";
import { useDialogFocus } from "../hooks/useDialogFocus.js";

export const PIPELINE_META = {
  new_project: {
    label: "New Project",
    badge: "border-line bg-surface-muted text-ink-2",
  },
  awaiting_client: {
    label: "Awaiting Client",
    badge: "border-info/30 bg-info-soft text-info",
  },
  interview_in_progress: {
    label: "Interview in Progress",
    badge: "border-warning/30 bg-warning-soft text-warning",
  },
  brief_ready: {
    label: "Brief Ready for Review",
    badge: "border-success/30 bg-success-soft text-success",
  },
  needs_attention: {
    label: "Needs Attention",
    badge: "border-danger/30 bg-danger-soft text-danger",
  },
  converted: {
    label: "Converted",
    badge: "border-success/30 bg-success-soft text-success",
  },
  rejected: {
    label: "Rejected",
    badge: "border-line bg-surface-sunken text-ink-2",
  },
};

export const REJECTION_REASON_LABELS = {
  budget_disagreement: "Budget disagreement",
  timeline_disagreement: "Timeline disagreement",
  chose_another_provider: "Client chose another provider",
  requirements_unsuitable: "Project requirements unsuitable",
  stopped_responding: "Client stopped responding",
  other: "Other",
};

const LINK_STATE_LABELS = {
  active: "Link Active",
  completed: "Interview Done",
  expired: "Link Expired",
  revoked: "Link Revoked",
  none: "No Link",
};

const PIPELINE_COLORS = {
  new_project: "#0f4c4c",
  awaiting_client: "#1f4f8b",
  interview_in_progress: "#8a5309",
  brief_ready: "#1c6b45",
  needs_attention: "#a02a22",
  converted: "#a85a18",
  rejected: "#68756f",
};

function MetricCell({ label, value, sub, accent = "text-brand" }) {
  return (
    <div className="bg-surface px-4 py-3.5 sm:px-5 sm:py-4">
      <span className="eyebrow text-[10px]">{label}</span>
      <p className={`mt-1.5 text-xl font-semibold tracking-tight ${accent}`}>
        {value}
      </p>
      <p className="mt-0.5 text-[11px] leading-snug text-muted">{sub}</p>
    </div>
  );
}

export default function DashboardView({
  dashboard,
  isLoading,
  error,
  onRefresh,
  onNewProject,
  onOpenProject,
  onUpdateOutcome,
}) {
  const [statusFilter, setStatusFilter] = useState("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [outcomeTarget, setOutcomeTarget] = useState(null);
  const [outcomeStatus, setOutcomeStatus] = useState("converted");
  const [rejectionReason, setRejectionReason] = useState("");
  const [rejectionNote, setRejectionNote] = useState("");
  const [legacyReasonMissing, setLegacyReasonMissing] = useState(false);
  const [isSavingOutcome, setIsSavingOutcome] = useState(false);
  const [outcomeError, setOutcomeError] = useState(null);
  const outcomeDialogRef = useRef(null);
  const outcomeFirstFieldRef = useRef(null);

  const overview = dashboard?.overview ?? {
    totalProjects: 0,
    interviewLinksCreated: 0,
    linksUsed: 0,
    linksOpened: 0,
    linksRevokedOrExpired: 0,
    convertedClients: 0,
    rejectedProjects: 0,
    decidedProjects: 0,
    conversionRate: null,
  };

  const funnel = dashboard?.funnel ?? {
    linkGenerated: 0,
    clientOpened: 0,
    clientCompleted: 0,
    freelancerReviewed: 0,
    converted: 0,
  };

  const rejectionBreakdown = dashboard?.rejectionBreakdown ?? [];
  const projects = dashboard?.projects ?? [];
  const allAttentionItems = getAttentionItems(projects, 50);
  const attentionItems = allAttentionItems.slice(0, 3);

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return projects.filter((p) => {
      if (statusFilter !== "all" && p.pipelineStatus !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        (p.clientLabel || "").toLowerCase().includes(q) ||
        (p.title || "").toLowerCase().includes(q)
      );
    });
  }, [projects, statusFilter, searchQuery]);

  const pipelineMix = useMemo(() => {
    const counts = new Map();
    for (const project of projects) {
      counts.set(
        project.pipelineStatus,
        (counts.get(project.pipelineStatus) || 0) + 1,
      );
    }
    const total = projects.length;
    let cursor = 0;
    const segments = [];
    for (const [key, count] of counts.entries()) {
      const start = total ? (cursor / total) * 360 : 0;
      cursor += count;
      const end = total ? (cursor / total) * 360 : 0;
      segments.push({
        key,
        count,
        color: PIPELINE_COLORS[key] || "#a78bfa",
        start,
        end,
      });
    }
    const gradient = segments.length
      ? `conic-gradient(${segments
          .map((s) => `${s.color} ${s.start}deg ${s.end}deg`)
          .join(", ")})`
      : "conic-gradient(#e4dfd4 0deg 360deg)";
    return { segments, gradient, total };
  }, [projects]);

  useDialogFocus({
    isOpen: Boolean(outcomeTarget),
    onClose: () => setOutcomeTarget(null),
    containerRef: outcomeDialogRef,
    initialFocusRef: outcomeFirstFieldRef,
  });

  const openOutcomeModal = (project) => {
    // F-13: never invent a rejection reason for a legacy inconsistent row.
    const form = getOutcomeFormState(project);
    setOutcomeTarget(project);
    setOutcomeStatus(form.status);
    setRejectionReason(form.rejectionReason);
    setRejectionNote(form.rejectionNote);
    setLegacyReasonMissing(form.missingRejectionReason);
    setOutcomeError(null);
  };

  const handleSaveOutcome = async (event) => {
    event.preventDefault();
    if (!outcomeTarget) return;
    if (outcomeStatus === "rejected" && !rejectionReason) {
      setOutcomeError("Select a rejection reason before saving.");
      return;
    }
    setIsSavingOutcome(true);
    setOutcomeError(null);
    try {
      await onUpdateOutcome(outcomeTarget.id, {
        outcomeStatus,
        ...(outcomeStatus === "rejected"
          ? {
              rejectionReason,
              rejectionNote: rejectionNote.trim() || null,
            }
          : {}),
      });
      setOutcomeTarget(null);
    } catch (err) {
      setOutcomeError(err.message);
    } finally {
      setIsSavingOutcome(false);
    }
  };

  const funnelSteps = [
    { label: "Interview Link Generated", value: funnel.linkGenerated },
    { label: "Client Opened Link", value: funnel.clientOpened },
    { label: "Client Completed Interview", value: funnel.clientCompleted },
    { label: "Freelancer Reviewed Brief", value: funnel.freelancerReviewed },
    { label: "Converted to Client", value: funnel.converted },
  ];
  const maxFunnel = Math.max(1, ...funnelSteps.map((s) => s.value));

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="eyebrow">Workspace Overview</span>
          <div className="mt-1 flex flex-wrap items-center gap-2.5">
            <h2 className="text-2xl font-semibold tracking-tight text-ink">
              Client Pipeline &amp; Briefs
            </h2>
          </div>
          <p className="mt-1 text-xs text-muted">
            Track every brief from raw request to confirmed client outcome.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onRefresh}
            disabled={isLoading}
            className="btn-secondary"
          >
            {isLoading ? "Refreshing..." : "Refresh"}
          </button>
          <button type="button" onClick={onNewProject} className="btn-primary">
            + New Project Request
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-md border border-danger/30 bg-danger-soft px-4 py-3 text-xs text-danger"
        >
          {error}
        </div>
      )}

      {/* A. The projects that need the freelancer next, when the data says so. */}
      {attentionItems.length > 0 && (
        <section className="card overflow-hidden border-warning/30">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-warning-soft px-5 py-3.5">
            <div>
              <span className="eyebrow text-warning">Needs your attention</span>
              <p className="mt-0.5 text-xs text-ink-2">
                {allAttentionItems.length} project
                {allAttentionItems.length === 1 ? "" : "s"} waiting on a
                decision from you.
              </p>
            </div>
            <span className="hidden rounded-full border border-warning/30 bg-surface px-2.5 py-0.5 text-[10px] font-medium uppercase tracking-wider text-warning sm:inline-block">
              Action first
            </span>
          </div>
          <ul className="divide-y divide-line">
            {attentionItems.map(({ project, reason, action }) => (
              <li
                key={`attention-${project.id}`}
                className="flex flex-col gap-2.5 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-medium text-brand">
                      {project.clientLabel || "Unlabeled Client"}
                    </span>
                    <span className="rounded-full border border-warning/30 bg-warning-soft px-2 py-0.5 text-[10px] font-medium text-warning">
                      {reason}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-sm font-semibold text-ink">
                    {project.title}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenProject(project.id)}
                  className="btn-secondary shrink-0"
                >
                  {action}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* B. Overview metrics: one surface, six real stored KPIs. */}
      <section className="card grid grid-cols-2 gap-px overflow-hidden bg-line sm:grid-cols-3 xl:grid-cols-6">
        <MetricCell
          label="Total Projects"
          value={overview.totalProjects}
          sub="Submitted briefs"
          accent="text-ink"
        />
        <MetricCell
          label="Links Created"
          value={overview.interviewLinksCreated}
          sub={`${overview.linksRevokedOrExpired} revoked / expired`}
          accent="text-brand"
        />
        <MetricCell
          label="Links Used"
          value={overview.linksUsed}
          sub={`${overview.linksOpened} opened by client`}
          accent="text-info"
        />
        <MetricCell
          label="Converted"
          value={overview.convertedClients}
          sub="Confirmed clients"
          accent="text-success"
        />
        <MetricCell
          label="Rejected"
          value={overview.rejectedProjects}
          sub="Declined / lost"
          accent="text-ink"
        />
        <MetricCell
          label="Conversion Rate"
          value={
            overview.conversionRate !== null
              ? `${overview.conversionRate}%`
              : "—"
          }
          sub={
            overview.decidedProjects > 0
              ? `Of ${overview.decidedProjects} decided`
              : "No decided outcomes yet"
          }
          accent="text-brand"
        />
      </section>

      {/* D & E. Conversion Funnel & Pipeline Mix */}
      <section className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <div className="card space-y-4 p-6 xl:col-span-7">
          <div className="flex items-center justify-between gap-2">
            <div>
              <span className="eyebrow">Conversion Insights</span>
              <h3 className="mt-1 text-base font-semibold text-ink">
                Client Progression Funnel
              </h3>
            </div>
            <span className="rounded-full border border-line bg-surface-muted px-3 py-1 text-[11px] text-muted">
              All time
            </span>
          </div>

          <div className="space-y-3">
            {funnelSteps.map((step) => {
              const widthPct = Math.round((step.value / maxFunnel) * 100);
              return (
                <div key={step.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted">{step.label}</span>
                    <span className="font-mono font-medium text-ink">
                      {step.value}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-surface-muted">
                    <div
                      className="h-full rounded-full bg-brand transition-all duration-300"
                      style={{
                        width: `${step.value > 0 ? Math.max(4, widthPct) : 0}%`,
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="card space-y-4 p-6 xl:col-span-5">
          <div>
            <span className="eyebrow">Pipeline Mix</span>
            <h3 className="mt-1 text-base font-semibold text-ink">
              Projects by Stage
            </h3>
          </div>

          <div className="flex flex-col items-center gap-5 sm:flex-row">
            <div
              className="relative flex h-36 w-36 shrink-0 items-center justify-center rounded-full"
              style={{ background: pipelineMix.gradient }}
              role="img"
              aria-label={`Pipeline distribution across ${pipelineMix.total} projects`}
            >
              <div className="flex h-24 w-24 flex-col items-center justify-center rounded-full bg-surface">
                <span className="text-xl font-semibold text-ink">
                  {pipelineMix.total}
                </span>
                <span className="text-[10px] uppercase tracking-wider text-muted">
                  Projects
                </span>
              </div>
            </div>

            <ul className="w-full space-y-1.5">
              {pipelineMix.segments.length === 0 ? (
                <li className="text-xs text-muted">No projects yet.</li>
              ) : (
                pipelineMix.segments.map((segment) => (
                  <li
                    key={segment.key}
                    className="flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="flex min-w-0 items-center gap-2 text-ink-2">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: segment.color }}
                      />
                      <span className="truncate">
                        {PIPELINE_META[segment.key]?.label || segment.key}
                      </span>
                    </span>
                    <span className="font-mono text-muted">
                      {segment.count}
                    </span>
                  </li>
                ))
              )}
            </ul>
          </div>

          <div className="border-t border-line pt-4">
            <div className="flex items-center justify-between text-xs">
              <span className="text-muted">Recorded loss reasons</span>
              <span className="font-mono text-ink-2">
                {overview.rejectedProjects}
              </span>
            </div>
            {rejectionBreakdown.length === 0 ? (
              <p className="mt-2 text-[11px] text-muted">
                No rejected projects recorded yet. When a project is marked
                rejected, its reason will be tracked here.
              </p>
            ) : (
              <ul className="mt-2 space-y-1.5">
                {rejectionBreakdown.map((entry) => (
                  <li
                    key={entry.reason}
                    className="flex items-center justify-between gap-2 text-[11px]"
                  >
                    <span className="text-muted">
                      {REJECTION_REASON_LABELS[entry.reason] || entry.reason}
                    </span>
                    <span className="rounded-full border border-line bg-surface-muted px-2 py-0.5 font-mono text-ink-2">
                      {entry.count}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </section>

      {/* B & C. Project Pipeline & Activity List */}
      <section className="card space-y-5 p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="eyebrow">Project Pipeline</span>
            <h3 className="mt-1 text-base font-semibold text-ink">
              Projects ({filteredProjects.length})
            </h3>
          </div>

          <div className="relative w-full sm:w-72">
            <label htmlFor="dashboard-search" className="sr-only">
              Search projects
            </label>
            <svg
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
              fill="none"
              viewBox="0 0 24 24"
              strokeWidth={1.8}
              stroke="currentColor"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="m21 21-4.35-4.35M17 11a6 6 0 1 1-12 0 6 6 0 0 1 12 0Z"
              />
            </svg>
            <input
              id="dashboard-search"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search client or project..."
              className="field-input pl-9 text-xs"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {[
            { key: "all", label: "All" },
            ...Object.entries(PIPELINE_META).map(([key, meta]) => ({
              key,
              label: meta.label,
            })),
          ].map((pill) => (
            <button
              key={pill.key}
              type="button"
              onClick={() => setStatusFilter(pill.key)}
              aria-pressed={statusFilter === pill.key}
              className={`rounded-md border px-3 py-1.5 text-[11px] font-medium transition ${
                statusFilter === pill.key
                  ? "tab-active"
                  : "border-line bg-surface-muted text-muted hover:bg-surface-muted hover:text-ink"
              }`}
            >
              {pill.label}
            </button>
          ))}
        </div>

        {filteredProjects.length === 0 ? (
          <div className="space-y-3 rounded-md border border-line bg-surface-muted p-8 text-center">
            <p className="text-sm text-ink-2">
              {projects.length === 0
                ? "No projects in this workspace yet."
                : "No projects match the current filter."}
            </p>
            {projects.length === 0 && (
              <button
                type="button"
                onClick={onNewProject}
                className="btn-primary"
              >
                Create Your First Project Brief
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-2.5">
            {filteredProjects.map((project) => {
              const pMeta =
                PIPELINE_META[project.pipelineStatus] ||
                PIPELINE_META.new_project;
              const inconsistentRejection =
                project.outcomeStatus === "rejected" &&
                !project.rejectionReason;
              return (
                <article
                  key={project.id}
                  className="card-muted flex flex-col gap-4 p-4 lg:flex-row lg:items-center lg:justify-between"
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-medium text-brand">
                        {project.clientLabel || "Unlabeled Client"}
                      </span>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-[10px] font-medium ${pMeta.badge}`}
                      >
                        {pMeta.label}
                      </span>
                      <span className="rounded-full border border-line bg-surface-muted px-2.5 py-0.5 text-[10px] text-muted">
                        {LINK_STATE_LABELS[project.linkState] || "No Link"}
                      </span>
                    </div>

                    <h4 className="truncate text-sm font-semibold text-ink">
                      {project.title}
                    </h4>

                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted">
                      <span>
                        Created{" "}
                        {new Date(project.createdAt).toLocaleDateString()}
                      </span>
                      <span>
                        Last activity{" "}
                        {new Date(project.lastActivityAt).toLocaleDateString()}
                      </span>
                      {project.outcomeStatus === "rejected" &&
                        project.rejectionReason && (
                          <span className="text-danger">
                            Reason:{" "}
                            {REJECTION_REASON_LABELS[project.rejectionReason] ||
                              project.rejectionReason}
                          </span>
                        )}
                      {inconsistentRejection && (
                        <span className="text-warning">
                          Rejected without a recorded reason
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openOutcomeModal(project)}
                      className="btn-secondary"
                    >
                      {project.outcomeStatus
                        ? "Edit Outcome"
                        : "Record Outcome"}
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenProject(project.id)}
                      className="btn-primary"
                    >
                      Open Brief
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Outcome / Rejection Modal */}
      {outcomeTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4 "
          onClick={() => setOutcomeTarget(null)}
        >
          <form
            ref={outcomeDialogRef}
            onSubmit={handleSaveOutcome}
            role="dialog"
            aria-modal="true"
            aria-labelledby="outcome-dialog-title"
            tabIndex={-1}
            onClick={(event) => event.stopPropagation()}
            className="card w-full max-w-md space-y-4 p-6 outline-none"
          >
            <div>
              <span className="eyebrow">Project Outcome</span>
              <h3
                id="outcome-dialog-title"
                className="mt-1 text-lg font-semibold text-ink"
              >
                {outcomeTarget.title}
              </h3>
            </div>

            {legacyReasonMissing && (
              <div
                role="alert"
                className="rounded-md border border-warning/30 bg-warning-soft px-4 py-3 text-xs text-warning"
              >
                This project is marked rejected but has no recorded reason.
                Select a reason below to repair the record — no value has been
                pre-filled for you.
              </div>
            )}

            <fieldset className="space-y-2">
              <legend className="sr-only">Project outcome</legend>
              <div className="flex gap-2">
                {[
                  { val: "converted", label: "Converted to Client" },
                  { val: "rejected", label: "Rejected / Lost" },
                ].map((opt) => (
                  <label
                    key={opt.val}
                    className={`flex flex-1 cursor-pointer items-center justify-center gap-2 rounded-md border px-3 py-2 text-xs font-medium transition ${
                      outcomeStatus === opt.val
                        ? "border-brand/60 bg-brand-soft text-brand"
                        : "border-line bg-surface-muted text-ink-2 hover:bg-surface-muted"
                    }`}
                  >
                    <input
                      ref={
                        opt.val === "converted"
                          ? outcomeFirstFieldRef
                          : undefined
                      }
                      type="radio"
                      name="outcomeStatus"
                      value={opt.val}
                      checked={outcomeStatus === opt.val}
                      onChange={() => setOutcomeStatus(opt.val)}
                      className="h-3.5 w-3.5 accent-brand"
                    />
                    {opt.label}
                  </label>
                ))}
              </div>
            </fieldset>

            {outcomeStatus === "rejected" && (
              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="rejection-reason"
                    className="mb-1 block text-xs font-medium text-ink-2"
                  >
                    Rejection Reason
                  </label>
                  <select
                    id="rejection-reason"
                    value={rejectionReason}
                    onChange={(e) => {
                      setRejectionReason(e.target.value);
                      if (e.target.value) setLegacyReasonMissing(false);
                    }}
                    className="field-input text-xs"
                  >
                    <option value="" disabled>
                      Select a reason...
                    </option>
                    {Object.entries(REJECTION_REASON_LABELS).map(
                      ([val, label]) => (
                        <option
                          key={val}
                          value={val}
                          className="bg-surface text-ink"
                        >
                          {label}
                        </option>
                      ),
                    )}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="rejection-note"
                    className="mb-1 block text-xs font-medium text-ink-2"
                  >
                    Short Explanation (Optional)
                  </label>
                  <textarea
                    id="rejection-note"
                    rows={3}
                    maxLength={500}
                    value={rejectionNote}
                    onChange={(e) => setRejectionNote(e.target.value)}
                    placeholder="Why did this project not move forward?"
                    className="field-input resize-y text-xs"
                  />
                </div>
              </div>
            )}

            {outcomeError && (
              <p role="alert" className="text-xs text-danger">
                {outcomeError}
              </p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setOutcomeTarget(null)}
                className="btn-secondary"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={
                  isSavingOutcome ||
                  (outcomeStatus === "rejected" && !rejectionReason)
                }
                className="btn-primary disabled:cursor-not-allowed disabled:opacity-40"
              >
                {isSavingOutcome ? "Saving..." : "Save Outcome"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
