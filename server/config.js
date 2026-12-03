/**
 * Server configuration (config.json): defaults, loading, and writing the camera
 * URLs from the setup page. config.json lives in the data directory
 * (platform.js dataDir) and is created from the defaults on first start.
 */
import fs from 'node:fs';

export const DEFAULT_SERVER_CONFIG = Object.freeze({
  port: 3000,
  cameraStreamUrl: '', // board cam
  playerCameraStreamUrl: '', // player cam (optional, second camera for the split screen)
  // Commands are only accepted from connections on the host machine itself
  // (/control runs there). Set to true to control from other devices.
  allowRemoteControl: false,
});

/** The fields the setup page may change (POST /api/config). */
export const CAMERA_FIELDS = Object.freeze(['cameraStreamUrl', 'playerCameraStreamUrl']);

const MAX_URL_LENGTH = 2048;

/** Writes atomically (tmp + rename) so a crash never leaves a half-written file. */
function writeJson(file, data) {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`);
  fs.renameSync(tmp, file);
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    throw new Error(`${file} could not be read: ${err.message}`);
  }
}

/**
 * Reads config.json merged over the defaults. If the file is missing, it is
 * created from the defaults so there is something to edit next to the app;
 * if that fails (read-only folder), the server still starts with the defaults.
 * A broken file throws: silently replacing it would lose the user's settings.
 */
export function loadConfig(file, log = console) {
  if (!fs.existsSync(file)) {
    try {
      writeJson(file, DEFAULT_SERVER_CONFIG);
      log.log(`[config] Created ${file} with the default settings.`);
    } catch (err) {
      log.warn(`[config] Could not create ${file} (${err.message}), using the default settings.`);
    }
    return { ...DEFAULT_SERVER_CONFIG };
  }
  return { ...DEFAULT_SERVER_CONFIG, ...readJson(file) };
}

/**
 * Writes `changes` into config.json and returns the merged file contents.
 * Keys that are not changed (port, allowRemoteControl, unknown keys) stay as
 * they are in the file.
 */
export function updateConfigFile(file, changes) {
  const current = fs.existsSync(file) ? readJson(file) : { ...DEFAULT_SERVER_CONFIG };
  const next = { ...current, ...changes };
  writeJson(file, next);
  return next;
}

/**
 * Checks a camera URL from the setup page. Empty = no camera. Otherwise an
 * absolute http(s) URL — the lounge puts it straight into <img src>.
 * Returns the trimmed URL or throws an Error with a message for the user.
 */
export function validateStreamUrl(value) {
  if (typeof value !== 'string') throw new Error('The camera address must be text.');
  const url = value.trim();
  if (url === '') return '';
  if (url.length > MAX_URL_LENGTH) throw new Error('The camera address is too long.');
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`"${url}" is not a valid address. Example: http://192.168.1.23:8080/video`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('The camera address must start with http:// or https://.');
  }
  return url;
}
