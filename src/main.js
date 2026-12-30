import '@fontsource/mukta/devanagari-500.css'; import '@fontsource/mukta/latin-500.css'; import '@fontsource/mukta/devanagari-700.css'; import '@fontsource/mukta/latin-700.css'; import '@fontsource/mukta/devanagari-800.css';
import './ui/style.css';
import * as THREE from 'three';
import { EffectComposer, RenderPass, EffectPass, SMAAEffect, BloomEffect, ToneMappingEffect, ToneMappingMode, VignetteEffect, HueSaturationEffect, BrightnessContrastEffect } from 'postprocessing';
import { N8AOPostPass } from 'n8ao';
import { WorldData, loadWorld } from './world/worldData.js';
import { uniforms, loadLayers, shopSigns } from './world/materials.js';
import { Terrain } from './world/terrain.js'; import { Trees } from './world/trees.js'; import { Sky, TIMES } from './world/sky.js'; import { Landmarks, Grass, Dust } from './world/props.js'; import { People } from './world/people.js';
import { Physics, Jeep } from './vehicle/physics.js'; import { makeBolero, makeWheel, BOLERO, dirt, M } from './vehicle/models.js';
import { Traffic } from './traffic/traffic.js'; import { Audio } from './audio/audio.js'; import { Input } from './ui/input.js'; import { RoadMap } from './ui/map.js';

const $ = id => document.getElementById(id), BASE = import.meta.env.BASE_URL, Q = new URLSearchParams(location.search), mobile = matchMedia('(pointer:coarse)').matches;
const QUAL = {
  low: { name: 'Low', dpr: .8, tex: 256, sh: 1024, shR: 55, ao: 0, det: 1.05, tree: .45, near: 34, grass: 0, cars: 6, ppl: 24 },
  medium: { name: 'Medium', dpr: 1, tex: 512, sh: 2048, shR: 75, ao: 0, det: 1.25, tree: .7, near: 50, grass: 56, cars: 8, ppl: 44 },
  high: { name: 'High', dpr: 1.25, tex: 1024, sh: 2048, shR: 85, ao: 1, det: 1.55, tree: .95, near: 72, grass: 96, cars: 11, ppl: 64 },
  ultra: { name: 'Ultra', dpr: 2, tex: 1024, sh: 4096, shR: 110, ao: 2, det: 1.9, tree: 1, near: 88, grass: 128, cars: 14, ppl: 84 },
};
const store = { get: (k, d) => { try { return localStorage.getItem('dd.' + k) ?? d; } catch { return d; } }, set: (k, v) => { try { localStorage.setItem('dd.' + k, v); } catch { } } };
const S = { q: Q.get('q') || store.get('q', mobile ? 'medium' : 'high'), time: Q.get('time') || store.get('time', 'morning'), at: Q.get('at') || 'Charikot' }; if (!QUAL[S.q]) S.q = 'medium'; if (!TIMES[S.time]) S.time = 'morning';
let q = QUAL[S.q];

const renderer = new THREE.WebGLRenderer({ canvas: $('view'), antialias: false, powerPreference: 'high-performance', stencil: false, depth: false });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap; renderer.toneMapping = THREE.NoToneMapping; renderer.info.autoReset = false;
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(62, 1, .22, 14000), clock = { t: performance.now(), getDelta() { const n = performance.now(), d = (n - this.t) / 1000; this.t = n; return d; } }, G = window.__game = { S, scene, cam, renderer, THREE, step: 0 };
let people, W, terrain, trees, sky, marks, grass, dust, phys, jeep, model, wheels, traffic, map, composer, playing = false, paused = false, camMode = 0, beams, lightsOn = null, lastPlace = '';
const audio = G.audio = new Audio(), input = new Input();

