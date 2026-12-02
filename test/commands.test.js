import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applyCommand, COMMAND_TYPES } from '../server/commands.js';
import {
  createInitialState,
  loadState,
  saveState,
  toClientState,
} from '../server/state.js';
import { EngineError } from '../server/engine/errors.js';

/** Runs several commands one after another. */
function run(state, ...commands) {
  for (const [type, payload] of commands) state = applyCommand(state, { type, payload });
  return state;
}

const rejects = (state, type, payload) =>
  assert.throws(() => applyCommand(state, { type, payload }), EngineError);

function setupThree(config = { startScore: 170, legsPerMatch: 2 }) {
  return run(
    createInitialState(),
    ['SETUP_TOURNAMENT', config],
    ['ADD_PLAYER', { name: 'Anna', doubleOut: true }],
    ['ADD_PLAYER', { name: 'Ben' }],
    ['ADD_PLAYER', { name: 'Cem' }],
  );
}

const idOf = (state, name) => state.players.find((p) => p.name === name).id;

describe('state', () => {
  test('initial state matches spec 7', () => {
    assert.deepEqual(createInitialState(), {
      phase: 'setup',
      config: { name: 'Darts Championship', startScore: 501, legsPerMatch: 10 },
      players: [],
      matches: [],
      activeMatchId: null,
      standings: [],
    });
  });

  test('save/load: round trip, missing file, corrupt file', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'darts-state-'));
    const file = path.join(dir, 'state.json');
    const silent = { warn() {} };

    assert.deepEqual(loadState(file, silent), createInitialState());

    const state = setupThree();
    saveState(file, state);
    assert.deepEqual(loadState(file, silent), state);
    assert.equal(fs.existsSync(`${file}.tmp`), false);

    fs.writeFileSync(file, '{ broken');
    assert.deepEqual(loadState(file, silent), createInitialState());
    assert.ok(fs.readdirSync(dir).some((f) => f.startsWith('state.json.corrupt-')));
    fs.rmSync(dir, { recursive: true });
  });

  test('load: an older save without `round` gets the rounds from the order', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'darts-state-'));
    const file = path.join(dir, 'state.json');
    for (const [names, expected] of [
      [['A', 'B', 'C', 'D'], [1, 1, 2, 2, 3, 3]],
      [['A', 'B', 'C', 'D', 'E'], [1, 1, 2, 2, 3, 3, 4, 4, 5, 5]],
    ]) {
      let s = createInitialState();
      for (const name of names) s = applyCommand(s, { type: 'ADD_PLAYER', payload: { name } });
      s = applyCommand(s, { type: 'START_TOURNAMENT', payload: {} });
      assert.deepEqual(s.matches.map((m) => m.round), expected);

      const old = structuredClone(s);
      for (const m of old.matches) delete m.round; // as saved before `round` existed
      saveState(file, old);
      assert.deepEqual(loadState(file).matches.map((m) => m.round), expected);
    }
    fs.rmSync(dir, { recursive: true });
  });

  test('toClientState: averages + checkouts derived, leg history left out', () => {
    let s = run(setupThree(), ['START_TOURNAMENT', {}]);
    const m = s.matches.find((x) => x.playerAId === idOf(s, 'Anna') || x.playerBId === idOf(s, 'Anna'));
    s = run(s, ['START_MATCH', { matchId: m.id, firstLegStarterId: idOf(s, 'Anna') }], [
      'ENTER_VISIT',
      { matchId: m.id, sum: 130 },
    ]);
    const client = toClientState(s).matches.find((x) => x.id === m.id);
    const annaSide = client.playerAId === idOf(s, 'Anna') ? 'A' : 'B';
    const otherSide = annaSide === 'A' ? 'B' : 'A';

    assert.equal(client[`average${annaSide}`], 130);
    assert.equal(client[`average${otherSide}`], 0);
    assert.deepEqual(client.currentLeg[`checkout${annaSide}`], ['D20']); // Anna 40, double-out
    assert.deepEqual(client.currentLeg[`checkout${otherSide}`], ['T20', 'T20', 'D25']); // 170
    assert.equal('legs' in client, false);
    // the persisted state keeps the model unchanged
    assert.ok(Array.isArray(s.matches.find((x) => x.id === m.id).legs));
    assert.equal('averageA' in s.matches[0], false);
  });

  test('toClientState: pendingFinish.minDarts for the finish prompt', () => {
    let s = run(setupThree(), ['START_TOURNAMENT', {}]);
    const m = s.matches[0];
    s = run(s, ['START_MATCH', { matchId: m.id }], ['ENTER_VISIT', { matchId: m.id, sum: 170 }]);
    const leg = toClientState(s).matches[0].currentLeg;
    assert.equal(leg.pendingFinish.minDarts, 3); // 170 takes 3 darts
    assert.equal(s.matches[0].currentLeg.pendingFinish.minDarts, undefined); // not persisted
    assert.equal(toClientState(run(s, ['UNDO', { matchId: m.id }])).matches[0].currentLeg.pendingFinish, null);
  });
});

