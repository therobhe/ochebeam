import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { applyCommand } from '../server/commands.js';
import { createInitialState, toClientState } from '../server/state.js';

// public/shared/render.js is a browser script (attaches itself to window) — load it in a sandbox.
const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(new URL('../public/shared/render.js', import.meta.url), 'utf8'), sandbox);
const { create180Detector } = sandbox.window.DartsRender;

/** Small flow helper: run commands and return the STATE as the displays see it. */
function tournament({ startScore = 501, doubleOut = false } = {}) {
  let state = createInitialState();
  const run = (type, payload = {}) => {
    state = applyCommand(state, { type, payload });
    return toClientState(state);
  };
  run('SETUP_TOURNAMENT', { startScore, legsPerMatch: 2 });
  run('ADD_PLAYER', { name: 'Anna', doubleOut });
  run('ADD_PLAYER', { name: 'Ben', doubleOut });
  run('ADD_PLAYER', { name: 'Cem', doubleOut });
  run('START_TOURNAMENT');
  const m = state.matches[0];
  run('SET_ACTIVE_MATCH', { matchId: m.id });
  const view = run('START_MATCH', { matchId: m.id });
  return { run, view, matchId: m.id, playerA: m.playerAId, playerB: m.playerBId, other: state.matches[1].id };
}

describe('create180Detector', () => {
  test('new 180 → playerId of the thrower', () => {
    const t = tournament();
    const d = create180Detector();
    d.check(t.view);
    assert.equal(d.check(t.run('ENTER_VISIT', { matchId: t.matchId, sum: 180 })), t.playerA);
    assert.equal(d.check(t.run('ENTER_VISIT', { matchId: t.matchId, sum: 180 })), t.playerB);
  });

  test('other totals → null', () => {
    const t = tournament();
    const d = create180Detector();
    d.check(t.view);
    for (const sum of [0, 60, 140, 177]) {
      assert.equal(d.check(t.run('ENTER_VISIT', { matchId: t.matchId, sum })), null, `sum ${sum}`);
    }
  });

  test('first STATE (page load/reconnect) does not celebrate an old 180', () => {
    const t = tournament();
    const afterMax = t.run('ENTER_VISIT', { matchId: t.matchId, sum: 180 });
    const d = create180Detector();
    assert.equal(d.check(afterMax), null);

    d.reset(); // reconnect
    assert.equal(d.check(afterMax), null);
  });

  test('180 as a bust does not count', () => {
    const t = tournament({ startScore: 170 });
    const d = create180Detector();
    d.check(t.view);
    assert.equal(d.check(t.run('ENTER_VISIT', { matchId: t.matchId, sum: 180 })), null);
  });

  test('180 as a finish (single-out, 180 left) triggers — once', () => {
    const t = tournament();
    const d = create180Detector();
    d.check(t.view);
    d.check(t.run('ENTER_VISIT', { matchId: t.matchId, sum: 141 })); // A: 360
    d.check(t.run('ENTER_VISIT', { matchId: t.matchId, sum: 0 }));
    d.check(t.run('ENTER_VISIT', { matchId: t.matchId, sum: 180 })); // A: 180 (celebrates)
    d.check(t.run('ENTER_VISIT', { matchId: t.matchId, sum: 0 }));
    assert.equal(d.check(t.run('ENTER_VISIT', { matchId: t.matchId, sum: 180 })), t.playerA); // finish
    assert.equal(d.check(t.run('CONFIRM_CHECKOUT', { matchId: t.matchId, dartsUsed: 3 })), null);
  });

  test('UNDO does not celebrate; a re-entered 180 does', () => {
    const t = tournament();
    const d = create180Detector();
    d.check(t.view);
    d.check(t.run('ENTER_VISIT', { matchId: t.matchId, sum: 180 }));
    assert.equal(d.check(t.run('UNDO', { matchId: t.matchId })), null);
    assert.equal(d.check(t.run('ENTER_VISIT', { matchId: t.matchId, sum: 180 })), t.playerA);
  });

  test('180 in a match that is not active, and a match change → null', () => {
    const t = tournament();
    const d = create180Detector();
    d.check(t.view);
    d.check(t.run('START_MATCH', { matchId: t.other }));
    assert.equal(d.check(t.run('ENTER_VISIT', { matchId: t.other, sum: 180 })), null);
    assert.equal(d.check(t.run('SET_ACTIVE_MATCH', { matchId: t.other })), null);
  });
});