const prog = {}; const bar = (k, v, msg) => { prog[k] = v; const w = { world: .3, tex: .3, near: .4 }; $('bar').style.width = Object.entries(w).reduce((s, [n, x]) => s + x * (prog[n] || 0), 0) * 100 + '%'; if (msg) $('loadmsg').textContent = msg; };

function post() {
  composer?.dispose(); composer = G.composer = new EffectComposer(renderer, { frameBufferType: THREE.HalfFloatType, multisampling: 0 });
  composer.addPass(new RenderPass(sky.bg, sky.cam)); const main = new RenderPass(scene, cam); main.clearPass.setClearFlags(false, true, false); main.ignoreBackground = true; composer.addPass(main);
  if (q.ao) { const ao = new N8AOPostPass(scene, cam, 1, 1); Object.assign(ao.configuration, { aoRadius: 2.2, distanceFalloff: 1, intensity: 2.4, halfRes: q.ao < 2, depthAwareUpsampling: true, gammaCorrection: false, color: new THREE.Color(0, 0, 0) }); ao.setQualityMode(q.ao < 2 ? 'Performance' : 'Medium'); composer.addPass(ao); }
  const fx = [new BloomEffect({ intensity: .55, luminanceThreshold: 1.05, luminanceSmoothing: .3, mipmapBlur: true, radius: .72 }), new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC }), new HueSaturationEffect({ saturation: .1 }), new BrightnessContrastEffect({ contrast: .09 }), new VignetteEffect({ darkness: .36, offset: .28 })]; composer.addPass(new EffectPass(cam, ...fx)); if (S.q !== 'low') composer.addPass(new EffectPass(cam, new SMAAEffect())); resize();
}
let scale = 1; function resize() { const w = innerWidth, h = innerHeight; renderer.setPixelRatio(Math.min(devicePixelRatio, q.dpr) * scale); renderer.setSize(w, h, false); composer?.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); if (dust) dust.u.h.value = h * renderer.getPixelRatio(); }
addEventListener('resize', resize);

