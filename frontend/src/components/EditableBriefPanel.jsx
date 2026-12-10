import { useEffect, useState } from "react";

const COMPLETION_LABELS = {
  not_started: "Not Started",
  in_progress: "In Progress",
  completed: "Completed",
};

export default function EditableBriefPanel({
  brief,
  onSaveBrief,
  isSaving,
  saveStatus,
  error,
  onOpenReport,
}) {
  const editable = brief.editableBrief;

  const [title, setTitle] = useState(editable.title || "");
  const [summary, setSummary] = useState(editable.summary || "");
  const [deliverables, setDeliverables] = useState(editable.deliverables || []);
  const [clientLabel, setClientLabel] = useState(brief.clientLabel || "");
  const [outcomeNotes, setOutcomeNotes] = useState(brief.outcomeNotes || "");

  useEffect(() => {
    setTitle(brief.editableBrief.title || "");
    setSummary(brief.editableBrief.summary || "");
    setDeliverables(brief.editableBrief.deliverables || []);
    setClientLabel(brief.clientLabel || "");
    setOutcomeNotes(brief.outcomeNotes || "");
  }, [brief.id, brief.version]);

  const pendingSuggestions = editable.pendingSuggestions;
  const hasPendingSuggestions = Boolean(
    pendingSuggestions &&
      (pendingSuggestions.title || pendingSuggestions.summary),
  );

  const handleDeliverableChange = (id, field, value) => {
    setDeliverables((prev) =>
      prev.map((d) => (d.id === id ? { ...d, [field]: value } : d)),
    );
  };

  const titleChanged = title.trim() !== (editable.title || "");
  const summaryChanged = summary.trim() !== (editable.summary || "");
  const deliverablesChanged =
    JSON.stringify(deliverables) !==
    JSON.stringify(editable.deliverables || []);
  const clientLabelChanged =
    (clientLabel.trim() || null) !== (brief.clientLabel || null);
  const outcomeNotesChanged =
    (outcomeNotes.trim() || null) !== (brief.outcomeNotes || null);

  const hasChanges =
    titleChanged ||
    summaryChanged ||
    deliverablesChanged ||
    clientLabelChanged ||
    outcomeNotesChanged;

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

    onSaveBrief(payload);
  };

  return (
    <form onSubmit={handleSave} className="space-y-6">
      {/* U-03: no duplicate local approval here; suggestions are approved in one canonical place. */}
      {hasPendingSuggestions && (
        <section className="rounded-md border border-brand/30 bg-brand-soft p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <span className="eyebrow text-brand">
                Pending Interview Suggestions
              </span>
              <h3 className="mt-1 text-sm font-semibold text-ink">
                Updated title / summary suggested from the client interview
              </h3>
              <p className="mt-0.5 text-xs text-muted">
                Your manual edits are preserved. Approve or reject these
                suggestions in the Final Requirements Report — the single
                approval surface.
              </p>
            </div>
            {onOpenReport && (
              <button
                type="button"
                onClick={onOpenReport}
                className="btn-secondary"
              >
                Review in Report
              </button>
            )}
          </div>

          <div className="mt-4 space-y-3">
            {pendingSuggestions.title && (
              <div className="rounded-md border border-line bg-surface-muted p-3 text-xs">
                <span className="eyebrow block text-[10px]">
                  Suggested Title
                </span>
                <p className="mt-0.5 text-ink">{pendingSuggestions.title}</p>
              </div>
            )}
            {pendingSuggestions.summary && (
              <div className="rounded-md border border-line bg-surface-muted p-3 text-xs">
                <span className="eyebrow block text-[10px]">
                  Suggested Summary
                </span>
                <p className="mt-0.5 text-ink">{pendingSuggestions.summary}</p>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Editable Brief Overview */}
      <section className="card space-y-4 p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="eyebrow">Grounded Brief</span>
            <h2 className="mt-1 text-lg font-semibold text-ink">
              Editable Project Brief
            </h2>
          </div>
          <span className="rounded-full border border-line bg-surface-muted px-3 py-1 font-mono text-[11px] text-muted">
            v{brief.version}
          </span>
        </div>

        <div>
          <label
            htmlFor="brief-title"
            className="mb-1 block text-xs font-medium text-ink-2"
          >
            Brief Title
          </label>
          <input
            id="brief-title"
            type="text"
            maxLength={120}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="field-input font-medium"
          />
        </div>

        <div>
          <label
            htmlFor="brief-summary"
            className="mb-1 block text-xs font-medium text-ink-2"
          >
            Confirmed Scope Summary
          </label>
          <textarea
            id="brief-summary"
            rows={4}
            maxLength={1000}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            className="field-input resize-y leading-relaxed"
          />
        </div>
      </section>

      {/* Deliverables Checklist */}
      <section className="card p-6">
        <div className="mb-4 flex items-center justify-between gap-2">
          <div>
            <span className="eyebrow">Confirmed Scope Only</span>
            <h2 className="mt-1 text-lg font-semibold text-ink">
              Deliverables Checklist
            </h2>
          </div>
          <span className="rounded-full border border-line bg-surface-muted px-3 py-1 text-xs font-medium text-ink-2">
            {deliverables.length} Deliverables
          </span>
        </div>

        {deliverables.length === 0 ? (
          <p className="rounded-md border border-line bg-surface-muted p-4 text-xs text-muted">
            No confirmed deliverables yet. Unclear or missing items remain
            excluded until confirmed.
          </p>
        ) : (
          <div className="space-y-3">
            {deliverables.map((d, index) => {
              // F-05 / U-16: every deliverable field needs an associated label.
              const titleId = `deliverable-title-${d.id}`;
              const notesId = `deliverable-notes-${d.id}`;
              return (
                <div key={d.id} className="card-muted space-y-3 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full border border-success/30 bg-success-soft px-2.5 py-0.5 text-[11px] font-medium text-success">
                        Confirmed Requirement
                      </span>
                      <span className="rounded-full border border-line bg-surface-muted px-2.5 py-0.5 text-[11px] text-muted">
                        {d.sourceType === "client_clarification"
                          ? "Source: Client Clarification"
                          : d.sourceType === "ai_recommendation"
                            ? "Source: Approved AI Recommendation"
                            : "Source: Original Request"}
                      </span>
                    </div>

                    <select
                      aria-label={`Completion status for ${d.title}`}
                      value={d.completionStatus}
                      onChange={(e) =>
                        handleDeliverableChange(
                          d.id,
                          "completionStatus",
                          e.target.value,
                        )
                      }
                      className="rounded-md border border-line bg-surface px-2.5 py-1 text-xs text-ink focus:border-brand focus:outline-none"
                    >
                      {Object.entries(COMPLETION_LABELS).map(([val, label]) => (
                        <option
                          key={val}
                          value={val}
                          className="bg-surface text-ink"
                        >
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor={titleId}
                      className="mb-1 block text-[11px] font-medium text-muted"
                    >
                      Deliverable title {index + 1}
                    </label>
                    <input
                      id={titleId}
                      type="text"
                      maxLength={200}
                      value={d.title}
                      onChange={(e) =>
                        handleDeliverableChange(d.id, "title", e.target.value)
                      }
                      className="field-input text-sm font-medium"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor={notesId}
                      className="mb-1 block text-[11px] font-medium text-muted"
                    >
                      Delivery notes {index + 1} (optional)
                    </label>
                    <input
                      id={notesId}
                      type="text"
                      maxLength={500}
                      value={d.notes || ""}
                      onChange={(e) =>
                        handleDeliverableChange(d.id, "notes", e.target.value)
                      }
                      placeholder="Add delivery notes..."
                      className="field-input text-xs"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Client History Label & Verified Outcome Notes */}
      <section className="card space-y-4 p-6">
        <div>
          <span className="eyebrow">Client Record</span>
          <h2 className="mt-1 text-lg font-semibold text-ink">
            Client Label &amp; Verified Outcome Notes
          </h2>
        </div>

        <div>
          <label
            htmlFor="brief-client-label"
            className="mb-1 block text-xs font-medium text-ink-2"
          >
            Client / Project Label
          </label>
          <input
            id="brief-client-label"
            type="text"
            maxLength={120}
            value={clientLabel}
            onChange={(e) => setClientLabel(e.target.value)}
            placeholder="e.g., Acme Clinic"
            className="field-input"
          />
        </div>

        <div>
          <label
            htmlFor="outcome-notes"
            className="mb-1 block text-xs font-medium text-ink-2"
          >
            Verified Outcome Notes
          </label>
          <textarea
            id="outcome-notes"
            rows={3}
            maxLength={1000}
            value={outcomeNotes}
            onChange={(e) => setOutcomeNotes(e.target.value)}
            placeholder="Record verified project outcomes or kickoff confirmations..."
            className="field-input resize-y text-xs"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <div className="text-xs">
            {saveStatus === "saved" && (
              <span role="status" className="font-medium text-success">
                Changes saved.
              </span>
            )}
            {error && (
              <span role="alert" className="font-medium text-danger">
                {error}
              </span>
            )}
            {!hasChanges && !error && !saveStatus && (
              <span className="text-muted">No unsaved changes.</span>
            )}
          </div>

          <button
            type="submit"
            disabled={
              isSaving || !hasChanges || !title.trim() || !summary.trim()
            }
            className="btn-primary disabled:cursor-not-allowed disabled:opacity-40"
          >
            {isSaving ? "Saving..." : "Save Brief Changes"}
          </button>
        </div>
      </section>
    </form>
  );
}
