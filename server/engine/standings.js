/**
 * Standings (spec 6.6): win 2 / draw 1 / loss 0.
 * Sort order: points desc → legDiff desc → name asc.
 * Only matches with status === 'finished' count.
 *
 * Addition: `average` = tournament 3-dart average (spec 6.4) over ALL visits the player
 * has thrown so far, including the match in progress — null until they have thrown
 * their first dart. It does not affect the sort order.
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
    // internal, for the average; not part of the row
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

    // Average: every visit, including the match in progress
    if (rowA) {
      rowA._pointsScored += match.pointsScoredA || 0;
      rowA._dartsThrown += match.dartsThrownA || 0;
    }
    if (rowB) {
      rowB._pointsScored += match.pointsScoredB || 0;
      rowB._dartsThrown += match.dartsThrownB || 0;
    }

    // Points and legs: finished matches only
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
      a.name.localeCompare(b.name, 'en') ||
      a.playerId.localeCompare(b.playerId),
  );
}
