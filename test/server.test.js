import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import WebSocket from 'ws';
import { createServer } from '../server/index.js';

const silent = { log() {}, warn() {}, error() {} };

/** WS-Client mit Nachrichten-Warteschlange. */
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

describe('server — WebSocket-Protokoll (Spec 8)', () => {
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

  test('beim Connect sofort voller STATE', async () => {
    const display = await connect(port);
    const msg = await display.next();
    assert.equal(msg.type, 'STATE');
    assert.equal(msg.state.phase, 'setup');
    display.close();
  });

  test('Command → Broadcast an alle + state.json persistiert', async () => {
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

  test('ungültiger Command → ERROR nur an den Sender, kein Broadcast', async () => {
    const control = await connect(port, 'control');
    const display = await connect(port);
    await control.next();
    await display.next();

    const reply = await control.command('ENTER_VISIT', { matchId: 'm1', sum: 999 });
    assert.equal(reply.type, 'ERROR');
    assert.match(reply.message, /Turnier/);

    const broken = await new Promise((resolve) => {
      control.send('kein json');
      control.next().then(resolve);
    });
    assert.deepEqual(broken, { type: 'ERROR', message: 'Ungültiges JSON.' });

    // Danach kommt beim Display als Nächstes der STATE des nächsten gültigen Commands.
    await control.command('SETUP_TOURNAMENT', { startScore: 170, legsPerMatch: 1 });
    const next = await display.next();
    assert.equal(next.type, 'STATE');
    assert.equal(next.state.config.startScore, 170);

    control.close();
    display.close();
  });

  test('Anzeigen (ohne role=control) dürfen nicht schreiben', async () => {
    const display = await connect(port, 'display');
    await display.next();
    const reply = await display.command('ADD_PLAYER', { name: 'Eve' });
    assert.equal(reply.type, 'ERROR');
    assert.equal(srv.getState().players.some((p) => p.name === 'Eve'), false);
    display.close();
  });

  test('/control aus fremder Website (anderer Origin) darf nicht schreiben', async () => {
    const control = await connect(port, 'control', { origin: 'https://evil.example' });
    await control.next();
    const reply = await control.command('ADD_PLAYER', { name: 'Mallory' });
    assert.equal(reply.type, 'ERROR');
    assert.equal(srv.getState().players.some((p) => p.name === 'Mallory'), false);
    control.close();
  });

  test('DNS-Rebinding: fremde Domain mit passendem Host-Header darf nicht schreiben', async () => {
    const host = `evil.example:${port}`;
    const control = await connect(port, 'control', { origin: `http://${host}`, headers: { host } });
    await control.next();
    const reply = await control.command('SETUP_TOURNAMENT', {}); // wäre gültig, darf aber nicht durch
    assert.equal(reply.type, 'ERROR');
    control.close();
  });

  test('/control über localhost (gleicher Origin) darf schreiben', async () => {
    for (const origin of [`http://127.0.0.1:${port}`, `http://localhost:${port}`]) {
      const host = new URL(origin).host;
      const control = await connect(port, 'control', { origin, headers: { host } });
      await control.next();
      const reply = await control.command('SETUP_TOURNAMENT', {});
      assert.equal(reply.type, 'STATE', origin);
      control.close();
    }
  });

  test('allowRemoteControl: LAN-Adresse mit gleichem Origin ja, fremde Website nein', async () => {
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
      await remote.close(); // beendet auch die Client-Verbindungen
    }
  });

  test('Server schickt regelmäßig HEARTBEAT (Watchdog der Anzeigen)', async () => {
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

  test('kompletter Ablauf inkl. Finish-Abfrage, UNDO und Reconnect', async () => {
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

    // Reconnect (z. B. TV aus dem Standby) bekommt den vollen aktuellen STATE.
    const tv = await connect(port);
    const snapshot = await tv.next();
    assert.deepEqual(snapshot.state, state);
    tv.close();
    control.close();
  });

  test('Neustart lädt state.json (Absturz-Wiederherstellung)', async () => {
    const restarted = createServer({ config: {}, stateFile, log: silent });
    assert.deepEqual(restarted.getState(), srv.getState());
    await restarted.close();
  });

  test('Oberflächen sind erreichbar: /control, /livescore, /lounge, /table, /results', async () => {
    for (const view of ['control', 'livescore', 'lounge', 'table', 'results']) {
      const res = await fetch(`http://127.0.0.1:${port}/${view}`); // folgt dem Redirect auf /<view>/
      assert.equal(res.status, 200, view);
      assert.match(res.headers.get('content-type'), /text\/html/, view);
      assert.match(await res.text(), /\/shared\/ws-client\.js/, view);
    }
  });

  test('GET /api/config liefert beide Kamera-URLs (leer, wenn nicht gesetzt)', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/config`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { cameraStreamUrl: '', playerCameraStreamUrl: '' });

    const cams = createServer({
      config: { cameraStreamUrl: 'http://board/video', playerCameraStreamUrl: 'http://player/video' },
      stateFile,
      log: silent,
    });
    const { port: camsPort } = await cams.listen(0, '127.0.0.1');
    const body = await (await fetch(`http://127.0.0.1:${camsPort}/api/config`)).json();
    assert.deepEqual(body, { cameraStreamUrl: 'http://board/video', playerCameraStreamUrl: 'http://player/video' });
    await cams.close();
  });

  test('GET /api/state liefert den Client-STATE', async () => {
    const res = await fetch(`http://127.0.0.1:${port}/api/state`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.phase, srv.getState().phase);
  });
});

describe('server — Beenden', () => {
  let dir;
  before(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'darts-close-'));
  });
  after(() => fs.rmSync(dir, { recursive: true }));

  /** „TV", der eine Anfrage beginnt und dann verstummt (Standby mitten im Request). */
  async function hangingClient(port) {
    const tv = net.connect(port, '127.0.0.1');
    tv.on('error', () => {});
    await new Promise((resolve) => tv.once('connect', resolve));
    tv.write('GET /lounge/ HTTP/1.1\r\nHost: tv\r\n'); // Header nie abgeschlossen
    await new Promise((resolve) => setTimeout(resolve, 50));
    return tv;
  }

  /** Rennt gegen eine Frist: hängt close(), schlägt der Test fehl statt ewig zu warten. */
  const within = (ms, promise) =>
    Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error(`hängt > ${ms} ms`)), ms))]);

  test('close() wartet nicht auf hängende HTTP-Verbindungen (z. B. TV mitten im Request im Standby)', async () => {
    const srv = createServer({ config: {}, stateFile: path.join(dir, 'a.json'), log: silent });
    const { port } = await srv.listen(0, '127.0.0.1');
    const tv = await hangingClient(port);
    await within(2000, srv.close());
    tv.destroy();
  });

  test('close() mehrfach (mehrmals Strg+C): gleiches Ergebnis, keine Listener-Häufung', async () => {
    const srv = createServer({ config: {}, stateFile: path.join(dir, 'b.json'), log: silent });
    const { port } = await srv.listen(0, '127.0.0.1');
    const tv = await hangingClient(port);
    const closing = [];
    for (let i = 0; i < 12; i++) {
      closing.push(srv.close());
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.ok(srv.server.listenerCount('close') <= 1, `${srv.server.listenerCount('close')} close-Listener`);
    try {
      await within(2000, Promise.all(closing));
    } finally {
      tv.destroy();
    }
  });
});
