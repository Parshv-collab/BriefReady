import { useCallback, useEffect, useState } from 'react';
import {
  getPublicInterview,
  submitPublicInterviewAnswer,
} from '../api/briefsApi.js';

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
    interview?.status === 'completed' ||
    interview?.status === 'needs_freelancer_review';

  return (
    <div className="min-h-screen flex flex-col">
      {/* Minimal Client Header (No Freelancer Nav or History) */}
      <header className="border-b border-slate-200/80 bg-white/80 backdrop-blur-xl">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-sky-200 bg-[#e8f4fe] text-xs font-bold tracking-wider text-sky-900">
              BR
            </div>
            <div>
              <h1 className="text-sm font-semibold tracking-tight text-slate-900">
                BriefReady
              </h1>
              <p className="text-[11px] text-slate-500">
                Project Conversation
              </p>
            </div>
          </div>

          {interview && !isFinished && (
            <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[11px] font-medium text-slate-600">
              Step {interview.turnNumber}
            </span>
          )}
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center px-4 py-10 sm:px-6">
        {isLoading && (
          <section className="glass-panel p-8 text-center">
            <div className="mx-auto mb-3 h-6 w-6 animate-spin rounded-full border-2 border-sky-600 border-t-transparent" />
            <p className="text-sm text-slate-600">Loading your project interview...</p>
          </section>
        )}

        {!isLoading && loadError && (
          <section className="glass-panel p-8 text-center space-y-4">
            <span className="section-label text-rose-600">Interview Unavailable</span>
            <h2 className="text-xl font-semibold text-slate-900">
              {loadError.code === 'INTERVIEW_EXPIRED'
                ? 'This Interview Link Has Expired'
                : loadError.code === 'INTERVIEW_REVOKED'
                  ? 'This Interview Link Was Replaced'
                  : 'Unable to Open Interview'}
            </h2>
            <p className="mx-auto max-w-md text-sm text-slate-600">
              {loadError.message}
            </p>
            {loadError.status === 0 && (
              <button
                type="button"
                onClick={loadInterview}
                className="rounded-xl border border-sky-200 bg-[#e8f4fe] px-4 py-2 text-xs font-medium text-sky-900 hover:bg-sky-100"
              >
                Try Again
              </button>
            )}
          </section>
        )}

        {!isLoading && !loadError && interview && isFinished && (
          <section className="glass-panel p-8 text-center space-y-4">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-emerald-200 bg-emerald-50 text-emerald-700">
              <svg
                className="h-6 w-6"
                fill="none"
                viewBox="0 0 24 24"
                strokeWidth={1.75}
                stroke="currentColor"
                aria-hidden="true"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="m4.5 12.75 6 6 9-13.5"
                />
              </svg>
            </div>
            <span className="section-label text-emerald-700">Interview Complete</span>
            <h2 className="text-2xl font-semibold tracking-tight text-slate-900">
              Thank You for Sharing Your Requirements
            </h2>
            <p className="mx-auto max-w-lg text-sm leading-relaxed text-slate-600">
              {interview.status === 'needs_freelancer_review'
                ? 'Thank you for sharing your thoughts. Your responses have been saved for your project lead, who will follow up on any remaining details.'
                : 'Everything we discussed has been captured cleanly for your project lead.'}
            </p>

            {interview.clientSummary?.confirmedPoints?.length > 0 && (
              <div className="mx-auto mt-4 max-w-lg rounded-xl border border-slate-200 bg-slate-50/80 p-5 text-left space-y-2.5">
                <span className="section-label block text-[10px] text-emerald-700">
                  What We Understood About Your Project
                </span>
                <ul className="space-y-2 text-xs leading-relaxed text-slate-700">
                  {interview.clientSummary.confirmedPoints.map((point, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-600" />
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
          <section className="glass-panel p-6 sm:p-8 space-y-6">
            <div className="border-b border-slate-200/80 pb-4">
              <span className="section-label">{interview.projectTitle}</span>
              <p className="mt-1 text-xs text-slate-500">
                Explain things in your own words—we&apos;ll ask a few quick follow-ups so nothing gets missed.
              </p>
            </div>

            {interview.conversationHistory?.length > 0 && (
              <div className="space-y-3 border-b border-slate-200/80 pb-5">
                {interview.conversationHistory.map((item) => (
                  <div key={item.id} className="space-y-1.5 text-xs">
                    <p className="text-slate-500">{item.question}</p>
                    <div className="rounded-xl border border-slate-200 bg-slate-50/90 px-3.5 py-2.5 text-slate-800">
                      {item.answer}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {versionConflict && (
              <div
                role="alert"
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900"
              >
                <span>
                  This question was updated elsewhere. Reload to see the latest question (your draft text is preserved).
                </span>
                <button
                  type="button"
                  onClick={loadInterview}
                  className="rounded-lg border border-amber-300 bg-white px-3 py-1.5 font-medium text-amber-900 hover:bg-amber-100"
                >
                  Reload Question
                </button>
              </div>
            )}

            <div className="space-y-3">
              <h2 className="text-xl font-semibold leading-snug text-slate-900 sm:text-2xl">
                {interview.currentQuestion.question}
              </h2>
              <p className="rounded-xl border border-slate-200/80 bg-slate-50/70 px-4 py-3 text-sm leading-relaxed text-slate-600">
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
                  className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-800"
                >
                  {submitError}
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={!answerDraft.trim() || isSubmitting}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 px-6 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 disabled:shadow-none"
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
