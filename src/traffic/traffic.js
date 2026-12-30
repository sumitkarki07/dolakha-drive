// Left-hand traffic on the real road graph: buses, trucks, jeeps and motorbikes, spawned around the player.
import * as THREE from 'three';
import { RAPIER } from '../vehicle/physics.js';
import { makeBus, makeTruck, makeTrafficJeep, makeBike } from '../vehicle/models.js';

const POOL = [['bus', 0], ['bus', 1], ['truck', 0], ['jeep', 0], ['jeep', 1], ['bike', 0], ['bike', 1], ['bus', 2], ['truck', 1], ['jeep', 2], ['bike', 2], ['bike', 0], ['bus', 3], ['truck', 2]];
const SPEED = { bus: 9.5, truck: 8, jeep: 11.5, bike: 13 };

export class Traffic {
  constructor(scene, phys, count = 10) {
    this.W = phys.W; this.P = phys; this.scene = scene; this.t = 0; this.cars = POOL.slice(0, count).map(([type, v]) => {
      const obj = type === 'bus' ? makeBus(v) : type === 'truck' ? makeTruck(v) : type === 'bike' ? makeBike(v) : makeTrafficJeep([0xb9bdc0, 0x7a1f1c, 0x35506b][v], [['बा १२ च', '७०८१'], ['बा ८ च', '२३१०'], ['ना ३ च', '९९०२']][v]);
      obj.visible = false; scene.add(obj); const h = obj.userData.half, body = phys.r.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -500, 0)); phys.r.createCollider(RAPIER.ColliderDesc.cuboid(h[0], h[1] * .8, h[2]).setTranslation(0, h[1] + .35, 0).setFriction(.3), body);
      return { type, obj, body, half: h, live: false, v: 0, s: 0, e: null, dir: 1, a: {}, b: {}, q: new THREE.Quaternion(), pos: new THREE.Vector3(), horn: 0 };
    });
  }
  spawn(c, p, vel) {
    const W = this.W;
    for (let k = 0; k < 14; k++) { const a = Math.random() * 6.283, r = 150 + Math.random() * 230, x = p.x + Math.sin(a) * r + vel.x * 6, z = p.z + Math.cos(a) * r + vel.z * 6, q = W.nearest(x, z, false, true); if (q.seg < 0) continue; const e = W.edges[W.pe[q.seg]]; if (e.s > (c.type === 'bike' || c.type === 'jeep' ? 2 : 1) || e.c > 5 || e.len < 40) continue;
      const s = (q.seg - e.first) * 10 + 3; W.along(e, Math.min(s, e.len - 1), c.a); if (Math.hypot(c.a.x - p.x, c.a.z - p.z) < 130 || this.cars.some(o => o.live && o !== c && Math.hypot(o.pos.x - c.a.x, o.pos.z - c.a.z) < 26)) continue;
      Object.assign(c, { e, s: Math.min(s, e.len - 1), dir: Math.random() < .5 ? 1 : -1, live: true, v: SPEED[c.type] * .6, name: e.name, fresh: true }); c.obj.visible = true; return; }
  }
  _next(c) {                                      // choose the next road at a junction: prefer the same highway, never U-turn unless it ends
    const W = this.W, n = c.dir > 0 ? c.e.b : c.e.a, o = W.nodes.get(n).filter(i => i !== c.e.id).map(i => W.edges[i]).filter(e => e.s <= (c.type === 'bus' || c.type === 'truck' ? 1 : 2) && e.c <= 5); if (!o.length) { c.dir *= -1; return; }
    const same = o.filter(e => e.name === c.e.name && e.name), e = same.length && Math.random() < .85 ? same[0] : o[Math.random() * o.length | 0]; c.dir = e.a === n ? 1 : -1; c.e = e; c.s = c.dir > 0 ? 0 : e.len;
  }
  _point(c, s, out) { let e = c.e, d = c.dir; s = Math.max(0, Math.min(e.len, s)); this.W.along(e, s, out); const lane = e.w > 5.5 ? e.w * .24 : e.w * .13, tx = out.dx * d, tz = out.dz * d; out.x += tz * lane; out.z -= tx * lane; return out; }   // keep left
  update(dt, jeep, hornCb) {
    const p = jeep.cur[0], lv = jeep.body.linvel(); this.t += dt;
    for (const c of this.cars) {
      if (!c.live) { if (this.t > (c.wait || 0)) { this.spawn(c, p, lv); c.wait = this.t + .4; } continue; }
      const dx = p.x - c.pos.x, dz = p.z - c.pos.z, D = Math.hypot(dx, dz); if (!c.fresh && D > 520) { c.live = false; c.obj.visible = false; c.body.setTranslation({ x: 0, y: -500, z: 0 }, false); continue; }
      const wb = c.half[2] * .62, f = this._point(c, c.s + wb * c.dir, c.a), r = this._point(c, c.s - wb * c.dir, c.b), hx = f.x - r.x, hz = f.z - r.z, hl = Math.hypot(hx, hz) || 1, look = this._point(c, c.s + (wb + 14) * c.dir, this._l ??= {});
      const bend = Math.abs(Math.atan2(hx * (look.z - f.z) - hz * (look.x - f.x), hx * (look.x - f.x) + hz * (look.z - f.z))); let want = SPEED[c.type] / (1 + bend * 2.2) * [1, .72, .55, .4][c.e.s];
      const block = (ox, oz, gap) => { const fx = ox - c.pos.x, fz = oz - c.pos.z, al = (fx * hx + fz * hz) / hl, si = Math.abs(fx * hz - fz * hx) / hl; if (al > 0 && al < gap && si < c.half[0] + 1.15) { want = Math.min(want, Math.max(0, (al - gap * .55) * .9)); return true; } return false; };
      if (block(p.x, p.z, c.half[2] + 13) && D < 26) { c.horn -= dt; if (c.horn < 0) { c.horn = 2.5 + Math.random() * 3; hornCb?.(c, D); } } for (const o of this.cars) if (o !== c && o.live) block(o.pos.x, o.pos.z, c.half[2] + o.half[2] + 7);
      c.v += Math.max(-7 * dt, Math.min(1.9 * dt, want - c.v)); c.s += c.v * dt * c.dir; if (c.s < 0 || c.s > c.e.len) this._next(c);
      const m = this._m ??= new THREE.Matrix4(), P = this._p ??= new THREE.Vector3(), F = this._f ??= new THREE.Vector3(), L = this._r ??= new THREE.Vector3(), U = this._u ??= new THREE.Vector3(); P.set((f.x + r.x) / 2, (f.y + r.y) / 2 + .03, (f.z + r.z) / 2); F.set(hx, f.y - r.y, hz).normalize(); L.set(F.z, 0, -F.x).normalize(); U.crossVectors(F, L); m.makeBasis(L, U, F); const Q = this._q ??= new THREE.Quaternion(); Q.setFromRotationMatrix(m); const k = c.fresh ? 1 : 1 - Math.exp(-dt * 9); c.pos.lerp(P, c.fresh ? 1 : 1 - Math.exp(-dt * 14)); c.q.slerp(Q, k); c.fresh = false;
      c.obj.position.copy(c.pos); c.obj.quaternion.copy(c.q); if (c.type === 'bike') c.obj.rotateZ(-Math.atan2(hx * (look.z - f.z) - hz * (look.x - f.x), hx * (look.x - f.x) + hz * (look.z - f.z)) * .35); else c.obj.rotateZ(Math.sin(this.t * 2.3 + c.half[2]) * .008 * c.v * .3);
      c.body.setNextKinematicTranslation(c.pos); c.body.setNextKinematicRotation(c.q); for (const w of c.obj.userData.wheels) w.rotation.x += c.v * dt / w.position.y;
    }
  }
}
