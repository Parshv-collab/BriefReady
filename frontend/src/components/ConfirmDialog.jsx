import { useId, useRef } from 'react';
import { useDialogFocus } from '../hooks/useDialogFocus.js';

/**
 * Shared confirmation dialog (U-04, U-05, U-08, U-09): dialog semantics,
 * Escape to close, backdrop click to close, and initial focus on the action.
 */
export default function ConfirmDialog({
  isOpen,
  title,
  description,
  detail,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'default',
  isBusy = false,
  onConfirm,
  onCancel,
}) {
  const titleId = useId();
  const descriptionId = useId();
  const confirmRef = useRef(null);
  const dialogRef = useRef(null);

  useDialogFocus({
    isOpen,
    onClose: isBusy ? undefined : onCancel,
    containerRef: dialogRef,
    initialFocusRef: confirmRef,
  });

  if (!isOpen) return null;

  const confirmClass =
    tone === 'danger'
      ? 'bg-rose-500/90 text-white hover:bg-rose-500'
      : 'bg-violet-500 text-white hover:bg-violet-400';

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm"
      onClick={() => !isBusy && onCancel?.()}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
        className="glass-panel w-full max-w-lg space-y-4 p-6 outline-none"
      >
        <div className="space-y-1.5">
          <h2 id={titleId} className="text-lg font-semibold text-slate-100">
            {title}
          </h2>
          <p id={descriptionId} className="text-sm leading-relaxed text-slate-400">
            {description}
          </p>
        </div>

        {detail && <div className="space-y-3">{detail}</div>}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onCancel}
            disabled={isBusy}
            className="rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-xs font-medium text-slate-300 hover:bg-white/10 disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            ref={confirmRef}
            type="button"
            onClick={onConfirm}
            disabled={isBusy}
            className={`rounded-xl px-4 py-2 text-xs font-semibold shadow-lg transition disabled:opacity-50 ${confirmClass}`}
          >
            {isBusy ? 'Working...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
