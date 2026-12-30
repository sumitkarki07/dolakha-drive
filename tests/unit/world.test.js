import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs';
import { WorldData, hash2 } from '../../src/world/worldData.js';
const b = fs.readFileSync('public/data/world.bin'), W = new WorldData(JSON.parse(fs.readFileSync('public/data/world.json')), b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
const P = n => W.meta.places.find(p => p.en === n);
test('real elevations of the towns', () => {
  for (const [n, h, tol] of [['Charikot', 1940, 80], ['Jiri', 1900, 80], ['Kalinchowk Temple', 3780, 90], ['Kuri Village', 3300, 120]]) { const v = W.natural(P(n).x, P(n).z); assert.ok(Math.abs(v - h) < tol, `${n} ${v}`); }
});
test('roads are flat across and continuous along', () => {
  let bad = 0, n = 0;
  for (let e = 0; e < W.nRoads; e += 7) { const E = W.edges[e]; if (E.len < 30) continue; for (let s = 5; s < E.len - 5; s += 9) { const p = W.along(E, s); if (W.pb[p.seg] || W.pb[p.seg + 1]) continue; const l = W.height(p.x - p.dz * 1.4, p.z + p.dx * 1.4), r = W.height(p.x + p.dz * 1.4, p.z - p.dx * 1.4); n++; if (Math.abs(l - r) > .5) bad++; } }
  assert.ok(bad / n < .02, `cross-slope problems ${bad}/${n}`);
});
test('highway grades are drivable', () => {
  let long = 0, steep = 0; for (const e of W.edges) if (!e.river && e.c <= 1) for (let i = e.first; i < e.first + e.n - 1; i++) { const l = Math.hypot(W.px[i + 1] - W.px[i], W.pz[i + 1] - W.pz[i]); long++; if (Math.abs(W.ph[i + 1] - W.ph[i]) / l > .2) steep++; }
  assert.ok(steep / long < .02, `${steep}/${long}`);
});
test('GPS connects the major towns with plausible distances', () => {
  const km = (a, b) => { const r = W.route(P(a).x, P(a).z, P(b).x, P(b).z); assert.ok(r, a + '→' + b); let d = 0; for (let i = 1; i < r.length; i++) d += Math.hypot(r[i][0] - r[i - 1][0], r[i][1] - r[i - 1][1]); assert.ok(Math.hypot(r[0][0] - P(a).x, r[0][1] - P(a).z) < 200); return d / 1000; };
  const r = { kuri: km('Charikot', 'Kuri Village'), mp: km('Charikot', 'Mainapokhari'), jiri: km('Mainapokhari', 'Jiri') }; console.log(r);
  assert.ok(r.kuri > 11 && r.kuri < 30); assert.ok(r.mp > 14 && r.mp < 45); assert.ok(r.jiri > 12 && r.jiri < 40);
});
test('height() is fast enough to stream', () => { const t = performance.now(); let s = 0; for (let i = 0; i < 65 * 65 * 4; i++) s += W.height(i % 130, (i / 130) | 0); const us = (performance.now() - t) / (65 * 65 * 4) * 1000; console.log('µs per height', us.toFixed(2)); assert.ok(us < 60 && s); });
test('hash is in range', () => { for (let i = -50; i < 50; i++) { const h = hash2(i, i * 3); assert.ok(h >= 0 && h < 1); } });
