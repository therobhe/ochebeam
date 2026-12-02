/*
 * /results — read-only Endergebnis: Champion (standings[0]) und Abschlusstabelle.
 * Rendert ausschließlich den empfangenen STATE; sendet nie etwas.
 * /livescore und /lounge blenden diese Seite bei phase === 'finished' als Vollbild ein
 * (DartsEffects.showResults).
 */
(function () {
  'use strict';
  var R = window.DartsRender;
  var $ = function (id) { return document.getElementById(id); };

  var page = $('page');
  var wait = $('wait');
  var MAX_RS = 1; // vh — Größen wie im Template

  /** Langen Champion-Namen (einzeilig) nur so weit verkleinern, dass er in seinen Kasten passt. */
  function fitChampName() {
    var name = $('champName');
    name.style.fontSize = '';
    if (name.scrollWidth <= name.clientWidth) return;
    var px = parseFloat(window.getComputedStyle(name).fontSize);
    name.style.fontSize = ((px * name.clientWidth) / name.scrollWidth) * 0.98 + 'px';
  }

  /**
   * Größtes --rs (höchstens 1vh), bei dem Champion und Tabelle ohne Scrollen in die
   * Seite passen. Gemessen, nicht geschätzt.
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
      cell(tr, 'r bil', row.record);
      cell(tr, 'r legs', row.legs);
      cell(tr, 'pts', row.points);
      tbody.appendChild(tr);
    });
  }

  function render(state) {
    R.setText($('tournamentName'), R.tournamentName(state));
    R.setTitle(state, 'Endergebnis');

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
  // Webfonts laden asynchron und ändern die Maße → danach neu einpassen
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit);

  window.DartsWS.connect({ role: 'display', onState: render });
})();
