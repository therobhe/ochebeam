import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  roundRobin,
  createMatch,
  createMatches,
  startMatch,
  enterVisit,
  confirmCheckout,
  undo,
  matchAverages,
  matchResult,
  legStarter,
  validateConfig,
  tournamentPhase,
} from '../server/engine/tournament.js';
import { EngineError } from '../server/engine/errors.js';

const makePlayers = (n) =>
  Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: `Spieler ${i + 1}`, doubleOut: false }));

const anna = { id: 'anna', name: 'Anna', doubleOut: true };
const ben = { id: 'ben', name: 'Ben', doubleOut: false };
const players = [anna, ben];

function liveMatch(config, starter = 'anna') {
  return startMatch(createMatch('m1', 'anna', 'ben'), starter, config);
}

/** Mehrere Aufnahmen nacheinander eintragen. */
function visits(match, sums) {
  for (const sum of sums) match = enterVisit(match, sum, players).match;
  return match;
}

/** Spieler am Wurf checkt mit `sum` aus und bestätigt `darts`. */
function finish(match, sum, darts, config) {
  const r = enterVisit(match, sum, players);
  assert.equal(r.result, 'finish');
  return confirmCheckout(r.match, darts, config).match;
}

describe('tournament.roundRobin', () => {
  for (let n = 2; n <= 9; n++) {
    test(`${n} Spieler → C(${n},2) = ${(n * (n - 1)) / 2} Paarungen, jede genau einmal`, () => {
      const ps = makePlayers(n);
      const pairs = roundRobin(ps);
      assert.equal(pairs.length, (n * (n - 1)) / 2);

      const keys = new Set();
      const count = new Map(ps.map((p) => [p.id, 0]));
      for (const { playerAId, playerBId } of pairs) {
        assert.notEqual(playerAId, playerBId);
        keys.add([playerAId, playerBId].sort().join('|'));
        count.set(playerAId, count.get(playerAId) + 1);
        count.set(playerBId, count.get(playerBId) + 1);
      }
      assert.equal(keys.size, pairs.length, 'keine doppelte Paarung');
      for (const c of count.values()) assert.equal(c, n - 1);
    });
  }

  for (let n = 2; n <= 9; n++) {
    const rounds = n % 2 === 0 ? n - 1 : n;
    test(`${n} Spieler → ${rounds} Runden à ${Math.floor(n / 2)} Partien, jeder höchstens einmal pro Runde`, () => {
      const pairs = roundRobin(makePlayers(n));
      const byRound = new Map();
      let previous = 1;
      for (const p of pairs) {
        assert.ok(p.round >= previous, 'Paarungen sind nach Runde sortiert');
        previous = p.round;
        if (!byRound.has(p.round)) byRound.set(p.round, []);
        byRound.get(p.round).push(p);
      }
      assert.deepEqual([...byRound.keys()], Array.from({ length: rounds }, (_, i) => i + 1));
      for (const [round, list] of byRound) {
        assert.equal(list.length, Math.floor(n / 2), `Runde ${round}`);
        const ids = list.flatMap((p) => [p.playerAId, p.playerBId]);
        assert.equal(new Set(ids).size, ids.length, `Runde ${round}: niemand doppelt`);
      }
    });
  }

  test('createMatches übernimmt die Runde', () => {
    const matches = createMatches(makePlayers(4));
    assert.deepEqual(
      matches.map((m) => m.round),
      [1, 1, 2, 2, 3, 3],
    );
  });

  test('weniger als 2 Spieler → keine Paarungen', () => {
    assert.deepEqual(roundRobin([]), []);
    assert.deepEqual(roundRobin(makePlayers(1)), []);
  });

  test('doppelte IDs werden abgelehnt', () => {
    assert.throws(() => roundRobin([anna, anna]), EngineError);
  });

  test('createMatches erzeugt pending-Matches mit IDs', () => {
    const matches = createMatches(makePlayers(4));
    assert.equal(matches.length, 6);
    assert.deepEqual(
      matches.map((m) => m.id),
      ['m1', 'm2', 'm3', 'm4', 'm5', 'm6'],
    );
    for (const m of matches) {
      assert.equal(m.status, 'pending');
      assert.equal(m.currentLeg, null);
      assert.equal(m.legsWonA + m.legsWonB, 0);
    }
  });
});

