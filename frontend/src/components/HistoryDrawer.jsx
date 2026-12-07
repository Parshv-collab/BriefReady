export default function HistoryDrawer({
  isOpen,
  onClose,
  briefs,
  isLoading,
  error,
  onSelectBrief,
  activeBriefId,
}) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/60 backdrop-blur-sm">
      <aside className="flex h-full w-full max-w-md flex-col border-l border-white/10 bg-[#0b1018]/95 p-6 backdrop-blur-2xl shadow-2xl">
        <div className="mb-5 flex items-center justify-between border-b border-white/10 pb-4">
          <div>
            <span className="section-label">Workspace History</span>
            <h2 className="mt-1 text-lg font-semibold text-white">Saved Client Briefs</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs text-slate-300 hover:bg-white/[0.08]"
          >
            Close
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto pr-1">
          {isLoading && (
            <p className="text-xs text-slate-400">Loading workspace briefs...</p>
          )}

          {error && (
            <div className="rounded-xl border border-rose-400/30 bg-rose-500/10 p-3 text-xs text-rose-200">
              {error}
            </div>
          )}

          {!isLoading && !error && briefs.length === 0 && (
            <div className="rounded-xl border border-white/10 bg-white/[0.02] p-5 text-center text-xs text-slate-400">
              No saved briefs in this workspace yet. Analyze a project request to create one.
            </div>
          )}

          {briefs.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectBrief(item.id)}
              className={`w-full text-left glass-card p-4 ${
                item.id === activeBriefId ? 'glow-active' : ''
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-sky-300">
                  {item.clientLabel || 'Unlabeled Client'}
                </span>
                {item.outcomeVerifiedAt && (
                  <span className="rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2 py-0.5 text-[10px] text-emerald-200">
                    Outcome Verified
                  </span>
                )}
              </div>
              <p className="mt-1 text-sm font-medium text-white line-clamp-1">
                {item.title}
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                {new Date(item.createdAt).toLocaleString()}
              </p>
            </button>
          ))}
        </div>
      </aside>
    </div>
  );
}
