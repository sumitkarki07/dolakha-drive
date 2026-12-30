// Real-world data access shared by the main thread and the chunk workers.
// Local frame: metres, +x east, +z south, y = metres above sea level, origin = Charikot Buspark.

export const SURF = { ASPHALT: 0, GRAVEL: 1, DIRT: 2, ROUGH: 3, GROUND: 4 };
export const LC = { GRASS: 0, FOREST: 1, CROP: 2, SHRUB: 3, URBAN: 4, BARREN: 5, SNOW: 6 };
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// Integer hash, bit-identical to the GLSL version in materials.js (potholes must match physics and pixels).
export function hash2(x, y) {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
export function noise2(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
  return lerp(lerp(hash2(ix, iy), hash2(ix + 1, iy), u), lerp(hash2(ix, iy + 1), hash2(ix + 1, iy + 1), u), v);
}

const REACH = 26;          // how far a road can reshape the hillside
const HC = 32;             // spatial hash cell
const TERRACE = 2.1;       // height of one farm terrace

export class WorldData {
  constructor(meta, bin) {
    this.meta = meta;
    const A = (k, T) => new T(bin, meta.arrays[k][0], meta.arrays[k][1] / T.BYTES_PER_ELEMENT);
    [this.nx, this.nz, this.step] = meta.dem; this.x0 = meta.x0; this.z0 = meta.z0;
    this.dem = A('dem', Uint16Array); this.lc = A('lc', Uint8Array);
    this._lines(A('roadMeta', Uint8Array), A('roadPts', Int32Array), A('rivMeta', Uint8Array), A('rivPts', Int32Array));
    this.bStart = A('bStart', Uint32Array);
    const off = meta.arrays.bRec[0]; this.bCount = meta.arrays.bRec[1] / 8;
    this.b16 = new Uint16Array(bin, off, this.bCount * 4); this.b8 = new Uint8Array(bin, off, this.bCount * 8);
    this._hash();
    this.q = { h: 0, e: 1e9, seg: -1, t: 0, side: 0, base: 0, rh: 0, river: false };
  }

  _lines(rm, rp, vm, vp) {
    const parse = (m8, pts, river) => {
      const dv = new DataView(m8.buffer, m8.byteOffset, m8.byteLength), out = []; let p = 0;
      for (let o = 0; o < m8.byteLength; o += 16) {
        const n = dv.getUint16(o, true);
        out.push({ n, w: dv.getUint8(o + 2) === 255 ? 30 : dv.getUint8(o + 2) / 10, s: dv.getUint8(o + 3), c: dv.getUint8(o + 4), name: dv.getUint16(o + 6, true), a: dv.getUint32(o + 8, true), b: dv.getUint32(o + 12, true), src: p, river });
        p += n;
      }
      return { out, pts };
    };
    const R = parse(rm, rp, false), V = parse(vm, vp, true), total = (rp.length + vp.length) / 3;
    this.px = new Float32Array(total); this.pz = new Float32Array(total); this.ph = new Float32Array(total); this.pb = new Uint8Array(total);
    this.pe = new Uint16Array(total); this.edges = []; let k = 0;
    for (const set of [R, V]) for (const e of set.out) {
      e.first = k; e.id = this.edges.length; e.len = 0;
      for (let i = 0; i < e.n; i++, k++) {
        const o = (e.src + i) * 3, h = set.pts[o + 2];
        this.px[k] = set.pts[o] / 8 + this.x0; this.pz[k] = set.pts[o + 1] / 8 + this.z0;
        this.ph[k] = (h >> 1) / 16 + this.meta.hoff; this.pb[k] = h & 1; this.pe[k] = e.id;
        if (i) e.len += Math.hypot(this.px[k] - this.px[k - 1], this.pz[k] - this.pz[k - 1]);
      }
      this.edges.push(e);
    }
    this.nRoads = R.out.length; this.board = new Map((this.meta.boards || []).map((b, k) => [b[0], k]));   // building -> real name board
    this.nodes = new Map();                       // node id -> [edge index]
    for (const e of this.edges) if (!e.river) for (const n of [e.a, e.b]) { const l = this.nodes.get(n); l ? l.push(e.id) : this.nodes.set(n, [e.id]); }
    // the connected main network: GPS only ever routes on roads that lead somewhere
    let best = 0; const comp = new Map(); for (const n of this.nodes.keys()) { if (comp.has(n)) continue; const st = [n], id = n; let len = 0; comp.set(n, id); while (st.length) for (const k of this.nodes.get(st.pop())) { const e = this.edges[k]; len += e.len; for (const o of [e.a, e.b]) if (!comp.has(o)) { comp.set(o, id); st.push(o); } } if (len > best) { best = len; this.mainComp = id; } } this.comp = comp;
  }

  _hash() {                                       // compressed grid: segment ids per 32 m cell
    const w = this.hw = Math.ceil((this.meta.x1 - this.x0) / HC) + 1, h = this.hh = Math.ceil((this.meta.z1 - this.z0) / HC) + 1;
    const count = new Uint32Array(w * h + 1), each = f => {
      for (const e of this.edges) for (let i = e.first; i < e.first + e.n - 1; i++) {
        const r = REACH + e.w / 2, a = Math.max(0, ((Math.min(this.px[i], this.px[i + 1]) - r - this.x0) / HC) | 0), b = Math.min(w - 1, ((Math.max(this.px[i], this.px[i + 1]) + r - this.x0) / HC) | 0);
        const c = Math.max(0, ((Math.min(this.pz[i], this.pz[i + 1]) - r - this.z0) / HC) | 0), d = Math.min(h - 1, ((Math.max(this.pz[i], this.pz[i + 1]) + r - this.z0) / HC) | 0);
        for (let z = c; z <= d; z++) for (let x = a; x <= b; x++) f(z * w + x, i);
      }
    };
    each(c => count[c + 1]++); for (let i = 1; i < count.length; i++) count[i] += count[i - 1];
    const fill = count.slice(); this.hs = count; this.hi = new Uint32Array(count[w * h]); each((c, i) => { this.hi[fill[c]++] = i; });
  }

  /** Natural elevation: Catmull-Rom over the 30 m satellite DEM. */
  natural(x, z) {
    const fx = clamp((x - this.x0) / this.step, 1, this.nx - 3), fz = clamp((z - this.z0) / this.step, 1, this.nz - 3), ix = fx | 0, iz = fz | 0, t = fx - ix, s = fz - iz, D = this.dem, n = this.nx;
    const a0 = ((-t + 2) * t - 1) * t / 2, a1 = ((3 * t - 5) * t * t + 2) / 2, a2 = ((-3 * t + 4) * t + 1) * t / 2, a3 = (t - 1) * t * t / 2;
    const row = j => { const o = j * n + ix; return D[o - 1] * a0 + D[o] * a1 + D[o + 1] * a2 + D[o + 2] * a3; };
    const b0 = ((-s + 2) * s - 1) * s / 2, b1 = ((3 * s - 5) * s * s + 2) / 2, b2 = ((-3 * s + 4) * s + 1) * s / 2, b3 = (s - 1) * s * s / 2;
    return (row(iz - 1) * b0 + row(iz) * b1 + row(iz + 1) * b2 + row(iz + 2) * b3) / 16 + this.meta.hoff;
  }
  cover(x, z) { const [w, h, s] = this.meta.lc; return this.lc[clamp(((z - this.z0) / s) | 0, 0, h - 1) * w + clamp(((x - this.x0) / s) | 0, 0, w - 1)]; }
  /** Bilinear share (0..1) of one land-cover class, with a noisy border so 20 m pixels never show. */
  share(x, z, c) {
    x += (noise2(x * .06, z * .06) - .5) * 26; z += (noise2(x * .06 + 40, z * .06) - .5) * 26;
    const [w, h, s] = this.meta.lc, fx = clamp((x - this.x0) / s - .5, 0, w - 2), fz = clamp((z - this.z0) / s - .5, 0, h - 2), i = fx | 0, j = fz | 0, t = fx - i, u = fz - j, o = j * w + i, L = this.lc;
    return lerp(lerp(+(L[o] === c), +(L[o + 1] === c), t), lerp(+(L[o + w] === c), +(L[o + w + 1] === c), t), u);
  }

  /** Nearest road/river lookup. Fills and returns this.q. `terrain` skips bridge decks. */
  nearest(x, z, terrain = false, roadsOnly = false) {
    const q = this.q; q.e = 1e9; q.seg = -1; q.rh = 0;
    const cx = ((x - this.x0) / HC) | 0, cz = ((z - this.z0) / HC) | 0; if (cx < 0 || cz < 0 || cx >= this.hw || cz >= this.hh) return q;
    const c = cz * this.hw + cx, { px, pz, ph, pb, pe, edges } = this; let e2 = 1e9, h2 = 0;
    // two passes: the closest line, then the closest *other* line, so stacked hairpins blend smoothly
    for (let k = this.hs[c]; k < this.hs[c + 1]; k++) {
      const i = this.hi[k], e = edges[pe[i]]; if (roadsOnly && e.river) continue; if (terrain && pb[i] && pb[i + 1] && !e.river) continue;
      const ax = px[i], az = pz[i], dx = px[i + 1] - ax, dz = pz[i + 1] - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      const ex = x - ax - dx * t, ez = z - az - dz * t, d = Math.sqrt(ex * ex + ez * ez) - e.w / 2;
      if (d < q.e) { q.e = d; q.seg = i; q.t = t; q.side = Math.sign(ex * dz - ez * dx) * (d + e.w / 2); q.h = ph[i] + (ph[i + 1] - ph[i]) * t; q.river = e.river; }
    }
    if (q.seg < 0) return q;
    const s1 = q.seg, id1 = pe[s1];
    for (let k = this.hs[c]; k < this.hs[c + 1]; k++) {
      const i = this.hi[k], id = pe[i]; if (id === id1 && Math.abs(i - s1) < 6) continue; const e = edges[id]; if (roadsOnly && e.river) continue; if (terrain && pb[i] && pb[i + 1] && !e.river) continue;
      const ax = px[i], az = pz[i], dx = px[i + 1] - ax, dz = pz[i + 1] - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      const ex = x - ax - dx * t, ez = z - az - dz * t, d = Math.sqrt(ex * ex + ez * ez) - e.w / 2;
      if (d < e2) { e2 = d; h2 = ph[i] + (ph[i + 1] - ph[i]) * t; }
    }
    const w1 = 1 / (Math.max(q.e - .8, 0) + .25) ** 2, w2 = e2 < 1e8 ? 1 / (Math.max(e2 - .8, 0) + .25) ** 2 : 0;
    q.rh = (q.h * w1 + h2 * w2) / (w1 + w2); return q;
  }

  /** Ground height including cut-and-fill for roads, river beds and farm terraces. */
  height(x, z, detail = 1) {
    let b = this.natural(x, z); const q = this.nearest(x, z, true); q.base = b;
    if (q.e < .8) return q.rh;
    if (detail) {
      const crop = this.share(x, z, LC.CROP);
      if (crop > .02) { const f = b / TERRACE, i = Math.floor(f), r = f - i; b = lerp(b, (i + smooth(.62, 1, r)) * TERRACE, crop * .9); }
      const far = smooth(2, 14, q.e); b += ((noise2(x * .045, z * .045) - .5) * 2.2 + (noise2(x * .19, z * .19) - .5) * .55) * (1 - crop * .9) * far;
    }
    if (q.seg < 0) return b;
    const B = clamp(3.5 + 1.15 * Math.abs(q.rh - b), 5, REACH - 2), k = 1 - smooth(0, 1, (q.e - .8) / B);
    return lerp(b, q.rh, k);
  }
  /** Drivable height: like height() but standing on bridge decks. */
  deck(x, z) { const h = this.height(x, z), q = this.nearest(x, z, false, true); return q.seg >= 0 && q.e < .6 && (this.pb[q.seg] || this.pb[q.seg + 1]) ? Math.max(h, q.h) : h; }
  /** What the tyre is standing on. */
  surface(x, z) { const q = this.nearest(x, z, false, true); return q.seg >= 0 && q.e < .35 ? this.edges[this.pe[q.seg]].s : SURF.GROUND; }

  /** Small-scale bumps and potholes a tyre feels (metres). */
  bump(x, z, s) {
    const amp = [.008, .03, .05, .1, .075][s], n = (noise2(x * 1.1, z * 1.1) - .5) * amp + (noise2(x * .37 + 9, z * .37) - .5) * amp * 1.6 + (noise2(x * 3.1, z * 3.1) - .5) * amp * .35;
    return n - this.pothole(x, z, s) * [.05, .1, .11, .15, 0][s];
  }
  pothole(x, z, s) {
    if (s === SURF.GROUND) return 0;
    const cx = Math.floor(x / 5), cz = Math.floor(z / 5), r = hash2(cx, cz); if (r > [.05, .3, .38, .5][s]) return 0;
    const px = (cx + .3 + .4 * hash2(cx + 71, cz)) * 5, pz = (cz + .3 + .4 * hash2(cx, cz + 71)) * 5, rad = .5 + .8 * hash2(cx + 13, cz + 13);
    return 1 - smooth(.35, 1, Math.hypot(x - px, z - pz) / rad);
  }

  building(i) {
    const o = i * 4, b = i * 8, [cw, , cs] = this.meta.cell; let c = this._bc; // cell of building i
    if (c === undefined || i < this.bStart[c] || i >= this.bStart[c + 1]) { let lo = 0, hi = this.bStart.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; this.bStart[m] <= i ? lo = m : hi = m; } c = this._bc = lo; }
    const t = this.b8[b + 7];
    return { i, x: this.x0 + (c % cw) * cs + this.b16[o] / 100, z: this.z0 + ((c / cw) | 0) * cs + this.b16[o + 1] / 100, w: this.b8[b + 4] / 5, d: this.b8[b + 5] / 5, r: this.b8[b + 6] / 256 * Math.PI, dens: t & 7, road: !!(t & 8), kind: t >> 4 };
  }
  /** Calls f(building) for every building whose centre is in the box. */
  buildingsIn(ax, az, bx, bz, f) {
    const [cw, ch, cs] = this.meta.cell;
    for (let cz = Math.max(0, ((az - this.z0) / cs) | 0); cz <= Math.min(ch - 1, ((bz - this.z0) / cs) | 0); cz++) for (let cx = Math.max(0, ((ax - this.x0) / cs) | 0); cx <= Math.min(cw - 1, ((bx - this.x0) / cs) | 0); cx++) {
      const c = cz * cw + cx; for (let i = this.bStart[c]; i < this.bStart[c + 1]; i++) {
        const x = this.x0 + cx * cs + this.b16[i * 4] / 100, z = this.z0 + cz * cs + this.b16[i * 4 + 1] / 100; if (x >= ax && x < bx && z >= az && z < bz) { this._bc = c; f(this.building(i)); }
      }
    }
  }

  /** Point `s` metres along edge e. */
  along(e, s, out = {}) {
    let i = e.first, end = e.first + e.n - 1; const { px, pz, ph } = this;
    for (; i < end; i++) { const l = Math.hypot(px[i + 1] - px[i], pz[i + 1] - pz[i]); if (s <= l || i === end - 1) { const t = clamp(s / l, 0, 1); out.x = lerp(px[i], px[i + 1], t); out.z = lerp(pz[i], pz[i + 1], t); out.y = lerp(ph[i], ph[i + 1], t); out.dx = (px[i + 1] - px[i]) / l; out.dz = (pz[i + 1] - pz[i]) / l; out.dy = (ph[i + 1] - ph[i]) / l; out.seg = i; return out; } s -= l; }
    return out;
  }

  /** A* over the real road graph. Returns a flat list of [x,z] points, or null. */
  route(ax, az, bx, bz) {
    const near = (x, z) => { let best = 1e9, s = -1; for (let e = 0; e < this.nRoads; e++) { const E = this.edges[e]; if (this.comp.get(E.a) !== this.mainComp) continue; for (let i = E.first; i < E.first + E.n; i++) { const d = (this.px[i] - x) ** 2 + (this.pz[i] - z) ** 2; if (d < best) { best = d; s = i; } } } return s; };
    const s = near(ax, az), g = near(bx, bz), es = this.edges[this.pe[s]], eg = this.edges[this.pe[g]], cost = [1, 1, 1.15, 1.6, 1.6, 1.7, 1.8, 2.6];
    const pt = id => { const e = this.edges[this.nodes.get(id)[0]]; return e.a === id ? e.first : e.first + e.n - 1; };
    const H = n => { const p = pt(n); return Math.hypot(this.px[p] - bx, this.pz[p] - bz); };
    const dist = new Map(), from = new Map(), open = [], push = (n, d, f) => { if (d < (dist.get(n) ?? 1e12)) { dist.set(n, d); from.set(n, f); open.push([d + H(n), n]); let i = open.length - 1; while (i) { const p = (i - 1) >> 1; if (open[p][0] <= open[i][0]) break; [open[p], open[i]] = [open[i], open[p]]; i = p; } } };
    const slice = (i, j) => { const o = []; for (let k = i; i <= j ? k <= j : k >= j; k += i <= j ? 1 : -1) o.push([this.px[k], this.pz[k]]); return o; };
    if (es === eg) return slice(s, g);
    push(es.a, (s - es.first) * 10 * cost[es.c], null); push(es.b, (es.first + es.n - 1 - s) * 10 * cost[es.c], null);
    let bestEnd = null, bestD = 1e12; const done = new Set();
    while (open.length) {
      const [f, n] = open[0], last = open.pop(); if (open.length) { open[0] = last; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= open.length) break; if (c + 1 < open.length && open[c + 1][0] < open[c][0]) c++; if (open[c][0] >= open[i][0]) break; [open[c], open[i]] = [open[i], open[c]]; i = c; } }
      if (f > bestD) break; if (done.has(n)) continue; done.add(n); const d = dist.get(n);
      for (const [node, len] of [[eg.a, g - eg.first], [eg.b, eg.first + eg.n - 1 - g]]) if (node === n && d + len * 10 * cost[eg.c] < bestD) { bestD = d + len * 10 * cost[eg.c]; bestEnd = n; }
      for (const id of this.nodes.get(n)) { const e = this.edges[id], o = e.a === n ? e.b : e.a; if (!done.has(o)) push(o, d + e.len * cost[e.c], id); }
    }
    if (bestEnd === null) return null;
    let n = bestEnd; const parts = [slice(n === eg.a ? eg.first : eg.first + eg.n - 1, g)];
    for (let id; (id = from.get(n)) !== null;) { const e = this.edges[id], end = e.first + e.n - 1; if (e.b === n) { parts.push(slice(e.first, end)); n = e.a; } else { parts.push(slice(end, e.first)); n = e.b; } }
    parts.push(slice(s, n === es.a ? es.first : es.first + es.n - 1)); return parts.reverse().flat();
  }
}

export async function loadWorld(base, onProgress = () => { }) {
  const meta = await (await fetch(base + 'data/world.json')).json(), res = await fetch(base + 'data/world.bin'), total = meta.arrays.bRec[0] + meta.arrays.bRec[1];
  const buf = new Uint8Array(total), rd = res.body.getReader(); let n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; buf.set(value, n); n += value.length; onProgress(n / total); }
  return { meta, bin: buf.buffer };
}
