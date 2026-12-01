import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { applyCommand } from '../server/commands.js';
import { createInitialState, toClientState } from '../server/state.js';

// public/shared/render.js ist ein Browser-Skript (hängt sich an window) — in einer Sandbox laden.
const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(new URL('../public/shared/render.js', import.meta.url), 'utf8'), sandbox);
const { create180Detector } = sandbox.window.DartsRender;

/** Kleiner Ablauf-Helfer: Commands ausführen, wie die Anzeigen den STATE sehen. */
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
  test('neue 180 → playerId des Werfers', () => {
    const t = tournament();
    const d = create180Detector();
    d.check(t.view);
    assert.equal(d.check(t.run('ENTER_VISIT', { matchId: t.matchId, sum: 180 })), t.playerA);
    assert.equal(d.check(t.run('ENTER_VISIT', { matchId: t.matchId, sum: 180 })), t.playerB);
  });

  test('andere Summen → null', () => {
    const t = tournament();
    const d = create180Detector();
    d.check(t.view);
    for (const sum of [0, 60, 140, 177]) {
      assert.equal(d.check(t.run('ENTER_VISIT', { matchId: t.matchId, sum })), null, `sum ${sum}`);
    }
  });

  test('erster STATE (Seitenaufruf/Reconnect) feiert keine alte 180 nach', () => {
    const t = tournament();
    const afterMax = t.run('ENTER_VISIT', { matchId: t.matchId, sum: 180 });
    const d = create180Detector();
    assert.equal(d.check(afterMax), null);

    d.reset(); // Reconnect
    assert.equal(d.check(afterMax), null);
  });

  test('180 als Bust zählt nicht', () => {
    const t = tournament({ startScore: 170 });
    const d = create180Detector();
    d.check(t.view);
    assert.equal(d.check(t.run('ENTER_VISIT', { matchId: t.matchId, sum: 180 })), null);
  });

  test('180 als Finish (Single-Out, Rest 180) löst aus — einmal', () => {
    const t = tournament();
    const d = create180Detector();
    d.check(t.view);
    d.check(t.run('ENTER_VISIT', { matchId: t.matchId, sum: 141 })); // A: 360
    d.check(t.run('ENTER_VISIT', { matchId: t.matchId, sum: 0 }));
    d.check(t.run('ENTER_VISIT', { matchId: t.matchId, sum: 180 })); // A: 180 (feiert)
    d.check(t.run('ENTER_VISIT', { matchId: t.matchId, sum: 0 }));
    assert.equal(d.check(t.run('ENTER_VISIT', { matchId: t.matchId, sum: 180 })), t.playerA); // Finish
    assert.equal(d.check(t.run('CONFIRM_CHECKOUT', { matchId: t.matchId, dartsUsed: 3 })), null);
  });

  test('UNDO feiert nicht; erneut eingegebene 180 schon', () => {
    const t = tournament();
    const d = create180Detector();
    d.check(t.view);
    d.check(t.run('ENTER_VISIT', { matchId: t.matchId, sum: 180 }));
    assert.equal(d.check(t.run('UNDO', { matchId: t.matchId })), null);
    assert.equal(d.check(t.run('ENTER_VISIT', { matchId: t.matchId, sum: 180 })), t.playerA);
  });

  test('180 in einer nicht aktiven Partie und Partiewechsel → null', () => {
    const t = tournament();
    const d = create180Detector();
    d.check(t.view);
    d.check(t.run('START_MATCH', { matchId: t.other }));
    assert.equal(d.check(t.run('ENTER_VISIT', { matchId: t.other, sum: 180 })), null);
    assert.equal(d.check(t.run('SET_ACTIVE_MATCH', { matchId: t.other })), null);
  });
});
