// Photographed CC0 skies, image-based light, the real Himalaya on the horizon, sun and shadows.
import * as THREE from 'three';
import ASSETS from '../assets.json';
import { uniforms } from './materials.js';

// sun: colour, strength; env: ambient strength; fog: colour, density; look
export const TIMES = {
  morning: { sky: 'day', sun: [1, .86, .68], I: 3.4, el: .42, az: 1.35, env: .8, fog: [.47, .6, .76], d: 3e-4, bg: .8, exp: 1 },
  day: { sky: 'day', sun: [1, .955, .88], I: 4.1, el: .92, az: 2.35, env: .85, fog: [.42, .58, .8], d: 1.9e-4, bg: .85, exp: 1 },
  sunset: { sky: 'sunset', sun: [1, .62, .33], I: 3.3, el: .2, az: 4.3, env: .62, fog: [.86, .66, .5], d: 3e-4, bg: .7, exp: 1.02 },
  rain: { sky: 'overcast', sun: [.8, .86, .95], I: .55, el: .9, az: 2.2, env: .95, fog: [.55, .6, .65], d: 1.7e-3, bg: .6, exp: .95, wet: 1 },
  night: { sky: 'night', sun: [.5, .62, 1], I: .42, el: .8, az: 2.6, env: .13, fog: [.022, .03, .05], d: 5e-4, bg: .045, exp: 1.15, night: 1 },
};

