import { useEffect, useRef } from "react";
import {
  getFocusableElements,
  getTrapTarget,
  restoreFocus,
} from "../utils/focusTrap.js";

/**
 * Accessible dialog lifecycle:
 * - remembers and restores the trigger element,
 * - moves initial focus inside the dialog,
 * - traps Tab/Shift+Tab inside it,
 * - closes on Escape,
 * - locks background scrolling while open.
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
  const isOpenRef = useRef(isOpen);
  isOpenRef.current = isOpen;

  useEffect(() => {
    if (!isOpen) return undefined;

    const doc = typeof document !== "undefined" ? document : null;
    if (!doc) return undefined;

    previouslyFocused.current = doc.activeElement;
    const previousOverflow = lockScroll ? doc.body.style.overflow : null;
    if (lockScroll) doc.body.style.overflow = "hidden";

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
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current?.();
        return;
      }
      if (event.key !== "Tab") return;

      const container = containerRef.current;
      const elements = getFocusableElements(container);
      if (elements.length === 0) {
        event.preventDefault();
        container?.focus?.();
        return;
      }
      const next = getTrapTarget(elements, doc.activeElement, event.shiftKey);
      if (next) {
        event.preventDefault();
        next.focus();
      }
    };

    doc.addEventListener("keydown", handleKeyDown);
    return () => {
      if (typeof cancelAnimationFrame === "function")
        cancelAnimationFrame(frame);
      else clearTimeout(frame);
      doc.removeEventListener("keydown", handleKeyDown);
      if (lockScroll && !isOpenRef.current) {
        doc.body.style.overflow = previousOverflow;
      }
      if (!isOpenRef.current) {
        restoreFocus(previouslyFocused.current);
      }
    };
  }, [isOpen, containerRef, initialFocusRef, lockScroll]);
}
