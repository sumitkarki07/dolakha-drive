// Generate the tree species with the ez-tree package once, at build time, and store light-weight meshes.
//   node tools/bake_trees.mjs
import { createServer } from 'node:http'; import fs from 'node:fs'; import { createRequire } from 'node:module';
const require = createRequire(import.meta.url); let pw; try { pw = require('playwright'); } catch { pw = require('/opt/node22/lib/node_modules/playwright'); }
const page0 = `<script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js","three/":"/node_modules/three/"}}</script><script type="module">
import { Tree } from '/node_modules/@dgreenheck/ez-tree/build/ez-tree.es.js';
const mk=(preset,seed,f)=>{const t=new Tree();t.loadPreset(preset);t.options.seed=seed;f(t.options);t.generate();
 const g=m=>{const a=m.geometry.attributes;return{p:[...a.position.array],n:[...a.normal.array],u:[...a.uv.array],i:[...m.geometry.index.array]}};return{b:g(t.branchesMesh),l:g(t.leavesMesh)}};
window.out={
 pine:mk('Pine Medium',11,o=>{o.branch.children[0]=40;o.branch.start[1]=.5;o.branch.sections[0]=7;o.branch.segments[0]=7;o.branch.sections[1]=3;o.branch.segments[1]=3;o.leaves.count=9;o.leaves.size=4.6;o.leaves.angle=45}),
 pine2:mk('Pine Large',5,o=>{o.branch.children[0]=44;o.branch.sections[0]=7;o.branch.segments[0]=7;o.branch.sections[1]=3;o.branch.segments[1]=3;o.branch.start[1]=.56;o.leaves.count=9;o.leaves.size=4.8;o.leaves.angle=45}),
 oak:mk('Oak Medium',7,o=>{o.branch.levels=2;o.branch.children[0]=11;o.branch.children[1]=6;for(const k of[0,1,2]){o.branch.sections[k]=[7,4,3][k];o.branch.segments[k]=[7,4,3][k]};o.leaves.count=7;o.leaves.size=6.5}),
 bush:mk('Bush 1',3,o=>{for(const k of[0,1,2]){o.branch.sections[k]=3;o.branch.segments[k]=3};o.leaves.count=Math.min(o.leaves.count,5);o.leaves.size*=1.8})
};window.done=1</script>`;
const srv = createServer((q, r) => { if (q.url === '/') { r.setHeader('content-type', 'text/html'); return r.end(page0); } const p = '.' + q.url; if (!fs.existsSync(p)) { r.statusCode = 404; return r.end(); } r.setHeader('content-type', 'text/javascript'); r.end(fs.readFileSync(p)); }).listen(5199);
const b = await pw.chromium.launch(), p = await b.newPage(); p.on('pageerror', e => console.log(e.message)); p.on('console', m => console.log(m.text()));
await p.goto('http://localhost:5199/'); await p.waitForFunction('window.done', null, { timeout: 40000 }); const out = await p.evaluate('window.out'); await b.close(); srv.close();
const head = {}, bufs = []; let off = 0; const put = a => { const b = Buffer.from(a.buffer); bufs.push(b); const r = [off, a.length]; off += b.length; const pad = (4 - off % 4) % 4; if (pad) { bufs.push(Buffer.alloc(pad)); off += pad; } return r; };
const TALL = { pine: 17, pine2: 23, oak: 12, bush: 2.2 };
for (const [k, t] of Object.entries(out)) { let top = 0; for (let i = 1; i < t.l.p.length; i += 3) top = Math.max(top, t.l.p[i]); const s = TALL[k] / top; head[k] = {};
  for (const m of ['b', 'l']) { const g = t[m]; head[k][m] = { p: put(Float32Array.from(g.p, v => v * s)), n: put(Int8Array.from(g.n, v => Math.round(v * 127))), u: put(Float32Array.from(g.u)), i: put(Uint16Array.from(g.i)) }; } console.log(k, 'tris', t.b.i.length / 3, '+', t.l.i.length / 3); }
fs.writeFileSync('public/data/trees.bin', Buffer.concat(bufs)); fs.writeFileSync('src/trees.json', JSON.stringify(head)); console.log(off);
