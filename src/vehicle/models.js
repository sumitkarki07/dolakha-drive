// Vehicles, modelled in code: a boxy Bolero-style 4x4, the mountain bus and the painted Himalayan truck.
// Frame: +z forward, +y up, origin on the ground between the axles. (Right-hand drive: driver sits at -x.)
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BOLERO } from './dims.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
class Kit {                                       // collects parts per material and merges them into one mesh each
  constructor() { this.m = new Map(); }
  add(mat, g, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) { g = g.index ? g.toNonIndexed() : g; g.applyMatrix4(new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), V(1, 1, 1))); for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k); (this.m.get(mat) || this.m.set(mat, []).get(mat)).push(g); return this; }
  box(mat, w, h, d, x, y, z, r = 0, rx = 0, ry = 0, rz = 0) { return this.add(mat, r ? new RoundedBoxGeometry(w, h, d, 2, r) : new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz); }
  cyl(mat, r, l, x, y, z, axis = 'x', seg = 20, r2 = r) { return this.add(mat, new THREE.CylinderGeometry(r, r2, l, seg), x, y, z, axis === 'z' ? Math.PI / 2 : 0, 0, axis === 'x' ? Math.PI / 2 : 0); }
  beam(mat, a, b, w, d) { const L = a.distanceTo(b), g = new THREE.BoxGeometry(w, L, d), q = new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), b.clone().sub(a).normalize()); g.applyQuaternion(q); const c = a.clone().add(b).multiplyScalar(.5); return this.add(mat, g, c.x, c.y, c.z); }
  quad(mat, a, b, c, d) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([a, b, c, a, c, d].flatMap(v => v.toArray()), 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1], 2)); g.computeVertexNormals(); return this.add(mat, g); }
  build(cast = true) { const g = new THREE.Group(); for (const [mat, l] of this.m) { const m = new THREE.Mesh(l.length > 1 ? mergeGeometries(l) : l[0], mat); m.castShadow = cast && !mat.transparent; m.receiveShadow = true; g.add(m); } return g; }
}
/** profile in the z/y plane extruded across x */
const extrude = (shape, w, bevel = .03) => { const g = new THREE.ExtrudeGeometry(shape, { depth: w - bevel * 2, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 14 }); g.translate(0, 0, -(w - bevel * 2) / 2); g.rotateY(-Math.PI / 2); g.scale(-1, 1, 1); const p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv; for (let i = 0; i < p.count; i += 3) for (const a of [p, n, u]) for (let k = 0; k < a.itemSize; k++) { const o = i * a.itemSize + k, q = (i + 2) * a.itemSize + k, t = a.array[o]; a.array[o] = a.array[q]; a.array[q] = t; } return g; };
const poly = pts => { const s = new THREE.Shape(); pts.forEach(([z, y], i) => i ? s.lineTo(z, y) : s.moveTo(z, y)); s.closePath(); return s; };
const hole = pts => { const s = new THREE.Path(); const n = pts.length, r = .045; pts.forEach((p, i) => { const a = pts[(i + n - 1) % n], b = pts[(i + 1) % n], f = (q, k) => { const l = Math.hypot(q[0] - p[0], q[1] - p[1]); return [p[0] + (q[0] - p[0]) / l * k, p[1] + (q[1] - p[1]) / l * k]; }, u = f(a, r), v = f(b, r); i ? s.lineTo(...u) : s.moveTo(...u); s.quadraticCurveTo(p[0], p[1], ...v); }); s.closePath(); return s; };

