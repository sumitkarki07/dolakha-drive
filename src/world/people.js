// People and animals of the hill towns: walkers, shopkeepers, students, doko porters, cows, goats, dogs and hens.
// A small pool follows the player along the real roads. Limbs swing in the vertex shader, one draw call per kind.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const SKIN = 0, TOP = 1, LOW = 2, DARK = 3, WARM = 4, BASKET = 5, LEGL = 1, LEGR = 2, ARML = 3, ARMR = 4, BROLLY = 5;
class Body {
  constructor() { this.g = []; }
  put(g, slot, limb, pivot, x = 0, y = 0, z = 0, rx = 0, rz = 0) { g = g.index ? g.toNonIndexed() : g; g.deleteAttribute('uv'); if (rx) g.rotateX(rx); if (rz) g.rotateZ(rz); g.translate(x, y, z); const n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([slot, limb, pivot], i * 3); g.setAttribute('part', new THREE.BufferAttribute(a, 3)); this.g.push(g); return this; }
  cap(r, l, ...a) { return this.put(new THREE.CapsuleGeometry(r, l, 3, 7), ...a); }
  cone(r1, r2, h, ...a) { return this.put(new THREE.CylinderGeometry(r1, r2, h, 9), ...a); }
  ball(r, ...a) { return this.put(new THREE.SphereGeometry(r, 9, 7), ...a); }
  done() { return mergeGeometries(this.g); }
}
function human(k) {
  const b = new Body(), skirt = k === 'woman';
  for (const [s, L] of [[-1, LEGL], [1, LEGR]]) { b.cap(.075, .68, skirt ? SKIN : LOW, L, .86, s * .09, .46, 0); b.put(new THREE.BoxGeometry(.1, .07, .24), DARK, L, .86, s * .09, .04, .04); }
  if (skirt) b.cone(.15, .27, .66, LOW, 0, 0, 0, .62, 0);
  b.put(new THREE.CapsuleGeometry(.165, .3, 4, 9).scale(1.12, 1, .74), TOP, 0, 0, 0, 1.13, 0); b.cone(.17, skirt ? .22 : .19, .22, TOP, 0, 0, 0, .87, 0);
  for (const [s, A] of [[-1, ARML], [1, ARMR]]) { b.cap(.05, .22, TOP, A, 1.34, s * .235, 1.2, 0, 0, s * .1); b.cap(.04, .2, SKIN, A, 1.34, s * .26, .94, .02, 0, s * .04); }
  b.cone(.05, .055, .1, SKIN, 0, 0, 0, 1.42, 0); b.put(new THREE.SphereGeometry(.112, 10, 8).scale(.92, 1.14, 1), SKIN, 0, 0, 0, 1.56, .01); b.put(new THREE.SphereGeometry(.12, 10, 6, 0, 6.3, 0, 1.75).scale(.96, 1.1, 1.04), DARK, 0, 0, 0, 1.575, -.018, -.25);
  if (k === 'man') b.cone(.098, .118, .1, WARM, 0, 0, 0, 1.69, 0, -.1);                       // Dhaka topi
  if (skirt) { b.ball(.06, DARK, 0, 0, 0, 1.55, -.13); b.put(new THREE.CylinderGeometry(.19, .235, .34, 10, 1, true, -1.2, 3.2), WARM, 0, 0, 0, 1.24, 0); }   // bun and shawl
  if (k === 'student') b.put(new THREE.BoxGeometry(.29, .38, .15), WARM, 0, 0, 0, 1.16, -.2);
  if (k === 'porter') { b.cone(.29, .15, .62, BASKET, 0, 0, 0, 1.16, -.34, -.14); b.ball(.25, WARM, 0, 0, 0, 1.47, -.38); b.put(new THREE.TorusGeometry(.125, .014, 4, 14), BASKET, 0, 0, 0, 1.63, -.01, 1.35); }     // doko carried on a namlo
  b.cone(.008, .008, .8, DARK, BROLLY, 1.5, .24, 1.72, .12); b.put(new THREE.ConeGeometry(.55, .2, 10, 1, true), DARK, BROLLY, 1.5, .1, 2.1, .1);
  return b.done();
}
function beast(k) {
  const b = new Body(), [L, H, R] = { cow: [1.15, .98, .3], goat: [.5, .5, .15], dog: [.46, .4, .11] }[k], hip = H - R * .4, leg = R * .26;
  b.put(new THREE.CapsuleGeometry(R, L * .72, 4, 10).rotateX(Math.PI / 2).scale(.86, 1, 1), TOP, 0, 0, 0, H, 0);
  for (const [x, z, l] of [[-1, 1, LEGL], [1, 1, LEGR], [-1, -1, LEGR], [1, -1, LEGL]]) b.cone(leg * 1.2, leg * .75, hip, l === LEGL || z > 0 ? TOP : TOP, l, hip, x * R * .52, hip / 2, z * L * .42);
  const up = k === 'cow' ? -.62 * R : 0; b.cone(R * .42, R * .66, R * 1.5, TOP, 0, 0, 0, H + R * .75 + up, L * .62, k === 'cow' ? 1.15 : .75); b.put(new THREE.CapsuleGeometry(R * .34, R * .8, 3, 8).rotateX(k === 'cow' ? 2.2 : 1.75), TOP, 0, 0, 0, H + R * 1.3 + up, L * .62 + R * 1.05); b.ball(R * .26, k === 'cow' ? WARM : DARK, 0, 0, 0, H + R * (k === 'cow' ? .95 : 1.2) + up, L * .62 + R * (k === 'cow' ? 1.5 : 1.72));
  for (const s of [-1, 1]) { b.put(new THREE.ConeGeometry(R * .13, R * .55, 5), TOP, 0, 0, s * R * .42, H + R * 1.5 + up, L * .62 + R * .7, 0, -s * 1.3); if (k !== 'dog') b.put(new THREE.ConeGeometry(R * .07, R * .75, 6), BASKET, 0, 0, s * R * .2, H + R * 1.95 + up, L * .62 + R * .62, k === 'goat' ? -.6 : 0, -s * .35); }
  b.cone(R * .07, R * .05, k === 'dog' ? R * 2 : R * 1.7, k === 'cow' ? DARK : TOP, 0, 0, 0, k === 'dog' ? H + R * .9 : H - R * .4, -L * .5 - R * .35, k === 'dog' ? -.6 : .12); return b.done();
}
function hen() { const b = new Body(); b.put(new THREE.SphereGeometry(.12, 8, 6).scale(.8, .9, 1.25), TOP, 0, 0, 0, .2, 0); b.put(new THREE.ConeGeometry(.09, .2, 6), TOP, 0, 0, 0, .3, -.15, -.9); b.ball(.05, TOP, 0, 0, 0, .37, .12); b.put(new THREE.BoxGeometry(.015, .05, .07), WARM, 0, 0, 0, .43, .12); for (const [s, l] of [[-1, 1], [1, 2]]) b.cone(.01, .01, .12, BASKET, l, .12, s * .04, .06, 0); return b.done(); }

