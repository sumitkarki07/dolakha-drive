// All world shaders are three.js standard materials extended in place, so they share lights, shadows, IBL and fog.
import * as THREE from 'three';
import ASSETS from '../assets.json';

export const uniforms = { uC: { value: null }, uN: { value: null }, uTime: { value: 0 }, uWet: { value: 0 }, uNight: { value: 0 }, uSigns: { value: null }, uHaze: { value: new THREE.Vector4(1, .8, .6, .35) }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uRun: { value: [new THREE.Vector2(1e7, 1e7), new THREE.Vector2(1e7, 1e7), new THREE.Vector2(1e7, 1e7)] } };

// ---- valley haze: exponential in distance and height, warm towards the sun
THREE.ShaderChunk.fog_pars_vertex = '#ifdef USE_FOG\n varying vec3 vFogV;\n#endif';
THREE.ShaderChunk.fog_vertex = '#ifdef USE_FOG\n vFogV = mvPosition.xyz;\n#endif';
THREE.ShaderChunk.fog_pars_fragment = '#ifdef USE_FOG\n uniform vec3 fogColor; uniform float fogDensity; varying vec3 vFogV;\n#endif';
THREE.ShaderChunk.fog_fragment = `#ifdef USE_FOG
 { float d = length(vFogV); vec3 dir = (vec4(vFogV, 0.) * viewMatrix).xyz / max(d, 1e-3); const float H = 760.; float b = max(cameraPosition.y - 900., 0.) / H; float k = dir.y * d / H;
   float od = fogDensity * d * exp(-b) * (abs(k) < 1e-3 ? 1. : (1. - exp(-clamp(k, -9., 50.))) / k) + fogDensity * d * .035; float f = 1. - exp(-od);
   gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, clamp(f, 0., 1.)); }
#endif`;

const NOISE = `
 float hash2(ivec2 p){ uint h = uint(p.x)*374761393u + uint(p.y)*668265263u; h = (h ^ (h >> 13)) * 1274126177u; h ^= h >> 16; return float(h) / 4294967296.; }
 float noise2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); ivec2 q = ivec2(i); return mix(mix(hash2(q), hash2(q+ivec2(1,0)), f.x), mix(hash2(q+ivec2(0,1)), hash2(q+ivec2(1,1)), f.x), f.y); }`;
const MEAN = `const vec3 MEAN[13] = vec3[13](${ASSETS.mean.map(m => `vec3(${m.map(v => v.toFixed(4)).join(',')})`).join(',')});`;
const HEAD = `uniform highp sampler2DArray uC; uniform highp sampler2DArray uN; uniform float uTime, uWet, uNight; ${NOISE} ${MEAN}
 vec3 gN; float gR; 
 void lay(float l, vec2 uv, vec2 dx, vec2 dy, float w, vec3 tint, inout vec3 c, inout vec3 n){ if (w < .015) return; vec3 t = textureGrad(uC, vec3(uv, l), dx, dy).rgb / MEAN[int(l)]; vec3 q = textureGrad(uN, vec3(uv, l), dx, dy).rgb; c += t * tint * w; n += vec3((q.rg * 2. - 1.) * w, q.b * w); }`;

let kinds = 0;
const extend = (mat, vHead, vMain, fHead, fMap, fNormal = '') => {
  const kind = 'world' + kinds++; mat.customProgramCacheKey = () => kind;   // three.js would otherwise share one program between them
  mat.onBeforeCompile = s => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + vHead).replace('#include <begin_vertex>', '#include <begin_vertex>\n' + vMain);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + fHead).replace('#include <map_fragment>', fMap).replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gR;').replace('#include <normal_fragment_maps>', fNormal);
  };
  return mat;
};
const bumpN = 'normal = normalize((viewMatrix * vec4(normalize(gN), 0.)).xyz);';

