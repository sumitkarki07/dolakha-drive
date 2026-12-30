// Builds everything inside one square of the world off the main thread:
// terrain grid, road ribbons, houses, poles, water and tree placement.
import { WorldData, LC, clamp, lerp, smooth, hash2, noise2 } from './worldData.js';

export const N = 64;                              // quads per chunk side
let W;

onmessage = ({ data: m }) => {
  if (m.init) { W = new WorldData(m.meta, m.bin); postMessage({ ready: true }); return; }
  if (m.phys) { const h = physTile(m.x, m.z, m.size, m.n); postMessage({ id: m.id, phys: h }, [h.buffer]); return; }
  const r = build(m.x, m.z, m.size, m.level, m.q), tr = []; const walk = o => { for (const k in o) { const v = o[k]; if (v && v.buffer) tr.push(v.buffer); else if (v && typeof v === 'object') walk(v); } }; walk(r);
  postMessage({ id: m.id, chunk: r }, tr);
};

function physTile(x0, z0, size, n) { const o = new Float32Array((n + 1) ** 2), s = size / n; for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) o[i * (n + 1) + j] = W.height(x0 + i * s, z0 + j * s); return o; }

class Buf {                                       // growable mesh: position, normal, uv, colour + layer
  constructor() { this.p = []; this.n = []; this.u = []; this.c = []; this.i = []; }
  get v() { return this.p.length / 3; }
  /** true when the winding disagrees with the normal */
  flipped(a, b, c, n) { const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]; return (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2] < 0; }
  quad(a, b, c, d, n, uv, col) { const v = this.v, f = this.flipped(a, b, c, n); this.p.push(...a, ...b, ...c, ...d); for (let k = 0; k < 4; k++) { this.n.push(n[0] * 127, n[1] * 127, n[2] * 127, 0); this.c.push(col[0], col[1], col[2], col[3]); } this.u.push(...uv); f ? this.i.push(v, v + 2, v + 1, v, v + 3, v + 2) : this.i.push(v, v + 1, v + 2, v, v + 2, v + 3); }
  tri(a, b, c, n, uv, col) { const v = this.v, f = this.flipped(a, b, c, n); this.p.push(...a, ...b, ...c); for (let k = 0; k < 3; k++) { this.n.push(n[0] * 127, n[1] * 127, n[2] * 127, 0); this.c.push(col[0], col[1], col[2], col[3]); } this.u.push(...uv); f ? this.i.push(v, v + 2, v + 1) : this.i.push(v, v + 1, v + 2); }
  out() { return this.i.length ? { p: new Float32Array(this.p), n: new Int8Array(this.n), u: new Float32Array(this.u), c: new Uint8Array(this.c), i: this.v > 65535 ? new Uint32Array(this.i) : new Uint16Array(this.i) } : null; }
}

function build(x0, z0, size, level, quality) {
  const s = size / N, M = N + 3, H = new Float32Array(M * M), E = new Float32Array(M * M), RS = new Uint8Array(M * M), detail = s <= 8 ? 1 : 0;
  // --- terrain heights with a one-cell border for normals
  for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
    const x = x0 + (i - 1) * s, z = z0 + (j - 1) * s, k = j * M + i; H[k] = W.height(x, z, detail); const q = W.q; E[k] = q.seg < 0 ? 99 : q.e; RS[k] = q.river ? 9 : q.seg < 0 ? 8 : W.edges[W.pe[q.seg]].s;
  }
  const vn = (N + 1) ** 2 + 4 * (N + 1), P = new Float32Array(vn * 3), Nn = new Int8Array(vn * 4), S = new Uint8Array(vn * 4); let min = 1e9, max = -1e9;
  const put = (o, i, j, drop) => {
    const k = (j + 1) * M + i + 1, x = x0 + i * s, z = z0 + j * s, on = E[k] < .5 && RS[k] !== 9, y = H[k] - drop - (on && s <= 2 ? .16 : 0);
    P[o * 3] = x - x0; P[o * 3 + 1] = y; P[o * 3 + 2] = z - z0; if (!drop) { min = Math.min(min, y); max = Math.max(max, y); }
    const nx = H[k - 1] - H[k + 1], nz = H[k - M] - H[k + M], ny = 2 * s, l = Math.hypot(nx, ny, nz); Nn[o * 4] = nx / l * 127; Nn[o * 4 + 1] = ny / l * 127; Nn[o * 4 + 2] = nz / l * 127;
    // splat: forest, crop, shrub/urban, bare earth (road cuts, river gravel, thin road lines far away)
    const f = W.share(x, z, LC.FOREST), c = W.share(x, z, LC.CROP), u = W.share(x, z, LC.SHRUB) * .5 + W.share(x, z, LC.URBAN), b = W.share(x, z, LC.BARREN);
    let bare = b * .8; if (RS[k] === 9) bare = Math.max(bare, 1 - smooth(1, 5, E[k])); else { const w = s <= 4 ? 1 - smooth(.6, 4.5, E[k]) : (1 - smooth(0, s * .8, E[k])) * clamp(9 / s, 0, 1); bare = Math.max(bare, w * (RS[k] === 0 ? .85 : 1)); }
    S[o * 4] = f * 255; S[o * 4 + 1] = c * 255; S[o * 4 + 2] = clamp(u, 0, 1) * 255; S[o * 4 + 3] = bare * 255;
  };
  let o = 0; for (let j = 0; j <= N; j++) for (let i = 0; i <= N; i++) put(o++, i, j, 0);
  const sk = s * 1.5 + 1; for (let i = 0; i <= N; i++) put(o++, i, 0, sk); for (let i = 0; i <= N; i++) put(o++, i, N, sk); for (let j = 0; j <= N; j++) put(o++, 0, j, sk); for (let j = 0; j <= N; j++) put(o++, N, j, sk);
  const gridY = (x, z) => { const fx = clamp((x - x0) / s, 0, N - 1e-3), fz = clamp((z - z0) / s, 0, N - 1e-3), i = fx | 0, j = fz | 0, t = fx - i, u = fz - j, k = (j + 1) * M + i + 1, a = H[k], b = H[k + 1], c = H[k + M], d = H[k + M + 1]; return t + u < 1 ? a + (b - a) * t + (c - a) * u : d + (c - d) * (1 - t) + (b - d) * (1 - u); };

  const out = { min, max, terrain: { p: P, n: Nn, s: S } };
  if (level <= 3) { const r = roads(x0, z0, size, level, gridY); Object.assign(out, r); }
  if (level <= 3) out.houses = houses(x0, z0, size, level, out.struct);
  delete out.struct;
  if (level <= 3) out.trees = trees(x0, z0, size, level, quality, gridY);
  return out;
}