const C = h => { const c = new THREE.Color(h), l = c.r * .3 + c.g * .59 + c.b * .11; return c.lerp(new THREE.Color(l, l, l), .3).multiplyScalar(.8); }, pick = a => a[Math.random() * a.length | 0];
const LOOK = {
  man: { top: [0x4a5a6b, 0x7a3b32, 0x3f4a3a, 0x8c8577, 0x2c3440, 0xa8562f, 0xd5cfc0], low: [0x2b2f38, 0x4a4438, 0x6d6655, 0x20242c], warm: [0xb5405a, 0xc97a3a, 0x7a4a8c, 0xd9cfc0] },
  woman: { top: [0xb3203a, 0xc2356f, 0x1f7a4c, 0xd9762b, 0x7b2b7e, 0x2a5fa8], low: [0xa81e34, 0x8c2458, 0x1f5c4a, 0xc9582a, 0x31406e, 0xd4a52a], warm: [0xd9a441, 0xe8d9c0, 0x3c7a8c, 0xb0305a] },
  student: { top: [0xa9c4e0, 0xe4e8ec], low: [0x1c2a4a, 0x26324e], warm: [0xc23a2a, 0x2a5a9c, 0x222831, 0x3f7a4a] },
  porter: { top: [0x5a5348, 0x7a4a36, 0x47566a], low: [0x3c3a36, 0x55503f], warm: [0x4f7a2c, 0x6a8c34, 0xb08a4a] },
  cow: { top: [0x17151a, 0x5e3520, 0x9c6238, 0x3a2419, 0xb08050, 0x17151a], low: [0], warm: [0xc99a86] }, goat: { top: [0x26221f, 0x8c6a48, 0xd6cdbf], low: [0], warm: [0] }, dog: { top: [0x9c7248, 0x2a2623, 0xc9a878], low: [0], warm: [0] }, hen: { top: [0x9c4a22, 0xd9cdb8, 0x3a2a22], low: [0], warm: [0xc22a20] },
};
const MIX = ['woman', 'man', 'student', 'woman', 'man', 'cow', 'porter', 'man', 'woman', 'dog', 'student', 'hen', 'student', 'goat', 'woman', 'man', 'hen', 'goat', 'cow', 'man'], SPEED = { man: 1.25, woman: 1.15, student: 1.35, porter: .85, cow: .45, goat: .6, dog: 1.1, hen: .35 }, STAY = { man: .5, woman: .45, student: .2, porter: .1, cow: .6, goat: .6, dog: .5, hen: .5 };

