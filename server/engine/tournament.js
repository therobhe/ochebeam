/**
 * Tournament: round-robin pairings and the leg/match state machine (spec 6.1, 6.3, 6.4, 7).
 *
 * All match functions are pure: they never modify the match passed in but
 * return a new copy. Domain errors throw EngineError before anything is
 * changed — the state is then guaranteed to stay unchanged.
 *
 * Extension of spec 7: `match.legs` holds the completed legs (including
 * visits) so UNDO can also revert a leg change and a match end.
 * `currentLeg.pendingFinish` marks a finish that has been reached but is still
 * waiting for the darts prompt (CONFIRM_CHECKOUT).
 */
import { EngineError } from './errors.js';
import { applyVisit, validateVisitSum, average } from './x01.js';

export const START_SCORES = Object.freeze([501, 301, 170]);

/** Validates the tournament config. @throws {EngineError} */
export function validateConfig(config) {
  const { startScore, legsPerMatch } = config ?? {};
  if (!START_SCORES.includes(startScore)) {
    throw new EngineError(`Start score must be one of ${START_SCORES.join(', ')}.`);
  }
  if (!Number.isInteger(legsPerMatch) || legsPerMatch < 1) {
    throw new EngineError('Legs per match must be a whole number greater than 0.');
  }
}

// ---------------------------------------------------------------------------
// Round-Robin
// ---------------------------------------------------------------------------

/**
 * Round robin using the circle method (Berger tables): every pairing exactly
 * once, grouped into rounds so nobody has to play several times in a row.
 * Everyone plays at most once per round (with an odd count, one player sits out).
 * @returns {{ playerAId: string, playerBId: string, round: number }[]}
 *          C(n,2) pairings, sorted by round (1-based)
 */
export function roundRobin(players) {
  const ids = players.map((p) => p.id);
  if (new Set(ids).size !== ids.length) {
    throw new EngineError('Player IDs are not unique.');
  }
  if (ids.length < 2) return [];

  const BYE = Symbol('bye');
  const ring = ids.length % 2 === 0 ? [...ids] : [...ids, BYE];
  const n = ring.length;
  const pairs = [];

  for (let round = 0; round < n - 1; round++) {
    for (let i = 0; i < n / 2; i++) {
      let a = ring[i];
      let b = ring[n - 1 - i];
      if (a === BYE || b === BYE) continue;
      // The fixed player (ring[0]) alternates between A and B each round.
      if (i === 0 && round % 2 === 1) [a, b] = [b, a];
      pairs.push({ playerAId: a, playerBId: b, round: round + 1 });
    }
    ring.splice(1, 0, ring.pop()); // rotate, ring[0] stays fixed
  }
  return pairs;
}

/**
 * New match that has not started yet (data model, spec 7).
 * Addition: `round` = round from roundRobin (1-based), used to group the displays.
 */
export function createMatch(id, playerAId, playerBId, round = null) {
  return {
    id,
    playerAId,
    playerBId,
    round,
    status: 'pending',
    legsWonA: 0,
    legsWonB: 0,
    firstLegStarterId: playerAId,
    pointsScoredA: 0,
    dartsThrownA: 0,
    pointsScoredB: 0,
    dartsThrownB: 0,
    currentLeg: null,
    legs: [],
  };
}

