import { useState } from 'react';

const PRIORITY_STYLES = {
  high: 'border-rose-400/35 bg-rose-400/15 text-rose-200',
  medium: 'border-amber-400/35 bg-amber-400/15 text-amber-200',
  low: 'border-sky-400/35 bg-sky-400/15 text-sky-200',
};

function formatTargetLabel(target) {
  if (!target) return null;
  if (target.kind === 'context') return `Context: ${target.field}`;
  if (target.kind === 'unclear') return `Unclear: ${target.findingId}`;
  if (target.kind === 'missing') return `Missing: ${target.findingId}`;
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
    clarificationAnswers.map((a) => [a.questionId, a])
  );

  const allQuestions = [
    ...clarificationQuestions.map((q) => ({ ...q, round: 1 })),
    ...followUpQuestions,
  ];

  const unansweredQuestions = allQuestions.filter((q) => !answeredMap.has(q.id));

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

  const hasDrafts = Object.values(draftAnswers).some((v) => v.trim().length > 0);

  return (
    <div className="space-y-6">
      {/* Prioritised Questions & Answer Submission */}
      <section className="glass-panel p-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="section-label">Client Alignment</span>
            <h2 className="mt-1 text-lg font-semibold text-white">
              Clarification Questions
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Answer open questions to resolve ambiguities and generate adaptive follow-ups if needed.
            </p>
          </div>
          <span className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-xs text-slate-300">
            {unansweredQuestions.length} Open · {clarificationAnswers.length} Answered
          </span>
        </div>

        {allQuestions.length === 0 ? (
          <p className="rounded-xl border border-white/10 bg-white/[0.02] p-4 text-xs text-slate-400">
            No clarification questions were generated for this request.
          </p>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {allQuestions.map((q) => {
              const existingAnswer = answeredMap.get(q.id);
              const targetLabel = formatTargetLabel(q.target);

              return (
                <article key={q.id} className="glass-card p-4">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium uppercase ${
                          PRIORITY_STYLES[q.priority] || PRIORITY_STYLES.medium
                        }`}
                      >
                        {q.priority}
                      </span>
                      <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-0.5 text-[11px] text-slate-300">
                        Round {q.round || 1}
                      </span>
                      {targetLabel && (
                        <span className="rounded-full border border-white/10 bg-black/30 px-2.5 py-0.5 text-[11px] text-slate-400">
                          {targetLabel}
                        </span>
                      )}
                    </div>
                    {existingAnswer && (
                      <span className="rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2.5 py-0.5 text-[11px] text-emerald-200">
                        Answered
                      </span>
                    )}
                  </div>

                  <p className="text-sm font-medium text-white">{q.question}</p>
                  <p className="mt-1 text-xs text-slate-400">{q.rationale}</p>

                  {existingAnswer ? (
                    <div className="mt-3 rounded-xl border border-emerald-400/20 bg-emerald-500/5 px-3.5 py-2.5 text-xs text-slate-200">
                      <span className="section-label mr-2 text-[10px] text-emerald-300">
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
                        value={draftAnswers[q.id] || ''}
                        onChange={(e) => handleDraftChange(q.id, e.target.value)}
                        placeholder="Enter client's answer..."
                        className="glass-input resize-y text-xs"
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
                  className="inline-flex items-center justify-center gap-2 rounded-xl border border-sky-400/40 bg-sky-400/15 px-5 py-2.5 text-xs font-medium text-sky-100 shadow-[0_0_24px_rgba(56,189,248,0.16)] transition hover:bg-sky-400/25 disabled:cursor-not-allowed disabled:border-white/10 disabled:bg-white/5 disabled:text-slate-500 disabled:shadow-none"
                >
                  {isSubmitting ? 'Processing Answers...' : 'Submit Answers & Update Brief'}
                </button>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
              >
                {error}
              </div>
            )}
          </form>
        )}
      </section>

      {/* Clarified-Information Layer */}
      <section className="glass-panel p-6">
        <div className="mb-4">
          <span className="section-label">Clarified-Information Layer</span>
          <h2 className="mt-1 text-lg font-semibold text-white">
            Extracted Client Clarifications
          </h2>
          <p className="mt-0.5 text-xs text-slate-400">
            Stored separately from original findings. Only confirmed facts can become deliverables.
          </p>
        </div>

        {clarifiedFacts.length === 0 ? (
          <p className="rounded-xl border border-white/10 bg-white/[0.02] p-4 text-xs text-slate-400">
            No client clarification facts extracted yet. Submit answers above to populate this layer.
          </p>
        ) : (
          <div className="space-y-3">
            {clarifiedFacts.map((fact) => (
              <article key={fact.id} className="glass-card p-4">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span
                    className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                      fact.status === 'confirmed'
                        ? 'border-emerald-400/30 bg-emerald-400/15 text-emerald-200'
                        : 'border-amber-400/30 bg-amber-400/15 text-amber-200'
                    }`}
                  >
                    {fact.status === 'confirmed' ? 'Confirmed Clarification' : 'Still Unclear'}
                  </span>
                  <span className="text-[11px] font-mono text-slate-500">
                    Answer Ref: {fact.answerId.slice(0, 8)}
                  </span>
                </div>
                <p className="text-sm text-white">{fact.statement}</p>
                {fact.ambiguity && (
                  <p className="mt-1.5 text-xs text-amber-200/90">{fact.ambiguity}</p>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