export class People {
  constructor(scene, W, count = 60) {
    this.W = W; this.u = { uT: { value: 0 }, uRainy: { value: 0 } }; const mat = this.mat = new THREE.MeshLambertMaterial(); mat.customProgramCacheKey = () => 'people';
    mat.onBeforeCompile = s => {
      Object.assign(s.uniforms, this.u);
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
attribute vec3 part, iTop, iLow, iWarm; attribute vec4 iAct; uniform float uT, uRainy; varying vec3 vC;`).replace('#include <begin_vertex>', `vec3 transformed = position; { float l = part.y, a = 0., sw = sin(iAct.x) * iAct.y; if (l == 1.) a = sw * .55; else if (l == 2.) a = -sw * .55; else if (l == 3.) a = -sw * .45; else if (l == 4.) a = mix(mix(sw * .45, -2.75 + sin(uT * 9.) * .22, iAct.z), -1.2, uRainy * (1. - iAct.z));
 if (l == 5.) transformed *= step(.5, uRainy); else if (l > 0.) { float c = cos(a), n = sin(a); vec2 q = vec2(transformed.y - part.z, transformed.z); transformed.y = part.z + q.x * c - q.y * n; transformed.z = q.x * n + q.y * c; }
 transformed.y += abs(sw) * .025; float k = part.x; vC = k == 0. ? mix(vec3(.38, .2, .12), vec3(.62, .37, .23), iAct.w) : k == 1. ? iTop : k == 2. ? iLow : k == 3. ? vec3(.018, .016, .016) : k == 4. ? iWarm : vec3(.42, .29, .13); }`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vC;').replace('#include <map_fragment>', 'diffuseColor.rgb = vC;');
    };
    this.list = Array.from({ length: count }, (_, i) => ({ kind: MIX[i % MIX.length], live: false, wait: 0, a: {}, x: 0, z: 0, px: 0, pz: 0, ph: Math.random() * 6 })); this.kinds = {};
    for (const k of new Set(this.list.map(p => p.kind))) {
      const l = this.list.filter(p => p.kind === k), g = ['man', 'woman', 'student', 'porter'].includes(k) ? human(k) : k === 'hen' ? hen() : beast(k), m = new THREE.InstancedMesh(g, mat, l.length); l.forEach((p, i) => { p.i = i; p.m = m; });
      for (const [n, s] of [['iTop', 3], ['iLow', 3], ['iWarm', 3], ['iAct', 4]]) g.setAttribute(n, new THREE.InstancedBufferAttribute(new Float32Array(l.length * s), s)); m.frustumCulled = false; m.castShadow = m.receiveShadow = true; for (let i = 0; i < l.length; i++) m.setMatrixAt(i, new THREE.Matrix4().makeScale(0, 0, 0)); scene.add(m); this.kinds[k] = m;
    }
    this.t = 0; if (W.meta.runway) this._herd(scene, W);
  }
  /** The Jiri farm herd, grazing on the old airstrip. */
  _herd(scene, W) {
    const g = beast('cow'), n = 34, m = new THREE.InstancedMesh(g, this.mat, n), R = W.meta.runway, act = new Float32Array(n * 4); for (const k of ['iTop', 'iLow', 'iWarm']) g.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('iAct', new THREE.InstancedBufferAttribute(act, 4)); const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0), box = new THREE.Box3();
    const rnd = (i, k) => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); }; let i = 0; for (let k = 0; i < n && k < 400; k++) { const a = R[k % (R.length - 1)], b = R[k % (R.length - 1) + 1], t = .25 + rnd(k, 1) * .5, x = a[0] + (b[0] - a[0]) * t + (rnd(k, 2) - .5) * 110, z = a[1] + (b[1] - a[1]) * t + (rnd(k, 3) - .5) * 70; const q = W.nearest(x, z); if (q.seg >= 0 && q.e < 5) continue; const y = W.height(x, z); box.expandByPoint(new THREE.Vector3(x, y, z)); m.setMatrixAt(i, M.compose(new THREE.Vector3(x, y, z), Q.setFromAxisAngle(Y, rnd(k, 4) * 6.28), new THREE.Vector3().setScalar(.85 + rnd(k, 5) * .3))); const c = C(LOOK.cow.top[k % 6]), w = C(0xc99a86); g.attributes.iTop.setXYZ(i, c.r, c.g, c.b); g.attributes.iWarm.setXYZ(i, w.r, w.g, w.b); i++; }
    m.count = i; m.castShadow = m.receiveShadow = true; box.expandByScalar(4); m.boundingSphere = box.getBoundingSphere(new THREE.Sphere()); scene.add(m); this.herd = m;
  }
  _spawn(p, c, first) {
    const W = this.W;
    for (let k = 0; k < 5; k++) {
      const a = Math.random() * 6.283, r = first ? 8 + Math.random() * 110 : 75 + Math.random() * 65, x = c.x + Math.sin(a) * r, z = c.z + Math.cos(a) * r, q = W.nearest(x, z, false, true); if (q.seg < 0) continue; const e = W.edges[W.pe[q.seg]]; if (e.len < 12) continue;
      let homes = 0; W.buildingsIn(x - 32, z - 32, x + 32, z + 32, () => homes++); if (Math.random() > (homes > 3 ? 1 : homes ? .5 : .1)) continue;
      const s = Math.min(e.len - 1, Math.max(1, (q.seg - e.first) / Math.max(1, e.n - 1) * e.len)); W.along(e, s, p.a); if (this.list.some(o => o !== p && o.live && (o.x - p.a.x) ** 2 + (o.z - p.a.z) ** 2 < 36 && Math.random() < .93)) continue;
      const L = LOOK[p.kind], S = p.kind === 'student' ? .8 + Math.random() * .16 : p.kind === 'woman' ? .9 + Math.random() * .08 : p.kind === 'cow' ? .85 + Math.random() * .25 : .94 + Math.random() * .1, still = Math.random() < STAY[p.kind];
      Object.assign(p, { live: true, e, s, dir: Math.random() < .5 ? 1 : -1, side: Math.random() < .5 ? 1 : -1, off: e.w / 2 + .35 + Math.random() * .55, v: still ? 0 : SPEED[p.kind] * (.85 + Math.random() * .3), S, face: Math.random() * 1.6 - .8,  px: 0, pz: 0, friendly: Math.random() < .55, yaw: null, x: p.a.x, z: p.a.z });
      const g = p.m.geometry.attributes; for (const [n, l] of [['iTop', L.top], ['iLow', L.low], ['iWarm', L.warm]]) { const c = C(pick(l)); g[n].setXYZ(p.i, c.r, c.g, c.b); g[n].needsUpdate = true; } p.tone = Math.random(); return;
    }
  }
  update(dt, cam, jeep, { night = false, rain = 0, crowd = 1 } = {}) {
    this.t += dt; this.u.uT.value = this.t; this.u.uRainy.value = rain > .5 ? 1 : 0; const W = this.W, j = jeep.cur[0], sp = Math.abs(jeep.v), n = this.list.length * crowd * (night ? .3 : 1), first = this.t < 1.5 || !this.at || Math.hypot(this.at.x - j.x, this.at.z - j.z) > 60; this.at = { x: j.x, z: j.z };
    const M = this._m ??= new THREE.Matrix4(), Q = this._q ??= new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0); if (first) for (const p of this.list) { p.live = false; p.wait = 0; }
    this.list.forEach((p, i) => {
      if (p.live && ((p.x - j.x) ** 2 + (p.z - j.z) ** 2 > 165 ** 2 || i >= n)) { p.live = false; p.m.setMatrixAt(p.i, M.makeScale(0, 0, 0)); }
      if (!p.live) { if (i < n && this.t > p.wait) { this._spawn(p, j, first); p.wait = this.t + .3 + Math.random(); } if (!p.live) return; }
      p.s += p.v * p.dir * dt; if (p.s < 1 || p.s > p.e.len - 1) { p.dir *= -1; p.s = Math.max(1, Math.min(p.e.len - 1, p.s)); }
      const a = W.along(p.e, p.s, p.a); let x = a.x - a.dz * p.side * p.off, z = a.z + a.dx * p.side * p.off;
      // step out of the way of the jeep: always away from it, never under it
      let dx = x + p.px - j.x, dz = z + p.pz - j.z, d = Math.hypot(dx, dz) || 1; const f = jeep.fwd, along = dx * f.x + dz * f.z, lat = dx * f.z - dz * f.x, reach = Math.abs(along) < 2.6 + sp * .55 && Math.sign(along * jeep.v || 1) > -.5, need = 1.75; if (reach && Math.abs(lat) < need) { const w = (Math.sign(lat) || p.side) * (need - Math.abs(lat)) * Math.min(1, dt * 9); p.px += f.z * w; p.pz -= f.x * w; if (Math.abs(along) < 2.7 && Math.abs(lat) < 1.1) { const h = Math.sign(lat || 1) * (1.1 - Math.abs(lat)); p.px += f.z * h; p.pz -= f.x * h; } } else { const k = Math.exp(-dt * .8); p.px *= k; p.pz *= k; }
      x += p.px; z += p.pz; const want = p.v ? Math.atan2(a.dx * p.dir, a.dz * p.dir) : Math.atan2(a.dz * p.side, -a.dx * p.side) + p.face; let dy = want - (p.yaw ??= want); dy = Math.atan2(Math.sin(dy), Math.cos(dy)); p.yaw += dy * Math.min(1, dt * 5); p.x = x; p.z = z; const y = W.deck(x, z);
      p.ph += dt * (p.v ? 4.9 * p.v / p.S : 0) * (p.kind === 'hen' || p.kind === 'dog' ? 2 : 1); p.m.setMatrixAt(p.i, M.compose(P.set(x, y - .01, z), Q.setFromAxisAngle(Y, p.yaw), S.setScalar(p.S))); const hi = !p.v && p.friendly && d < 17 && (p.kind === 'student' || p.kind === 'woman' || p.kind === 'man'); p.wv = (p.wv || 0) + ((hi ? 1 : 0) - (p.wv || 0)) * Math.min(1, dt * 5); p.m.geometry.attributes.iAct.setXYZW(p.i, p.ph, p.v ? 1 : 0, p.wv, p.tone);
    });
    for (const m of Object.values(this.kinds)) { m.instanceMatrix.needsUpdate = true; m.geometry.attributes.iAct.needsUpdate = true; }
  }
}
