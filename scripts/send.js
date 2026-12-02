#!/usr/bin/env node
/**
 * Schickt einen einzelnen Command an den laufenden Server — zum Testen ohne /control.
 *
 *   npm run cmd -- <TYPE> ['<payload-json>'] [--full]
 *
 * Beispiele:
 *   npm run cmd -- ADD_PLAYER '{"name":"Anna","doubleOut":true}'
 *   npm run cmd -- START_TOURNAMENT
 *   npm run cmd -- ENTER_VISIT '{"matchId":"m1","sum":140}'
 *
 * Ausgabe: kompakte Zusammenfassung des neuen STATE (mit --full das komplette JSON)
 * oder die ERROR-Meldung (Exit-Code 1).
 */
import WebSocket from 'ws';
import { loadConfig } from '../server/index.js';

const args = process.argv.slice(2);
const full = args.includes('--full');
const [type, payloadArg] = args.filter((a) => a !== '--full');

if (!type) {
  console.error("Aufruf: npm run cmd -- <TYPE> ['<payload-json>'] [--full]");
  process.exit(2);
}

let payload = {};
if (payloadArg) {
  try {
    payload = JSON.parse(payloadArg);
  } catch {
    console.error(`payload ist kein gültiges JSON: ${payloadArg}`);
    process.exit(2);
  }
}

const port = Number(process.env.PORT) || loadConfig().port;
const ws = new WebSocket(`ws://localhost:${port}/ws?role=control`);
let gotInitialState = false;

function summary(state) {
  const name = new Map(state.players.map((p) => [p.id, p.name]));
  const lines = [
    `phase: ${state.phase}   config: ${state.config.startScore}, ${state.config.legsPerMatch} Legs   activeMatchId: ${state.activeMatchId}`,
    `players: ${state.players.map((p) => `${p.name} (${p.id}${p.doubleOut ? ', DO' : ''})`).join(', ') || '—'}`,
  ];
  for (const m of state.matches) {
    let line = `  ${m.id}  ${name.get(m.playerAId)} – ${name.get(m.playerBId)}  ${m.status}  ${m.legsWonA}:${m.legsWonB}`;
    const leg = m.currentLeg;
    if (leg) {
      line += `  | Leg ${leg.legIndex + 1}: Rest ${leg.remainingA}/${leg.remainingB}, am Wurf ${name.get(leg.turn)}`;
      line += `, Ø ${m.averageA.toFixed(1)}/${m.averageB.toFixed(1)}`;
      const checkout = leg.turn === m.playerAId ? leg.checkoutA : leg.checkoutB;
      if (checkout) line += `, Checkout ${checkout.join(' ')}`;
      if (leg.pendingFinish) line += '  → FINISH: CONFIRM_CHECKOUT {dartsUsed} erwartet';
    }
    lines.push(line);
  }
  if (state.phase === 'running') {
    lines.push(
      'standings: ' +
        state.standings.map((s, i) => `${i + 1}. ${s.name} ${s.points}P (${s.legDiff >= 0 ? '+' : ''}${s.legDiff})`).join('  '),
    );
  }
  return lines.join('\n');
}

ws.on('message', (data) => {
  const message = JSON.parse(data.toString());
  if (message.type === 'HEARTBEAT') return; // Lebenszeichen für die Anzeigen, keine Antwort
  if (!gotInitialState) {
    gotInitialState = true; // Snapshot beim Connect — jetzt den Command senden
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
  console.error(`Keine Verbindung zum Server auf Port ${port} (${err.message}). Läuft "npm start"?`);
  process.exit(1);
});
