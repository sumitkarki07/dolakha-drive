// 2.5 L turbo-diesel, 5-speed, part-time 4x4 with low range. Pure logic: unit-tested in tests/unit.
export const ENGINE = { idle: 800, max: 4200, curve: [[600, 90], [1000, 150], [1400, 205], [1800, 212], [2400, 205], [3000, 180], [3600, 150], [4200, 105], [4600, 0]] };   // rpm, Nm
export const GEARS = [-3.75, 0, 3.92, 2.26, 1.45, 1, .81], FINAL = 4.3, LOW = 2.48, WHEEL_R = .355;
export const torque = rpm => { const c = ENGINE.curve; if (rpm <= c[0][0]) return c[0][1]; for (let i = 1; i < c.length; i++) if (rpm < c[i][0]) { const [a, x] = c[i - 1], [b, y] = c[i]; return x + (y - x) * (rpm - a) / (b - a); } return 0; };
/** grip coefficient per surface: asphalt, gravel, dirt, rough, open ground */
export const GRIP = [.98, .74, .66, .62, .52], ROLL = [.014, .025, .036, .055, .08];

export class Drivetrain {
  constructor() { this.gear = 2; this.rpm = 800; this.mode = '2H'; this.auto = true; this.t = 0; this.cut = 0; this.reverse = false; }
  get ratio() { return GEARS[this.gear] * FINAL * (this.mode === '4L' ? LOW : 1); }
  get label() { return this.gear === 0 ? 'R' : this.gear === 1 ? 'N' : String(this.gear - 1); }
  shift(d) { const g = Math.max(0, Math.min(6, this.gear + d)); if (g !== this.gear) { this.gear = g; this.cut = .28; } }
  /** v: speed m/s (signed), thr 0..1, slip: extra wheel speed m/s. Returns wheel force demand in N (before grip limits). */
  step(dt, v, thr, slip = 0) {
    this.cut = Math.max(0, this.cut - dt); this.t += dt; const w = (Math.abs(v) + slip) / WHEEL_R, target = Math.max(w * Math.abs(this.ratio) * 9.5493, ENGINE.idle + thr * 1100 * (this.gear === 1 ? 2.6 : Math.abs(v) < 4 ? 1 : 0));
    this.rpm += (Math.min(target, 4500) - this.rpm) * Math.min(1, dt * 9);
    if (this.auto && this.cut === 0 && this.gear > 1 && this.t > .75) { const up = 2250 + thr * 1250, dn = 1150 + thr * 650; if (this.rpm > up && this.gear < 6 && slip < 1.5) { this.shift(1); this.t = 0; } else if (this.rpm < dn && this.gear > 2) { this.shift(-1); this.t = 0; } }
    if (this.gear === 1 || this.cut > 0) return 0; const drive = torque(this.rpm) * thr * (this.rpm > 4300 ? 0 : 1), brake = thr < .04 ? -Math.sign(v) * (18 + this.rpm * .016) * Math.min(1, Math.abs(v)) * Math.sign(this.ratio) : 0;
    return (drive + brake) * this.ratio * .87 / WHEEL_R;
  }
}
