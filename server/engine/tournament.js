/**
 * Turnier: Round-Robin-Paarungen und Leg-/Match-Automat (Spec 6.1, 6.3, 6.4, 7).
 *
 * Alle Match-Funktionen sind rein: Sie verändern das übergebene Match nicht,
 * sondern liefern eine neue Kopie. Fachliche Fehler werfen EngineError, bevor
 * irgendetwas geändert wird — der State bleibt dann garantiert unverändert.
 *
 * Erweiterung gegenüber Spec 7: `match.legs` hält die abgeschlossenen Legs
 * (inkl. visits), damit UNDO auch Leg-Wechsel und Match-Ende zurücknehmen kann.
 * `currentLeg.pendingFinish` markiert einen erreichten Finish, der noch auf die
 * Darts-Abfrage (CONFIRM_CHECKOUT) wartet.
 */
import { EngineError } from './errors.js';
import { applyVisit, validateVisitSum, average } from './x01.js';

export const START_SCORES = Object.freeze([501, 301, 170]);

/** Prüft die Turnier-Config. @throws {EngineError} */
export function validateConfig(config) {
  const { startScore, legsPerMatch } = config ?? {};
  if (!START_SCORES.includes(startScore)) {
    throw new EngineError(`Startscore muss ${START_SCORES.join(', ')} sein.`);
  }
  if (!Number.isInteger(legsPerMatch) || legsPerMatch < 1) {
    throw new EngineError('Legs pro Match muss eine ganze Zahl größer 0 sein.');
  }
}

// ---------------------------------------------------------------------------
// Round-Robin
// ---------------------------------------------------------------------------

/**
 * Jeder-gegen-jeden per Kreis-Methode (Berger-Tabelle): Jede Paarung genau
 * einmal, in Runden geordnet, damit niemand unnötig mehrfach hintereinander spielt.
 * In jeder Runde spielt jeder höchstens einmal (bei ungerader Zahl hat einer frei).
 * @returns {{ playerAId: string, playerBId: string, round: number }[]}
 *          C(n,2) Paarungen, nach Runde (1-basiert) sortiert
 */
export function roundRobin(players) {
  const ids = players.map((p) => p.id);
  if (new Set(ids).size !== ids.length) {
    throw new EngineError('Spieler-IDs sind nicht eindeutig.');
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
      // Der fixe Spieler (ring[0]) wechselt rundenweise zwischen A und B.
      if (i === 0 && round % 2 === 1) [a, b] = [b, a];
      pairs.push({ playerAId: a, playerBId: b, round: round + 1 });
    }
    ring.splice(1, 0, ring.pop()); // rotieren, ring[0] bleibt fix
  }
  return pairs;
}

/**
 * Neues, noch nicht gestartetes Match (Datenmodell Spec 7).
 * Ergänzung: `round` = Spielrunde aus roundRobin (1-basiert), für die Gruppierung der Anzeige.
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

/** Alle Matches des Turniers. `makeId(index)` liefert die Match-ID. */
export function createMatches(players, makeId = (i) => `m${i + 1}`) {
  return roundRobin(players).map((p, i) => createMatch(makeId(i), p.playerAId, p.playerBId, p.round));
}

// ---------------------------------------------------------------------------
// Helfer
// ---------------------------------------------------------------------------

/** 'A' oder 'B' für eine playerId des Matches. */
export function sideOf(match, playerId) {
  if (playerId === match.playerAId) return 'A';
  if (playerId === match.playerBId) return 'B';
  throw new EngineError('Spieler gehört nicht zu dieser Partie.');
}

export function opponentOf(match, playerId) {
  return sideOf(match, playerId) === 'A' ? match.playerBId : match.playerAId;
}

/** Anwurf von Leg k: strikt abwechselnd, unabhängig vom Leg-Gewinner (Spec 6.3). */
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
    throw new EngineError('Die Partie läuft nicht.');
  }
}

function findPlayer(players, playerId) {
  const player = players.find((p) => p.id === playerId);
  if (!player) throw new EngineError('Spieler nicht gefunden.');
  return player;
}

// ---------------------------------------------------------------------------
// Leg-/Match-Automat
// ---------------------------------------------------------------------------

/**
 * START_MATCH: status 'live', erstes Leg anlegen.
 * @param firstLegStarterId Anwurf Leg 1 (Default: playerA)
 */
export function startMatch(match, firstLegStarterId, config) {
  validateConfig(config);
  if (match.status !== 'pending') {
    throw new EngineError('Die Partie wurde bereits gestartet.');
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
 * ENTER_VISIT: Aufnahme des Spielers am Wurf verrechnen.
 * Bei Finish wird nur `pendingFinish` gesetzt; erst confirmCheckout schreibt fort.
 * @returns {{ match, result: 'ok'|'bust'|'finish' }}
 */
export function enterVisit(match, sum, players) {
  requireLive(match);
  if (match.currentLeg.pendingFinish) {
    throw new EngineError('Erst die Anzahl der Finish-Darts bestätigen.');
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
 * CONFIRM_CHECKOUT: Finish mit 1–3 Darts bestätigen, Leg abschließen,
 * nächstes Leg anlegen oder Match beenden.
 * @returns {{ match, matchFinished: boolean }}
 */
export function confirmCheckout(match, dartsUsed, config) {
  validateConfig(config);
  requireLive(match);
  if (!match.currentLeg.pendingFinish) {
    throw new EngineError('Es gibt keinen offenen Finish.');
  }
  if (!Number.isInteger(dartsUsed) || dartsUsed < 1 || dartsUsed > 3) {
    throw new EngineError('Finish-Darts müssen 1, 2 oder 3 sein.');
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
 * UNDO: nimmt immer genau die letzte Aktion zurück —
 *   1. einen offenen Finish (Darts-Abfrage) → 'pendingFinish'
 *   2. sonst die letzte Aufnahme des laufenden Legs → 'visit'
 *   3. ist das Leg leer (gerade begonnen) oder das Match beendet: die
 *      Finish-Aufnahme des vorigen Legs inkl. Leg-Wechsel/Match-Ende → 'legFinish'
 * @returns {{ match, undone: 'pendingFinish'|'visit'|'legFinish' }}
 */
export function undo(match) {
  if (match.status === 'pending') {
    throw new EngineError('Die Partie wurde noch nicht gestartet.');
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

  throw new EngineError('Nichts zum Rückgängigmachen.');
}

// ---------------------------------------------------------------------------
// Auswertung
// ---------------------------------------------------------------------------

/** 3-Dart-Averages über das ganze Match (Spec 6.4). */
export function matchAverages(match) {
  return {
    A: average(match.pointsScoredA, match.dartsThrownA),
    B: average(match.pointsScoredB, match.dartsThrownB),
  };
}

/**
 * Turnierphase nach einer Änderung (Erweiterung gegenüber Spec 7): Sind alle Partien
 * beendet, ist das Turnier 'finished' — öffnet UNDO eine Partie wieder, zurück auf
 * 'running'. Abgeleitet wie die Tabelle, damit beides nie auseinanderläuft.
 */
export function tournamentPhase(phase, matches) {
  if (phase === 'setup') return 'setup';
  const allFinished = matches.length > 0 && matches.every((m) => m.status === 'finished');
  return allFinished ? 'finished' : 'running';
}

/** Ergebnis eines beendeten Matches: 'A' | 'B' | 'draw', sonst null. */
export function matchResult(match) {
  if (match.status !== 'finished') return null;
  if (match.legsWonA > match.legsWonB) return 'A';
  if (match.legsWonB > match.legsWonA) return 'B';
  return 'draw';
}
