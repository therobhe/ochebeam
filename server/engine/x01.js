/**
 * X01 basic rules (spec 6.1, 6.2, 6.4).
 */
import { EngineError } from './errors.js';
import { SEGMENTS } from './checkout.js';

export const VISIT_MIN = 0;
export const VISIT_MAX = 180;

/**
 * Validates an entered 3-dart total.
 * @returns {string|null} error message for /control, or null if valid.
 */
export function validateVisitSum(sum) {
  if (typeof sum !== 'number' || !Number.isInteger(sum)) {
    return 'The visit must be a whole number.';
  }
  if (sum < VISIT_MIN || sum > VISIT_MAX) {
    return `The visit must be between ${VISIT_MIN} and ${VISIT_MAX}.`;
  }
  return null;
}

/**
 * Applies a visit according to the truth table (spec 6.2).
 * With double-out an exact finish is trusted (the scorer acts as referee).
 *
 * @param {number} rest       points remaining before the visit (≥ 1)
 * @param {number} sum        3-dart total (0–180)
 * @param {boolean} doubleOut the player's out rule
 * @returns {{ result: 'ok'|'bust'|'finish', remaining: number }}
 *          remaining = points left after the visit (unchanged on a bust).
 * @throws {EngineError} for an invalid total
 */
export function applyVisit(rest, sum, doubleOut) {
  if (!Number.isInteger(rest) || rest < 1) {
    throw new RangeError(`Invalid remaining score: ${rest}`);
  }
  const error = validateVisitSum(sum);
  if (error) throw new EngineError(error);

  const after = rest - sum;
  if (after < 0) return { result: 'bust', remaining: rest };
  if (after === 0) return { result: 'finish', remaining: 0 };
  if (after === 1 && doubleOut) return { result: 'bust', remaining: rest };
  return { result: 'ok', remaining: after };
}

/** Every total reachable with 3 darts (misses included). */
const POSSIBLE_SUMS = (() => {
  const values = [0, ...new Set(SEGMENTS.map((s) => s.value))];
  const sums = new Set();
  for (const a of values) for (const b of values) for (const c of values) sums.add(a + b + c);
  return sums;
})();

/**
 * true if the total can be scored with 3 darts at all (179, for example, cannot).
 * Only used for an optional warning — the engine does not block such totals (spec 6.2).
 */
export function isPossibleVisitSum(sum) {
  return POSSIBLE_SUMS.has(sum);
}

/** 3-dart average (spec 6.4). */
export function average(pointsScored, dartsThrown) {
  return dartsThrown > 0 ? (pointsScored * 3) / dartsThrown : 0;
}

/** Display format: one decimal place. */
export function formatAverage(avg) {
  return avg.toFixed(1);
}