describe('commands — setup', () => {
  test('all command types from spec 8 exist', () => {
    assert.deepEqual([...COMMAND_TYPES].sort(), [
      'ADD_PLAYER',
      'CONFIRM_CHECKOUT',
      'EDIT_PLAYER',
      'ENTER_VISIT',
      'REMOVE_PLAYER',
      'SETUP_TOURNAMENT',
      'SET_ACTIVE_MATCH',
      'START_MATCH',
      'START_TOURNAMENT',
      'UNDO',
    ]);
  });

  test('SETUP_TOURNAMENT sets the config and validates it', () => {
    const s = run(createInitialState(), ['SETUP_TOURNAMENT', { startScore: 301, legsPerMatch: 4 }]);
    assert.deepEqual(s.config, { name: 'Darts Championship', startScore: 301, legsPerMatch: 4 });
    rejects(s, 'SETUP_TOURNAMENT', { startScore: 401, legsPerMatch: 4 });
    rejects(s, 'SETUP_TOURNAMENT', { startScore: 501, legsPerMatch: 0 });
  });

  test('SETUP_TOURNAMENT sets the tournament name (default "Darts Championship")', () => {
    let s = run(createInitialState(), ['SETUP_TOURNAMENT', { name: '  Ochecast   Cup 2026 ' }]);
    assert.deepEqual(s.config, { name: 'Ochecast Cup 2026', startScore: 501, legsPerMatch: 10 });

    s = run(s, ['SETUP_TOURNAMENT', { legsPerMatch: 4 }]); // other fields leave the name alone
    assert.equal(s.config.name, 'Ochecast Cup 2026');

    assert.equal(run(s, ['SETUP_TOURNAMENT', { name: '   ' }]).config.name, 'Darts Championship'); // empty → default
    rejects(s, 'SETUP_TOURNAMENT', { name: 'x'.repeat(41) });
    rejects(s, 'SETUP_TOURNAMENT', { name: 42 });

    const started = run(s, ['ADD_PLAYER', { name: 'A' }], ['ADD_PLAYER', { name: 'B' }], ['START_TOURNAMENT', {}]);
    rejects(started, 'SETUP_TOURNAMENT', { name: 'Other Name' }); // fixed after the start
  });

  test('load: an older save without a tournament name gets "Darts Championship"', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'darts-state-'));
    const file = path.join(dir, 'state.json');
    const old = setupThree();
    old.config = { startScore: 301, legsPerMatch: 4 }; // as saved before `name` existed
    saveState(file, old);
    assert.deepEqual(loadState(file).config, { name: 'Darts Championship', startScore: 301, legsPerMatch: 4 });
    fs.rmSync(dir, { recursive: true });
  });

  test('ADD_PLAYER creates players with a short ID', () => {
    const s = setupThree();
    assert.equal(s.players.length, 3);
    assert.match(s.players[0].id, /^p_[0-9a-f]{8}$/);
    assert.deepEqual(
      s.players.map((p) => [p.name, p.doubleOut]),
      [
        ['Anna', true],
        ['Ben', false],
        ['Cem', false],
      ],
    );
    assert.equal(new Set(s.players.map((p) => p.id)).size, 3);
  });

  test('ADD_PLAYER validates name and doubleOut', () => {
    const s = setupThree();
    rejects(s, 'ADD_PLAYER', { name: '   ' });
    rejects(s, 'ADD_PLAYER', { name: 'anna' }); // duplicate
    rejects(s, 'ADD_PLAYER', { name: 'x'.repeat(31) });
    rejects(s, 'ADD_PLAYER', { name: 'Dora', doubleOut: 'yes' });
  });

  test('EDIT_PLAYER and REMOVE_PLAYER', () => {
    let s = setupThree();
    const ben = idOf(s, 'Ben');
    s = run(s, ['EDIT_PLAYER', { playerId: ben, name: ' Benjamin ', doubleOut: true }]);
    assert.deepEqual(
      s.players.find((p) => p.id === ben),
      { id: ben, name: 'Benjamin', doubleOut: true },
    );
    rejects(s, 'EDIT_PLAYER', { playerId: ben, name: 'Anna' });
    rejects(s, 'EDIT_PLAYER', { playerId: ben });
    s = run(s, ['REMOVE_PLAYER', { playerId: ben }]);
    assert.equal(s.players.length, 2);
    rejects(s, 'REMOVE_PLAYER', { playerId: ben });
  });

  test('START_TOURNAMENT: round robin, phase running, standings with all players', () => {
    rejects(run(createInitialState(), ['ADD_PLAYER', { name: 'Solo' }]), 'START_TOURNAMENT', {});
    const s = run(setupThree(), ['START_TOURNAMENT', {}]);
    assert.equal(s.phase, 'running');
    assert.equal(s.matches.length, 3);
    assert.equal(s.activeMatchId, null);
    assert.equal(s.standings.length, 3);
    assert.ok(s.matches.every((m) => m.status === 'pending'));
  });

  test('setup commands are locked after the start', () => {
    const s = run(setupThree(), ['START_TOURNAMENT', {}]);
    const anna = idOf(s, 'Anna');
    rejects(s, 'ADD_PLAYER', { name: 'Dora' });
    rejects(s, 'REMOVE_PLAYER', { playerId: anna });
    rejects(s, 'EDIT_PLAYER', { playerId: anna, name: 'Annika' });
    rejects(s, 'SETUP_TOURNAMENT', { startScore: 301, legsPerMatch: 2 });
    rejects(s, 'START_TOURNAMENT', {});
  });
});

