// Shared helper: load the real world and drive it with a simple autopilot, no graphics.
import fs from 'node:fs'; import { WorldData } from '../../src/world/worldData.js'; import { Physics, Jeep } from '../../src/vehicle/physics.js';
const b = fs.readFileSync('public/data/world.bin'); export const W = new WorldData(JSON.parse(fs.readFileSync('public/data/world.json')), b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
export const place = n => W.meta.places.find(p => p.en === n);
await Physics.init();
export function rig() { const T = { trees: { solid: [] }, job(m, cb) { const o = new Float32Array((m.n + 1) ** 2), s = m.size / m.n; for (let i = 0; i <= m.n; i++) for (let j = 0; j <= m.n; j++) o[i * (m.n + 1) + j] = W.height(m.x + i * s, m.z + j * s); cb({ phys: o }); } }, P = new Physics(W, T); return { P, J: new Jeep(P) }; }
/** follow a list of [x,z]; returns stats */
export function follow(J, P, route, seconds, vmax = 9, log) {
  let i = 0, back = 0, idle = 0, turns = 0, off = 0, max = 0, stuck = 0, flips = 0, airt = 0; const S = 60;
  for (let n = 0; n < seconds * S; n++) {
    const p = J.cur[0]; if (n % 6 === 0) P.stream(p.x, p.z); const look = 3.2 + Math.abs(J.v) * .55; for (let g = 0; g < 3 && i < route.length - 1; g++) { const nx = route[i + 1][0] - route[i][0], nz = route[i + 1][1] - route[i][1], d = Math.hypot(route[i][0] - p.x, route[i][1] - p.z); if (d < look || (d < 9 && (p.x - route[i][0]) * nx + (p.z - route[i][1]) * nz > 0)) i++; else break; } if (i >= route.length - 1 || Math.hypot(route.at(-1)[0] - p.x, route.at(-1)[1] - p.z) < 25) return { done: true, turns, t: n / S, off, max, stuck, flips, airt };
    const dx = route[i][0] - p.x, dz = route[i][1] - p.z, yaw = Math.atan2(J.fwd.x, J.fwd.z); let e = Math.atan2(dx, dz) - yaw; e = Math.atan2(Math.sin(e), Math.cos(e)); J.in.steer = Math.max(-1, Math.min(1, e * 2.2));
    const j = Math.min(route.length - 1, i + 1), k = Math.min(route.length - 1, i + 2), a1 = Math.atan2(route[j][0] - route[i][0], route[j][1] - route[i][1]), a2 = Math.atan2(route[k][0] - route[j][0], route[k][1] - route[j][1]), bend = Math.abs(Math.atan2(Math.sin(a2 - a1), Math.cos(a2 - a1))) + Math.abs(e), vt = Math.max(2.6, vmax / (1 + bend * 2.4)); J.in.throttle = J.v < vt ? Math.min(1, (vt - J.v) * .6 + .25) : 0; J.in.brake = J.v > vt + 1.5 ? .5 : 0;
    idle = Math.abs(J.v) < .4 && n > 120 ? idle + 1 : 0; if (idle > 80 && back <= 0) { back = 150; idle = 0; turns++; } if (back-- > 0) { J.in.steer = -Math.sign(e); J.in.throttle = 0; J.in.brake = J.v > -2.5 ? .8 : 0; }   // three-point turn
    J.tick(1 / S); P.r.step(); max = Math.max(max, J.v); if (Math.abs(J.v) < .4 && n > 200) { stuck += 1 / S; if (stuck > 25) return { done: false, STUCK: [i, route.length, p.x | 0, p.z | 0], above: p.y - W.deck(p.x, p.z), e: W.nearest(p.x, p.z, false, true).e, gear: J.dt.label, slip: J.slip.map(v => +v.toFixed(1)), up: J.up.y, statics: [...P.statics.keys()].length, off, flips, target: route[i], thr: J.in.throttle, steer: J.steer, yaw: Math.atan2(J.fwd.x, J.fwd.z) }; } if (J.up.y < .3) flips += 1 / S; if (J.air) airt += 1 / S; const q = W.nearest(p.x, p.z, false, true); if (q.e > 1) off += 1 / S;
    if (log && n % (S * 10) === 0) console.log((n / S).toFixed(0).padStart(4), 'v', J.v.toFixed(1), 'gear', J.dt.label, J.dt.rpm.toFixed(0), 'y', p.y.toFixed(1), 'above', (p.y - W.deck(p.x, p.z)).toFixed(2), 'e', q.e.toFixed(1), 'slip', Math.max(...J.slip).toFixed(1), 'surf', J.surf.join(''), 'up', J.up.y.toFixed(2), 'i', i);
  } return { done: false, i, n: route.length, off, max, stuck, flips, airt };
}
export const start = (J, r) => J.place(r[0][0], r[0][1], Math.atan2(r[2][0] - r[0][0], r[2][1] - r[0][1]));
