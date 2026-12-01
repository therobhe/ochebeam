/**
 * Command-Handler (Spec 8). Jeder Handler mutiert den State und ruft die Engine.
 *
 * applyCommand arbeitet auf einer Kopie (Draft): Der Handler mutiert den Draft,
 * und erst wenn er ohne Fehler durchläuft, wird der Draft zum neuen State.
 * Ein abgelehnter Command (EngineError) ändert den State also garantiert nicht.
 */
import { EngineError } from './engine/errors.js';
import {
  validateConfig,
  createMatches,
  startMatch,
  enterVisit,
  confirmCheckout,
  undo,
} from './engine/tournament.js';
import { compute as computeStandings } from './engine/standings.js';
import { newId, DEFAULT_CONFIG } from './state.js';

const MAX_NAME_LENGTH = 30;
const MAX_TOURNAMENT_NAME_LENGTH = 40;

// ---------------------------------------------------------------------------
// Helfer
// ---------------------------------------------------------------------------

function requirePhase(state, phase) {
  if (state.phase !== phase) {
    throw new EngineError(
      phase === 'setup'
        ? 'Nur im Setup möglich — das Turnier läuft bereits.'
        : 'Das Turnier wurde noch nicht gestartet.',
    );
  }
}

function findPlayer(state, playerId) {
  const player = state.players.find((p) => p.id === playerId);
  if (!player) throw new EngineError('Spieler nicht gefunden.');
  return player;
}

function matchIndex(state, matchId) {
  const index = state.matches.findIndex((m) => m.id === matchId);
  if (index === -1) throw new EngineError('Partie nicht gefunden.');
  return index;
}

/** Wendet eine reine Engine-Funktion auf ein Match an und schreibt es zurück. */
function updateMatch(state, matchId, fn) {
  const index = matchIndex(state, matchId);
  const result = fn(state.matches[index]);
  state.matches[index] = result.match;
  return result;
}

function cleanName(name, state, ignoreId = null) {
  if (typeof name !== 'string' || name.trim() === '') {
    throw new EngineError('Bitte einen Namen eingeben.');
  }
  const trimmed = name.trim().replace(/\s+/g, ' ');
  if (trimmed.length > MAX_NAME_LENGTH) {
    throw new EngineError(`Der Name darf höchstens ${MAX_NAME_LENGTH} Zeichen haben.`);
  }
  const lower = trimmed.toLocaleLowerCase('de');
  if (state.players.some((p) => p.id !== ignoreId && p.name.toLocaleLowerCase('de') === lower)) {
    throw new EngineError(`Es gibt bereits einen Spieler „${trimmed}".`);
  }
  return trimmed;
}

/** Turniername: getrimmt; leer → Standardname („Darts WM"). */
function cleanTournamentName(name) {
  if (typeof name !== 'string') throw new EngineError('Der Turniername muss ein Text sein.');
  const trimmed = name.trim().replace(/\s+/g, ' ');
  if (trimmed.length > MAX_TOURNAMENT_NAME_LENGTH) {
    throw new EngineError(`Der Turniername darf höchstens ${MAX_TOURNAMENT_NAME_LENGTH} Zeichen haben.`);
  }
  return trimmed || DEFAULT_CONFIG.name;
}

function checkDoubleOut(doubleOut) {
  if (typeof doubleOut !== 'boolean') {
    throw new EngineError('doubleOut muss true oder false sein.');
  }
  return doubleOut;
}

// ---------------------------------------------------------------------------
// Handler je Command-Typ (Spec 8)
// ---------------------------------------------------------------------------

const handlers = {
  SETUP_TOURNAMENT(state, { name, startScore, legsPerMatch }) {
    requirePhase(state, 'setup');
    const config = {
      name: name === undefined ? state.config.name : cleanTournamentName(name),
      startScore: startScore ?? state.config.startScore,
      legsPerMatch: legsPerMatch ?? state.config.legsPerMatch,
    };
    validateConfig(config);
    state.config = config;
  },

  ADD_PLAYER(state, { name, doubleOut = false }) {
    requirePhase(state, 'setup');
    state.players.push({
      id: newId('p', state.players.map((p) => p.id)),
      name: cleanName(name, state),
      doubleOut: checkDoubleOut(doubleOut),
    });
  },

  REMOVE_PLAYER(state, { playerId }) {
    requirePhase(state, 'setup');
    findPlayer(state, playerId);
    state.players = state.players.filter((p) => p.id !== playerId);
  },

  EDIT_PLAYER(state, { playerId, name, doubleOut }) {
    requirePhase(state, 'setup');
    const player = findPlayer(state, playerId);
    if (name === undefined && doubleOut === undefined) {
      throw new EngineError('Nichts zu ändern.');
    }
    if (name !== undefined) player.name = cleanName(name, state, playerId);
    if (doubleOut !== undefined) player.doubleOut = checkDoubleOut(doubleOut);
  },

  START_TOURNAMENT(state) {
    requirePhase(state, 'setup');
    validateConfig(state.config);
    if (state.players.length < 2) {
      throw new EngineError('Mindestens 2 Spieler nötig.');
    }
    state.matches = createMatches(state.players);
    state.activeMatchId = null;
    state.phase = 'running';
  },

  SET_ACTIVE_MATCH(state, { matchId }) {
    requirePhase(state, 'running');
    if (matchId !== null) matchIndex(state, matchId);
    state.activeMatchId = matchId;
  },

  START_MATCH(state, { matchId, firstLegStarterId }) {
    requirePhase(state, 'running');
    updateMatch(state, matchId, (m) => ({
      match: startMatch(m, firstLegStarterId, state.config),
    }));
  },

  ENTER_VISIT(state, { matchId, sum }) {
    requirePhase(state, 'running');
    updateMatch(state, matchId, (m) => enterVisit(m, sum, state.players));
  },

  CONFIRM_CHECKOUT(state, { matchId, dartsUsed }) {
    requirePhase(state, 'running');
    updateMatch(state, matchId, (m) => confirmCheckout(m, dartsUsed, state.config));
  },

  UNDO(state, { matchId }) {
    requirePhase(state, 'running');
    updateMatch(state, matchId, (m) => undo(m));
  },
};

export const COMMAND_TYPES = Object.freeze(Object.keys(handlers));

/**
 * Führt einen Client-Command `{ type, payload }` aus.
 * @returns neuer State
 * @throws {EngineError} bei ungültigem Command — der alte State bleibt unverändert.
 */
export function applyCommand(state, command) {
  if (!command || typeof command !== 'object' || Array.isArray(command)) {
    throw new EngineError('Ungültige Nachricht.');
  }
  const { type, payload = {} } = command;
  if (!Object.hasOwn(handlers, type)) {
    throw new EngineError(`Unbekannter Befehl: ${String(type)}`);
  }
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new EngineError('payload muss ein Objekt sein.');
  }

  const draft = structuredClone(state);
  handlers[type](draft, payload);
  // Abgeleitet, nie manuell editiert (Spec 7) — immer neu berechnen, damit auch
  // UNDO eines Match-Endes und Namensänderungen korrekt in der Tabelle landen.
  draft.standings = computeStandings(draft.players, draft.matches);
  return draft;
}
