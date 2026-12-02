/**
 * Checkout suggestions (spec 5 + 6.5).
 *
 * suggest(rest, doubleOut) → string[] | null
 *   - fewest darts wins (1, then 2, then 3 darts)
 *   - tie-break: highest first dart value, then highest second value
 *   - final, purely cosmetic tie-break for equal values: single before double before
 *     treble (bigger target), e.g. 3 with single-out → "S3" rather than "T1"
 */

const TYPE_RANK = { S: 0, D: 1, T: 2 };

function segment(type, number) {
  const multiplier = type === 'S' ? 1 : type === 'D' ? 2 : 3;
  return Object.freeze({
    notation: `${type}${number}`,
    type,
    number,
    value: number * multiplier,
    isDouble: type === 'D',
  });
}

/** All 62 segments, sorted by value descending; for equal values S < D < T. */
export const SEGMENTS = Object.freeze(
  (() => {
    const list = [];
    for (let n = 1; n <= 20; n++) {
      list.push(segment('S', n), segment('D', n), segment('T', n));
    }
    list.push(segment('S', 25), segment('D', 25));
    return list.sort((a, b) => b.value - a.value || TYPE_RANK[a.type] - TYPE_RANK[b.type]);
  })(),
);

/** Value → best segment (by the sort order) for the last dart. */
function finisherMap(doubleOut) {
  const map = new Map();
  for (const seg of SEGMENTS) {
    if (doubleOut && !seg.isDouble) continue;
    if (!map.has(seg.value)) map.set(seg.value, seg);
  }
  return map;
}

const FINISHERS = {
  single: finisherMap(false),
  double: finisherMap(true),
};

const MAX_CHECKOUT = 180;

export function suggest(rest, doubleOut) {
  if (!Number.isInteger(rest) || rest < 1 || rest > MAX_CHECKOUT) return null;
  const finishers = doubleOut ? FINISHERS.double : FINISHERS.single;

  // 1 Dart
  const one = finishers.get(rest);
  if (one) return [one.notation];

  // 2 darts: first dart as high as possible (SEGMENTS is sorted descending)
  for (const d1 of SEGMENTS) {
    const last = finishers.get(rest - d1.value);
    if (last) return [d1.notation, last.notation];
  }

  // 3 darts: first, then second dart as high as possible
  for (const d1 of SEGMENTS) {
    const afterFirst = rest - d1.value;
    if (afterFirst < 2) continue;
    for (const d2 of SEGMENTS) {
      const last = finishers.get(afterFirst - d2.value);
      if (last) return [d1.notation, d2.notation, last.notation];
    }
  }

  return null;
}