async function boot() {
  chips(); const cv = Math.min(4, Math.max(2, (navigator.hardwareConcurrency || 4) - 1)), workers = Array.from({ length: cv }, () => new Worker(new URL('./world/chunk.worker.js', import.meta.url), { type: 'module' }));
  const { meta, bin } = await loadWorld(BASE, v => bar('world', v, 'Surveying the hills of Dolakha…')); $('credit').textContent = 'Map data ' + meta.credits + '. Textures and skies: Poly Haven (CC0). Prototype, buildings outlines are real, facades are imagined.';
  W = G.W = new WorldData(meta, bin); await Promise.all(workers.map(w => new Promise(r => { w.onmessage = r; const b = bin.slice(0); w.postMessage({ init: 1, meta, bin: b }, [b]); })));
  await Promise.all([document.fonts.load('700 40px Mukta', 'दोलखा'), document.fonts.load('800 40px Mukta', 'दोलखा'), document.fonts.load('700 40px Mukta', 'A')]).catch(() => { });
  sky = G.sky = new Sky(renderer, scene, BASE); sky.shadows(q.sh, q.shR); trees = new Trees(scene, renderer, BASE); trees.near = q.near; trees.nearU.value = q.near;
  await Promise.all([loadLayers(BASE, q.tex, v => bar('tex', v, 'Laying gravel and stone…')), Physics.init(), sky.far(meta), sky.set(S.time), trees.load()]); shopSigns(meta.boards, S.q === 'low' ? 1024 : 2048);
  terrain = G.terrain = new Terrain(scene, trees, meta, workers); terrain.detail = q.det; terrain.treeQ = q.tree; phys = G.phys = new Physics(W, terrain); jeep = G.jeep = new Jeep(phys); terrain.trees = trees;
  model = G.model = makeBolero(); wheels = [0, 1, 2, 3].map(() => makeWheel()); scene.add(model, ...wheels); beams = new THREE.SpotLight(0xffe9c4, 0, 95, .62, .55, 1.25); beams.position.set(0, .95, 2.05); beams.target.position.set(0, .1, 16); model.add(beams, beams.target);
  (meta.runway || []).slice(0, 3).forEach(([x, z], i) => uniforms.uRun.value[i].set(x, z)); marks = G.marks = new Landmarks(scene, W); if (q.ppl) people = G.people = new People(scene, W, q.ppl); if (q.grass) grass = new Grass(scene, W, q.grass); dust = new Dust(scene); traffic = G.traffic = new Traffic(scene, phys, q.cars); map = G.map = new RoadMap(W); post(); spawn(S.at);
  bar('near', .1, 'Building villages, roads and forests…'); renderer.setAnimationLoop(frame); let worst = 1;
  await new Promise(r => { const t = setInterval(() => { const n = terrain.pending ?? 99; worst = Math.max(worst, n); bar('near', 1 - n / worst * .9); if (n === 0 && terrain.stats.chunks > 20) { clearInterval(t); r(); } }, 150); });
  await renderer.compileAsync(scene, cam).catch(() => { }); $('load').hidden = true; $('opts').hidden = false; G.ready = true; $('go').focus({ preventScroll: true }); if (Q.get('auto')) start();
}
function spawn(name) {                                          // start where the bazaar is busiest: a good road near the centre with many shops ahead
  const p = W.meta.places.find(v => v.en === name) || W.meta.places[0]; let best = 1e9, s = 0;
  for (let i = 0; i < W.px.length - 1; i++) { const e = W.edges[W.pe[i]]; if (e.river || W.pe[i + 1] !== W.pe[i] || W.comp.get(e.a) !== W.mainComp) continue; let c = Math.hypot(W.px[i] - p.x, W.pz[i] - p.z) + e.c * 45; if (c < 420) { const l = Math.hypot(W.px[i + 1] - W.px[i], W.pz[i + 1] - W.pz[i]) || 1, x = W.px[i] + (W.px[i + 1] - W.px[i]) / l * 26, z = W.pz[i] + (W.pz[i + 1] - W.pz[i]) / l * 26; let n = 0; W.buildingsIn(x - 32, z - 32, x + 32, z + 32, B => { if (B.road && B.dens >= 1) n += B.dens >= 3 ? 1.4 : 1; }); c -= Math.min(n, 14) * 22; } if (c < best) { best = c; s = i; } }
  const a = [W.px[s], W.pz[s]], b = [W.px[s + 1], W.pz[s + 1]]; jeep.place(...lane(a, b), Math.atan2(b[0] - a[0], b[1] - a[1])); after();
}
/** How far (0..1) the camera can pull back from a to b before it meets a house. */
function clearTo(ax, az, bx, bz) {
  const near = []; W.buildingsIn(Math.min(ax, bx) - 28, Math.min(az, bz) - 28, Math.max(ax, bx) + 28, Math.max(az, bz) + 28, B => near.push(B)); if (!near.length) return 1;
  for (let k = 1; k <= 12; k++) { const t = k / 12, x = ax + (bx - ax) * t, z = az + (bz - az) * t; for (const B of near) { const c = Math.cos(B.r), n = Math.sin(B.r), dx = x - B.x, dz = z - B.z; if (Math.abs(dx * c + dz * n) < B.w / 2 + 1.35 && Math.abs(-dx * n + dz * c) < B.d / 2 + 1.35) return Math.max(.3, (k - 1) / 12); } }
  return 1;
}
const lane = (a, b) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, w = 1.1; return [a[0] + (b[1] - a[1]) / l * w, a[1] - (b[0] - a[0]) / l * w]; };
function rescue() { const p = jeep.cur[0], n = W.nearest(p.x, p.z, false, true); let s = n.seg; if (s < 0) { let b = 1e12; for (let i = 0; i < W.px.length; i++) { if (W.edges[W.pe[i]].river) continue; const d = (W.px[i] - p.x) ** 2 + (W.pz[i] - p.z) ** 2; if (d < b) { b = d; s = i; } } } const e = W.edges[W.pe[s]]; s = Math.min(s, e.first + e.n - 2); const a = [W.px[s], W.pz[s]], b = [W.px[s + 1], W.pz[s + 1]], y = Math.atan2(b[0] - a[0], b[1] - a[1]), f = Math.cos(y - Math.atan2(jeep.fwd.x, jeep.fwd.z)) >= 0; jeep.place(...(f ? lane(a, b) : lane(b, a)), f ? y : y + Math.PI); after(); }
function after() { terrain.nodes.size; focus.copy(jeep.cur[0]); camPos.set(0, 0, 0); for (const c of traffic.cars) if (c.live && c.pos.distanceTo(jeep.cur[0]) < 25) { c.live = false; c.obj.visible = false; c.body.setTranslation({ x: 0, y: -500, z: 0 }, false); } }
G.spawn = spawn; G.rescue = rescue;

