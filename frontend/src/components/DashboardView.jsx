import { useMemo, useState } from 'react';

export const PIPELINE_META = {
  new_project: {
    label: 'New Project',
    badge: 'border-slate-200 bg-slate-100 text-slate-700',
  },
  awaiting_client: {
    label: 'Awaiting Client',
    badge: 'border-sky-200 bg-sky-50 text-sky-700',
  },
  interview_in_progress: {
    label: 'Interview in Progress',
    badge: 'border-amber-200 bg-amber-50 text-amber-700',
  },
  brief_ready: {
    label: 'Brief Ready for Review',
    badge: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  },
  needs_attention: {
    label: 'Needs Attention',
    badge: 'border-rose-200 bg-rose-50 text-rose-700',
  },
  converted: {
    label: 'Converted',
    badge: 'border-emerald-300 bg-emerald-100 text-emerald-800',
  },
  rejected: {
    label: 'Rejected',
    badge: 'border-slate-300 bg-slate-200/80 text-slate-700',
  },
};

export const REJECTION_REASON_LABELS = {
  budget_disagreement: 'Budget disagreement',
  timeline_disagreement: 'Timeline disagreement',
  chose_another_provider: 'Client chose another provider',
  requirements_unsuitable: 'Project requirements unsuitable',
  stopped_responding: 'Client stopped responding',
  other: 'Other',
};

const LINK_STATE_LABELS = {
  active: 'Link Active',
  completed: 'Interview Done',
  expired: 'Link Expired',
  revoked: 'Link Revoked',
  none: 'No Link',
};

