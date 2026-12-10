import { useState } from "react";

const PRIORITY_STYLES = {
  high: "border-danger/30 bg-danger-soft text-danger",
  medium: "border-warning/30 bg-warning-soft text-warning",
  low: "border-info/30 bg-info-soft text-info",
};

function formatTargetLabel(target) {
  if (!target) return null;
  if (target.kind === "context") return `Context: ${target.field}`;
  if (target.kind === "unclear") return `Unclear: ${target.findingId}`;
  if (target.kind === "missing") return `Missing: ${target.findingId}`;
  return null;
}

export default function ClarificationsPanel({
  clarificationQuestions = [],
  followUpQuestions = [],
  clarificationAnswers = [],
  clarifiedFacts = [],
  onSubmitAnswers,
  isSubmitting,
  error,
}) {
  const [draftAnswers, setDraftAnswers] = useState({});

  const answeredMap = new Map(
    clarificationAnswers.map((a) => [a.questionId, a]),
  );

  const allQuestions = [
    ...clarificationQuestions.map((q) => ({ ...q, round: 1 })),
    ...followUpQuestions,
  ];

  const unansweredQuestions = allQuestions.filter(
    (q) => !answeredMap.has(q.id),
  );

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
    onSubmitAnswers(answers, () => setDraftAnswers({}));
  };

  const hasDrafts = Object.values(draftAnswers).some(
    (v) => v.trim().length > 0,
  );

  return (
    <div className="space-y-6">
      {/* Prioritised Questions & Answer Submission */}
      <section className="card p-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="eyebrow">Client Alignment</span>
            <h2 className="mt-1 text-lg font-semibold text-ink">
              Clarification Questions
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              Answer open questions to resolve ambiguities and generate adaptive
              follow-ups if needed.
            </p>
          </div>
          <span className="rounded-full border border-line bg-surface-muted px-3 py-1 text-xs text-ink-2">
            {unansweredQuestions.length} Open · {clarificationAnswers.length}{" "}
            Answered
          </span>
        </div>

        {allQuestions.length === 0 ? (
          <p className="rounded-md border border-line bg-surface-muted p-4 text-xs text-muted">
            No clarification questions were generated for this request.
          </p>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {allQuestions.map((q) => {
              const existingAnswer = answeredMap.get(q.id);
              const targetLabel = formatTargetLabel(q.target);

              return (
                <article key={q.id} className="card-muted p-4">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium uppercase ${
                          PRIORITY_STYLES[q.priority] || PRIORITY_STYLES.medium
                        }`}
                      >
                        {q.priority}
                      </span>
                      <span className="rounded-full border border-line bg-surface-muted px-2.5 py-0.5 text-[11px] text-ink-2">
                        Round {q.round || 1}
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

                  <p className="text-sm font-medium text-ink">{q.question}</p>
                  <p className="mt-1 text-xs text-muted">{q.rationale}</p>

                  {existingAnswer ? (
                    <div className="mt-3 rounded-md border border-success/20 bg-success-soft px-3.5 py-2.5 text-xs text-ink">
                      <span className="eyebrow mr-2 text-[10px] text-success">
                        Client Answer:
                      </span>
                      {existingAnswer.answer}
                    </div>
                  ) : (
                    <div className="mt-3">
                      <label htmlFor={`answer-${q.id}`} className="sr-only">
                        Answer for {q.question}
                      </label>
                      <textarea
                        id={`answer-${q.id}`}
                        rows={2}
                        maxLength={1000}
                        value={draftAnswers[q.id] || ""}
                        onChange={(e) =>
                          handleDraftChange(q.id, e.target.value)
                        }
                        placeholder="Enter client's answer..."
                        className="field-input resize-y text-xs"
                      />
                    </div>
                  )}
                </article>
              );
            })}

            {unansweredQuestions.length > 0 && (
              <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
                <button
                  type="submit"
                  disabled={!hasDrafts || isSubmitting}
                  className="inline-flex items-center justify-center gap-2 rounded-md border border-info/30 bg-info-soft px-5 py-2.5 text-xs font-medium text-info transition hover:bg-info-soft disabled:cursor-not-allowed disabled:border-line disabled:bg-surface-muted disabled:text-muted disabled:shadow-none"
                >
                  {isSubmitting
                    ? "Processing Answers..."
                    : "Submit Answers & Update Brief"}
                </button>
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
          </form>
        )}
      </section>

      {/* Clarified-Information Layer */}
      <section className="card p-6">
        <div className="mb-4">
          <span className="eyebrow">Clarified-Information Layer</span>
          <h2 className="mt-1 text-lg font-semibold text-ink">
            Extracted Client Clarifications
          </h2>
          <p className="mt-0.5 text-xs text-muted">
            Stored separately from original findings. Only confirmed facts can
            become deliverables.
          </p>
        </div>

        {clarifiedFacts.length === 0 ? (
          <p className="rounded-md border border-line bg-surface-muted p-4 text-xs text-muted">
            No client clarification facts extracted yet. Submit answers above to
            populate this layer.
          </p>
        ) : (
          <div className="space-y-3">
            {clarifiedFacts.map((fact) => (
              <article key={fact.id} className="card-muted p-4">
                <div className="mb-2 flex items-center justify-between gap-2">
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
                  <span className="text-[11px] font-mono text-muted">
                    Answer Ref: {fact.answerId.slice(0, 8)}
                  </span>
                </div>
                <p className="text-sm text-ink">{fact.statement}</p>
                {fact.ambiguity && (
                  <p className="mt-1.5 text-xs text-warning/90">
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
