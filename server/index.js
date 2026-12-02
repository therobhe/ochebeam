/**
 * ochecast server: Express (HTTP/static files) + ws (WebSocket, spec 8).
 * Single source of truth: holds the state, processes commands from /control,
 * persists state.json and broadcasts the full STATE after every change.
 */
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { loadState, saveState, toClientState } from './state.js';
import { applyCommand } from './commands.js';
import { EngineError } from './engine/errors.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const DEFAULT_SERVER_CONFIG = Object.freeze({
  port: 3000,
  cameraStreamUrl: '', // board cam
  playerCameraStreamUrl: '', // player cam (optional, second camera for the split screen)
  // Commands are only accepted from connections on the host machine itself
  // (/control runs there). Set to true to control from other devices.
  allowRemoteControl: false,
});

// Ping (closes dead connections on the server side) and HEARTBEAT message (watchdog in
// ws-client.js: STALE_MS = 40 s, i.e. more than two intervals) share the same interval.
const HEARTBEAT_MS = 15_000;

export function loadConfig(file = path.join(ROOT, 'config.json')) {
  if (!fs.existsSync(file)) return { ...DEFAULT_SERVER_CONFIG };
  return { ...DEFAULT_SERVER_CONFIG, ...JSON.parse(fs.readFileSync(file, 'utf8')) };
}

function isLoopback(address) {
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
}

const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Does the WebSocket connection come from a page served by this server?
 * Browsers always send an Origin header when connecting; without one
 * (a Node script such as scripts/send.js) there is nothing to check. Otherwise the
 * origin must match the host — or any website open in a browser on the host
 * machine could send commands via localhost. Without allowRemoteControl it must
 * also be a localhost name: with DNS rebinding (a foreign domain pointing at
 * 127.0.0.1) origin and host would match as well.
 */
function isTrustedOrigin(req, allowRemoteControl) {
  const { origin, host } = req.headers;
  if (origin === undefined) return true;
  let url;
  try {
    url = new URL(origin);
  } catch {
    return false; // e.g. "null" from file:// or sandboxed iframes
  }
  if (url.host !== String(host).toLowerCase()) return false;
  return allowRemoteControl || LOOPBACK_HOSTNAMES.has(url.hostname);
}

/**
 * @param {object} options
 * @param {object} options.config     contents of config.json
 * @param {string} options.stateFile  path to state.json
 * @param {number} [options.heartbeatMs] interval for ping + HEARTBEAT (shorter in tests)
 */
export function createServer({ config = DEFAULT_SERVER_CONFIG, stateFile, log = console, heartbeatMs = HEARTBEAT_MS }) {
  let state = loadState(stateFile, log);

  const app = express();
  app.disable('x-powered-by');
  app.get('/api/state', (_req, res) => res.json(toClientState(state)));
  app.get('/api/config', (_req, res) =>
    res.json({
      cameraStreamUrl: config.cameraStreamUrl || '',
      playerCameraStreamUrl: config.playerCameraStreamUrl || '',
    }),
  );
  app.use(express.static(path.join(ROOT, 'public')));

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });

  const send = (ws, message) => {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
  };

  const broadcast = () => {
    const data = JSON.stringify({ type: 'STATE', state: toClientState(state) });
    for (const client of wss.clients) {
      if (client.readyState === WebSocket.OPEN) client.send(data);
    }
  };

  const persist = () => {
    try {
      saveState(stateFile, state);
    } catch (err) {
      log.error(`[state] Saving failed: ${err.message}`);
    }
  };

  function handleMessage(ws, data) {
    if (!ws.canWrite) {
      send(ws, { type: 'ERROR', message: 'Only /control on the host machine may send commands.' });
      return;
    }
    let command;
    try {
      command = JSON.parse(data.toString());
    } catch {
      send(ws, { type: 'ERROR', message: 'Invalid JSON.' });
      return;
    }
    try {
      state = applyCommand(state, command);
    } catch (err) {
      if (err instanceof EngineError) {
        send(ws, { type: 'ERROR', message: err.message });
      } else {
        log.error('[command]', command?.type, err);
        send(ws, { type: 'ERROR', message: 'Internal error — command not executed.' });
      }
      return;
    }
    persist();
    broadcast();
  }

  wss.on('connection', (ws, req) => {
    const role = new URL(req.url, 'http://localhost').searchParams.get('role');
    const fromAllowedHost = config.allowRemoteControl || isLoopback(req.socket.remoteAddress);
    const trusted = isTrustedOrigin(req, config.allowRemoteControl);
    ws.canWrite = role === 'control' && fromAllowedHost && trusted;
    if (role === 'control' && fromAllowedHost && !trusted) {
      log.warn(`[ws] Rejected control connection from a foreign page (Origin: ${req.headers.origin})`);
    }
    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });
    ws.on('message', (data) => handleMessage(ws, data));
    ws.on('error', (err) => log.warn(`[ws] ${err.message}`));
    // Send the full STATE right away on connect (including reconnects after TV standby).
    send(ws, { type: 'STATE', state: toClientState(state) });
  });

  // Detect and clean up dead connections (TV in standby, Wi-Fi gone). Pings are invisible
  // to browser JS — hence the additional HEARTBEAT, from which the displays themselves
  // can tell that their connection is still alive (watchdog in ws-client.js).
  const heartbeatMessage = JSON.stringify({ type: 'HEARTBEAT' });
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
      if (ws.readyState === WebSocket.OPEN) ws.send(heartbeatMessage);
    }
  }, heartbeatMs);
  heartbeat.unref();

  let closing = null;

  return {
    app,
    server,
    wss,
    getState: () => state,
    listen(port = config.port, host) {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, () => {
          server.off('error', reject);
          resolve(server.address());
        });
      });
    },
    /**
     * Shuts the server down. Does not wait for open connections: a TV that went into
     * standby in the middle of a request would otherwise hold server.close() until the
     * timeout. The game state is already saved after every command, so cutting
     * connections is safe. Can be called repeatedly (Ctrl+C several times): every call
     * gets the same promise.
     */
    close() {
      if (closing) return closing;
      clearInterval(heartbeat);
      for (const ws of wss.clients) ws.terminate();
      closing = new Promise((resolve) => {
        wss.close(() => {
          server.close(() => resolve());
          server.closeAllConnections();
        });
      });
      return closing;
    },
  };
}

function lanAddresses() {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal)
    .map((i) => i.address);
}

async function main() {
  const config = loadConfig();
  const port = Number(process.env.PORT) || config.port;
  const stateFile = process.env.STATE_FILE || path.join(ROOT, 'state.json');
  const app = createServer({ config, stateFile });

  try {
    await app.listen(port);
  } catch (err) {
    console.error(`Server could not start (port ${port}): ${err.message}`);
    process.exit(1);
  }

  console.log(`ochecast server running on port ${port} (state: ${stateFile})`);
  console.log(`  Control:   http://localhost:${port}/control`);
  for (const ip of lanAddresses()) {
    console.log(`  Livescore: http://${ip}:${port}/livescore`);
    console.log(`  Lounge:    http://${ip}:${port}/lounge`);
    console.log(`  Table:     http://${ip}:${port}/table`);
    console.log(`  Results:   http://${ip}:${port}/results`);
  }
  console.log(`  WebSocket: ws://localhost:${port}/ws?role=control`);

  // Shut down only once: with `npm start`, Ctrl+C arrives twice (terminal + npm forwards it).
  // The game state is saved after every command — if shutting down hangs anyway, exit hard after 3 s.
  let stopping = false;
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    console.log('\nShutting down server …');
    setTimeout(() => process.exit(0), 3000).unref();
    await app.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
