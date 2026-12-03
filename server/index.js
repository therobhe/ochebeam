/**
 * ochecast server: Express (HTTP/static files) + ws (WebSocket, spec 8).
 * Single source of truth: holds the state, processes commands from /control,
 * persists state.json and broadcasts the full STATE after every change.
 */
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { loadState, saveState, toClientState } from './state.js';
import { applyCommand } from './commands.js';
import { EngineError } from './engine/errors.js';
import { DEFAULT_SERVER_CONFIG, CAMERA_FIELDS, loadConfig, updateConfigFile, validateStreamUrl } from './config.js';
import { dataDir, lanAddress, isOwnAddress, openBrowser } from './platform.js';

// Code and public/ — inside the pkg snapshot in the packaged app (read-only).
// config.json and state.json live in dataDir() instead.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PUBLIC_DIR = path.join(ROOT, 'public');

// Ping (closes dead connections on the server side) and HEARTBEAT message (watchdog in
// ws-client.js: STALE_MS = 40 s, i.e. more than two intervals) share the same interval.
const HEARTBEAT_MS = 15_000;

const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Does the request (WebSocket or POST) come from a page served by this server?
 * Browsers always send an Origin header there; without one
 * (a Node script such as scripts/send.js, curl) there is nothing to check. Otherwise the
 * origin must match the host — or any website open in a browser on the host
 * machine could send commands via localhost. Without allowRemoteControl it must
 * also be a localhost name or one of this machine's own IP addresses (the setup page
 * opens via the LAN IP): with DNS rebinding (a foreign domain pointing at
 * 127.0.0.1) origin and host would match as well, but the hostname is a domain.
 */
function isTrustedOrigin(req, allowRemoteControl, interfaces) {
  const { origin, host } = req.headers;
  if (origin === undefined) return true;
  let url;
  try {
    url = new URL(origin);
  } catch {
    return false; // e.g. "null" from file:// or sandboxed iframes
  }
  if (url.host !== String(host).toLowerCase()) return false;
  return allowRemoteControl || LOOPBACK_HOSTNAMES.has(url.hostname) || isOwnAddress(url.hostname, interfaces);
}

/**
 * @param {object} options
 * @param {object} options.config       contents of config.json
 * @param {string} [options.configFile] path to config.json — POST /api/config writes there
 * @param {string} options.stateFile    path to state.json
 * @param {number} [options.heartbeatMs] interval for ping + HEARTBEAT (shorter in tests)
 * @param {Function} [options.interfaces] returns the network interfaces (os.networkInterfaces; faked in tests)
 */
