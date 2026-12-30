// Rapier world: streamed terrain heightfields, houses, trees, bridges, and the jeep on a ray-cast suspension.
import RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import { Drivetrain, GRIP, ROLL } from './drivetrain.js';
import { BOLERO } from './dims.js';

const TILE = 64, TN = 32, G = 9.81; export { RAPIER };

export class Physics {
  static async init() { await RAPIER.init(); }
  constructor(world, terrain) {
    this.W = world; this.T = terrain; this.r = new RAPIER.World({ x: 0, y: -G, z: 0 }); this.r.timestep = 1 / 60; this.tiles = new Map(); this.statics = new Map(); this.acc = 0; this.ground = this.r.createRigidBody(RAPIER.RigidBodyDesc.fixed());
  }
  _tile(key, tx, tz, h) { const m = new Float32Array(h), d = RAPIER.ColliderDesc.heightfield(TN, TN, m, { x: TILE, y: 1, z: TILE }).setTranslation((tx + .5) * TILE, 0, (tz + .5) * TILE).setFriction(.8); const old = this.tiles.get(key); if (old?.c) return; this.tiles.set(key, { c: this.r.createCollider(d, this.ground), tx, tz }); }
  _sync(tx, tz) { const o = new Float32Array((TN + 1) ** 2), s = TILE / TN; for (let i = 0; i <= TN; i++) for (let j = 0; j <= TN; j++) o[i * (TN + 1) + j] = this.W.height(tx * TILE + i * s, tz * TILE + j * s); return o; }
  /** Keep ground, houses, trees and bridges loaded around a point. force = build now (spawn). */
  stream(x, z, force = false) {
    const cx = Math.floor(x / TILE), cz = Math.floor(z / TILE);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const tx = cx + i, tz = cz + j, k = tx + ',' + tz, t = this.tiles.get(k); if (t?.c) continue; if (force || (!i && !j)) this._tile(k, tx, tz, this._sync(tx, tz)); else if (!t) { this.tiles.set(k, { tx, tz }); this.T.job({ phys: 1, x: tx * TILE, z: tz * TILE, size: TILE, n: TN }, m => this.tiles.has(k) && this._tile(k, tx, tz, m.phys)); } }
    for (const [k, t] of this.tiles) if (Math.abs(t.tx - cx) > 2 || Math.abs(t.tz - cz) > 2) { if (t.c) this.r.removeCollider(t.c, false); this.tiles.delete(k); }
    if (!force && this._sx !== undefined && Math.hypot(x - this._sx, z - this._sz) < 12) return; this._sx = x; this._sz = z; const keep = new Set(), W = this.W;
    const add = (k, f) => { keep.add(k); if (!this.statics.has(k)) this.statics.set(k, f()); };
    W.buildingsIn(x - 55, z - 55, x + 55, z + 55, b => add('b' + b.i, () => { const y = W.height(b.x, b.z); return this.r.createCollider(RAPIER.ColliderDesc.cuboid(b.w / 2, 5, b.d / 2).setTranslation(b.x, y + 3, b.z).setRotation(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -b.r)).setFriction(.3), this.ground); }));
    (W.parked || []).forEach((b, i) => { if (Math.hypot(b.x - x, b.z - z) < 45) add('p' + i, () => this.r.createCollider(RAPIER.ColliderDesc.cuboid(b.h[0], b.h[1], b.h[2]).setTranslation(b.x, W.height(b.x, b.z) + b.h[1] + .1, b.z).setRotation(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), b.r)).setFriction(.3), this.ground)); });
    for (const [tx, ty, tz, s] of this.T.trees.solid || []) if (Math.hypot(tx - x, tz - z) < 38) add('t' + tx.toFixed(1) + tz.toFixed(1), () => this.r.createCollider(RAPIER.ColliderDesc.cylinder(2, .24 * s).setTranslation(tx, ty + 1.6, tz).setFriction(.4), this.ground));
    const c = ((z - W.z0) / 32 | 0) * W.hw + ((x - W.x0) / 32 | 0); for (let d = -1; d <= 1; d++) for (let e = -1; e <= 1; e++) { const q = c + d * W.hw + e; for (let k = W.hs[q]; k < W.hs[q + 1]; k++) { const i = W.hi[k], E = W.edges[W.pe[i]]; if (E.river || !(W.pb[i] || W.pb[i + 1])) continue; add('d' + i, () => { const dx = W.px[i + 1] - W.px[i], dy = W.ph[i + 1] - W.ph[i], dz = W.pz[i + 1] - W.pz[i], L = Math.hypot(dx, dy, dz), nx = -dz / Math.hypot(dx, dz), nz = dx / Math.hypot(dx, dz), w = E.w / 2 + .5, v = [], up = [0, 1.0]; for (const [o, y] of [[i, 0], [i + 1, 0]]) for (const s of [-w, w]) for (const u of up) v.push(W.px[o] + nx * s, W.ph[o] + u + y, W.pz[o] + nz * s); return this.r.createCollider(RAPIER.ColliderDesc.trimesh(new Float32Array(v), new Uint32Array([0, 2, 4, 2, 6, 4, 0, 4, 1, 1, 4, 5, 2, 3, 6, 3, 7, 6])).setFriction(.6), this.ground); }); } }
    for (const [k, col] of this.statics) if (!keep.has(k)) { this.r.removeCollider(col, false); this.statics.delete(k); }
  }
  step(dt, before) { this.acc = Math.min(this.acc + dt, .1); let n = 0; while (this.acc >= 1 / 60) { before(1 / 60); this.r.step(); this.acc -= 1 / 60; n++; } return n; }
}

