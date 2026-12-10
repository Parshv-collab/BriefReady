import { useId, useRef } from 'react';
import { useDialogFocus } from '../hooks/useDialogFocus.js';

export default function HistoryDrawer({
  isOpen,
  onClose,
  briefs,
  isLoading,
  error,
  onSelectBrief,
  activeBriefId,
}) {
  const titleId = useId();
  const drawerRef = useRef(null);
  const closeRef = useRef(null);

  useDialogFocus({
    isOpen,
    onClose,
    containerRef: drawerRef,
    initialFocusRef: closeRef,
  });

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-slate-950/70 backdrop-blur-sm"
      onClick={onClose}
    >
      <aside
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
        className="glass-panel flex h-full w-full max-w-md flex-col rounded-none rounded-l-3xl border-r-0 p-6 outline-none"
      >
        <div className="mb-5 flex items-center justify-between border-b border-white/10 pb-4">
          <div>
            <span className="section-label">Workspace History</span>
            <h2 id={titleId} className="mt-1 text-lg font-semibold text-slate-100">
              Saved Client Briefs
            </h2>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="rounded-xl border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-white/10 hover:text-white"
          >
            Close
          </button>
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto pr-1">
          {isLoading && <p className="text-xs text-slate-400">Loading workspace briefs...</p>}

          {error && (
            <div
              role="alert"
              className="rounded-xl border border-rose-400/30 bg-rose-500/10 p-3 text-xs text-rose-200"
            >
              {error}
            </div>
          )}

          {!isLoading && !error && briefs.length === 0 && (
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-5 text-center text-xs text-slate-400">
              No saved briefs in this workspace yet. Analyze a project request to create one.
            </div>
          )}

          {briefs.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectBrief(item.id)}
              className={`glass-card w-full p-4 text-left ${
                item.id === activeBriefId ? 'glow-active' : ''
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-violet-300">
                  {item.clientLabel || 'Unlabeled Client'}
                </span>
                {item.outcomeVerifiedAt && (
                  <span className="rounded-full border border-emerald-400/30 bg-emerald-400/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                    Outcome Verified
                  </span>
                )}
              </div>
              <p className="mt-1 line-clamp-1 text-sm font-medium text-slate-100">{item.title}</p>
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
