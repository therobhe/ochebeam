/*
 * Gemeinsamer WebSocket-Client für alle drei Oberflächen (Spec 8).
 *
 *   var client = DartsWS.connect({ role: 'display' | 'control', onState, onError, onStatus });
 *   client.send(type, payload)   // nur /control nutzt das; liefert false ohne Verbindung
 *
 * - Der Server schickt beim Connect und nach jeder Änderung den vollen STATE.
 * - Reconnect automatisch mit Backoff (TV-Standby, WLAN-Aussetzer) und sofort,
 *   sobald die Seite wieder sichtbar wird. Danach kommt wieder der volle STATE.
 * - Ein Element mit id="offline" wird bei fehlender Verbindung eingeblendet.
 *
 * Bewusst klassisches ES2015-Skript (kein Modul), damit auch ältere TV-Browser es ausführen.
 */
(function (global) {
  'use strict';

  function connect(options) {
    var ws = null;
    var timer = null;
    var attempt = 0;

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

    function open() {
      var protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
      try {
        ws = new WebSocket(protocol + '//' + location.host + '/ws?role=' + encodeURIComponent(options.role));
      } catch (err) {
        scheduleReconnect();
        return;
      }
      ws.onopen = function () {
        attempt = 0;
        setStatus('open');
      };
      ws.onmessage = function (event) {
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
      if (ws && ws.readyState !== WebSocket.CLOSED) return;
      clearTimeout(timer);
      timer = null;
      attempt = 0;
      open();
    });

    open();

    return {
      send: function (type, payload) {
        if (!ws || ws.readyState !== WebSocket.OPEN) return false;
        ws.send(JSON.stringify({ type: type, payload: payload || {} }));
        return true;
      },
    };
  }

  global.DartsWS = { connect: connect };
})(window);
