import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

// public/shared/ws-client.js is a browser script. Here it runs in a sandbox with a
// fake WebSocket and a fake clock so standby and signal loss can be simulated.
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
    /** Let time pass; due timers run in chronological order. */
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
    /** Standby: the clock jumps, but no timers run during that time. */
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

describe('ws-client — detecting hung connections', () => {
  test('no message for longer than STALE_MS: drop the old connection, reconnect', () => {
    const env = setup();
    const log = connectWithLog(env);
    env.open();
    env.message({ type: 'STATE', state: { n: 1 } });
    const first = env.socket;

    env.advance(env.DartsWS.STALE_MS + 6000);

    assert.equal(env.sockets.length, 2, 'new connection attempt');
    assert.equal(first.closed, true);
    assert.equal(first.onclose, null, 'old socket does not trigger a second reconnect');
    assert.deepEqual(log.statuses, ['open', 'closed']);
  });

  test('HEARTBEAT keeps the connection alive and is not passed to onState', () => {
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

  test('after standby (clock jumped) reconnect as soon as the page is visible', () => {
    const env = setup();
    connectWithLog(env);
    env.open();
    env.message({ type: 'STATE', state: {} });

    env.sleep(10 * 60 * 1000); // socket is still OPEN, but no FIN ever arrived
    env.wake();

    assert.equal(env.sockets.length, 2);
  });

  test('becoming visible with a fresh connection: do nothing', () => {
    const env = setup();
    connectWithLog(env);
    env.open();
    env.message({ type: 'STATE', state: {} });
    env.advance(1000);
    env.wake();
    assert.equal(env.sockets.length, 1);
  });

  test('a connection attempt that never completes is aborted after STALE_MS', () => {
    const env = setup();
    connectWithLog(env);
    const hanging = env.socket; // stays CONNECTING
    env.advance(env.DartsWS.STALE_MS + 6000);
    assert.equal(hanging.closed, true);
    assert.equal(env.sockets.length, 2);
  });

  test('a normal disconnect (onclose) keeps reconnecting with backoff', () => {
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
