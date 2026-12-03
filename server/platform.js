/**
 * Everything that depends on the machine the server runs on: where config.json and
 * state.json live, the LAN address the TVs use, and opening the browser at startup.
 */
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

/**
 * Directory for config.json and state.json. In the packaged app (pkg) the code sits
 * in a read-only snapshot, so the files go next to the executable; with
 * `npm start` they go into the directory the server was started from.
 */
export function dataDir(proc = process) {
  return proc.pkg ? path.dirname(proc.execPath) : proc.cwd();
}

/** All non-internal IPv4 addresses of this machine, in interface order. */
export function lanAddresses(interfaces = os.networkInterfaces()) {
  return Object.values(interfaces)
    .flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal)
    .map((i) => i.address);
}

/** The address the TVs should use: the first non-internal IPv4, or null without a network. */
export function lanAddress(interfaces = os.networkInterfaces()) {
  return lanAddresses(interfaces)[0] || null;
}

/**
 * Is `address` (a socket's remote address or a URL hostname) one of this machine's
 * own addresses — loopback or any interface? A connection from such an address
 * comes from a program on this machine, e.g. /control opened via the LAN IP.
 */
export function isOwnAddress(address, interfaces = os.networkInterfaces()) {
  if (!address) return false;
  const plain = String(address).replace(/^\[|\]$/g, '').replace(/^::ffff:/i, '').toLowerCase();
  if (plain === '127.0.0.1' || plain === '::1') return true;
  return Object.values(interfaces)
    .flat()
    .some((i) => i && i.address.toLowerCase() === plain);
}

/** The command that opens `url` in the default browser on `platform`. */
export function browserCommand(url, platform = process.platform) {
  if (platform === 'darwin') return { command: 'open', args: [url] };
  // `start` is a cmd builtin; its first quoted argument is the window title, hence ''.
  if (platform === 'win32') return { command: 'cmd', args: ['/c', 'start', '', url] };
  return { command: 'xdg-open', args: [url] };
}

/**
 * Opens `url` in the default browser. Never throws: without a browser
 * (e.g. a server without a desktop) only a hint is logged.
 */
export function openBrowser(url, { log = console, platform = process.platform, spawnFn = spawn } = {}) {
  const { command, args } = browserCommand(url, platform);
  const fail = (err) => log.warn(`[browser] Could not open the browser (${err.message}). Open ${url} yourself.`);
  try {
    const child = spawnFn(command, args, { detached: true, stdio: 'ignore', windowsHide: true });
    child.on('error', fail);
    child.unref();
  } catch (err) {
    fail(err);
  }
}