export function createServer({
  config: initialConfig = DEFAULT_SERVER_CONFIG,
  configFile,
  stateFile,
  log = console,
  heartbeatMs = HEARTBEAT_MS,
  interfaces = os.networkInterfaces,
}) {
  let state = loadState(stateFile, log);
  // Own copy: the camera URLs change at runtime (setup page).
  const config = { ...DEFAULT_SERVER_CONFIG, ...initialConfig };

  /** Does the request come from this machine (or is control from anywhere allowed)? */
  const fromAllowedHost = (req) => config.allowRemoteControl || isOwnAddress(req.socket.remoteAddress, interfaces());
  const mayWrite = (req) => fromAllowedHost(req) && isTrustedOrigin(req, config.allowRemoteControl, interfaces());

  /**
   * The broadcast STATE: the tournament (with derived values, see toClientState) plus
   * the camera URLs, so /lounge picks up a camera changed on the setup page without a reload.
   */
  const clientState = () => ({
    ...toClientState(state),
    cameraStreamUrl: config.cameraStreamUrl || '',
    playerCameraStreamUrl: config.playerCameraStreamUrl || '',
  });

  /** Everything the setup page needs. `port` is the one the request came in on. */
  const configView = (req) => ({
    cameraStreamUrl: config.cameraStreamUrl || '',
    playerCameraStreamUrl: config.playerCameraStreamUrl || '',
    allowRemoteControl: Boolean(config.allowRemoteControl),
    lanAddress: lanAddress(interfaces()),
    port: req.socket.localPort,
  });

  const app = express();
  app.disable('x-powered-by');
  app.get('/api/state', (_req, res) => res.json(clientState()));
  app.get('/api/config', (req, res) => res.json(configView(req)));

  // The setup page saves the camera URLs here. Same rules as /control: only from this
  // machine (unless allowRemoteControl) and only from pages served by this server.
  app.post('/api/config', express.json({ limit: '8kb' }), (req, res) => {
    if (!mayWrite(req)) {
      res.status(403).json({ error: 'Settings can only be changed on the computer running ochecast.' });
      return;
    }
    const body = req.body;
    const fields = body && typeof body === 'object' && !Array.isArray(body) ? CAMERA_FIELDS.filter((key) => key in body) : [];
    if (fields.length === 0) {
      res.status(400).json({ error: `Expected a JSON object with ${CAMERA_FIELDS.join(' and/or ')}.` });
      return;
    }
    const changes = {};
    try {
      for (const key of fields) changes[key] = validateStreamUrl(body[key]);
    } catch (err) {
      res.status(400).json({ error: err.message });
      return;
    }
    if (configFile) {
      try {
        updateConfigFile(configFile, changes);
      } catch (err) {
        log.error(`[config] Saving failed: ${err.message}`);
        res.status(500).json({ error: `Could not save the settings: ${err.message}` });
        return;
      }
    }
    Object.assign(config, changes);
    broadcast();
    res.json(configView(req));
  });
  // Unparsable or oversized body: a JSON answer for the setup page instead of Express's HTML error page.
  app.use('/api/config', (err, _req, res, _next) => {
    res.status(err.status || 400).json({ error: 'The request could not be read.' });
  });

  // Start page: addresses + QR codes of all screens and the camera setup (opens at startup).
  app.get('/', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'setup', 'index.html')));
  app.use(express.static(PUBLIC_DIR));

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });
  // ws re-emits the HTTP server's errors (e.g. EADDRINUSE on listen). They already reach
  // listen() via the server; without a listener here they would crash the process.
  wss.on('error', () => {});

  const send = (ws, message) => {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
  };

  const broadcast = () => {
    const data = JSON.stringify({ type: 'STATE', state: clientState() });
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
    const local = fromAllowedHost(req);
    const trusted = isTrustedOrigin(req, config.allowRemoteControl, interfaces());
    ws.canWrite = role === 'control' && local && trusted;
    if (role === 'control' && local && !trusted) {
      log.warn(`[ws] Rejected control connection from a foreign page (Origin: ${req.headers.origin})`);
    }
    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });
    ws.on('message', (data) => handleMessage(ws, data));
    ws.on('error', (err) => log.warn(`[ws] ${err.message}`));
    // Send the full STATE right away on connect (including reconnects after TV standby).
    send(ws, { type: 'STATE', state: clientState() });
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

/**
 * Ends the process after a startup error. In the packaged app the console window
 * closes as soon as the process exits (double-click on Windows), so the message
 * stays readable until Enter is pressed.
 */
function fatal(message) {
  console.error(`\n${message}\n`);
  if (!process.pkg || !process.stdin.isTTY) process.exit(1);
  console.error('Press Enter to close this window.');
  process.stdin.resume();
  process.stdin.once('data', () => process.exit(1));
}

async function main() {
  const dir = dataDir();
  const configFile = path.join(dir, 'config.json');
  let config;
  try {
    config = loadConfig(configFile);
  } catch (err) {
    fatal(`${err.message}\nFix the file or delete it (it is then recreated with the default settings).`);
    return;
  }
  const port = Number(process.env.PORT) || config.port;
  const stateFile = process.env.STATE_FILE || path.join(dir, 'state.json');
  const app = createServer({ config, configFile, stateFile });

  try {
    await app.listen(port);
  } catch (err) {
    fatal(
      err.code === 'EADDRINUSE'
        ? `Port ${port} is already in use — is ochecast already running? Then use the window that is already open.\n` +
            `Otherwise set a different "port" in ${configFile}.`
        : `Server could not start (port ${port}): ${err.message}`,
    );
    return;
  }

  const ip = lanAddress();
  const base = `http://${ip || 'localhost'}:${port}`;
  console.log(`ochecast server running on port ${port}`);
  console.log(`  Data:      ${dir} (config.json, state.json)`);
  console.log(`  Setup:     ${base}/   <- addresses, QR codes and camera for all screens`);
  console.log(`  Control:   ${base}/control`);
  console.log(`  Livescore: ${base}/livescore`);
  console.log(`  Lounge:    ${base}/lounge`);
  console.log(`  Table:     ${base}/table`);
  console.log(`  Results:   ${base}/results`);
  if (!ip) console.log('  No network found: the TVs cannot connect until this computer is on the Wi-Fi.');
  console.log('Keep this window open while you play — closing it stops the server.');

  if (process.env.NO_BROWSER !== '1') openBrowser(`${base}/`);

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

// Started directly (node server/index.js, npm start) or as the packaged app.
if (process.pkg || (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))) {
  main();
}
