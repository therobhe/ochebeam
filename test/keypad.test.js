import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// public/control/keypad.js is a browser script (attaches itself to window) — load it in a sandbox.
const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(new URL('../public/control/keypad.js', import.meta.url), 'utf8'), sandbox);
const { press, validateVisit, QUICK_SCORES } = sandbox.window.DartsKeypad;

/** Presses the keys one after another on an empty field; returns the value and whether Enter submitted. */
function type(keys, start = '') {
  let value = start;
  let submitted = null;
  for (const key of keys) {
    const result = press(value, key, false);
    value = result.value;
    if (result.submit) submitted = value;
  }
  return { value, submitted };
}

describe('keypad.press', () => {
  test('1 → 8 → 0 → Enter submits "180", which is sent as a visit of 180', () => {
    const { submitted } = type(['1', '8', '0', 'enter']);
    assert.equal(submitted, '180');
    assert.deepEqual({ ...validateVisit(submitted) }, { sum: 180, error: '' });
  });

  test('digits are appended, at most 3', () => {
    assert.equal(type(['1', '2', '3', '4']).value, '123');
  });

  test('no leading zeros: 0 → 5 gives "5"', () => {
    assert.equal(type(['0', '5']).value, '5');
    assert.equal(type(['0']).value, '0');
  });

  test('back deletes the last digit, clear empties the field', () => {
    assert.equal(type(['1', '4', 'back']).value, '1');
    assert.equal(type(['back']).value, '');
    assert.equal(type(['1', '4', '0', 'clear']).value, '');
  });

  test('a fully selected value (after an error) is replaced by the next digit', () => {
    assert.deepEqual({ ...press('999', '6', true) }, { value: '6', submit: false });
    assert.deepEqual({ ...press('999', 'back', true) }, { value: '', submit: false });
  });

  test('Enter submits the current value unchanged; unknown keys change nothing', () => {
    assert.deepEqual({ ...press('', 'enter', false) }, { value: '', submit: true });
    assert.deepEqual({ ...press('12', 'x', false) }, { value: '12', submit: false });
  });
});

describe('keypad shortcut keys', () => {
  test('click on 85 → "85" is the input value and is sent as a visit of 85', () => {
    assert.deepEqual({ ...press('', 'score:85', false) }, { value: '85', submit: true });
    assert.deepEqual({ ...validateVisit('85') }, { sum: 85, error: '' });
  });

  test('a shortcut replaces digits typed before (no "1" + "85" = "185")', () => {
    assert.deepEqual({ ...press('1', 'score:85', false) }, { value: '85', submit: true });
  });

  test('every shortcut score is a valid visit that is sent right away', () => {
    for (const score of QUICK_SCORES) {
      const result = press('', `score:${score}`, false);
      assert.equal(result.submit, true);
      assert.equal(validateVisit(result.value).sum, score);
    }
  });

  test('index.html: lowest 4 as the left column, highest 4 as the right column, both ascending', () => {
    const html = fs.readFileSync(new URL('../public/control/index.html', import.meta.url), 'utf8');
    // The markup is in row order: each pad row starts and ends with a shortcut key.
    const keys = [...html.matchAll(/data-key="score:(\d+)"/g)].map((m) => Number(m[1]));
    const left = keys.filter((_, i) => i % 2 === 0);
    const right = keys.filter((_, i) => i % 2 === 1);
    assert.deepEqual(left, [26, 41, 46, 60]);
    assert.deepEqual(right, [80, 81, 85, 100]);
    assert.deepEqual([...QUICK_SCORES], [...left, ...right]);

    // each row: shortcut key, calculator keys, shortcut key
    const pad = html.slice(html.indexOf('id="keypad"'), html.indexOf('</div>', html.indexOf('id="keypad"')));
    const order = [...pad.matchAll(/data-key="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(order, [
      'score:26', '7', '8', '9', 'back', 'score:80',
      'score:41', '4', '5', '6', 'clear', 'score:81',
      'score:46', '1', '2', '3', 'enter', 'score:85',
      'score:60', '0', 'score:100',
    ]);
  });
});

describe('keypad.validateVisit', () => {
  test('0–180 is valid', () => {
    assert.equal(validateVisit('0').sum, 0);
    assert.equal(validateVisit(' 60 ').sum, 60);
    assert.equal(validateVisit('180').sum, 180);
  });

  test('empty, non-numeric and > 180 are rejected with a message', () => {
    assert.equal(validateVisit('').error, 'Please enter the 3-dart total.');
    assert.equal(validateVisit('6a').error, 'The visit must be a whole number.');
    assert.equal(validateVisit('-5').error, 'The visit must be a whole number.');
    assert.equal(validateVisit('181').error, 'The visit must be between 0 and 180.');
    assert.equal(validateVisit('181').sum, null);
  });
});
