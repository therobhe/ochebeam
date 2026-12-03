/*
 * /lounge — read-only: camera feed(s) + scoreboard block + standings lower third (spec 9.3).
 * Renders nothing but the received STATE; never sends anything.
 * The camera feeds come straight from the IP cameras (cameraStreamUrl = board cam,
 * playerCameraStreamUrl = player cam), not through the server; the URLs come with the STATE.
 */
(function () {
  'use strict';
  var R = window.DartsRender;

  // --------------------------------------------------------------- Cameras
  // Board cam (cameraStreamUrl) and player cam (playerCameraStreamUrl), both from the
  // STATE: a camera saved on the setup page switches over here without a reload.
  // Both live -> split screen, one live -> full screen, none -> "Camera feed" fallback.
  var stage = document.getElementById('stage');
  var CAMERA_RETRY_MS = 5000;
  var CAMERA_POLL_MS = 500;
  var SLOT_IDS = ['slotBoard', 'slotPlayer'];
  var cameras = {}; // slot id -> running camera (or nothing)

  function layoutCameras() {
    var liveCount = 0;
    SLOT_IDS.forEach(function (slotId) {
      var camera = cameras[slotId];
      var live = !!(camera && camera.live);
      document.getElementById(slotId).classList.toggle('off', !live);
      if (live) liveCount++;
    });
    stage.classList.toggle('split', liveCount === 2);
  }

  // Ignore empty URLs and placeholders from config.json ("http://<phone-ip>:8080/video")
  function usableUrl(url) {
    return url && url.indexOf('<') === -1 ? url : '';
  }

  // Replaces the <img> with a fresh one without src: drops its handlers and closes
  // the open MJPEG connection.
  function freshImage(img) {
    var fresh = img.cloneNode(false);
    fresh.removeAttribute('src');
    img.onload = null;
    img.onerror = null;
    img.parentNode.replaceChild(fresh, img);
    return fresh;
  }

  function startCamera(slotId, url) {
    var slot = document.getElementById(slotId);
    var img = slot.querySelector('.cam');
    var camera = { url: url, live: false, stop: stop };
    var poll = null;
    var retryTimer = null;
    load();
    return camera;

    function setLive(live) {
      if (camera.live === live) return;
      camera.live = live;
      layoutCameras();
    }

    // Only count as live once the first frame arrives — otherwise an unreachable
    // camera would leave an empty half in the split screen. With MJPEG, `load` does
    // not fire reliably in every browser, so naturalWidth is checked as well.
    function load() {
      img.onload = function () {
        clearInterval(poll);
        setLive(true);
      };
      img.onerror = function () {
        clearInterval(poll);
        setLive(false);
        retryTimer = setTimeout(retry, CAMERA_RETRY_MS);
      };
      img.src = url;
      poll = setInterval(function () {
        if (img.naturalWidth > 0) {
          clearInterval(poll);
          setLive(true);
        }
      }, CAMERA_POLL_MS);
    }

    // Retry with a fresh <img> and the unchanged URL: don't append a
    // cache buster — camera apps often treat query parameters as a settings
    // command and then return "OK" instead of the stream.
    function retry() {
      img = freshImage(img);
      load();
    }

    function stop() {
      clearInterval(poll);
      clearTimeout(retryTimer);
      img = freshImage(img);
      camera.live = false;
    }
  }

  /** Starts, switches or stops the camera of a slot when its URL in the STATE changes. */
  function setCamera(slotId, rawUrl) {
    var url = usableUrl(rawUrl);
    var current = cameras[slotId];
    if ((current ? current.url : '') === url) return;
    if (current) current.stop();
    cameras[slotId] = url ? startCamera(slotId, url) : null;
    layoutCameras();
  }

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

  // -------------------------------------------------- Lower third (ticker)
  var ticker = document.getElementById('ticker');
  var track = document.getElementById('track');
  var tickerKey = null;
  var lastStandings = [];
  var SCROLL_SPEED = 0.06; // share of the screen width per second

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
      pts.appendChild(document.createTextNode(' pts'));
      ent.appendChild(place);
      ent.appendChild(document.createTextNode(entry.name + ' '));
      ent.appendChild(pts);
      group.appendChild(ent);
    });
  }

  function renderTicker(standings, force) {
    var entries = R.places(standings);
    // Only what the lower third shows (place, name, points) — legDiff changes don't restart the scroll
    var key = JSON.stringify(entries.map(function (e) { return [e.place, e.name, e.points]; }));
    if (key === tickerKey && !force) return; // don't restart the scroll on every throw
    tickerKey = key;

    ticker.hidden = entries.length === 0;
    if (!entries.length) return;

    track.textContent = '';
    var half = document.createElement('div');
    half.className = 'grp';
    track.appendChild(half);
    appendEntries(half, entries);
    // One half must be at least as wide as the lower third, or a gap appears.
    for (var guard = 0; half.offsetWidth < ticker.clientWidth && guard < 20; guard++) {
      appendEntries(half, entries);
    }
    track.appendChild(half.cloneNode(true));

    // Restart the animation, adjust the duration to the length (constant speed)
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
    setCamera('slotBoard', state.cameraStreamUrl);
    setCamera('slotPlayer', state.playerCameraStreamUrl);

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
      // After a (re)connect, don't celebrate old 180s again
      if (status === 'open') detect180.reset();
    },
  });
})();