function start() { $('menu').hidden = true; $('hud').hidden = false; playing = true; audio.start(); if (audio.track < 0) audio.play(0); tip(document.body.classList.contains('touch') ? 'Turn the wheel, press Gas. Tap the map to pick a destination.' : 'W A S D to drive, F for 4×4, M for the map', 6000); if (!Q.get('auto') && mobile) document.documentElement.requestFullscreen?.().then(() => screen.orientation?.lock?.('landscape')).catch(() => { }); }
let tipT; function tip(t, ms = 2600) { $('tip').textContent = t; $('tip').classList.add('on'); clearTimeout(tipT); tipT = setTimeout(() => $('tip').classList.remove('on'), ms); }
function toast(a, b) { const t = $('toast'); t.children[0].textContent = a; t.children[1].textContent = b; t.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), 4200); }

function chips() {
  const mk = (id, items, key, f) => { $(id).replaceChildren(...items.map(([v, t, s]) => { const b = document.createElement('button'); b.id = id + '-' + v.replace(/\W/g, ''); b.append(t); if (s) { const m = document.createElement('small'); m.textContent = s; b.append(m); } b.setAttribute('aria-pressed', S[key] === v); b.onclick = () => { S[key] = v; for (const o of b.parentElement.children) o.setAttribute('aria-pressed', o === b); f(v); }; return b; })); };
  mk('starts', [['Charikot', 'चरिकोट', 'Charikot'], ['Kuri Village', 'कुरी', 'Kuri'], ['Mainapokhari', 'मैनापोखरी', 'Mainapokhari'], ['Jiri', 'जिरी', 'Jiri'], ['Singati', 'सिंगटी', 'Singati']], 'at', v => W && spawn(v));
  mk('times', [['morning', 'Morning'], ['day', 'Midday'], ['sunset', 'Sunset'], ['night', 'Night'], ['rain', 'Monsoon rain']], 'time', v => setTime(v));
  mk('quals', Object.entries(QUAL).map(([k, v]) => [k, v.name]), 'q', v => { store.set('q', v); if (terrain && QUAL[v].tex !== q.tex) { store.set('time', S.time); location.reload(); } });
}
async function setTime(v) { S.time = v; store.set('time', v); await sky.set(v); lightsOn = null; } G.setTime = setTime;

