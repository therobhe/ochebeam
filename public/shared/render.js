/*
 * Render-Helfer: lesen ausschließlich den empfangenen STATE (Binding-Map, Spec 15).
 * Es wird nichts berechnet, was der Server liefert: Averages und Checkouts kommen
 * als match.averageA/B und currentLeg.checkoutA/B mit dem STATE.
 *
 * Klassisches ES2015-Skript (kein Modul) für ältere TV-Browser.
 */
(function (global) {
  'use strict';

  function findById(list, id) {
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  var DEFAULT_TOURNAMENT_NAME = 'Darts WM';

  /** Turniername aus dem Setup (config.name), Default „Darts WM". */
  function tournamentName(state) {
    return (state.config && state.config.name) || DEFAULT_TOURNAMENT_NAME;
  }

  /** Browser-Tab-Titel: „<Turniername> — <Seite>". */
  function setTitle(state, page) {
    var title = tournamentName(state) + ' — ' + page;
    if (document.title !== title) document.title = title;
  }

  function activeMatch(state) {
    return state.activeMatchId ? findById(state.matches, state.activeMatchId) : null;
  }

  function playerName(state, id) {
    var player = findById(state.players, id);
    return player ? player.name : '?';
  }

  /**
   * Alles, was eine Seite für einen Spieler ('A' | 'B') des Matches anzeigt.
   * rest: laufendes Leg → remainingA/B; noch nicht gestartet → startScore; beendet → null.
   */
  function sideView(state, match, side) {
    var isA = side === 'A';
    var id = isA ? match.playerAId : match.playerBId;
    var player = findById(state.players, id);
    var leg = match.currentLeg;
    var rest = null;
    if (leg) rest = isA ? leg.remainingA : leg.remainingB;
    else if (match.status === 'pending') rest = state.config.startScore;
    return {
      id: id,
      name: player ? player.name : '?',
      doubleOut: player ? player.doubleOut : false,
      rest: rest,
      legs: isA ? match.legsWonA : match.legsWonB,
      average: (isA ? match.averageA : match.averageB) || 0,
      checkout: leg ? (isA ? leg.checkoutA : leg.checkoutB) : null,
      atThrow: !!leg && match.status === 'live' && leg.turn === id,
    };
  }

  /** Average mit einer Nachkommastelle (Spec 6.4). */
  function formatAverage(value) {
    return (value || 0).toFixed(1);
  }

  /** Kurzinfo zum Spielstand: „Leg 3 von 10", „10 Legs" oder „Endstand". */
  function legInfo(state, match) {
    var legs = state.config.legsPerMatch;
    if (match.status === 'finished') return 'Endstand';
    if (match.currentLeg) return 'Leg ' + (match.currentLeg.legIndex + 1) + ' von ' + legs;
    return legs + ' Legs';
  }

  /**
   * standings → [{ place, playerId, name, played, average, legDiff, points }] in Tabellen-Reihenfolge.
   * Gleiche Punkte + gleiche legDiff = gleicher Platz (z. B. 1, 1, 3).
   */
  function places(standings) {
    var result = [];
    for (var i = 0; i < standings.length; i++) {
      var row = standings[i];
      var prev = standings[i - 1];
      var shared = prev && prev.points === row.points && prev.legDiff === row.legDiff;
      result.push({
        place: shared ? result[i - 1].place : i + 1,
        playerId: row.playerId,
        name: row.name,
        played: row.played || 0,
        average: row.average === undefined ? null : row.average,
        legDiff: row.legDiff,
        points: row.points,
      });
    }
    return result;
  }

  /** Leg-Differenz mit Vorzeichen: „+4", „−2" (echtes Minuszeichen), „0". */
  function formatLegDiff(diff) {
    if (diff > 0) return '+' + diff;
    if (diff < 0) return '−' + Math.abs(diff);
    return '0';
  }

  var STATUS_LABEL = { pending: 'offen', live: 'live', finished: 'fertig' };

  /** Partien nach match.round gruppieren, in der Reihenfolge der Runden: [{ round, matches }]. */
  function groupByRound(matches) {
    var groups = [];
    var byRound = {};
    matches.forEach(function (match) {
      var round = match.round || 1;
      if (!byRound[round]) {
        byRound[round] = { round: round, matches: [] };
        groups.push(byRound[round]);
      }
      byRound[round].matches.push(match);
    });
    return groups.sort(function (a, b) { return a.round - b.round; });
  }

  function matchItem(state, match, focusable) {
    var li = document.createElement('li');
    li.className = 'm';
    li.setAttribute('data-id', match.id);
    if (focusable) li.tabIndex = 0;
    if (match.status === 'live') li.classList.add('live');
    if (match.id === state.activeMatchId) li.classList.add('sel');

    var names = document.createElement('span');
    names.className = 'mn';
    names.textContent = playerName(state, match.playerAId) + ' – ' + playerName(state, match.playerBId);
    var status = document.createElement('span');
    status.className = 'st';
    status.textContent =
      STATUS_LABEL[match.status] + (match.status === 'pending' ? '' : ' ' + match.legsWonA + ':' + match.legsWonB);
    li.appendChild(names);
    li.appendChild(status);
    return li;
  }

  /**
   * Übersicht aller Partien, nach Runden gruppiert, in ein <ul class="matches"> rendern —
   * gemeinsam für /control und /table:
   *
   *   <li class="round"> <div class="round-title">Runde 1</div>
   *     <ul class="round-matches"> <li class="m [live] [sel]" data-id> … </ul>
   *     [<hr class="round-sep">]          ← nur mit options.dividers, nicht nach der letzten Runde
   *   </li>
   *
   * options.focusable: Partien per Tastatur erreichbar (/control, anklickbar).
   * live = rote Kante, sel = Partie, die gerade auf den Anzeigen läuft.
   */
  function renderMatchList(list, state, options) {
    options = options || {};
    list.textContent = '';
    var groups = groupByRound(state.matches);
    groups.forEach(function (group, index) {
      var round = document.createElement('li');
      round.className = 'round';

      var title = document.createElement('div');
      title.className = 'round-title';
      title.textContent = 'Runde ' + group.round;
      round.appendChild(title);

      var items = document.createElement('ul');
      items.className = 'round-matches';
      group.matches.forEach(function (match) {
        items.appendChild(matchItem(state, match, options.focusable));
      });
      round.appendChild(items);

      if (options.dividers && index < groups.length - 1) {
        var hr = document.createElement('hr');
        hr.className = 'round-sep';
        round.appendChild(hr);
      }
      list.appendChild(round);
    });
  }

  /**
   * Tabellenzeilen (Pos., Spieler, Spiele = beendete Partien, AVG = Turnier-Average,
   * Legs = Leg-Differenz, Punkte) in ein <tbody>
   * rendern — gemeinsam für /control und /table. Stil: .standings in styles.css.
   */
  function renderStandingsRows(tbody, standings) {
    tbody.textContent = '';
    places(standings).forEach(function (entry) {
      var tr = document.createElement('tr');
      [
        ['pos', entry.place],
        ['player', entry.name],
        ['num played', entry.played],
        ['num avg', entry.average === null ? '–' : formatAverage(entry.average)],
        ['num legs', formatLegDiff(entry.legDiff)],
        ['num pts', entry.points],
      ].forEach(function (cell) {
        var td = document.createElement('td');
        td.className = cell[0];
        td.textContent = cell[1];
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
  }

  /**
   * Champion-Zeile als Textstücke [text, fett], z. B. „3 Punkte aus 1 Sieg und 1 Remis"
   * (Zahlen fett). Nach „aus" steht der Dativ: 1 Sieg, 2 Siegen.
   */
  function championSummary(row) {
    var parts = [[String(row.points), true], [row.points === 1 ? ' Punkt' : ' Punkte', false]];
    var reasons = [];
    if (row.wins > 0) reasons.push([String(row.wins), row.wins === 1 ? ' Sieg' : ' Siegen']);
    if (row.draws > 0) reasons.push([String(row.draws), ' Remis']);
    reasons.forEach(function (reason, i) {
      parts[parts.length - 1][0] += i === 0 ? ' aus ' : ' und ';
      parts.push([reason[0], true], [reason[1], false]);
    });
    return parts;
  }

  /**
   * Endergebnis (/results): Champion = standings[0], Tabelle = alle standings in
   * Reihenfolge, Platz wie überall geteilt bei Gleichstand (places).
   * → { champion: { name, summary } | null,
   *     rows: [{ place, name, played, record: 'S-U-N', legs: 'für:gegen', points, first }] }
   */
  function resultsView(state) {
    var standings = state.standings || [];
    var placed = places(standings);
    var rows = standings.map(function (row, i) {
      return {
        place: placed[i].place,
        name: row.name,
        played: row.played,
        record: row.wins + '-' + row.draws + '-' + row.losses,
        legs: row.legsFor + ':' + row.legsAgainst,
        points: row.points,
        first: i === 0,
      };
    });
    var top = standings[0];
    return {
      champion: top ? { name: top.name, summary: championSummary(top) } : null,
      rows: rows,
    };
  }

  /** textContent nur bei Änderung setzen (kein unnötiges Repaint auf TVs). */
  function setText(node, text) {
    var value = text === null || text === undefined ? '' : String(text);
    if (node.textContent !== value) node.textContent = value;
  }

  /** Checkout-Darts als Kind-Elemente rendern; ohne Checkout ausblenden. */
  function renderCheckout(node, checkout, tagName) {
    var key = checkout ? checkout.join(' ') : '';
    node.hidden = !checkout;
    if (node.getAttribute('data-key') === key) return;
    node.setAttribute('data-key', key);
    node.textContent = '';
    if (!checkout) return;
    for (var i = 0; i < checkout.length; i++) {
      if (i > 0) node.appendChild(document.createTextNode(' '));
      var dart = document.createElement(tagName || 'span');
      dart.textContent = dartLabel(checkout[i]);
      node.appendChild(dart);
    }
  }

  /**
   * Anzeigename eines Felds im Checkout-Vorschlag. Die Engine bleibt bei der
   * kanonischen Notation (Spec 5, z. B. "D25"); angezeigt wird, wie man es am Board sagt.
   */
  var DART_LABELS = { D25: 'Bull' };

  function dartLabel(notation) {
    return DART_LABELS[notation] || notation;
  }

  /**
   * Erkennt eine gerade eingegebene 180 in der aktiven Partie, indem jeder neue
   * STATE mit dem vorigen verglichen wird. check(state) liefert die playerId des
   * Werfers oder null.
   *
   * - Auslöser: genau eine neue, nicht gebustete Aufnahme mit 180 im selben Leg,
   *   oder ein neuer Finish mit 180 (pendingFinish, z. B. Single-Out von 180).
   * - Kein Auslöser beim ersten STATE (Seitenaufruf, nach reset() bei Reconnect),
   *   bei Partie- oder Leg-Wechsel und bei UNDO.
   */
  function create180Detector() {
    var last = null;

    function snapshot(state) {
      var match = activeMatch(state);
      var leg = match ? match.currentLeg : null;
      if (!leg) return null;
      return {
        matchId: match.id,
        legIndex: leg.legIndex,
        visits: leg.visits.length,
        pending: !!leg.pendingFinish,
      };
    }

    return {
      check: function (state) {
        var prev = last;
        var next = snapshot(state);
        last = next;
        if (!prev || !next || prev.matchId !== next.matchId || prev.legIndex !== next.legIndex) return null;

        var leg = activeMatch(state).currentLeg;
        if (next.visits === prev.visits + 1) {
          var visit = leg.visits[leg.visits.length - 1];
          if (visit.sum === 180 && !visit.bust) return visit.playerId;
        }
        if (next.pending && !prev.pending && leg.pendingFinish.sum === 180) {
          return leg.pendingFinish.playerId;
        }
        return null;
      },
      reset: function () {
        last = null;
      },
    };
  }

  global.DartsRender = {
    create180Detector: create180Detector,
    tournamentName: tournamentName,
    setTitle: setTitle,
    activeMatch: activeMatch,
    playerName: playerName,
    sideView: sideView,
    formatAverage: formatAverage,
    legInfo: legInfo,
    places: places,
    formatLegDiff: formatLegDiff,
    renderStandingsRows: renderStandingsRows,
    resultsView: resultsView,
    renderMatchList: renderMatchList,
    groupByRound: groupByRound,
    setText: setText,
    renderCheckout: renderCheckout,
    dartLabel: dartLabel,
  };
})(window);