// ------------------------------------------------------------------ roads, bridges, rivers, poles
function roads(x0, z0, size, level, gridY) {
  const p = [], a = [], nr = [], idx = [], wp = [], wa = [], wi = [], st = new Buf(), wires = [], bridges = [], { px, pz, ph, pb, pe, edges } = W;
  const inside = i => px[i] >= x0 && px[i] < x0 + size && pz[i] >= z0 && pz[i] < z0 + size;
  const tangent = i => { const e = edges[pe[i]], u = Math.max(e.first, i - 1), v = Math.min(e.first + e.n - 1, i + 1), dx = px[v] - px[u], dz = pz[v] - pz[u], l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l]; };
  const seen = new Set(), HC = 32; for (let cz = ((z0 - W.z0) / HC | 0) - 1; cz <= ((z0 + size - W.z0) / HC | 0) + 1; cz++) for (let cx = ((x0 - W.x0) / HC | 0) - 1; cx <= ((x0 + size - W.x0) / HC | 0) + 1; cx++) {
    if (cx < 0 || cz < 0 || cx >= W.hw || cz >= W.hh) continue; const c = cz * W.hw + cx; for (let k = W.hs[c]; k < W.hs[c + 1]; k++) { const i = W.hi[k]; if (!seen.has(i) && inside(i)) seen.add(i); }
  }
  for (const i of [...seen].sort((u, v) => edges[pe[v]].c - edges[pe[u]].c || u - v)) {    // minor roads first, highway drawn on top
    const e = edges[pe[i]], t0 = tangent(i), t1 = tangent(i + 1), hw = e.w / 2, L = (i - e.first) * 10;
    if (e.river) {
      const v = wp.length / 3, w = hw + 2.2; for (const [k, t, l] of [[i, t0, L * 1.6], [i + 1, t1, L * 1.6 + 16]]) for (const q of [-1, 0, 1]) { wp.push(px[k] - t[1] * w * q - x0, ph[k] + (e.w > 20 ? 1.1 : .55), pz[k] + t[0] * w * q - z0); wa.push(q, l, w, (ph[i] - ph[i + 1]) / 16); }
      for (const q of [0, 1]) wi.push(v + q, v + q + 1, v + q + 3, v + q + 1, v + q + 4, v + q + 3); continue;
    }
    const major = e.c <= 1, sub = level <= 1 ? 3 : 1, X = [-hw - .9, -hw, 0, hw, hw + .9], row0 = p.length / 3, bridge = pb[i] || pb[i + 1];
    for (let k = 0; k <= sub; k++) {
      const t = k / sub, h00 = (1 + 2 * t) * (1 - t) ** 2, h10 = t * (1 - t) ** 2, h01 = t * t * (3 - 2 * t), h11 = t * t * (t - 1), len = Math.hypot(px[i + 1] - px[i], pz[i + 1] - pz[i]);
      const cx = h00 * px[i] + h10 * t0[0] * len + h01 * px[i + 1] + h11 * t1[0] * len, cz = h00 * pz[i] + h10 * t0[1] * len + h01 * pz[i + 1] + h11 * t1[1] * len, tx = lerp(t0[0], t1[0], t), tz = lerp(t0[1], t1[1], t), y = lerp(ph[i], ph[i + 1], t);
      for (const q of X) { const x = cx - tz * q, z = cz + tx * q; let yy = y + (Math.abs(q) > hw && !bridge ? -.12 : .02); if (!bridge) yy = level === 0 ? Math.max(yy, gridY(x, z) - .1) : Math.max(yy, gridY(x, z) + .05 * (1 << level)); p.push(x - x0, yy, z - z0); a.push(q, hw, e.s + (major ? 8 : 0), L + t * 10); nr.push(0, 127, 0, 0); }
    }
    for (let k = 0; k < sub; k++) for (let q = 0; q < 4; q++) { const v = row0 + k * 5 + q; idx.push(v, v + 1, v + 5, v + 1, v + 6, v + 5); }
    if (level > 2) continue;
    if (bridge) deck(st, i, t0, t1, hw, x0, z0, e, bridges);
    const slot = i - e.first;
    if (level <= 1 && !bridge) {
      // black and white guard posts on the drop side, and warning signs before bends and steep parts
      if (e.c <= 2) for (let k = 0; k < 2; k++) for (const sd of [-1, 1]) { const t = k / 2, x = lerp(px[i], px[i + 1], t) - lerp(t0[1], t1[1], t) * (hw + .8) * sd, z = lerp(pz[i], pz[i + 1], t) + lerp(t0[0], t1[0], t) * (hw + .8) * sd, y = lerp(ph[i], ph[i + 1], t), g = W.height(x - t0[1] * 7 * sd, z + t0[0] * 7 * sd); const qq = W.nearest(x, z, false, true); if (y - g > 2 && qq.e > .55) { box(st, x - x0, y - .3, z - z0, .2, 1.25, .2, 0, [236, 234, 226, 12]); box(st, x - x0, y + .02, z - z0, .21, .24, .21, 0, [26, 26, 28, 21]); box(st, x - x0, y + .5, z - z0, .21, .22, .21, 0, [26, 26, 28, 21]); box(st, x - x0, y + .78, z - z0, .22, .08, .1, 0, [190, 30, 26, 21]); } }
      if (major) for (const sd of [1, -1]) { const on = j => { if (j - 7 < e.first || j + 7 > e.first + e.n - 1) return 0; const u = tangent(j + 2 * sd), v = tangent(j + 6 * sd), k = (u[0] * v[1] - u[1] * v[0]) * sd * sd; if (u[0] * v[0] + u[1] * v[1] < .5) return k > 0 ? 1 : -1; return Math.abs(ph[j + 6 * sd] - ph[j]) > 5 ? 2 : 0; }, k = on(i); if (k && !on(i - sd) && !on(i - 2 * sd)) warn(st, i, t0, sd, hw, k, x0, z0); }
      // power line on wooden/steel poles
      if (e.c <= 4 && e.len > 90 && slot % 4 === 1) {
        const pole = j => { const t = tangent(j), sd = hash2(e.id, 5) < .5 ? -1 : 1, x = px[j] - t[1] * (hw + 1.9) * sd, z = pz[j] + t[0] * (hw + 1.9) * sd; return [x, W.height(x, z), z, t]; };
        const A = pole(i); if (W.nearest(A[0], A[2], false, true).e > .8) {
          box(st, A[0] - x0, A[1] - .5, A[2] - z0, .17, 8.2, .17, Math.atan2(A[3][0], A[3][1]), [150, 148, 142, 12]); box(st, A[0] - x0, A[1] + 7, A[2] - z0, 1.5, .1, .1, Math.atan2(A[3][0], A[3][1]), [70, 62, 55, 21]);
          if (i + 4 < e.first + e.n - 1) { const B = pole(i + 4); for (const w of [-.65, 0, .65]) for (let k = 0; k < 5; k++) for (const t of [k / 5, (k + 1) / 5]) { const sag = 4 * t * (1 - t) * .9; wires.push(lerp(A[0] + A[3][1] * -w, B[0] + B[3][1] * -w, t) - x0, lerp(A[1], B[1], t) + 7.12 - sag, lerp(A[2] + A[3][0] * w, B[2] + B[3][0] * w, t) - z0); } }
        }
      }
    }
  }
  return { struct: st, road: idx.length ? { p: new Float32Array(p), a: new Float32Array(a), n: new Int8Array(nr), i: new Uint32Array(idx) } : null, water: wi.length ? { p: new Float32Array(wp), a: new Float32Array(wa), i: new Uint32Array(wi) } : null, wires: wires.length ? new Float32Array(wires) : null };
}
/** Red triangle on a black and white pole, on the driver's left. kind: 2 steep, 1 / -1 bend right / left. */
function warn(b, i, t, sd, hw, kind, x0, z0) {
  const fx = t[0] * sd, fz = t[1] * sd, X = W.px[i] + fz * (hw + 1.5), Z = W.pz[i] - fx * (hw + 1.5); if (W.nearest(X, Z, false, true).e < .9) return; const y = W.height(X, Z), r = Math.atan2(fz, fx) + Math.PI / 2;
  for (let k = 0; k < 5; k++) box(b, X - x0, y - .3 + k * .46, Z - z0, .09, .46, .09, r, k % 2 ? [238, 236, 230, 21] : [24, 24, 26, 21]);
  const P = (u, h, o) => [X - x0 - fz * u - fx * (.06 + o), y + 2 + h, Z - z0 + fx * u - fz * (.06 + o)], N = [-fx, 0, -fz], T = (A, o, c) => { const a = A.map(q => P(q[0], q[1], o)); b.tri(a[0], a[1], a[2], N, [0, 0, 1, 0, .5, 1], c); };
  { const a = [P(-.47, 0, -.04), P(.47, 0, -.04), P(0, .82, -.04)]; b.tri(a[1], a[0], a[2], [fx, 0, fz], [0, 0, 1, 0, .5, 1], [140, 142, 144, 21]); } T([[-.47, 0], [.47, 0], [0, .82]], 0, [190, 26, 32, 21]); T([[-.32, .085], [.32, .085], [0, .645]], .012, [244, 242, 236, 21]);
  const K = [22, 22, 24, 21]; if (kind === 2) T([[-.2, .12], [.2, .12], [.2, .29]], .024, K); else { const q = (u0, h0, u1, h1, w) => b.quad(P(u0 - w, h0, .024), P(u0 + w, h0, .024), P(u1 + w, h1, .024), P(u1 - w, h1, .024), N, [0, 0, 1, 0, 1, 1, 0, 1], K); q(-.05 * kind, .12, -.05 * kind, .27, .028); q(-.05 * kind, .26, .06 * kind, .36, .03); T(kind > 0 ? [[.01, .4], [.05, .29], [.14, .43]] : [[-.05, .29], [-.01, .4], [-.14, .43]], .024, K); }
}
function deck(b, i, t0, t1, hw, x0, z0) {
  const { px, pz, ph } = W, w = hw + .5, A = (q, h) => [px[i] - t0[1] * q - x0, ph[i] + h, pz[i] + t0[0] * q - z0], B = (q, h) => [px[i + 1] - t1[1] * q - x0, ph[i + 1] + h, pz[i + 1] + t1[0] * q - z0], C = [168, 164, 156, 12], n = [-t0[1], 0, t0[0]], m = [t0[1], 0, -t0[0]], uv = [0, 0, 10, 0, 10, 1, 0, 1];
  b.quad(A(w, -.9), B(w, -.9), B(w, 0), A(w, 0), n, uv, C); b.quad(B(-w, -.9), A(-w, -.9), A(-w, 0), B(-w, 0), m, uv, C); b.quad(A(-w, -.9), B(-w, -.9), B(w, -.9), A(w, -.9), [0, -1, 0], uv, C);
  b.quad(A(-w, .0), A(w, .0), B(w, .0), B(-w, .0), [0, 1, 0], [0, 0, 1, 0, 1, 2, 0, 2], C);
  for (const s of [1, -1]) for (const [h0, h1] of [[.42, .5], [.88, .98]]) { const c = [196, 60, 44, 21]; b.quad(A(w * s, h0), B(w * s, h0), B(w * s, h1), A(w * s, h1), s > 0 ? n : m, uv, c); b.quad(B(w * s, h0), A(w * s, h0), A(w * s, h1), B(w * s, h1), s > 0 ? m : n, uv, c); }
  for (let k = 0; k < 4; k++) for (const s of [1, -1]) { const t = k / 4, u = A(w * s, 0), v = B(w * s, 0); box(b, lerp(u[0], v[0], t), lerp(u[1], v[1], t), lerp(u[2], v[2], t), .12, 1, .12, 0, [196, 60, 44, 21]); }
}

