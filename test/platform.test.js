import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { dataDir, lanAddress, lanAddresses, isOwnAddress, browserCommand, openBrowser } from '../server/platform.js';

const INTERFACES = {
  lo0: [
    { address: '127.0.0.1', family: 'IPv4', internal: true },
    { address: '::1', family: 'IPv6', internal: true },
  ],
  en0: [
    { address: 'fe80::1', family: 'IPv6', internal: false },
    { address: '192.168.1.20', family: 'IPv4', internal: false },
  ],
  en1: [{ address: '10.0.0.5', family: 'IPv4', internal: false }],
};

describe('platform', () => {
  test('dataDir: next to the executable when packaged, otherwise the working directory', () => {
    const execPath = path.join(path.sep, 'apps', 'ochecast', 'ochecast');
    assert.equal(dataDir({ pkg: {}, execPath, cwd: () => '/home/x' }), path.dirname(execPath));
    assert.equal(dataDir({ execPath, cwd: () => '/home/x' }), '/home/x');
  });

  test('lanAddress: first non-internal IPv4; null without a network', () => {
    assert.deepEqual(lanAddresses(INTERFACES), ['192.168.1.20', '10.0.0.5']);
    assert.equal(lanAddress(INTERFACES), '192.168.1.20');
    assert.equal(lanAddress({ lo0: INTERFACES.lo0 }), null);
  });

  test('isOwnAddress: loopback and own interface addresses, in socket and URL notation', () => {
    for (const own of ['127.0.0.1', '::1', '[::1]', '::ffff:127.0.0.1', '192.168.1.20', '::ffff:192.168.1.20', '[fe80::1]']) {
      assert.equal(isOwnAddress(own, INTERFACES), true, own);
    }
    for (const foreign of ['192.168.1.99', 'evil.example', '', undefined]) {
      assert.equal(isOwnAddress(foreign, INTERFACES), false, String(foreign));
    }
  });

  test('browserCommand per operating system', () => {
    const url = 'http://192.168.1.20:3000/';
    assert.deepEqual(browserCommand(url, 'darwin'), { command: 'open', args: [url] });
    assert.deepEqual(browserCommand(url, 'win32'), { command: 'cmd', args: ['/c', 'start', '', url] });
    assert.deepEqual(browserCommand(url, 'linux'), { command: 'xdg-open', args: [url] });
  });

  test('openBrowser never throws: a missing browser only logs a hint', () => {
    const warnings = [];
    const log = { warn: (m) => warnings.push(m) };
    const child = Object.assign(new EventEmitter(), { unref() {} });
    openBrowser('http://x/', { log, platform: 'linux', spawnFn: () => child });
    child.emit('error', new Error('spawn xdg-open ENOENT'));
    openBrowser('http://x/', { log, spawnFn: () => { throw new Error('boom'); } });
    assert.equal(warnings.length, 2);
    assert.match(warnings[0], /Open http:\/\/x\/ yourself/);
  });
});
