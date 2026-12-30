"""Pack CC0 Poly Haven textures and skies for the web.   python3 tools/bake_assets.py <assets dir>

tex/<i>_c.webp  albedo            tex/<i>_n.webp  R,G = normal.xy, B = roughness
sky/<name>.jpg  sqrt(radiance/4)  sky/<name>.bin  256x128 RGBE for image based lighting
"""
import json, sys
import numpy as np
from PIL import Image
A = sys.argv[1]; LAYERS = ['leafy_grass', 'forrest_ground_01', 'farm_soil', 'aerial_rocks_02', 'snow_02', 'asphalt_02', 'gravel_road', 'rocky_trail_02',
                           'rocky_trail', 'beige_wall_001', 'old_stone_wall', 'corrugated_iron_02', 'brushed_concrete']
import os; os.makedirs('public/tex', exist_ok=True); os.makedirs('public/sky', exist_ok=True)
mean = []
for i, n in enumerate(LAYERS):
    c = Image.open(f'{A}/{n}_diff.jpg').convert('RGB'); c.save(f'public/tex/{i}_c.webp', quality=72, method=6)
    lin = (np.asarray(c.resize((256, 256))) / 255.) ** 2.2; mean.append([round(float(v), 4) for v in lin.reshape(-1, 3).mean(0)])
    nm = np.asarray(Image.open(f'{A}/{n}_nor_gl.jpg').convert('RGB')); r = np.asarray(Image.open(f'{A}/{n}_rough.jpg').convert('L'))
    Image.fromarray(np.dstack([nm[..., 0], nm[..., 1], r])).save(f'public/tex/{i}_n.webp', quality=70, method=6)

def read_hdr(p):
    b = open(p, 'rb').read(); k = b.index(b'\n\n') + 2; e = b.index(b'\n', k); w = b[k:e].split(); h, w = int(w[1]), int(w[3]); q = np.frombuffer(b, 'u1', offset=e + 1); o = np.zeros((h, 4, w), 'u1'); j = 0
    for y in range(h):
        assert q[j] == 2 and q[j + 1] == 2; j += 4
        for c in range(4):
            x = 0
            while x < w:
                n = int(q[j]); j += 1
                if n > 128: o[y, c, x:x + n - 128] = q[j]; x += n - 128; j += 1
                else: o[y, c, x:x + n] = q[j:j + n]; x += n; j += n
    o = o.transpose(0, 2, 1).astype('f4'); return o[..., :3] * np.exp2(o[..., 3:] - 136)
def rgbe(a):
    m = a.max(-1); e = np.ceil(np.log2(np.maximum(m, 1e-9))); f = 256 / np.exp2(e)
    return np.dstack([np.clip(a * f[..., None], 0, 255), np.clip(e + 128, 0, 255)]).astype('u1')
sky = {}
for key, n in dict(day='kloofendal_48d_partly_cloudy_puresky', sunset='qwantani_sunset_puresky', overcast='kloofendal_overcast_puresky', night='qwantani_night_puresky').items():
    a = read_hdr(f'{A}/{n}.hdr'); h, w, _ = a.shape; L = a @ [.2126, .7152, .0722]
    y, x = np.unravel_index(np.argmax(L[:h // 2] if True else L), (h // 2, w)); el = np.pi / 2 - (y + .5) / h * np.pi; az = (x + .5) / w * 2 * np.pi
    s = np.sin(np.linspace(0, np.pi, h))[:, None]; m = L > 40; amb = float((np.minimum(L, 20) * s)[:h // 2].sum() / (s[:h // 2].sum() * w))
    hor = a[int(h * .47):int(h * .497)].reshape(-1, 3); hor = np.median(hor, 0)
    sky[key] = dict(el=round(float(el), 4), u=round(float(x / w), 4), ambient=round(amb, 4), horizon=[round(float(v), 4) for v in hor], sunE=round(float((np.where(m, L, 0) * s).sum() * (np.pi / h) * (2 * np.pi / w)), 3))
    bg = a[:int(h * .56)]; Image.fromarray((np.sqrt(np.clip(bg / (amb * 8), 0, 1)) * 255).astype('u1')).save(f'public/sky/{key}.jpg', quality=88)
    sky[key]['scale'] = round(amb * 8, 4)
    e = np.minimum(a, 30 * amb + 1).reshape(128, h // 128, 256, w // 256, 3).mean((1, 3)); open(f'public/sky/{key}.bin', 'wb').write(rgbe(e).tobytes())
json.dump(dict(mean=mean, sky=sky), open('src/assets.json', 'w'), indent=1); print(json.dumps(sky, indent=0), mean)
