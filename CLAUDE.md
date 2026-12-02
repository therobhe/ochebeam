# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Selbstgehostete Darts-Turnier-App (X01, jeder gegen jeden) mit Live-Anzeigen auf TVs im Heimnetz. Code-Bezeichner englisch, Prosa/UI-Texte/Kommentare deutsch.

## Quelle der Wahrheit
- `claude/Technische-Spezifikation.md` ist verbindlich; bei Konflikten gewinnt die Spec. Der Ordner `claude/` ist per `.gitignore` ausgeschlossen — Änderungen daran landen nie im Commit.
- `README.md` beschreibt Betrieb und Bedienung (Turniertag, Konfiguration, Regeln) und das WebSocket-Protokoll.
- `ui-templates/` enthält die ursprünglichen Layouts (`Steuerpult (control).html`, `Live-Score (livescore).html`, `Lounge (Kamera + Tabelle).html`); Binding-Map in Spec-Abschnitt 15.

## Regeln
- Node.js ≥ 20. **Nur `express` + `ws`** als Laufzeit-Abhängigkeiten — keine weiteren Pakete, keine Cloud-/Bezahldienste. Tests mit eingebautem `node:test`.
- `/control` ist die **einzige** Schreib-Oberfläche. Anzeigen (`/livescore`, `/lounge`, `/table`, `/results`) sind „dumm": Sie rendern nur den empfangenen STATE und senden nie etwas. Alles Berechnete (Averages, Checkouts, Tabelle) kommt vom Server.
- **UNDO** und die **Finish-Dart-Abfrage** sind Pflicht.
- Nach jeder abgeschlossenen Änderung mit grünem `npm test` committen.

## Befehle
```bash
npm start                                   # Server; Port aus config.json, überschreibbar: PORT=4000 STATE_FILE=/pfad/state.json npm start
npm test                                    # alle Tests (node --test, Auto-Discovery von test/*.test.js)
node --test test/x01.test.js                # eine Testdatei
node --test --test-name-pattern="Bull"      # Tests nach Name filtern
npm run cmd -- ENTER_VISIT '{"matchId":"m1","sum":140}'   # einen Command an den laufenden Server schicken (--full = ganzer STATE)
curl localhost:3000/api/state               # aktueller Client-STATE als JSON
```
`node --test test/` (Verzeichnis als Argument) funktioniert ab Node 22 nicht — Dateien oder `--test-name-pattern` verwenden. Kein Build-Schritt, kein Linter.

## Architektur

**Datenfluss:** `/control` sendet `{ type, payload }` über `ws://…/ws?role=control` → `server/index.js` → `commands.applyCommand(state, command)` → `state.json` (atomar: tmp + rename) → Broadcast `{ type: 'STATE', state: toClientState(state) }` an **alle** Clients. Fehler: `EngineError` → `{ type: 'ERROR' }` nur an den Absender; andere Exceptions werden geloggt und generisch gemeldet.

- **Schreibrecht:** nur Verbindungen mit `role=control` **und** von Loopback (`localhost`), außer `allowRemoteControl: true` in `config.json`. Über die LAN-IP geöffnetes `/control` wird abgewiesen. Schickt ein Browser einen `Origin`, muss er zum `Host` passen (ohne `allowRemoteControl` zusätzlich ein localhost-Name) — Schutz gegen fremde Websites und DNS-Rebinding (`isTrustedOrigin`).
- **Atomare Commands:** `applyCommand` arbeitet auf `structuredClone(state)`; Handler mutieren den Draft, erst bei Erfolg wird er der neue State. `standings` werden nach **jedem** Command neu berechnet (abgeleitet, nie editiert).
- **Engine (`server/engine/`) ist rein, ohne I/O.** Die Match-Funktionen in `tournament.js` (`startMatch`, `enterVisit`, `confirmCheckout`, `undo`) liefern eine neue Match-Kopie und werfen `EngineError`, bevor irgendetwas geändert wird.
- **Finish-Ablauf:** Rest 0 setzt nur `currentLeg.pendingFinish`; erst `CONFIRM_CHECKOUT {dartsUsed}` schreibt Visit, Legs, Average fort und legt das nächste Leg an bzw. beendet das Match.
- **UNDO nimmt immer genau einen Schritt zurück:** offenen Finish → letzte Aufnahme → (bei leerem Leg oder beendetem Match) den Finish des vorigen Legs inkl. Leg-Wechsel/Match-Ende. Dafür hält `match.legs` die abgeschlossenen Legs serverseitig.