export const dirt = { value: .12 };
/** Clear-coat paint that collects road dust from the sills upward. */
export function paint(color, own = null) {
  const m = new THREE.MeshPhysicalMaterial({ color, roughness: .38, metalness: .05, clearcoat: 1, clearcoatRoughness: .08 }), u = own || dirt;
  m.onBeforeCompile = s => { s.uniforms.uD = u; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vL;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvL = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vL; uniform float uD; float dm; float hh(vec3 p){ return fract(sin(dot(p, vec3(12.98, 78.23, 37.7))) * 43758.5); } float vn(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(mix(hh(i),hh(i+vec3(1,0,0)),f.x),mix(hh(i+vec3(0,1,0)),hh(i+vec3(1,1,0)),f.x),f.y),mix(mix(hh(i+vec3(0,0,1)),hh(i+vec3(1,0,1)),f.x),mix(hh(i+vec3(0,1,1)),hh(i+vec3(1,1,1)),f.x),f.y),f.z); }')
      .replace('#include <map_fragment>', '#include <map_fragment>\n{ float q = vn(vL * vec3(5., 9., 3.)) * .6 + vn(vL * 23.) * .4; dm = smoothstep(.25, .8, uD * 1.5 * smoothstep(1.75, .35, vL.y) + (q - .5) * .55 * min(1., uD * 4.)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.27, .2, .13), dm * .92); }')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness, .95, dm);').replace('#include <clearcoat_normal_fragment_maps>', '#include <clearcoat_normal_fragment_maps>').replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat *= 1. - dm;'); };
  m.customProgramCacheKey = () => 'paint'; return m;
}
const std = (color, roughness, metalness = 0, more = {}) => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...more });
export const M = {
  black: std(0x17181a, .72), rubber: std(0x131313, .92), chrome: std(0xd8dade, .16, 1), steel: std(0xa9adb2, .38, .85), dark: std(0x08090a, .95), seat: std(0x6a6258, .9), dash: std(0x3a3733, .8),
  glass: new THREE.MeshPhysicalMaterial({ color: 0x0b1210, roughness: .04, metalness: 0, transparent: true, opacity: .42, side: THREE.DoubleSide, depthWrite: false }),
  lens: new THREE.MeshPhysicalMaterial({ color: 0x9fb0bb, roughness: .06, metalness: .35, clearcoat: 1, emissive: 0xfff2d8, emissiveIntensity: 0 }), amber: std(0xd9720f, .25, 0, { emissive: 0xff7a10, emissiveIntensity: 0 }), red: std(0x8e0b0b, .25, 0, { emissive: 0xff1a0a, emissiveIntensity: 0 }), white: std(0xeeeeea, .5),
};
const canvasMat = (w, h, draw, opt = {}) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return new THREE.MeshStandardMaterial({ map: t, roughness: .45, ...opt }); };
const plate = (txt, bg = '#b3121d', fg = '#fff') => canvasMat(256, 96, (x, w, h) => { x.fillStyle = bg; x.fillRect(0, 0, w, h); x.strokeStyle = fg; x.lineWidth = 4; x.strokeRect(5, 5, w - 10, h - 10); x.fillStyle = fg; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = '700 32px Mukta, sans-serif'; x.fillText(txt[0], w / 2, 30); x.font = '700 40px Mukta, sans-serif'; x.fillText(txt[1], w / 2, 68); });

export function makeWheel(r = .355, w = .22, style = 'suv') {
  const k = new Kit(), t = w / 2, prof = [[r * .62, -t * .86], [r * .8, -t], [r * .93, -t * .96], [r * .985, -t * .8], [r, -t * .55], [r, t * .55], [r * .985, t * .8], [r * .93, t * .96], [r * .8, t], [r * .62, t * .86]];
  k.add(M.rubber, new THREE.LatheGeometry(prof.map(p => new THREE.Vector2(...p)), 40), 0, 0, 0, 0, 0, Math.PI / 2);
  for (let i = 0; i < 30; i++) for (const s of [-1, 1]) { const a = (i + (s > 0 ? .5 : 0)) / 30 * 6.2832; k.add(M.rubber, new THREE.BoxGeometry(w * .36, .016, r * .13), s * w * .29, Math.cos(a) * (r + .004), Math.sin(a) * (r + .004), a, 0, 0); }
  const rim = style === 'truck' ? M.white : M.steel; k.add(rim, new THREE.LatheGeometry([[r * .63, -t * .8], [r * .6, -t * .5], [r * .56, 0], [r * .6, t * .5], [r * .66, t * .88], [r * .62, t * .9]].map(p => new THREE.Vector2(...p)), 36), 0, 0, 0, 0, 0, -Math.PI / 2);
  for (const s of [-1, 1]) { k.cyl(rim, r * .6, .025, s * t * .42, 0, 0, 'x', 32); k.cyl(rim, r * .24, .05, s * t * .62, 0, 0, 'x', 24, r * .2); k.cyl(M.black, r * .1, .03, s * t * .84, 0, 0, 'x', 16); for (let i = 0; i < 10; i++) { const a = i / 10 * 6.2832; k.cyl(M.dark, r * .068, .03, s * t * .44, Math.cos(a) * r * .43, Math.sin(a) * r * .43, 'x', 10); } for (let i = 0; i < 5; i++) { const a = i / 5 * 6.2832; k.cyl(M.chrome, r * .032, .03, s * t * .58, Math.cos(a) * r * .15, Math.sin(a) * r * .15, 'x', 6); } }
  return k.build();
}

