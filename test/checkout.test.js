import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { suggest, SEGMENTS } from '../server/engine/checkout.js';

describe('checkout.suggest — required cases (spec 13)', () => {
  const cases = [
    [170, true, ['T20', 'T20', 'D25']],
    [40, true, ['D20']],
    [50, true, ['D25']],
    [32, true, ['D16']],
    [3, true, ['S1', 'D1']],
    [1, true, null],
    [40, false, ['D20']],
    [60, false, ['T20']],
    [3, false, ['S3']],
    [170, false, ['T20', 'T20', 'D25']],
    [163, false, null],
  ];

  for (const [rest, doubleOut, expected] of cases) {
    test(`suggest(${rest}, ${doubleOut}) → ${JSON.stringify(expected)}`, () => {
      assert.deepEqual(suggest(rest, doubleOut), expected);
    });
  }
});

describe('checkout.suggest — further properties', () => {
  const valueOf = new Map(SEGMENTS.map((s) => [s.notation, s]));

  test('62 segments as per spec 5', () => {
    assert.equal(SEGMENTS.length, 62);
    assert.equal(valueOf.get('S25').value, 25);
    assert.equal(valueOf.get('D25').value, 50);
    assert.equal(valueOf.get('T20').value, 60);
    assert.ok(valueOf.get('D25').isDouble);
  });

  test('single-out: a remaining 1 can be checked out with S1', () => {
    assert.deepEqual(suggest(1, false), ['S1']);
  });

  test('no suggestions for invalid remaining scores', () => {
    for (const rest of [0, -5, 181, 501, 2.5, NaN]) {
      assert.equal(suggest(rest, false), null);
      assert.equal(suggest(rest, true), null);
    }
  });

  test('double-out: no 3-dart finish for 159, 162, 163, 165, 166, 168, 169 and > 170', () => {
    for (const rest of [159, 162, 163, 165, 166, 168, 169, 171, 180]) {
      assert.equal(suggest(rest, true), null, `rest ${rest}`);
    }
  });

  test('single-out: 180 → T20 T20 T20', () => {
    assert.deepEqual(suggest(180, false), ['T20', 'T20', 'T20']);
  });

  test('tie-break: highest first dart value', () => {
    // 100 double-out in 2 darts: T20 (60) + D20 (40)
    assert.deepEqual(suggest(100, true), ['T20', 'D20']);
  });

  test('completeness: every suggestion is correct, minimal and follows the rules (1–180)', () => {
    for (const doubleOut of [true, false]) {
      // reference: minimum number of darts by brute force
      const values = SEGMENTS.map((s) => s.value);
      const finishVals = SEGMENTS.filter((s) => !doubleOut || s.isDouble).map((s) => s.value);
      const minDarts = (rest) => {
        if (finishVals.includes(rest)) return 1;
        for (const a of values) if (finishVals.includes(rest - a)) return 2;
        for (const a of values) for (const b of values) if (finishVals.includes(rest - a - b)) return 3;
        return null;
      };

      for (let rest = 1; rest <= 180; rest++) {
        const result = suggest(rest, doubleOut);
        const expectedDarts = minDarts(rest);
        if (expectedDarts === null) {
          assert.equal(result, null, `rest ${rest} doubleOut ${doubleOut}`);
          continue;
        }
        assert.equal(result.length, expectedDarts, `rest ${rest} doubleOut ${doubleOut}`);
        const total = result.reduce((acc, n) => acc + valueOf.get(n).value, 0);
        assert.equal(total, rest);
        if (doubleOut) assert.ok(valueOf.get(result.at(-1)).isDouble, `rest ${rest}`);
      }
    }
  });
});
