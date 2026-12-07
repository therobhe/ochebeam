/*
 * /control number pad: the pure part (no DOM), so it can be tested in node:test via vm.
 * press() turns one key into the next field value; validateVisit() is the check that
 * runs before ENTER_VISIT is sent (spec 9.1) — for keyboard and pad input alike.
 * Classic ES2015 script: attaches itself to window.DartsKeypad.
 */
(function (root) {
  'use strict';

  var MAX_DIGITS = 3; // 0–180

  // Shortcut keys for frequent scores (data-key="score:N" in index.html): one tap = sent.
  var QUICK_SCORES = [26, 41, 46, 60, 80, 81, 85, 100];

  /**
   * @param {string} value     current content of the input field
   * @param {string} key       '0'–'9', 'back', 'clear', 'enter' or 'score:N' (shortcut key)
   * @param {boolean} replace  true when the whole content is selected (e.g. after an
   *                           error) — the next digit replaces it, like when typing
   * @returns {{ value: string, submit: boolean }}
   */
  function press(value, key, replace) {
    value = String(value || '');
    var quick = /^score:(\d{1,3})$/.exec(key);
    if (quick) return { value: String(Number(quick[1])), submit: true }; // replaces what was typed
    if (key === 'enter') return { value: value, submit: true };
    if (key === 'clear') return { value: '', submit: false };
    if (key === 'back') return { value: replace ? '' : value.slice(0, -1), submit: false };
    if (!/^[0-9]$/.test(key)) return { value: value, submit: false };

    if (replace || value === '0') return { value: key, submit: false }; // no leading zeros
    if (value.length >= MAX_DIGITS) return { value: value, submit: false };
    return { value: value + key, submit: false };
  }

  /** @returns {{ sum: number|null, error: string }} */
  function validateVisit(raw) {
    raw = String(raw || '').trim();
    var error = '';
    if (raw === '') error = 'Please enter the 3-dart total.';
    else if (!/^\d+$/.test(raw)) error = 'The visit must be a whole number.';
    else if (Number(raw) > 180) error = 'The visit must be between 0 and 180.';
    return { sum: error ? null : Number(raw), error: error };
  }

  root.DartsKeypad = {
    press: press,
    validateVisit: validateVisit,
    MAX_DIGITS: MAX_DIGITS,
    QUICK_SCORES: QUICK_SCORES,
  };
})(window);