export default function DashboardView({
  dashboard,
  isLoading,
  error,
  onRefresh,
  onNewProject,
  onOpenProject,
  onUpdateOutcome,
}) {
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [outcomeTarget, setOutcomeTarget] = useState(null);
  const [outcomeStatus, setOutcomeStatus] = useState('converted');
  const [rejectionReason, setRejectionReason] = useState('budget_disagreement');
  const [rejectionNote, setRejectionNote] = useState('');
  const [isSavingOutcome, setIsSavingOutcome] = useState(false);
  const [outcomeError, setOutcomeError] = useState(null);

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

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return projects.filter((p) => {
      if (statusFilter !== 'all' && p.pipelineStatus !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        (p.clientLabel || '').toLowerCase().includes(q) ||
        (p.title || '').toLowerCase().includes(q)
      );
    });
  }, [projects, statusFilter, searchQuery]);

  const openOutcomeModal = (project) => {
    setOutcomeTarget(project);
    setOutcomeStatus(project.outcomeStatus === 'rejected' ? 'rejected' : 'converted');
    setRejectionReason(project.rejectionReason || 'budget_disagreement');
    setRejectionNote(project.rejectionNote || '');
    setOutcomeError(null);
  };

  const handleSaveOutcome = async (event) => {
    event.preventDefault();
    if (!outcomeTarget) return;
    setIsSavingOutcome(true);
    setOutcomeError(null);
    try {
      await onUpdateOutcome(outcomeTarget.id, {
        outcomeStatus,
        ...(outcomeStatus === 'rejected'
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
    { label: 'Interview Link Generated', value: funnel.linkGenerated },
    { label: 'Client Opened Link', value: funnel.clientOpened },
    { label: 'Client Completed Interview', value: funnel.clientCompleted },
    { label: 'Freelancer Reviewed Brief', value: funnel.freelancerReviewed },
    { label: 'Converted to Client', value: funnel.converted },
  ];
  const maxFunnel = Math.max(1, ...funnelSteps.map((s) => s.value));

  return (
    <div className="space-y-8">
      {/* Header Row */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="section-label">Workspace Overview</span>
          <h2 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
            Client Pipeline &amp; Briefs
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onRefresh}
            disabled={isLoading}
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 shadow-sm transition hover:bg-slate-50 disabled:opacity-50"
          >
            {isLoading ? 'Refreshing...' : 'Refresh'}
          </button>
          <button
            type="button"
            onClick={onNewProject}
            className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-medium text-white shadow-sm transition hover:bg-slate-800"
          >
            + New Project Request
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700"
        >
          {error}
        </div>
      )}

      {/* A. Overview Metrics (6 real stored KPIs) */}
      <section className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
        <div className="glass-panel p-4">
          <span className="section-label block text-[10px]">Total Projects</span>
          <p className="mt-2 text-2xl font-semibold text-slate-900">{overview.totalProjects}</p>
          <p className="mt-1 text-[11px] text-slate-500">Submitted briefs</p>
        </div>

        <div className="glass-panel p-4">
          <span className="section-label block text-[10px]">Links Created</span>
          <p className="mt-2 text-2xl font-semibold text-slate-900">
            {overview.interviewLinksCreated}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            {overview.linksRevokedOrExpired} revoked / expired
          </p>
        </div>

        <div className="glass-panel p-4">
          <span className="section-label block text-[10px]">Links Used</span>
          <p className="mt-2 text-2xl font-semibold text-slate-900">{overview.linksUsed}</p>
          <p className="mt-1 text-[11px] text-slate-500">
            {overview.linksOpened} opened by client
          </p>
        </div>

        <div className="glass-panel p-4">
          <span className="section-label block text-[10px]">Converted</span>
          <p className="mt-2 text-2xl font-semibold text-emerald-600">
            {overview.convertedClients}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">Confirmed clients</p>
        </div>

        <div className="glass-panel p-4">
          <span className="section-label block text-[10px]">Rejected</span>
          <p className="mt-2 text-2xl font-semibold text-slate-700">
            {overview.rejectedProjects}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">Declined / lost</p>
        </div>

        <div className="glass-panel p-4">
          <span className="section-label block text-[10px]">Conversion Rate</span>
          <p className="mt-2 text-2xl font-semibold text-sky-600">
            {overview.conversionRate !== null ? `${overview.conversionRate}%` : '—'}
          </p>
          <p className="mt-1 text-[11px] text-slate-500">
            {overview.decidedProjects > 0
              ? `Of ${overview.decidedProjects} decided`
              : 'No decided outcomes yet'}
          </p>
        </div>
      </section>

      {/* D & E. Conversion Funnel & Rejection Insights */}
      <section className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="glass-panel p-6 lg:col-span-7 space-y-4">
          <div>
            <span className="section-label">Conversion Insights</span>
            <h3 className="mt-1 text-base font-semibold text-slate-900">
              Client Progression Funnel
            </h3>
          </div>

          <div className="space-y-3">
            {funnelSteps.map((step) => {
              const widthPct = Math.round((step.value / maxFunnel) * 100);
              return (
                <div key={step.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-600">{step.label}</span>
                    <span className="font-mono font-medium text-slate-800">{step.value}</span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                    <div
                      className="h-full rounded-full bg-sky-500 transition-all duration-300"
                      style={{ width: `${step.value > 0 ? Math.max(4, widthPct) : 0}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="glass-panel p-6 lg:col-span-5 space-y-4">
          <div>
            <span className="section-label">Rejection Insights</span>
            <h3 className="mt-1 text-base font-semibold text-slate-900">
              Recorded Loss Reasons
            </h3>
          </div>

          {rejectionBreakdown.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-5 text-xs text-slate-500">
              No rejected projects recorded yet. When a project is marked rejected, its reason will be tracked here.
            </div>
          ) : (
            <div className="space-y-2.5">
              {rejectionBreakdown.map((entry) => (
                <div
                  key={entry.reason}
                  className="glass-card flex items-center justify-between px-4 py-2.5 text-xs"
                >
                  <span className="text-slate-700">
                    {REJECTION_REASON_LABELS[entry.reason] || entry.reason}
                  </span>
                  <span className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 font-mono text-slate-700">
                    {entry.count}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* B & C. Project Pipeline & Activity List */}
      <section className="glass-panel p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <span className="section-label">Project Pipeline</span>
            <h3 className="mt-1 text-base font-semibold text-slate-900">
              Projects ({filteredProjects.length})
            </h3>
          </div>

          <div className="w-full sm:w-64">
            <label htmlFor="dashboard-search" className="sr-only">
              Search projects
            </label>
            <input
              id="dashboard-search"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search client or project..."
              className="glass-input text-xs"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {[
            { key: 'all', label: 'All' },
            ...Object.entries(PIPELINE_META).map(([key, meta]) => ({
              key,
              label: meta.label,
            })),
          ].map((pill) => (
            <button
              key={pill.key}
              type="button"
              onClick={() => setStatusFilter(pill.key)}
              className={`rounded-xl border px-3 py-1.5 text-[11px] font-medium transition ${
                statusFilter === pill.key
                  ? 'glow-active'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {pill.label}
            </button>
          ))}
        </div>

        {filteredProjects.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-8 text-center space-y-3">
            <p className="text-sm text-slate-600">
              {projects.length === 0
                ? 'No projects in this workspace yet.'
                : 'No projects match the current filter.'}
            </p>
            {projects.length === 0 && (
              <button
                type="button"
                onClick={onNewProject}
                className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800"
              >
                Create Your First Project Brief
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            {filteredProjects.map((project) => {
              const pMeta =
                PIPELINE_META[project.pipelineStatus] || PIPELINE_META.new_project;
              return (
                <article
                  key={project.id}
                  className="glass-card flex flex-col gap-4 p-4 lg:flex-row lg:items-center lg:justify-between"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-medium text-sky-700">
                        {project.clientLabel || 'Unlabeled Client'}
                      </span>
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-[10px] font-medium ${pMeta.badge}`}
                      >
                        {pMeta.label}
                      </span>
                      <span className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[10px] text-slate-500">
                        {LINK_STATE_LABELS[project.linkState] || 'No Link'}
                      </span>
                    </div>

                    <h4 className="truncate text-sm font-semibold text-slate-900">
                      {project.title}
                    </h4>

                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500">
                      <span>
                        Created {new Date(project.createdAt).toLocaleDateString()}
                      </span>
                      <span>
                        Last activity{' '}
                        {new Date(project.lastActivityAt).toLocaleDateString()}
                      </span>
                      {project.outcomeStatus === 'rejected' && project.rejectionReason && (
                        <span className="text-rose-600">
                          Reason:{' '}
                          {REJECTION_REASON_LABELS[project.rejectionReason] ||
                            project.rejectionReason}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openOutcomeModal(project)}
                      className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      {project.outcomeStatus ? 'Edit Outcome' : 'Record Outcome'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenProject(project.id)}
                      className="rounded-xl bg-slate-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/25 p-4 backdrop-blur-sm">
          <form
            onSubmit={handleSaveOutcome}
            className="glass-panel w-full max-w-md p-6 space-y-4"
          >
            <div>
              <span className="section-label">Project Outcome</span>
              <h3 className="mt-1 text-lg font-semibold text-slate-900">
                {outcomeTarget.title}
              </h3>
            </div>

            <div className="flex gap-2">
              {[
                { val: 'converted', label: 'Converted to Client' },
                { val: 'rejected', label: 'Rejected / Lost' },
              ].map((opt) => (
                <button
                  key={opt.val}
                  type="button"
                  onClick={() => setOutcomeStatus(opt.val)}
                  className={`flex-1 rounded-xl border px-3 py-2 text-xs font-medium transition ${
                    outcomeStatus === opt.val
                      ? 'glow-active'
                      : 'border-slate-200 bg-white text-slate-600'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            {outcomeStatus === 'rejected' && (
              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="rejection-reason"
                    className="mb-1 block text-xs font-medium text-slate-700"
                  >
                    Rejection Reason
                  </label>
                  <select
                    id="rejection-reason"
                    value={rejectionReason}
                    onChange={(e) => setRejectionReason(e.target.value)}
                    className="glass-input text-xs"
                  >
                    {Object.entries(REJECTION_REASON_LABELS).map(([val, label]) => (
                      <option key={val} value={val}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="rejection-note"
                    className="mb-1 block text-xs font-medium text-slate-700"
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
                    className="glass-input resize-y text-xs"
                  />
                </div>
              </div>
            )}

            {outcomeError && (
              <p className="text-xs text-rose-600">{outcomeError}</p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setOutcomeTarget(null)}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs text-slate-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSavingOutcome}
                className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {isSavingOutcome ? 'Saving...' : 'Save Outcome'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
