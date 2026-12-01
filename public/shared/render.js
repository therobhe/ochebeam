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

  /** standings → [{ place, name, points }]; gleiche Punkte + legDiff = gleicher Platz. */
  function places(standings) {
    var result = [];
    for (var i = 0; i < standings.length; i++) {
      var row = standings[i];
      var prev = standings[i - 1];
      var shared = prev && prev.points === row.points && prev.legDiff === row.legDiff;
      result.push({
        place: shared ? result[i - 1].place : i + 1,
        name: row.name,
        points: row.points,
      });
    }
    return result;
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
      dart.textContent = checkout[i];
      node.appendChild(dart);
    }
  }

  global.DartsRender = {
    activeMatch: activeMatch,
    playerName: playerName,
    sideView: sideView,
    formatAverage: formatAverage,
    legInfo: legInfo,
    places: places,
    setText: setText,
    renderCheckout: renderCheckout,
  };
})(window);