// ------------------------------------------------------------------ architecture
const _c = (r, x, z, cs, sn) => [r[0] + x * cs - z * sn, 0, r[2] + x * sn + z * cs];
/** axis box standing on y with size w,h,d rotated by r */
function box(b, x, y, z, w, h, d, r, col, uvs = 1, noBottom = true) {
  const cs = Math.cos(r), sn = Math.sin(r), P = (u, v, k) => [x + u * w / 2 * cs - k * d / 2 * sn, y + v * h, z + u * w / 2 * sn + k * d / 2 * cs], U = (a, c) => [0, 0, a * uvs, 0, a * uvs, c * uvs, 0, c * uvs];
  b.quad(P(-1, 0, 1), P(1, 0, 1), P(1, 1, 1), P(-1, 1, 1), [-sn, 0, cs], U(w, h), col); b.quad(P(1, 0, -1), P(-1, 0, -1), P(-1, 1, -1), P(1, 1, -1), [sn, 0, -cs], U(w, h), col);
  b.quad(P(1, 0, 1), P(1, 0, -1), P(1, 1, -1), P(1, 1, 1), [cs, 0, sn], U(d, h), col); b.quad(P(-1, 0, -1), P(-1, 0, 1), P(-1, 1, 1), P(-1, 1, -1), [-cs, 0, -sn], U(d, h), col);
  b.quad(P(-1, 1, 1), P(1, 1, 1), P(1, 1, -1), P(-1, 1, -1), [0, 1, 0], U(w, d), col); if (!noBottom) b.quad(P(-1, 0, -1), P(1, 0, -1), P(1, 0, 1), P(-1, 0, 1), [0, -1, 0], U(w, d), col);
}
const PAINT = [[232, 196, 170], [236, 214, 150], [170, 205, 218], [196, 220, 188], [238, 232, 220], [226, 160, 140], [214, 190, 214], [244, 240, 232], [240, 178, 110], [150, 190, 170], [206, 120, 100], [190, 186, 178]];
const TIN = [[70, 120, 176], [176, 66, 50], [176, 182, 186], [60, 128, 96], [196, 200, 204], [150, 84, 60]];
// Colours read from photographs: Charikot is mostly bare brick with concrete frames, Jiri is white with blue and red tin.
const BRICK = [[196, 128, 92, 13], [186, 112, 80, 13], [204, 146, 108, 13]], PLASTER = [[240, 236, 224], [232, 224, 204], [226, 214, 186], [240, 238, 234], [214, 208, 196], [198, 96, 76], [226, 186, 146], [176, 200, 180]], JWHITE = [[244, 242, 236], [240, 236, 226], [232, 230, 226], [244, 240, 232], [232, 188, 188], [240, 208, 200], [236, 214, 160], [228, 180, 142], [204, 214, 198], [214, 216, 214], [238, 226, 208], [242, 240, 234], [224, 220, 210], [212, 166, 160]], JTIN = [[52, 104, 184], [58, 118, 196], [44, 92, 168], [62, 124, 188], [48, 100, 172], [70, 132, 196], [196, 72, 76], [178, 184, 188], [186, 190, 192], [58, 134, 124]];
// How each town is built. raw: share of bare brick, up: extra storeys, conc: share of concrete houses, deck: tin sheds on flat roofs.
const TOWNS = [
  { x: 2700, z: -1700, r: 900, walls: [[240, 236, 226], [234, 224, 206], [226, 212, 190], [206, 150, 116]], tin: [[190, 62, 72], [178, 52, 60], [198, 80, 84], [168, 58, 52], [182, 186, 188], [150, 146, 140]], raw: .14, up: -.9, max: 3, conc: .45, deck: .3 },          // Dolakha Bazar: low old village, red tin
  { x: 8734, z: 1607, r: 1500, walls: [[238, 226, 204], [232, 214, 196], [226, 196, 184], [240, 236, 228], [214, 200, 182], [196, 206, 204], [232, 220, 200], [226, 206, 178], [220, 188, 176], [236, 232, 222], [206, 196, 184], [232, 224, 212], [222, 200, 190], [214, 208, 198], [224, 172, 76]], tin: [[52, 112, 172], [44, 96, 158], [62, 128, 170], [58, 118, 150], [176, 184, 188]], raw: .26, up: .6, max: 5, conc: 1.1, deck: .5 },   // Mainapokhari: cream and pink, blue tin sheds on top
  { x: 18020, z: 3014, r: 3200, walls: JWHITE, tin: JTIN, raw: .12, up: -.3, max: 5, conc: 1, deck: .5 },
  { x: 0, z: 0, r: 3200, walls: PLASTER, tin: TIN, raw: .62, up: .9, max: 6, conc: 1, deck: .08, mix: 1 },
], ELSE = { walls: PLASTER, tin: TIN, raw: .38, up: 0, max: 5, conc: 1, deck: .12, mix: 1 }, town = (x, z) => TOWNS.find(t => Math.hypot(x - t.x, z - t.z) < t.r) || ELSE, pick = (a, v) => a[v * a.length | 0];
const TRIPURA = [2972, -1646];
const WOOD = [74, 46, 30, 21], GLASS = [40, 52, 60, 20], FRAME = [236, 232, 224, 21];

