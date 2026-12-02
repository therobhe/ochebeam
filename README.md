# ochecast

Selbstgehostete Web-App für ein Darts-Turnier im Heimnetz: **X01, jeder gegen jeden**, mit Scoring-Engine, Tabelle und Live-Anzeigen auf mehreren Fernsehern.

Der Server läuft auf einem Rechner. TVs, Handys und Laptops sind reine Browser-Clients und bekommen jeden Spielstand sofort per WebSocket. Keine Cloud, kein Konto, keine Bezahldienste: nur Node.js mit `express` und `ws`.

```
             ┌──────────────── Rechner (Server) ────────────────┐
  Eingabe →  │  /control  ──Commands──▶  Node-Server             │
             │                           Engine · state.json    │
             └───────────────┬───────────────────────────────────┘
                             │ voller STATE per WebSocket
         ┌───────────────────┼─────────────────────┐
         ▼                   ▼                     ▼
   /livescore           /lounge                /table
   Live-Score      Kamera + Score + Tabelle   Tabelle
                         ▲
                         └── Kamerabild direkt vom Handy (MJPEG)
```

## Oberflächen

| URL | Zweck | Schreibt? |
|---|---|---|
| `/control` | **Steuerpult**: Turnier einrichten, Partien wählen, Aufnahmen eintragen, Undo | ✅ einzige Schreib-Oberfläche |
| `/livescore` | Großer Live-Score der aktiven Partie (Rest, Legs, Ø, Checkout) | — |
| `/lounge` | Kamerabild vollflächig (zwei Kameras: Splitscreen Board/Spieler), Scoreboard-Block, Tabelle als Laufband | — |
| `/table` | Tabelle und Übersicht aller Spiele als eigene Seite (TV oder Handy) | — |
| `/results` | **Endergebnis** nach der letzten Partie: Champion und Abschlusstabelle | — |

Alle Anzeigen sind „dumm": Sie rendern nur den empfangenen Spielstand, verbinden sich nach TV-Standby oder WLAN-Aussetzern selbst neu und zeigen bei fehlender Verbindung „Keine Verbindung". Bei einer **180** zeigen `/livescore` und `/lounge` drei Sekunden lang ein pulsierendes Vollbild mit dem Namen des Werfers. Ist die **letzte Partie beendet**, schalten `/livescore` und `/lounge` von selbst auf das Endergebnis um. Wird das Ende per Undo zurückgenommen, kehren sie zur Partie zurück.

## Schnellstart

Voraussetzung: **Node.js ≥ 20**.

```bash
npm install
npm start
```

Beim Start gibt der Server alle Adressen aus, inklusive der LAN-IP für die TVs:

```
Darts-WM Server läuft auf Port 3000 (State: …/state.json)
  Control:   http://localhost:3000/control
  Panasonic: <server-ip>:3000/panasonic
  Lounge:    <server-ip>/lounge
  Tabelle:   <server-ip>/table
  Ergebnis:  <server-ip>/results
```