export function terrainMaterial() {
  return extend(new THREE.MeshStandardMaterial({ metalness: 0 }), 'attribute vec4 splat; varying vec4 vS; varying vec3 vW, vN;', 'vS = splat; vW = (modelMatrix * vec4(position, 1.)).xyz; vN = normal;',
    HEAD + 'varying vec4 vS; varying vec3 vW, vN; uniform vec3 uSunDir; uniform vec2 uRun[3]; float seg(vec2 p, vec2 a, vec2 b){ vec2 d = b - a; return length(p - a - d * clamp(dot(p - a, d) / max(dot(d, d), 1.), 0., 1.)); }',
    `{
      float dist = length(vW - cameraPosition); vec3 g = normalize(vN); vec2 w = vW.xz; float big = noise2(w * .008), mid = noise2(w * .05 + 7.), fine = noise2(w * .4);
      float forest = vS.r, crop = vS.g, shrub = vS.b, bare = vS.a; float slope = 1. - g.y;
      float rock = smoothstep(.30, .46, slope + (mid - .5) * .14) * (1. - crop * .6); float alt = vW.y + (mid - .5) * 160. + (big - .5) * 260.;
      float snow = smoothstep(3560., 3780., alt) * smoothstep(.5, .25, slope) * .85;
      bare = smoothstep(.25, .75, bare + (fine - .5) * .35 + (mid - .5) * .2);
      // farm terraces: flat treads with their own crop, darker risers
      float lv = vW.y / 2.1, tr = fract(lv); int ti = int(floor(lv)); float plot = hash2(ivec2(ti, int(floor((w.x + w.y * .6 + hash2(ivec2(ti, 3)) * 60.) / 38.)))); 
      float fw = fwidth(lv); float riser = smoothstep(.56, .7, tr) * smoothstep(1., .93, tr) * smoothstep(.9, .3, fw) * smoothstep(.03, .1, slope) * crop * (1. - snow) * smoothstep(.6, .2, forest);
      vec3 cropC = plot < .34 ? vec3(.105,.142,.036) : plot < .62 ? vec3(.135,.16,.042) : plot < .68 ? vec3(.225,.205,.055) : plot < .76 ? vec3(.15,.115,.062) : vec3(.082,.122,.034); cropC = mix(cropC, vec3(.075,.075,.03), riser * .85);
      vec3 grassC = mix(vec3(.105,.125,.034), vec3(.185,.165,.062), smoothstep(.3,.75, big * .6 + mid * .4)); grassC = mix(grassC, vec3(.2,.165,.085), smoothstep(2900., 3500., alt) * .8);
      vec3 forC = mix(vec3(.05,.062,.02), vec3(.085,.075,.034), mid); forC = mix(forC, vec3(.022,.036,.013), smoothstep(350., 1100., dist));   // canopy colour takes over beyond the tree LODs
      grassC = mix(grassC, vec3(.085,.1,.03), shrub * .6);
      float wr = rock, wb = bare * (1. - rock * .6), rest = 1. - max(wr, wb); float tot = wr + wb; if (tot > 1.) { wr /= tot; wb /= tot; rest = 0.; } else rest = 1. - tot;
      float wf = rest * forest, wc = rest * crop * (1. - forest), wg = max(rest - wf - wc, 0.);
      vec3 bareC = mix(vec3(.21,.15,.095), vec3(.27,.215,.15), mid), rockC = mix(vec3(.17,.155,.135), vec3(.235,.215,.185), mid);
      vec3 c = vec3(0.), n = vec3(0.);
      if (dist < 900.) {
        vec2 dx = dFdx(w), dy = dFdy(w); float a = .26, m = .037; float nearW = smoothstep(900., 200., dist);
        lay(0., w*a, dx*a, dy*a, wg, grassC, c, n); lay(1., w*.3, dx*.3, dy*.3, wf, forC, c, n);
        lay(plot > .68 && plot < .76 ? 2. : 0., w*.33, dx*.33, dy*.33, wc, cropC, c, n); lay(7., w*.3, dx*.3, dy*.3, wb, bareC, c, n);
        vec2 ru = abs(g.y) > .72 ? w : abs(g.x) > abs(g.z) ? vW.zy : vW.xy; vec2 rx = dFdx(vW.xz) , ry = dFdy(vW.xz); lay(3., ru*.11, rx*.11, ry*.11, wr, rockC, c, n);
        vec3 flatC = grassC*wg + forC*wf + cropC*wc + bareC*wb + rockC*wr; vec3 macro = textureGrad(uC, vec3(w*m, 0.), dx*m, dy*m).rgb / MEAN[0]; c *= mix(vec3(1.), macro, .3 * (1. - wb)); c = mix(flatC, c, nearW); n.xy *= nearW * 1.25;
        if (snow > .01) { vec3 sc = vec3(0.), sn = vec3(0.); lay(4., w*.2, dx*.2, dy*.2, 1., vec3(.72,.76,.82), sc, sn); c = mix(c, sc, snow); n = mix(n, sn, snow); }
      } else { c = grassC*wg + forC*wf + cropC*wc + bareC*wb + rockC*wr; c = mix(c, vec3(.72,.76,.82), snow); n = vec3(0., 0., .92); 
        float cn = noise2(w * .09) * .6 + noise2(w * .022) * .4; c *= mix(1., .55 + cn * .9, forest * rest); }
      gN = normalize(g + vec3(n.x, 0., -n.y) * .9); if (riser > 0.) gN = normalize(gN + normalize(vec3(g.x, .0, g.z) + 1e-4) * riser * .8);
      gR = clamp(mix(n.z, .95, .35), .45, 1.) * (1. - uWet * .45); c *= 1. - uWet * .3; { float rd = min(seg(w, uRun[0], uRun[1]), seg(w, uRun[1], uRun[2])); c = mix(c, vec3(.27,.245,.15) * (.75 + .5 * fine), smoothstep(12.5, 8.5, rd + (mid - .5) * 4.) * .8); }
      diffuseColor.rgb = c;
    }`, bumpN);
}

