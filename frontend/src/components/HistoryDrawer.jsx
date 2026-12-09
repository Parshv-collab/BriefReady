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
    <div className="fixed inset-0 z-40 flex justify-end bg-slate-900/25 backdrop-blur-sm">
      <aside className="flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white/95 p-6 backdrop-blur-2xl shadow-2xl">
        <div className="mb-5 flex items-center justify-between border-b border-slate-200 pb-4">
          <div>
            <span className="section-label">Workspace History</span>
            <h2 className="mt-1 text-lg font-semibold text-slate-900">Saved Client Briefs</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
          >
            Close
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto pr-1">
          {isLoading && (
            <p className="text-xs text-slate-500">Loading workspace briefs...</p>
          )}

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
              {error}
            </div>
          )}

          {!isLoading && !error && briefs.length === 0 && (
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-5 text-center text-xs text-slate-500">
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
                <span className="text-[11px] font-medium text-sky-700">
                  {item.clientLabel || 'Unlabeled Client'}
                </span>
                {item.outcomeVerifiedAt && (
                  <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
                    Outcome Verified
                  </span>
                )}
              </div>
              <p className="mt-1 text-sm font-medium text-slate-900 line-clamp-1">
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
