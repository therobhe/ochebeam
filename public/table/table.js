/*
 * /table — read-only Standalone-Ansicht: Tabelle (Pos., Spieler, Legs = Leg-Differenz,
 * Punkte) und Übersicht aller Spiele wie im Steuerpult.
 * Rendert ausschließlich den empfangenen STATE; sendet nie etwas.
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
  // Handy/Hochformat: feste Größen aus dem CSS, Seite scrollt (siehe @media in index.html)
  var narrow = window.matchMedia('(max-width:700px),(orientation:portrait)');

  var lastState = null;
  var matchKey = null;

  /**
   * Größte Schrift (in vh, höchstens max) setzen, bei der `content` in die Höhe
   * von `area` passt — gemessen statt geschätzt. Liefert die gewählte Größe.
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
   * Spaltenzahl (Runden fließen in --cols Spalten) und Schrift der Spiele-Übersicht
   * wählen: die größte Schrift, bei der alles ohne Scrollen passt und kein Name
   * abgeschnitten wird; bei Gleichstand weniger Spalten.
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
    R.setTitle(state, 'Tabelle');

    var running = state.phase !== 'setup'; // läuft oder beendet

    // Erst nach Turnierstart: vorher gibt es weder Paarungen noch Ergebnisse.
    wait.hidden = running && state.standings.length > 0;
    wrap.hidden = !wait.hidden;

    if (running) {
      var finished = state.matches.filter(function (m) { return m.status === 'finished'; }).length;
      R.setText(info, finished + ' / ' + state.matches.length + ' Partien gespielt');
    } else {
      R.setText(info, '');
    }
    if (wrap.hidden) {
      matchKey = null;
      return;
    }

    R.renderStandingsRows(standingsBody, state.standings);
    fitTable();

    // Spiele nur neu aufbauen, wenn sich dort etwas ändert (nicht bei jeder Aufnahme)
    var key = JSON.stringify([
      state.activeMatchId,
      state.matches.map(function (m) { return [m.id, m.status, m.legsWonA, m.legsWonB]; }),
      state.players.map(function (p) { return p.name; }),
    ]);
    if (key !== matchKey) {
      matchKey = key;
      R.renderMatchList(matchList, state, { dividers: true }); // Runden mit Überschrift + <hr>
      fitMatches();
    }
  }

  function refit() {
    if (!lastState || wrap.hidden) return;
    fitTable();
    fitMatches();
  }

  window.addEventListener('resize', refit);
  // Webfonts (Anton, Hanken Grotesk) laden asynchron und ändern die Maße → danach neu einpassen
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(refit);

  window.DartsWS.connect({ role: 'display', onState: render });
})();