export function roadMaterial() {
  const m = extend(new THREE.MeshStandardMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }), 'attribute vec4 road; varying vec4 vR; varying vec3 vW, vN;', 'vR = road; vW = (modelMatrix * vec4(position, 1.)).xyz; vN = normal;',
    HEAD + 'varying vec4 vR; varying vec3 vW, vN;',
    `{
      float s0 = floor(vR.z + .01); bool major = s0 >= 7.5; int s = int(s0) & 7; float hw = vR.y, u = vR.x, au = abs(u); vec2 w = vW.xz; vec2 dx = dFdx(w), dy = dFdy(w); float dist = length(vW - cameraPosition);
      float mid = noise2(w * .35), fine = noise2(w * 1.7), big = noise2(w * .045); vec3 c = vec3(0.), n = vec3(0.);
      // identical pothole field to WorldData.pothole(): what you see is what you hit
      vec2 cell = floor(w / 5.); ivec2 ci = ivec2(cell); float pr = s == 0 ? .05 : s == 1 ? .3 : s == 2 ? .38 : .5, ph = 0.; if (hash2(ci) <= pr) { vec2 pp = (cell + .3 + .4 * vec2(hash2(ci + ivec2(71, 0)), hash2(ci + ivec2(0, 71)))) * 5.; float rad = .5 + .8 * hash2(ci + ivec2(13, 13)); ph = 1. - smoothstep(.35, 1., (length(w - pp) + (fine - .5) * .3) / rad); }
      float rut = exp(-pow((au - .78) / .3, 2.)), dirt = s == 0 ? smoothstep(hw - .9, hw + .1, au + (mid - .5) * 1.1 + (fine - .5) * .4) : 1.; if (s == 0) dirt = max(dirt, max(ph, smoothstep(.74, .9, big * .7 + mid * .4)));
      vec3 asp = vec3(.075,.074,.072) * (.85 + .35 * big) * (1. - .16 * rut), dust = mix(vec3(.25,.19,.125), vec3(.32,.26,.18), big);
      if (s == 0) { lay(5., w*.33, dx*.33, dy*.33, 1. - dirt, asp, c, n); lay(7., w*.36, dx*.36, dy*.36, dirt, dust * .85, c, n);
        if (major) { float wear = smoothstep(.25, .6, noise2(w * .9) * .6 + big * .5) * (1. - dirt); float e = smoothstep(.09, .06, abs(au - (hw - .42))); float ctr = smoothstep(.08, .05, au) * step(fract(vR.w / 9.), .45); c = mix(c, vec3(.55,.54,.5), ctr * wear * .85); c = mix(c, vec3(.56,.35,.06), e * wear * .85); } }
      else { float mix1 = s == 1 ? smoothstep(.35, .65, mid) : s == 2 ? .15 + .3 * big : .75; lay(7., w*.3, dx*.3, dy*.3, 1. - mix1, dust * (1. - .2 * rut), c, n); lay(8., w*.27, dx*.27, dy*.27, mix1, dust * 1.05, c, n);
        float hump = smoothstep(.45, .15, au) * smoothstep(.35, .7, mid) * (s >= 2 ? 1. : .35); c = mix(c, c * vec3(.62,.78,.4), hump * .8); }
      float mud = ph * (s == 0 ? .3 : 1.) ; float water = smoothstep(.55, .95, ph + (fine - .5) * .2) * (uWet > .2 ? 1. : s >= 2 ? step(.55, hash2(ci + ivec2(5, 9))) : 0.); c *= 1. - .42 * mud; n.xy *= 1.2;
      float r = mix(n.z, .95, .3) * (1. - uWet * (s == 0 ? .65 : .35)); c *= 1. - uWet * .35; if (water > 0.) { n.xy *= 1. - water; r = mix(r, .06, water); c = mix(c, vec3(.045,.036,.026), water * .8); }
      gN = normalize(vec3(n.x, 1., -n.y)); gN = normalize(gN + vec3(vN.x, 0., vN.z)); gR = clamp(r, .05, 1.);
      float edge = hw + .45 + (mid - .5) * .9 + (fine - .5) * .5; diffuseColor = vec4(c, (1. - smoothstep(edge - .35, edge + .25, au)) * smoothstep(2600., 1800., dist));
    }`, bumpN);
  return m;
}

