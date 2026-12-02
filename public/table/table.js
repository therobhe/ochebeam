/*
 * /table — read-only standalone view: standings (pos., player, legs = leg difference,
 * points) and an overview of all matches as on the control panel.
 * Renders nothing but the received STATE; never sends anything.
 */
(function () {
  'use strict';
  var R = window.DartsRender;
  var $ = function (id) { return document.getElementById(id); };

  var table = $('table');
  var tableBox = table.parentNode; // .tbl
  var tableArea = $('tableArea');
  var standingsBody = $('standingsBody');
  var matchArea = $('matchArea');
  var matchList = $('matchList');
  var wrap = $('wrap');
  var wait = $('wait');
  var info = $('info');

  var MAX_TABLE_VH = 4.6;
  var MAX_MATCH_VH = 3;
  var MAX_MATCH_COLS = 4;
  // Phone/portrait: fixed sizes from the CSS, the page scrolls (see @media in index.html)
  var narrow = window.matchMedia('(max-width:700px),(orientation:portrait)');

  var lastState = null;
  var matchKey = null;

  /**
   * Set the largest font size (in vh, at most max) at which `content` fits the height
   * of `area` — measured, not estimated. Returns the chosen size.
   */
  function fitFont(area, content, target, prop, max) {
    var available = area.clientHeight;
    var size = max;
    for (var i = 0; i < 5; i++) {
      target.style.setProperty(prop, size.toFixed(2) + 'vh');
      var height = content.offsetHeight;
      if (height <= available || available <= 0) break;
      size *= (available / height) * 0.98;
    }
    return size;
  }

  function fitTable() {
    if (narrow.matches) {
      table.style.removeProperty('--fs');
      return;
    }
    fitFont(tableArea, tableBox, table, '--fs', MAX_TABLE_VH);
  }

  function namesTruncated() {
    var names = matchList.querySelectorAll('.mn');
    for (var i = 0; i < names.length; i++) {
      if (names[i].scrollWidth > names[i].clientWidth + 1) return true;
    }
    return false;
  }

  /**
   * Choose the column count (rounds flow into --cols columns) and font size of the
   * match overview: the largest font at which everything fits without scrolling and
   * no name is cut off; on a tie, fewer columns.
   */
  function fitMatches() {
    if (narrow.matches) {
      matchList.style.removeProperty('--ms');
      matchList.style.removeProperty('--cols');
      return;
    }
    var best = null;
    for (var cols = 1; cols <= MAX_MATCH_COLS; cols++) {
      matchList.style.setProperty('--cols', cols);
      var size = fitFont(matchArea, matchList, matchList, '--ms', MAX_MATCH_VH);
      var score = namesTruncated() ? size - 100 : size;
      if (!best || score > best.score + 0.01) best = { cols: cols, size: size, score: score };
    }
    matchList.style.setProperty('--cols', best.cols);
    matchList.style.setProperty('--ms', best.size.toFixed(2) + 'vh');
  }

  function render(state) {
    lastState = state;
    R.setText($('tournamentName'), R.tournamentName(state));
    R.setTitle(state, 'Standings');

    var running = state.phase !== 'setup'; // running or finished

    // Only after the tournament starts: before that there are no pairings or results.
    wait.hidden = running && state.standings.length > 0;
    wrap.hidden = !wait.hidden;

    if (running) {
      var finished = state.matches.filter(function (m) { return m.status === 'finished'; }).length;
      R.setText(info, finished + ' / ' + state.matches.length + ' matches played');
    } else {
      R.setText(info, '');
    }
    if (wrap.hidden) {
      matchKey = null;
      return;
    }

    R.renderStandingsRows(standingsBody, state.standings);
    fitTable();

    // Rebuild the matches only when something there changes (not on every visit)
    var key = JSON.stringify([
      state.activeMatchId,
      state.matches.map(function (m) { return [m.id, m.status, m.legsWonA, m.legsWonB]; }),
      state.players.map(function (p) { return p.name; }),
    ]);
    if (key !== matchKey) {
      matchKey = key;
      R.renderMatchList(matchList, state, { dividers: true }); // rounds with heading + <hr>
      fitMatches();
    }
  }

  function refit() {
    if (!lastState || wrap.hidden) return;
    fitTable();
    fitMatches();
  }

  window.addEventListener('resize', refit);
  // Web fonts (Anton, Hanken Grotesk) load asynchronously and change the measurements → refit afterwards
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(refit);

  window.DartsWS.connect({ role: 'display', onState: render });
})();
