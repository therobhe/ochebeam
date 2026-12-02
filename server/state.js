/**
 * TournamentState (spec 7): initial state, persistence (state.json) and the
 * view sent to the clients.
 */
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { matchAverages, tournamentPhase } from './engine/tournament.js';
import { compute as computeStandings } from './engine/standings.js';
import { suggest } from './engine/checkout.js';

/** name: tournament name shown on every screen (editable during setup). */
export const DEFAULT_CONFIG = Object.freeze({ name: 'Darts Championship', startScore: 501, legsPerMatch: 10 });

export function createInitialState() {
  return {
    phase: 'setup',
    config: { ...DEFAULT_CONFIG },
    players: [],
    matches: [],
    activeMatchId: null,
    standings: [],
  };
}

/** Short unique ID (8 hex characters) with a prefix, e.g. "p_1a2b3c4d". */
export function newId(prefix, existingIds = []) {
  const taken = new Set(existingIds);
  let id;
  do id = `${prefix}_${randomUUID().slice(0, 8)}`;
  while (taken.has(id));
  return id;
}

function normalize(raw) {
  const valid =
    raw &&
    typeof raw === 'object' &&
    ['setup', 'running', 'finished'].includes(raw.phase) &&
    Array.isArray(raw.players) &&
    Array.isArray(raw.matches);
  if (!valid) throw new Error('state.json is not a valid TournamentState.');

  const initial = createInitialState();
  const state = {
    ...initial,
    ...raw,
    config: { ...initial.config, ...raw.config },
    // Older saves without `round`: derive it from the order — createMatches creates the
    // matches round by round, floor(n/2) matches per round.
    matches: raw.matches.map((m, i) => ({
      legs: [],
      ...m,
      round: m.round ?? Math.floor(i / Math.max(1, Math.floor(raw.players.length / 2))) + 1,
    })),
  };
  // Standings are derived (spec 7) — recompute them on load instead of trusting the saved
  // copy; this way older saves also get new fields such as `average`.
  state.standings = computeStandings(state.players, state.matches);
  // Same for the phase — older saves don't know 'finished' yet.
  state.phase = tournamentPhase(state.phase, state.matches);
  return state;
}

/**
 * Loads the snapshot for crash recovery. If the file is missing, returns a
 * fresh state; if it is corrupt, it is moved aside
 * (state.json.corrupt-<timestamp>) rather than overwritten.
 */
export function loadState(file, log = console) {
  if (!fs.existsSync(file)) return createInitialState();
  try {
    return normalize(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch (err) {
    const backup = `${file}.corrupt-${Date.now()}`;
    fs.renameSync(file, backup);
    log.warn(`[state] ${err.message} File backed up as ${backup}, starting with an empty state.`);
    return createInitialState();
  }
}

/** Writes atomically (tmp + rename) so a crash never leaves a half-written file. */
export function saveState(file, state) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
  fs.renameSync(tmp, file);
}

/**
 * Minimum number of darts for a finish from `rest`. Deliberately ignores the out
 * rule (a lower bound that never blocks a real finish). If the remaining score
 * cannot be reached with 3 darts at all (impossible total), only 3 is left.
 */
function minFinishDarts(rest) {
  const combo = suggest(rest, false);
  return combo ? combo.length : 3;
}

/**
 * The view of the state that is broadcast to all clients.
 *
 * - Derived values, so the displays stay "dumb" and never calculate anything:
 *   `match.averageA/averageB` (spec 6.4, unrounded),
 *   `currentLeg.checkoutA/checkoutB` (= suggest(rest, doubleOut), spec 6.5) and
 *   `currentLeg.pendingFinish.minDarts` (the fewest darts the finish could have
 *   taken — /control disables smaller choices).
 * - `match.legs` (leg history, kept server-side only for UNDO) is left out so the
 *   full snapshot stays small after many legs.
 */

export function toClientState(state) {
  const doubleOut = new Map(state.players.map((p) => [p.id, p.doubleOut]));
  return {
    ...state,
    matches: state.matches.map(({ legs, ...match }) => {
      const avg = matchAverages(match);
      const leg = match.currentLeg;
      return {
        ...match,
        averageA: avg.A,
        averageB: avg.B,
        currentLeg: leg && {
          ...leg,
          checkoutA: suggest(leg.remainingA, doubleOut.get(match.playerAId) ?? false),
          checkoutB: suggest(leg.remainingB, doubleOut.get(match.playerBId) ?? false),
          pendingFinish: leg.pendingFinish && {
            ...leg.pendingFinish,
            minDarts: minFinishDarts(leg.pendingFinish.remainingBefore),
          },
        },
      };
    }),
  };
}
