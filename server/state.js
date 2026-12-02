/**
 * TournamentState (Spec 7): Initialzustand, Persistenz (state.json) und die
 * an die Clients gesendete Sicht.
 */
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { matchAverages, tournamentPhase } from './engine/tournament.js';
import { compute as computeStandings } from './engine/standings.js';
import { suggest } from './engine/checkout.js';

/** name: Turniername, der auf allen Oberflächen erscheint (im Setup änderbar). */
export const DEFAULT_CONFIG = Object.freeze({ name: 'Darts WM', startScore: 501, legsPerMatch: 10 });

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

/** Kurze, eindeutige ID (8 Hex-Zeichen) mit Präfix, z. B. "p_1a2b3c4d". */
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
  if (!valid) throw new Error('state.json hat kein gültiges TournamentState-Format.');

  const initial = createInitialState();
  const state = {
    ...initial,
    ...raw,
    config: { ...initial.config, ...raw.config },
    // Ältere Spielstände ohne `round`: aus der Reihenfolge ableiten — createMatches legt die
    // Partien rundenweise an, mit floor(n/2) Partien pro Runde.
    matches: raw.matches.map((m, i) => ({
      legs: [],
      ...m,
      round: m.round ?? Math.floor(i / Math.max(1, Math.floor(raw.players.length / 2))) + 1,
    })),
  };
  // Tabelle ist abgeleitet (Spec 7) — beim Laden neu berechnen statt der gespeicherten Kopie zu
  // vertrauen; so bekommen auch ältere Spielstände neue Felder wie `average`.
  state.standings = computeStandings(state.players, state.matches);
  // Ebenso die Phase — ältere Spielstände kennen 'finished' noch nicht.
  state.phase = tournamentPhase(state.phase, state.matches);
  return state;
}

/**
 * Lädt den Snapshot zur Absturz-Wiederherstellung. Fehlt die Datei, gibt es
 * einen frischen State; ist sie defekt, wird sie beiseitegelegt
 * (state.json.corrupt-<timestamp>) statt überschrieben.
 */
export function loadState(file, log = console) {
  if (!fs.existsSync(file)) return createInitialState();
  try {
    return normalize(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch (err) {
    const backup = `${file}.corrupt-${Date.now()}`;
    fs.renameSync(file, backup);
    log.warn(`[state] ${err.message} Datei gesichert als ${backup}, starte mit leerem State.`);
    return createInitialState();
  }
}

/** Schreibt atomar (tmp + rename), damit ein Absturz nie eine halbe Datei hinterlässt. */
export function saveState(file, state) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
  fs.renameSync(tmp, file);
}

/**
 * Die an alle Clients gebroadcastete Sicht auf den State.
 *
 * - Abgeleitete Werte, damit die Anzeigen „dumm" bleiben und nichts rechnen:
 *   `match.averageA/averageB` (Spec 6.4, ungerundet) und
 *   `currentLeg.checkoutA/checkoutB` (= suggest(rest, doubleOut), Spec 6.5) und
 *   `currentLeg.pendingFinish.minDarts` (mit wie vielen Darts der Finish
 *   mindestens möglich war — /control sperrt kleinere Auswahlen).
 * - `match.legs` (Leg-Historie, nur serverseitig für UNDO) wird weggelassen,
 *   damit der Voll-Snapshot bei vielen gespielten Legs klein bleibt.
 */
/**
 * Mindestanzahl Darts für einen Finish von `rest`. Bewusst ohne Out-Regel
 * gerechnet (untere Schranke, blockiert nie einen echten Finish). Ist der Rest
 * mit 3 Darts gar nicht erreichbar (unmögliche Summe), bleibt nur 3.
 */
function minFinishDarts(rest) {
  const combo = suggest(rest, false);
  return combo ? combo.length : 3;
}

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
