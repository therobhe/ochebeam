/*
 * /lounge — read-only: Kamerabild(er) + Scoreboard-Block + Tabellen-Bauchbinde (Spec 9.3).
 * Rendert ausschließlich den empfangenen STATE; sendet nie etwas.
 * Die Kamerabilder kommen direkt von den IP-Kameras (cameraStreamUrl = Board-Cam,
 * playerCameraStreamUrl = Player Cam), nicht über den Server.
 */
(function () {
  'use strict';
  var R = window.DartsRender;

  // --------------------------------------------------------------- Kameras
  // Board-Cam (cameraStreamUrl) und Player Cam (playerCameraStreamUrl).
  // Beide live -> Splitscreen, eine live -> Vollbild, keine -> Fallback „Kamerabild".
  var stage = document.getElementById('stage');
  var CAMERA_RETRY_MS = 5000;
  var CAMERA_POLL_MS = 500;
  var cameras = [];

  function layoutCameras() {
    var liveCount = 0;
    cameras.forEach(function (camera) {
      camera.slot.classList.toggle('off', !camera.live);
      if (camera.live) liveCount++;
    });
    stage.classList.toggle('split', liveCount === 2);
  }

  function startCamera(slotId, url) {
    // Platzhalter aus config.json ("http://<handy-ip>:8080/video") ignorieren
    if (!url || url.indexOf('<') !== -1) return;
    var slot = document.getElementById(slotId);
    var img = slot.querySelector('.cam');
    var camera = { slot: slot, live: false };
    var poll = null;
    cameras.push(camera);
    load();

    function setLive(live) {
      if (camera.live === live) return;
      camera.live = live;
      layoutCameras();
    }

    // Erst mit dem ersten Bild als live zählen — sonst stünde bei einer nicht
    // erreichbaren Kamera eine leere Bildhälfte im Splitscreen. Bei MJPEG feuert
    // `load` nicht in jedem Browser verlässlich, daher zusätzlich naturalWidth prüfen.
    function load() {
      img.onload = function () {
        clearInterval(poll);
        setLive(true);
      };
      img.onerror = function () {
        clearInterval(poll);
        setLive(false);
        setTimeout(retry, CAMERA_RETRY_MS);
      };
      img.src = url;
      poll = setInterval(function () {
        if (img.naturalWidth > 0) {
          clearInterval(poll);
          setLive(true);
        }
      }, CAMERA_POLL_MS);
    }

    // Neuer Versuch mit frischem <img> und unveränderter URL: Keinen
    // Cache-Buster anhängen — Kamera-Apps werten Query-Parameter oft als
    // Einstellungsbefehl und liefern dann "OK" statt des Streams.
    function retry() {
      var fresh = img.cloneNode(false);
      fresh.removeAttribute('src');
      img.onload = null;
      img.onerror = null;
      img.parentNode.replaceChild(fresh, img);
      img = fresh;
      load();
    }
  }

  // XMLHttpRequest statt fetch: fetch fehlt in älteren TV-Browsern, und ein
  // ReferenceError hier würde die ganze Seite (Scoreboard, Tabelle) lahmlegen.
  var configRequest = new XMLHttpRequest();
  configRequest.onload = function () {
    var config;
    try {
      config = JSON.parse(configRequest.responseText);
    } catch (err) {
      return; // ohne Kamera: nur Score + Tabelle
    }
    startCamera('slotBoard', config.cameraStreamUrl);
    startCamera('slotPlayer', config.playerCameraStreamUrl);
  };
  configRequest.open('GET', '/api/config');
  configRequest.send();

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
    window.DartsEffects.showResults(state.phase === 'finished');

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
