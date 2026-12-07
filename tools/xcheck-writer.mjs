import fs from 'node:fs'; import { encodeArray } from '/downloads/resmodel/src/arraystore.js';
const shape=[10,9,20]; const d=Float32Array.from({length:1800},(_,i)=>Math.sin(i/5)*50+i%7); const {desc,files}=await encodeArray(d,'float32',shape,{chunks:[4,4,8],dir:'x.chunks'});
fs.mkdirSync('/tmp/xc',{recursive:true}); fs.writeFileSync('/tmp/xc/desc.json',JSON.stringify(desc)); for(const [n,b] of files){fs.mkdirSync('/tmp/xc/'+n.split('/')[0],{recursive:true}); fs.writeFileSync('/tmp/xc/'+n,b);} fs.writeFileSync('/tmp/xc/raw.bin',Buffer.from(d.buffer));