describe('commands — match play', () => {
  function startedMatch() {
    let s = run(setupThree(), ['START_TOURNAMENT', {}]);
    const m = s.matches[0];
    s = run(s, ['SET_ACTIVE_MATCH', { matchId: m.id }], [
      'START_MATCH',
      { matchId: m.id, firstLegStarterId: m.playerAId },
    ]);
    return { s, m };
  }

  test('match commands before the tournament starts → error', () => {
    rejects(setupThree(), 'SET_ACTIVE_MATCH', { matchId: 'm1' });
    rejects(setupThree(), 'ENTER_VISIT', { matchId: 'm1', sum: 60 });
  });

  test('SET_ACTIVE_MATCH sets/clears the active match', () => {
    const { s, m } = startedMatch();
    assert.equal(s.activeMatchId, m.id);
    assert.equal(run(s, ['SET_ACTIVE_MATCH', { matchId: null }]).activeMatchId, null);
    rejects(s, 'SET_ACTIVE_MATCH', { matchId: 'does-not-exist' });
  });

  test('ENTER_VISIT, finish prompt, CONFIRM_CHECKOUT until the match ends + standings', () => {
    let { s, m } = startedMatch();
    s = run(s, ['ENTER_VISIT', { matchId: m.id, sum: 170 }]);
    assert.ok(s.matches[0].currentLeg.pendingFinish, 'finish waits for the darts prompt');
    rejects(s, 'ENTER_VISIT', { matchId: m.id, sum: 60 });
    rejects(s, 'CONFIRM_CHECKOUT', { matchId: m.id, dartsUsed: 4 });

    s = run(
      s,
      ['CONFIRM_CHECKOUT', { matchId: m.id, dartsUsed: 3 }], // Leg 1 → A
      ['ENTER_VISIT', { matchId: m.id, sum: 170 }], // leg 2: B throws first and checks out
      ['CONFIRM_CHECKOUT', { matchId: m.id, dartsUsed: 3 }],
    );
    const done = s.matches[0];
    assert.equal(done.status, 'finished');
    assert.equal(done.legsWonA, 1);
    assert.equal(done.legsWonB, 1);

    const rowA = s.standings.find((r) => r.playerId === m.playerAId);
    assert.equal(rowA.draws, 1);
    assert.equal(rowA.points, 1);
  });

  test('UNDO reopens a finished match and corrects the standings', () => {
    let { s, m } = startedMatch();
    s = run(
      s,
      ['ENTER_VISIT', { matchId: m.id, sum: 170 }],
      ['CONFIRM_CHECKOUT', { matchId: m.id, dartsUsed: 3 }],
      ['ENTER_VISIT', { matchId: m.id, sum: 170 }],
      ['CONFIRM_CHECKOUT', { matchId: m.id, dartsUsed: 3 }],
    );
    assert.equal(s.standings.find((r) => r.playerId === m.playerAId).played, 1);
    s = run(s, ['UNDO', { matchId: m.id }]);
    assert.equal(s.matches[0].status, 'live');
    assert.equal(s.standings.find((r) => r.playerId === m.playerAId).played, 0);
  });

  /** Plays a whole match: in every leg the player throwing first checks out 170. */
  function playMatch(s, matchId) {
    s = run(s, ['SET_ACTIVE_MATCH', { matchId }], ['START_MATCH', { matchId }]);
    while (s.matches.find((m) => m.id === matchId).status !== 'finished') {
      s = run(s, ['ENTER_VISIT', { matchId, sum: 170 }], ['CONFIRM_CHECKOUT', { matchId, dartsUsed: 3 }]);
    }
    return s;
  }

  function finishedTournament() {
    let s = run(setupThree(), ['START_TOURNAMENT', {}]);
    for (const m of s.matches) s = playMatch(s, m.id);
    return s;
  }

  test('phase finished once the last match is over', () => {
    let s = run(setupThree(), ['START_TOURNAMENT', {}]);
    const [m1, m2, m3] = s.matches;
    s = playMatch(playMatch(s, m1.id), m2.id);
    assert.equal(s.phase, 'running');
    s = playMatch(s, m3.id);
    assert.equal(s.phase, 'finished');
    assert.equal(toClientState(s).phase, 'finished');
  });

  test('UNDO after the tournament ends reopens the last match → phase running', () => {
    let s = finishedTournament();
    const last = s.matches[s.matches.length - 1];
    s = run(s, ['UNDO', { matchId: last.id }]);
    assert.equal(s.phase, 'running');
    assert.equal(s.matches.find((m) => m.id === last.id).status, 'live');
  });

  test('after the tournament ends: switching the displayed match is allowed, setup stays locked', () => {
    const s = finishedTournament();
    assert.equal(run(s, ['SET_ACTIVE_MATCH', { matchId: s.matches[0].id }]).activeMatchId, s.matches[0].id);
    rejects(s, 'ADD_PLAYER', { name: 'Dora' });
    rejects(s, 'START_TOURNAMENT', {});
    rejects(s, 'START_MATCH', { matchId: s.matches[0].id });
  });

  test('load: a finished tournament stays finished; an older save with all matches done becomes finished', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'darts-state-'));
    const file = path.join(dir, 'state.json');
    const s = finishedTournament();
    saveState(file, s);
    assert.deepEqual(loadState(file), s);

    saveState(file, { ...s, phase: 'running' }); // saved before 'finished' existed
    assert.equal(loadState(file).phase, 'finished');
    fs.rmSync(dir, { recursive: true });
  });

  test('invalid total → error, state unchanged', () => {
    const { s, m } = startedMatch();
    const snapshot = structuredClone(s);
    rejects(s, 'ENTER_VISIT', { matchId: m.id, sum: 181 });
    rejects(s, 'ENTER_VISIT', { matchId: m.id, sum: '60' });
    rejects(s, 'ENTER_VISIT', { matchId: 'nope', sum: 60 });
    assert.deepEqual(s, snapshot);
  });

  test('invalid messages', () => {
    const s = createInitialState();
    assert.throws(() => applyCommand(s, null), EngineError);
    assert.throws(() => applyCommand(s, { type: 'HACK' }), EngineError);
    assert.throws(() => applyCommand(s, { type: 'toString' }), EngineError);
    assert.throws(() => applyCommand(s, { type: 'ADD_PLAYER', payload: 'Anna' }), EngineError);
  });
});
