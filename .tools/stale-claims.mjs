import { readFileSync, readdirSync, statSync } from 'fs';
import { join, relative } from 'path';

const YEAR_RE = /20(1[0-9]|2[0-3])/g;
const VER_RE = /v\d+\.\d+/gi;

function walk(dir, res = []) {
  for (const e of readdirSync(dir)) {
    const f = join(dir, e);
    if (statSync(f).isDirectory()) walk(f, res);
    else if (e.endsWith('.md')) res.push(f);
  }
  return res;
}

const pages = walk('wiki').filter(p => p.includes('concepts') || p.includes('entities'));
const claims = [];
for (const p of pages) {
  const lines = readFileSync(p, 'utf8').split('\n');
  lines.forEach((line, i) => {
    const t = line.trim();
    if (t.startsWith('---') || /^(updated|created|sources|tags|title|type|confidence|depth|reuse_score|entity_type):/.test(t)) return;
    const y = [...line.matchAll(YEAR_RE)];
    const v = [...line.matchAll(VER_RE)];
    if (y.length || v.length) {
      claims.push({ file: relative('.', p).replace(/\\/g, '/'), line: i + 1, text: t.slice(0, 100) });
    }
  });
}
console.log('7c stale claim candidates:', claims.length);
claims.forEach(c => console.log(`${c.file}:${c.line} | ${c.text}`));
