import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import http from 'node:http';
import WebSocket from 'ws';
import { createServer } from '../server/index.js';

const silent = { log() {}, warn() {}, error() {} };

/** This machine as the tests see it: loopback + one LAN address (os.networkInterfaces format). */
const FAKE_INTERFACES = {
  lo0: [{ address: '127.0.0.1', family: 'IPv4', internal: true }],
  en0: [{ address: '192.168.1.20', family: 'IPv4', internal: false }],
};

/**
 * POST /api/config like the setup page (or a foreign page, depending on the headers).
 * node:http instead of fetch: fetch silently drops a custom Host header.
 */
function postConfig(port, body, headers = {}) {
  const data = typeof body === 'string' ? body : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, path: '/api/config', method: 'POST', headers: { 'Content-Type': 'application/json', ...headers } },
      (res) => {
        let text = '';
        res.on('data', (chunk) => (text += chunk));
        res.on('end', () => resolve({ status: res.statusCode, json: async () => JSON.parse(text) }));
      },
    );
    req.on('error', reject);
    req.end(data);
  });
}

/** WS client with a message queue. */
function connect(port, role, options) {
  const url = `ws://127.0.0.1:${port}/ws${role ? `?role=${role}` : ''}`;
  const ws = new WebSocket(url, options);
  const queue = [];
  const waiters = [];
  ws.on('message', (data) => {
    const msg = JSON.parse(data.toString());
    const waiter = waiters.shift();
    if (waiter) waiter(msg);
    else queue.push(msg);
  });
  ws.next = () =>
    queue.length
      ? Promise.resolve(queue.shift())
      : new Promise((resolve) => waiters.push(resolve));
  ws.command = (type, payload = {}) => {
    ws.send(JSON.stringify({ type, payload }));
    return ws.next();
  };
  return new Promise((resolve, reject) => {
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

describe('server — WebSocket protocol (spec 8)', () => {
  let dir, stateFile, srv, port;

  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'darts-server-'));
    stateFile = path.join(dir, 'state.json');
    srv = createServer({ config: { allowRemoteControl: false }, stateFile, log: silent });
    ({ port } = await srv.listen(0, '127.0.0.1'));
  });

  after(async () => {
    await srv.close();
    fs.rmSync(dir, { recursive: true });
  });

  test('full STATE right away on connect', async () => {
    const display = await connect(port);
    const msg = await display.next();
    assert.equal(msg.type, 'STATE');
    assert.equal(msg.state.phase, 'setup');
    display.close();
  });

  test('command → broadcast to everyone + state.json persisted', async () => {
    const control = await connect(port, 'control');
    const display = await connect(port);
    await control.next();
    await display.next();

    const reply = await control.command('ADD_PLAYER', { name: 'Anna', doubleOut: true });
    assert.equal(reply.type, 'STATE');
    assert.equal(reply.state.players[0].name, 'Anna');

    const pushed = await display.next();
    assert.deepEqual(pushed, reply);

    const saved = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    assert.equal(saved.players[0].name, 'Anna');

    control.close();
    display.close();
  });

  test('invalid command → ERROR to the sender only, no broadcast', async () => {
    const control = await connect(port, 'control');
    const display = await connect(port);
    await control.next();
    await display.next();

    const reply = await control.command('ENTER_VISIT', { matchId: 'm1', sum: 999 });
    assert.equal(reply.type, 'ERROR');
    assert.match(reply.message, /tournament/);

    const broken = await new Promise((resolve) => {
      control.send('not json');
      control.next().then(resolve);
    });
    assert.deepEqual(broken, { type: 'ERROR', message: 'Invalid JSON.' });

    // The next thing the display receives is the STATE of the next valid command.
    await control.command('SETUP_TOURNAMENT', { startScore: 170, legsPerMatch: 1 });
    const next = await display.next();
    assert.equal(next.type, 'STATE');
    assert.equal(next.state.config.startScore, 170);

    control.close();
    display.close();
  });

  test('displays (without role=control) may not write', async () => {
    const display = await connect(port, 'display');
    await display.next();
    const reply = await display.command('ADD_PLAYER', { name: 'Eve' });
    assert.equal(reply.type, 'ERROR');
    assert.equal(srv.getState().players.some((p) => p.name === 'Eve'), false);
    display.close();
  });

  test('/control from a foreign website (different origin) may not write', async () => {
    const control = await connect(port, 'control', { origin: 'https://evil.example' });
    await control.next();
    const reply = await control.command('ADD_PLAYER', { name: 'Mallory' });
    assert.equal(reply.type, 'ERROR');
    assert.equal(srv.getState().players.some((p) => p.name === 'Mallory'), false);
    control.close();
  });

  test('DNS rebinding: a foreign domain with a matching Host header may not write', async () => {
    const host = `evil.example:${port}`;
    const control = await connect(port, 'control', { origin: `http://${host}`, headers: { host } });
    await control.next();
    const reply = await control.command('SETUP_TOURNAMENT', {}); // would be valid, but must not get through
    assert.equal(reply.type, 'ERROR');
    control.close();
  });

  test('/control via localhost (same origin) may write', async () => {
    for (const origin of [`http://127.0.0.1:${port}`, `http://localhost:${port}`]) {
      const host = new URL(origin).host;
      const control = await connect(port, 'control', { origin, headers: { host } });
      await control.next();
      const reply = await control.command('SETUP_TOURNAMENT', {});
      assert.equal(reply.type, 'STATE', origin);
      control.close();
    }
  });

  test('allowRemoteControl: LAN address with the same origin yes, foreign website no', async () => {
    const remote = createServer({ config: { allowRemoteControl: true }, stateFile: path.join(dir, 'remote.json'), log: silent });
    const { port: remotePort } = await remote.listen(0, '127.0.0.1');
    const host = `192.168.1.20:${remotePort}`;
    try {
      const lan = await connect(remotePort, 'control', { origin: `http://${host}`, headers: { host } });
      await lan.next();
      assert.equal((await lan.command('ADD_PLAYER', { name: 'Tablet' })).type, 'STATE');

      const evil = await connect(remotePort, 'control', { origin: 'https://evil.example', headers: { host } });
      await evil.next();
      assert.equal((await evil.command('SETUP_TOURNAMENT', {})).type, 'ERROR');
    } finally {
      await remote.close(); // also closes the client connections
    }
  });

  test('server sends HEARTBEAT regularly (watchdog of the displays)', async () => {
    const beating = createServer({ config: {}, stateFile: path.join(dir, 'beat.json'), log: silent, heartbeatMs: 20 });
    const { port: beatPort } = await beating.listen(0, '127.0.0.1');
    try {
      const tv = await connect(beatPort, 'display');
      assert.equal((await tv.next()).type, 'STATE');
      assert.deepEqual(await tv.next(), { type: 'HEARTBEAT' });
      assert.deepEqual(await tv.next(), { type: 'HEARTBEAT' });
    } finally {
      await beating.close();
    }
  });

  test('complete flow including finish prompt, UNDO and reconnect', async () => {
    const control = await connect(port, 'control');
    await control.next();
    await control.command('ADD_PLAYER', { name: 'Ben' });
    let { state } = await control.command('START_TOURNAMENT');
    assert.equal(state.phase, 'running');

    const m = state.matches[0];
    await control.command('SET_ACTIVE_MATCH', { matchId: m.id });
    await control.command('START_MATCH', { matchId: m.id, firstLegStarterId: m.playerBId });
    ({ state } = await control.command('ENTER_VISIT', { matchId: m.id, sum: 170 }));
    assert.ok(state.matches[0].currentLeg.pendingFinish);

    ({ state } = await control.command('UNDO', { matchId: m.id }));
    assert.equal(state.matches[0].currentLeg.pendingFinish, null);

    await control.command('ENTER_VISIT', { matchId: m.id, sum: 170 });
    ({ state } = await control.command('CONFIRM_CHECKOUT', { matchId: m.id, dartsUsed: 2 }));
    assert.equal(state.matches[0].status, 'finished');
    assert.equal(state.standings[0].playerId, m.playerBId);
    assert.equal(state.matches[0].averageB, 255);

    // A reconnect (e.g. TV waking from standby) gets the full current STATE.
    const tv = await connect(port);
    const snapshot = await tv.next();
    assert.deepEqual(snapshot.state, state);
    tv.close();
    control.close();
  });

  test('restart loads state.json (crash recovery)', async () => {
    const restarted = createServer({ config: {}, stateFile, log: silent });
    assert.deepEqual(restarted.getState(), srv.getState());
    await restarted.close();
  });

  test('pages are reachable: /control, /livescore, /lounge, /table, /results', async () => {
    for (const view of ['control', 'livescore', 'lounge', 'table', 'results']) {
      const res = await fetch(`http://127.0.0.1:${port}/${view}`); // follows the redirect to /<view>/
      assert.equal(res.status, 200, view);
      assert.match(res.headers.get('content-type'), /text\/html/, view);
      assert.match(await res.text(), /\/shared\/ws-client\.js/, view);
    }
  });

  test('GET /api/config returns cameras, LAN address and port for the setup page', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/config`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.cameraStreamUrl, '');
    assert.equal(body.playerCameraStreamUrl, '');
    assert.equal(body.allowRemoteControl, false);
    assert.equal(body.port, port);
    assert.ok(body.lanAddress === null || /^\d+\.\d+\.\d+\.\d+$/.test(body.lanAddress), body.lanAddress);

    const cams = createServer({
      config: { cameraStreamUrl: 'http://board/video', playerCameraStreamUrl: 'http://player/video' },
      stateFile,
      log: silent,
      interfaces: () => FAKE_INTERFACES,
    });
    const { port: camsPort } = await cams.listen(0, '127.0.0.1');
    const camsBody = await (await fetch(`http://127.0.0.1:${camsPort}/api/config`)).json();
    assert.deepEqual(camsBody, {
      cameraStreamUrl: 'http://board/video',
      playerCameraStreamUrl: 'http://player/video',
      allowRemoteControl: false,
      lanAddress: '192.168.1.20',
      port: camsPort,
    });
    await cams.close();
  });

  test('the STATE carries the camera URLs (for /lounge)', async () => {
    const display = await connect(port);
    const { state } = await display.next();
    assert.equal(state.cameraStreamUrl, '');
    assert.equal(state.playerCameraStreamUrl, '');
    display.close();
  });

  test('GET / serves the setup page', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /text\/html/);
    const html = await res.text();
    assert.match(html, /\/shared\/vendor\/qrcode\.js/);
    assert.match(html, /\/setup\/setup\.js/);
  });

  test('GET /api/state returns the client STATE', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/state`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.phase, srv.getState().phase);
  });
});

describe('server — setup page saves the cameras (POST /api/config)', () => {
  let dir, configFile, srv, port;

  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'darts-config-'));
    configFile = path.join(dir, 'config.json');
    fs.writeFileSync(configFile, JSON.stringify({ port: 4321, cameraStreamUrl: '', custom: 'kept' }));
    srv = createServer({
      config: JSON.parse(fs.readFileSync(configFile, 'utf8')),
      configFile,
      stateFile: path.join(dir, 'state.json'),
      log: silent,
      interfaces: () => FAKE_INTERFACES,
    });
    ({ port } = await srv.listen(0, '127.0.0.1'));
  });

  after(async () => {
    await srv.close();
    fs.rmSync(dir, { recursive: true });
  });

  test('saves into config.json (other keys stay) and broadcasts the new STATE', async () => {
    const display = await connect(port);
    await display.next();

    const res = await postConfig(port, { cameraStreamUrl: '  http://192.168.1.50:8080/video ' });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).cameraStreamUrl, 'http://192.168.1.50:8080/video');

    const pushed = await display.next();
    assert.equal(pushed.type, 'STATE');
    assert.equal(pushed.state.cameraStreamUrl, 'http://192.168.1.50:8080/video');
    assert.equal(pushed.state.playerCameraStreamUrl, '');

    const saved = JSON.parse(fs.readFileSync(configFile, 'utf8'));
    assert.deepEqual(saved, { port: 4321, cameraStreamUrl: 'http://192.168.1.50:8080/video', custom: 'kept' });

    // An empty address removes the camera again.
    await postConfig(port, { cameraStreamUrl: '' });
    assert.equal((await display.next()).state.cameraStreamUrl, '');
    display.close();
  });

  test('the page opened via the LAN IP of this machine may save', async () => {
    const host = `192.168.1.20:${port}`;
    const res = await postConfig(port, { playerCameraStreamUrl: 'http://192.168.1.51:4444/video/mjpeg' }, { origin: `http://${host}`, host });
    assert.equal(res.status, 200);
    assert.equal(JSON.parse(fs.readFileSync(configFile, 'utf8')).playerCameraStreamUrl, 'http://192.168.1.51:4444/video/mjpeg');
  });

  test('invalid input → 400, nothing saved', async () => {
    const before = fs.readFileSync(configFile, 'utf8');
    for (const body of [{ cameraStreamUrl: 'javascript:alert(1)' }, { cameraStreamUrl: 'not a url' }, { cameraStreamUrl: 42 }, { port: 80 }, [], 'nope']) {
      const res = await postConfig(port, body);
      assert.equal(res.status, 400, JSON.stringify(body));
      assert.ok((await res.json()).error);
    }
    assert.equal(fs.readFileSync(configFile, 'utf8'), before);
  });

  test('foreign website or DNS rebinding → 403, nothing saved', async () => {
    const before = fs.readFileSync(configFile, 'utf8');
    const evilHost = `evil.example:${port}`;
    for (const headers of [{ origin: 'https://evil.example' }, { origin: `http://${evilHost}`, host: evilHost }]) {
      const res = await postConfig(port, { cameraStreamUrl: 'http://evil.example/cam' }, headers);
      assert.equal(res.status, 403, JSON.stringify(headers));
    }
    assert.equal(fs.readFileSync(configFile, 'utf8'), before);
  });

  test('/control opened via the LAN IP of this machine may write (WebSocket)', async () => {
    const host = `192.168.1.20:${port}`;
    const control = await connect(port, 'control', { origin: `http://${host}`, headers: { host } });
    await control.next();
    assert.equal((await control.command('SETUP_TOURNAMENT', {})).type, 'STATE');
    control.close();

    // A LAN address that is not this machine's stays a foreign origin.
    const other = `192.168.1.99:${port}`;
    const stranger = await connect(port, 'control', { origin: `http://${other}`, headers: { host: other } });
    await stranger.next();
    assert.equal((await stranger.command('SETUP_TOURNAMENT', {})).type, 'ERROR');
    stranger.close();
  });
});