// ---------------------------------------------------------------- dialogs
const dlg = $('dlg'); let pick = null;
function openMap() { if (!playing) return; paused = true; $('dlgc').innerHTML = '<h2>दोलखा <small>Dolakha</small></h2><canvas id="bigmap" aria-label="Road map"></canvas><h3>Set GPS to</h3><div class="row" id="gdest"></div><h3>Travel there now</h3><div class="row" id="gwarp"></div><div class="row" style="margin-top:18px"><button id="gclose" class="p">Back to driving</button><button id="gclear">Clear route</button></div>'; dlg.showModal(); const at = map.big($('bigmap'), jeep.cur[0], yaw()); $('bigmap').onclick = e => { const [x, z] = at(e); setGps({ x, z, en: 'Marked point' }); }; for (const p of W.meta.places) { if (p.en === 'Kalinchowk Temple') continue; for (const [id, f] of [['gdest', () => setGps(p)], ['gwarp', () => { spawn(p.en); dlg.close(); }]]) { if (id === 'gwarp' && p.rank < 2) continue; const b = document.createElement('button'); b.textContent = `${p.np} ${p.en}`; b.onclick = f; $(id).append(b); } } $('gclose').onclick = () => dlg.close(); $('gclear').onclick = () => { map.go(jeep.cur[0], null); dlg.close(); }; }
function setGps(p) { const ok = map.go(jeep.cur[0], p); $('gpsname').textContent = ok ? p.en : 'No road there'; dlg.close(); if (ok) { arrived = false; tip(`GPS set: ${p.en}`); } }
function openMenu() { if (!playing) return; if (dlg.open) return dlg.close(); paused = true; $('dlgc').innerHTML = '<h2>Paused</h2><div class="row"><button class="p" id="mres">Keep driving</button><button id="mhome">Start screen</button><button id="mreset">Put jeep back on road</button><button id="mtilt">Tilt steering</button><button id="mfs">Full screen</button></div><h3>Weather and time</h3><div class="row" id="mt"></div><h3>Car stereo</h3><div class="row" id="ms"></div><p>Songs are original lok-dohori style instrumentals. Add your own MP3s to hear your favourite dohori.</p><h3>Controls</h3><div class="keys"><span><b>W S</b> gas, brake and reverse</span><span><b>A D</b> steer</span><span><b>Space</b> handbrake</span><span><b>F</b> 2H, 4H, 4L</span><span><b>C</b> camera</span><span><b>H</b> horn</span><span><b>L</b> headlights</span><span><b>N</b> next song</span><span><b>M</b> map and GPS</span><span><b>R</b> back on road</span><span><b>G</b> manual gears, then <b>Q E</b></span><span><b>Gamepad</b> or USB wheel works too</span></div>'; dlg.showModal();
  const row = (id, l) => l.forEach(([t, f]) => { const b = document.createElement('button'); b.textContent = t; b.onclick = f; $(id).append(b); }); row('mt', [['Morning', 'morning'], ['Midday', 'day'], ['Sunset', 'sunset'], ['Night', 'night'], ['Monsoon rain', 'rain']].map(([t, v]) => [t, () => { setTime(v); dlg.close(); }])); row('ms', [...audio.list.map((t, i) => [t, () => audio.play(i)]), ['Radio off', () => audio.stop()], ['Add my music…', () => $('files').click()]]);
  $('mres').onclick = () => dlg.close(); $('mhome').onclick = () => { dlg.close(); playing = false; $('menu').hidden = false; $('hud').hidden = true; }; $('mreset').onclick = () => { rescue(); dlg.close(); }; $('mtilt').onclick = async () => { const on = await input.enableTilt(); dlg.close(); tip(on ? 'Tilt steering on' : 'Tilt steering off'); }; $('mfs').onclick = () => { (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())?.catch?.(() => { }); dlg.close(); }; }
