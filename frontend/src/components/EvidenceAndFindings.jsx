import { useState } from 'react';

const TAB_CONFIG = [
  {
    key: 'confirmed',
    label: 'Confirmed',
    badgeClass: 'border-emerald-400/30 bg-emerald-400/10 text-emerald-300',
  },
  {
    key: 'unclear',
    label: 'Unclear',
    badgeClass: 'border-amber-400/30 bg-amber-400/10 text-amber-300',
  },
  {
    key: 'missing',
    label: 'Missing',
    badgeClass: 'border-rose-400/30 bg-rose-400/10 text-rose-300',
  },
];

export default function EvidenceAndFindings({ originalRequest, intakeContext, findings }) {
  const [activeTab, setActiveTab] = useState('confirmed');

  const confirmed = findings?.confirmed ?? [];
  const unclear = findings?.unclear ?? [];
  const missing = findings?.missing ?? [];

  const counts = {
    confirmed: confirmed.length,
    unclear: unclear.length,
    missing: missing.length,
  };

  const contextEntries = Object.entries(intakeContext || {}).filter(
    ([, val]) => val !== null && val !== undefined && String(val).trim() !== ''
  );

  return (
    <div className="space-y-6">
      {/* Immutable Original Request */}
      <section className="glass-panel p-6">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="section-label">Immutable Source Evidence</span>
            <h2 className="mt-1 text-lg font-semibold text-slate-100">Original Client Request</h2>
          </div>
          <span className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-[11px] font-medium text-slate-400">
            Preserved Verbatim
          </span>
        </div>

        <div className="rounded-xl border border-white/10 bg-[#071120] p-4 text-sm leading-relaxed text-slate-200 whitespace-pre-wrap">
          {originalRequest}
        </div>

        {contextEntries.length > 0 && (
          <div className="mt-4 border-t border-white/10 pt-4">
            <p className="section-label mb-2.5">Contextual Intake (Not Verified Scope)</p>
            <div className="flex flex-wrap gap-2">
              {contextEntries.map(([key, val]) => (
                <div
                  key={key}
                  className="rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs text-slate-400"
                >
                  <span className="font-medium text-slate-500">{key}: </span>
                  <span className="text-slate-100">{val}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Findings Classification */}
      <section className="glass-panel p-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <span className="section-label">Evidence Audit</span>
            <h2 className="mt-1 text-lg font-semibold text-slate-100">Requirements Findings</h2>
          </div>

          <div className="flex flex-wrap gap-2">
            {TAB_CONFIG.map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`inline-flex items-center gap-2 rounded-xl border px-3.5 py-1.5 text-xs font-medium transition ${
                  activeTab === tab.key
                    ? 'glow-active'
                    : 'border-white/10 bg-white/5 text-slate-400 hover:bg-white/[0.04] hover:text-slate-100'
                }`}
              >
                <span>{tab.label}</span>
                <span className={`rounded-full border px-2 py-0.5 text-[10px] ${tab.badgeClass}`}>
                  {counts[tab.key]}
                </span>
              </button>
            ))}
          </div>
        </div>

        {activeTab === 'confirmed' && (
          <div className="space-y-3">
            {confirmed.length === 0 ? (
              <p className="rounded-xl border border-white/10 bg-white/[0.03] p-4 text-xs text-slate-500">
                No confirmed requirements were identified in the original request.
              </p>
            ) : (
              confirmed.map((item) => (
                <article key={item.id} className="glass-card p-4">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
                      Confirmed
                    </span>
                    <span className="text-[11px] font-mono text-slate-400">{item.id}</span>
                  </div>
                  <p className="text-sm font-medium text-slate-100">{item.statement}</p>
                  <blockquote className="mt-2.5 rounded-lg border-l-2 border-emerald-500 bg-emerald-400/5 px-3 py-2 text-xs text-slate-300">
                    <span className="section-label mr-2 text-[10px] text-emerald-300">
                      Evidence Quote:
                    </span>
                    &ldquo;{item.sourceQuote}&rdquo;
                  </blockquote>
                </article>
              ))
            )}
          </div>
        )}

        {activeTab === 'unclear' && (
          <div className="space-y-3">
            {unclear.length === 0 ? (
              <p className="rounded-xl border border-white/10 bg-white/[0.03] p-4 text-xs text-slate-500">
                No ambiguous statements flagged in the original request.
              </p>
            ) : (
              unclear.map((item) => (
                <article key={item.id} className="glass-card p-4">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="rounded-full border border-amber-400/30 bg-amber-400/10 px-2.5 py-0.5 text-[11px] font-medium text-amber-300">
                      Unclear / Vague
                    </span>
                    <span className="text-[11px] font-mono text-slate-400">{item.id}</span>
                  </div>
                  <p className="text-sm font-medium text-slate-100">{item.statement}</p>
                  <p className="mt-1.5 text-xs text-amber-200">{item.ambiguity}</p>
                  <blockquote className="mt-2.5 rounded-lg border-l-2 border-amber-500 bg-amber-400/5 px-3 py-2 text-xs text-slate-300">
                    <span className="section-label mr-2 text-[10px] text-amber-300">
                      Source Quote:
                    </span>
                    &ldquo;{item.sourceQuote}&rdquo;
                  </blockquote>
                </article>
              ))
            )}
          </div>
        )}

        {activeTab === 'missing' && (
          <div className="space-y-3">
            {missing.length === 0 ? (
              <p className="rounded-xl border border-white/10 bg-white/[0.03] p-4 text-xs text-slate-500">
                No missing decisions flagged.
              </p>
            ) : (
              missing.map((item) => (
                <article key={item.id} className="glass-card p-4">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="rounded-full border border-rose-400/30 bg-rose-400/10 px-2.5 py-0.5 text-[11px] font-medium text-rose-300">
                      Missing Decision
                    </span>
                    <span className="text-[11px] font-mono text-slate-400">{item.id}</span>
                  </div>
                  <p className="text-sm font-medium text-slate-100">{item.topic}</p>
                  <p className="mt-1 text-xs text-slate-400">{item.reason}</p>
                </article>
              ))
            )}
          </div>
        )}
      </section>
    </div>
  );
}