describe('server — startup', () => {
  test('port in use → listen() rejects with EADDRINUSE instead of crashing the process', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'darts-port-'));
    const first = createServer({ config: {}, stateFile: path.join(dir, 'a.json'), log: silent });
    const { port } = await first.listen(0, '127.0.0.1');
    const second = createServer({ config: {}, stateFile: path.join(dir, 'b.json'), log: silent });
    try {
      await assert.rejects(second.listen(port, '127.0.0.1'), { code: 'EADDRINUSE' });
    } finally {
      await second.close();
      await first.close();
      fs.rmSync(dir, { recursive: true });
    }
  });
});

describe('server — shutdown', () => {
  let dir;
  before(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'darts-close-'));
  });
  after(() => fs.rmSync(dir, { recursive: true }));

  /** A "TV" that starts a request and then goes silent (standby mid-request). */
  async function hangingClient(port) {
    const tv = net.connect(port, '127.0.0.1');
    tv.on('error', () => {});
    await new Promise((resolve) => tv.once('connect', resolve));
    tv.write('GET /lounge/ HTTP/1.1\r\nHost: tv\r\n'); // headers never completed
    await new Promise((resolve) => setTimeout(resolve, 50));
    return tv;
  }

  /** Races against a deadline: if close() hangs, the test fails instead of waiting forever. */
  const within = (ms, promise) =>
    Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error(`hangs > ${ms} ms`)), ms))]);

  test('close() does not wait for hanging HTTP connections (e.g. a TV in standby mid-request)', async () => {
    const srv = createServer({ config: {}, stateFile: path.join(dir, 'a.json'), log: silent });
    const { port } = await srv.listen(0, '127.0.0.1');
    const tv = await hangingClient(port);
    await within(2000, srv.close());
    tv.destroy();
  });

  test('close() repeatedly (Ctrl+C several times): same result, no listener pile-up', async () => {
    const srv = createServer({ config: {}, stateFile: path.join(dir, 'b.json'), log: silent });
    const { port } = await srv.listen(0, '127.0.0.1');
    const tv = await hangingClient(port);
    const closing = [];
    for (let i = 0; i < 12; i++) {
      closing.push(srv.close());
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.ok(srv.server.listenerCount('close') <= 1, `${srv.server.listenerCount('close')} close listeners`);
    try {
      await within(2000, Promise.all(closing));
    } finally {
      tv.destroy();
    }
  });
});