dlg.addEventListener('close', () => { paused = false; clock.getDelta(); }); $('files').onchange = e => { audio.addFiles([...e.target.files]); e.target.value = ''; }; audio.onTrack = t => { $('song').textContent = t || 'Radio off'; };
const MODES = ['2H', '4H', '4L'], CAMS = ['Chase camera', 'Driver seat', 'Bonnet', 'Low wheel camera'];
Object.assign(input.on, { cam: () => { camMode = (camMode + 1) % 4; tip(CAMS[camMode]); camPos.set(0, 0, 0); }, reset: rescue, mode: () => { if (!jeep) return; const d = jeep.dt; if (Math.abs(jeep.v) > 14) return tip('Slow down to shift the transfer case'); d.mode = MODES[(MODES.indexOf(d.mode) + 1) % 3]; $('mode').textContent = d.mode; tip({ '2H': 'Rear-wheel drive', '4H': 'Four-wheel drive, high range', '4L': 'Four-wheel drive, low range: crawl' }[d.mode]); }, map: () => dlg.open ? dlg.close() : openMap(), radio: () => audio.next(), horn: () => audio.horn('jeep'), up: () => !jeep.dt.auto && jeep.dt.shift(1), down: () => !jeep.dt.auto && jeep.dt.shift(-1), gearbox: () => { jeep.dt.auto = !jeep.dt.auto; tip(jeep.dt.auto ? 'Automatic gears' : 'Manual gears: Q down, E up'); }, lights: () => { lightsOn = !(lightsOn ?? sky.T.night); }, menu: openMenu });
$('go').onclick = start; $('mode').onclick = () => input.on.mode(); $('mini').onclick = $('gps').onclick = openMap; $('bradio').onclick = () => audio.next(); $('bmenu').onclick = openMenu; $('phorn').onclick = () => audio.horn('jeep'); $('pcam').onclick = () => input.on.cam(); $('preset').onclick = rescue;
document.addEventListener('visibilitychange', () => { if (audio.on) document.hidden ? audio.c.suspend() : audio.c.resume(); });

