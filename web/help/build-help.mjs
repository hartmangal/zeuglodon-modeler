// Builds help/help.json from help/src/*.md and checks coverage against index.html. Node 20+, no dependencies.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const ver = /VER\s*=\s*'([^']+)'/.exec(readFileSync(join(root, 'src/workflows.js'), 'utf8'))?.[1];
const html = readFileSync(join(here, '..', 'index.html'), 'utf8');
const errors = [];
if (!ver) errors.push('VER not found in src/workflows.js');
const topics = [];
for (const f of readdirSync(join(here, 'src')).filter(f => f.endsWith('.md')).sort()) {
  const txt = readFileSync(join(here, 'src', f), 'utf8');
  const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(txt);
  if (!m) { errors.push(f + ': no front matter'); continue; }
  const fm = {};
  for (const line of m[1].split('\n')) { const i = line.indexOf(':'); if (i > 0) fm[line.slice(0, i).trim()] = line.slice(i + 1).trim(); }
  const list = s => (s || '').split(/[,\s]+/).filter(Boolean);
  const t = { id: fm.id, title: fm.title, type: fm.type, app_version: fm.app_version, reviewed: fm.reviewed || '',
    keywords: fm.keywords || '', related: list(fm.related), controls: list(fm.controls), body: m[2].trim() };
  if (t.id + '.md' !== f) errors.push(f + ': id does not match file name');
  if (!['workflow', 'action', 'concept', 'troubleshooting'].includes(t.type)) errors.push(f + ': bad type');
  if (ver && t.app_version !== ver && !t.reviewed) errors.push(f + ': app_version ' + t.app_version + ' is older than ' + ver + ' and not reviewed');
  topics.push(t);
}
const ids = new Set(topics.map(t => t.id));
for (const t of topics) for (const r of t.related) if (!ids.has(r)) errors.push(t.id + ': related topic missing: ' + r);
// controls in code
const used = new Set([...html.matchAll(/data-help-id="([^"]+)"/g)].map(m => m[1]));
const declared = new Set(topics.flatMap(t => t.controls));
for (const c of declared) if (!used.has(c)) errors.push('topic points to missing control: ' + c);
for (const c of used) if (!declared.has(c)) errors.push('control has no topic: ' + c);
// labels in bold must exist in index.html text
const plain = html.replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/g, ' ') + ' ' + [...html.matchAll(/placeholder="([^"]*)"/g)].map(m => m[1]).join(' ');
const norm = s => s.toLowerCase().replace(/\s+/g, ' ');
const hay = norm(plain + ' Help');
for (const t of topics) for (const m of t.body.matchAll(/\*\*([^*]+)\*\*/g)) if (!hay.includes(norm(m[1]))) errors.push(t.id + ': label not found in app: ' + m[1]);
// search tests
const tests = JSON.parse(readFileSync(join(here, 'tests/queries.json'), 'utf8'));
const score = (t, q) => { const w = q.toLowerCase().split(/\W+/).filter(Boolean); const hs = (t.title + ' ' + t.keywords).toLowerCase(), b = t.body.toLowerCase(); return w.reduce((s, x) => s + (hs.includes(x) ? 3 : 0) + (b.includes(x) ? 1 : 0), 0); };
for (const q of tests) { const top = [...topics].sort((a, b) => score(b, q.q) - score(a, q.q)).slice(0, 3).map(t => t.id); if (!top.includes(q.expect)) errors.push('search: "' + q.q + '" expected ' + q.expect + ' got ' + top.join(',')); }
if (errors.length) { console.error('help build FAILED:\n' + errors.map(e => ' - ' + e).join('\n')); process.exit(1); }
writeFileSync(join(here, 'help.json'), JSON.stringify({ app: 'resmodel', app_version: ver, help_version: 1, updated: new Date().toISOString().slice(0, 10), copyright: 'Copyright (c) 2026 Gal Hartman. All rights reserved.', topics }, null, 1));
console.log('help.json written: ' + topics.length + ' topics, version ' + ver);
