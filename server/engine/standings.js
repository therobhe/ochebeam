/**
 * Tabelle (Spec 6.6): Sieg 2 / Remis 1 / Niederlage 0.
 * Sortierung: points desc → legDiff desc → name asc.
 * Nur Matches mit status === 'finished' zählen.
 *
 * Ergänzung: `average` = Turnier-3-Dart-Average (Spec 6.4) über ALLE bisher geworfenen
 * Aufnahmen des Spielers, inklusive der laufenden Partie — null, solange er noch
 * keinen Dart geworfen hat. Fließt nicht in die Sortierung ein.
 */
import { average } from './x01.js';

export const POINTS = Object.freeze({ win: 2, draw: 1, loss: 0 });

function emptyRow(player) {
  return {
    playerId: player.id,
    name: player.name,
    played: 0,
    wins: 0,
    draws: 0,
    losses: 0,
    legsFor: 0,
    legsAgainst: 0,
    legDiff: 0,
    points: 0,
    average: null,
    // intern für den Average, nicht Teil der Zeile
    _pointsScored: 0,
    _dartsThrown: 0,
  };
}

function record(row, legsFor, legsAgainst) {
  row.played += 1;
  row.legsFor += legsFor;
  row.legsAgainst += legsAgainst;
  if (legsFor > legsAgainst) {
    row.wins += 1;
    row.points += POINTS.win;
  } else if (legsFor === legsAgainst) {
    row.draws += 1;
    row.points += POINTS.draw;
  } else {
    row.losses += 1;
    row.points += POINTS.loss;
  }
}

export function compute(players, matches) {
  const rows = new Map(players.map((p) => [p.id, emptyRow(p)]));

  for (const match of matches) {
    const rowA = rows.get(match.playerAId);
    const rowB = rows.get(match.playerBId);

    // Average: alle Aufnahmen, auch aus der laufenden Partie
    if (rowA) {
      rowA._pointsScored += match.pointsScoredA || 0;
      rowA._dartsThrown += match.dartsThrownA || 0;
    }
    if (rowB) {
      rowB._pointsScored += match.pointsScoredB || 0;
      rowB._dartsThrown += match.dartsThrownB || 0;
    }

    // Punkte und Legs: nur beendete Partien
    if (match.status !== 'finished') continue;
    if (rowA) record(rowA, match.legsWonA, match.legsWonB);
    if (rowB) record(rowB, match.legsWonB, match.legsWonA);
  }

  const result = [...rows.values()].map(({ _pointsScored, _dartsThrown, ...row }) => ({
    ...row,
    legDiff: row.legsFor - row.legsAgainst,
    average: _dartsThrown > 0 ? average(_pointsScored, _dartsThrown) : null,
  }));

  return result.sort(
    (a, b) =>
      b.points - a.points ||
      b.legDiff - a.legDiff ||
      a.name.localeCompare(b.name, 'de') ||
      a.playerId.localeCompare(b.playerId),
  );
}