describe('tournament.validateConfig', () => {
  test('gültig: 501/301/170 und legsPerMatch > 0', () => {
    for (const startScore of [501, 301, 170]) validateConfig({ startScore, legsPerMatch: 10 });
  });

  test('ungültig', () => {
    assert.throws(() => validateConfig({ startScore: 401, legsPerMatch: 3 }), EngineError);
    assert.throws(() => validateConfig({ startScore: 501, legsPerMatch: 0 }), EngineError);
    assert.throws(() => validateConfig({ startScore: 501, legsPerMatch: 1.5 }), EngineError);
  });
});

describe('tournament — Match-Start und Aufnahmen', () => {
  const config = { startScore: 501, legsPerMatch: 3 };

  test('startMatch: live, Leg 0, Anwurf gewählt', () => {
    const m = liveMatch(config, 'ben');
    assert.equal(m.status, 'live');
    assert.equal(m.firstLegStarterId, 'ben');
    assert.deepEqual(m.currentLeg, {
      legIndex: 0,
      starterId: 'ben',
      turn: 'ben',
      remainingA: 501,
      remainingB: 501,
      visits: [],
      pendingFinish: null,
    });
  });

  test('startMatch: Default-Anwurf playerA', () => {
    const m = startMatch(createMatch('m1', 'anna', 'ben'), undefined, config);
    assert.equal(m.currentLeg.turn, 'anna');
  });

  test('startMatch lehnt fremden Spieler und zweiten Start ab', () => {
    assert.throws(() => liveMatch(config, 'cem'), EngineError);
    assert.throws(() => startMatch(liveMatch(config), 'anna', config), EngineError);
  });

  test('Aufnahmen wechseln den Wurf und reduzieren den Rest', () => {
    const m = visits(liveMatch(config), [140, 100]);
    assert.equal(m.currentLeg.remainingA, 361);
    assert.equal(m.currentLeg.remainingB, 401);
    assert.equal(m.currentLeg.turn, 'anna');
    assert.equal(m.currentLeg.visits.length, 2);
    assert.deepEqual(m.currentLeg.visits[0], {
      playerId: 'anna',
      sum: 140,
      bust: false,
      remainingBefore: 501,
      remainingAfter: 361,
      darts: 3,
    });
  });

  test('Funktionen sind rein: Eingabe-Match bleibt unverändert', () => {
    const before = liveMatch(config);
    const snapshot = structuredClone(before);
    enterVisit(before, 60, players);
    assert.deepEqual(before, snapshot);
  });

  test('ungültige Summe → EngineError, kein State-Change', () => {
    const m = liveMatch(config);
    for (const sum of [181, -1, 1.5, '60']) {
      assert.throws(() => enterVisit(m, sum, players), EngineError);
    }
  });

  test('Bust: Rest bleibt, Gegner am Wurf, zählt 3 Darts / 0 Punkte', () => {
    // Anna (Double-Out) auf 20 bringen, dann 19 → Rest 1 → Bust
    let m = liveMatch({ startScore: 170, legsPerMatch: 1 });
    m = visits(m, [150, 0]); // Anna 20, Ben 170
    const r = enterVisit(m, 19, players);
    assert.equal(r.result, 'bust');
    assert.equal(r.match.currentLeg.remainingA, 20);
    assert.equal(r.match.currentLeg.turn, 'ben');
    assert.equal(r.match.pointsScoredA, 150);
    assert.equal(r.match.dartsThrownA, 6);
    assert.equal(r.match.currentLeg.visits.at(-1).bust, true);
  });

  test('Single-Out-Spieler darf auf Rest 1 stellen', () => {
    let m = liveMatch({ startScore: 170, legsPerMatch: 1 }, 'ben');
    const r = enterVisit(m, 169, players);
    assert.equal(r.result, 'ok');
    assert.equal(r.match.currentLeg.remainingB, 1);
  });

  test('Überwerfen (sum > rest) ist Bust', () => {
    const m = liveMatch({ startScore: 170, legsPerMatch: 1 });
    const r = enterVisit(m, 171, players);
    assert.equal(r.result, 'bust');
    assert.equal(r.match.currentLeg.remainingA, 170);
  });
});

