import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// The displays run on TV browsers, some of them much older than desktop browsers.
// These checks keep known pitfalls out of public/.

const PUBLIC = new URL('../public/', import.meta.url).pathname;

function files(dir, pattern) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return files(full, pattern);
    return pattern.test(entry.name) ? [full] : [];
  });
}

test('no CSS `inset:` — older TV browsers ignore it (the 180 overlay became a box in the top left)', () => {
  const hits = [];
  for (const file of files(PUBLIC, /\.(css|html)$/)) {
    fs.readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
      // the `inset:` property (not the keyword in `box-shadow: inset …`)
      if (/(^|[;{\s])inset\s*:/.test(line)) hits.push(`${path.relative(PUBLIC, file)}:${i + 1}`);
    });
  }
  assert.deepEqual(hits, [], 'use top/right/bottom/left: 0 instead');
});

test('no `fetch` in the page scripts — older TV browsers lack it (e.g. Safari 10.0)', () => {
  const hits = [];
  for (const file of files(PUBLIC, /\.js$/)) {
    fs.readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
      if (/\bfetch\s*\(/.test(line)) hits.push(`${path.relative(PUBLIC, file)}:${i + 1}`);
    });
  }
  assert.deepEqual(hits, [], 'use XMLHttpRequest instead');
});

test('no external resources (CDNs, Google Fonts) — everything must work offline', () => {
  const hits = [];
  for (const file of files(PUBLIC, /\.(css|html)$/)) {
    fs.readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
      // src/href attributes and CSS url(…) that point at another host
      if (/(src|href)\s*=\s*["']?(https?:)?\/\/|url\(\s*["']?(https?:)?\/\//i.test(line)) {
        hits.push(`${path.relative(PUBLIC, file)}:${i + 1}`);
      }
    });
  }
  assert.deepEqual(hits, [], 'serve the file from public/ instead');
});
