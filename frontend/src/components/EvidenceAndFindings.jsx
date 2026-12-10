import { useState } from "react";

const TAB_CONFIG = [
  {
    key: "confirmed",
    label: "Confirmed",
    badgeClass: "border-success/30 bg-success-soft text-success",
  },
  {
    key: "unclear",
    label: "Unclear",
    badgeClass: "border-warning/30 bg-warning-soft text-warning",
  },
  {
    key: "missing",
    label: "Missing",
    badgeClass: "border-danger/30 bg-danger-soft text-danger",
  },
];

export default function EvidenceAndFindings({
  originalRequest,
  intakeContext,
  findings,
}) {
  const [activeTab, setActiveTab] = useState("confirmed");

  const confirmed = findings?.confirmed ?? [];
  const unclear = findings?.unclear ?? [];
  const missing = findings?.missing ?? [];

  const counts = {
    confirmed: confirmed.length,
    unclear: unclear.length,
    missing: missing.length,
  };

  const contextEntries = Object.entries(intakeContext || {}).filter(
    ([, val]) => val !== null && val !== undefined && String(val).trim() !== "",
  );

  return (
    <div className="space-y-6">
      {/* Immutable Original Request */}
      <section className="card p-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="eyebrow">Immutable Source Evidence</span>
            <h2 className="mt-1 text-lg font-semibold text-ink">
              Original Client Request
            </h2>
          </div>
          <span className="rounded-full border border-line bg-surface-muted px-3 py-1 text-[11px] font-medium text-muted">
            Preserved Verbatim
          </span>
        </div>

        <div className="rounded-md border border-line bg-surface-muted p-4 text-sm leading-relaxed text-ink whitespace-pre-wrap">
          {originalRequest}
        </div>

        {contextEntries.length > 0 && (
          <div className="mt-4 border-t border-line pt-4">
            <p className="eyebrow mb-2.5">
              Contextual Intake (Not Verified Scope)
            </p>
            <div className="flex flex-wrap gap-2">
              {contextEntries.map(([key, val]) => (
                <div
                  key={key}
                  className="rounded-md border border-line bg-surface-muted px-3 py-1.5 text-xs text-muted"
                >
                  <span className="font-medium text-muted">
                    {formatContextLabel(key)}:{" "}
                  </span>
                  <span className="text-ink">{val}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Findings Classification */}
      <section className="card p-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="eyebrow">Evidence Audit</span>
            <h2 className="mt-1 text-lg font-semibold text-ink">
              Requirements Findings
            </h2>
          </div>

          <div className="flex flex-wrap gap-2">
            {TAB_CONFIG.map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`inline-flex items-center gap-2 rounded-md border px-3.5 py-1.5 text-xs font-medium transition ${
                  activeTab === tab.key
                    ? "tab-active"
                    : "border-line bg-surface-muted text-muted hover:bg-surface-muted hover:text-ink"
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`rounded-full border px-2 py-0.5 text-[10px] ${tab.badgeClass}`}
                >
                  {counts[tab.key]}
                </span>
              </button>
            ))}
          </div>
        </div>

        {activeTab === "confirmed" && (
          <div className="space-y-3">
            {confirmed.length === 0 ? (
              <p className="rounded-md border border-line bg-surface-muted p-4 text-xs text-muted">
                No confirmed requirements were identified in the original
                request.
              </p>
            ) : (
              confirmed.map((item) => (
                <article key={item.id} className="card-muted p-4">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="rounded-full border border-success/30 bg-success-soft px-2.5 py-0.5 text-[11px] font-medium text-success">
                      Confirmed
                    </span>
                    <span className="text-[11px] font-mono text-muted">
                      {item.id}
                    </span>
                  </div>
                  <p className="text-sm font-medium text-ink">
                    {item.statement}
                  </p>
                  <blockquote className="mt-2.5 rounded-md border-l-2 border-success bg-success-soft px-3 py-2 text-xs text-ink-2">
                    <span className="eyebrow mr-2 text-[10px] text-success">
                      Evidence Quote:
                    </span>
                    &ldquo;{item.sourceQuote}&rdquo;
                  </blockquote>
                </article>
              ))
            )}
          </div>
        )}

        {activeTab === "unclear" && (
          <div className="space-y-3">
            {unclear.length === 0 ? (
              <p className="rounded-md border border-line bg-surface-muted p-4 text-xs text-muted">
                No ambiguous statements flagged in the original request.
              </p>
            ) : (
              unclear.map((item) => (
                <article key={item.id} className="card-muted p-4">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="rounded-full border border-warning/30 bg-warning-soft px-2.5 py-0.5 text-[11px] font-medium text-warning">
                      Unclear / Vague
                    </span>
                    <span className="text-[11px] font-mono text-muted">
                      {item.id}
                    </span>
                  </div>
                  <p className="text-sm font-medium text-ink">
                    {item.statement}
                  </p>
                  <p className="mt-1.5 text-xs text-warning">
                    {item.ambiguity}
                  </p>
                  <blockquote className="mt-2.5 rounded-md border-l-2 border-warning bg-warning-soft px-3 py-2 text-xs text-ink-2">
                    <span className="eyebrow mr-2 text-[10px] text-warning">
                      Source Quote:
                    </span>
                    &ldquo;{item.sourceQuote}&rdquo;
                  </blockquote>
                </article>
              ))
            )}
          </div>
        )}

        {activeTab === "missing" && (
          <div className="space-y-3">
            {missing.length === 0 ? (
              <p className="rounded-md border border-line bg-surface-muted p-4 text-xs text-muted">
                No missing decisions flagged.
              </p>
            ) : (
              missing.map((item) => (
                <article key={item.id} className="card-muted p-4">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="rounded-full border border-danger/30 bg-danger-soft px-2.5 py-0.5 text-[11px] font-medium text-danger">
                      Missing Decision
                    </span>
                    <span className="text-[11px] font-mono text-muted">
                      {item.id}
                    </span>
                  </div>
                  <p className="text-sm font-medium text-ink">{item.topic}</p>
                  <p className="mt-1 text-xs text-muted">{item.reason}</p>
                </article>
              ))
            )}
          </div>
        )}
      </section>
    </div>
  );
}

function formatContextLabel(key) {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/^./, (char) => char.toUpperCase());
}