export function structureMaterial() {
  return extend(new THREE.MeshStandardMaterial({ vertexColors: false }), 'attribute vec4 tint; varying vec4 vT; varying vec2 vUvw; varying vec3 vW, vN;', 'vT = tint; vUvw = uv; vW = (modelMatrix * vec4(position, 1.)).xyz; vN = normal;',
    HEAD + 'varying vec4 vT; varying vec2 vUvw; varying vec3 vW, vN; uniform sampler2D uSigns; vec3 gE = vec3(0.);',
    `{
      float l = floor(vT.a * 255. + .5); vec3 t = vT.rgb * vT.rgb; vec2 dx = dFdx(vUvw), dy = dFdy(vUvw); vec3 c = vec3(0.), n = vec3(0.); gN = normalize(vN); float grime = .82 + .3 * noise2(vec2(vW.x + vW.z, vW.y * .35) * 1.3);
      if (l < 13.) { lay(l, vUvw, dx, dy, 1., t * (l == 10. ? .5 : .8), c, n); vec3 T = normalize(cross(vec3(0., 1., 0.), gN) + vec3(1e-4, 0., 0.)); vec3 B = cross(gN, T); gN = normalize(gN + (T * n.x + B * n.y) * .8); gR = l == 11. ? .42 : clamp(n.z, .5, 1.); c *= grime; }
      else if (l < 13.5) { vec2 q = vUvw / vec2(.25, .082); float row = floor(q.y); q.x += mod(row, 2.) * .5; vec2 f = abs(fract(q) - .5); float fw = max(fwidth(q.x), fwidth(q.y)), m = smoothstep(.43, .47, f.x + .02) + smoothstep(.36, .44, f.y), sharp = smoothstep(1.1, .35, fw); float v = hash2(ivec2(floor(q.x), row) + ivec2(floor(vW.xz * .2))); vec3 bk = t * (.62 + .5 * v) ; bk = mix(bk, t * vec3(.62, .5, .46), step(.86, v) * .6); c = mix(t * .84, mix(bk, vec3(.3, .28, .25), min(m, 1.) * .75), sharp) * grime; gR = .92; }
      else if (l < 20.5) { vec2 g = abs(vUvw - .5); float bar = max(smoothstep(.026, .012, g.x), smoothstep(.02, .008, abs(vUvw.y - .68))) + smoothstep(.455, .475, max(g.x, g.y)); ivec3 wk = ivec3(floor(vW * .55)); float cu = hash2(ivec2(wk.x + wk.y * 7, wk.z)); vec3 room = cu < .3 ? vec3(.16,.12,.09) : cu < .42 ? vec3(.12,.16,.15) : t * .45; room = mix(room, room * .35, step(.5, vUvw.y) * step(cu, .42) * .5); c = mix(room, vec3(.42,.4,.36), min(bar, 1.)); gR = mix(.2, .7, min(bar, 1.)); float lit = step(.45, hash2(ivec2(floor(vW * .7).xz) + int(vW.y * .4))); gE = vec3(1., .62, .27) * uNight * lit * 2.2; }
      else if (l < 21.5) { c = t; gR = .6; }
      else { c = texture2D(uSigns, vUvw).rgb; gR = .5; gE = c * uNight * .5; }
      diffuseColor.rgb = c;
    }`, bumpN + ' totalEmissiveRadiance += gE;');
}