/** All matches of the tournament. `makeId(index)` returns the match ID. */
export function createMatches(players, makeId = (i) => `m${i + 1}`) {
  return roundRobin(players).map((p, i) => createMatch(makeId(i), p.playerAId, p.playerBId, p.round));
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** 'A' or 'B' for one of the match's player IDs. */
export function sideOf(match, playerId) {
  if (playerId === match.playerAId) return 'A';
  if (playerId === match.playerBId) return 'B';
  throw new EngineError('Player is not part of this match.');
}

export function opponentOf(match, playerId) {
  return sideOf(match, playerId) === 'A' ? match.playerBId : match.playerAId;
}

/** Who throws first in leg k: strictly alternating, regardless of the leg winner (spec 6.3). */
export function legStarter(match, legIndex) {
  return legIndex % 2 === 0 ? match.firstLegStarterId : opponentOf(match, match.firstLegStarterId);
}

function newLeg(match, legIndex, startScore) {
  const starterId = legStarter(match, legIndex);
  return {
    legIndex,
    starterId,
    turn: starterId,
    remainingA: startScore,
    remainingB: startScore,
    visits: [],
    pendingFinish: null,
  };
}

function requireLive(match) {
  if (match.status !== 'live' || !match.currentLeg) {
    throw new EngineError('The match is not in progress.');
  }
}

function findPlayer(players, playerId) {
  const player = players.find((p) => p.id === playerId);
  if (!player) throw new EngineError('Player not found.');
  return player;
}

// ---------------------------------------------------------------------------
// Leg/match state machine
// ---------------------------------------------------------------------------

/**
 * START_MATCH: status 'live', create the first leg.
 * @param firstLegStarterId who throws first in leg 1 (default: playerA)
 */
export function startMatch(match, firstLegStarterId, config) {
  validateConfig(config);
  if (match.status !== 'pending') {
    throw new EngineError('The match has already started.');
  }
  const starter = firstLegStarterId ?? match.playerAId;
  sideOf(match, starter);

  const next = structuredClone(match);
  next.status = 'live';
  next.firstLegStarterId = starter;
  next.currentLeg = newLeg(next, 0, config.startScore);
  return next;
}

/**
 * ENTER_VISIT: apply the visit of the player whose turn it is.
 * On a finish only `pendingFinish` is set; confirmCheckout applies the rest.
 * @returns {{ match, result: 'ok'|'bust'|'finish' }}
 */
export function enterVisit(match, sum, players) {
  requireLive(match);
  if (match.currentLeg.pendingFinish) {
    throw new EngineError('Confirm the number of finishing darts first.');
  }
  const error = validateVisitSum(sum);
  if (error) throw new EngineError(error);

  const next = structuredClone(match);
  const leg = next.currentLeg;
  const playerId = leg.turn;
  const side = sideOf(next, playerId);
  const rest = leg[`remaining${side}`];
  const { doubleOut } = findPlayer(players, playerId);

  const { result, remaining } = applyVisit(rest, sum, doubleOut);

  if (result === 'finish') {
    leg.pendingFinish = { playerId, sum, remainingBefore: rest };
    return { match: next, result };
  }

  const bust = result === 'bust';
  leg.visits.push({
    playerId,
    sum,
    bust,
    remainingBefore: rest,
    remainingAfter: remaining,
    darts: 3,
  });
  leg[`remaining${side}`] = remaining;
  if (!bust) next[`pointsScored${side}`] += sum;
  next[`dartsThrown${side}`] += 3;
  leg.turn = opponentOf(next, playerId);
  return { match: next, result };
}

/**
 * CONFIRM_CHECKOUT: confirm the finish with 1–3 darts, close the leg,
 * then create the next leg or end the match.
 * @returns {{ match, matchFinished: boolean }}
 */
export function confirmCheckout(match, dartsUsed, config) {
  validateConfig(config);
  requireLive(match);
  if (!match.currentLeg.pendingFinish) {
    throw new EngineError('There is no pending finish.');
  }
  if (!Number.isInteger(dartsUsed) || dartsUsed < 1 || dartsUsed > 3) {
    throw new EngineError('Finishing darts must be 1, 2 or 3.');
  }

  const next = structuredClone(match);
  const leg = next.currentLeg;
  const { playerId, sum, remainingBefore } = leg.pendingFinish;
  const side = sideOf(next, playerId);

  leg.visits.push({
    playerId,
    sum,
    bust: false,
    remainingBefore,
    remainingAfter: 0,
    darts: dartsUsed,
  });
  leg[`remaining${side}`] = 0;
  leg.pendingFinish = null;
  next[`pointsScored${side}`] += sum;
  next[`dartsThrown${side}`] += dartsUsed;
  next[`legsWon${side}`] += 1;

  const { pendingFinish, ...finishedLeg } = leg;
  next.legs.push({ ...finishedLeg, winnerId: playerId });

  const matchFinished = next.legsWonA + next.legsWonB >= config.legsPerMatch;
  if (matchFinished) {
    next.status = 'finished';
    next.currentLeg = null;
  } else {
    next.currentLeg = newLeg(next, leg.legIndex + 1, config.startScore);
  }
  return { match: next, matchFinished };
}

/**
 * UNDO: always reverts exactly the last action —
 *   1. a pending finish (darts prompt) → 'pendingFinish'
 *   2. otherwise the last visit of the current leg → 'visit'
 *   3. if the leg is empty (just started) or the match is over: the finishing
 *      visit of the previous leg, including the leg change/match end → 'legFinish'
 * @returns {{ match, undone: 'pendingFinish'|'visit'|'legFinish' }}
 */
export function undo(match) {
  if (match.status === 'pending') {
    throw new EngineError('The match has not started yet.');
  }

  const next = structuredClone(match);
  const leg = next.currentLeg;

  if (leg?.pendingFinish) {
    leg.pendingFinish = null;
    return { match: next, undone: 'pendingFinish' };
  }

  if (leg && leg.visits.length > 0) {
    const visit = leg.visits.pop();
    const side = sideOf(next, visit.playerId);
    leg[`remaining${side}`] = visit.remainingBefore;
    if (!visit.bust) next[`pointsScored${side}`] -= visit.sum;
    next[`dartsThrown${side}`] -= visit.darts;
    leg.turn = visit.playerId;
    return { match: next, undone: 'visit' };
  }

  if (next.legs.length > 0) {
    const { winnerId, ...lastLeg } = next.legs.pop();
    const finish = lastLeg.visits.pop();
    const side = sideOf(next, finish.playerId);
    next[`legsWon${side}`] -= 1;
    next[`pointsScored${side}`] -= finish.sum;
    next[`dartsThrown${side}`] -= finish.darts;
    next.currentLeg = {
      ...lastLeg,
      [`remaining${side}`]: finish.remainingBefore,
      turn: finish.playerId,
      pendingFinish: null,
    };
    next.status = 'live';
    return { match: next, undone: 'legFinish' };
  }

  throw new EngineError('Nothing to undo.');
}

// ---------------------------------------------------------------------------
// Evaluation
// ---------------------------------------------------------------------------

/** 3-dart averages over the whole match (spec 6.4). */
export function matchAverages(match) {
  return {
    A: average(match.pointsScoredA, match.dartsThrownA),
    B: average(match.pointsScoredB, match.dartsThrownB),
  };
}

/**
 * Tournament phase after a change (extension of spec 7): once every match is
 * finished the tournament is 'finished' — if UNDO reopens a match, it goes back to
 * 'running'. Derived like the standings so the two never drift apart.
 */
export function tournamentPhase(phase, matches) {
  if (phase === 'setup') return 'setup';
  const allFinished = matches.length > 0 && matches.every((m) => m.status === 'finished');
  return allFinished ? 'finished' : 'running';
}

/** Result of a finished match: 'A' | 'B' | 'draw', otherwise null. */
export function matchResult(match) {
  if (match.status !== 'finished') return null;
  if (match.legsWonA > match.legsWonB) return 'A';
  if (match.legsWonB > match.legsWonA) return 'B';
  return 'draw';
}
