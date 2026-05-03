import { readFileSync, readdirSync, statSync, mkdirSync, writeFileSync, existsSync } from 'fs';
import { join, relative, basename, dirname } from 'path';

const ROOT = process.env.WIKI_DIR || process.cwd();
const WIKI = join(ROOT, 'wiki');
const REPORT_DIR = join(ROOT, 'schema/lint-reports');
const REPORT_FILE = join(REPORT_DIR, '2026-05-02.md');
const TODAY = new Date('2026-05-02');

// ── helpers ──────────────────────────────────────────────────────────────────

function walkMd(dir, results = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walkMd(full, results);
    else if (entry.endsWith('.md')) results.push(full);
  }
  return results;
}

function parseFrontmatter(content) {
  const m = content.match(/^---\n([\s\S]*?)\n---/);
  if (!m) return {};
  const fm = {};
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^(\w[\w_-]*):\s*(.+)/);
    if (kv) fm[kv[1]] = kv[2].trim();
    // sources array
    const arr = line.match(/^sources:\s*\[(.+)\]/);
    if (arr) fm.sources = arr[1].split(',').map(s => s.trim().replace(/['"]/g, ''));
  }
  // multi-line sources list
  if (!fm.sources) {
    const srcBlock = m[1].match(/^sources:\s*\n((?:\s+-\s*.+\n?)+)/m);
    if (srcBlock) {
      fm.sources = srcBlock[1].split('\n').map(l => l.replace(/^\s*-\s*/, '').trim()).filter(Boolean);
    }
  }
  return fm;
}

function extractWikilinks(content) {
  const links = [];
  const re = /\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g;
  let m;
  while ((m = re.exec(content)) !== null) {
    links.push(m[1].trim().replace(/\.md$/, ''));
  }
  return links;
}

function wikiPathFor(target) {
  // search wiki/**/<target>.md
  const candidates = [
    join(WIKI, target + '.md'),
    join(WIKI, 'concepts', target + '.md'),
    join(WIKI, 'entities', target + '.md'),
    join(WIKI, 'summaries', target + '.md'),
    join(WIKI, 'overviews', target + '.md'),
  ];
  return candidates.find(p => existsSync(p)) || null;
}

function daysSince(dateStr) {
  const d = new Date(dateStr);
  if (isNaN(d)) return null;
  return Math.floor((TODAY - d) / 86400000);
}

function fmtPath(p) {
  return relative(ROOT, p).replace(/\\/g, '/');
}

// ── load all pages ────────────────────────────────────────────────────────────

const allPages = walkMd(WIKI);
const pageSet = new Set(allPages.map(p => basename(p, '.md')));

// build full content map
const pageData = allPages.map(p => {
  const content = readFileSync(p, 'utf8');
  const fm = parseFrontmatter(content);
  const links = extractWikilinks(content);
  return { path: p, content, fm, links };
});

// ── 1. Orphan pages ───────────────────────────────────────────────────────────

const EXCLUDE_ORPHAN = new Set(['index', 'HOME', 'README']);
const referenced = new Set();
for (const { links } of pageData) {
  for (const l of links) referenced.add(l);
}
// also add index.md links
const indexContent = readFileSync(join(ROOT, 'index.md'), 'utf8');
for (const l of extractWikilinks(indexContent)) referenced.add(l);

const orphans = pageData
  .filter(({ path }) => {
    const name = basename(path, '.md');
    return !EXCLUDE_ORPHAN.has(name) && !referenced.has(name);
  })
  .map(({ path }) => fmtPath(path));

// ── 2. Broken wikilinks ───────────────────────────────────────────────────────

const brokenLinks = [];
for (const { path, links } of pageData) {
  for (const target of links) {
    if (!wikiPathFor(target)) {
      brokenLinks.push({ from: fmtPath(path), target });
    }
  }
}

// ── 3. Stale pages (concepts + entities only, updated > 90 days) ──────────────

const STALE_DIRS = ['concepts', 'entities'];
const stalePages = pageData
  .filter(({ path }) => STALE_DIRS.some(d => path.includes('/' + d + '/') || path.includes('\\' + d + '\\')))
  .map(({ path, fm }) => ({ path: fmtPath(path), updated: fm.updated, days: daysSince(fm.updated) }))
  .filter(({ days }) => days !== null && days > 90);

// ── 4. Missing raw sources ────────────────────────────────────────────────────

const missingSources = [];
for (const { path, fm } of pageData) {
  if (!fm.sources) continue;
  const sources = Array.isArray(fm.sources) ? fm.sources : [fm.sources];
  for (const src of sources) {
    if (src.startsWith('raw/')) {
      const full = join(ROOT, src);
      if (!existsSync(full)) {
        missingSources.push({ page: fmtPath(path), source: src });
      }
    }
  }
}

// ── 5. Wikilink frequency map ─────────────────────────────────────────────────

const freq = {};
for (const { links } of pageData) {
  for (const l of links) freq[l] = (freq[l] || 0) + 1;
}
const freqTop30 = Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, 30);

// ── 6. 7b Concept gap ─────────────────────────────────────────────────────────

const conceptGaps = freqTop30
  .concat(Object.entries(freq).filter(([k, v]) => v >= 2).sort((a, b) => b[1] - a[1]).slice(30))
  .filter(([target, count]) => {
    if (count < 2) return false;
    const conceptPath = join(WIKI, 'concepts', target + '.md');
    return !existsSync(conceptPath);
  });