> **Wichtig:** Das Steuerpult auf dem Server-Rechner über **`localhost`** öffnen. Befehle werden aus Sicherheitsgründen nur von dort angenommen (siehe [Konfiguration](#konfiguration)).

## Konfiguration

`config.json` im Projektverzeichnis:

```json
{
  "port": 3000,
  "cameraStreamUrl": "http://<handy-ip>:8080/video",
  "playerCameraStreamUrl": "http://<player-cam-ip>:8080/video",
  "allowRemoteControl": false
}
```

| Feld | Bedeutung |
|---|---|
| `port` | HTTP- und WebSocket-Port. |
| `cameraStreamUrl` | **Board-Cam** für `/lounge`, am einfachsten MJPEG (z. B. aus einer IP-Webcam-App auf dem Handy). Das Bild geht direkt von der Kamera an den TV, nicht über den Server. Solange der Platzhalter mit `<…>` drinsteht, gilt die Kamera als nicht eingerichtet. |
| `playerCameraStreamUrl` | **Player Cam** (optional), gleiche Anforderungen wie oben. Liefern beide Kameras ein Bild, zeigt die Lounge einen Splitscreen (Board-Cam links, Player Cam rechts). Liefert nur eine ein Bild, läuft diese im Vollbild; liefert keine, steht dort „Kamerabild". Fällt eine Kamera aus oder kommt dazu, wechselt die Lounge automatisch. |
| `allowRemoteControl` | `false` (Standard): Nur Verbindungen vom Server-Rechner selbst dürfen Befehle senden. `true`: Steuern auch von anderen Geräten im Netz, z. B. einem Tablet. Dann kann jeder im WLAN mitschreiben. |

Umgebungsvariablen überschreiben die Datei: `PORT=4000` und `STATE_FILE=/pfad/zu/state.json`.

## Am Turniertag

1. **Server-Rechner:** Im Router eine feste LAN-IP reservieren (oder `<rechnername>.local` nutzen), damit die Lesezeichen auf den TVs gültig bleiben. Dann `npm start`.
2. **Kameras:** Board-Cam und ggf. Player Cam müssen einen MJPEG-Stream im LAN liefern (IP-Kamera oder IP-Kamera-App auf dem Handy); die URLs als `cameraStreamUrl` bzw. `playerCameraStreamUrl` eintragen. `config.json` wird nur beim Start gelesen: nach Änderungen den Server neu starten.
3. **TVs:** `http://<server-ip>:3000/livescore` bzw. `/lounge` einmal öffnen, als Startseite oder Lesezeichen speichern und im Vollbild- oder Kiosk-Modus anzeigen. Die Seiten sind in Viewport-Einheiten gebaut und overscan-sicher.
4. **Internet:** Die Schriften (Anton, Hanken Grotesk) kommen von Google Fonts. Ohne Internet funktioniert alles, sieht aber mit Systemschriften anders aus.

## Bedienung des Steuerpults

**Setup**
- **Turniername** eingeben. Er erscheint auf allen Anzeigen und im Browser-Tab; leer lassen für „Darts WM".
- Startscore wählen (**501 / 301 / 170**) und **Legs pro Partie** festlegen.
- Spieler hinzufügen. **Double-Out** ist pro Spieler einstellbar, Standard ist Single-Out. Spieler lassen sich umbenennen oder entfernen.
- **Turnier starten** erzeugt alle Paarungen, aufgeteilt in Runden, in denen jeder höchstens einmal spielt. Danach sind Spieler und Einstellungen fest.

**Spielbetrieb**
- Links eine **Partie anklicken** (nach Runden gruppiert). Sie wird damit auch auf allen Anzeigen gezeigt.
- Bei einer offenen Partie wählen, **wer Leg 1 anwirft**.
- **3-Dart-Summe** (0–180) eingeben und **Enter**. Ungültige Eingaben werden direkt angemerkt und nicht gesendet. Unmögliche Summen wie 179 werden mit Hinweis trotzdem eingetragen.
- Bringt eine Aufnahme den Rest auf 0, erscheint der **Finish-Dialog**: „Wie viele Darts?" mit den Tasten **1–3**. Die Angabe zählt nur für den Average. Unmögliche Werte sind gesperrt (170 geht nur mit 3 Darts).
- **Undo** (Button oder **⌘Z / Strg+Z** bei leerem Eingabefeld) nimmt immer genau einen Schritt zurück: einen offenen Finish, die letzte Aufnahme oder auch einen Leg-Wechsel bzw. ein Match-Ende. Mehrfach drücken geht zurück bis zum Partiebeginn.
- Unter der aktiven Partie steht die **Tabelle**.
- Ist die letzte Partie beendet, steht oben „Turnier beendet" und die Anzeigen zeigen das **Endergebnis**. Undo bleibt möglich und öffnet die letzte Partie wieder.

## Spielregeln

- **X01:** Eingabe ist die Summe der drei Darts pro Aufnahme. Wer am Wurf ist, wechselt nach jeder Aufnahme.
- **Bust:** Überwerfen (Rest < 0) oder, bei Double-Out, Rest 1. Die Aufnahme verfällt, der Rest bleibt, der Gegner ist dran. Für den Average zählt sie als 3 Darts mit 0 Punkten.
- **Finish:** Rest genau 0. Bei Double-Out kann die App nicht prüfen, ob der letzte Dart ein Double war. **Der Schreiber ist Schiedsrichter.**
- **Legs:** Jede Partie hat eine feste Anzahl Legs, die **immer komplett** gespielt wird. Bei gerader Anzahl ist ein **Remis** möglich.
- **Anwurf:** Leg 1 wird gewählt, danach wird strikt abgewechselt, unabhängig davon, wer das Leg gewonnen hat.
- **3-Dart-Average:** über die ganze Partie, `Punkte ÷ Darts × 3`.
- **Checkout-Vorschlag:** erscheint, sobald ein Spieler mit höchstens 3 Darts auschecken kann, unter Beachtung seiner Out-Regel. Weniger Darts gehen vor, dann der höchste erste Dart.
- **Tabelle:** Sieg 2, Remis 1, Niederlage 0 Punkte. Sortiert nach Punkten, dann Leg-Differenz, dann Name. Gleiche Punkte und gleiche Leg-Differenz teilen sich den Platz. Die Spalte **Spiele** zählt die beendeten Partien eines Spielers. Die Spalte **AVG** zeigt den Turnier-Average eines Spielers über alle bisher geworfenen Aufnahmen, inklusive der laufenden Partie; er fließt nicht in die Sortierung ein.

## Neues Turnier

Es gibt bewusst keinen Reset-Knopf. Für ein neues Turnier den Server stoppen, `state.json` löschen und neu starten.

Der Spielstand wird nach jeder Eingabe in `state.json` gesichert. Stürzt der Server ab oder wird der Rechner neu gestartet, geht es nach `npm start` genau dort weiter. Eine beschädigte Datei wird als `state.json.corrupt-<zeitstempel>` beiseitegelegt statt überschrieben.

## Entwicklung

```bash
npm test          # Unit- und Integrationstests (node:test, ohne Zusatzpakete)
npm start         # Server
npm run cmd -- <TYPE> ['<payload-json>'] [--full]   # einzelnen Befehl an den laufenden Server senden
```

`npm run cmd` steuert den Server ohne Oberfläche, praktisch zum Ausprobieren:

```bash
npm run cmd -- SETUP_TOURNAMENT '{"startScore":501,"legsPerMatch":2}'
npm run cmd -- ADD_PLAYER '{"name":"Anna","doubleOut":true}'
npm run cmd -- ADD_PLAYER '{"name":"Ben"}'
npm run cmd -- START_TOURNAMENT
npm run cmd -- SET_ACTIVE_MATCH '{"matchId":"m1"}'
npm run cmd -- START_MATCH '{"matchId":"m1"}'
npm run cmd -- ENTER_VISIT '{"matchId":"m1","sum":140}'
```

Den aktuellen Stand liefert `GET /api/state` als JSON.

### Projektstruktur

```
server/
  index.js            Express + WebSocket, Befehle verteilen, Broadcast, Persistenz
  state.js            Initialzustand, state.json laden/speichern, Client-Sicht
  commands.js         ein Handler je Befehl (atomar: Fehler ändern nichts)
  engine/             reine Spiellogik, ohne I/O
    x01.js            Bust/Finish, Summen-Validierung, Average
    checkout.js       Checkout-Vorschläge
    standings.js      Tabelle
    tournament.js     Paarungen, Leg-/Match-Ablauf, Finish-Abfrage, Undo
public/
  control/            Steuerpult
  livescore/          Live-Score
  lounge/             Kamera + Score + Tabellen-Laufband
  table/              Standalone-Tabelle
  results/            Endergebnis (Champion + Abschlusstabelle)
  shared/             ws-client.js, render.js, effects.js, styles.css
scripts/send.js       CLI für npm run cmd
test/                 Tests für Engine, Befehle, Server und Render-Logik
ui-templates/         ursprüngliche HTML-Layouts der Oberflächen
```

Die Frontends sind Vanilla HTML/CSS/JS als klassische ES2015-Skripte, ohne Module und ohne Build-Schritt, damit sie auch in älteren TV-Browsern laufen.

### WebSocket-Protokoll

Verbindung: `ws://<server>:<port>/ws?role=control` (Steuerpult) bzw. `?role=display` (Anzeigen).

- **Server → Client:** `{ "type": "STATE", "state": … }`, der volle Spielstand, beim Verbinden und nach jeder Änderung. Ein abgelehnter Befehl geht nur an den Absender zurück: `{ "type": "ERROR", "message": "…" }`. Alle 15 Sekunden kommt außerdem `{ "type": "HEARTBEAT" }`. Bleibt das 40 Sekunden aus, bauen die Seiten die Verbindung selbst neu auf, etwa wenn ein TV aus dem Standby kommt.
- **Client → Server** (nur `/control`): `{ "type": …, "payload": … }`
- **Schreibrecht:** nur `role=control` vom Server-Rechner selbst (oder mit `allowRemoteControl: true` von überall). Kommt die Verbindung aus einem Browser, muss die Seite vom Server stammen; eine andere Website im selben Browser kann also keine Befehle schicken.

| Befehl | Payload | Phase |
|---|---|---|
| `SETUP_TOURNAMENT` | `{ name?, startScore?, legsPerMatch? }` | Setup |
| `ADD_PLAYER` | `{ name, doubleOut? }` | Setup |
| `EDIT_PLAYER` | `{ playerId, name?, doubleOut? }` | Setup |
| `REMOVE_PLAYER` | `{ playerId }` | Setup |
| `START_TOURNAMENT` | `{}` | Setup |
| `SET_ACTIVE_MATCH` | `{ matchId }` (`null` = keine) | Turnier |
| `START_MATCH` | `{ matchId, firstLegStarterId? }` | Turnier |
| `ENTER_VISIT` | `{ matchId, sum }` | Turnier |
| `CONFIRM_CHECKOUT` | `{ matchId, dartsUsed }` | Turnier |
| `UNDO` | `{ matchId }` | Turnier |

Der gesendete Spielstand enthält zusätzlich abgeleitete Werte, damit die Anzeigen nichts selbst rechnen müssen: `match.averageA/B`, `currentLeg.checkoutA/B` und `currentLeg.pendingFinish.minDarts`. Die Leg-Historie `match.legs`, die serverseitig für Undo gebraucht wird, wird nicht mitgeschickt. Jede Tabellenzeile enthält `standings[].average` (Turnier-Average, `null` ohne Würfe). Jede Partie trägt außerdem ihre Spielrunde `match.round` (ab 1); ältere Spielstände ohne dieses Feld bekommen es beim Laden aus der Reihenfolge der Paarungen. `phase` ist `setup`, `running` oder `finished`. `finished` gilt, sobald alle Partien beendet sind; der Server leitet das nach jedem Befehl neu ab, sodass Undo wieder `running` ergibt.

## Fehlerbehebung

| Problem | Lösung |
|---|---|
| Steuerpult meldet „Nur /control auf dem Mac darf Befehle senden" | Über `http://localhost:<port>/control` öffnen, nicht über die LAN-IP. Oder `allowRemoteControl: true` setzen. |
| TV zeigt „Keine Verbindung" | Server läuft? Gleiches WLAN? Stimmt die IP? Die Seite verbindet sich selbst neu, sobald der Server erreichbar ist. |
| Kein Kamerabild in der Lounge (oder kein Splitscreen) | Läuft die Kamera bzw. Kamera-App? Stimmen `cameraStreamUrl` und `playerCameraStreamUrl`? Sie muss direkt auf den MJPEG-Stream zeigen (z. B. `…/video/mjpeg`), nicht auf die Startseite der App. HTTPS mit selbstsigniertem Zertifikat blockiert der Browser ohne Meldung, also in der App auf HTTP umstellen. Die URL im Browser des TVs direkt testen. Die Lounge versucht es alle 5 Sekunden erneut, für jede Kamera einzeln. |
| Port belegt | Anderen `port` in `config.json` eintragen oder `PORT=4000 npm start`. |
| Schriften sehen anders aus | Kein Internetzugang für Google Fonts. Funktional ohne Auswirkung. |
