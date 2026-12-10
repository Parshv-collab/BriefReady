// Shared focus scope for dialogs. Each open dialog registers itself; only the
// most recently opened dialog (the topmost one) may handle Escape or Tab, and
// only that dialog restores focus when it closes. Keeping the routing rules
// here makes nested-dialog behaviour testable without a browser.

import { getTrapTarget } from "./focusTrap.js";

const stack = [];
const scrollLock = {
  count: 0,
  document: null,
  previousOverflow: "",
};

export function registerDialog(scope, container = null) {
  unregisterDialog(scope);
  stack.push({ scope, container });
}

export function unregisterDialog(scope) {
  const index = stack.findIndex((entry) => entry.scope === scope);
  if (index !== -1) stack.splice(index, 1);
}

export function isTopmostDialog(scope) {
  return stack.length > 0 && stack[stack.length - 1].scope === scope;
}

export function getTopmostDialog() {
  return stack.length > 0 ? stack[stack.length - 1] : null;
}

export function getDialogStack() {
  return stack.map((entry) => entry.scope);
}

export function resetDialogFocusScope() {
  stack.length = 0;
  scrollLock.count = 0;
  scrollLock.document = null;
  scrollLock.previousOverflow = "";
}

/**
 * Reference-counted body scroll lock: the first dialog remembers the original
 * overflow, and the last one to close restores it.
 */
export function acquireDialogScrollLock(doc) {
  if (!doc?.body?.style) return () => {};
  if (scrollLock.count === 0) {
    scrollLock.document = doc;
    scrollLock.previousOverflow = doc.body.style.overflow ?? "";
    doc.body.style.overflow = "hidden";
  }
  scrollLock.count += 1;

  let released = false;
  return () => {
    if (released) return;
    released = true;
    scrollLock.count = Math.max(0, scrollLock.count - 1);
    if (scrollLock.count === 0 && scrollLock.document) {
      scrollLock.document.body.style.overflow = scrollLock.previousOverflow;
      scrollLock.document = null;
      scrollLock.previousOverflow = "";
    }
  };
}

/**
 * Decides what a key press should do for a given dialog. Background dialogs
 * return "ignore" so they can never close themselves or trap focus while a
 * nested dialog is on top.
 */
export function routeDialogKey({
  scope,
  key,
  shiftKey = false,
  elements = [],
  activeElement = null,
}) {
  if (!isTopmostDialog(scope)) return { action: "ignore" };
  if (key === "Escape") return { action: "close" };
  if (key !== "Tab") return { action: "ignore" };
  if (elements.length === 0) return { action: "focus-container" };

  const next = getTrapTarget(elements, activeElement, shiftKey);
  if (next) return { action: "focus", target: next };
  return { action: "allow" };
}

/** Only the topmost dialog may return focus to its trigger on close. */
export function shouldRestoreFocus(scope) {
  return isTopmostDialog(scope);
}