// deduplicate
const conceptGapUniq = [...new Map(conceptGaps.map(e => [e[0], e])).values()];

// ── 7. 7c Stale claim candidates ──────────────────────────────────────────────

const YEAR_RE = /20(1\d|2[0-3])/g;
const VER_RE = /v\d+\.\d+/gi;
const staleClaims = [];
for (const { path, content } of pageData) {
  if (!STALE_DIRS.some(d => path.includes('/' + d + '/') || path.includes('\\' + d + '\\'))) continue;
  const lines = content.split('\n');
  lines.forEach((line, i) => {
    if (line.startsWith('---') || line.startsWith('updated:') || line.startsWith('created:')) return;
    const yearHits = [...line.matchAll(YEAR_RE)];
    const verHits = [...line.matchAll(VER_RE)];
    if (yearHits.length || verHits.length) {
      staleClaims.push({ page: fmtPath(path), line: i + 1, text: line.trim().slice(0, 120) });
    }
  });
}

// ── 8. index.md drift ────────────────────────────────────────────────────────

const indexLinks = extractWikilinks(indexContent);
const actualByDir = {};
for (const p of allPages) {
  const rel = relative(WIKI, p).replace(/\\/g, '/');
  const dir = rel.includes('/') ? rel.split('/')[0] : 'root';
  actualByDir[dir] = (actualByDir[dir] || 0) + 1;
}
const indexLinkCount = indexLinks.length;
const actualTotal = allPages.length;

// ── build report ──────────────────────────────────────────────────────────────

mkdirSync(REPORT_DIR, { recursive: true });

const lines = [
  `# Wiki Lint Report — 2026-05-02`,
  ``,
  `掃描時間：2026-05-02 | 掃描頁面：${allPages.length} | 工作目錄：knowledge-wiki`,
  ``,
  `---`,
  ``,
  `## 1. 孤立頁面（Orphan Pages）`,
  ``,
  `**計數：${orphans.length}**`,
  ``,
  ...orphans.map(p => `- ${p}`),
  ``,
  `---`,
  ``,
  `## 2. 斷裂 Wikilink（Broken Links）`,
  ``,
  `**計數：${brokenLinks.length}**`,
  ``,
  ...brokenLinks.map(({ from, target }) => `- \`${from}\` → [[${target}]]`),
  ``,
  `---`,
  ``,
  `## 3. 過期頁面（Stale > 90 天，concepts/entities）`,
  ``,
  `**計數：${stalePages.length}**`,
  ``,
  ...stalePages.map(({ path, updated, days }) => `- \`${path}\`  updated: ${updated || '未設定'} (${days ?? '?'} 天前)`),
  ``,
  `---`,
  ``,
  `## 4. 缺少原始檔（Missing Raw Sources）`,
  ``,
  `**計數：${missingSources.length}**`,
  ``,
  ...missingSources.map(({ page, source }) => `- \`${page}\`  → \`${source}\``),
  ``,
  `---`,
  ``,
  `## 5. Wikilink 頻率表（前 30）`,
  ``,
  `| target | count |`,
  `|--------|-------|`,
  ...freqTop30.map(([t, c]) => `| ${t} | ${c} |`),
  ``,
  `---`,
  ``,
  `## 6. 7b 概念缺口候選（Concept Gap）`,
  ``,
  `**計數：${conceptGapUniq.length}**（出現 ≥ 2 次但無 concepts/<target>.md）`,
  ``,
  `| target | 引用次數 |`,
  `|--------|---------|`,
  ...conceptGapUniq.map(([t, c]) => `| ${t} | ${c} |`),
  ``,
  `---`,
  ``,
  `## 7. 7c 過期聲明候選（Stale Claims，concepts/entities）`,
  ``,
  `**計數：${staleClaims.length} 行**`,
  ``,
  ...staleClaims.map(({ page, line, text }) => `- \`${page}:${line}\`  \`${text}\``),
  ``,
  `---`,
  ``,
  `## 8. index.md 漂移（Index Drift）`,
  ``,
  `| 項目 | 數量 |`,
  `|------|------|`,
  `| index.md 中 [[...]] wikilink 數 | ${indexLinkCount} |`,
  `| wiki/ 實際 .md 檔案數 | ${actualTotal} |`,
  `| 差值 | ${indexLinkCount - actualTotal} |`,
  ``,
  `**各子目錄實際頁面數：**`,
  ``,
  ...Object.entries(actualByDir).sort().map(([d, c]) => `- ${d}: ${c}`),
  ``,
  `---`,
  ``,
  `## 總結`,
  ``,
  `| 項目 | 數量 |`,
  `|------|------|`,
  `| 孤立頁面 | ${orphans.length} |`,
  `| 斷裂 wikilink | ${brokenLinks.length} |`,
  `| 過期頁面（>90天） | ${stalePages.length} |`,
  `| 缺少原始檔 | ${missingSources.length} |`,
  `| 7b 概念缺口候選 | ${conceptGapUniq.length} |`,
  `| 7c 過期聲明候選行 | ${staleClaims.length} |`,
  `| index.md 漂移（差值） | ${indexLinkCount - actualTotal} |`,
  ``,
];

writeFileSync(REPORT_FILE, lines.join('\n'), 'utf8');
console.log(`Lint scan complete: schema/lint-reports/2026-05-02.md`);
