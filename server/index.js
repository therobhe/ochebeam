/**
 * Darts-WM Server: Express (HTTP/statische Dateien) + ws (WebSocket, Spec 8).
 * Single Source of Truth: hält den State, verarbeitet Commands von /control,
 * persistiert state.json und broadcastet nach jeder Änderung den vollen STATE.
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
  cameraStreamUrl: '', // Board-Cam
  playerCameraStreamUrl: '', // Player Cam (optional, zweite Kamera für den Splitscreen)
  // Befehle werden nur von Verbindungen auf dem Mac selbst angenommen
  // (/control läuft dort). Auf true setzen, um von anderen Geräten zu steuern.
  allowRemoteControl: false,
});

// Ping (tote Verbindungen serverseitig beenden) und HEARTBEAT-Nachricht (Watchdog in
// ws-client.js: STALE_MS = 40 s, also mehr als zwei Intervalle) im selben Takt.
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
 * Stammt die WebSocket-Verbindung von einer Seite dieses Servers?
 * Browser schicken beim Verbindungsaufbau immer einen Origin-Header; ohne ihn
 * (Node-Skript wie scripts/send.js) gibt es nichts zu prüfen. Sonst muss der
 * Origin zum Host passen — andernfalls könnte jede im Browser auf dem Mac
 * geöffnete Website über localhost Befehle schicken. Ohne allowRemoteControl
 * zusätzlich nur unter localhost-Namen: Bei DNS-Rebinding (fremde Domain zeigt
 * auf 127.0.0.1) passen Origin und Host sonst ebenfalls zusammen.
 */
function isTrustedOrigin(req, allowRemoteControl) {
  const { origin, host } = req.headers;
  if (origin === undefined) return true;
  let url;
  try {
    url = new URL(origin);
  } catch {
    return false; // z. B. "null" aus file:// oder Sandbox-iframes
  }
  if (url.host !== String(host).toLowerCase()) return false;
  return allowRemoteControl || LOOPBACK_HOSTNAMES.has(url.hostname);
}

/**
 * @param {object} options
 * @param {object} options.config     Inhalt von config.json
 * @param {string} options.stateFile  Pfad zu state.json
 * @param {number} [options.heartbeatMs] Takt für Ping + HEARTBEAT (Tests: kürzer)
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
  app.use(express.static(path.join(ROOT, 'public'))); // Oberflächen folgen in Phase 3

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
      log.error(`[state] Speichern fehlgeschlagen: ${err.message}`);
    }
  };

  function handleMessage(ws, data) {
    if (!ws.canWrite) {
      send(ws, { type: 'ERROR', message: 'Nur /control auf dem Mac darf Befehle senden.' });
      return;
    }
    let command;
    try {
      command = JSON.parse(data.toString());
    } catch {
      send(ws, { type: 'ERROR', message: 'Ungültiges JSON.' });
      return;
    }
    try {
      state = applyCommand(state, command);
    } catch (err) {
      if (err instanceof EngineError) {
        send(ws, { type: 'ERROR', message: err.message });
      } else {
        log.error('[command]', command?.type, err);
        send(ws, { type: 'ERROR', message: 'Interner Fehler — Befehl nicht ausgeführt.' });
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
      log.warn(`[ws] Steuer-Verbindung von fremder Seite abgewiesen (Origin: ${req.headers.origin})`);
    }
    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });
    ws.on('message', (data) => handleMessage(ws, data));
    ws.on('error', (err) => log.warn(`[ws] ${err.message}`));
    // Beim Connect (auch Reconnect nach TV-Standby) sofort den vollen STATE.
    send(ws, { type: 'STATE', state: toClientState(state) });
  });

  // Tote Verbindungen (TV im Standby, WLAN weg) erkennen und aufräumen. Pings sind für
  // Browser-JS unsichtbar — deshalb zusätzlich HEARTBEAT, an dem die Anzeigen selbst
  // merken, dass ihre Verbindung noch lebt (Watchdog in ws-client.js).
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
     * Server beenden. Wartet nicht auf offene Verbindungen: Ein TV, der mitten in einer
     * Anfrage in den Standby ging, hielte server.close() sonst bis zum Timeout auf.
     * Der Spielstand ist nach jedem Befehl schon gespeichert, hartes Trennen ist sicher.
     * Mehrfach aufrufbar (mehrmals Strg+C): Alle Aufrufe bekommen dasselbe Promise.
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
    console.error(`Server konnte nicht starten (Port ${port}): ${err.message}`);
    process.exit(1);
  }

  console.log(`Darts-WM Server läuft auf Port ${port} (State: ${stateFile})`);
  console.log(`  Control:   http://localhost:${port}/control`);
  for (const ip of lanAddresses()) {
    console.log(`  Livescore: http://${ip}:${port}/livescore`);
    console.log(`  Lounge:    http://${ip}:${port}/lounge`);
    console.log(`  Tabelle:   http://${ip}:${port}/table`);
    console.log(`  Ergebnis:  http://${ip}:${port}/results`);
  }
  console.log(`  WebSocket: ws://localhost:${port}/ws?role=control`);

  // Nur einmal beenden: Bei `npm start` kommt Strg+C doppelt an (Terminal + npm leitet weiter).
  // Spielstand ist nach jedem Befehl gespeichert — hängt das Beenden doch, nach 3 s hart raus.
  let stopping = false;
  const shutdown = async () => {
    if (stopping) return;
    stopping = true;
    console.log('\nServer wird beendet …');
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
