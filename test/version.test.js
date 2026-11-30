import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { VERSION } from '../js/config.js';

const root = new URL('../', import.meta.url);

test('every local file reference carries the current version', () => {
  const files = readdirSync(new URL('js/', root)).filter((f) => f.endsWith('.js')).map((f) => 'js/' + f);
  let count = 0;
  for (const p of ['index.html', ...files]) {
    const text = readFileSync(new URL(p, root), 'utf8');
    const re = p.endsWith('.html') ? /(?:href|src)="((?:css|js)\/[^"]+)"/g : /from '(\.{1,2}\/[^']+)'/g;
    for (const m of text.matchAll(re)) {
      assert.ok(m[1].endsWith('?v=' + VERSION), p + ': ' + m[1]);
      count += 1;
    }
  }
  assert.ok(count >= 10);
});