export function waterMaterial() {
  return extend(new THREE.MeshStandardMaterial({ transparent: true, metalness: 0 }), 'attribute vec4 road; varying vec4 vR; varying vec3 vW;', 'vR = road; vW = (modelMatrix * vec4(position, 1.)).xyz;', HEAD + 'varying vec4 vR; varying vec3 vW;',
    `{ float t = uTime * 1.6; vec2 p = vec2(vR.x * vR.z, vR.y); float far = smoothstep(60., 260., length(vW - cameraPosition)), a = noise2(vec2(p.x * .9, p.y * .35 - t)), b = noise2(vec2(p.x * 2.1 + 5., p.y * .8 - t * 1.7)), k = noise2(vec2(p.x * .25, p.y * .1 - t * .3));
       float steep = clamp(vR.w, 0., .12), foam = smoothstep(.62, .9, a * .3 + b * .3 + noise2(vec2(p.x * 5.3, p.y * 2.1 - t * 2.6)) * .4 + steep * 1.7); foam = mix(foam, .06 + steep * 2.2, far);
       float g0 = noise2(vW.xz * .16), g1 = noise2(vW.xz * 3.1), g2 = noise2(vW.xz * 9.), bank = abs(vR.x) + (g0 - .5) * .62 + (g1 - .5) * .1, gravel = smoothstep(.66, .72, bank);      // shingle bars along both banks, as in the drone footage of the Jiri Khola
       vec3 c = mix(vec3(.055,.075,.066), vec3(.105,.135,.115), k); c = mix(c, vec3(.17,.17,.14), smoothstep(.35, .68, bank) * .55); c = mix(c, vec3(.72,.77,.77), clamp(foam, 0., 1.) * .75);
       vec3 st = mix(vec3(.17,.165,.15), vec3(.36,.345,.31), g1 * .55 + g2 * .45); st *= mix(.55, 1., smoothstep(.7, .8, bank)); c = mix(c, st, gravel);
       gN = normalize(vec3((a - .5) * .5 + (b - .5) * .3, 1., (b - .5) * .5) * vec3(1. - gravel, 1., 1. - gravel) + vec3(g1 - .5, 0., g2 - .5) * gravel * .9); gR = mix(mix(.08, .7, clamp(foam, 0., 1.)), .92, gravel); diffuseColor = vec4(c, mix(.95, .0, smoothstep(.93, 1., abs(vR.x)))); }`, bumpN);
}

export async function loadLayers(base, res, onStep) {
  const n = 13, C = new Uint8Array(res * res * 4 * n), D = new Uint8Array(res * res * 4 * n); let k = 0;
  const cv = new OffscreenCanvas(res, res), cx = cv.getContext('2d', { willReadFrequently: true });
  const one = async (i, s, dst) => { const b = await createImageBitmap(await (await fetch(`${base}tex/${i}_${s}.webp`)).blob(), { resizeWidth: res, resizeHeight: res, resizeQuality: 'high' }); cx.drawImage(b, 0, 0); b.close(); dst.set(cx.getImageData(0, 0, res, res).data, i * res * res * 4); onStep(++k / (2 * n)); };
  await Promise.all([...Array(n).keys()].flatMap(i => [one(i, 'c', C), one(i, 'n', D)]));
  const mk = (d, srgb) => { const t = new THREE.DataArrayTexture(d, res, res, n); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; t.onUpdate = () => { t.image.data = null; t.onUpdate = null; }; return t; };
  uniforms.uC.value = mk(C, true); uniforms.uN.value = mk(D, false);
}

