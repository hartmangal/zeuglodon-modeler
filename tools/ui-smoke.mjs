// Run: npm i jsdom (dev only, not shipped, not part of run-tests.sh), then: node tools/ui-smoke.mjs
// Headless UI smoke test: drives the real web/index.html + web/app.js in jsdom.
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const html = readFileSync(new URL('../web/index.html', import.meta.url), 'utf8');
const dom = new JSDOM(html, { url: 'http://localhost/web/index.html', pretendToBeVisual: false });
const { window } = dom;
globalThis.document = window.document;
globalThis.location = window.location;
globalThis.addEventListener = () => {};
globalThis.devicePixelRatio = 1;
window.HTMLCanvasElement.prototype.getContext = function () { return new Proxy({}, { get: () => () => {}, set: () => true }); };
window.HTMLAnchorElement.prototype.click = () => {};
URL.createObjectURL = () => 'blob:mock'; URL.revokeObjectURL = () => {};

const $ = (id) => window.document.getElementById(id);
const results = [];
const check = (name, cond, extra = '') => { results.push([name, !!cond, extra]); };

await import(new URL('../web/app.js', import.meta.url));

// 1. new project + build grid
$('newproj').onclick();
$('b-faults').value = '[{"axis":"i","index":10,"throw":25},{"axis":"j","index":8,"throw":10,"dip":60,"dipDir":-1},{"axis":"i","index":15,"throw":30,"listric":{"detach":1080}}]';
$('b-go').onclick();
check('build grid: no error', $('b-msg').className === 'ok', $('b-msg').textContent);
check('build grid message', /built in/.test($('b-msg').textContent), $('b-msg').textContent);

// 2. SGS
$('g-go').onclick();
check('sgs: ok', $('g-msg').className === 'ok' && /cells in/.test($('g-msg').textContent), $('g-msg').textContent);

// 3. volumetrics
$('v-go').onclick();
check('volumetrics: STOIIP shown', /STOIIP/.test($('v-out').textContent), $('v-out').textContent.slice(0, 120));
$('v-n').value = '50';
$('v-mc').onclick();
check('monte carlo: P90/P50/P10', /P90 .* P50 .* P10/s.test($('v-out').textContent), $('v-out').textContent.slice(0, 120));

// 4. PVT tables
$('f-go').onclick();
check('pvt: tables ready', $('f-msg').className === 'ok' && /bubble point/.test($('f-out').textContent), $('f-msg').textContent + ' | ' + $('f-out').textContent.slice(0, 100));

// 5. deck
$('d-go').onclick();
check('deck: built, checker clean', $('d-msg').className === 'ok' && !$('d-dldata').disabled, $('d-msg').textContent + ' | ' + $('d-out').textContent.slice(0, 160));

// 6. well: import LAS, compute path, block log
const las = `~VERSION INFORMATION
 VERS. 2.0 : CWLS LOG ASCII STANDARD -VERSION 2.0
~WELL INFORMATION
 STRT.M 1000 :START
 STOP.M 1100 :STOP
 NULL. -999.25 :NULL
 WELL. SMOKE1 :WELL
~CURVE INFORMATION
 DEPT.M :DEPTH
 PHIT. :POROSITY
~ASCII
1000 0.10
1020 0.14
1040 0.18
1060 0.22
1080 0.26
1100 0.20
`;
const enc = new TextEncoder().encode(las);
await $('w-las').onchange({ target: { files: [{ name: 'SMOKE1.las', arrayBuffer: async () => enc.buffer }] } });
check('well: LAS imported', /samples/.test($('w-info').textContent), $('w-info').textContent);
$('w-survey').value = '0,0,0\n1100,0,0';
$('w-path').onclick();
check('well: path computed', $('w-pathmsg').className === 'ok', $('w-pathmsg').textContent);
$('w-curve').value = '1';
$('w-block').onclick();
check('well: log blocked to property', $('w-blockmsg').className === 'ok', $('w-blockmsg').textContent);

// 6b. SGS conditioned on the blocked log
$('g-cond').value = [...$('g-cond').options].find((o) => /blocked/.test(o.text)).value;
$('g-name').value = 'PORO (SGS conditioned)';
$('g-go').onclick();
check('sgs conditioned: ok', $('g-msg').className === 'ok' && /conditioned on [1-9]/.test($('g-msg').textContent), $('g-msg').textContent);

// 7. export zip (exercises writeZip over all new items)
let exportOk = true; try { $('export').onclick(); } catch (e) { exportOk = false; results.push(['export', false, e.message]); }
check('export zip runs', exportOk);

// 8. validation panel reflects the final project
check('validation: no ERROR rows', !/ERROR/.test($('valid').textContent), $('valid').textContent.slice(0, 200));
check('items listed', $('items').children.length >= 4, String($('items').children.length));

let bad = 0;
for (const [name, ok, extra] of results) { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : '  -> ' + extra}`); }
console.log(bad ? `${bad} FAILED` : 'all ui smoke checks passed');
process.exit(bad ? 1 : 0);
