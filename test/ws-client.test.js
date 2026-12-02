import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// public/shared/ws-client.js ist ein Browser-Skript. Es läuft hier in einer Sandbox mit
// Fake-WebSocket und Fake-Uhr, damit sich Standby/Funkloch nachstellen lassen.
const SOURCE = fs.readFileSync(new URL('../public/shared/ws-client.js', import.meta.url), 'utf8');

function setup() {
  let now = 0;
  let nextId = 1;
  const timers = new Map();
  const sockets = [];
  const listeners = {};

  class FakeWebSocket {
    constructor(url) {
      this.url = url;
      this.readyState = FakeWebSocket.CONNECTING;
      this.closed = false;
      sockets.push(this);
    }
    send() {}
    close() {
      this.closed = true;
      this.readyState = FakeWebSocket.CLOSING;
    }
  }
  Object.assign(FakeWebSocket, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 });

  const addTimer = (fn, ms, every) => {
    const id = nextId++;
    timers.set(id, { fn, at: now + ms, every });
    return id;
  };

  const sandbox = {
    window: {},
    document: {
      visibilityState: 'visible',
      getElementById: () => null,
      addEventListener: (type, fn) => {
        listeners[type] = fn;
      },
    },
    location: { protocol: 'http:', host: 'tv:3000' },
    WebSocket: FakeWebSocket,
    Date: { now: () => now },
    setTimeout: (fn, ms) => addTimer(fn, ms),
    setInterval: (fn, ms) => addTimer(fn, ms, ms),
    clearTimeout: (id) => timers.delete(id),
    clearInterval: (id) => timers.delete(id),
  };
  vm.runInNewContext(SOURCE, sandbox);

  const env = {
    DartsWS: sandbox.window.DartsWS,
    sockets,
    get socket() {
      return sockets[sockets.length - 1];
    },
    /** Zeit vergehen lassen; fällige Timer laufen in zeitlicher Reihenfolge. */
    advance(ms) {
      const end = now + ms;
      for (;;) {
        let due = null;
        for (const [id, t] of timers) if (t.at <= end && (!due || t.at < due.t.at)) due = { id, t };
        if (!due) break;
        now = due.t.at;
        if (due.t.every) due.t.at += due.t.every;
        else timers.delete(due.id);
        due.t.fn();
      }
      now = end;
    },
    /** Standby: Die Uhr springt, aber keine Timer laufen in der Zeit. */
    sleep(ms) {
      now += ms;
    },
    open(ws = env.socket) {
      ws.readyState = FakeWebSocket.OPEN;
      ws.onopen();
    },
    message(obj, ws = env.socket) {
      ws.onmessage({ data: JSON.stringify(obj) });
    },
    wake() {
      listeners.visibilitychange();
    },
  };
  return env;
}

function connectWithLog(env) {
  const log = { states: [], statuses: [] };
  env.DartsWS.connect({
    role: 'display',
    onState: (state) => log.states.push(state),
    onStatus: (status) => log.statuses.push(status),
  });
  return log;
}

describe('ws-client — hängende Verbindungen erkennen', () => {
  test('ohne Nachricht länger als STALE_MS: alte Verbindung verwerfen, neu verbinden', () => {
    const env = setup();
    const log = connectWithLog(env);
    env.open();
    env.message({ type: 'STATE', state: { n: 1 } });
    const first = env.socket;

    env.advance(env.DartsWS.STALE_MS + 6000);

    assert.equal(env.sockets.length, 2, 'neuer Verbindungsversuch');
    assert.equal(first.closed, true);
    assert.equal(first.onclose, null, 'alter Socket löst keinen zweiten Reconnect aus');
    assert.deepEqual(log.statuses, ['open', 'closed']);
  });

  test('HEARTBEAT hält die Verbindung am Leben und geht nicht an onState', () => {
    const env = setup();
    const log = connectWithLog(env);
    env.open();
    env.message({ type: 'STATE', state: { n: 1 } });

    for (let i = 0; i < 10; i++) {
      env.advance(15000);
      env.message({ type: 'HEARTBEAT' });
    }

    assert.equal(env.sockets.length, 1);
    assert.equal(log.states.length, 1);
  });

  test('nach Standby (Uhr gesprungen) sofort neu verbinden, sobald die Seite sichtbar ist', () => {
    const env = setup();
    connectWithLog(env);
    env.open();
    env.message({ type: 'STATE', state: {} });

    env.sleep(10 * 60 * 1000); // Socket steht weiter auf OPEN, kam aber nie ein FIN an
    env.wake();

    assert.equal(env.sockets.length, 2);
  });

  test('sichtbar werden mit frischer Verbindung: nichts tun', () => {
    const env = setup();
    connectWithLog(env);
    env.open();
    env.message({ type: 'STATE', state: {} });
    env.advance(1000);
    env.wake();
    assert.equal(env.sockets.length, 1);
  });

  test('Verbindungsaufbau, der nie fertig wird, wird nach STALE_MS abgebrochen', () => {
    const env = setup();
    connectWithLog(env);
    const hanging = env.socket; // bleibt CONNECTING
    env.advance(env.DartsWS.STALE_MS + 6000);
    assert.equal(hanging.closed, true);
    assert.equal(env.sockets.length, 2);
  });

  test('normaler Abbruch (onclose) verbindet weiter mit Backoff', () => {
    const env = setup();
    connectWithLog(env);
    env.open();
    env.socket.readyState = 3;
    env.socket.onclose();
    assert.equal(env.sockets.length, 1);
    env.advance(500);
    assert.equal(env.sockets.length, 2);
  });
});
