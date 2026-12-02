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
  Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: `Player ${i + 1}`, doubleOut: false }));

const anna = { id: 'anna', name: 'Anna', doubleOut: true };
const ben = { id: 'ben', name: 'Ben', doubleOut: false };
const players = [anna, ben];

function liveMatch(config, starter = 'anna') {
  return startMatch(createMatch('m1', 'anna', 'ben'), starter, config);
}

/** Enter several visits one after another. */
function visits(match, sums) {
  for (const sum of sums) match = enterVisit(match, sum, players).match;
  return match;
}

/** The player to throw checks out with `sum` and confirms `darts`. */
function finish(match, sum, darts, config) {
  const r = enterVisit(match, sum, players);
  assert.equal(r.result, 'finish');
  return confirmCheckout(r.match, darts, config).match;
}

describe('tournament.roundRobin', () => {
  for (let n = 2; n <= 9; n++) {
    test(`${n} players → C(${n},2) = ${(n * (n - 1)) / 2} pairings, each exactly once`, () => {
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
      assert.equal(keys.size, pairs.length, 'no duplicate pairing');
      for (const c of count.values()) assert.equal(c, n - 1);
    });
  }

  for (let n = 2; n <= 9; n++) {
    const rounds = n % 2 === 0 ? n - 1 : n;
    test(`${n} players → ${rounds} rounds of ${Math.floor(n / 2)} matches, everyone at most once per round`, () => {
      const pairs = roundRobin(makePlayers(n));
      const byRound = new Map();
      let previous = 1;
      for (const p of pairs) {
        assert.ok(p.round >= previous, 'pairings are sorted by round');
        previous = p.round;
        if (!byRound.has(p.round)) byRound.set(p.round, []);
        byRound.get(p.round).push(p);
      }
      assert.deepEqual([...byRound.keys()], Array.from({ length: rounds }, (_, i) => i + 1));
      for (const [round, list] of byRound) {
        assert.equal(list.length, Math.floor(n / 2), `round ${round}`);
        const ids = list.flatMap((p) => [p.playerAId, p.playerBId]);
        assert.equal(new Set(ids).size, ids.length, `round ${round}: nobody twice`);
      }
    });
  }

  test('createMatches takes over the round', () => {
    const matches = createMatches(makePlayers(4));
    assert.deepEqual(
      matches.map((m) => m.round),
      [1, 1, 2, 2, 3, 3],
    );
  });

  test('fewer than 2 players → no pairings', () => {
    assert.deepEqual(roundRobin([]), []);
    assert.deepEqual(roundRobin(makePlayers(1)), []);
  });

  test('duplicate IDs are rejected', () => {
    assert.throws(() => roundRobin([anna, anna]), EngineError);
  });

  test('createMatches creates pending matches with IDs', () => {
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
  test('valid: 501/301/170 and legsPerMatch > 0', () => {
    for (const startScore of [501, 301, 170]) validateConfig({ startScore, legsPerMatch: 10 });
  });

  test('invalid', () => {
    assert.throws(() => validateConfig({ startScore: 401, legsPerMatch: 3 }), EngineError);
    assert.throws(() => validateConfig({ startScore: 501, legsPerMatch: 0 }), EngineError);
    assert.throws(() => validateConfig({ startScore: 501, legsPerMatch: 1.5 }), EngineError);
  });
});

describe('tournament — match start and visits', () => {
  const config = { startScore: 501, legsPerMatch: 3 };

  test('startMatch: live, leg 0, chosen first thrower', () => {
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

  test('startMatch: playerA throws first by default', () => {
    const m = startMatch(createMatch('m1', 'anna', 'ben'), undefined, config);
    assert.equal(m.currentLeg.turn, 'anna');
  });

  test('startMatch rejects an unknown player and a second start', () => {
    assert.throws(() => liveMatch(config, 'cem'), EngineError);
    assert.throws(() => startMatch(liveMatch(config), 'anna', config), EngineError);
  });

  test('visits switch the turn and reduce the remaining score', () => {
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

  test('functions are pure: the input match stays unchanged', () => {
    const before = liveMatch(config);
    const snapshot = structuredClone(before);
    enterVisit(before, 60, players);
    assert.deepEqual(before, snapshot);
  });

  test('invalid total → EngineError, no state change', () => {
    const m = liveMatch(config);
    for (const sum of [181, -1, 1.5, '60']) {
      assert.throws(() => enterVisit(m, sum, players), EngineError);
    }
  });

  test('bust: remaining score stays, opponent to throw, counts 3 darts / 0 points', () => {
    // bring Anna (double-out) down to 20, then 19 → 1 left → bust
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

  test('a single-out player may leave 1', () => {
    let m = liveMatch({ startScore: 170, legsPerMatch: 1 }, 'ben');
    const r = enterVisit(m, 169, players);
    assert.equal(r.result, 'ok');
    assert.equal(r.match.currentLeg.remainingB, 1);
  });

  test('scoring too much (sum > rest) is a bust', () => {
    const m = liveMatch({ startScore: 170, legsPerMatch: 1 });
    const r = enterVisit(m, 171, players);
    assert.equal(r.result, 'bust');
    assert.equal(r.match.currentLeg.remainingA, 170);
  });
});

describe('tournament — finish prompt, legs and match end', () => {
  const config = { startScore: 170, legsPerMatch: 3 };

  test('a finish sets pendingFinish; further visits are locked', () => {
    const r = enterVisit(liveMatch(config), 170, players);
    assert.equal(r.result, 'finish');
    assert.deepEqual(r.match.currentLeg.pendingFinish, {
      playerId: 'anna',
      sum: 170,
      remainingBefore: 170,
    });
    assert.equal(r.match.currentLeg.remainingA, 170, 'remaining score only becomes 0 after confirmation');
    assert.equal(r.match.legsWonA, 0);
    assert.throws(() => enterVisit(r.match, 60, players), EngineError);
  });

  test('confirmCheckout validates dartsUsed 1–3 and needs a pending finish', () => {
    const m = liveMatch(config);
    assert.throws(() => confirmCheckout(m, 3, config), EngineError);
    const pending = enterVisit(m, 170, players).match;
    for (const d of [0, 4, 2.5, '3']) {
      assert.throws(() => confirmCheckout(pending, d, config), EngineError);
    }
  });

  test('confirmCheckout: leg won, new leg with the other player throwing first', () => {
    let m = liveMatch(config);
    m = visits(m, [100]); // Anna 70
    m = visits(m, [60]); // Ben 110
    m = finish(m, 70, 2, config); // Anna checks out 70 with 2 darts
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

  test('the first throw alternates strictly per leg, regardless of the leg winner', () => {
    const cfg = { startScore: 170, legsPerMatch: 5 };
    let m = liveMatch(cfg); // Anna throws first in leg 0
    m = finish(m, 170, 3, cfg); // leg 0: Anna wins
    assert.equal(m.currentLeg.starterId, 'ben');
    m = visits(m, [0]); // Ben 0 points
    m = finish(m, 170, 3, cfg); // leg 1: Anna wins again
    assert.equal(m.currentLeg.starterId, 'anna');
    m = finish(m, 170, 3, cfg); // leg 2: Anna
    assert.equal(m.currentLeg.starterId, 'ben');
    assert.equal(legStarter(m, 3), 'ben');
    assert.equal(legStarter(m, 4), 'anna');
  });

  test('a match is always played in full and ends after legsPerMatch legs', () => {
    let m = liveMatch(config);
    m = finish(m, 170, 3, config); // 1:0
    m = visits(m, [0]);
    m = finish(m, 170, 3, config); // 2:0 — mathematically decided, keeps going
    assert.equal(m.status, 'live');
    m = finish(m, 170, 3, config); // 3:0
    assert.equal(m.status, 'finished');
    assert.equal(m.currentLeg, null);
    assert.equal(m.legsWonA, 3);
    assert.equal(matchResult(m), 'A');
    assert.throws(() => enterVisit(m, 60, players), EngineError);
  });

  test('even legsPerMatch: a draw is possible', () => {
    const cfg = { startScore: 170, legsPerMatch: 2 };
    let m = liveMatch(cfg);
    m = finish(m, 170, 3, cfg); // Anna 1:0, Ben throws first in leg 1
    m = finish(m, 170, 3, cfg); // Ben 1:1
    assert.equal(m.status, 'finished');
    assert.equal(matchResult(m), 'draw');
  });

  test('matchResult is null for unfinished matches', () => {
    assert.equal(matchResult(liveMatch(config)), null);
  });
});

describe('tournament — average over the match (spec 6.4)', () => {
  test('501, leg checked out in 15 darts → 100.2 (required)', () => {
    const config = { startScore: 501, legsPerMatch: 2 };
    let m = liveMatch(config);
    // Anna: 4 × 100 (12 darts), then 101 checked out with 3 darts = 15 darts
    for (let i = 0; i < 4; i++) m = visits(m, [100, 45]);
    m = finish(m, 101, 3, config);
    assert.equal(m.pointsScoredA, 501);
    assert.equal(m.dartsThrownA, 15);
    assert.equal(matchAverages(m).A, 100.2);
    assert.equal(matchAverages(m).B, 45);
  });

  test('a bust counts 3 darts, 0 points', () => {
    const config = { startScore: 170, legsPerMatch: 1 };
    let m = liveMatch(config, 'ben');
    m = visits(m, [100, 0, 171]); // Ben 100, Anna 0, Ben busts
    assert.equal(m.pointsScoredB, 100);
    assert.equal(m.dartsThrownB, 6);
    assert.equal(matchAverages(m).B, 50);
  });

  test('average without throws = 0', () => {
    assert.deepEqual(matchAverages(liveMatch({ startScore: 501, legsPerMatch: 1 })), { A: 0, B: 0 });
  });
});

describe('tournament — UNDO (required)', () => {
  const config = { startScore: 170, legsPerMatch: 2 };

  test('reverts the last visit (remaining score, turn, average)', () => {
    const before = visits(liveMatch(config), [60]);
    const after = visits(before, [100]);
    const r = undo(after);
    assert.equal(r.undone, 'visit');
    assert.deepEqual(r.match, before);
  });

  test('reverts a bust visit', () => {
    const before = visits(liveMatch(config), [60]);
    const busted = visits(before, [171]);
    assert.deepEqual(undo(busted).match, before);
  });

  test('cancels a pending finish (darts prompt)', () => {
    const before = visits(liveMatch(config), [100, 0]);
    const pending = enterVisit(before, 70, players).match;
    const r = undo(pending);
    assert.equal(r.undone, 'pendingFinish');
    assert.deepEqual(r.match, before);
  });

  test('in a leg that just started: reverts the finish and the leg change', () => {
    const before = visits(liveMatch(config), [100, 20]); // Anna 70, Ben 150
    const afterLeg = finish(before, 70, 2, config);
    assert.equal(afterLeg.currentLeg.legIndex, 1);
    const r = undo(afterLeg);
    assert.equal(r.undone, 'legFinish');
    assert.deepEqual(r.match, before);
  });

  test('after the match ends: reopens the match', () => {
    let m = liveMatch(config);
    m = finish(m, 170, 3, config);
    const before = visits(m, [50, 0]); // leg 1: Ben 120, Anna 170 → Ben to throw
    const done = finish(before, 120, 3, config);
    assert.equal(done.status, 'finished');
    const r = undo(done);
    assert.equal(r.undone, 'legFinish');
    assert.deepEqual(r.match, before);
    assert.equal(r.match.status, 'live');
  });

  test('repeated UNDO goes all the way back to the match start', () => {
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

  test('UNDO without visits or on a pending match → EngineError', () => {
    assert.throws(() => undo(liveMatch(config)), EngineError);
    assert.throws(() => undo(createMatch('m1', 'anna', 'ben')), EngineError);
  });
});

describe('tournamentPhase — tournament end', () => {
  const m = (status) => ({ status });

  test('all matches finished → finished, otherwise running', () => {
    assert.equal(tournamentPhase('running', [m('finished'), m('finished')]), 'finished');
    assert.equal(tournamentPhase('running', [m('finished'), m('live')]), 'running');
    assert.equal(tournamentPhase('running', [m('pending')]), 'running');
  });

  test('UNDO reopens a match → back to running', () => {
    assert.equal(tournamentPhase('finished', [m('finished'), m('live')]), 'running');
  });

  test('setup stays setup; no matches, no tournament end', () => {
    assert.equal(tournamentPhase('setup', []), 'setup');
    assert.equal(tournamentPhase('running', []), 'running');
  });
});
