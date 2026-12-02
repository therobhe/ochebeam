/**
 * Command handlers (spec 8). Each handler mutates the state and calls the engine.
 *
 * applyCommand works on a copy (draft): the handler mutates the draft, and only
 * when it completes without an error does the draft become the new state.
 * A rejected command (EngineError) is therefore guaranteed to leave the state unchanged.
 */
import { EngineError } from './engine/errors.js';
import {
  validateConfig,
  createMatches,
  startMatch,
  enterVisit,
  confirmCheckout,
  undo,
  tournamentPhase,
} from './engine/tournament.js';
import { compute as computeStandings } from './engine/standings.js';
import { newId, DEFAULT_CONFIG } from './state.js';

const MAX_NAME_LENGTH = 30;
const MAX_TOURNAMENT_NAME_LENGTH = 40;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function requireSetup(state) {
  if (state.phase !== 'setup') {
    throw new EngineError('Only possible during setup — the tournament is already running.');
  }
}

/** Tournament started: 'running' or 'finished' (UNDO must still work after the end). */
function requireStarted(state) {
  if (state.phase === 'setup') {
    throw new EngineError('The tournament has not been started yet.');
  }
}

function findPlayer(state, playerId) {
  const player = state.players.find((p) => p.id === playerId);
  if (!player) throw new EngineError('Player not found.');
  return player;
}

function matchIndex(state, matchId) {
  const index = state.matches.findIndex((m) => m.id === matchId);
  if (index === -1) throw new EngineError('Match not found.');
  return index;
}

/** Applies a pure engine function to a match and writes the result back. */
function updateMatch(state, matchId, fn) {
  const index = matchIndex(state, matchId);
  const result = fn(state.matches[index]);
  state.matches[index] = result.match;
  return result;
}

function cleanName(name, state, ignoreId = null) {
  if (typeof name !== 'string' || name.trim() === '') {
    throw new EngineError('Please enter a name.');
  }
  const trimmed = name.trim().replace(/\s+/g, ' ');
  if (trimmed.length > MAX_NAME_LENGTH) {
    throw new EngineError(`The name can be at most ${MAX_NAME_LENGTH} characters long.`);
  }
  const lower = trimmed.toLowerCase();
  if (state.players.some((p) => p.id !== ignoreId && p.name.toLowerCase() === lower)) {
    throw new EngineError(`There is already a player called "${trimmed}".`);
  }
  return trimmed;
}

/** Tournament name: trimmed; empty → default name ("Darts Championship"). */
function cleanTournamentName(name) {
  if (typeof name !== 'string') throw new EngineError('The tournament name must be text.');
  const trimmed = name.trim().replace(/\s+/g, ' ');
  if (trimmed.length > MAX_TOURNAMENT_NAME_LENGTH) {
    throw new EngineError(`The tournament name can be at most ${MAX_TOURNAMENT_NAME_LENGTH} characters long.`);
  }
  return trimmed || DEFAULT_CONFIG.name;
}

function checkDoubleOut(doubleOut) {
  if (typeof doubleOut !== 'boolean') {
    throw new EngineError('doubleOut must be true or false.');
  }
  return doubleOut;
}

// ---------------------------------------------------------------------------
// One handler per command type (spec 8)
// ---------------------------------------------------------------------------

const handlers = {
  SETUP_TOURNAMENT(state, { name, startScore, legsPerMatch }) {
    requireSetup(state);
    const config = {
      name: name === undefined ? state.config.name : cleanTournamentName(name),
      startScore: startScore ?? state.config.startScore,
      legsPerMatch: legsPerMatch ?? state.config.legsPerMatch,
    };
    validateConfig(config);
    state.config = config;
  },

  ADD_PLAYER(state, { name, doubleOut = false }) {
    requireSetup(state);
    state.players.push({
      id: newId('p', state.players.map((p) => p.id)),
      name: cleanName(name, state),
      doubleOut: checkDoubleOut(doubleOut),
    });
  },

  REMOVE_PLAYER(state, { playerId }) {
    requireSetup(state);
    findPlayer(state, playerId);
    state.players = state.players.filter((p) => p.id !== playerId);
  },

  EDIT_PLAYER(state, { playerId, name, doubleOut }) {
    requireSetup(state);
    const player = findPlayer(state, playerId);
    if (name === undefined && doubleOut === undefined) {
      throw new EngineError('Nothing to change.');
    }
    if (name !== undefined) player.name = cleanName(name, state, playerId);
    if (doubleOut !== undefined) player.doubleOut = checkDoubleOut(doubleOut);
  },

  START_TOURNAMENT(state) {
    requireSetup(state);
    validateConfig(state.config);
    if (state.players.length < 2) {
      throw new EngineError('At least 2 players are needed.');
    }
    state.matches = createMatches(state.players);
    state.activeMatchId = null;
    state.phase = 'running';
  },

  SET_ACTIVE_MATCH(state, { matchId }) {
    requireStarted(state);
    if (matchId !== null) matchIndex(state, matchId);
    state.activeMatchId = matchId;
  },

  START_MATCH(state, { matchId, firstLegStarterId }) {
    requireStarted(state);
    updateMatch(state, matchId, (m) => ({
      match: startMatch(m, firstLegStarterId, state.config),
    }));
  },

  ENTER_VISIT(state, { matchId, sum }) {
    requireStarted(state);
    updateMatch(state, matchId, (m) => enterVisit(m, sum, state.players));
  },

  CONFIRM_CHECKOUT(state, { matchId, dartsUsed }) {
    requireStarted(state);
    updateMatch(state, matchId, (m) => confirmCheckout(m, dartsUsed, state.config));
  },

  UNDO(state, { matchId }) {
    requireStarted(state);
    updateMatch(state, matchId, (m) => undo(m));
  },
};

export const COMMAND_TYPES = Object.freeze(Object.keys(handlers));

/**
 * Executes a client command `{ type, payload }`.
 * @returns the new state
 * @throws {EngineError} for an invalid command — the old state stays unchanged.
 */
export function applyCommand(state, command) {
  if (!command || typeof command !== 'object' || Array.isArray(command)) {
    throw new EngineError('Invalid message.');
  }
  const { type, payload = {} } = command;
  if (!Object.hasOwn(handlers, type)) {
    throw new EngineError(`Unknown command: ${String(type)}`);
  }
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new EngineError('payload must be an object.');
  }

  const draft = structuredClone(state);
  handlers[type](draft, payload);
  // Derived, never edited by hand (spec 7) — always recompute so that undoing a
  // match end and renamed players also show up correctly in the standings.
  draft.standings = computeStandings(draft.players, draft.matches);
  draft.phase = tournamentPhase(draft.phase, draft.matches);
  return draft;
}
