/*
 * /results — read-only final results: champion (standings[0]) and final table.
 * Renders nothing but the received STATE; never sends anything.
 * /livescore and /lounge overlay this page full screen when phase === 'finished'
 * (DartsEffects.showResults).
 */
(function () {
  'use strict';
  var R = window.DartsRender;
  var $ = function (id) { return document.getElementById(id); };

  var page = $('page');
  var wait = $('wait');
  var MAX_RS = 1; // vh — sizes as in the template

  /** Shrink a long champion name (single line) just enough to fit its box. */
  function fitChampName() {
    var name = $('champName');
    name.style.fontSize = '';
    if (name.scrollWidth <= name.clientWidth) return;
    var px = parseFloat(window.getComputedStyle(name).fontSize);
    name.style.fontSize = ((px * name.clientWidth) / name.scrollWidth) * 0.98 + 'px';
  }

  /**
   * Largest --rs (at most 1vh) at which the champion and the table fit on the page
   * without scrolling. Measured, not estimated.
   */
  function fit() {
    if (page.hidden) return;
    var size = MAX_RS;
    for (var i = 0; i < 6; i++) {
      page.style.setProperty('--rs', size.toFixed(3) + 'vh');
      fitChampName();
      var ratio = Math.min(page.clientHeight / page.scrollHeight, page.clientWidth / page.scrollWidth);
      if (!(ratio < 1)) break;
      size *= ratio * 0.98;
    }
  }

  function renderSummary(node, parts) {
    node.textContent = '';
    parts.forEach(function (part) {
      if (part[1]) {
        var b = document.createElement('b');
        b.textContent = part[0];
        node.appendChild(b);
      } else {
        node.appendChild(document.createTextNode(part[0]));
      }
    });
  }

  function cell(tr, className, text) {
    var td = document.createElement('td');
    if (className) td.className = className;
    td.textContent = text;
    tr.appendChild(td);
  }

  function renderRows(tbody, rows) {
    tbody.textContent = '';
    rows.forEach(function (row) {
      var tr = document.createElement('tr');
      if (row.first) tr.className = 'first';
      cell(tr, 'pl', row.place);
      cell(tr, 'nm', row.name);
      cell(tr, 'r', row.played);
      cell(tr, 'r rec', row.record);
      cell(tr, 'r legs', row.legs);
      cell(tr, 'r diff', row.legDiff);
      cell(tr, 'pts', row.points);
      tbody.appendChild(tr);
    });
  }

  function render(state) {
    R.setText($('tournamentName'), R.tournamentName(state));
    R.setTitle(state, 'Final Results');

    var view = R.resultsView(state);
    var finished = state.phase === 'finished' && !!view.champion;
    wait.hidden = finished;
    page.hidden = !finished;
    if (!finished) return;

    R.setText($('champName'), view.champion.name);
    renderSummary($('champSub'), view.champion.summary);
    renderRows($('rows'), view.rows);
    fit();
  }

  window.addEventListener('resize', fit);
  // Web fonts load asynchronously and change the measurements → refit afterwards
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);

  window.DartsWS.connect({ role: 'display', onState: render });
})();
