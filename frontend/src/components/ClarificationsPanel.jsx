import { useState } from "react";
import { getClarificationQueue } from "../utils/uiHelpers.js";

const PRIORITY_STYLES = {
  high: "border-danger/30 bg-danger-soft text-danger",
  medium: "border-warning/30 bg-warning-soft text-warning",
  low: "border-info/30 bg-info-soft text-info",
};

function truncate(text, max = 42) {
  const value = String(text ?? "").trim();
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

function formatTargetLabel(target, brief) {
  if (!target) return null;
  if (target.kind === "context") return `Intake: ${formatFieldLabel(target.field)}`;
  if (target.kind === "unclear") {
    const finding = (brief?.findings?.unclear ?? []).find(
      (item) => item.id === target.findingId,
    );
    if (finding?.term) return `Vague term: “${finding.term}”`;
    if (finding?.statement) return `Open item: ${truncate(finding.statement)}`;
    return "Open item";
  }
  if (target.kind === "missing") {
    const finding = (brief?.findings?.missing ?? []).find(
      (item) => item.id === target.findingId,
    );
    return finding?.topic ? `Missing: ${truncate(finding.topic)}` : "Missing decision";
  }
  return null;
}

function formatFieldLabel(field) {
  return String(field)
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/^./, (char) => char.toUpperCase());
}

export default function ClarificationsPanel({
  brief = null,
  onSubmitAnswers,
  isSubmitting = false,
  error,
  notice,
}) {
  const [draftAnswers, setDraftAnswers] = useState({});

  const queue = getClarificationQueue(brief);
  const answeredById = new Map(queue.answers.map((a) => [a.questionId, a]));

  const handleDraftChange = (questionId, value) => {
    setDraftAnswers((prev) => ({ ...prev, [questionId]: value }));
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    const answers = Object.entries(draftAnswers)
      .map(([questionId, answer]) => ({
        questionId,
        answer: answer.trim(),
      }))
      .filter((item) => item.answer.length > 0);

    if (answers.length === 0) return;
    onSubmitAnswers?.(answers, () => setDraftAnswers({}));
  };

  const hasDrafts = Object.values(draftAnswers).some(
    (value) => value.trim().length > 0,
  );

  return (
    <div className="space-y-6">
      <section className="card p-6">
        <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
          <div className="max-w-2xl">
            <span className="eyebrow">Client Alignment</span>
            <h2 className="mt-1 text-lg font-semibold text-ink">
              Clarification Questions
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-muted">
              These questions exist because the original request left a decision
              open. Record the client&apos;s answer here; BriefReady keeps it
              separate from the original request and only promotes it to
              confirmed scope when the answer is specific.
            </p>
          </div>
          <span className="rounded-full border border-line bg-surface-muted px-3 py-1 text-xs text-ink-2">
            {queue.openCount} open · {queue.answeredCount} answered
          </span>
        </div>

        {queue.questions.length === 0 ? (
          <p className="rounded-md border border-line bg-surface-muted p-4 text-xs text-muted">
            No clarification questions were generated for this request. Every
            requirement already has enough detail to proceed.
          </p>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {queue.questions.map((question) => {
              const existingAnswer = answeredById.get(question.id);
              const targetLabel = formatTargetLabel(question.target, brief);
              const inputId = `answer-${question.id}`;

              return (
                <article key={question.id} className="card-muted p-4">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium uppercase ${
                          PRIORITY_STYLES[question.priority] ||
                          PRIORITY_STYLES.medium
                        }`}
                      >
                        {question.priority || "medium"}
                      </span>
                      <span className="rounded-full border border-line bg-surface-muted px-2.5 py-0.5 text-[11px] text-ink-2">
                        Round {question.round}
                      </span>
                      {targetLabel && (
                        <span className="rounded-full border border-line bg-surface-sunken px-2.5 py-0.5 text-[11px] text-muted">
                          {targetLabel}
                        </span>
                      )}
                    </div>
                    {existingAnswer && (
                      <span className="rounded-full border border-success/30 bg-success-soft px-2.5 py-0.5 text-[11px] text-success">
                        Answered
                      </span>
                    )}
                  </div>

                  <p className="text-sm font-medium text-ink">
                    {question.question}
                  </p>
                  <p className="mt-1 text-xs leading-relaxed text-muted">
                    <span className="font-medium text-ink-2">
                      Why this matters:{" "}
                    </span>
                    {question.rationale}
                  </p>

                  {existingAnswer ? (
                    <div className="mt-3 rounded-md border border-success/20 bg-success-soft px-3.5 py-2.5 text-xs text-ink">
                      <span className="eyebrow mr-2 text-[10px] text-success">
                        Client Answer
                      </span>
                      {existingAnswer.answer}
                    </div>
                  ) : (
                    <div className="mt-3">
                      <label htmlFor={inputId} className="field-label">
                        Client&apos;s answer
                      </label>
                      <textarea
                        id={inputId}
                        rows={2}
                        maxLength={1000}
                        value={draftAnswers[question.id] || ""}
                        onChange={(event) =>
                          handleDraftChange(question.id, event.target.value)
                        }
                        disabled={isSubmitting}
                        placeholder="Write what the client actually said, in their words."
                        aria-describedby={`${inputId}-hint`}
                        className="field-input resize-y text-xs"
                      />
                      <p id={`${inputId}-hint`} className="mt-1 text-[11px] text-muted">
                        One answer per question. Answers cannot be overwritten
                        later, so record the client&apos;s decision precisely.
                      </p>
                    </div>
                  )}
                </article>
              );
            })}

            {queue.openCount > 0 && (
              <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
                <button
                  type="submit"
                  disabled={!hasDrafts || isSubmitting}
                  className="btn-primary"
                >
                  {isSubmitting
                    ? "Saving answers…"
                    : "Submit Answers & Update Brief"}
                </button>
              </div>
            )}
          </form>
        )}

        {notice && (
          <div role="status" className="alert-success mt-4">
            {notice}
          </div>
        )}

        {error && (
          <div role="alert" className="alert-error mt-4">
            {error}
          </div>
        )}
      </section>

      <section className="card p-6">
        <div className="mb-4">
          <span className="eyebrow">Clarified-Information Layer</span>
          <h2 className="mt-1 text-lg font-semibold text-ink">
            Client Clarifications
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            Answers are stored as a separate layer with provenance back to the
            answer. Only facts marked confirmed can become deliverables or
            approved scope.
          </p>
        </div>

        {queue.clarifiedFacts.length === 0 ? (
          <p className="rounded-md border border-line bg-surface-muted p-4 text-xs text-muted">
            No clarified facts yet. Submit an answer above and it will appear
            here with its confirmation status.
          </p>
        ) : (
          <div className="space-y-3">
            {queue.clarifiedFacts.map((fact) => (
              <article key={fact.id} className="card-muted p-4">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                      fact.status === "confirmed"
                        ? "border-success/30 bg-success-soft text-success"
                        : "border-warning/30 bg-warning-soft text-warning"
                    }`}
                  >
                    {fact.status === "confirmed"
                      ? "Confirmed Clarification"
                      : "Still Unclear"}
                  </span>
                  <span className="font-mono text-[11px] text-muted">
                    Answer {fact.answerId.slice(0, 8)}
                  </span>
                </div>
                <p className="text-sm text-ink">{fact.statement}</p>
                {fact.ambiguity && (
                  <p className="mt-1.5 text-xs leading-relaxed text-warning">
                    {fact.ambiguity}
                  </p>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
