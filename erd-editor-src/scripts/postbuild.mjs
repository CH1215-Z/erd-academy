// After Vite: give every sample diagram its own /d/<id>/ page, and write
// "<path>.html" next to each "<path>/index.html" so static servers answer
// both /library and /library/.
import { readdirSync, statSync, copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const dist = new URL('../dist/', import.meta.url).pathname;

const src = readFileSync(new URL('../src/samples.js', import.meta.url), 'utf8');
const ids = [...src.slice(src.indexOf('export const SAMPLE_LIST')).matchAll(/id: '([A-Za-z0-9]+)'/g)].map((m) => m[1]);
const editor = join(dist, 'd', 'index.html');
for (const id of ids) {
  const dir = join(dist, 'd', id);
  if (!existsSync(join(dir, 'index.html'))) {
    mkdirSync(dir, { recursive: true });
    copyFileSync(editor, join(dir, 'index.html'));
  }
}

function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (!statSync(p).isDirectory() || name === 'assets') continue;
    const idx = join(p, 'index.html');
    if (existsSync(idx)) copyFileSync(idx, `${p}.html`);
    walk(p);
  }
}
walk(dist);
console.log(`postbuild: ${ids.length} sample pages, clean URLs written`);
