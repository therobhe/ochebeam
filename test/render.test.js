import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// public/shared/render.js ist ein Browser-Skript (hängt sich an window) — in einer Sandbox laden.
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
  test('liefert Platz, Spieler, Spiele, AVG, legDiff und Punkte in Tabellen-Reihenfolge', () => {
    const input = [row('c', 3, 4, 61.25, 2), row('a', 3, 2, null, 2), row('b', 0, -6, 40, 1)];
    assert.deepEqual(JSON.parse(JSON.stringify(places(input))), [
      { place: 1, playerId: 'c', name: 'C', played: 2, average: 61.25, legDiff: 4, points: 3 },
      { place: 2, playerId: 'a', name: 'A', played: 2, average: null, legDiff: 2, points: 3 },
      { place: 3, playerId: 'b', name: 'B', played: 1, average: 40, legDiff: -6, points: 0 },
    ]);
  });

  test('gleiche Punkte und gleiche legDiff teilen sich den Platz', () => {
    const result = places([row('a', 2, 1), row('b', 2, 1), row('c', 2, 0), row('d', 0, -2), row('e', 0, -2)]);
    assert.deepEqual(
      Array.from(result, (r) => r.place),
      [1, 1, 3, 4, 4],
    );
  });
});

describe('render.formatLegDiff', () => {
  test('Vorzeichen mit echtem Minuszeichen', () => {
    assert.equal(formatLegDiff(4), '+4');
    assert.equal(formatLegDiff(-2), '−2');
    assert.equal(formatLegDiff(0), '0');
  });
});

describe('render.dartLabel', () => {
  const { dartLabel } = sandbox.window.DartsRender;

  test('D25 wird als „Bull" angezeigt', () => {
    assert.equal(dartLabel('D25'), 'Bull');
  });

  test('alle anderen Felder bleiben in der Notation', () => {
    for (const notation of ['T20', 'D20', 'S20', 'S25', 'D1', 'S1']) {
      assert.equal(dartLabel(notation), notation);
    }
  });
});
