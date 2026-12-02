/*
 * Gemeinsamer WebSocket-Client für alle drei Oberflächen (Spec 8).
 *
 *   var client = DartsWS.connect({ role: 'display' | 'control', onState, onError, onStatus });
 *   client.send(type, payload)   // nur /control nutzt das; liefert false ohne Verbindung
 *
 * - Der Server schickt beim Connect und nach jeder Änderung den vollen STATE.
 * - Reconnect automatisch mit Backoff (TV-Standby, WLAN-Aussetzer) und sofort,
 *   sobald die Seite wieder sichtbar wird. Danach kommt wieder der volle STATE.
 * - Watchdog: Der Server schickt regelmäßig { type: 'HEARTBEAT' }. Kommt länger als
 *   STALE_MS nichts an, gilt die Verbindung als tot und wird ersetzt. Nötig, weil ein
 *   TV nach dem Standby oft noch einen Socket im Zustand OPEN hält, dessen Gegenstelle
 *   längst weg ist — ohne eigenen Sendeverkehr merkt der Browser das nie.
 * - Ein Element mit id="offline" wird bei fehlender Verbindung eingeblendet.
 *
 * Bewusst klassisches ES2015-Skript (kein Modul), damit auch ältere TV-Browser es ausführen.
 */
(function (global) {
  'use strict';

  var STALE_MS = 40000; // > 2 Server-Heartbeats (15 s) plus Reserve
  var WATCHDOG_MS = 5000;

  function connect(options) {
    var ws = null;
    var timer = null;
    var attempt = 0;
    var lastSeen = 0; // letzter Verbindungsversuch oder letzte Nachricht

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

    /** Verbindungsaufbau hängt oder seit STALE_MS kam nichts mehr: tot. */
    function isStale() {
      if (!ws) return false;
      var pending = ws.readyState === WebSocket.CONNECTING || ws.readyState === WebSocket.OPEN;
      return pending && Date.now() - lastSeen > STALE_MS;
    }

    /** Alten Socket aufgeben, ohne auf sein onclose zu warten (kommt bei toter Leitung nie). */
    function drop() {
      if (!ws) return;
      var old = ws;
      ws = null;
      old.onopen = old.onmessage = old.onclose = old.onerror = null;
      try {
        old.close();
      } catch (err) {
        /* egal — wird nicht mehr benutzt */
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
