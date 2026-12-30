// Quadtree streaming: 2 m detail around the jeep, 64 m on the horizon, everything built in workers.
import * as THREE from 'three';
import { terrainMaterial, roadMaterial, structureMaterial, waterMaterial } from './materials.js';

const N = 64, BASE = 128, LEVELS = 5;             // 128 m … 4096 m chunks

function gridIndex() {
  const o = [], w = N + 1, id = (i, j) => j * w + i; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) o.push(id(i, j), id(i, j + 1), id(i + 1, j), id(i + 1, j), id(i, j + 1), id(i + 1, j + 1));
  let s = w * w; for (let e = 0; e < 4; e++, s += w) for (let k = 0; k < N; k++) { const a = e === 0 ? id(k, 0) : e === 1 ? id(k, N) : e === 2 ? id(0, k) : id(N, k), b = e === 0 ? id(k + 1, 0) : e === 1 ? id(k + 1, N) : e === 2 ? id(0, k + 1) : id(N, k + 1), c = s + k, d = c + 1; e === 0 || e === 3 ? o.push(a, b, c, b, d, c) : o.push(a, c, b, b, c, d); }
  return new THREE.BufferAttribute(new Uint16Array(o), 1);
}

export class Terrain {
  constructor(scene, trees, meta, workers) {
    this.scene = scene; this.trees = trees; this.meta = meta; this.workers = workers; this.nodes = new Map(); this.idx = gridIndex(); this.jobs = new Map(); this.busy = workers.map(() => 0); this.id = 1; this.detail = 1.55; this.treeQ = 1;
    this.mat = { t: terrainMaterial(), r: roadMaterial(), s: structureMaterial(), w: waterMaterial(), l: new THREE.LineBasicMaterial({ color: 0x15161a, transparent: true, opacity: .75 }) };
    workers.forEach((w, i) => { w.onmessage = ({ data }) => { this.busy[i]--; const cb = this.jobs.get(data.id); this.jobs.delete(data.id); cb?.(data); }; });
    const S = BASE << LEVELS; this.roots = []; for (let z = Math.floor(meta.z0 / S) * S; z < meta.z1; z += S) for (let x = Math.floor(meta.x0 / S) * S; x < meta.x1; x += S) this.roots.push([x, z]);
    this.queue = []; this.stats = { chunks: 0 };
  }
  job(msg, cb) { let k = 0; for (let i = 1; i < this.busy.length; i++) if (this.busy[i] < this.busy[k]) k = i; this.busy[k]++; msg.id = this.id++; this.jobs.set(msg.id, cb); this.workers[k].postMessage(msg); }

  update(cam) {
    const want = [], C = cam.position, tick = this.tick = (this.tick || 0) + 1;
    const visit = (x, z, l) => {                                // returns true when this square is fully covered on screen
      const S = BASE << l, key = l + ':' + x + ':' + z, n = this.nodes.get(key), dx = Math.max(x - C.x, 0, C.x - x - S), dz = Math.max(z - C.z, 0, C.z - z - S), y0 = n?.ready ? Math.max(n.min - C.y, 0, C.y - n.max) : 0, d = Math.hypot(dx, dz, y0);
      const split = l > 0 && d < S * this.detail * (l === 1 ? .9 : 1);
      if (split) {
        const h = S / 2, kids = [[x, z], [x + h, z], [x, z + h], [x + h, z + h]], ok = kids.map(([a, b]) => visit(a, b, l - 1)); if (ok.every(Boolean)) return true;
        // children still loading: keep showing the parent, hide partial children
        if (n?.ready) { kids.forEach(([a, b]) => this.hide(a, b, l - 1)); this.show(n, tick); return true; } if (!n) want.push([d * .5, key, x, z, l]); return false;
      }
      if (n?.ready) { this.show(n, tick); return true; } if (!n) want.push([d, key, x, z, l]); return false;
    };
    for (const [x, z] of this.roots) visit(x, z, LEVELS);
    want.sort((a, b) => a[0] - b[0]); this.pending = want.length + this.jobs.size;
    for (const [, key, x, z, l] of want) { if (this.jobs.size >= this.workers.length * 2) break; const n = { x, z, l, key, used: tick }; this.nodes.set(key, n); this.job({ x, z, size: BASE << l, level: l, q: this.treeQ }, m => this.finish(n, m.chunk)); }
    for (const [key, n] of this.nodes) { if (n.group) n.group.visible = n.shown === tick; if (n.ready && n.shown !== tick && tick - (n.shown || n.used) > 240) { this.free(n); this.nodes.delete(key); } }
  }
  show(n, t) { n.shown = t; }
  hide(x, z, l) { const n = this.nodes.get(l + ':' + x + ':' + z); if (n) { n.shown = 0; n.used = this.tick; } if (l > 0) { const h = (BASE << l) / 2; for (const [a, b] of [[x, z], [x + h, z], [x, z + h], [x + h, z + h]]) if (n || l > 1) this.hide(a, b, l - 1); } }

