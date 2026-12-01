# Darts-WM — Projektkontext für Claude Code

## Quelle der Wahrheit
Die vollständige Spezifikation ist `claude/Technische-Spezifikation.md` — sie ist verbindlich; bei Konflikten gewinnt die Spec. Die fertigen UI-Layouts liegen in `ui-templates/` und sind das Ausgangs-Markup der drei Oberflächen (Binding-Map in Spec-Abschnitt 15).

## Stack & Regeln
- Node.js ≥ 20. **Nur `express` + `ws`** als Laufzeit-Abhängigkeiten — keine weiteren Pakete, keine Cloud-/Bezahldienste.
- Tests mit eingebautem `node:test`.
- Frontends: Vanilla HTML/CSS/JS. Anzeigen sind „dumm" — sie rendern ausschließlich den empfangenen STATE.
- `control` ist die **einzige** Schreib-Oberfläche.

## Arbeitsweise
- In Phasen bauen (Spec-Abschnitt 12), nicht alles auf einmal:
  1. Engine (`x01`, `checkout`, `standings`, `tournament`) **testgetrieben** gegen die Pflicht-Testfälle (Spec-Abschnitt 13) — `npm test` grün.
  2. State + Commands + Server/WebSocket (Datenmodell Abschnitt 7, Protokoll Abschnitt 8).
  3. Oberflächen aus den Templates übernehmen und per `ws-client.js` an den STATE hängen.
- **UNDO** und die **Finish-Dart-Abfrage** sind Pflicht, nicht optional.
- Nach jeder grünen Phase committen.

## Befehle (von Claude Code anzulegen)
- `npm test` — Unit-Tests der Engine
- `npm start` — Server (Port aus `config.json`)