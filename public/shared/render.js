/*
 * Render helpers: they read nothing but the received STATE (binding map, spec 15).
 * Nothing the server provides is calculated here: averages and checkouts arrive
 * with the STATE as match.averageA/B and currentLeg.checkoutA/B.
 *
 * Classic ES2015 script (not a module) for older TV browsers.
 */
(function (global) {
  'use strict';

  function findById(list, id) {
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  var DEFAULT_TOURNAMENT_NAME = 'Darts Championship';

  /** Tournament name from the setup (config.name), default "Darts Championship". */
  function tournamentName(state) {
    return (state.config && state.config.name) || DEFAULT_TOURNAMENT_NAME;
  }

  /** Browser tab title: "<tournament name> — <page>". */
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
   * Everything a page shows for one player ('A' | 'B') of the match.
   * rest: leg in progress → remainingA/B; not started yet → startScore; finished → null.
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
      // threw first in the current leg — changes only with the next leg, not with every turn
      startedLeg: !!leg && match.status === 'live' && leg.starterId === id,
    };
  }

  /** Average with one decimal place (spec 6.4). */
  function formatAverage(value) {
    return (value || 0).toFixed(1);
  }

  /** Short score info: "Leg 3 of 10", "10 legs" or "Final score". */
  function legInfo(state, match) {
    var legs = state.config.legsPerMatch;
    if (match.status === 'finished') return 'Final score';
    if (match.currentLeg) return 'Leg ' + (match.currentLeg.legIndex + 1) + ' of ' + legs;
    return legs + (legs === 1 ? ' leg' : ' legs');
  }

  /**
   * standings → [{ place, playerId, name, played, average, legDiff, points }] in standings order.
   * Same points + same legDiff = same place (e.g. 1, 1, 3).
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

  /** Leg difference with sign: "+4", "−2" (a real minus sign), "0". */
  function formatLegDiff(diff) {
    if (diff > 0) return '+' + diff;
    if (diff < 0) return '−' + Math.abs(diff);
    return '0';
  }

  var STATUS_LABEL = { pending: 'open', live: 'live', finished: 'done' };

  /** Group matches by match.round, in round order: [{ round, matches }]. */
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
   * Render an overview of all matches, grouped by round, into a <ul class="matches"> —
   * shared by /control and /table:
   *
   *   <li class="round"> <div class="round-title">Round 1</div>
   *     <ul class="round-matches"> <li class="m [live] [sel]" data-id> … </ul>
   *     [<hr class="round-sep">]          ← only with options.dividers, not after the last round
   *   </li>
   *
   * options.focusable: matches reachable by keyboard (/control, clickable).
   * live = red edge, sel = the match currently on the displays.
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
      title.textContent = 'Round ' + group.round;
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
   * Render standings rows (pos., player, played = finished matches, AVG = tournament
   * average, legs = leg difference, points) into a <tbody>
   * — shared by /control and /table. Style: .standings in styles.css.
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
   * Champion line as text pieces [text, bold], e.g. "3 points from 1 win and 1 draw"
   * (numbers in bold).
   */
  function championSummary(row) {
    var parts = [[String(row.points), true], [row.points === 1 ? ' point' : ' points', false]];
    var reasons = [];
    if (row.wins > 0) reasons.push([String(row.wins), row.wins === 1 ? ' win' : ' wins']);
    if (row.draws > 0) reasons.push([String(row.draws), row.draws === 1 ? ' draw' : ' draws']);
    reasons.forEach(function (reason, i) {
      parts[parts.length - 1][0] += i === 0 ? ' from ' : ' and ';
      parts.push([reason[0], true], [reason[1], false]);
    });
    return parts;
  }

  /**
   * Final results (/results): champion = standings[0], table = all standings in
   * order, places shared on a tie as everywhere else (places).
   * → { champion: { name, summary } | null,
   *     rows: [{ place, name, played, record: 'W-D-L', legs: 'for:against', legDiff: '+4', points, first }] }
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
        legDiff: formatLegDiff(row.legDiff),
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

  /** Set textContent only when it changes (no needless repaints on TVs). */
  function setText(node, text) {
    var value = text === null || text === undefined ? '' : String(text);
    if (node.textContent !== value) node.textContent = value;
  }

  /** Render checkout darts as child elements; hide the node without a checkout. */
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
   * Display name of a segment in the checkout suggestion. The engine keeps the
   * canonical notation (spec 5, e.g. "D25"); the display uses what players say at the board.
   */
  var DART_LABELS = { D25: 'Bull' };

  function dartLabel(notation) {
    return DART_LABELS[notation] || notation;
  }

  /**
   * Detects a 180 just entered in the active match by comparing each new STATE
   * with the previous one. check(state) returns the thrower's playerId or null.
   *
   * - Triggers on: exactly one new, non-bust visit of 180 in the same leg,
   *   or a new finish with 180 (pendingFinish, e.g. single-out from 180).
   * - Does not trigger on the first STATE (page load, after reset() on reconnect),
   *   on a match or leg change, or on UNDO.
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