**Erweiterungen gegenüber dem Datenmodell der Spec (Abschnitt 7):** `match.legs`, `currentLeg.pendingFinish`, `match.round` (Spielrunde aus `roundRobin`), `config.name` (Turniername, Default „Darts WM"), `standings[].average` (Turnier-Average über alle Würfe inkl. laufender Partie, `null` ohne Würfe), `phase: 'finished'` (alle Partien beendet).
- **Phase ist abgeleitet:** `applyCommand` setzt nach jedem Command `phase = tournamentPhase(...)` (wie `standings`), damit UNDO des letzten Finish auf `'running'` zurückführt. Spiel-Commands prüfen `requireStarted` (running **oder** finished), Setup-Commands `requireSetup`. Frontends unterscheiden `phase === 'setup'` vs. gestartet, nicht `=== 'running'`.
- `toClientState` (in `state.js`) ergänzt nur für den Broadcast: `match.averageA/B`, `currentLeg.checkoutA/B`, `currentLeg.pendingFinish.minDarts`; `match.legs` wird **nicht** mitgeschickt.
- **Migration:** `normalize()` in `state.js` ergänzt beim Laden fehlende Felder älterer `state.json` (z. B. `round` aus der Paarungsreihenfolge, Default-Name) und berechnet `standings` neu. Neue persistierte Felder dort mit Fallback versehen, damit laufende Turniere ladbar bleiben.

**Frontends (`public/`):** Vanilla HTML/CSS/JS, **klassische ES2015-Skripte** (keine Module, kein `?.`/`??`, keine neuen APIs) — sie laufen auf älteren TV-Browsern. Gemeinsamer Code hängt an globalen Objekten:
- `shared/ws-client.js` → `DartsWS.connect({ role, onState, onError, onStatus })` mit Auto-Reconnect; blendet `#offline` ein/aus. Watchdog: Der Server sendet alle 15 s `{ type: 'HEARTBEAT' }`; kommt 40 s (`STALE_MS`) nichts an, wird die Verbindung ersetzt (TVs halten nach Standby sonst einen toten Socket auf OPEN). Wer Server-Nachrichten selbst liest (z. B. `scripts/send.js`), muss `HEARTBEAT` ignorieren.
- `shared/render.js` → `DartsRender`: alle Bindings/Formatierungen, die mehrere Seiten teilen (`sideView`, `places` mit geteilten Plätzen, `renderStandingsRows`, `renderMatchList` nach Runden, `renderCheckout` mit `dartLabel` — Engine-Notation bleibt `D25`, angezeigt wird „Bull"), plus `create180Detector` (erkennt neue 180er durch Vergleich mit dem vorigen STATE).
- `shared/effects.js` → `DartsEffects.show180` und `showResults(visible)`: Bei `phase === 'finished'` legen `/livescore` und `/lounge` `/results` als Vollbild-iframe über die Seite (Markup/Rendering nur einmal, in `public/results/`; `resultsView` in `render.js`); `shared/styles.css` → Design-Variablen und gemeinsame Komponenten (`.standings`, `.matches`, `.max180`); Seiten setzen nur Größen.
- Gemeinsame Tabellen/Listen erst in `render.js`/`styles.css` ändern, nicht pro Seite duplizieren.
- **CSS-Kompatibilität:** kein `inset:` (wird von `test/compat.test.js` erzwungen — ältere TV-Browser ignorieren es), in neuem Code Abstände per `margin` statt Flex-`gap`.
- TV-Seiten sind in Viewport-Einheiten gebaut (overscan-sicher). `/table` passt zusätzlich Schriftgröße und Spaltenzahl per Messung an, damit alles ohne Scrollen passt (`fitFont`/`fitMatches` in `table.js`) — nicht schätzen. `/results` ebenso: alle Höhen sind `calc(X*var(--rs))`, `fit()` in `results.js` verkleinert `--rs`.
- `/control` hält nur Eingabe-UI-State; das `awaiting`-Muster leert Eingabefelder erst, wenn der nächste STATE kommt (bei ERROR bleibt die Eingabe stehen).

**Tests:** `render.js` ist ein Browser-Skript und wird in den Tests per `node:vm`-Sandbox (`{ window: {} }`) geladen. `test/server.test.js` startet einen echten Server auf Port 0 mit temporärer `state.json` und spricht per `ws` mit ihm.