// ---------------------------------------------------------------- frame
const focus = new THREE.Vector3(), camPos = new THREE.Vector3(), look = new THREE.Vector3(), pos = new THREE.Vector3(), rot = new THREE.Quaternion(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3(); let T = 0, hudT = 0, gpsT = 0, arrived = false, treeAt = new THREE.Vector3(1e9, 0, 0), fpsN = 0, fpsT = 0, treeSig = 0;
const yaw = () => Math.atan2(jeep.fwd.x, jeep.fwd.z);
function camera(dt) {
  const sp = Math.abs(jeep.v), fw = v1.set(0, 0, 1).applyQuaternion(rot); let fov = 60;
  if (!playing) { const a = T * .05 + yaw() + 2.55, r = 6.6 * clearTo(pos.x, pos.z, pos.x + Math.sin(a) * 6.6, pos.z + Math.cos(a) * 6.6); camPos.set(pos.x + Math.sin(a) * r, 0, pos.z + Math.cos(a) * r); camPos.y = Math.max(pos.y + 1.55, W.height(camPos.x, camPos.z) + .7); cam.position.copy(camPos); const side = innerWidth > 820 ? 1.5 : 0; look.set(pos.x + Math.cos(a) * -side, pos.y + (innerWidth > 820 ? 1.35 : .2), pos.z + Math.sin(a) * side); cam.up.set(0, 1, 0); cam.lookAt(look); fov = innerWidth > innerHeight ? 46 : 64; }
  else if (camMode === 0) { const d = 6.1 + sp * .035, hy = Math.atan2(fw.x, fw.z), back = jeep.dt.gear === 0 && jeep.v < -1 ? 0 : 0; v2.set(pos.x - Math.sin(hy + back) * d, pos.y + 2.55 - fw.y * d * .75, pos.z - Math.cos(hy + back) * d); { const k = clearTo(pos.x, pos.z, v2.x, v2.z); if (k < 1) { v2.x = pos.x + (v2.x - pos.x) * k; v2.z = pos.z + (v2.z - pos.z) * k; v2.y += (1 - k) * .5; } } if (camPos.lengthSq() < 1) camPos.copy(v2); camPos.x += (v2.x - camPos.x) * (1 - Math.exp(-dt * 6)); camPos.z += (v2.z - camPos.z) * (1 - Math.exp(-dt * 6)); camPos.y += (v2.y - camPos.y) * (1 - Math.exp(-dt * 4.5)); const g = W.height(camPos.x, camPos.z) + .75; if (camPos.y < g) camPos.y = g; cam.position.copy(camPos); look.set(pos.x + fw.x * 3.2, pos.y + 1.25 + fw.y * 3.2, pos.z + fw.z * 3.2); cam.up.set(0, 1, 0); cam.lookAt(look); fov = 58 + Math.min(14, sp * .5); }
  else { const [x, y, z, dn] = [[], [-.38, 1.47, -.08, .1], [0, 1.42, .95, .1], [1.35, .62, -.35, .02]][camMode]; cam.position.set(x, y, z).applyQuaternion(rot).add(pos); v2.set(x, y - dn * 8, z + 8).applyQuaternion(rot).add(pos); if (camMode === 1) v2.addScaledVector(v1.set(1, 0, 0).applyQuaternion(rot), jeep.steer * 2.6); cam.up.set(0, 1, 0).applyQuaternion(rot); cam.lookAt(v2); fov = camMode === 1 ? 68 : 62; cam.position.y += jeep.rough * Math.min(sp, 12) * .0012 * Math.sin(T * 47); }
  if (G.free) { cam.position.set(...G.free[0]); cam.up.set(0, 1, 0); cam.lookAt(...G.free[1]); fov = G.free[2] || 55; if (G.step % 1 === 0) cam.fov = fov - .06; }
  if (Math.abs(cam.fov - fov) > .05) { cam.fov += (fov - cam.fov) * Math.min(1, dt * 4); cam.updateProjectionMatrix(); } cam.updateMatrixWorld();
}
function frame() {
  const dt = Math.min(clock.getDelta(), .1); T += dt; G.step++; uniforms.uTime.value = T; trees.time.value = marks.time.value = T; if (grass) grass.time.value = T;
  if (!paused) {
    if (playing) input.read(dt, jeep.in, jeep.v); else Object.assign(jeep.in, { steer: 0, throttle: 0, brake: 0, hand: 1 }); G.drive?.(dt); jeep.wet = uniforms.uWet.value; const p = jeep.cur[0]; phys.stream(p.x, p.z); if (playing || traffic.cars.some(c => c.live)) traffic.update(dt, jeep, (c, D) => audio.horn(c.type, .16 / (1 + D * .05))); phys.step(dt, h => jeep.tick(h));
    if (p.y < W.height(p.x, p.z) - 6) rescue();
  }
  const a = Math.min(1, phys.acc * 60); pos.lerpVectors(jeep.prev[0], jeep.cur[0], a); rot.slerpQuaternions(jeep.prev[1], jeep.cur[1], a); model.position.copy(pos); model.quaternion.copy(rot);
  wheels.forEach((w, i) => { const [x, z] = jeep.pos[i]; w.position.set(x, jeep.wheelY(i), z).applyQuaternion(rot).add(pos); w.quaternion.copy(rot); w.rotateY(i < 2 ? jeep.steer * (1 + (x > 0 ? 1 : -1) * jeep.steer * .16) : 0); w.rotateX(jeep.spin[i]); }); model.userData.steer.rotation.z = -jeep.steer * 7;
  marks.update(T); if (!paused) people?.update(dt, cam, jeep, { night: !!sky.T.night, rain: uniforms.uWet.value });
  camera(dt); terrain.update(cam); sky.update(cam, v1.copy(pos).addScaledVector(v2.set(0, 0, 1).applyQuaternion(cam.quaternion), -q.shR * .45)); 
  if (cam.position.distanceTo(treeAt) > 7 || (G.step % 45 === 0 && terrain.stats.chunks !== treeSig)) { treeAt.copy(cam.position); treeSig = terrain.stats.chunks; trees.refresh(cam.position, terrain.nearChunks(cam.position, q.near)); } grass?.update(cam.position, G.step < 40 ? 9999 : 420);
  // dust, dirt and lamps
  const sp = Math.abs(jeep.v), wet = uniforms.uWet.value, loose = Math.max(...jeep.surf); if (!paused && jeep.grounded && wet < .5) for (const i of [2, 3]) if (jeep.surf[i] > 0 && Math.random() < Math.min(.75, sp * .05 + jeep.slip[i] * .12)) { const w = wheels[i].position, f = v1.set(0, 0, 1).applyQuaternion(rot); dust.emit(w.x, w.y - .25, w.z, -f.x * sp * .1, -f.z * sp * .1, Math.min(1.3, .35 + sp * .06)); } dust.u.k.value = sky.T.night ? .06 : S.time === 'sunset' ? .8 : 1; if (!paused) dust.update(dt); dirt.value = Math.min(1, Math.max(.1, dirt.value + (loose > 0 ? sp * dt * .00035 * loose : 0) - (wet > .5 && loose === 0 ? dt * .004 : 0)));
  const on = lightsOn ?? !!sky.T.night, brk = jeep.dt.gear === 0 ? jeep.in.throttle : jeep.in.brake; beams.intensity = on ? 260 : 0; M.lens.emissiveIntensity = on ? 5 : 0; M.red.emissiveIntensity = brk > .1 ? 4 : on ? .9 : 0;
  audio.update(jeep, wet, camMode === 1); if (playing && (hudT += dt) > .13) { hudT = 0; hud(); }
  if (!G.ready && (Q.get('fixed') || performance.now() - (G.drawn || 0) < 350)) return;     // while loading, spend the time on building the world
  G.drawn = performance.now(); renderer.info.reset(); composer.render(dt);
  // adaptive resolution keeps the frame rate up on weaker GPUs
  fpsN++; if ((fpsT += dt) > 2.5) { const f = G.fps = fpsN / fpsT; fpsN = fpsT = 0; if (!Q.get('fixed') && G.ready) { const o = scale; if (f < 32) scale = Math.max(.55, scale * .87); else if (f > 56 && scale < 1) scale = Math.min(1, scale * 1.08); if (o !== scale) resize(); } }
}
function hud() {
  const p = jeep.cur[0], s = W.surface(p.x, p.z); $('kmh').textContent = Math.round(Math.abs(jeep.v) * 3.6); $('gear').textContent = jeep.dt.label; $('rpm').style.width = jeep.dt.rpm / 45 + '%'; $('alt').textContent = Math.round(p.y) + ' m'; $('surf').textContent = ['Asphalt', 'Gravel', 'Dirt', 'Rough 4×4', 'Off road'][s]; map.mini($('mini'), p, yaw());
  if (jeep.flip > 2.5) tip('Rolled over. Press R or Reset.', 1500);
  if ((gpsT += .13) > 1) { gpsT = 0; if (map.dest) { const d = map.remain(p); $('gpsd').textContent = d < 0 ? '…' : d > 950 ? (d / 1000).toFixed(1) + ' km' : Math.round(d / 10) * 10 + ' m'; if (d >= 0 && d < 45 && !arrived) { arrived = true; toast('पुगियो!', `You reached ${map.dest.en}`); map.dest = map.route = null; $('gpsname').textContent = 'Choose destination'; $('gpsd').textContent = ''; } } else { $('gpsd').textContent = ''; $('gpsname').textContent = 'Choose destination'; }
    let n = null; for (const q of W.meta.places) if (Math.hypot(q.x - p.x, q.z - p.z) < (q.rank > 1 ? 420 : 260)) n = q; if (n && n.en !== lastPlace) toast(n.np, `${n.en}, ${Math.round(p.y)} m`); lastPlace = n?.en || (lastPlace && !n ? '' : lastPlace); }
}
boot().catch(e => { console.error(e); $('loadmsg').textContent = 'Could not start: ' + (e?.message || e) + '. This game needs WebGL 2.'; });
