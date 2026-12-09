import { useState } from 'react';
import { REJECTION_REASON_LABELS } from './DashboardView.jsx';

const PROVENANCE_BADGES = {
  original_request: {
    label: 'From Original Request',
    style: 'border-slate-200 bg-slate-100 text-slate-700',
  },
  client_clarification: {
    label: 'Confirmed by Client',
    style: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  },
  ai_suggestion: {
    label: 'Suggested by AI',
    style: 'border-sky-200 bg-sky-50 text-sky-700',
  },
  freelancer_approved: {
    label: 'Approved by Freelancer',
    style: 'border-emerald-300 bg-emerald-100 text-emerald-800',
  },
  unresolved: {
    label: 'Still Unresolved',
    style: 'border-amber-200 bg-amber-50 text-amber-700',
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
}) {
  const [showQuotes, setShowQuotes] = useState(false);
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
    (rec) => !rejectedKeys.has(`rec-${rec.id}`)
  );

  // Safely filter extensible additionalInsights for display (primitives or string arrays only)
  const safeInsightEntries = Object.entries(session?.report?.additionalInsights || {})
    .filter(([, val]) => {
      if (typeof val === 'string' && val.trim()) return true;
      if (typeof val === 'number' || typeof val === 'boolean') return true;
      if (Array.isArray(val) && val.every((x) => typeof x === 'string' && x.trim())) return val.length > 0;
      return false;
    })
    .slice(0, 8);

  const unclearInterviewFacts = (session?.turns ?? []).flatMap((t) =>
    (t.extractedFacts ?? []).filter((f) => f.status === 'unclear')
  );

  // Deduplicate open decisions cleanly for display
  const openDecisionItems = (() => {
    const items = [];
    const seen = new Set();
    const pushUnique = (topic, detail, status = 'awaiting_client_clarification', impact = 'medium') => {
      const key = topic.trim().toLowerCase().replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, ' ');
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
        pushUnique(s, null, 'awaiting_client_clarification', 'medium');
      }
    }
    for (const u of unclearInterviewFacts) {
      pushUnique(u.statement, u.ambiguity || null, 'awaiting_client_clarification', 'medium');
    }
    if (items.length === 0) {
      for (const m of missingOriginal) {
        pushUnique(`${m.topic}: ${m.reason}`, null, 'awaiting_client_clarification', 'medium');
      }
      for (const u of unclearOriginal) {
        pushUnique(u.statement, u.ambiguity, 'awaiting_client_clarification', 'medium');
      }
    }
    return items;
  })();

  const deliverables = brief.editableBrief?.deliverables ?? [];
  const existingDeliverableTitles = new Set(
    deliverables.map((d) => d.title.trim().toLowerCase())
  );
  const pendingDeliverables = (pending?.deliverables ?? []).filter(
    (d) =>
      !rejectedKeys.has(`deliv-${d.id}`) &&
      !existingDeliverableTitles.has(d.title.trim().toLowerCase())
  );

  const uxMatches = [
    ...confirmedOriginal.filter((f) =>
      /\b(mobile|responsive|simple|easy|ux|design|portal|dropdown|ui)\b/i.test(f.statement)
    ),
    ...confirmedInterview.filter((f) =>
      /\b(mobile|responsive|simple|easy|ux|design|portal|dropdown|ui)\b/i.test(f.statement)
    ),
  ];

  const techMatches = [
    ...confirmedOriginal.filter((f) =>
      /\b(api|auth|login|email code|pdf|web|database|integration|ssl|security)\b/i.test(
        f.statement
      )
    ),
    ...confirmedInterview.filter((f) =>
      /\b(api|auth|login|email code|pdf|web|database|integration|ssl|security)\b/i.test(
        f.statement
      )
    ),
  ];

  return (
    <div className="space-y-6">
      {/* Report Header & Actions */}
      <section className="glass-panel p-6 flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="section-label">Final Client Requirements Report</span>
            {brief.briefReviewedAt ? (
              <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-medium text-emerald-700">
                Reviewed {new Date(brief.briefReviewedAt).toLocaleDateString()}
              </span>
            ) : (
              <span className="rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[10px] font-medium text-amber-700">
                Pending Freelancer Review
              </span>
            )}
            {brief.outcomeStatus && (
              <span className="rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-[10px] font-medium text-slate-700">
                Outcome: {brief.outcomeStatus === 'converted' ? 'Converted' : 'Rejected'}
                {brief.rejectionReason
                  ? ` (${REJECTION_REASON_LABELS[brief.rejectionReason] || brief.rejectionReason})`
                  : ''}
              </span>
            )}
          </div>
          <h2 className="text-xl font-semibold text-slate-900">
            {brief.editableBrief?.title}
          </h2>
          <p className="text-xs text-slate-500">
            Synthesized from immutable request evidence, client interview responses, and freelancer-approved scope.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!brief.briefReviewedAt && (
            <button
              type="button"
              disabled={isSaving}
              onClick={onMarkReviewed}
              className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-medium text-emerald-800 hover:bg-emerald-100 disabled:opacity-50"
            >
              Mark Brief Reviewed
            </button>
          )}
          <button
            type="button"
            onClick={onOpenEditor}
            className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Edit Brief
          </button>
          <button
            type="button"
            onClick={onOpenTranscript}
            className="rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-slate-800"
          >
            Interview &amp; Transcript
          </button>
        </div>
      </section>

      {/* Pending AI Suggestions Banner (Require Explicit Approval) */}
      {pending &&
        ((pending.title &&
          pending.title !== brief.editableBrief?.title &&
          !rejectedKeys.has('suggestion-title')) ||
          (pending.summary &&
            pending.summary !== brief.editableBrief?.summary &&
            !rejectedKeys.has('suggestion-summary'))) && (
          <section className="rounded-2xl border border-sky-200 bg-sky-50/80 p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="section-label text-sky-700">
                AI Suggestions · Approval Required
              </span>
              <ProvenanceChip kind="ai_suggestion" />
            </div>

            {pending.title &&
              pending.title !== brief.editableBrief?.title &&
              !rejectedKeys.has('suggestion-title') && (
                <div className="glass-card p-3.5 flex flex-wrap items-center justify-between gap-3 bg-white">
                  <div className="text-xs">
                    <span className="section-label text-[10px]">Suggested Title</span>
                    <p className="mt-0.5 text-sm font-medium text-slate-900">{pending.title}</p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={async () => {
                        const ok = await onApproveSuggestion({ title: pending.title });
                        if (ok) await onRejectSuggestion('suggestion-title');
                      }}
                      className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => onRejectSuggestion('suggestion-title')}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-50"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              )}

            {pending.summary &&
              pending.summary !== brief.editableBrief?.summary &&
              !rejectedKeys.has('suggestion-summary') && (
                <div className="glass-card p-3.5 flex flex-wrap items-start justify-between gap-3 bg-white">
                  <div className="max-w-2xl text-xs">
                    <span className="section-label text-[10px]">Suggested Summary</span>
                    <p className="mt-0.5 text-sm text-slate-700">{pending.summary}</p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={async () => {
                        const ok = await onApproveSuggestion({ summary: pending.summary });
                        if (ok) await onRejectSuggestion('suggestion-summary');
                      }}
                      className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => onRejectSuggestion('suggestion-summary')}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-50"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              )}
          </section>
        )}

      {/* 1. Project Overview & Established Context */}
      <section className="glass-panel p-6 space-y-4">
        <div>
          <h3 className="text-base font-semibold text-slate-900">Project Overview</h3>
          <p className="mt-2 text-sm leading-relaxed text-slate-700">
            {brief.editableBrief?.summary}
          </p>
        </div>

        {(ctx.mainObjective || ctx.targetAudience || ctx.projectType || ctx.deadline || ctx.budget || ctx.existingMaterials) && (
          <div className="grid grid-cols-1 gap-3 border-t border-slate-100 pt-4 sm:grid-cols-2 lg:grid-cols-3 text-xs">
            {ctx.projectType && (
              <div className="rounded-xl bg-slate-50/80 px-3.5 py-2.5">
                <span className="text-[11px] font-medium text-slate-400">Project Type</span>
                <p className="mt-0.5 font-medium text-slate-800">{ctx.projectType}</p>
              </div>
            )}
            {ctx.mainObjective && (
              <div className="rounded-xl bg-slate-50/80 px-3.5 py-2.5">
                <span className="text-[11px] font-medium text-slate-400">Business Goal</span>
                <p className="mt-0.5 font-medium text-slate-800">{ctx.mainObjective}</p>
              </div>
            )}
            {ctx.targetAudience && (
              <div className="rounded-xl bg-slate-50/80 px-3.5 py-2.5">
                <span className="text-[11px] font-medium text-slate-400">Target Audience</span>
                <p className="mt-0.5 font-medium text-slate-800">{ctx.targetAudience}</p>
              </div>
            )}
            {ctx.deadline && (
              <div className="rounded-xl bg-slate-50/80 px-3.5 py-2.5">
                <span className="text-[11px] font-medium text-slate-400">Target Timeline</span>
                <p className="mt-0.5 font-medium text-slate-800">{ctx.deadline}</p>
              </div>
            )}
            {ctx.budget && (
              <div className="rounded-xl bg-slate-50/80 px-3.5 py-2.5">
                <span className="text-[11px] font-medium text-slate-400">Stated Budget</span>
                <p className="mt-0.5 font-medium text-slate-800">{ctx.budget}</p>
              </div>
            )}
            {ctx.existingMaterials && (
              <div className="rounded-xl bg-slate-50/80 px-3.5 py-2.5">
                <span className="text-[11px] font-medium text-slate-400">Existing Materials</span>
                <p className="mt-0.5 font-medium text-slate-800">{ctx.existingMaterials}</p>
              </div>
            )}
          </div>
        )}
      </section>

      {/* 2. Deliverables & Approved Scope */}
      <section className="glass-panel p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Deliverables ({deliverables.length})
            </h3>
            <p className="text-xs text-slate-500">
              Only confirmed, freelancer-approved deliverables appear in the active scope.
            </p>
          </div>
        </div>

        {deliverables.length === 0 ? (
          <p className="text-xs text-slate-500">No approved deliverables yet.</p>
        ) : (
          <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200/80 bg-white/60">
            {deliverables.map((d) => (
              <li
                key={d.id}
                className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              >
                <div className="space-y-0.5">
                  <p className="text-sm font-medium text-slate-900">{d.title}</p>
                  {d.notes && <p className="text-xs text-slate-500">{d.notes}</p>}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[10px] font-medium text-slate-700">
                    {d.sourceType === 'client_clarification'
                      ? 'Confirmed: Client Interview'
                      : d.sourceType === 'ai_recommendation'
                        ? 'Freelancer-Approved AI Recommendation'
                        : 'Confirmed: Original Request'}
                  </span>
                  <ProvenanceChip kind="freelancer_approved" />
                  <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] capitalize text-slate-600">
                    {d.completionStatus.replace('_', ' ')}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}

        {pendingDeliverables.length > 0 && (
          <div className="border-t border-slate-100 pt-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-sky-800">
                Suggested Deliverables from Interview (Needs Your Approval)
              </span>
              <ProvenanceChip kind="ai_suggestion" />
            </div>
            {pendingDeliverables.map((d) => (
              <div
                key={d.id}
                className="glass-card flex flex-wrap items-center justify-between gap-3 px-4 py-3"
              >
                <div className="space-y-0.5">
                  <p className="text-sm font-medium text-slate-900">{d.title}</p>
                  {d.notes && <p className="text-xs text-slate-500">{d.notes}</p>}
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={async () => {
                      const ok = await onApproveSuggestion({
                        deliverables: [
                          ...deliverables,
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
                      });
                      if (ok) await onRejectSuggestion(`deliv-${d.id}`);
                    }}
                    className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => onRejectSuggestion(`deliv-${d.id}`)}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-50"
                  >
                    Reject
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* 3. Confirmed Client Requirements (Clean Scannable List) */}
      <section className="glass-panel p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              Confirmed Client Requirements ({confirmedOriginal.length + confirmedInterview.length})
            </h3>
            <p className="text-xs text-slate-500">
              Verified points from the initial request and client interview.
            </p>
          </div>
          {(confirmedOriginal.length > 0 || confirmedInterview.length > 0) && (
            <button
              type="button"
              onClick={() => setShowQuotes((v) => !v)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              {showQuotes ? 'Hide Quotes' : 'Show Source Quotes'}
            </button>
          )}
        </div>

        {confirmedOriginal.length === 0 && confirmedInterview.length === 0 ? (
          <p className="text-xs text-slate-500">No confirmed requirements yet.</p>
        ) : (
          <ul className="space-y-2.5">
            {confirmedOriginal.map((item) => (
              <li
                key={item.id}
                className="flex flex-col gap-1 rounded-xl border border-slate-200/70 bg-white/60 px-4 py-3 text-sm text-slate-800"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>{item.statement}</span>
                  <ProvenanceChip kind="original_request" />
                </div>
                {showQuotes && item.sourceQuote && (
                  <p className="text-xs italic text-slate-500">&ldquo;{item.sourceQuote}&rdquo;</p>
                )}
              </li>
            ))}
            {confirmedInterview.map((item) => (
              <li
                key={item.id}
                className="flex flex-col gap-1 rounded-xl border border-emerald-200/70 bg-emerald-50/30 px-4 py-3 text-sm text-slate-800"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>{item.statement}</span>
                  <ProvenanceChip kind="client_clarification" />
                </div>
                {showQuotes && (item.evidenceQuotes?.length > 0 || item.evidenceQuote) && (
                  <div className="space-y-0.5">
                    {(item.evidenceQuotes?.length > 0
                      ? item.evidenceQuotes
                      : [{ turnNumber: item.turnNumber, quote: item.evidenceQuote }]
                    ).map((q, qIdx) => (
                      <p key={qIdx} className="text-xs italic text-slate-500">
                        {q.turnNumber ? `Turn ${q.turnNumber}: ` : ''}&ldquo;{q.quote}&rdquo;
                      </p>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}

        {(uxMatches.length > 0 || techMatches.length > 0) && (
          <div className="grid grid-cols-1 gap-4 border-t border-slate-100 pt-4 sm:grid-cols-2 text-xs">
            {uxMatches.length > 0 && (
              <div className="space-y-1.5">
                <span className="font-semibold text-slate-700">Design &amp; UX Notes</span>
                <ul className="space-y-1 text-slate-600 list-disc pl-4">
                  {uxMatches.map((m) => (
                    <li key={m.id}>{m.statement}</li>
                  ))}
                </ul>
              </div>
            )}
            {techMatches.length > 0 && (
              <div className="space-y-1.5">
                <span className="font-semibold text-slate-700">Technical Notes</span>
                <ul className="space-y-1 text-slate-600 list-disc pl-4">
                  {techMatches.map((m) => (
                    <li key={m.id}>{m.statement}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </section>

      {/* 4. AI Business Analyst Recommendations (Awaiting Freelancer Decision) */}
      {visibleRecommendations.length > 0 && (
        <section className="glass-panel p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                AI Recommendations ({visibleRecommendations.length})
              </h3>
              <p className="text-xs text-slate-500">
                Practical defaults and implementation proposals for incomplete details. Clearly AI-proposed, not client-confirmed.
              </p>
            </div>
            <ProvenanceChip kind="ai_suggestion" />
          </div>

          <div className="space-y-3">
            {visibleRecommendations.map((rec) => (
              <div
                key={rec.id}
                className="glass-card flex flex-wrap items-start justify-between gap-3 p-4"
              >
                <div className="max-w-2xl space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-[10px] font-semibold text-sky-800">
                      {rec.category}
                    </span>
                    <span className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[10px] font-medium text-slate-600">
                      {rec.status === 'ai_resolved'
                        ? 'AI-Resolved Default'
                        : 'Awaiting Freelancer Decision'}
                    </span>
                  </div>
                  <p className="text-sm font-medium text-slate-900">{rec.recommendation}</p>
                  <p className="text-xs text-slate-600">
                    <strong className="text-slate-700">Why:</strong> {rec.rationale}
                  </p>
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={async () => {
                      const ok = await onApproveSuggestion({
                        deliverables: [
                          ...deliverables,
                          {
                            id: crypto.randomUUID(),
                            title: rec.recommendation.slice(0, 200),
                            requirementStatus: 'confirmed',
                            completionStatus: 'not_started',
                            // D-08: approval is sourced from the persisted AI
                            // recommendation, not a client-confirmed fact.
                            sourceType: 'ai_recommendation',
                            sourceId: rec.id,
                            notes: `AI Recommendation (${rec.category}): ${rec.rationale}`.slice(0, 500),
                          },
                        ],
                      });
                      if (ok) await onRejectSuggestion(`rec-${rec.id}`);
                    }}
                    className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-100"
                  >
                    Approve to Scope
                  </button>
                  <button
                    type="button"
                    onClick={() => onRejectSuggestion(`rec-${rec.id}`)}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-50"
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
        <section className="glass-panel p-6 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Open Questions &amp; Decisions Needed ({openDecisionItems.length})
              </h3>
              <p className="text-xs text-slate-500">
                Genuinely unresolved items prioritized by impact.
              </p>
            </div>
            <ProvenanceChip kind="unresolved" />
          </div>

          <ul className="space-y-2 text-xs text-slate-700">
            {openDecisionItems.map((item, idx) => (
              <li
                key={`u-dec-${idx}`}
                className="flex flex-wrap items-start justify-between gap-2 rounded-xl border border-amber-200/70 bg-amber-50/40 px-3.5 py-2.5"
              >
                <div className="flex items-start gap-2.5">
                  <span
                    className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${
                      item.status === 'critical_blocker' || item.impact === 'high'
                        ? 'bg-rose-500'
                        : 'bg-amber-500'
                    }`}
                  />
                  <span>
                    <strong className="text-slate-900">{item.topic}</strong>
                    {item.detail ? ` — ${item.detail}` : ''}
                  </span>
                </div>
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                    item.status === 'critical_blocker'
                      ? 'border-rose-200 bg-rose-50 text-rose-700'
                      : 'border-amber-200 bg-white text-amber-800'
                  }`}
                >
                  {item.status === 'critical_blocker'
                    ? 'Critical Blocker'
                    : 'Awaiting Client Clarification'}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {/* 6. Safe Extensible Additional Insights (if provided by AI) */}
      {safeInsightEntries.length > 0 && (
        <section className="glass-panel p-6 space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold text-slate-900">Additional Insights</h3>
              <p className="text-xs text-slate-500">
                Supplementary observations surfaced by AI (informational only, not confirmed scope).
              </p>
            </div>
            <ProvenanceChip kind="ai_suggestion" />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 text-xs">
            {safeInsightEntries.map(([key, val]) => (
              <div key={key} className="rounded-xl border border-slate-200/80 bg-white/60 px-3.5 py-2.5">
                <span className="font-semibold capitalize text-slate-700">
                  {key.replace(/([A-Z])/g, ' $1').replace(/_/g, ' ')}
                </span>
                <p className="mt-1 text-slate-600">
                  {Array.isArray(val) ? val.join(' · ') : String(val)}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