export class Sky {
  constructor(renderer, scene, base) {
    this.r = renderer; this.scene = scene; this.base = base; this.bg = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(60, 1, 200, 140000); this.pm = new THREE.PMREMGenerator(renderer);
    this.sun = new THREE.DirectionalLight(0xffffff, 3); this.sun.castShadow = true; scene.add(this.sun, this.sun.target); scene.fog = new THREE.FogExp2(0xffffff, 1e-4); this.bg.fog = scene.fog;
    this.farSun = new THREE.DirectionalLight(0xffffff, 3); this.bg.add(this.farSun, this.farSun.target);
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(100000, 48, 32), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { t: { value: null }, k: { value: 1 }, rot: { value: 0 }, f: { value: new THREE.Color() }, hz: { value: .5 } }, vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * viewMatrix * vec4(position + cameraPosition, 1.); }',
      fragmentShader: `varying vec3 d; uniform sampler2D t; uniform float k, rot, hz; uniform vec3 f; void main(){ vec3 n = normalize(d); float a = atan(n.z, n.x) / 6.2831853 + .5 + rot, v = acos(clamp(n.y, -1., 1.)) / 3.14159265 / .56; vec2 uv = vec2(fract(a), 1. - min(v, .885)); vec3 c = textureLod(t, uv, 0.).rgb; c = c * c * 8. * k; float h = exp(-max(n.y, 0.) * 9.) * hz; h = max(h, 1. - smoothstep(-.012, .085, n.y)); gl_FragColor = vec4(mix(c, f, h), 1.); }` }));
    this.dome.renderOrder = -1; this.dome.frustumCulled = false; this.bg.add(this.dome); this.envs = {};
  }
  shadows(size, radius) { const s = this.sun.shadow; s.mapSize.set(size, size); s.map?.dispose(); s.map = null; const c = s.camera; c.left = c.bottom = -radius; c.right = c.top = radius; c.near = 10; c.far = 900; c.updateProjectionMatrix(); s.bias = -.00025; s.normalBias = .06; s.radius = 2.2; this.texel = radius * 2 / size; }

  async far(meta) {
    const F = meta.far, a = new Uint16Array(await (await fetch(this.base + 'data/far.bin')).arrayBuffer()), p = new Float32Array(F.nx * F.nz * 3), n = new Int8Array(F.nx * F.nz * 4), idx = [];
    const inner = (x, z) => x > meta.x0 + 200 && x < meta.x1 - 200 && z > meta.z0 + 200 && z < meta.z1 - 200;
    for (let j = 0; j < F.nz; j++) for (let i = 0; i < F.nx; i++) { const k = j * F.nx + i, x = F.x0 + i * F.step, z = F.z0 + j * F.step, h = a[k] / 4; p.set([x, h - (inner(x, z) ? 140 : 0), z], k * 3); const l = a[k - 1] ?? a[k], r = a[k + 1] ?? a[k], u = a[k - F.nx] ?? a[k], d = a[k + F.nx] ?? a[k]; const nx = (l - r) / 4, nz = (u - d) / 4, m = Math.hypot(nx, nz, F.step * 2); n.set([nx / m * 127, F.step * 2 / m * 127, nz / m * 127], k * 4); if (i < F.nx - 1 && j < F.nz - 1) idx.push(k, k + F.nx, k + 1, k + 1, k + F.nx, k + F.nx + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(n, 4, true)); g.setIndex(new THREE.BufferAttribute(new Uint32Array(idx), 1)); g.computeBoundingSphere();
    const m = new THREE.MeshLambertMaterial(); m.customProgramCacheKey = () => 'himal'; m.onBeforeCompile = s => { s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW, vNn;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = position; vNn = normal;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vW, vNn; float h1(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); } float ns(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h1(i), h1(i+vec2(1,0)), f.x), mix(h1(i+vec2(0,1)), h1(i+vec2(1,1)), f.x), f.y); }`)
        .replace('#include <map_fragment>', `float q = ns(vW.xz * .0021) * .5 + ns(vW.xz * .009) * .3 + ns(vW.xz * .03) * .2, sl = 1. - normalize(vNn).y, a = vW.y + (q - .5) * 1300.; vec3 c = mix(vec3(.03,.05,.02), vec3(.09,.1,.04), q); c = mix(c, vec3(.17,.14,.1), smoothstep(3500., 4300., a)); float sn = smoothstep(4700., 5500., a - sl * 1500.); c = mix(c, vec3(.86,.89,.94), sn); c = mix(c, vec3(.2,.19,.19), smoothstep(.34, .6, sl + (q - .5) * .3) * smoothstep(4200., 5000., a) * .8); diffuseColor.rgb = c;`); };
    this.mount = new THREE.Mesh(g, m); this.bg.add(this.mount);
  }

  async set(name) {
    const T = this.T = TIMES[name], A = ASSETS.sky[T.sky]; this.name = name;
    if (!this.envs[T.sky]) {
      const b = new Uint8Array(await (await fetch(`${this.base}sky/${T.sky}.bin`)).arrayBuffer()), f = new Float32Array(256 * 128 * 4); for (let i = 0; i < 256 * 128; i++) { const e = 2 ** (b[i * 4 + 3] - 136) / A.ambient; for (let c = 0; c < 3; c++) f[i * 4 + c] = Math.min(b[i * 4 + c] * e, 12); f[i * 4 + 3] = 1; }
      // the lower half of these skies mirrors the sky: replace by dim ground bounce
      for (let y = 66; y < 128; y++) for (let x = 0; x < 256; x++) f.set([.2, .19, .13, 1], (y * 256 + x) * 4);
      const half = new Uint16Array(f.length); for (let i = 0; i < f.length; i++) half[i] = THREE.DataUtils.toHalfFloat(f[i]);
      const eq = new THREE.DataTexture(half, 256, 128, THREE.RGBAFormat, THREE.HalfFloatType); eq.mapping = THREE.EquirectangularReflectionMapping; eq.minFilter = eq.magFilter = THREE.LinearFilter; eq.flipY = true; eq.needsUpdate = true;
      const tex = await new THREE.TextureLoader().loadAsync(`${this.base}sky/${T.sky}.jpg`); tex.wrapS = THREE.RepeatWrapping; tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter; this.envs[T.sky] = { env: this.pm.fromEquirectangular(eq).texture, tex }; eq.dispose();
    }
    const E = this.envs[T.sky]; this.scene.environment = E.env; this.scene.environmentIntensity = T.env; this.bg.environment = E.env; this.bg.environmentIntensity = T.env;
    const dir = this.dir = new THREE.Vector3(Math.cos(T.el) * Math.sin(T.az), Math.sin(T.el), -Math.cos(T.el) * Math.cos(T.az)); uniforms.uSunDir.value.copy(dir);
    const az = Math.atan2(dir.z, dir.x) / 6.2831853 + .5, u = this.dome.material.uniforms; u.t.value = E.tex; u.k.value = T.bg; u.rot.value = A.u - az; u.f.value.setRGB(...T.fog); u.hz.value = T.wet ? .85 : .42; this.scene.environmentRotation.set(0, (A.u - az) * 6.2831853, 0);
    for (const l of [this.sun, this.farSun]) { l.color.setRGB(...T.sun); l.intensity = T.I; } this.farSun.position.copy(dir).multiplyScalar(1000);
    this.scene.fog.color.setRGB(...T.fog); this.scene.fog.density = T.d; uniforms.uWet.value = T.wet || 0; uniforms.uNight.value = T.night || 0; this.r.toneMappingExposure = T.exp;
  }
  update(cam, focus) {
    const c = this.cam; c.fov = cam.fov; c.aspect = cam.aspect; c.updateProjectionMatrix(); c.position.copy(cam.position); c.quaternion.copy(cam.quaternion);
    // snap the shadow frustum to its texel grid so shadows do not crawl
    const s = this.sun, m = this._m ??= new THREE.Matrix4(), v = this._v ??= new THREE.Vector3(); m.lookAt(this.dir, v.set(0, 0, 0), THREE.Object3D.DEFAULT_UP); const inv = (this._i ??= new THREE.Matrix4()).copy(m).invert(); v.copy(focus).applyMatrix4(inv); v.x = Math.round(v.x / this.texel) * this.texel; v.y = Math.round(v.y / this.texel) * this.texel; v.applyMatrix4(m); s.target.position.copy(v); s.position.copy(v).addScaledVector(this.dir, 420);
  }
}
