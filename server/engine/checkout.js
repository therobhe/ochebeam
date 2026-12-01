/**
 * Checkout-Vorschläge (Spec 5 + 6.5).
 *
 * suggest(rest, doubleOut) → string[] | null
 *   - fewest darts gewinnt (1, dann 2, dann 3 Darts)
 *   - Tie-Break: höchster erster Dart-Wert, dann höchster zweiter Wert
 *   - letzter, rein kosmetischer Tie-Break bei gleichem Wert: Single vor Double vor
 *     Treble (größeres Zielfeld), z. B. 3 Single-Out → "S3" statt "T1"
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

/** Alle 62 Felder, sortiert nach Wert absteigend, bei gleichem Wert S < D < T. */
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

/** Wert → bestes Feld (gemäß Sortierung) für den letzten Dart. */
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

  // 2 Darts: erster Dart so hoch wie möglich (SEGMENTS ist absteigend sortiert)
  for (const d1 of SEGMENTS) {
    const last = finishers.get(rest - d1.value);
    if (last) return [d1.notation, last.notation];
  }

  // 3 Darts: erster, dann zweiter Dart so hoch wie möglich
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
