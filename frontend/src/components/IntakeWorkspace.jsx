import { useState } from "react";
import { getIntakeLengthHint } from "../utils/uiHelpers.js";

const EMPTY_CONTEXT = {
  projectType: "",
  budget: "",
  deadline: "",
  targetAudience: "",
  mainObjective: "",
  existingMaterials: "",
  additionalNotes: "",
};

const STARTER_EXAMPLES = [
  "We need a client portal for our dental clinic so patients can book cleanings and view invoices.",
  "Build an internal inventory dashboard for warehouse staff to track stock levels and reorder alerts.",
  "Create a booking and receipt portal for our pet grooming shop. Ready soon.",
];

export default function IntakeWorkspace({ onAnalyze, isAnalyzing, error }) {
  const [originalRequest, setOriginalRequest] = useState("");
  const [clientLabel, setClientLabel] = useState("");
  const [intakeContext, setIntakeContext] = useState(EMPTY_CONTEXT);
  const [showContext, setShowContext] = useState(false);

  const handleContextChange = (field, value) => {
    setIntakeContext((prev) => ({ ...prev, [field]: value }));
  };

  const handleSubmit = (event) => {
    event.preventDefault();
    const cleanedContext = Object.fromEntries(
      Object.entries(intakeContext).map(([k, v]) => [k, v.trim() || null]),
    );
    onAnalyze({
      originalRequest,
      clientLabel: clientLabel.trim() || null,
      intakeContext: cleanedContext,
    });
  };

  const charCount = originalRequest.length;
  const isValidLength =
    originalRequest.trim().length >= 10 && charCount <= 8000;
  const lengthHint = getIntakeLengthHint(originalRequest);

  return (
    <div className="mx-auto max-w-2xl min-h-[calc(100vh-7rem)] flex flex-col justify-center py-6 space-y-6">
      <div className="text-center space-y-2">
        <h2 className="text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
          Start a new <span className="">client brief</span>
        </h2>
        <p className="text-sm text-muted">
          Paste the client&apos;s raw request below. BriefReady extracts
          verified facts and prepares a client interview.
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Main Floating Prompt Card */}
        <section className="card p-4 sm:p-5 space-y-3">
          <label htmlFor="original-request" className="sr-only">
            Original Client Request
          </label>
          <textarea
            id="original-request"
            rows={5}
            value={originalRequest}
            onChange={(e) => setOriginalRequest(e.target.value)}
            placeholder="Paste your client's email, message, or project notes here..."
            aria-describedby="original-request-help"
            className="w-full resize-y bg-transparent text-sm leading-relaxed text-ink placeholder:text-muted focus:outline-none"
          />

          <div className="space-y-1">
            <p id="original-request-help" className="text-[11px] text-muted">
              Between 10 and 8,000 characters. A clear, complete request gives
              the best analysis.
            </p>
            {lengthHint && (
              <p role="status" className="text-[11px] text-warning">
                {lengthHint}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowContext((v) => !v)}
                aria-expanded={showContext}
                aria-controls="intake-context-panel"
                className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-medium transition ${
                  showContext
                    ? "border-brand/30 bg-brand-soft text-brand"
                    : "border-line bg-surface-muted text-ink-2 hover:bg-surface-sunken"
                }`}
              >
                <span aria-hidden="true">{showContext ? "−" : "+"}</span>
                <span>
                  {showContext
                    ? "Hide optional intake context"
                    : "Show optional intake context"}
                </span>
              </button>
              <span
                className={`text-[11px] ${charCount > 8000 ? "text-danger" : "text-muted"}`}
              >
                {charCount} / 8,000
              </span>
            </div>

            <button
              type="submit"
              disabled={!isValidLength || isAnalyzing}
              aria-label="Analyze Request"
              className="btn-primary disabled:cursor-not-allowed disabled:opacity-40"
            >
              {isAnalyzing ? (
                <>
                  <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent" />
                  <span>Analyzing...</span>
                </>
              ) : (
                <>
                  <span>Analyze Request</span>
                  <span aria-hidden="true">→</span>
                </>
              )}
            </button>
          </div>
        </section>

        {error && (
          <div
            role="alert"
            className="rounded-md border border-danger/30 bg-danger-soft px-4 py-3 text-xs text-danger"
          >
            <p className="font-semibold">Analysis Error</p>
            <p className="mt-0.5">{error}</p>
          </div>
        )}

        {/* Expandable Contextual Intake Card */}
        {showContext && (
          <section id="intake-context-panel" className="card p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <span className="eyebrow">Optional Intake Context</span>
                <p className="mt-0.5 text-xs text-muted">
                  Add budget, timing, audience, and goals if you have them.
                  Stored separately from original-request evidence and never
                  treated as confirmed scope on its own.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="client-label"
                  className="mb-1 block text-xs font-medium text-ink-2"
                >
                  Client / Project Label
                </label>
                <input
                  id="client-label"
                  type="text"
                  maxLength={120}
                  value={clientLabel}
                  onChange={(e) => setClientLabel(e.target.value)}
                  placeholder="e.g., Acme Clinic Portal"
                  className="field-input"
                />
              </div>

              <div>
                <label
                  htmlFor="project-type"
                  className="mb-1 block text-xs font-medium text-ink-2"
                >
                  Project Type
                </label>
                <input
                  id="project-type"
                  type="text"
                  maxLength={200}
                  value={intakeContext.projectType}
                  onChange={(e) =>
                    handleContextChange("projectType", e.target.value)
                  }
                  placeholder="e.g., Web App, Internal Tool"
                  className="field-input"
                />
              </div>

              <div>
                <label
                  htmlFor="budget"
                  className="mb-1 block text-xs font-medium text-ink-2"
                >
                  Stated Budget
                </label>
                <input
                  id="budget"
                  type="text"
                  maxLength={200}
                  value={intakeContext.budget}
                  onChange={(e) =>
                    handleContextChange("budget", e.target.value)
                  }
                  placeholder="e.g., $15,000"
                  className="field-input"
                />
              </div>

              <div>
                <label
                  htmlFor="deadline"
                  className="mb-1 block text-xs font-medium text-ink-2"
                >
                  Target Deadline
                </label>
                <input
                  id="deadline"
                  type="text"
                  maxLength={200}
                  value={intakeContext.deadline}
                  onChange={(e) =>
                    handleContextChange("deadline", e.target.value)
                  }
                  placeholder="e.g., Q3 2027"
                  className="field-input"
                />
              </div>

              <div>
                <label
                  htmlFor="target-audience"
                  className="mb-1 block text-xs font-medium text-ink-2"
                >
                  Target Audience
                </label>
                <input
                  id="target-audience"
                  type="text"
                  maxLength={300}
                  value={intakeContext.targetAudience}
                  onChange={(e) =>
                    handleContextChange("targetAudience", e.target.value)
                  }
                  placeholder="e.g., Clinic reception staff"
                  className="field-input"
                />
              </div>

              <div>
                <label
                  htmlFor="main-objective"
                  className="mb-1 block text-xs font-medium text-ink-2"
                >
                  Main Objective
                </label>
                <input
                  id="main-objective"
                  type="text"
                  maxLength={500}
                  value={intakeContext.mainObjective}
                  onChange={(e) =>
                    handleContextChange("mainObjective", e.target.value)
                  }
                  placeholder="Primary business outcome"
                  className="field-input"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="existing-materials"
                  className="mb-1 block text-xs font-medium text-ink-2"
                >
                  Existing Materials
                </label>
                <input
                  id="existing-materials"
                  type="text"
                  maxLength={500}
                  value={intakeContext.existingMaterials}
                  onChange={(e) =>
                    handleContextChange("existingMaterials", e.target.value)
                  }
                  placeholder="e.g., Brand guide, Figma wireframes"
                  className="field-input"
                />
              </div>

              <div>
                <label
                  htmlFor="additional-notes"
                  className="mb-1 block text-xs font-medium text-ink-2"
                >
                  Additional Notes
                </label>
                <input
                  id="additional-notes"
                  type="text"
                  maxLength={1000}
                  value={intakeContext.additionalNotes}
                  onChange={(e) =>
                    handleContextChange("additionalNotes", e.target.value)
                  }
                  placeholder="Optional context or constraints"
                  className="field-input"
                />
              </div>
            </div>
          </section>
        )}
      </form>

      {/* 3 Clean Starter Cards (matching reference layout) */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3 pt-2">
        {STARTER_EXAMPLES.map((example, idx) => (
          <button
            key={idx}
            type="button"
            onClick={() => setOriginalRequest(example)}
            className="card-muted relative flex flex-col justify-between p-4 text-left text-xs leading-relaxed text-muted transition duration-200 hover:-translate-y-0.5 hover:border-brand/30 hover:text-ink"
          >
            <span>{example}</span>
            <span aria-hidden="true" className="mt-3 self-end text-brand">
              ↑
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}