/** Atlas of painted boards, 4 columns by 48 rows: 32 everyday shops, then the real businesses of world.json. */
export function shopSigns(boards = [], width = 2048) {
  const T = ['किराना पसल', 'चिया नास्ता पसल', 'होटल तथा लज', 'मोबाइल सेन्टर', 'औषधि पसल', 'मासु पसल', 'कपडा पसल', 'हार्डवेयर सप्लायर्स', 'थकाली भान्छा घर', 'कृषि सहकारी संस्था', 'फोटो स्टुडियो', 'ब्युटी पार्लर', 'स्टेशनरी तथा पुस्तक पसल', 'मोटरसाइकल वर्कशप', 'बेकरी क्याफे', 'फलफूल तथा तरकारी',
    'जुत्ता चप्पल पसल', 'मःमः र चाउमिन', 'सुनचाँदी पसल', 'टेलर्स', 'इलेक्ट्रिक सेन्टर', 'भाँडा पसल', 'खाजा घर', 'डेरी तथा मिठाई', 'सैलुन', 'फर्निचर उद्योग', 'साइकल मर्मत', 'गेस्ट हाउस', 'छुर्पी तथा चिज पसल', 'राडी पाखी पसल', 'कस्मेटिक सेन्टर', 'ग्यास तथा चुलो बिक्री'];
  const S = { hotel: [['#1c3f94', '#fff', '#ffd94a'], ['#8c1d18', '#ffe9b0', '#fff'], ['#0f5c4a', '#fff', '#ffe08a'], ['#f4f1e6', '#a3161a', '#1c3f94']], food: [['#e0601a', '#fff', '#ffe9b0'], ['#fbe34d', '#a3161a', '#222']], school: [['#0b4f8a', '#fff', '#ffe08a']], health: [['#fff', '#b3161a', '#0a5f8a']], office: [['#0b3a7a', '#fff', '#fff'], ['#b3161a', '#fff', '#fff']], shop: [['#b3261e', '#fff', '#ffe08a'], ['#f2b705', '#1a1a1a', '#b3161a'], ['#7b1e5e', '#fff', '#ffd0ea'], ['#fff', '#0a7d3c', '#444'], ['#0a5f8a', '#fff', '#ffe08a'], ['#2f7d32', '#fff', '#fff'], ['#26323c', '#ff8a3c', '#fff']] };
  const W = 2048, k = width / W, c = document.createElement('canvas'); c.width = width; c.height = 3072 * k; const x = c.getContext('2d'); x.scale(k, k); x.textAlign = 'center'; x.textBaseline = 'middle';
  const near = (X, Z) => { const t = { Charikot: [0, 0, 'चरिकोट'], Jiri: [18020, 3014, 'जिरी'], Kuri: [-1636, -9342, 'कुरी, कालिन्चोक'], Maina: [8734, 1607, 'मैनापोखरी'], Bazar: [2760, -1629, 'दोलखा बजार'], Singati: [11396, -8090, 'सिंगटी'] }; let b = 2600, n = 'दोलखा'; for (const q of Object.values(t)) { const d = Math.hypot(q[0] - X, q[1] - Z); if (d < b) { b = d; n = q[2] + ', दोलखा'; } } return n; };
  const draw = (i, name, kind, sub) => { const u = i % 4 * 512, v = (i >> 2) * 64, L = S[kind] || S.shop, [bg, fg, ac] = L[(i * 7 + (i >> 2)) % L.length]; x.fillStyle = bg; x.fillRect(u, v, 512, 64); x.fillStyle = ac; x.fillRect(u, v + 60, 512, 4); x.fillRect(u, v, 512, 2); if (kind === 'health') { x.fillStyle = '#c21f1f'; x.fillRect(u + 24, v + 12, 12, 36); x.fillRect(u + 12, v + 24, 36, 12); } x.fillStyle = fg; x.font = '800 33px Mukta, sans-serif'; x.fillText(name, u + (kind === 'health' ? 280 : 256), v + 25, kind === 'health' ? 430 : 484); x.fillStyle = ac === bg ? fg : ac; x.font = '600 15px Mukta, sans-serif'; x.fillText(sub, u + 256, v + 51, 484); };
  T.forEach((t, i) => draw(i, t, /होटल|गेस्ट/.test(t) ? 'hotel' : /चिया|थकाली|मःमः|खाजा|बेकरी/.test(t) ? 'food' : 'shop', 'दोलखा, नेपाल')); boards.forEach(([, n, kind, X, Z], i) => i < 160 && draw(32 + i, n, kind, near(X, Z)));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; uniforms.uSigns.value = t;
}
