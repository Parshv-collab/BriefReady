import { useCallback, useEffect, useState } from 'react';
import { getPublicInterview, submitPublicInterviewAnswer } from '../api/briefsApi.js';
import { formatInterviewStep } from '../utils/uiHelpers.js';

export default function ClientInterviewPage({ token }) {
  const [interview, setInterview] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  const [answerDraft, setAnswerDraft] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState(null);
  const [versionConflict, setVersionConflict] = useState(false);

  const loadInterview = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    setVersionConflict(false);
    try {
      const data = await getPublicInterview(token);
      setInterview(data);
    } catch (err) {
      setLoadError({
        code: err.code,
        status: err.status,
        message: err.message,
      });
    } finally {
      setIsLoading(false);
    }
  }, [token]);

  useEffect(() => {
    loadInterview();
  }, [loadInterview]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    const trimmed = answerDraft.trim();
    if (!trimmed || !interview || isSubmitting) return;

    setIsSubmitting(true);
    setSubmitError(null);
    setVersionConflict(false);

    try {
      const updated = await submitPublicInterviewAnswer(token, {
        expectedVersion: interview.version,
        answer: trimmed,
        idempotencyKey,
      });
      setInterview(updated);
      setAnswerDraft('');
      setIdempotencyKey(crypto.randomUUID());
    } catch (err) {
      if (err.status === 409) {
        setVersionConflict(true);
      }
      setSubmitError(err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  const isFinished =
    interview?.status === 'completed' || interview?.status === 'needs_freelancer_review';

  const maxTurns = interview?.maxTurns;
  const turnNumber = interview?.turnNumber;
  const progressPct =
    !isFinished && maxTurns > 0 ? Math.min(100, Math.round((turnNumber / maxTurns) * 100)) : 0;

  return (
    <div className="relative min-h-screen overflow-hidden">
      <div className="pointer-events-none absolute inset-0" aria-hidden="true">
        <div className="absolute -left-40 -top-40 h-[32rem] w-[32rem] rounded-full bg-sky-500/10 blur-3xl" />
        <div className="absolute -right-32 top-0 h-[30rem] w-[30rem] rounded-full bg-violet-500/10 blur-3xl" />
      </div>

      {/* Minimal Client Header (No Freelancer Nav or History) */}
      <header className="relative border-b border-white/10 bg-[#070e1a]/70 backdrop-blur-xl">
        <div className="mx-auto flex max-w-3xl flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-sky-500 text-xs font-bold tracking-wider text-white shadow-lg shadow-violet-500/25">
              BR
            </div>
            <div>
              <h1 className="text-sm font-semibold tracking-tight text-white">BriefReady</h1>
              <p className="text-[11px] text-slate-400">Project Conversation</p>
            </div>
          </div>

          {interview && !isFinished && (
            <div className="flex items-center gap-3">
              <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[11px] font-medium text-slate-300">
                {formatInterviewStep(turnNumber, maxTurns)}
              </span>
              <div
                className="h-1.5 w-24 overflow-hidden rounded-full bg-white/10"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={maxTurns || 0}
                aria-valuenow={turnNumber || 0}
                aria-label="Interview progress"
              >
                <div
                  className="h-full rounded-full bg-gradient-to-r from-violet-400 to-sky-400"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
            </div>
          )}
        </div>
      </header>

      <main className="relative mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center px-4 py-10 sm:px-6">
        {isLoading && (
          <section className="glass-panel p-8 text-center">
            <div className="mx-auto mb-3 h-6 w-6 animate-spin rounded-full border-2 border-violet-400 border-t-transparent" />
            <p className="text-sm text-slate-300">Loading your project interview...</p>
          </section>
        )}

        {!isLoading && loadError && (
          <section
            role="alert"
            className="glass-panel space-y-4 p-8 text-center"
          >
            <span className="section-label text-rose-300">Interview Unavailable</span>
            <h2 className="text-xl font-semibold text-white">
              {loadError.code === 'INTERVIEW_EXPIRED'
                ? 'This Interview Link Has Expired'
                : loadError.code === 'INTERVIEW_REVOKED'
                  ? 'This Interview Link Was Replaced'
                  : 'Unable to Open Interview'}
            </h2>
            <p className="mx-auto max-w-md text-sm text-slate-400">{loadError.message}</p>
            {loadError.status === 0 && (
              <button
                type="button"
                onClick={loadInterview}
                className="rounded-xl border border-violet-400/40 bg-violet-500/15 px-4 py-2 text-xs font-medium text-violet-200 hover:bg-violet-500/25"
              >
                Try Again
              </button>
            )}
          </section>
        )}

        {!isLoading && !loadError && interview && isFinished && (
          <section className="glass-panel space-y-4 p-8 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-emerald-400/30 bg-emerald-400/10 text-emerald-300">
              <svg
                className="h-6 w-6"
                fill="none"
                viewBox="0 0 24 24"
                strokeWidth={1.75}
                stroke="currentColor"
                aria-hidden="true"
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" />
              </svg>
            </div>
            <span className="section-label text-emerald-300">Interview Complete</span>
            <h2 className="text-2xl font-semibold tracking-tight text-white">
              Thank You for Sharing Your Requirements
            </h2>
            <p className="mx-auto max-w-lg text-sm leading-relaxed text-slate-400">
              {interview.status === 'needs_freelancer_review'
                ? 'Thank you for sharing your thoughts. Your responses have been saved for your project lead, who will follow up on any remaining details.'
                : 'Everything we discussed has been captured cleanly for your project lead.'}
            </p>

            {interview.clientSummary?.confirmedPoints?.length > 0 && (
              <div className="mx-auto mt-4 max-w-lg space-y-2.5 rounded-xl border border-white/10 bg-white/[0.03] p-5 text-left">
                <span className="section-label block text-[10px] text-emerald-300">
                  What We Understood About Your Project
                </span>
                <ul className="space-y-2 text-xs leading-relaxed text-slate-300">
                  {interview.clientSummary.confirmedPoints.map((point, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400" />
                      <span>{point}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <p className="text-xs text-slate-500">
              Project: {interview.projectTitle} · {interview.turnsCompleted} response
              {interview.turnsCompleted === 1 ? '' : 's'} recorded
            </p>
          </section>
        )}

        {!isLoading && !loadError && interview && !isFinished && interview.currentQuestion && (
          <section className="glass-panel space-y-6 p-6 sm:p-8">
            <div className="border-b border-white/10 pb-4">
              <span className="section-label">{interview.projectTitle}</span>
              <p className="mt-1 text-xs text-slate-400">
                Explain things in your own words—we&apos;ll ask a few quick follow-ups so nothing
                gets missed.
              </p>
            </div>

            {interview.conversationHistory?.length > 0 && (
              <div className="space-y-3 border-b border-white/10 pb-5">
                {interview.conversationHistory.map((item) => (
                  <div key={item.id} className="space-y-1.5 text-xs">
                    <p className="text-slate-400">{item.question}</p>
                    <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-slate-300">
                      {item.answer}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {versionConflict && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-xs text-amber-200"
              >
                <span>
                  This question was updated elsewhere. Reload to see the latest question (your
                  draft text is preserved).
                </span>
                <button
                  type="button"
                  onClick={loadInterview}
                  className="rounded-lg border border-amber-300/40 bg-white/5 px-3 py-1.5 font-medium text-amber-100 hover:bg-white/10"
                >
                  Reload Question
                </button>
              </div>
            )}

            <div className="space-y-3">
              <h2 className="text-xl font-semibold leading-snug text-white sm:text-2xl">
                {interview.currentQuestion.question}
              </h2>
              <p className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm leading-relaxed text-slate-300">
                {interview.currentQuestion.plainExplanation}
              </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label htmlFor="client-answer" className="sr-only">
                  Your Answer
                </label>
                <textarea
                  id="client-answer"
                  rows={5}
                  maxLength={1500}
                  value={answerDraft}
                  onChange={(e) => setAnswerDraft(e.target.value)}
                  disabled={isSubmitting}
                  placeholder="Share what you have in mind..."
                  className="glass-input resize-y text-sm leading-relaxed"
                />
              </div>

              {submitError && !versionConflict && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
                >
                  {submitError}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-[11px] text-slate-500">
                  {answerDraft.length} / 1,500 characters
                </span>
                <button
                  type="submit"
                  disabled={!answerDraft.trim() || isSubmitting}
                  className="btn-primary disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {isSubmitting ? (
                    <>
                      <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent" />
                      Thinking...
                    </>
                  ) : (
                    'Continue'
                  )}
                </button>
              </div>
            </form>
          </section>
        )}
      </main>
    </div>
  );
}