export { BOLERO };
/** full = interior, lights and steering wheel for the player's car; traffic uses the light version. */
export function makeBolero(color = 0xc6c8c4, full = true, no = ['बा ३ च', '४५२१']) {
  const body = full ? paint(color) : paint(color, { value: .3 }), k = new Kit(), { front: F, rear: R } = BOLERO;
  const arch = (s, z, r) => { s.lineTo(z + r, .44); s.absarc(z, .40, r, .09, Math.PI - .09, false); };
  // lower body with real wheel arches
  const s = new THREE.Shape(); s.moveTo(-1.93, .52); s.lineTo(-1.95, 1.12); s.lineTo(.86, 1.12); s.lineTo(.9, 1.155); s.quadraticCurveTo(1.45, 1.14, 1.86, 1.065); s.quadraticCurveTo(1.93, 1.05, 1.935, .98); s.lineTo(1.945, .56); s.lineTo(1.78, .44); arch(s, F, .445); s.lineTo(F - .44, .4); s.lineTo(R + .46, .4); arch(s, R, .445); s.lineTo(-1.82, .46); s.closePath();
  k.add(body, extrude(s, 1.66, .035)); 
  k.box(M.dark, 1.1, .62, 3.5, 0, .7, 0); k.box(M.dark, 1.5, .1, 2.0, 0, .42, 0);
  for (const x of [-1, 1]) {                                     // flared arches, sills, cladding
    for (const z of [F, R]) k.add(body, new THREE.TorusGeometry(.47, .042, 10, 28, Math.PI), x * .84, .4, z, 0, Math.PI / 2, 0);
    k.box(M.black, .05, .13, 1.6, x * .85, .62, -.02, .02); k.box(M.black, .16, .045, 1.55, x * .9, .37, -.02, .02); for (const z of [-.6, .5]) k.box(M.black, .2, .05, .05, x * .78, .4, z);
    k.box(M.black, .03, .07, .3, x * .845, .62, 1.86 - .13, .01); k.box(M.black, .03, .1, .42, x * .845, .62, -1.86 + .1, .01);
    for (const z of [.78, -.12, -.95]) k.box(M.dark, .008, .66, .012, x * .835, .8, z);                 // door shut-lines
    for (const z of [.02, -.82]) { k.box(M.black, .035, .035, .17, x * .85, .98, z, .012); }
    const g = new THREE.Shape(); [[.87, 1.12], [.35, 1.775], [-1.84, 1.775], [-1.945, 1.12]].forEach((p, i) => i ? g.lineTo(...p) : g.moveTo(...p)); g.closePath(); g.holes = [hole([[.72, 1.16], [.31, 1.69], [-.08, 1.69], [-.08, 1.16]]), hole([[-.18, 1.16], [-.18, 1.69], [-.9, 1.69], [-.93, 1.16]]), hole([[-1.03, 1.18], [-1.01, 1.69], [-1.74, 1.69], [-1.83, 1.18]])];
    k.add(body, extrude(g, .05, .012), x * .795, 0, 0, 0, 0, 0); 
    k.quad(M.glass, V(x * .79, 1.14, .78), V(x * .79, 1.14, -1.88), V(x * .79, 1.72, -1.78), V(x * .79, 1.72, .33));
    k.box(M.black, .02, .56, .1, x * .815, 1.42, -.13, 0, 0, 0, 0); k.box(M.black, .02, .56, .085, x * .815, 1.42, -.97);
    k.box(M.black, .1, .19, .06, x * 1.0, 1.24, .72, .025); k.box(M.black, .14, .03, .04, x * .9, 1.17, .73); k.quad(M.chrome, V(x * .955, 1.16, .688), V(x * 1.045, 1.16, .688), V(x * 1.045, 1.32, .688), V(x * .955, 1.32, .688));
    k.box(M.amber, .02, .045, .1, x * .842, .93, 1.02, .008);
    k.beam(M.black, V(x * .62, 1.89, .1), V(x * .62, 1.89, -1.6), .03, .035); for (const z of [.05, -.7, -1.55]) k.box(M.black, .04, .06, .06, x * .62, 1.855, z);
    // lamps
    k.box(M.black, .4, .27, .06, x * .62, .89, 1.965, .02); k.box(M.chrome, .235, .2, .05, x * .57, .89, 1.98, .02); k.box(M.lens, .2, .165, .04, x * .57, .89, 1.996, .018); k.cyl(M.chrome, .06, .03, x * .57, .89, 2.004, 'z', 24); k.box(M.amber, .1, .2, .05, x * .755, .89, 1.985, .015);
    k.box(M.red, .1, .3, .05, x * .77, .95, -1.985, .015); k.box(M.amber, .1, .09, .052, x * .77, .83, -1.987, .01); k.box(M.white, .1, .07, .052, x * .77, .74, -1.987, .01);
    k.cyl(M.lens, .058, .03, x * .62, .55, 2.075, 'z', 20); k.cyl(M.chrome, .07, .02, x * .62, .55, 2.066, 'z', 20);
    k.box(M.rubber, .24, .3, .02, x * .76, .26, F - .52, 0, .12); k.box(M.rubber, .24, .3, .02, x * .76, .28, R - .53, 0, .12);
  }
  // face: seven upright slots, square bumper
  k.box(M.dark, .86, .27, .06, 0, .89, 1.965, .02); for (let i = 0; i < 8; i++) k.box(M.chrome, .034, .23, .04, -.35 + i * .1, .89, 1.99, .01); k.box(M.chrome, .9, .026, .05, 0, 1.035, 1.985, .008); k.box(M.chrome, .9, .02, .05, 0, .745, 1.985, .008);
  k.box(M.black, 1.74, .24, .2, 0, .57, 1.98, .05); k.box(M.dark, 1.0, .09, .012, 0, .66, 2.078); k.box(M.black, 1.72, .2, .16, 0, .57, -1.99, .04);
  k.box(body, 1.05, .03, .72, 0, 1.135, 1.42, .012, .085); k.box(M.black, 1.3, .03, .12, 0, 1.165, .9, .01);
  // roof, windscreen, rear glass
  k.box(body, 1.62, .075, 2.3, 0, 1.8, -.74, .035); for (const x of [-.45, -.15, .15, .45]) k.box(body, .05, .02, 1.9, x, 1.842, -.78, .008);
  for (const z of [-.05, -.55, -1.05, -1.5]) k.beam(M.black, V(-.62, 1.895, z), V(.62, 1.895, z), .025, .025);
  k.quad(M.glass, V(-.76, 1.14, .885), V(.76, 1.14, .885), V(.74, 1.76, .38), V(-.74, 1.76, .38)); for (const x of [-1, 1]) k.beam(body, V(x * .785, 1.11, .885), V(x * .765, 1.79, .36), .07, .06); k.box(M.black, 1.5, .03, .03, 0, 1.15, .885);
  for (const x of [-.45, .2]) k.beam(M.black, V(x, 1.165, .91), V(x + .42, 1.3, .8), .014, .014);
  k.box(body, 1.6, .16, .05, 0, 1.18, -1.93, .02); k.box(body, 1.6, .1, .05, 0, 1.73, -1.86, .02); for (const x of [-1, 1]) k.beam(body, V(x * .76, 1.12, -1.94), V(x * .75, 1.76, -1.85), .09, .05); k.quad(M.glass, V(.73, 1.24, -1.925), V(-.73, 1.24, -1.925), V(-.72, 1.7, -1.86), V(.72, 1.7, -1.86));
  const sp = makeWheel(); sp.children.forEach(c => { const g = c.geometry.clone(); k.add(c.material, g, .05, 1.07, -2.1, 0, Math.PI / 2, 0); }); k.box(M.black, .3, .3, .1, .05, 1.07, -1.99, .03); k.box(M.chrome, .14, .03, .03, -.55, 1.0, -1.965);
  const p = plate(no); k.quad(p, V(-.2, .46, 2.086), V(.2, .46, 2.086), V(.2, .61, 2.086), V(-.2, .61, 2.086)); k.quad(p, V(.21, .5, -2.075), V(-.21, .5, -2.075), V(-.21, .66, -2.075), V(.21, .66, -2.075));
  // side graphic
  const deco = canvasMat(1024, 128, (x, w, h) => { x.clearRect(0, 0, w, h); x.fillStyle = '#7d1420'; x.beginPath(); x.moveTo(0, 96); x.lineTo(700, 96); x.lineTo(1024, 40); x.lineTo(700, 74); x.lineTo(0, 74); x.fill(); x.fillStyle = '#58606a'; x.beginPath(); x.moveTo(0, 112); x.lineTo(720, 112); x.lineTo(960, 66); x.lineTo(710, 102); x.lineTo(0, 102); x.fill(); x.font = 'italic 800 58px Mukta, sans-serif'; x.fillStyle = '#30343a'; x.fillText('DOLAKHA 4WD', 40, 58); }, { transparent: true, polygonOffset: true, polygonOffsetFactor: -2 });
  for (const x of [-1, 1]) { const y0 = .7, y1 = .9, z0 = -.86, z1 = .82, X = x * .8375; x > 0 ? k.quad(deco, V(X, y0, z1), V(X, y0, z0), V(X, y1, z0), V(X, y1, z1)) : k.quad(deco, V(X, y0, z0), V(X, y0, z1), V(X, y1, z1), V(X, y1, z0)); }
  if (full) {
    k.box(M.dash, 1.5, .22, .34, 0, 1.06, .62, .05); k.box(M.dash, .34, .1, .2, -.38, 1.2, .62, .03); k.box(M.black, .3, .16, .03, 0, 1.08, .445, .01); k.box(M.dash, .2, .35, .5, 0, .8, .3, .03); k.cyl(M.black, .012, .24, .02, 1.0, .22, 'y', 8); k.add(M.black, new THREE.SphereGeometry(.03, 12, 10), .02, 1.13, .22);
    for (const [x, z] of [[-.38, -.12], [.38, -.12], [-.38, -.95], [.38, -.95]]) { k.box(M.seat, .5, .14, .5, x, .86, z, .05); k.box(M.seat, .5, .62, .13, x, 1.2, z - .27, .05, -.14); k.box(M.seat, .26, .16, .09, x, 1.56, z - .33, .04); }
    k.box(M.dash, 1.52, .02, 2.2, 0, 1.755, -.72);
    // marigold garland and prayer flags on the dash: every Nepali jeep has them
    const mg = std(0xf08a00, .8); for (let i = 0; i <= 14; i++) { const t = i / 14 * 2 - 1; k.add(mg, new THREE.SphereGeometry(.022, 7, 6), t * .5, 1.24 - (1 - t * t) * .09, .73); }
  }
  const g = k.build(); g.userData.body = body;
  if (full) { const st = new Kit(); st.add(M.black, new THREE.TorusGeometry(.185, .016, 10, 32)); st.box(M.black, .34, .035, .02, 0, 0, 0, .01); st.box(M.black, .035, .18, .02, 0, -.09, 0, .01); st.cyl(M.black, .05, .03, 0, 0, 0, 'z'); const w = st.build(false), piv = new THREE.Group(); piv.position.set(-.38, 1.14, .4); piv.rotation.x = .42; piv.add(w); g.add(piv); g.userData.steer = w; }
  return g;
}