  finish(n, c) {
    if (!this.nodes.has(n.key)) return; const S = BASE << n.l, g = n.group = new THREE.Group(), sphere = new THREE.Sphere(new THREE.Vector3(S / 2, (c.min + c.max) / 2 + 6, S / 2), Math.hypot(S * .71, (c.max - c.min) / 2 + 26)); g.position.set(n.x, 0, n.z); g.visible = false; n.min = c.min; n.max = c.max;
    const A = (a, k, norm) => { const b = new THREE.BufferAttribute(a, k, !!norm); b.onUpload(function () { this.array = null; }); return b; }, geo = (at, index) => { const q = new THREE.BufferGeometry(); for (const k in at) q.setAttribute(k, at[k]); if (index) q.setIndex(index); q.boundingSphere = sphere; return q; };
    const mesh = (q, m, cast) => { const o = new THREE.Mesh(q, m); o.receiveShadow = true; o.castShadow = !!cast; o.matrixAutoUpdate = false; g.add(o); return o; };
    n.count = c.terrain.p.length / 3; mesh(geo({ position: A(c.terrain.p, 3), normal: A(c.terrain.n, 4, 1), splat: A(c.terrain.s, 4, 1) }, this.idx), this.mat.t, n.l === 0);
    if (c.road) mesh(geo({ position: A(c.road.p, 3), normal: A(c.road.n, 4, 1), road: A(c.road.a, 4) }, A(c.road.i, 1)), this.mat.r).renderOrder = 1;
    if (c.houses) mesh(geo({ position: A(c.houses.p, 3), normal: A(c.houses.n, 4, 1), uv: A(c.houses.u, 2), tint: A(c.houses.c, 4, 1) }, A(c.houses.i, 1)), this.mat.s, n.l <= 1);
    if (c.water) { const q = geo({ position: A(c.water.p, 3), road: A(c.water.a, 4) }, A(c.water.i, 1)); q.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(c.water.p.length).fill(0).map((_, i) => +(i % 3 === 1)), 3)); mesh(q, this.mat.w).renderOrder = 2; }
    if (c.wires) { const l = new THREE.LineSegments(geo({ position: A(c.wires, 3) }), this.mat.l); g.add(l); }
    if (c.trees) { if (n.l <= 1) n.trees = c.trees; const t = this.trees.chunk(c.trees, sphere); g.add(t); }
    this.scene.add(g); g.updateMatrixWorld(true); n.ready = true; n.used = this.tick; this.stats.chunks++;
  }
  free(n) { this.scene.remove(n.group); n.group.traverse(o => { if (o.geometry) { if (o.geometry.index === this.idx) o.geometry.index = null; if (o.geometry.isInstancedBufferGeometry) { o.geometry.index = null; delete o.geometry.attributes.position; delete o.geometry.attributes.normal; } o.geometry.dispose(); } }); n.group = null; this.stats.chunks--; }
  nearChunks(p, r) { const o = []; for (const n of this.nodes.values()) if (n.ready && n.trees && n.shown === this.tick) { const S = BASE << n.l; if (p.x > n.x - r && p.x < n.x + S + r && p.z > n.z - r && p.z < n.z + S + r) o.push(n); } return o; }
}
