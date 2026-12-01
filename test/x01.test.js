import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyVisit,
  validateVisitSum,
  isPossibleVisitSum,
  average,
  formatAverage,
} from '../server/engine/x01.js';
import { EngineError } from '../server/engine/errors.js';

describe('x01.applyVisit — Pflicht-Testfälle Bust/Finish (Spec 13)', () => {
  const cases = [
    [20, 30, false, 'bust', 20],
    [20, 20, false, 'finish', 0],
    [20, 18, false, 'ok', 2],
    [20, 19, true, 'bust', 20],
    [20, 20, true, 'finish', 0],
    [40, 40, true, 'finish', 0],
    [100, 0, false, 'ok', 100],
  ];

  for (const [rest, sum, doubleOut, result, remaining] of cases) {
    test(`applyVisit(${rest}, ${sum}, ${doubleOut}) → ${result}, rest'=${remaining}`, () => {
      assert.deepEqual(applyVisit(rest, sum, doubleOut), { result, remaining });
    });
  }
});

describe('x01.applyVisit — Wahrheitstabelle (Spec 6.2)', () => {
  test("rest' == 1 bei Single-Out ist gültig", () => {
    assert.deepEqual(applyVisit(20, 19, false), { result: 'ok', remaining: 1 });
  });

  test('Bust bei sum > rest gilt für beide Out-Regeln', () => {
    assert.deepEqual(applyVisit(20, 30, true), { result: 'bust', remaining: 20 });
  });

  test("rest' > 1 bei Double-Out ist gültig", () => {
    assert.deepEqual(applyVisit(501, 180, true), { result: 'ok', remaining: 321 });
  });
});

describe('x01 — Eingabe-Validierung', () => {
  test('gültige Summen 0–180', () => {
    for (const sum of [0, 1, 60, 140, 180]) assert.equal(validateVisitSum(sum), null);
  });

  test('ungültige Summen werden abgelehnt', () => {
    for (const sum of [-1, 181, 2.5, NaN, '60', null, undefined]) {
      assert.equal(typeof validateVisitSum(sum), 'string', `sum ${String(sum)}`);
      assert.throws(() => applyVisit(100, sum, false), EngineError);
    }
  });

  test('unmögliche 3-Dart-Summen werden erkannt, aber nicht blockiert', () => {
    for (const sum of [179, 178, 176, 175, 173, 172, 169, 166, 163]) {
      assert.equal(isPossibleVisitSum(sum), false, `sum ${sum}`);
      assert.equal(validateVisitSum(sum), null);
    }
    for (const sum of [0, 1, 177, 174, 171, 170, 180]) {
      assert.equal(isPossibleVisitSum(sum), true, `sum ${sum}`);
    }
  });
});

describe('x01 — Average (Spec 6.4)', () => {
  test('501 in 15 Darts ausgecheckt → 100.2 (Pflicht)', () => {
    assert.equal(average(501, 15), 100.2);
    assert.equal(formatAverage(average(501, 15)), '100.2');
  });

  test('0 Darts → 0', () => {
    assert.equal(average(0, 0), 0);
  });

  test('Anzeige mit einer Nachkommastelle', () => {
    assert.equal(formatAverage(average(140, 6)), '70.0');
    assert.equal(formatAverage(average(100, 9)), '33.3');
  });
});
