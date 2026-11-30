// Sets the version and stamps it on every local file reference, so browsers load a
// release as one set instead of reusing cached files from an older one.
//   npm run release            bumps the last number
//   npm run release 0.3.0      sets a version
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (p) => readFileSync(new URL(p, root), 'utf8');
const write = (p, s) => writeFileSync(new URL(p, root), s);

const VERSION_RE = /export const VERSION = '(\d+\.\d+\.\d+)';/;
const current = VERSION_RE.exec(read('js/config.js'))[1];
const [major, minor, patch] = current.split('.').map(Number);
const next = process.argv[2] || [major, minor, patch + 1].join('.');
if (!/^\d+\.\d+\.\d+$/.test(next)) throw new Error('Not a version: ' + next);

write('js/config.js', read('js/config.js').replace(VERSION_RE, `export const VERSION = '${next}';`));
for (const name of readdirSync(new URL('js/', root)).filter((f) => f.endsWith('.js'))) {
  const p = 'js/' + name;
  write(p, read(p).replace(/(from '\.{1,2}\/[^'?]+\.js)(?:\?v=[^']*)?'/g, `$1?v=${next}'`));
}
write('index.html', read('index.html').replace(/((?:href|src)="(?:css|js)\/[^"?]+)(?:\?v=[^"]*)?"/g, `$1?v=${next}"`));
console.log(current + ' -> ' + next);
