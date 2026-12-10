import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FOCUSABLE_SELECTOR,
  getFocusableElements,
  getTrapTarget,
  isFocusable,
  restoreFocus,
} from '../src/utils/focusTrap.js';

function fakeElement(attributes = {}, { disabled = false } = {}) {
  const focused = [];
  return {
    disabled,
    focused,
    focus() {
      focused.push(true);
    },
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(attributes, name) ? attributes[name] : null;
    },
  };
}

test('focus trap: only genuinely focusable elements participate', () => {
  const enabled = fakeElement({});
  const disabled = fakeElement({}, { disabled: true });
  const ariaHidden = fakeElement({ 'aria-hidden': 'true' });
  const tabindexMinusOne = fakeElement({ tabindex: '-1' });
  const container = {
    querySelectorAll: () => [enabled, disabled, ariaHidden, tabindexMinusOne],
  };

  assert.deepEqual(getFocusableElements(container), [enabled]);
  assert.equal(isFocusable(disabled), false);
  assert.equal(isFocusable(null), false);
  assert.equal(getFocusableElements(null).length, 0);
  assert.equal(getFocusableElements({}).length, 0);
});

test('focus trap: selector covers links, controls, and tabbable elements', () => {
  for (const token of ['a[href]', 'button:not([disabled])', 'input:not([disabled])', 'select:not([disabled])', 'textarea:not([disabled])', '[tabindex]:not([tabindex="-1"])']) {
    assert.ok(FOCUSABLE_SELECTOR.includes(token), `missing ${token}`);
  }
});

test('focus trap: Tab wraps last to first and Shift+Tab wraps first to last', () => {
  const first = fakeElement({});
  const middle = fakeElement({});
  const last = fakeElement({});
  const elements = [first, middle, last];

  assert.equal(getTrapTarget(elements, last, false), first);
  assert.equal(getTrapTarget(elements, first, true), last);
  assert.equal(getTrapTarget(elements, middle, false), null);
  assert.equal(getTrapTarget(elements, middle, true), null);
});

test('focus trap: focus outside the dialog is pulled back inside', () => {
  const first = fakeElement({});
  const last = fakeElement({});
  const outside = fakeElement({});
  assert.equal(getTrapTarget([first, last], outside, false), first);
  assert.equal(getTrapTarget([first, last], outside, true), last);
  assert.equal(getTrapTarget([], outside, false), null);
});

test('focus trap: closing restores focus to the trigger when it still exists', () => {
  const trigger = fakeElement({});
  assert.equal(restoreFocus(trigger), true);
  assert.equal(trigger.focused.length, 1);
  assert.equal(restoreFocus(null), false);
  assert.equal(restoreFocus({}), false);
});