function houses(x0, z0, size, level, b) {
  b ??= new Buf(); const near = level <= 1;
  W.buildingsIn(x0, z0, x0 + size, z0 + size, B => {
    if (level === 3 && B.w * B.d < 45 && B.dens < 3) return;
    const cs = Math.cos(B.r), sn = Math.sin(B.r); let lo = 1e9, hi = -1e9; for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]]) { const h = W.height(B.x + u * B.w / 2 * cs - v * B.d / 2 * sn, B.z + u * B.w / 2 * sn + v * B.d / 2 * cs); lo = Math.min(lo, h); hi = Math.max(hi, h); }
    house(b, B, lo, Math.min(hi, lo + 3.2), x0, z0, near, level);
  });
  return b.out();
}
function house(b, B, lo, y, x0, z0, near, level) {
  const R = k => hash2(B.i, k), x = B.x - x0, z = B.z - z0, area = B.w * B.d; let { w, d, r } = B, cs = Math.cos(r), sn = Math.sin(r);
  if (B.road && near) { const e = (u, v) => { const q = W.nearest(B.x + u * cs - v * sn, B.z + u * sn + v * cs, false, true); return q.seg < 0 ? 99 : q.e + W.edges[W.pe[q.seg]].c * 1.5; }; if (Math.min(e(w / 2 + 2, 0), e(-w / 2 - 2, 0)) < Math.min(e(0, d / 2 + 2), e(0, -d / 2 - 2)) - 1) { r += Math.PI / 2; [w, d] = [d, w]; cs = Math.cos(r); sn = Math.sin(r); } }   // the short side faces the street
  const at = (u, v) => [x + u * cs - v * sn, z + u * sn + v * cs], alt = y, T = town(B.x, B.z);
  if (Math.hypot(B.x - TRIPURA[0], B.z - TRIPURA[1]) < 7 && area > 110) return tripura(b, at, x, z, lo, y, r);
  // front = side facing the road / downhill
  let front = 1; { const f1 = at(0, d / 2 + 4), f2 = at(0, -d / 2 - 4), a = W.nearest(f1[0] + x0, f1[1] + z0, false, true), ea = a.seg < 0 ? 99 : a.e + W.edges[W.pe[a.seg]].c * 1.5, bq = W.nearest(f2[0] + x0, f2[1] + z0, false, true), eb = bq.seg < 0 ? 99 : bq.e + W.edges[W.pe[bq.seg]].c * 1.5; front = ea === eb ? (W.natural(f1[0] + x0, f1[1] + z0) < W.natural(f2[0] + x0, f2[1] + z0) ? 1 : -1) : ea < eb ? 1 : -1; }
  const win = (side, u, v0, ww, hh, frame, arch) => {           // window on side 0 front,1 back,2 right,3 left
    const [nx, nz, ox, oz, tx, tz] = side < 2 ? [0, side ? -front : front, 0, (side ? -front : front) * d / 2, 1, 0] : [side === 2 ? 1 : -1, 0, (side === 2 ? 1 : -1) * w / 2, 0, 0, 1];
    const wn = [nx * cs - nz * sn, 0, nx * sn + nz * cs], flip = (nx * tz - nz * tx) > 0 ? 1 : -1;
    const Q = (uu, vv, off) => { const lx = ox + tx * uu + nx * off, lz = oz + tz * uu + nz * off, p = at(lx, lz); return [p[0], vv, p[1]]; }, face = (hw2, y0, y1, off, c, uv = [0, 0, 1, 0, 1, 1, 0, 1]) => b.quad(Q(u + hw2 * flip, y0, off), Q(u - hw2 * flip, y0, off), Q(u - hw2 * flip, y1, off), Q(u + hw2 * flip, y1, off), wn, uv, c);
    if (frame) face(ww / 2 + .11, v0 - .11, v0 + hh + .11, .075, frame); return face(ww / 2, v0, v0 + hh, .11, arch || GLASS, arch && arch[4]) ;
  };
  const slab = (yy, ov, h, col) => box(b, x, yy, z, w + ov * 2, h, d + ov * 2, r, col, 1, false);
  if (level === 3) { const rural = B.dens < 2, h = (rural ? 5 : 3 + 3 * Math.min(3, 1 + (B.dens >> 1))) , up = rural ? 0 : T.up > .7 ? 3 : T.up < -.7 ? -3 : 0, c = !rural && R(3) < T.raw ? [190, 128, 96] : rural && T.mix ? [226, 214, 196] : pick(T.walls, R(2)); box(b, x, lo - 1, z, w, h + up + y - lo + 1, d, r, [...c, 9], .3); if (rural || R(4) < Math.max(.25, T.deck, 1.2 - T.conc)) box(b, x, y + h + up, z, w + 1, .7, d + 1, r, [...pick(T.tin, R(5)), 21]); return; }
  const named = W.board.get(B.i), cold = alt > 2900, concrete = !cold && (B.kind === 1 || R(0) < (B.dens >= 3 ? .82 : B.road ? .55 : .16) * T.conc) && area > 26;
  if (y - lo > .15) box(b, x, lo - 1, z, w + .5, y - lo + 1.05, d + .5, r, [205, 196, 182, 10], .45);   // stone plinth into the hillside
  if (Math.hypot(B.x - 17890, B.z - 2970) < 5 && named !== undefined) return gyabila(b, at, win, x, z, w, d, r, y, front, named);
  if (concrete) {
    const fl = clamp(Math.round(1 + R(1) * 1.4 + B.dens * .28 + (B.road ? .5 : 0) + T.up), 1, T.max), fh = 3.05, H = fl * fh, raw = R(3) < T.raw, col = [...pick(T.mix && R(16) < .16 ? PAINT : T.walls, R(2)), 9], wall = raw ? BRICK[R(2) * 3 | 0] : col;
    box(b, x, y, z, w, H, d, r, wall, raw ? 1 : .4);
    if (raw && near) {                                             // concrete frame, and often a painted street front on brick sides
      const post = [188, 180, 166, 12], nx = Math.max(1, Math.round(w / 4)), nz = Math.max(1, Math.round(d / 4)); for (let k = 0; k <= nx; k++) for (const s of [-1, 1]) { const p = at((k / nx - .5) * (w - .3), s * (d / 2 - .13)); box(b, p[0], y, p[1], .34, H, .34, r, post, .5); } for (let k = 1; k < nz; k++) for (const s of [-1, 1]) { const p = at(s * (w / 2 - .13), (k / nz - .5) * (d - .3)); box(b, p[0], y, p[1], .34, H, .34, r, post, .5); }
      if (R(17) < .5) { const p = at(0, front * (d / 2 + .005)); box(b, p[0], y, p[1], w + .06, H, .075, r, col, .4); }
    }
    for (let f = 1; f <= fl; f++) slab(y + f * fh - .16, f === fl ? .45 : .12, .17, [214, 210, 202, 12]);
    if (near) {
      const shops = B.road && B.dens >= 1 && !(named !== undefined && /school|health|office/.test(W.meta.boards[named][2])), nw = Math.max(1, Math.round((w - 1) / 2.9)), nd = Math.max(1, Math.round((d - 1.4) / 3.4));
      for (let f = 0; f < fl; f++) {
        const yy = y + f * fh;
        for (let k = 0; k < nw; k++) { const u = (k + .5) / nw * w - w / 2;
          if (f === 0 && shops) { const sh = [[52, 104, 150], [150, 54, 42], [70, 118, 84], [164, 166, 168]][R(20 + k) * 4 | 0]; if (R(30 + k) < .55) win(0, u, yy + .12, Math.min(2.3, w / nw - .35), 2.25, null, [24, 20, 18, 21]); else win(0, u, yy + .12, Math.min(2.3, w / nw - .35), 2.25, [120, 118, 112, 21], [...sh, 11, [0, 0, 1.6, 0, 1.6, 2, 0, 2]]); }
          else if (f === 0 && k === (nw >> 1)) win(0, u, yy + .05, 1.05, 2.1, FRAME, WOOD); else win(0, u, yy + .95, 1.35, 1.35, FRAME); if (R(40 + k + f * 9) < .8) win(1, u, yy + 1, 1.2, 1.2, FRAME); }
        for (let k = 0; k < nd; k++) { const u = (k + .5) / nd * d - d / 2; if (R(60 + k + f * 9) < .7) win(2, u, yy + 1, 1.15, 1.25, FRAME); if (R(80 + k + f * 9) < .7) win(3, u, yy + 1, 1.15, 1.25, FRAME); }
        if (f > 0 && R(5) < .65) { const p = at(0, front * (d / 2 + .5)); box(b, p[0], yy - .14, p[1], w * .96, .14, 1.05, r, [214, 210, 202, 12], 1, false); const q = at(0, front * (d / 2 + 1)); box(b, q[0], yy + .86, q[1], w * .96, .06, .06, r, FRAME); for (let k = 0; k <= nw * 2; k++) { const g = at((k / (nw * 2) - .5) * w * .95, front * (d / 2 + 1)); box(b, g[0], yy, g[1], .045, .88, .045, r, [90, 96, 104, 21]); } }
      }
      if (shops || named !== undefined) { const ww = Math.min(w * .86, 7), hh = ww / 8; win(0, 0, y + 2.42 + Math.max(0, .62 - hh) / 2, ww, hh, null, [255, 255, 255, 22, sign(named, R(9))]); }
      if (shops) front3(b, at, r, w, d, front, y, nw, R);
      // roof terrace: parapet, stair room, black water tank, waiting rebar
      const top = y + H; for (const [u, v, ww, dd] of [[0, d / 2 + .3, w + .7, .12], [0, -d / 2 - .3, w + .7, .12], [w / 2 + .3, 0, .12, d + .7], [-w / 2 - .3, 0, .12, d + .7]]) { const p = at(u, v); box(b, p[0], top, p[1], ww, .75, dd, r, wall, .4); }
      if (area > 40) { const p = at(w * .26, -front * d * .2); box(b, p[0], top, p[1], Math.min(3.2, w * .4), 2.4, Math.min(3.4, d * .5), r, wall, .4); if (R(11) < .75) tank(b, p[0], top + 2.4, p[1]); }
      if (R(19) < T.deck) { const c = [...pick(T.tin, R(5)), 11]; for (const u of [-1, 0, 1]) for (const v of [-1, 1]) { const p = at(u * (w / 2 - .25), v * (d / 2 - .25)); box(b, p[0], top, p[1], .09, 2.5, .09, r, [96, 98, 102, 21]); } box(b, x, top + 2.5, z, w + 1.3, .1, d + 1.3, r, c, .55, false); }   // tin shed over the terrace
      else if (R(12) < .5) for (const [u, v] of [[-1, -1], [1, 1], [-1, 1], [1, -1]]) { const p = at(u * (w / 2 - .2), v * (d / 2 - .2)); box(b, p[0], top, p[1], .24, .9, .24, r, [170, 165, 158, 12]); for (const o of [-.07, .07]) box(b, p[0] + o, top + .9, p[1] - o, .022, .8, .022, r, [110, 66, 44, 21]); }
    }
  } else {
    // hill house: stone & mud, red ochre (geru) below, white clay above, tin or slate gable
    const small = area < 26 && named === undefined, lodge = cold && area > 60, fl = small ? 1 : lodge ? 2 + (R(1) < .4) : 2, fh = 2.35, H = fl * fh + (small ? .1 : .5), stone = cold || R(1) < .25;
    const lower = stone ? [214, 206, 194, 10] : !T.mix ? [...pick(T.walls, R(2)), 9] : R(2) < .7 ? [186, 98, 58, 9] : [206, 178, 140, 9], upper = lodge ? [[120, 150, 176], [190, 176, 120], [168, 92, 70], [196, 190, 176]][R(3) * 4 | 0].concat(21) : stone && R(3) < .5 ? lower : [240, 234, 222, 9];
    box(b, x, y, z, w, small ? H : fh, d, r, lower, .42); if (!small) box(b, x, y + fh, z, w, H - fh, d, r, upper, .42);
    if (near) {
      const nw = Math.max(1, Math.round(w / 2.7)), nd = Math.max(1, Math.round(d / 3.2)), fr = lodge ? [...PAINT[R(4) * 12 | 0], 21] : R(4) < .3 ? [44, 92, 140, 21] : WOOD;
      for (let f = 0; f < fl; f++) { for (let k = 0; k < nw; k++) { const u = (k + .5) / nw * w - w / 2; if (f === 0 && k === (nw >> 1)) win(0, u, y + .05, .95, 1.75, fr, [52, 34, 24, 21]); else { win(0, u, y + f * fh + .8, .85, .95, fr); if (R(k + 40) < .5) win(1, u, y + f * fh + .8, .8, .9, fr); } } for (let k = 0; k < nd; k++) { const u = (k + .5) / nd * d - d / 2; if (f && R(k + 60) < .8) win(2, u, y + f * fh + .8, .8, .9, fr); if (f && R(k + 70) < .8) win(3, u, y + f * fh + .8, .8, .9, fr); } }
      if (named !== undefined) { const ww = Math.min(w * .8, 6), hh = ww / 8; win(0, 0, y + fh - hh * .45, ww, hh, null, [255, 255, 255, 22, sign(named, 0)]); }
      if (!small && !lodge && named === undefined && R(6) < .6) { const p = at(0, front * (d / 2 + .55)); box(b, p[0], y + fh - .12, p[1], w * .9, .1, 1.1, r, [96, 62, 40, 21], 1, false); for (let k = 0; k <= nw; k++) { const q = at((k / nw - .5) * w * .88, front * (d / 2 + 1.05)); box(b, q[0], y - .4, q[1], .12, fh + .4, .12, r, WOOD); } }
    }
    const tin = R(7) < .8 || cold, rc = tin ? [...pick(T.tin, R(8)), 11] : [120, 112, 104, 10], ov = .65, rh = small ? .9 : d * .3 + .3, W2 = w / 2 + ov, D2 = d / 2 + ov, top = y + H, ey = top - ov * rh / (d / 2), P = (u, yy, v) => { const p = at(u, v); return [p[0], yy, p[1]]; }, L = Math.hypot(D2, rh + top - ey), ny = D2 / L, nh = (rh + top - ey) / L;
    for (const s of [1, -1]) { const n = [-s * nh * sn, ny, s * nh * cs], a = P(-W2 * s, ey, D2 * s), c = P(W2 * s, ey, D2 * s), e = P(W2 * s, top + rh, 0), f = P(-W2 * s, top + rh, 0), uv = [0, 0, w * .55, 0, w * .55, L * .55, 0, L * .55]; b.quad(a, c, e, f, n, uv, rc); if (near) b.quad(P(W2 * s, ey - .06, D2 * s), P(-W2 * s, ey - .06, D2 * s), P(-W2 * s, top + rh - .06, 0), P(W2 * s, top + rh - .06, 0), [-n[0], -n[1], -n[2]], uv, [90, 70, 52, 21]); }
    for (const s of [1, -1]) b.tri(P(w / 2 * s, top, d / 2 * s), P(w / 2 * s, top, -d / 2 * s), P(w / 2 * s, top + rh * .98, 0), [cs * s, 0, sn * s], [0, 0, d * .42, 0, d * .21, rh * .42], small ? lower : upper);
  }
}
/** Tripura Sundari of Dolakha Bazar: white walls on a stone base, small carved windows, one big grey hipped roof. From drone footage. */
function tripura(b, at, x, z, lo, y, r) {
  const w = 15.8, d = 11, cs = Math.cos(r), sn = Math.sin(r), H = 8.6, wood = [70, 44, 30, 21], red = [150, 44, 38, 21]; box(b, x, lo - 1, z, w + 3, y - lo + 2.4, d + 3, r, [205, 196, 182, 10], .45); y += 1.4; box(b, x, y, z, w, H, d, r, [242, 236, 226, 9], .4);
  for (const s of [-1, 1]) { for (const f of [0, 1]) for (const u of [-5, -2.4, 0, 2.4, 5]) { const m = u === 0, p = at(u, s * (d / 2 + .04)); box(b, p[0], y + (m && !f ? .1 : 1.5 + f * 3.4), p[1], m ? 2.1 : 1.5, m && !f ? 2.5 : m ? 1.9 : 1.4, .18, r, m ? red : wood); const q = at(u, s * (d / 2 + .1)); box(b, q[0], y + (m && !f ? .15 : 1.72 + f * 3.4), q[1], m ? 1.2 : .8, m && !f ? 2.1 : .95, .18, r, [26, 22, 20, 21]); } for (const f of [0, 1]) for (const v of [-2.6, 2.6]) { const p = at(s * (w / 2 + .04), v); box(b, p[0], y + 1.5 + f * 3.4, p[1], .18, 1.4, 1.5, r, wood); } const e = at(0, s * (d / 2 + .5)); box(b, e[0], y + H - .5, e[1], w + 1.6, .42, .1, r, red); }
  hip(b, at, r, w, d, 1.9, 2.6, y + H - .5, 4.6, [128, 120, 112, 10]);
}
/** Hipped roof with wide eaves; rg is half the ridge length. */
function hip(b, at, r, w, d, ov, rg, ey, rise, col) {
  const cs = Math.cos(r), sn = Math.sin(r), W2 = w / 2 + ov, D2 = d / 2 + ov, top = ey + rise, P = (u, h, v) => { const p = at(u, v); return [p[0], h, p[1]]; }, under = [84, 60, 44, 21];
  for (const s of [1, -1]) { const L = Math.hypot(D2, top - ey), n = [-s * sn * (top - ey) / L, D2 / L, s * cs * (top - ey) / L], K = Math.hypot(W2 - rg, top - ey), m = [s * cs * (top - ey) / K, (W2 - rg) / K, s * sn * (top - ey) / K]; b.quad(P(-W2 * s, ey, D2 * s), P(W2 * s, ey, D2 * s), P(rg * s, top, 0), P(-rg * s, top, 0), n, [0, 0, 9, 0, 6, 4, 3, 4], col); b.tri(P(W2 * s, ey, D2 * s), P(W2 * s, ey, -D2 * s), P(rg * s, top, 0), m, [0, 0, 7, 0, 3.5, 5], col); }
  b.quad(P(-W2, ey - .02, -D2), P(W2, ey - .02, -D2), P(W2, ey - .02, D2), P(-W2, ey - .02, D2), [0, -1, 0], [0, 0, 1, 0, 1, 1, 0, 1], under); const g = at(0, 0); box(b, g[0], top - .1, g[1], rg * 2 + .8, .35, .5, r, [110, 84, 66, 21]); box(b, g[0], top + .2, g[1], .3, .9, .3, r, [214, 164, 52, 21]);
}
/** Hotel Gyabila on Jiri's main road: stone-tile front, red tile awnings with a blue and white edge, big brown roof. From a 2021 travel video. */
function gyabila(b, at, win, x, z, w, d, r, y, front, id) {
  const H = 6.5, tile = [255, 236, 218, 10], roof = [166, 62, 48, 11], P = (u, h, o) => { const p = at(u, front * (d / 2 + o)); return [p[0], h, p[1]]; }, N = [-Math.sin(r) * front * .5, .86, Math.cos(r) * front * .5], nw = Math.max(3, Math.round(w / 3)); box(b, x, y, z, w, H, d, r, tile, 1.1);
  for (const e of [3, H - .1]) { const h = y + e, q = [P(-w / 2 - .4, h + .55, 0), P(w / 2 + .4, h + .55, 0), P(w / 2 + .4, h, 1.15), P(-w / 2 - .4, h, 1.15)]; if (front < 0) q.reverse(); b.quad(...q, N, [0, 0, w * .8, 0, w * .8, .8, 0, .8], roof); b.quad(...q.map(v => [v[0], v[1] - .03, v[2]]).reverse(), N.map(v => -v), [0, 0, 1, 0, 1, 1, 0, 1], [96, 70, 56, 21]); for (let k = 0; k < nw * 6; k++) { const p = at(((k + .5) / (nw * 6) - .5) * (w + .8), front * (d / 2 + 1.16)); box(b, p[0], h - .14, p[1], (w + .8) / nw / 6, .15, .06, r, k % 2 ? [240, 238, 230, 21] : [52, 98, 172, 21]); } }
  for (let k = 0; k < nw; k++) { const u = (k + .5) / nw * w - w / 2; win(0, u, y + .1, w / nw - .7, 2.4, [120, 116, 108, 21], k % 3 === 2 ? [118, 74, 148, 11] : [30, 24, 22, 21]); win(0, u, y + 3.95, 1.3, 1.45, [244, 242, 236, 21]); win(1, u, y + 3.95, 1.2, 1.3, [244, 242, 236, 21]); }
  for (const s of [2, 3]) for (const h of [.9, 3.95]) win(s, 0, y + h, 1.2, 1.3, [244, 242, 236, 21]);
  for (let k = 0; k < 4; k++) { const u = (k + .3) * w / 4 - w / 2, p = at(u, front * (d / 2 + .06)); for (let c = 0; c < 4; c++) { const q = at(u + c * .3, front * (d / 2 + .3)); if (k < 2) box(b, q[0], y + 1.15, q[1], .26, .85, .1, r, [[60, 120, 190], [210, 60, 60], [40, 44, 52], [230, 226, 214]][(c + k) % 4].concat(21)); } }        // jackets hanging outside the shop
  const top = y + H + .45; for (const s of [-1, 1]) { const p = at(0, s * (d / 2 - .1)); for (const h of [.45, .9]) box(b, p[0], top + h, p[1], w, .05, .05, r, [238, 238, 236, 21]); } for (let k = 0; k <= nw * 2; k++) { const p = at((k / nw / 2 - .5) * w, front * (d / 2 - .1)); box(b, p[0], top - .45, p[1], .05, 1.4, .05, r, [238, 238, 236, 21]); }
  box(b, x, y + H, z, w * .72, 2.3, d * .7, r, [128, 74, 52, 21], .4); hip(b, at, r, w * .72, d * .7, 1.1, w * .16, y + H + 2.1, 2.3, [124, 62, 50, 11]);
  const ww = Math.min(w * .6, 6.4), hh = ww / 8, p = at(0, front * (d / 2 + .02)); win(0, 0, top + .1, ww, hh, null, [255, 255, 255, 22, sign(id, 0)]);
}
/** Atlas cell of a painted board: 32 everyday shop signs, then one per real business. Must match shopSigns() in materials.js */
function sign(named, r) { const g = named === undefined ? r * 32 | 0 : 32 + named, u = (g % 4) / 4, v = 1 - ((g >> 2) + 1) / 48; return [u, v, u + .25, v, u + .25, v + 1 / 48, u, v + 1 / 48]; }
/** What stands in front of a Nepali shop: tin awning, crates, sacks, gas cylinders, a bench. */
function front3(b, at, r, w, d, front, y, nw, R) {
  const fz = front * d / 2, tin = TIN[R(13) * 6 | 0], P = (u, h, o) => { const p = at(u, fz + front * o); return [p[0], h, p[1]]; }, hw = w * .47, c = Math.cos(r), n = Math.sin(r), N = [-n * front * .34, .94, c * front * .34];
  if (R(14) < .62) { b.quad(P(-hw, y + 2.4, .05), P(hw, y + 2.4, .05), P(hw, y + 2.05, 1.15), P(-hw, y + 2.05, 1.15), N, [0, 0, w * .6, 0, w * .6, .8, 0, .8], [...tin, 11]); b.quad(P(-hw, y + 2.38, .05), P(hw, y + 2.38, .05), P(hw, y + 2.03, 1.15), P(-hw, y + 2.03, 1.15), [-N[0], -N[1], -N[2]], [0, 0, 1, 0, 1, 1, 0, 1], [96, 82, 66, 21]); }
  if (R(15) < .3) for (let k = 0; k < 7; k++) { const p = at((k - 3) * .22 + (R(18) - .5) * (w - 2.4), fz + front * .35); box(b, p[0], y + 1.45 + (k % 2) * .06, p[1], .05, .62, .05, r, [232, 214, 170, 21]); }      // chhurpi hanging on strings
  for (let k = 0; k < nw; k++) { const u = (k + .5) / nw * w - w / 2, q = R(90 + k); if (q > .75) continue; for (let j = 0; j < 3; j++) { const s = R(100 + k * 5 + j), p = at(u + (j - 1) * .62, fz + front * (.42 + s * .15)), col = [[176, 58, 30], [226, 150, 32], [92, 132, 48], [214, 200, 168], [40, 86, 150], [196, 44, 40]][(s * 97 | 0) % 6];
    if (q < .4) { box(b, p[0], y - .3, p[1], .5, .62, .4, r, [120, 84, 50, 21]); box(b, p[0], y + .32, p[1], .44, .12, .34, r, [...col, 21]); } else if (q < .55) box(b, p[0], y - .3, p[1], .34, .92, .34, r, [186, 44, 36, 21]); else box(b, p[0], y - .3, p[1], .5, .75 + s * .5, .34, r, [222, 212, 190, 21]); } }
}
function tank(b, x, y, z) { const n = 10, r = .62, h = 1.25, c = [22, 22, 24, 21]; for (let k = 0; k < n; k++) { const a = k / n * 6.2832, e = (k + 1) / n * 6.2832, A = [x + Math.cos(a) * r, y, z + Math.sin(a) * r], B = [x + Math.cos(e) * r, y, z + Math.sin(e) * r], m = (a + e) / 2; b.quad(B, A, [A[0], y + h, A[2]], [B[0], y + h, B[2]], [Math.cos(m), 0, Math.sin(m)], [0, 0, 1, 0, 1, 1, 0, 1], c); b.tri([B[0], y + h, B[2]], [A[0], y + h, A[2]], [x, y + h + .22, z], [0, 1, 0], [0, 0, 1, 0, 1, 1], c); } }

