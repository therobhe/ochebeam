/**
 * Domain error raised by the engine (invalid input, illegal state transition).
 * The message is meant to be shown in /control.
 * Anything else (TypeError etc.) is a programming error.
 */
export class EngineError extends Error {
  constructor(message) {
    super(message);
    this.name = 'EngineError';
  }
}
