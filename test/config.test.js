import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_SERVER_CONFIG, loadConfig, updateConfigFile, validateStreamUrl } from '../server/config.js';

const silent = { log() {}, warn() {}, error() {} };

describe('config.json', () => {
  let dir;
  before(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'darts-cfg-'));
  });
  after(() => fs.rmSync(dir, { recursive: true }));

  test('missing → created from the defaults', () => {
    const file = path.join(dir, 'new.json');
    assert.deepEqual(loadConfig(file, silent), DEFAULT_SERVER_CONFIG);
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), DEFAULT_SERVER_CONFIG);
  });

  test('missing in a read-only place → defaults, no crash', () => {
    const warnings = [];
    const file = path.join(dir, 'no-such-dir', 'config.json');
    assert.deepEqual(loadConfig(file, { ...silent, warn: (m) => warnings.push(m) }), DEFAULT_SERVER_CONFIG);
    assert.equal(warnings.length, 1);
  });

  test('present → merged over the defaults', () => {
    const file = path.join(dir, 'partial.json');
    fs.writeFileSync(file, JSON.stringify({ port: 4000 }));
    assert.deepEqual(loadConfig(file, silent), { ...DEFAULT_SERVER_CONFIG, port: 4000 });
  });

  test('broken JSON → error naming the file (the settings are not silently replaced)', () => {
    const file = path.join(dir, 'broken.json');
    fs.writeFileSync(file, '{ "port": ');
    assert.throws(() => loadConfig(file, silent), /broken\.json could not be read/);
    assert.equal(fs.readFileSync(file, 'utf8'), '{ "port": ');
  });

  test('updateConfigFile changes only the given keys and leaves no temp file', () => {
    const file = path.join(dir, 'update.json');
    fs.writeFileSync(file, JSON.stringify({ port: 4000, allowRemoteControl: true, extra: 1 }));
    const next = updateConfigFile(file, { cameraStreamUrl: 'http://cam/video' });
    assert.deepEqual(next, { port: 4000, allowRemoteControl: true, extra: 1, cameraStreamUrl: 'http://cam/video' });
    assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), next);
    assert.equal(fs.existsSync(`${file}.tmp`), false);
  });

  test('config.default.json (shipped with the releases) matches the built-in defaults', () => {
    const shipped = JSON.parse(fs.readFileSync(new URL('../config.default.json', import.meta.url), 'utf8'));
    assert.deepEqual(shipped, DEFAULT_SERVER_CONFIG);
  });
});

describe('validateStreamUrl', () => {
  test('accepts http(s) URLs (trimmed) and empty (= no camera)', () => {
    assert.equal(validateStreamUrl(' http://192.168.1.23:8080/video '), 'http://192.168.1.23:8080/video');
    assert.equal(validateStreamUrl('https://cam.local/mjpeg'), 'https://cam.local/mjpeg');
    assert.equal(validateStreamUrl(''), '');
    assert.equal(validateStreamUrl('   '), '');
  });

  test('rejects other schemes, garbage, non-strings and overlong input', () => {
    for (const bad of ['javascript:alert(1)', 'ftp://cam/video', 'file:///etc/passwd', '192.168.1.23', 'http//x', null, 5, `http://x/${'a'.repeat(3000)}`]) {
      assert.throws(() => validateStreamUrl(bad), Error, String(bad).slice(0, 30));
    }
  });
});
