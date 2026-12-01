/**
 * Tabelle (Spec 6.6): Sieg 2 / Remis 1 / Niederlage 0.
 * Sortierung: points desc → legDiff desc → name asc.
 * Nur Matches mit status === 'finished' zählen.
 */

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
    if (match.status !== 'finished') continue;
    const rowA = rows.get(match.playerAId);
    const rowB = rows.get(match.playerBId);
    if (rowA) record(rowA, match.legsWonA, match.legsWonB);
    if (rowB) record(rowB, match.legsWonB, match.legsWonA);
  }

  const result = [...rows.values()];
  for (const row of result) row.legDiff = row.legsFor - row.legsAgainst;

  return result.sort(
    (a, b) =>
      b.points - a.points ||
      b.legDiff - a.legDiff ||
      a.name.localeCompare(b.name, 'de') ||
      a.playerId.localeCompare(b.playerId),
  );
}