describe('tournament — Finish-Abfrage, Legs und Match-Ende', () => {
  const config = { startScore: 170, legsPerMatch: 3 };

  test('Finish setzt pendingFinish; weitere Aufnahmen sind gesperrt', () => {
    const r = enterVisit(liveMatch(config), 170, players);
    assert.equal(r.result, 'finish');
    assert.deepEqual(r.match.currentLeg.pendingFinish, {
      playerId: 'anna',
      sum: 170,
      remainingBefore: 170,
    });
    assert.equal(r.match.currentLeg.remainingA, 170, 'Rest erst nach Bestätigung 0');
    assert.equal(r.match.legsWonA, 0);
    assert.throws(() => enterVisit(r.match, 60, players), EngineError);
  });

  test('confirmCheckout validiert dartsUsed 1–3 und braucht offenen Finish', () => {
    const m = liveMatch(config);
    assert.throws(() => confirmCheckout(m, 3, config), EngineError);
    const pending = enterVisit(m, 170, players).match;
    for (const d of [0, 4, 2.5, '3']) {
      assert.throws(() => confirmCheckout(pending, d, config), EngineError);
    }
  });

  test('confirmCheckout: Leg gewonnen, neues Leg mit wechselndem Anwurf', () => {
    let m = liveMatch(config);
    m = visits(m, [100]); // Anna 70
    m = visits(m, [60]); // Ben 110
    m = finish(m, 70, 2, config); // Anna checkt 70 mit 2 Darts
    assert.equal(m.legsWonA, 1);
    assert.equal(m.status, 'live');
    assert.equal(m.legs.length, 1);
    assert.equal(m.legs[0].winnerId, 'anna');
    assert.equal(m.legs[0].visits.length, 3);
    assert.equal(m.currentLeg.legIndex, 1);
    assert.equal(m.currentLeg.starterId, 'ben');
    assert.equal(m.currentLeg.turn, 'ben');
    assert.equal(m.currentLeg.remainingA, 170);
    assert.equal(m.currentLeg.remainingB, 170);
    assert.equal(m.pointsScoredA, 170);
    assert.equal(m.dartsThrownA, 5);
  });

  test('Anwurf wechselt strikt pro Leg, unabhängig vom Leg-Gewinner', () => {
    const cfg = { startScore: 170, legsPerMatch: 5 };
    let m = liveMatch(cfg); // Anna wirft Leg 0 an
    m = finish(m, 170, 3, cfg); // Leg 0: Anna gewinnt
    assert.equal(m.currentLeg.starterId, 'ben');
    m = visits(m, [0]); // Ben 0 Punkte
    m = finish(m, 170, 3, cfg); // Leg 1: Anna gewinnt wieder
    assert.equal(m.currentLeg.starterId, 'anna');
    m = finish(m, 170, 3, cfg); // Leg 2: Anna
    assert.equal(m.currentLeg.starterId, 'ben');
    assert.equal(legStarter(m, 3), 'ben');
    assert.equal(legStarter(m, 4), 'anna');
  });

  test('Match wird immer komplett ausgespielt und endet nach legsPerMatch Legs', () => {
    let m = liveMatch(config);
    m = finish(m, 170, 3, config); // 1:0
    m = visits(m, [0]);
    m = finish(m, 170, 3, config); // 2:0 — rechnerisch entschieden, läuft weiter
    assert.equal(m.status, 'live');
    m = finish(m, 170, 3, config); // 3:0
    assert.equal(m.status, 'finished');
    assert.equal(m.currentLeg, null);
    assert.equal(m.legsWonA, 3);
    assert.equal(matchResult(m), 'A');
    assert.throws(() => enterVisit(m, 60, players), EngineError);
  });

  test('gerades legsPerMatch: Remis möglich', () => {
    const cfg = { startScore: 170, legsPerMatch: 2 };
    let m = liveMatch(cfg);
    m = finish(m, 170, 3, cfg); // Anna 1:0, Ben wirft Leg 1 an
    m = finish(m, 170, 3, cfg); // Ben 1:1
    assert.equal(m.status, 'finished');
    assert.equal(matchResult(m), 'draw');
  });

  test('matchResult ist null für nicht beendete Matches', () => {
    assert.equal(matchResult(liveMatch(config)), null);
  });
});