export class Jeep {
  constructor(phys) {
    this.P = phys; this.W = phys.W; const B = BOLERO, r = phys.r;
    this.body = r.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setCcdEnabled(true).setAngularDamping(.35).setCanSleep(false).setAdditionalMassProperties(1720, { x: 0, y: .62, z: .1 }, { x: 2650, y: 2900, z: 720 }, { x: 0, y: 0, z: 0, w: 1 }));
    this.col = [RAPIER.ColliderDesc.roundCuboid(.77, .26, 1.86, .06).setTranslation(0, .79, 0), RAPIER.ColliderDesc.roundCuboid(.7, .3, 1.05, .06).setTranslation(0, 1.47, -.75)].map(d => r.createCollider(d.setDensity(0).setFriction(.35).setRestitution(.12).setActiveEvents(0), this.body));
    const c = this.c = r.createVehicleController(this.body); c.indexUpAxis = 1; c.setIndexForwardAxis = 2;
    this.rest = .34; this.pos = [[B.track, B.front], [-B.track, B.front], [B.track, B.rear], [-B.track, B.rear]];
    this.pos.forEach(([x, z], i) => { c.addWheel({ x, y: .72, z }, { x: 0, y: -1, z: 0 }, { x: -1, y: 0, z: 0 }, this.rest, B.radius); c.setWheelSuspensionStiffness(i, i < 2 ? 27 : 25); c.setWheelSuspensionCompression(i, 2.6); c.setWheelSuspensionRelaxation(i, 3.7); c.setWheelMaxSuspensionTravel(i, .24); c.setWheelMaxSuspensionForce(i, 26000); c.setWheelSideFrictionStiffness(i, .95); });
    this.dt = new Drivetrain(); this.steer = 0; this.spin = [0, 0, 0, 0]; this.slip = [0, 0, 0, 0]; this.surf = [0, 0, 0, 0]; this.bump = [0, 0, 0, 0]; this.v = 0; this.in = { steer: 0, throttle: 0, brake: 0, hand: 0 }; this.rough = 0; this.prev = [new THREE.Vector3(), new THREE.Quaternion()]; this.cur = [new THREE.Vector3(), new THREE.Quaternion()]; this.fwd = new THREE.Vector3(0, 0, 1); this.up = new THREE.Vector3(0, 1, 0); this.wet = 0; this.odo = 0; this.impact = 0;
  }
  place(x, z, yaw) { const y = this.W.deck(x, z) + .25; this.P.stream(x, z, true); this.body.setTranslation({ x, y, z }, true); this.body.setRotation(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), true); this.body.setLinvel({ x: 0, y: 0, z: 0 }, true); this.body.setAngvel({ x: 0, y: 0, z: 0 }, true); this.dt.gear = 2; this.steer = 0; this.sync(); this.prev[0].copy(this.cur[0]); this.prev[1].copy(this.cur[1]); }
  sync() { this.prev[0].copy(this.cur[0]); this.prev[1].copy(this.cur[1]); this.cur[0].copy(this.body.translation()); this.cur[1].copy(this.body.rotation()); this.fwd.set(0, 0, 1).applyQuaternion(this.cur[1]); this.up.set(0, 1, 0).applyQuaternion(this.cur[1]); }
  tick(dt) {
    const I = this.in, c = this.c, lv = this.body.linvel(), W = this.W; this.sync(); const f = this.fwd, v = this.v = lv.x * f.x + lv.y * f.y + lv.z * f.z, av = Math.abs(v), D = this.dt;
    const dv = this._lv ? Math.hypot(lv.x - this._lv.x, lv.y - this._lv.y, lv.z - this._lv.z) : 0; this.impact = Math.max(this.impact * .9, dv > 1.6 ? dv : 0); this._lv = { x: lv.x, y: lv.y, z: lv.z };
    // ---- controls: S brakes, then selects reverse when stopped
    let thr = I.throttle, brk = I.brake; if (D.auto) { if (I.brake > .1 && I.throttle < .1 && v < .6) { if (D.gear !== 0) { D.gear = 0; D.cut = .2; } } else if (I.throttle > .1 && D.gear === 0 && v > -.8) { D.gear = 2; D.cut = .2; } if (D.gear === 0) { thr = I.brake; brk = I.throttle; } }
    const maxS = .60 / (1 + av * av * .0052), want = I.steer * maxS, rate = (Math.abs(want) < Math.abs(this.steer) ? 2.6 : 1.7) / (1 + av * .03); this.steer += Math.max(-rate * dt, Math.min(rate * dt, want - this.steer));
    const four = D.mode !== '2H', slipMax = Math.max(...this.slip), force = D.step(dt, v, thr, slipMax), share = four ? [.25, .25, .25, .25] : [0, 0, .5, .5]; let rough = 0, wheels = 0;
    const loads = this.pos.map((_, i) => c.wheelIsInContact(i) ? (c.wheelSuspensionForce(i) || 0) : 0), q = this.cur[1], p = this.cur[0], t = this._t ??= new THREE.Vector3();
    this.pos.forEach(([x, z], i) => {
      t.set(x, 0, z).applyQuaternion(q).add(p); const s = this.surf[i] = W.surface(t.x, t.z), b = W.bump(t.x, t.z, s); this.bump[i] += (b - this.bump[i]) * Math.min(1, dt * (10 + av * 6)); c.setWheelSuspensionRestLength(i, this.rest + this.bump[i]);
      const contact = c.wheelIsInContact(i), N = Math.min(loads[i], 9500), wetK = 1 - this.wet * (s === 0 ? .3 : .38), mu = GRIP[s] * wetK, cap = mu * N; let F = force * share[i];
      // traction limit: a spinning wheel digs, grips less and lets the engine rev; open diffs leak torque to the light wheel
      const mate = i ^ 1, light = contact ? Math.min(1, (loads[mate] || 0) / 3000) : 0, lsd = .78 + .22 * light, lim = cap * lsd; if (Math.abs(F) > lim && share[i]) { this.slip[i] = Math.min(this.slip[i] + (Math.abs(F) - lim) / 320 * dt * 5, 5); F = Math.sign(F) * lim * (1 - Math.min(.22, this.slip[i] * .03)); } else this.slip[i] = Math.max(0, this.slip[i] - dt * 14);
      if (!contact) { F = 0; if (thr > .1 && share[i]) this.slip[i] = Math.min(this.slip[i] + dt * 10, 5); } else { wheels++; rough += [.1, .4, .7, 1, .8][s]; }
      const roll = ROLL[s] * N * Math.min(1, av * 2) * Math.sign(v), front = i < 2; const net = F - roll;
      let B = brk * (front ? 62 : 40); if (I.hand && !front) B = 95; if (thr < .02 && brk < .02 && av < .35) B = 30; if (B > 0) { c.setWheelEngineForce(i, 0); c.setWheelBrake(i, Math.max(0, Math.min(B + Math.abs(roll) * dt, cap * dt * 1.05) - Math.sign(v) * F * dt * (av > .5 ? 1 : 0))); } else { c.setWheelEngineForce(i, net); c.setWheelBrake(i, 0); } c.setWheelFrictionSlip(i, 1.55 * mu * (I.hand && !front ? .55 : 1)); c.setWheelSteering(i, front ? this.steer * (1 + (x > 0 ? 1 : -1) * this.steer * .16) : 0);
      this.spin[i] += ((I.hand && !front ? 0 : v) + Math.sign(force) * this.slip[i]) / BOLERO.radius * dt;
    });
    this.rough = wheels ? rough / wheels : 0; this.air = wheels === 0; c.updateVehicle(dt, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, undefined, k => k.parent()?.handle !== this.body.handle);
    const sp = Math.hypot(lv.x, lv.y, lv.z), drag = .5 * 1.2 * .52 * 2.75 * sp; this.body.applyImpulse({ x: -lv.x * drag * dt, y: -lv.y * drag * dt, z: -lv.z * drag * dt }, true); this.odo += av * dt; this.grounded = wheels;
    if (this.up.y < .25 && sp < 1) this.flip = (this.flip || 0) + dt; else this.flip = 0;
  }
  wheelY(i) { return .72 - (this.c.wheelSuspensionLength(i) ?? this.rest) + this.bump[i] * .5; }
}
