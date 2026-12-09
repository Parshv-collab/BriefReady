import { useEffect, useState } from 'react';

const COMPLETION_LABELS = {
  not_started: 'Not Started',
  in_progress: 'In Progress',
  completed: 'Completed',
};

export default function EditableBriefPanel({
  brief,
  onSaveBrief,
  isSaving,
  saveStatus,
  error,
}) {
  const editable = brief.editableBrief;

  const [title, setTitle] = useState(editable.title || '');
  const [summary, setSummary] = useState(editable.summary || '');
  const [deliverables, setDeliverables] = useState(editable.deliverables || []);
  const [clientLabel, setClientLabel] = useState(brief.clientLabel || '');
  const [outcomeNotes, setOutcomeNotes] = useState(brief.outcomeNotes || '');
  const [appliedSuggestion, setAppliedSuggestion] = useState(false);

  useEffect(() => {
    setTitle(brief.editableBrief.title || '');
    setSummary(brief.editableBrief.summary || '');
    setDeliverables(brief.editableBrief.deliverables || []);
    setClientLabel(brief.clientLabel || '');
    setOutcomeNotes(brief.outcomeNotes || '');
    setAppliedSuggestion(false);
  }, [brief.id, brief.version]);

  const pendingSuggestions = editable.pendingSuggestions;
  const hasPendingSuggestions =
    pendingSuggestions && (pendingSuggestions.title || pendingSuggestions.summary);

  const handleDeliverableChange = (id, field, value) => {
    setDeliverables((prev) =>
      prev.map((d) => (d.id === id ? { ...d, [field]: value } : d))
    );
  };

  const titleChanged = title.trim() !== (editable.title || '');
  const summaryChanged = summary.trim() !== (editable.summary || '');
  const deliverablesChanged =
    JSON.stringify(deliverables) !== JSON.stringify(editable.deliverables || []);
  const clientLabelChanged = (clientLabel.trim() || null) !== (brief.clientLabel || null);
  const outcomeNotesChanged = (outcomeNotes.trim() || null) !== (brief.outcomeNotes || null);

  const hasChanges =
    titleChanged ||
    summaryChanged ||
    deliverablesChanged ||
    clientLabelChanged ||
    outcomeNotesChanged ||
    appliedSuggestion;

  const handleSave = (event) => {
    event.preventDefault();
    if (!hasChanges) return;

    const payload = {
      expectedVersion: brief.version,
    };

    if (titleChanged) payload.title = title.trim();
    if (summaryChanged) payload.summary = summary.trim();
    if (deliverablesChanged) payload.deliverables = deliverables;
    if (clientLabelChanged) payload.clientLabel = clientLabel.trim() || null;
    if (outcomeNotesChanged) {
      const nextNotes = outcomeNotes.trim() || null;
      payload.outcomeNotes = nextNotes;
      payload.outcomeVerifiedAt = nextNotes
        ? brief.outcomeVerifiedAt || new Date().toISOString()
        : null;
    }
    if (appliedSuggestion) {
      payload.clearPendingSuggestions = true;
    }

    onSaveBrief(payload);
  };

  const handleApplySuggestion = (field) => {
    if (!pendingSuggestions?.[field]) return;
    if (field === 'title') setTitle(pendingSuggestions.title);
    if (field === 'summary') setSummary(pendingSuggestions.summary);
    setAppliedSuggestion(true);
  };

  const handleDismissSuggestions = () => {
    onSaveBrief({
      expectedVersion: brief.version,
      clearPendingSuggestions: true,
    });
  };

  return (
    <form onSubmit={handleSave} className="space-y-6">
      {/* Pending AI Suggestions Requiring User Approval */}
      {hasPendingSuggestions && (
        <section className="rounded-2xl border border-sky-200 bg-[#e8f4fe]/70 p-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <span className="section-label text-sky-700">
                AI Suggestions · Approval Required
              </span>
              <h3 className="mt-1 text-sm font-semibold text-slate-900">
                Updated Title / Summary Suggested from Clarifications
              </h3>
              <p className="mt-0.5 text-xs text-slate-600">
                Your manual edits were preserved. Review and apply or dismiss these suggestions.
              </p>
            </div>
            <button
              type="button"
              onClick={handleDismissSuggestions}
              disabled={isSaving}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Dismiss
            </button>
          </div>

          <div className="mt-4 space-y-3">
            {pendingSuggestions.title && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3">
                <div className="text-xs">
                  <span className="section-label block text-[10px]">Suggested Title</span>
                  <p className="mt-0.5 text-slate-900">{pendingSuggestions.title}</p>
                </div>
                <button
                  type="button"
                  onClick={() => handleApplySuggestion('title')}
                  className="rounded-lg border border-sky-200 bg-[#e8f4fe] px-3 py-1.5 text-xs font-medium text-sky-900 hover:bg-sky-100"
                >
                  Use Title
                </button>
              </div>
            )}
            {pendingSuggestions.summary && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3">
                <div className="max-w-xl text-xs">
                  <span className="section-label block text-[10px]">Suggested Summary</span>
                  <p className="mt-0.5 text-slate-900">{pendingSuggestions.summary}</p>
                </div>
                <button
                  type="button"
                  onClick={() => handleApplySuggestion('summary')}
                  className="rounded-lg border border-sky-200 bg-[#e8f4fe] px-3 py-1.5 text-xs font-medium text-sky-900 hover:bg-sky-100"
                >
                  Use Summary
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Editable Brief Overview */}
      <section className="glass-panel p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="section-label">Grounded Brief</span>
            <h2 className="mt-1 text-lg font-semibold text-slate-900">
              Editable Project Brief
            </h2>
          </div>
          <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[11px] font-mono text-slate-500">
            v{brief.version}
          </span>
        </div>

        <div>
          <label htmlFor="brief-title" className="mb-1 block text-xs font-medium text-slate-700">
            Brief Title
          </label>
          <input
            id="brief-title"
            type="text"
            maxLength={120}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="glass-input font-medium"
          />
        </div>

        <div>
          <label htmlFor="brief-summary" className="mb-1 block text-xs font-medium text-slate-700">
            Confirmed Scope Summary
          </label>
          <textarea
            id="brief-summary"
            rows={4}
            maxLength={1000}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            className="glass-input resize-y leading-relaxed"
          />
        </div>
      </section>

      {/* Deliverables Checklist */}
      <section className="glass-panel p-6">
        <div className="mb-4 flex items-center justify-between gap-2">
          <div>
            <span className="section-label">Confirmed Scope Only</span>
            <h2 className="mt-1 text-lg font-semibold text-slate-900">
              Deliverables Checklist
            </h2>
          </div>
          <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-xs font-medium text-slate-600">
            {deliverables.length} Deliverables
          </span>
        </div>

        {deliverables.length === 0 ? (
          <p className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-xs text-slate-500">
            No confirmed deliverables yet. Unclear or missing items remain excluded until confirmed.
          </p>
        ) : (
          <div className="space-y-3">
            {deliverables.map((d) => (
              <div key={d.id} className="glass-card p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-medium text-emerald-700">
                      Confirmed Requirement
                    </span>
                    <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 text-[11px] text-slate-600">
                      {d.sourceType === 'client_clarification'
                        ? 'Source: Client Clarification'
                        : d.sourceType === 'ai_recommendation'
                          ? 'Source: Approved AI Recommendation'
                          : 'Source: Original Request'}
                    </span>
                  </div>

                  <select
                    aria-label={`Completion status for ${d.title}`}
                    value={d.completionStatus}
                    onChange={(e) =>
                      handleDeliverableChange(d.id, 'completionStatus', e.target.value)
                    }
                    className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-700 focus:border-sky-400 focus:outline-none"
                  >
                    {Object.entries(COMPLETION_LABELS).map(([val, label]) => (
                      <option key={val} value={val} className="bg-white text-slate-900">
                        {label}
                      </option>
                    ))}
                  </select>
                </div>

                <input
                  type="text"
                  maxLength={200}
                  value={d.title}
                  onChange={(e) => handleDeliverableChange(d.id, 'title', e.target.value)}
                  className="glass-input text-sm font-medium"
                />

                <input
                  type="text"
                  maxLength={500}
                  value={d.notes || ''}
                  onChange={(e) => handleDeliverableChange(d.id, 'notes', e.target.value)}
                  placeholder="Add delivery notes..."
                  className="glass-input text-xs"
                />
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Client History Label & Verified Outcome Notes */}
      <section className="glass-panel p-6 space-y-4">
        <div>
          <span className="section-label">Client Record</span>
          <h2 className="mt-1 text-lg font-semibold text-slate-900">
            Client Label &amp; Verified Outcome Notes
          </h2>
        </div>

        <div>
          <label htmlFor="brief-client-label" className="mb-1 block text-xs font-medium text-slate-700">
            Client / Project Label
          </label>
          <input
            id="brief-client-label"
            type="text"
            maxLength={120}
            value={clientLabel}
            onChange={(e) => setClientLabel(e.target.value)}
            placeholder="e.g., Acme Clinic"
            className="glass-input"
          />
        </div>

        <div>
          <label htmlFor="outcome-notes" className="mb-1 block text-xs font-medium text-slate-700">
            Verified Outcome Notes
          </label>
          <textarea
            id="outcome-notes"
            rows={3}
            maxLength={1000}
            value={outcomeNotes}
            onChange={(e) => setOutcomeNotes(e.target.value)}
            placeholder="Record verified project outcomes or kickoff confirmations..."
            className="glass-input resize-y text-xs"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <div className="text-xs">
            {saveStatus === 'saved' && (
              <span className="font-medium text-emerald-700">Changes saved.</span>
            )}
            {error && <span className="font-medium text-rose-700">{error}</span>}
          </div>

          <button
            type="submit"
            disabled={isSaving || !hasChanges || !title.trim() || !summary.trim()}
            className="rounded-xl bg-slate-900 px-5 py-2.5 text-xs font-medium text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 disabled:shadow-none"
          >
            {isSaving ? 'Saving...' : 'Save Brief Changes'}
          </button>
        </div>
      </section>
    </form>
  );
}
