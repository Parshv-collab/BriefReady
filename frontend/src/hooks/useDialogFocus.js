import { useEffect, useRef } from "react";
import {
  getFocusableElements,
  restoreFocus,
} from "../utils/focusTrap.js";
import {
  acquireDialogScrollLock,
  getTopmostDialog,
  isTopmostDialog,
  registerDialog,
  routeDialogKey,
  shouldRestoreFocus,
  unregisterDialog,
} from "../utils/dialogFocusScope.js";

/**
 * Accessible dialog lifecycle:
 * - joins a shared dialog stack, so only the topmost dialog owns focus,
 * - remembers and restores the trigger element,
 * - moves initial focus inside the dialog,
 * - traps Tab/Shift+Tab inside it,
 * - closes on Escape (topmost dialog only),
 * - locks background scrolling while any dialog is open.
 *
 * onClose is held in a ref so an inline callback does not re-run the effect
 * (which would restore focus while the dialog is still open).
 */
export function useDialogFocus({
  isOpen,
  onClose,
  containerRef,
  initialFocusRef = null,
  lockScroll = true,
}) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const previouslyFocused = useRef(null);
  const scopeRef = useRef({});

  useEffect(() => {
    if (!isOpen) return undefined;

    const doc = typeof document !== "undefined" ? document : null;
    if (!doc) return undefined;

    const scope = scopeRef.current;
    registerDialog(scope, containerRef.current);
    previouslyFocused.current = doc.activeElement;
    const releaseScroll = lockScroll ? acquireDialogScrollLock(doc) : () => {};

    const focusInitial = () => {
      const container = containerRef.current;
      const target =
        initialFocusRef?.current ||
        getFocusableElements(container)[0] ||
        container;
      if (target && typeof target.focus === "function") {
        target.focus();
      }
    };

    // Wait one frame so conditionally rendered dialog content is mounted.
    const frame =
      typeof requestAnimationFrame === "function"
        ? requestAnimationFrame(focusInitial)
        : setTimeout(focusInitial, 0);

    const handleKeyDown = (event) => {
      if (event.key !== "Tab" && event.key !== "Escape") return;

      const decision = routeDialogKey({
        scope,
        key: event.key,
        shiftKey: event.shiftKey,
        elements: getFocusableElements(containerRef.current),
        activeElement: doc.activeElement,
      });

      if (decision.action === "ignore" || decision.action === "allow") return;

      event.preventDefault();
      event.stopPropagation();

      if (decision.action === "close") {
        onCloseRef.current?.();
        return;
      }
      if (decision.action === "focus-container") {
        containerRef.current?.focus?.();
        return;
      }
      decision.target?.focus?.();
    };

    // A background dialog must not keep focus while a nested dialog is open.
    const handleFocusIn = (event) => {
      if (isTopmostDialog(scope)) return;
      const topmost = getTopmostDialog();
      const container = topmost?.container;
      if (!container) return;
      if (event.target && container.contains?.(event.target)) return;
      const target = getFocusableElements(container)[0] || container;
      target?.focus?.();
    };

    doc.addEventListener("keydown", handleKeyDown);
    doc.addEventListener("focusin", handleFocusIn);
    return () => {
      if (typeof cancelAnimationFrame === "function")
        cancelAnimationFrame(frame);
      else clearTimeout(frame);
      doc.removeEventListener("keydown", handleKeyDown);
      doc.removeEventListener("focusin", handleFocusIn);
      const restore = shouldRestoreFocus(scope);
      unregisterDialog(scope);
      releaseScroll();
      if (restore) {
        restoreFocus(previouslyFocused.current);
      }
    };
  }, [isOpen, containerRef, initialFocusRef, lockScroll]);
}
