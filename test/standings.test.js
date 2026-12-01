import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { compute } from '../server/engine/standings.js';

const players = [
  { id: 'a', name: 'A', doubleOut: false },
  { id: 'b', name: 'B', doubleOut: false },
  { id: 'c', name: 'C', doubleOut: true },
];

function finished(id, playerAId, playerBId, legsWonA, legsWonB) {
  return { id, playerAId, playerBId, status: 'finished', legsWonA, legsWonB };
}

describe('standings.compute — Pflicht-Testfall (Spec 13)', () => {
  const matches = [
    finished('m1', 'a', 'b', 6, 4), // A Sieg
    finished('m2', 'a', 'c', 5, 5), // Remis
    finished('m3', 'b', 'c', 3, 7), // C Sieg
  ];
  const table = compute(players, matches);
  const row = (id) => table.find((r) => r.playerId === id);

  test('Reihenfolge C, A, B', () => {
    assert.deepEqual(
      table.map((r) => r.name),
      ['C', 'A', 'B'],
    );
  });

  test('A: 1 Sieg, 1 Remis → 3 Punkte, legDiff +2', () => {
    assert.deepEqual(row('a'), {
      playerId: 'a',
      name: 'A',
      played: 2,
      wins: 1,
      draws: 1,
      losses: 0,
      legsFor: 11,
      legsAgainst: 9,
      legDiff: 2,
      points: 3,
    });
  });

  test('C: 1 Sieg, 1 Remis → 3 Punkte, legDiff +4', () => {
    const c = row('c');
    assert.equal(c.wins, 1);
    assert.equal(c.draws, 1);
    assert.equal(c.points, 3);
    assert.equal(c.legDiff, 4);
  });

  test('B: 2 Niederlagen → 0 Punkte', () => {
    const b = row('b');
    assert.equal(b.wins, 0);
    assert.equal(b.draws, 0);
    assert.equal(b.losses, 2);
    assert.equal(b.points, 0);
    assert.equal(b.legDiff, 7 - 13);
  });
});

describe('standings.compute — weitere Regeln', () => {
  test('nur finished-Matches zählen', () => {
    const table = compute(players, [
      finished('m1', 'a', 'b', 6, 4),
      { id: 'm2', playerAId: 'a', playerBId: 'c', status: 'live', legsWonA: 3, legsWonB: 0 },
      { id: 'm3', playerAId: 'b', playerBId: 'c', status: 'pending', legsWonA: 0, legsWonB: 0 },
    ]);
    const c = table.find((r) => r.playerId === 'c');
    assert.equal(c.played, 0);
    assert.equal(table.find((r) => r.playerId === 'a').played, 1);
  });

  test('Spieler ohne Spiele erscheinen mit Nullen; Gleichstand → Name aufsteigend', () => {
    const table = compute(
      [
        { id: 'z', name: 'Zoe', doubleOut: false },
        { id: 'b', name: 'Ben', doubleOut: false },
        { id: 'a', name: 'Änne', doubleOut: false },
      ],
      [],
    );
    assert.deepEqual(
      table.map((r) => r.name),
      ['Änne', 'Ben', 'Zoe'],
    );
    for (const r of table) {
      assert.equal(r.points, 0);
      assert.equal(r.legDiff, 0);
    }
  });

  test('Sieg 2 / Remis 1 / Niederlage 0', () => {
    const table = compute(players, [finished('m1', 'a', 'b', 2, 1), finished('m2', 'b', 'c', 2, 2)]);
    const pts = Object.fromEntries(table.map((r) => [r.playerId, r.points]));
    assert.deepEqual(pts, { a: 2, b: 1, c: 1 });
  });
});
