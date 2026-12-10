// Focus-management primitives for accessible dialogs. Kept DOM-framework-free so
// the traversal rules can be regression-tested without a browser.

export const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(", ");

export function isFocusable(element) {
  if (!element) return false;
  if (element.disabled) return false;
  if (element.getAttribute && element.getAttribute("aria-hidden") === "true")
    return false;
  if (element.getAttribute && element.getAttribute("tabindex") === "-1")
    return false;
  return typeof element.focus === "function";
}

export function getFocusableElements(container) {
  if (!container || typeof container.querySelectorAll !== "function") return [];
  return Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR)).filter(
    isFocusable,
  );
}

/**
 * Returns the element that should receive focus for a Tab press, or null when
 * the browser's default focus movement should be left alone.
 * Wraps from last→first (Tab) and first→last (Shift+Tab).
 */
export function getTrapTarget(elements, activeElement, shiftKey = false) {
  if (!Array.isArray(elements) || elements.length === 0) return null;
  const index = elements.indexOf(activeElement);
  if (index === -1) {
    return shiftKey ? elements[elements.length - 1] : elements[0];
  }
  if (shiftKey) {
    return index === 0 ? elements[elements.length - 1] : null;
  }
  return index === elements.length - 1 ? elements[0] : null;
}

export function restoreFocus(element) {
  if (element && typeof element.focus === "function") {
    element.focus();
    return true;
  }
  return false;
}
