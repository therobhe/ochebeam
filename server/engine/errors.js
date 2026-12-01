/**
 * Fachlicher Fehler der Engine (ungültige Eingabe, unzulässiger Zustandswechsel).
 * Die Message ist für die Anzeige in /control gedacht (deutsch).
 * Alles andere (TypeError o. ä.) ist ein Programmierfehler.
 */
export class EngineError extends Error {
  constructor(message) {
    super(message);
    this.name = 'EngineError';
  }
}