describe('tournament — Average über das Match (Spec 6.4)', () => {
  test('501, Leg in 15 Darts ausgecheckt → 100.2 (Pflicht)', () => {
    const config = { startScore: 501, legsPerMatch: 2 };
    let m = liveMatch(config);
    // Anna: 4 × 100 (12 Darts), dann 101 mit 3 Darts gecheckt = 15 Darts
    for (let i = 0; i < 4; i++) m = visits(m, [100, 45]);
    m = finish(m, 101, 3, config);
    assert.equal(m.pointsScoredA, 501);
    assert.equal(m.dartsThrownA, 15);
    assert.equal(matchAverages(m).A, 100.2);
    assert.equal(matchAverages(m).B, 45);
  });

  test('Bust zählt 3 Darts, 0 Punkte', () => {
    const config = { startScore: 170, legsPerMatch: 1 };
    let m = liveMatch(config, 'ben');
    m = visits(m, [100, 0, 171]); // Ben 100, Anna 0, Ben Bust
    assert.equal(m.pointsScoredB, 100);
    assert.equal(m.dartsThrownB, 6);
    assert.equal(matchAverages(m).B, 50);
  });

  test('Average ohne Würfe = 0', () => {
    assert.deepEqual(matchAverages(liveMatch({ startScore: 501, legsPerMatch: 1 })), { A: 0, B: 0 });
  });
});

describe('tournament — UNDO (Pflicht)', () => {
  const config = { startScore: 170, legsPerMatch: 2 };

  test('nimmt die letzte Aufnahme zurück (Rest, Wurf, Average)', () => {
    const before = visits(liveMatch(config), [60]);
    const after = visits(before, [100]);
    const r = undo(after);
    assert.equal(r.undone, 'visit');
    assert.deepEqual(r.match, before);
  });

  test('nimmt eine Bust-Aufnahme zurück', () => {
    const before = visits(liveMatch(config), [60]);
    const busted = visits(before, [171]);
    assert.deepEqual(undo(busted).match, before);
  });

  test('bricht einen offenen Finish ab (Darts-Abfrage)', () => {
    const before = visits(liveMatch(config), [100, 0]);
    const pending = enterVisit(before, 70, players).match;
    const r = undo(pending);
    assert.equal(r.undone, 'pendingFinish');
    assert.deepEqual(r.match, before);
  });

  test('im gerade begonnenen Leg: nimmt Finish und Leg-Wechsel zurück', () => {
    const before = visits(liveMatch(config), [100, 20]); // Anna 70, Ben 150
    const afterLeg = finish(before, 70, 2, config);
    assert.equal(afterLeg.currentLeg.legIndex, 1);
    const r = undo(afterLeg);
    assert.equal(r.undone, 'legFinish');
    assert.deepEqual(r.match, before);
  });

  test('nach Match-Ende: öffnet das Match wieder', () => {
    let m = liveMatch(config);
    m = finish(m, 170, 3, config);
    const before = visits(m, [50, 0]); // Leg 1: Ben 120, Anna 170 → Ben am Wurf
    const done = finish(before, 120, 3, config);
    assert.equal(done.status, 'finished');
    const r = undo(done);
    assert.equal(r.undone, 'legFinish');
    assert.deepEqual(r.match, before);
    assert.equal(r.match.status, 'live');
  });

  test('mehrfaches UNDO läuft bis zum Match-Start zurück', () => {
    const start = liveMatch(config);
    let m = visits(start, [100, 20]);
    m = finish(m, 70, 2, config);
    m = visits(m, [45, 60]);
    while (true) {
      try {
        m = undo(m).match;
      } catch (err) {
        assert.ok(err instanceof EngineError);
        break;
      }
    }
    assert.deepEqual(m, start);
  });

  test('UNDO ohne Aufnahmen oder bei pending-Match → EngineError', () => {
    assert.throws(() => undo(liveMatch(config)), EngineError);
    assert.throws(() => undo(createMatch('m1', 'anna', 'ben')), EngineError);
  });
});

describe('tournamentPhase — Turnierende', () => {
  const m = (status) => ({ status });

  test('alle Partien beendet → finished, sonst running', () => {
    assert.equal(tournamentPhase('running', [m('finished'), m('finished')]), 'finished');
    assert.equal(tournamentPhase('running', [m('finished'), m('live')]), 'running');
    assert.equal(tournamentPhase('running', [m('pending')]), 'running');
  });

  test('UNDO öffnet eine Partie wieder → zurück auf running', () => {
    assert.equal(tournamentPhase('finished', [m('finished'), m('live')]), 'running');
  });

  test('Setup bleibt Setup; ohne Partien kein Turnierende', () => {
    assert.equal(tournamentPhase('setup', []), 'setup');
    assert.equal(tournamentPhase('running', []), 'running');
  });
});
