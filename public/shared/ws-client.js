/*
 * Shared WebSocket client for all pages (spec 8).
 *
 *   var client = DartsWS.connect({ role: 'display' | 'control', onState, onError, onStatus });
 *   client.send(type, payload)   // only /control uses this; returns false without a connection
 *
 * - The server sends the full STATE on connect and after every change.
 * - Reconnects automatically with backoff (TV standby, Wi-Fi dropouts) and immediately
 *   once the page becomes visible again. The full STATE then arrives again.
 * - Watchdog: the server regularly sends { type: 'HEARTBEAT' }. If nothing arrives for
 *   longer than STALE_MS, the connection is considered dead and replaced. Needed because
 *   after standby a TV often still holds a socket in the OPEN state whose other end is
 *   long gone — without sending anything itself, the browser never notices.
 * - An element with id="offline" is shown while there is no connection.
 *
 * Deliberately a classic ES2015 script (not a module) so older TV browsers can run it too.
 */
(function (global) {
  'use strict';

  var STALE_MS = 40000; // > 2 server heartbeats (15 s) plus a margin
  var WATCHDOG_MS = 5000;

  function connect(options) {
    var ws = null;
    var timer = null;
    var attempt = 0;
    var lastSeen = 0; // last connection attempt or last message

    function setStatus(status) {
      var offline = document.getElementById('offline');
      if (offline) offline.hidden = status === 'open';
      if (options.onStatus) options.onStatus(status);
    }

    function scheduleReconnect() {
      if (timer) return;
      var delay = Math.min(500 * Math.pow(2, attempt), 8000);
      attempt += 1;
      timer = setTimeout(function () {
        timer = null;
        open();
      }, delay);
    }

    /** Connecting hangs, or nothing has arrived for STALE_MS: dead. */
    function isStale() {
      if (!ws) return false;
      var pending = ws.readyState === WebSocket.CONNECTING || ws.readyState === WebSocket.OPEN;
      return pending && Date.now() - lastSeen > STALE_MS;
    }

    /** Abandon the old socket without waiting for its onclose (never comes on a dead line). */
    function drop() {
      if (!ws) return;
      var old = ws;
      ws = null;
      old.onopen = old.onmessage = old.onclose = old.onerror = null;
      try {
        old.close();
      } catch (err) {
        /* doesn't matter — no longer used */
      }
    }

    function reconnectNow() {
      drop();
      clearTimeout(timer);
      timer = null;
      attempt = 0;
      setStatus('closed');
      open();
    }

    function open() {
      lastSeen = Date.now();
      var protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
      try {
        ws = new WebSocket(protocol + '//' + location.host + '/ws?role=' + encodeURIComponent(options.role));
      } catch (err) {
        scheduleReconnect();
        return;
      }
      ws.onopen = function () {
        lastSeen = Date.now();
        attempt = 0;
        setStatus('open');
      };
      ws.onmessage = function (event) {
        lastSeen = Date.now();
        var message;
        try {
          message = JSON.parse(event.data);
        } catch (err) {
          return;
        }
        if (message.type === 'STATE' && options.onState) options.onState(message.state);
        else if (message.type === 'ERROR' && options.onError) options.onError(message.message);
      };
      ws.onclose = function () {
        setStatus('closed');
        scheduleReconnect();
      };
    }

    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState !== 'visible') return;
      if (!ws || ws.readyState === WebSocket.CLOSED || isStale()) reconnectNow();
    });

    setInterval(function () {
      if (isStale()) reconnectNow();
    }, WATCHDOG_MS);

    open();

    return {
      send: function (type, payload) {
        if (!ws || ws.readyState !== WebSocket.OPEN) return false;
        ws.send(JSON.stringify({ type: type, payload: payload || {} }));
        return true;
      },
    };
  }

  global.DartsWS = { connect: connect, STALE_MS: STALE_MS };
})(window);
