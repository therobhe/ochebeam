/**
 * X01-Grundregeln (Spec 6.1, 6.2, 6.4).
 */
import { EngineError } from './errors.js';
import { SEGMENTS } from './checkout.js';

export const VISIT_MIN = 0;
export const VISIT_MAX = 180;

/**
 * Prüft eine eingegebene 3-Dart-Summe.
 * @returns {string|null} Fehlermeldung für /control oder null, wenn gültig.
 */
export function validateVisitSum(sum) {
  if (typeof sum !== 'number' || !Number.isInteger(sum)) {
    return 'Die Aufnahme muss eine ganze Zahl sein.';
  }
  if (sum < VISIT_MIN || sum > VISIT_MAX) {
    return `Die Aufnahme muss zwischen ${VISIT_MIN} und ${VISIT_MAX} liegen.`;
  }
  return null;
}

/**
 * Verrechnet eine Aufnahme gemäß Wahrheitstabelle (Spec 6.2).
 * Bei Double-Out wird ein exakter Finish vertraut (Schreiber = Schiedsrichter).
 *
 * @param {number} rest       Restpunkte vor der Aufnahme (≥ 1)
 * @param {number} sum        3-Dart-Summe (0–180)
 * @param {boolean} doubleOut Out-Regel des Spielers
 * @returns {{ result: 'ok'|'bust'|'finish', remaining: number }}
 *          remaining = Rest nach der Aufnahme (bei Bust unverändert).
 * @throws {EngineError} bei ungültiger Summe
 */
export function applyVisit(rest, sum, doubleOut) {
  if (!Number.isInteger(rest) || rest < 1) {
    throw new RangeError(`Ungültiger Rest: ${rest}`);
  }
  const error = validateVisitSum(sum);
  if (error) throw new EngineError(error);

  const after = rest - sum;
  if (after < 0) return { result: 'bust', remaining: rest };
  if (after === 0) return { result: 'finish', remaining: 0 };
  if (after === 1 && doubleOut) return { result: 'bust', remaining: rest };
  return { result: 'ok', remaining: after };
}

/** Alle mit 3 Darts (inkl. Fehlwürfen) erreichbaren Summen. */
const POSSIBLE_SUMS = (() => {
  const values = [0, ...new Set(SEGMENTS.map((s) => s.value))];
  const sums = new Set();
  for (const a of values) for (const b of values) for (const c of values) sums.add(a + b + c);
  return sums;
})();

/**
 * true, wenn die Summe mit 3 Darts überhaupt erzielbar ist (z. B. 179 nicht).
 * Nur für eine optionale Warnung — die Engine blockiert solche Summen nicht (Spec 6.2).
 */
export function isPossibleVisitSum(sum) {
  return POSSIBLE_SUMS.has(sum);
}

/** 3-Dart-Average (Spec 6.4). */
export function average(pointsScored, dartsThrown) {
  return dartsThrown > 0 ? (pointsScored * 3) / dartsThrown : 0;
}

/** Anzeigeformat: eine Nachkommastelle. */
export function formatAverage(avg) {
  return avg.toFixed(1);
}
