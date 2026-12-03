#!/usr/bin/env node
/**
 * Sends a single command to the running server — for testing without /control.
 *
 *   npm run cmd -- <TYPE> ['<payload-json>'] [--full]
 *
 * Examples:
 *   npm run cmd -- ADD_PLAYER '{"name":"Anna","doubleOut":true}'
 *   npm run cmd -- START_TOURNAMENT
 *   npm run cmd -- ENTER_VISIT '{"matchId":"m1","sum":140}'
 *
 * Output: a compact summary of the new STATE (with --full the complete JSON)
 * or the ERROR message (exit code 1).
 */
import path from 'node:path';
import WebSocket from 'ws';
import { loadConfig } from '../server/config.js';
import { dataDir } from '../server/platform.js';

const args = process.argv.slice(2);
const full = args.includes('--full');
const [type, payloadArg] = args.filter((a) => a !== '--full');

if (!type) {
  console.error("Usage: npm run cmd -- <TYPE> ['<payload-json>'] [--full]");
  process.exit(2);
}

let payload = {};
if (payloadArg) {
  try {
    payload = JSON.parse(payloadArg);
  } catch {
    console.error(`payload is not valid JSON: ${payloadArg}`);
    process.exit(2);
  }
}

const port = Number(process.env.PORT) || loadConfig(path.join(dataDir(), 'config.json')).port;
const ws = new WebSocket(`ws://localhost:${port}/ws?role=control`);
let gotInitialState = false;

function summary(state) {
  const name = new Map(state.players.map((p) => [p.id, p.name]));
  const lines = [
    `phase: ${state.phase}   config: ${state.config.startScore}, ${state.config.legsPerMatch} legs   activeMatchId: ${state.activeMatchId}`,
    `players: ${state.players.map((p) => `${p.name} (${p.id}${p.doubleOut ? ', DO' : ''})`).join(', ') || '—'}`,
  ];
  for (const m of state.matches) {
    let line = `  ${m.id}  ${name.get(m.playerAId)} – ${name.get(m.playerBId)}  ${m.status}  ${m.legsWonA}:${m.legsWonB}`;
    const leg = m.currentLeg;
    if (leg) {
      line += `  | Leg ${leg.legIndex + 1}: remaining ${leg.remainingA}/${leg.remainingB}, to throw: ${name.get(leg.turn)}`;
      line += `, Ø ${m.averageA.toFixed(1)}/${m.averageB.toFixed(1)}`;
      const checkout = leg.turn === m.playerAId ? leg.checkoutA : leg.checkoutB;
      if (checkout) line += `, Checkout ${checkout.join(' ')}`;
      if (leg.pendingFinish) line += '  → FINISH: waiting for CONFIRM_CHECKOUT {dartsUsed}';
    }
    lines.push(line);
  }
  if (state.phase !== 'setup') {
    lines.push(
      'standings: ' +
        state.standings.map((s, i) => `${i + 1}. ${s.name} ${s.points}P (${s.legDiff >= 0 ? '+' : ''}${s.legDiff})`).join('  '),
    );
  }
  return lines.join('\n');
}

ws.on('message', (data) => {
  const message = JSON.parse(data.toString());
  if (message.type === 'HEARTBEAT') return; // keep-alive for the displays, not a reply
  if (!gotInitialState) {
    gotInitialState = true; // snapshot on connect — now send the command
    ws.send(JSON.stringify({ type, payload }));
    return;
  }
  if (message.type === 'ERROR') {
    console.error(`ERROR: ${message.message}`);
    process.exitCode = 1;
  } else {
    console.log(full ? JSON.stringify(message.state, null, 2) : summary(message.state));
  }
  ws.close();
});

ws.on('error', (err) => {
  console.error(`Cannot connect to the server on port ${port} (${err.message}). Is "npm start" running?`);
  process.exit(1);
});
