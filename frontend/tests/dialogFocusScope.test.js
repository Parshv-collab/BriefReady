import test from "node:test";
import assert from "node:assert/strict";
import {
  acquireDialogScrollLock,
  getDialogStack,
  isTopmostDialog,
  registerDialog,
  resetDialogFocusScope,
  routeDialogKey,
  shouldRestoreFocus,
  unregisterDialog,
} from "../src/utils/dialogFocusScope.js";

function fakeElement(label) {
  return {
    label,
    focused: 0,
    focus() {
      this.focused += 1;
    },
  };
}

test('nested dialogs: the last registered dialog owns the focus scope', () => {
  resetDialogFocusScope();
  const outer = { name: "outer" };
  const inner = { name: "inner" };

  registerDialog(outer, { contains: () => false });
  assert.equal(isTopmostDialog(outer), true);
  assert.equal(shouldRestoreFocus(outer), true);

  registerDialog(inner, { contains: () => false });
  assert.deepEqual(getDialogStack(), [outer, inner]);
  assert.equal(isTopmostDialog(outer), false);
  assert.equal(isTopmostDialog(inner), true);
  assert.equal(shouldRestoreFocus(outer), false);
  assert.equal(shouldRestoreFocus(inner), true);

  unregisterDialog(inner);
  assert.equal(isTopmostDialog(outer), true);
  assert.equal(shouldRestoreFocus(outer), true);

  unregisterDialog(outer);
  assert.deepEqual(getDialogStack(), []);
  assert.equal(shouldRestoreFocus(outer), false);
  resetDialogFocusScope();
});

test('nested dialogs: Escape and Tab are ignored by background dialogs', () => {
  resetDialogFocusScope();
  const outer = { name: "outer" };
  const inner = { name: "inner" };
  registerDialog(outer, {});
  registerDialog(inner, {});

  const first = fakeElement("inner-first");
  const last = fakeElement("inner-last");
  const elements = [first, last];

  assert.equal(
    routeDialogKey({ scope: outer, key: "Escape", elements, activeElement: last }).action,
    "ignore",
  );
  assert.equal(
    routeDialogKey({ scope: inner, key: "Escape", elements, activeElement: last }).action,
    "close",
  );
  assert.equal(
    routeDialogKey({
      scope: outer,
      key: "Tab",
      shiftKey: false,
      elements,
      activeElement: last,
    }).action,
    "ignore",
  );
  assert.equal(
    routeDialogKey({
      scope: inner,
      key: "Tab",
      shiftKey: false,
      elements,
      activeElement: last,
    }).action,
    "focus",
  );

  resetDialogFocusScope();
});

test('nested dialogs: Tab wraps inside the topmost dialog only', () => {
  resetDialogFocusScope();
  const outer = { name: "outer" };
  const inner = { name: "inner" };
  registerDialog(outer, {});
  registerDialog(inner, {});

  const first = fakeElement("first");
  const middle = fakeElement("middle");
  const last = fakeElement("last");
  const outside = fakeElement("outside");
  const elements = [first, middle, last];

  const wrapForward = routeDialogKey({
    scope: inner,
    key: "Tab",
    shiftKey: false,
    elements,
    activeElement: last,
  });
  assert.equal(wrapForward.action, "focus");
  assert.equal(wrapForward.target, first);

  const wrapBackward = routeDialogKey({
    scope: inner,
    key: "Tab",
    shiftKey: true,
    elements,
    activeElement: first,
  });
  assert.equal(wrapBackward.action, "focus");
  assert.equal(wrapBackward.target, last);

  // Focus escaping to the page is pulled back into the active dialog.
  const escaped = routeDialogKey({
    scope: inner,
    key: "Tab",
    shiftKey: false,
    elements,
    activeElement: outside,
  });
  assert.equal(escaped.action, "focus");
  assert.equal(escaped.target, first);

  // Inside the dialog and not at an edge: the browser handles the move.
  const middleTab = routeDialogKey({
    scope: inner,
    key: "Tab",
    shiftKey: false,
    elements,
    activeElement: middle,
  });
  assert.equal(middleTab.action, "allow");

  const noFocusables = routeDialogKey({
    scope: inner,
    key: "Tab",
    shiftKey: false,
    elements: [],
    activeElement: null,
  });
  assert.equal(noFocusables.action, "focus-container");

  resetDialogFocusScope();
});

test('nested dialogs: body scroll lock is reference counted', () => {
  resetDialogFocusScope();
  const doc = { body: { style: { overflow: "auto" } } };

  const releaseOuter = acquireDialogScrollLock(doc);
  assert.equal(doc.body.style.overflow, "hidden");

  const releaseInner = acquireDialogScrollLock(doc);
  assert.equal(doc.body.style.overflow, "hidden");

  releaseInner();
  assert.equal(doc.body.style.overflow, "hidden");

  releaseOuter();
  assert.equal(doc.body.style.overflow, "auto");

  // Releasing twice must not corrupt another dialog's lock.
  const releaseAgain = acquireDialogScrollLock(doc);
  releaseOuter();
  assert.equal(doc.body.style.overflow, "hidden");
  releaseAgain();
  assert.equal(doc.body.style.overflow, "auto");

  resetDialogFocusScope();
});