// ---- mountain bus -------------------------------------------------------------------------------------------------
const BUS = [['#c4161c', '#f5b800', '#0d5aa7'], ['#0b6b3a', '#f3d02f', '#d11f26'], ['#1446a0', '#ff7a00', '#f2f2f2'], ['#7a1fa2', '#ffd54f', '#00a99d']], ROUTE = ['चरिकोट – जिरी', 'काठमाडौं – चरिकोट', 'सिंगटी – चरिकोट', 'जिरी – काठमाडौं'], SAY = ['हिमालको रानी', 'भेटौंला है साथी', 'माया दोलखा', 'दोलखाली एक्सप्रेस'];
const place4 = (obj, wheels) => { for (const [w, x, z] of wheels) { const c = w.clone(); c.position.set(x, w.userData.r, z); obj.add(c); (obj.userData.wheels ??= []).push(c); } };
export function makeBus(i = 0) {
  const k = new Kit(), [a, b, c] = BUS[i % 4], L = 8.4, W = 2.25;
  const art = (x, w, h) => { x.fillStyle = a; x.fillRect(0, 0, w, h); x.fillStyle = b; x.beginPath(); x.moveTo(0, h * .66); x.bezierCurveTo(w * .3, h * .5, w * .55, h * .95, w, h * .6); x.lineTo(w, h * .74); x.bezierCurveTo(w * .55, h * 1.06, w * .3, h * .62, 0, h * .8); x.fill(); x.fillStyle = c; x.fillRect(0, h * .9, w, h * .1); x.fillRect(0, 0, w, h * .07); for (let q = 0; q < 26; q++) { x.fillStyle = q % 2 ? b : '#fff'; x.beginPath(); x.arc((q + .5) * w / 26, h * .95, h * .022, 0, 7); x.fill(); } };
  const side = canvasMat(2048, 512, (x, w, h) => { art(x, w, h); x.fillStyle = '#0c1114'; for (let q = 0; q < 8; q++) { x.beginPath(); x.roundRect(70 + q * 240, h * .13, 214, h * .31, 14); x.fill(); x.fillStyle = 'rgba(140,170,185,.28)'; x.fillRect(80 + q * 240, h * .15, 60, h * .27); x.fillStyle = '#0c1114'; } x.fillStyle = '#fff'; x.font = '800 74px Mukta, sans-serif'; x.textAlign = 'center'; x.strokeStyle = '#0008'; x.lineWidth = 8; x.strokeText(SAY[i % 4], w * .5, h * .635); x.fillText(SAY[i % 4], w * .5, h * .635); });
  const fr = canvasMat(512, 512, (x, w, h) => { art(x, w, h); x.fillStyle = '#0b1013'; x.beginPath(); x.roundRect(30, 96, w - 60, 178, 18); x.fill(); x.fillStyle = 'rgba(150,180,195,.25)'; x.fillRect(46, 108, 180, 150); x.fillStyle = '#111'; x.fillRect(60, 18, w - 120, 62); x.fillStyle = '#ffd23c'; x.font = '700 42px Mukta, sans-serif'; x.textAlign = 'center'; x.fillText(ROUTE[i % 4], w / 2, 64); x.fillStyle = '#1a1c1e'; x.fillRect(130, 330, w - 260, 70); x.fillStyle = '#cfd3d6'; for (let q = 0; q < 6; q++) x.fillRect(138, 336 + q * 11, w - 276, 4); });
  const bk = canvasMat(512, 512, (x, w, h) => { art(x, w, h); x.fillStyle = '#0b1013'; x.beginPath(); x.roundRect(70, 70, w - 140, 130, 16); x.fill(); x.fillStyle = '#fff'; x.textAlign = 'center'; x.font = '800 48px Mukta, sans-serif'; x.fillText('हर्न प्लिज', w / 2, 262); x.font = '700 34px Mukta, sans-serif'; x.fillText('ढुङ्गेल यातायात', w / 2, 420); });
  const base = std(new THREE.Color(a), .4), y0 = .55, y1 = 2.85, X = W / 2, Z = L / 2;
  k.box(base, W - .06, y1 - y0 - .06, L - .06, 0, (y0 + y1) / 2, 0, .1); k.box(M.white, W - .1, .1, L - .1, 0, y1 + .02, 0, .05);
  k.quad(side, V(X, y0, Z - .12), V(X, y0, -Z + .12), V(X, y1 - .05, -Z + .12), V(X, y1 - .05, Z - .12)); k.quad(side, V(-X, y0, -Z + .12), V(-X, y0, Z - .12), V(-X, y1 - .05, Z - .12), V(-X, y1 - .05, -Z + .12)); k.quad(fr, V(-X + .1, y0, Z), V(X - .1, y0, Z), V(X - .1, y1 - .05, Z), V(-X + .1, y1 - .05, Z)); k.quad(bk, V(X - .1, y0, -Z), V(-X + .1, y0, -Z), V(-X + .1, y1 - .05, -Z), V(X - .1, y1 - .05, -Z));
  k.box(M.chrome, W, .16, .16, 0, .56, Z + .06, .04); k.box(M.black, W, .16, .14, 0, .56, -Z - .05, .04); k.box(M.dark, 1.4, .4, L - .6, 0, .5, 0);
  for (const s of [-1, 1]) { k.cyl(M.lens, .12, .06, s * .85, 1.0, Z + .01, 'z'); k.box(M.amber, .14, .1, .05, s * .85, .8, Z + .01); k.box(M.red, .16, .24, .05, s * .92, 1.0, -Z - .01); k.box(M.black, .1, .34, .06, s * 1.28, 2.1, Z - .02, .02); k.beam(M.black, V(s * 1.05, 2.4, Z - .1), V(s * 1.28, 2.25, Z - .02), .03, .03); k.beam(M.steel, V(s * .95, y1 + .32, Z - 2), V(s * .95, y1 + .32, -Z + .3), .035, .035); for (let q = 0; q < 6; q++) k.beam(M.steel, V(s * .95, y1, Z - 2 - q * 1.22), V(s * .95, y1 + .32, Z - 2 - q * 1.22), .03, .03); }
  for (let q = 0; q < 6; q++) k.beam(M.steel, V(-.95, y1 + .1, Z - 2 - q * 1.22), V(.95, y1 + .1, Z - 2 - q * 1.22), .03, .03);
  const lug = ['#8c4a2f', '#c9b48a', '#2d5f8a', '#4a5a34', '#a33'].map(q => std(new THREE.Color(q), .9)); for (let q = 0; q < 11; q++) k.box(lug[q % 5], .4 + q * 37 % 5 * .09, .28 + q * 13 % 4 * .07, .5 + q * 7 % 3 * .14, (q * 29 % 10 / 10 - .45) * 1.3, y1 + .28, Z - 2.4 - q * .52, .07);
  const g = k.build(), w = makeWheel(.48, .28, 'truck'); w.userData.r = .48; place4(g, [[w, .95, Z - 1.7], [w, -.95, Z - 1.7], [w, .93, -Z + 2.1], [w, -.93, -Z + 2.1]]); g.userData.half = [W / 2, 1.45, L / 2]; return g;
}
export function makeTruck(i = 0) {
  const k = new Kit(), cab = std([0xe06a10, 0x1d5fa8, 0xb51f1f][i % 3], .4), bed = canvasMat(1024, 256, (x, w, h) => { x.fillStyle = ['#0c5fa5', '#c22a1e', '#1c7a46'][i % 3]; x.fillRect(0, 0, w, h); for (let q = 0; q < 8; q++) { x.strokeStyle = '#ffd23c'; x.lineWidth = 6; x.strokeRect(q * 128 + 10, 14, 108, h - 28); x.fillStyle = ['#fff', '#ffd23c', '#ff6fa5', '#7de0c6'][q % 4]; for (let p = 0; p < 8; p++) { const a = p * .785; x.beginPath(); x.ellipse(q * 128 + 64 + Math.cos(a) * 24, h / 2 + Math.sin(a) * 24, 17, 8, a, 0, 7); x.fill(); } x.fillStyle = '#d2222d'; x.beginPath(); x.arc(q * 128 + 64, h / 2, 13, 0, 7); x.fill(); } });
  const back = canvasMat(512, 256, (x, w, h) => { x.fillStyle = '#f2b705'; x.fillRect(0, 0, w, h); x.fillStyle = '#b3121d'; x.textAlign = 'center'; x.font = '800 64px Mukta, sans-serif'; x.fillText('HORN PLEASE', w / 2, 90); x.font = '700 52px Mukta, sans-serif'; x.fillText(['जय कालिन्चोक माई', 'सडकको राजा', 'बिस्तारै जाऔं'][i % 3], w / 2, 190); });
  const X = 1.15; k.box(cab, 2.2, 1.5, 1.7, 0, 1.62, 2.45, .12); k.box(cab, 2.1, .5, 1.6, 0, 2.55, 2.4, .14); k.quad(M.glass, V(-.95, 1.75, 3.31), V(.95, 1.75, 3.31), V(.9, 2.42, 3.29), V(-.9, 2.42, 3.29)); k.box(M.dark, 1.85, .66, .02, 0, 2.08, 3.292); for (const s of [-1, 1]) { k.box(M.dark, .02, .56, .9, s * 1.1, 2.05, 2.6); k.cyl(M.lens, .13, .06, s * .82, 1.12, 3.32, 'z'); k.box(M.amber, .14, .1, .05, s * .82, .92, 3.32); k.box(M.red, .16, .2, .05, s * .95, .95, -3.42); }
  k.box(M.black, 1.2, .4, .04, 0, 1.3, 3.31); for (let q = 0; q < 5; q++) k.box(M.chrome, 1.16, .03, .04, 0, 1.16 + q * .075, 3.33); k.box(M.chrome, 2.3, .22, .2, 0, .72, 3.36, .05); k.box(M.dark, 1, .3, 6.4, 0, .85, 0);
  const z0 = -3.4, z1 = 1.5, y0 = 1.05, y1 = 2.45, w = std(0x6e4a2c, .9); k.box(w, 2.3, .1, z1 - z0, 0, y0, (z0 + z1) / 2); k.quad(bed, V(X, y0, z1), V(X, y0, z0), V(X, y1, z0), V(X, y1, z1)); k.quad(bed, V(-X, y0, z0), V(-X, y0, z1), V(-X, y1, z1), V(-X, y1, z0)); k.quad(back, V(X, y0, z0), V(-X, y0, z0), V(-X, y1, z0), V(X, y1, z0)); k.box(std(0x9c8f7a, 1), 2.26, 1.15, z1 - z0 - .04, 0, 1.65, (z0 + z1) / 2, .02); k.box(std(0x3c5a3a, .95), 2.32, .3, z1 - z0 - .4, 0, 2.5, (z0 + z1) / 2, .12);
  const g = k.build(), t = makeWheel(.5, .3, 'truck'); t.userData.r = .5; place4(g, [[t, .95, 2.2], [t, -.95, 2.2], [t, .92, -2.1], [t, -.92, -2.1]]); g.userData.half = [1.18, 1.3, 3.45]; return g;
}
export function makeTrafficJeep(color, no) { const g = makeBolero(color, false, no), w = makeWheel(); w.userData.r = BOLERO.radius; place4(g, [[w, .73, BOLERO.front], [w, -.73, BOLERO.front], [w, .73, BOLERO.rear], [w, -.73, BOLERO.rear]]); g.userData.half = [.87, .9, 2]; return g; }
export function makeBike(i = 0) {
  const k = new Kit(), c = std([0xb01217, 0x111417, 0x1a4b9c][i % 3], .35), jac = std([0x3a4654, 0x7a2f22, 0x2f5a3c][i % 3], .9), skin = std(0x9a6a4a, .8), hel = std([0xeeeeee, 0x222222, 0xc9302c][i % 3], .25);
  k.box(c, .26, .22, .5, 0, .86, .18, .09); k.box(M.black, .26, .1, .7, 0, .86, -.38, .04); k.box(M.steel, .26, .32, .34, 0, .5, .05, .05); for (const s of [-1, 1]) { k.beam(M.chrome, V(s * .09, .32, .68), V(s * .07, .98, .42), .035, .035); k.beam(M.black, V(s * .09, .32, -.62), V(s * .1, .75, -.35), .035, .035); k.beam(M.black, V(s * .08, 1.02, .38), V(s * .34, 1.08, .28), .03, .03); k.beam(jac, V(s * .2, 1.36, -.12), V(s * .3, 1.1, .24), .1, .1); k.beam(std(0x2a3140, .9), V(s * .12, .95, -.15), V(s * .17, .78, .24), .14, .14); k.beam(std(0x2a3140, .9), V(s * .17, .8, .22), V(s * .17, .4, .02), .12, .12); }
  k.cyl(M.lens, .09, .08, 0, .92, .52, 'z'); k.box(M.red, .12, .06, .04, 0, .84, -.75); k.box(jac, .4, .56, .26, 0, 1.22, -.16, .1, .12); k.add(hel, new THREE.SphereGeometry(.15, 16, 12), 0, 1.65, -.08); k.box(M.dark, .2, .1, .06, 0, 1.64, .05, .02); k.box(skin, .1, .1, .1, 0, 1.5, -.1);
  const g = k.build(), w = makeWheel(.3, .11); w.userData.r = .3; place4(g, [[w, 0, .7], [w, 0, -.62]]); g.userData.half = [.35, .85, .95]; return g;
}
