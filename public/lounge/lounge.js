/*
 * /lounge — read-only: Kamerabild + Scoreboard-Block + Tabellen-Bauchbinde (Spec 9.3).
 * Rendert ausschließlich den empfangenen STATE; sendet nie etwas.
 * Das Kamerabild kommt direkt vom Smartphone (cameraStreamUrl), nicht über den Server.
 */
(function () {
  'use strict';
  var R = window.DartsRender;

  // ---------------------------------------------------------------- Kamera
  var cam = document.getElementById('cam');
  var liveBadge = document.getElementById('liveBadge');
  var CAMERA_RETRY_MS = 5000;

  function startCamera(url) {
    // Platzhalter aus config.json ("http://<handy-ip>:8080/video") ignorieren
    if (!url || url.indexOf('<') !== -1) return;
    load();

    function load() {
      cam.onerror = function () {
        cam.hidden = true;
        liveBadge.hidden = true;
        setTimeout(retry, CAMERA_RETRY_MS);
      };
      cam.hidden = false;
      liveBadge.hidden = false;
      cam.src = url;
    }

    // Neuer Versuch mit frischem <img> und unveränderter URL: Keinen
    // Cache-Buster anhängen — Kamera-Apps werten Query-Parameter oft als
    // Einstellungsbefehl und liefern dann "OK" statt des Streams.
    function retry() {
      var fresh = cam.cloneNode(false);
      fresh.removeAttribute('src');
      cam.onerror = null;
      cam.parentNode.replaceChild(fresh, cam);
      cam = fresh;
      load();
    }
  }

  fetch('/api/config')
    .then(function (res) { return res.json(); })
    .then(function (config) { startCamera(config.cameraStreamUrl); })
    .catch(function () { /* ohne Kamera: nur Score + Tabelle */ });

  // ------------------------------------------------------------ Scoreboard
  var scoreboard = document.getElementById('scoreboard');
  var legInfo = document.getElementById('legInfo');

  function bindRow(id) {
    var root = document.getElementById(id);
    return {
      root: root,
      turn: root.querySelector('.turn'),
      name: root.querySelector('.name'),
      co: root.querySelector('.co'),
      legs: root.querySelector('.lg'),
      rest: root.querySelector('.rs'),
    };
  }

  var rows = { A: bindRow('rowA'), B: bindRow('rowB') };

  function renderScoreboard(state) {
    var match = R.activeMatch(state);
    scoreboard.hidden = !match;
    if (!match) return;

    R.setText(legInfo, R.legInfo(state, match));
    ['A', 'B'].forEach(function (side) {
      var view = R.sideView(state, match, side);
      var row = rows[side];
      row.root.classList.toggle('at', view.atThrow);
      row.turn.hidden = !view.atThrow;
      R.setText(row.name, view.name);
      R.renderCheckout(row.co, view.checkout, 'b');
      R.setText(row.legs, view.legs);
      R.setText(row.rest, view.rest);
    });
  }

  // ---------------------------------------------------- Bauchbinde (Ticker)
  var ticker = document.getElementById('ticker');
  var track = document.getElementById('track');
  var tickerKey = null;
  var lastStandings = [];
  var SCROLL_SPEED = 0.06; // Anteil der Bildschirmbreite pro Sekunde

  function appendEntries(group, entries) {
    entries.forEach(function (entry) {
      var ent = document.createElement('div');
      ent.className = 'ent';
      var place = document.createElement('span');
      place.className = 'pl';
      place.textContent = entry.place;
      var pts = document.createElement('span');
      pts.className = 'pts';
      var b = document.createElement('b');
      b.textContent = entry.points;
      pts.appendChild(b);
      pts.appendChild(document.createTextNode(' Pkt'));
      ent.appendChild(place);
      ent.appendChild(document.createTextNode(entry.name + ' '));
      ent.appendChild(pts);
      group.appendChild(ent);
    });
  }

  function renderTicker(standings, force) {
    var entries = R.places(standings);
    // Nur was die Bauchbinde zeigt (Platz, Name, Punkte) — legDiff-Änderungen starten den Lauf nicht neu
    var key = JSON.stringify(entries.map(function (e) { return [e.place, e.name, e.points]; }));
    if (key === tickerKey && !force) return; // Lauf nicht bei jedem Wurf neu starten
    tickerKey = key;

    ticker.hidden = entries.length === 0;
    if (!entries.length) return;

    track.textContent = '';
    var half = document.createElement('div');
    half.className = 'grp';
    track.appendChild(half);
    appendEntries(half, entries);
    // Eine Hälfte muss mindestens so breit wie die Bauchbinde sein, sonst entsteht eine Lücke.
    for (var guard = 0; half.offsetWidth < ticker.clientWidth && guard < 20; guard++) {
      appendEntries(half, entries);
    }
    track.appendChild(half.cloneNode(true));

    // Animation neu starten, Dauer an die Länge anpassen (konstantes Tempo)
    track.style.animation = 'none';
    void track.offsetWidth;
    track.style.animation = '';
    var seconds = Math.max(8, half.offsetWidth / (window.innerWidth * SCROLL_SPEED));
    track.style.animationDuration = seconds.toFixed(1) + 's';
  }

  window.addEventListener('resize', function () {
    renderTicker(lastStandings, true);
  });

  // ----------------------------------------------------------------- STATE
  var detect180 = R.create180Detector();

  function render(state) {
    R.setText(document.getElementById('sbFoot'), R.tournamentName(state));
    R.setTitle(state, 'Lounge');

    var thrower = detect180.check(state);
    if (thrower) window.DartsEffects.show180(R.playerName(state, thrower));
    renderScoreboard(state);
    lastStandings = state.standings;
    renderTicker(state.standings, false);
  }

  window.DartsWS.connect({
    role: 'display',
    onState: render,
    onStatus: function (status) {
      // Nach (Re-)Connect kein Nachfeiern alter 180er
      if (status === 'open') detect180.reset();
    },
  });
})();