// ------------------------------------------------------------------ forest
const BUDDHA = [[16745, 2772], [16795, 2797]];   // keep the steps up to Jiri's Buddha open, as in the photo
const segd = (x, z, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz), 0, 1); return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t); };
/** Interleaved x,y,z,scale, species,rotation,tint,0. Species: 0 pine, 1 tall fir, 2 oak/rhododendron, 3 bush */
function trees(x0, z0, size, level, quality, gridY) {
  const cell = 5.6, keep = [1, .72, .3, .11][level] * quality, grow = [1, 1.08, 1.4, 1.9][level], out = [], near = [];
  if (level <= 1) W.buildingsIn(x0 - 20, z0 - 20, x0 + size + 20, z0 + size + 20, b => near.push(b));
  const i0 = Math.ceil(x0 / cell), i1 = Math.ceil((x0 + size) / cell), j0 = Math.ceil(z0 / cell), j1 = Math.ceil((z0 + size) / cell);
  for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) {
    const h = hash2(i, j); if (h > keep) continue; const x = clamp((i + hash2(i, j + 999) * .8 - .4) * cell, x0, x0 + size - .01), z = clamp((j + hash2(i + 999, j) * .8 - .4) * cell, z0, z0 + size - .01), r = hash2(i + 31, j + 17);
    const f = W.share(x, z, LC.FOREST), c = W.share(x, z, LC.CROP), s = W.share(x, z, LC.SHRUB), clump = noise2(x * .013, z * .013), p = f * (.25 + .75 * smooth(.2, .5, clump)) + s * .16 + c * .025 + (1 - f - s - c) * .05; if (r > p) continue;
    const q = W.nearest(x, z, false); if (q.seg >= 0 && q.e < 2.4 + hash2(i, j + 5) * 2.5) continue;
    if (near.some(b => Math.abs(b.x - x) + Math.abs(b.z - z) < 24 && Math.hypot(b.x - x, b.z - z) < Math.max(b.w, b.d) * .6 + 2.4)) continue;
    const y = gridY(x, z), sl = Math.abs(W.natural(x + 6, z) - W.natural(x - 6, z)) + Math.abs(W.natural(x, z + 6) - W.natural(x, z - 6)); if ((W.meta.runway && W.meta.runway.some((a, k, l) => k && segd(x, z, l[k - 1], a) < 13)) || segd(x, z, BUDDHA[0], BUDDHA[1]) < 19 || sl > 26 || y > 3640 + r * 160) continue;
    const t = hash2(i + 7, j + 3), con = smooth(1500, 2700, y + (clump - .5) * 700) * .8 + .12; let sp = t < con ? (y > 2500 ? 1 : 0) : 2; if (f < .25 && hash2(i + 3, j) < .5) sp = 3; const u = hash2(i + 11, j + 23);
    out.push(x - x0, y - .15, z - z0, (sp === 3 ? .7 + u * .9 : .62 + u * .62) * grow * (y > 3300 ? .7 : 1), sp, t * 6.283, hash2(i, j + 77), 0);
  }
  return out.length ? new Float32Array(out) : null;
}
