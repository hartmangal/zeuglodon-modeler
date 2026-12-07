import assert from 'node:assert'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { openZip, openFolder, openProject } from '../src/lazyproject.js';
import { encodeArray, decodeArray } from '../src/arraystore.js';
import { writeZip } from '../src/geoproj.js';
const shape = [20, 18, 40]; const data = Float32Array.from({ length: 20 * 18 * 40 }, (_, i) => Math.sin(i / 11) * 10 + (i % 5));
const files = new Map(); for (const [id, opts] of [['cube', { chunks: [8, 8, 16], dir: 'cube.chunks' }], ['cubez', { chunks: [8, 8, 16], dir: 'cubez.chunks', codec: 'deflate' }]]) { const { desc, files: f } = await encodeArray(data, 'float32', shape, opts); files.set(`data/${id}.json`, new TextEncoder().encode(JSON.stringify(desc))); for (const [n, b] of f) files.set(`data/${n}`, b); }
const now = new Date().toISOString(); files.set('project.json', new TextEncoder().encode(JSON.stringify({ format: 'geoproj', formatVersion: '1.0.0-draft3', project: { name: 't', uuid: 'u', created: now, modified: now }, crs: { kind: 'local', xyUnit: 'm' }, items: [{ id: 'cube', type: 'seismic3d', name: 'c', array: 'data/cube.json' }, { id: 'cubez', type: 'seismic3d', name: 'cz', array: 'data/cubez.json' }] })));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lz-')); fs.writeFileSync(path.join(tmp, 'p.zip'), writeZip(files));
const src = await openZip(await fs.openAsBlob(path.join(tmp, 'p.zip'))); const pr = await openProject(src); assert.deepStrictEqual(pr.validation.errors, []);
for (const id of ['cube', 'cubez']) { const reg = [[3, 11], [2, 5], [7, 33]]; const part = await pr.region(`data/${id}.json`, reg); const exp = []; for (let i = 3; i < 11; i++) for (let j = 2; j < 5; j++) for (let k = 7; k < 33; k++) exp.push(data[(i * 18 + j) * 40 + k]); assert.deepStrictEqual(Array.from(part), exp, id); assert.deepStrictEqual(await pr.verify(`data/${id}.json`), []); }
// folder source gives the same
const fm = new Map([...files].map(([k, v]) => [k, new Blob([v])])); const pf = await openProject(openFolder(fm)); assert.deepStrictEqual(Array.from(await pf.region('data/cube.json', [[0, 2], [0, 2], [0, 3]])), Array.from(await pr.region('data/cube.json', [[0, 2], [0, 2], [0, 3]])));
// open reads nothing but manifest+descriptors: count reads
let reads = []; const spy = { ...src, read: async (n, o) => { reads.push(n); return src.read(n, o); } }; await openProject(spy); assert.deepStrictEqual(reads.sort(), ['data/cube.json', 'data/cubez.json', 'project.json']);
// bad zips
await assert.rejects(() => openZip(new Blob([new Uint8Array(100)])), /not a zip/); 
console.log('all lazy tests passed');
