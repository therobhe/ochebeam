/*
 * /livescore — read-only live score of the active match (spec 9.2).
 * Renders nothing but the received STATE; never sends anything.
 */
(function () {
  'use strict';
  var R = window.DartsRender;

  var board = document.getElementById('board');
  var wait = document.getElementById('wait');
  var info = document.getElementById('info');

  function bindSide(id) {
    var root = document.getElementById(id);
    return {
      root: root,
      starter: root.querySelector('.starter'),
      name: root.querySelector('.name'),
      score: root.querySelector('.score'),
      legs: root.querySelector('.legs'),
      avg: root.querySelector('.avg'),
      co: root.querySelector('.co'),
    };
  }

  var sides = { A: bindSide('sideA'), B: bindSide('sideB') };
  var detect180 = R.create180Detector();

  function render(state) {
    R.setText(document.getElementById('tournamentName'), R.tournamentName(state));
    R.setTitle(state, 'Live Score');
    window.DartsEffects.showResults(state.phase === 'finished');

    var thrower = detect180.check(state);
    if (thrower) window.DartsEffects.show180(R.playerName(state, thrower));

    var match = R.activeMatch(state);
    var config = state.config;

    if (!match) {
      R.setText(info, config.startScore + ', ' + config.legsPerMatch + (config.legsPerMatch === 1 ? ' leg' : ' legs'));
      board.hidden = true;
      wait.hidden = false;
      return;
    }

    R.setText(info, config.startScore + ' · ' + R.legInfo(state, match));
    board.hidden = false;
    wait.hidden = true;

    ['A', 'B'].forEach(function (side) {
      var view = R.sideView(state, match, side);
      var el = sides[side];
      el.root.classList.toggle('active', view.atThrow);
      el.starter.hidden = !view.startedLeg; // dot = threw first in this leg; green strip = at the throw
      R.setText(el.name, view.name);
      // After the match there is no remaining score — show the legs won in big type instead.
      R.setText(el.score, view.rest !== null ? view.rest : view.legs);
      R.setText(el.legs, view.legs);
      R.setText(el.avg, R.formatAverage(view.average));
      R.renderCheckout(el.co, view.checkout, 'span');
    });
  }

  window.DartsWS.connect({
    role: 'display',
    onState: render,
    onStatus: function (status) {
      // After a (re)connect, don't celebrate old 180s again
      if (status === 'open') detect180.reset();
    },
  });
})();
