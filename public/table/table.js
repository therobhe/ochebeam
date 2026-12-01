/*
 * /table — read-only Standalone-Tabelle (Pos., Spieler, Legs = Leg-Differenz, Punkte).
 * Rendert ausschließlich den empfangenen STATE; sendet nie etwas.
 */
(function () {
  'use strict';
  var R = window.DartsRender;

  var table = document.getElementById('table');
  var box = table.parentNode; // .tbl
  var body = document.getElementById('standingsBody');
  var wrap = document.getElementById('wrap');
  var wait = document.getElementById('wait');
  var info = document.getElementById('info');

  var MAX_FONT_VH = 4.6;
  // Handy/Hochformat: feste Größen aus dem CSS, Seite scrollt (siehe @media in index.html)
  var narrow = window.matchMedia('(max-width:700px),(orientation:portrait)');

  /**
   * Großbild: Zeilen-Schrift (--fs) so wählen, dass alle Spieler ohne Scrollen
   * in den freien Platz passen — gemessen statt geschätzt.
   */
  function fit() {
    if (wrap.hidden || narrow.matches) {
      table.style.removeProperty('--fs');
      return;
    }
    var available = wrap.clientHeight - parseFloat(getComputedStyle(wrap).paddingBottom);
    var size = MAX_FONT_VH;
    for (var i = 0; i < 4; i++) {
      table.style.setProperty('--fs', size.toFixed(2) + 'vh');
      var height = box.offsetHeight;
      if (height <= available) return;
      size *= (available / height) * 0.98;
    }
  }

  function render(state) {
    var running = state.phase === 'running';
    var rows = state.standings;

    // Erst nach Turnierstart: vorher stehen nur Spieler mit 0 Punkten fest.
    wait.hidden = running && rows.length > 0;
    wrap.hidden = !wait.hidden;

    if (running) {
      var finished = state.matches.filter(function (m) { return m.status === 'finished'; }).length;
      R.setText(info, finished + ' / ' + state.matches.length + ' Partien gespielt');
    } else {
      R.setText(info, '');
    }
    if (wrap.hidden) return;

    R.renderStandingsRows(body, rows);
    fit();
  }

  window.addEventListener('resize', fit);
  window.DartsWS.connect({ role: 'display', onState: render });
})();
