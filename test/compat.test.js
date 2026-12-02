import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Die Anzeigen laufen auf TV-Browsern, die teils deutlich älter sind als Desktop-Browser.
// Diese Prüfung hält bekannte Stolpersteine aus public/ heraus.

const PUBLIC = new URL('../public/', import.meta.url).pathname;

function files(dir, pattern) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return files(full, pattern);
    return pattern.test(entry.name) ? [full] : [];
  });
}

test('kein CSS `inset:` — ältere TV-Browser ignorieren es (180-Overlay wurde zum Kasten oben links)', () => {
  const hits = [];
  for (const file of files(PUBLIC, /\.(css|html)$/)) {
    fs.readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
      // Eigenschaft `inset:` (nicht das Schlüsselwort in `box-shadow: inset …`)
      if (/(^|[;{\s])inset\s*:/.test(line)) hits.push(`${path.relative(PUBLIC, file)}:${i + 1}`);
    });
  }
  assert.deepEqual(hits, [], 'stattdessen top/right/bottom/left: 0 verwenden');
});

test('kein `fetch` in den Seiten-Skripten — fehlt in älteren TV-Browsern (z. B. Safari 10.0)', () => {
  const hits = [];
  for (const file of files(PUBLIC, /\.js$/)) {
    fs.readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
      if (/\bfetch\s*\(/.test(line)) hits.push(`${path.relative(PUBLIC, file)}:${i + 1}`);
    });
  }
  assert.deepEqual(hits, [], 'stattdessen XMLHttpRequest verwenden');
});
