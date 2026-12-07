import { useState } from 'react';

const EMPTY_CONTEXT = {
  projectType: '',
  budget: '',
  deadline: '',
  targetAudience: '',
  mainObjective: '',
  existingMaterials: '',
  additionalNotes: '',
};

export default function IntakeWorkspace({ onAnalyze, isAnalyzing, error }) {
  const [originalRequest, setOriginalRequest] = useState('');
  const [clientLabel, setClientLabel] = useState('');
  const [intakeContext, setIntakeContext] = useState(EMPTY_CONTEXT);
  const [showContext, setShowContext] = useState(true);

  const handleContextChange = (field, value) => {
    setIntakeContext((prev) => ({ ...prev, [field]: value }));
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    const cleanedContext = Object.fromEntries(
      Object.entries(intakeContext).map(([k, v]) => [k, v.trim() || null])
    );
    onAnalyze({
      originalRequest,
      clientLabel: clientLabel.trim() || null,
      intakeContext: cleanedContext,
    });
  };

  const charCount = originalRequest.length;
  const isValidLength = originalRequest.trim().length >= 10 && charCount <= 8000;

  return (
    <form onSubmit={handleSubmit} className="grid grid-cols-1 gap-6 lg:grid-cols-12">
      {/* Left: Raw Project Request (Immutable Evidence Source) */}
      <section className="glass-panel p-6 lg:col-span-7 flex flex-col">
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <span className="section-label">Step 01 · Primary Evidence</span>
            <h2 className="mt-1 text-xl font-semibold tracking-tight text-white">
              Original Client Request
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Paste the client&apos;s raw message, email, or notes verbatim. This text is preserved unchanged as the audit source.
            </p>
          </div>
          <span className="rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-slate-300">
            Immutable
          </span>
        </div>

        <label htmlFor="original-request" className="sr-only">
          Original Client Request
        </label>
        <textarea
          id="original-request"
          rows={12}
          value={originalRequest}
          onChange={(e) => setOriginalRequest(e.target.value)}
          placeholder="Paste the client's exact project request here (minimum 10 characters)..."
          className="glass-input flex-1 resize-y font-normal leading-relaxed"
        />

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-400">
            <span className={charCount > 8000 ? 'text-rose-300' : ''}>
              {charCount} / 8,000 characters
            </span>
          </div>

          <button
            type="submit"
            disabled={!isValidLength || isAnalyzing}
            className="inline-flex items-center justify-center gap-2 rounded-xl border border-sky-400/40 bg-sky-400/15 px-5 py-2.5 text-sm font-medium text-sky-100 shadow-[0_0_24px_rgba(56,189,248,0.18)] transition hover:bg-sky-400/25 disabled:cursor-not-allowed disabled:border-white/10 disabled:bg-white/5 disabled:text-slate-500 disabled:shadow-none"
          >
            {isAnalyzing ? (
              <>
                <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-sky-200 border-t-transparent" />
                Analyzing Requirements...
              </>
            ) : (
              'Analyze Request'
            )}
          </button>
        </div>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
          >
            <p className="font-semibold">Analysis Error</p>
            <p className="mt-0.5 text-rose-200/90">{error}</p>
          </div>
        )}
      </section>

      {/* Right: Contextual Intake Metadata */}
      <section className="glass-panel p-6 lg:col-span-5">
        <div className="mb-4 flex items-center justify-between gap-2">
          <div>
            <span className="section-label">Step 02 · Intake Context</span>
            <h2 className="mt-1 text-lg font-semibold tracking-tight text-white">
              Contextual Details
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setShowContext((v) => !v)}
            className="rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:bg-white/[0.08]"
          >
            {showContext ? 'Collapse' : 'Expand'}
          </button>
        </div>

        <p className="mb-4 rounded-xl border border-white/10 bg-white/[0.02] px-3.5 py-2.5 text-xs text-slate-400">
          Intake context is stored separately from original-request evidence and is never treated as confirmed scope on its own.
        </p>

        {showContext && (
          <div className="space-y-3.5">
            <div>
              <label htmlFor="client-label" className="mb-1 block text-xs font-medium text-slate-300">
                Client / Project Label
              </label>
              <input
                id="client-label"
                type="text"
                maxLength={120}
                value={clientLabel}
                onChange={(e) => setClientLabel(e.target.value)}
                placeholder="e.g., Acme Clinic Portal"
                className="glass-input"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="project-type" className="mb-1 block text-xs font-medium text-slate-300">
                  Project Type
                </label>
                <input
                  id="project-type"
                  type="text"
                  maxLength={200}
                  value={intakeContext.projectType}
                  onChange={(e) => handleContextChange('projectType', e.target.value)}
                  placeholder="e.g., Web App, Internal Tool"
                  className="glass-input"
                />
              </div>

              <div>
                <label htmlFor="budget" className="mb-1 block text-xs font-medium text-slate-300">
                  Stated Budget
                </label>
                <input
                  id="budget"
                  type="text"
                  maxLength={200}
                  value={intakeContext.budget}
                  onChange={(e) => handleContextChange('budget', e.target.value)}
                  placeholder="e.g., $15,000"
                  className="glass-input"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="deadline" className="mb-1 block text-xs font-medium text-slate-300">
                  Target Deadline
                </label>
                <input
                  id="deadline"
                  type="text"
                  maxLength={200}
                  value={intakeContext.deadline}
                  onChange={(e) => handleContextChange('deadline', e.target.value)}
                  placeholder="e.g., Q3 2027"
                  className="glass-input"
                />
              </div>

              <div>
                <label htmlFor="target-audience" className="mb-1 block text-xs font-medium text-slate-300">
                  Target Audience
                </label>
                <input
                  id="target-audience"
                  type="text"
                  maxLength={300}
                  value={intakeContext.targetAudience}
                  onChange={(e) => handleContextChange('targetAudience', e.target.value)}
                  placeholder="e.g., Clinic reception staff"
                  className="glass-input"
                />
              </div>
            </div>

            <div>
              <label htmlFor="main-objective" className="mb-1 block text-xs font-medium text-slate-300">
                Main Objective
              </label>
              <input
                id="main-objective"
                type="text"
                maxLength={500}
                value={intakeContext.mainObjective}
                onChange={(e) => handleContextChange('mainObjective', e.target.value)}
                placeholder="Primary business outcome"
                className="glass-input"
              />
            </div>

            <div>
              <label htmlFor="existing-materials" className="mb-1 block text-xs font-medium text-slate-300">
                Existing Materials
              </label>
              <input
                id="existing-materials"
                type="text"
                maxLength={500}
                value={intakeContext.existingMaterials}
                onChange={(e) => handleContextChange('existingMaterials', e.target.value)}
                placeholder="e.g., Brand guide, Figma wireframes"
                className="glass-input"
              />
            </div>

            <div>
              <label htmlFor="additional-notes" className="mb-1 block text-xs font-medium text-slate-300">
                Additional Notes
              </label>
              <textarea
                id="additional-notes"
                rows={2}
                maxLength={1000}
                value={intakeContext.additionalNotes}
                onChange={(e) => handleContextChange('additionalNotes', e.target.value)}
                placeholder="Optional context or constraints"
                className="glass-input resize-y"
              />
            </div>
          </div>
        )}
      </section>
    </form>
  );
}
