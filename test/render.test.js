import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// public/shared/render.js is a browser script (attaches itself to window) — load it in a sandbox.
const sandbox = { window: {} };
vm.runInNewContext(fs.readFileSync(new URL('../public/shared/render.js', import.meta.url), 'utf8'), sandbox);
const { places, formatLegDiff } = sandbox.window.DartsRender;

const row = (playerId, points, legDiff, average = null, played = 0) => ({
  playerId,
  name: playerId.toUpperCase(),
  played,
  points,
  legDiff,
  average,
});

describe('render.places', () => {
  test('returns place, player, played, AVG, legDiff and points in standings order', () => {
    const input = [row('c', 3, 4, 61.25, 2), row('a', 3, 2, null, 2), row('b', 0, -6, 40, 1)];
    assert.deepEqual(JSON.parse(JSON.stringify(places(input))), [
      { place: 1, playerId: 'c', name: 'C', played: 2, average: 61.25, legDiff: 4, points: 3 },
      { place: 2, playerId: 'a', name: 'A', played: 2, average: null, legDiff: 2, points: 3 },
      { place: 3, playerId: 'b', name: 'B', played: 1, average: 40, legDiff: -6, points: 0 },
    ]);
  });

  test('equal points and equal legDiff share the place', () => {
    const result = places([row('a', 2, 1), row('b', 2, 1), row('c', 2, 0), row('d', 0, -2), row('e', 0, -2)]);
    assert.deepEqual(
      Array.from(result, (r) => r.place),
      [1, 1, 3, 4, 4],
    );
  });
});

describe('render.formatLegDiff', () => {
  test('sign with a real minus sign', () => {
    assert.equal(formatLegDiff(4), '+4');
    assert.equal(formatLegDiff(-2), '−2');
    assert.equal(formatLegDiff(0), '0');
  });
});

describe('render.dartLabel', () => {
  const { dartLabel } = sandbox.window.DartsRender;

  test('D25 is displayed as "Bull"', () => {
    assert.equal(dartLabel('D25'), 'Bull');
  });

  test('all other segments keep their notation', () => {
    for (const notation of ['T20', 'D20', 'S20', 'S25', 'D1', 'S1']) {
      assert.equal(dartLabel(notation), notation);
    }
  });
});

describe('render.resultsView — final results', () => {
  const { resultsView } = sandbox.window.DartsRender;
  const plain = (value) => JSON.parse(JSON.stringify(value)); // sandbox objects → plain objects

  const standing = (name, s) => ({
    playerId: name.toLowerCase(),
    name,
    played: s.wins + s.draws + s.losses,
    legDiff: s.legsFor - s.legsAgainst,
    points: s.wins * 2 + s.draws,
    average: null,
    ...s,
  });

  // spec 13: C, A, B (A–B 6:4, A–C 5:5, B–C 3:7)
  const standings = [
    standing('Cem', { wins: 1, draws: 1, losses: 0, legsFor: 12, legsAgainst: 8 }),
    standing('Anna', { wins: 1, draws: 1, losses: 0, legsFor: 11, legsAgainst: 9 }),
    standing('Ben', { wins: 0, draws: 0, losses: 2, legsFor: 7, legsAgainst: 13 }),
  ];

  test('champion = standings[0], table with W-D-L record, legs for:against and leg difference', () => {
    const view = plain(resultsView({ standings }));
    assert.equal(view.champion.name, 'Cem');
    assert.deepEqual(view.rows, [
      { place: 1, name: 'Cem', played: 2, record: '1-1-0', legs: '12:8', legDiff: '+4', points: 3, first: true },
      { place: 2, name: 'Anna', played: 2, record: '1-1-0', legs: '11:9', legDiff: '+2', points: 3, first: false },
      { place: 3, name: 'Ben', played: 2, record: '0-0-2', legs: '7:13', legDiff: '−6', points: 0, first: false },
    ]);
  });

  test('champion line: numbers in bold, singular/plural correct', () => {
    const summary = (s) => plain(resultsView({ standings: [standing('X', s)] }).champion.summary);
    assert.deepEqual(summary({ wins: 1, draws: 1, losses: 0, legsFor: 0, legsAgainst: 0 }), [
      ['3', true], [' points from ', false], ['1', true], [' win and ', false], ['1', true], [' draw', false],
    ]);
    assert.deepEqual(summary({ wins: 2, draws: 0, losses: 1, legsFor: 0, legsAgainst: 0 }), [
      ['4', true], [' points from ', false], ['2', true], [' wins', false],
    ]);
    assert.deepEqual(summary({ wins: 0, draws: 1, losses: 1, legsFor: 0, legsAgainst: 0 }), [
      ['1', true], [' point from ', false], ['1', true], [' draw', false],
    ]);
    assert.deepEqual(summary({ wins: 1, draws: 2, losses: 0, legsFor: 0, legsAgainst: 0 }), [
      ['4', true], [' points from ', false], ['1', true], [' win and ', false], ['2', true], [' draws', false],
    ]);
  });

  test('no standings, no champion', () => {
    assert.deepEqual(plain(resultsView({ standings: [] })), { champion: null, rows: [] });
  });
});
