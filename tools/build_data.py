"""Turn raw map data into the compact binaries the game streams.

  python3 tools/build_data.py <raw dir>

Local frame: metres, origin at Charikot Buspark, +x east, +z south, y = metres above sea level.
"""
import json, sys, zlib, collections
import shapely.ops, shapely.affinity
import numpy as np, tifffile, shapely, pyarrow.parquet as pq
from scipy.ndimage import gaussian_filter, map_coordinates
from scipy.sparse import coo_matrix, diags
from scipy.sparse.linalg import spsolve
from shapely import wkb
from shapely.geometry import LineString, Point, box
from PIL import Image, ImageDraw

RAW, OUT = sys.argv[1], 'public/data/'
LON0, LAT0 = 86.0483, 27.6632
KX, KZ = 111320 * np.cos(np.radians(27.68)), 110820
W, S, E, N = 86.0, 27.585, 86.265, 27.785
X0, X1, Z0, Z1 = (W - LON0) * KX, (E - LON0) * KX, -(N - LAT0) * KZ, -(S - LAT0) * KZ
to_xz = lambda lon, lat: ((np.asarray(lon) - LON0) * KX, -(np.asarray(lat) - LAT0) * KZ)
def geom(b): return shapely.transform(wkb.loads(b), lambda c: np.column_stack(to_xz(c[:, 0], c[:, 1])))
def rows(f): return pq.read_table(f'{RAW}/{f}.parquet').to_pylist()

# ---------------------------------------------------------------- elevation
dem = np.vstack([np.hstack([tifffile.imread(f'{RAW}/{n}_00_{e}.tif') for e in ('E085', 'E086')]) for n in ('N28', 'N27')]).astype('f4')
def dem_at(x, z, src):
    lon, lat = LON0 + x / KX, LAT0 - z / KZ
    return map_coordinates(src, [(29 - lat) * 3600, (lon - 85) * 3600], order=1, mode='nearest')
STEP = 30
nx, nz = int((X1 - X0) // STEP) + 1, int((Z1 - Z0) // STEP) + 1
gx, gz = np.meshgrid(X0 + np.arange(nx) * STEP, Z0 + np.arange(nz) * STEP)
H = dem_at(gx, gz, gaussian_filter(dem, .9))          # light smoothing: the DSM sees tree tops and roofs
FAR = 240
fx0, fx1, fz0, fz1 = (85.56 - LON0) * KX, (86.985 - LON0) * KX, -(28.34 - LAT0) * KZ, -(27.28 - LAT0) * KZ
fnx, fnz = int((fx1 - fx0) // FAR) + 1, int((fz1 - fz0) // FAR) + 1
fgx, fgz = np.meshgrid(fx0 + np.arange(fnx) * FAR, fz0 + np.arange(fnz) * FAR)
F = dem_at(fgx, fgz, gaussian_filter(dem, 2.5))
def ground(x, z): return map_coordinates(H, [(np.asarray(z) - Z0) / STEP, (np.asarray(x) - X0) / STEP], order=1, mode='nearest')
print('dem', H.shape, H.min(), H.max(), 'far', F.shape, F.max())

# ---------------------------------------------------------------- land cover (20 m)
LC = 20; lw, lh = int((X1 - X0) // LC) + 1, int((Z1 - Z0) // LC) + 1
img = Image.new('L', (lw, lh), 0); dr = ImageDraw.Draw(img)
def paint(g, v):
    for p in getattr(g, 'geoms', [g]):
        if p.geom_type != 'Polygon': continue
        dr.polygon([((x - X0) / LC, (z - Z0) / LC) for x, z in p.exterior.coords], fill=v)
        
CLS = dict(grass=0, forest=1, crop=2, shrub=3, urban=4, barren=5, moss=0, snow=6)
def raster(subtypes_rows, table):
    """Rasterise with holes, one class at a time."""
    global img, dr
    for r in subtypes_rows:
        v = table(r)
        if v is None: continue
        m = Image.new('L', (lw, lh), 0); d = ImageDraw.Draw(m)
        g = geom(r['geometry'])
        for p in getattr(g, 'geoms', [g]):
            if p.geom_type != 'Polygon': continue
            f = lambda c: [((x - X0) / LC, (z - Z0) / LC) for x, z in c.coords]
            d.polygon(f(p.exterior), fill=1)
            for h in p.interiors: d.polygon(f(h), fill=0)
        img.paste(v, (0, 0), Image.fromarray(np.asarray(m) * 255))
lc = rows('land_cover'); zs = collections.Counter((r['cartography'] or {}).get('max_zoom') for r in lc); print('lc zoom', zs)
best = [r for r in lc if (r['cartography'] or {}).get('max_zoom') == max(k for k in zs if k is not None)]
raster(sorted(best, key=lambda r: -shapely.area(wkb.loads(r['geometry']))), lambda r: CLS.get(r['subtype']))
raster(rows('land_use'), lambda r: {'farmland': 2, 'orchard': 3, 'residential': None, 'meadow': 0, 'grass': 0}.get(r['class']))
# Photos show the flat valley floor around the old Jiri airstrip as open green pasture, not fields.
_run = [LineString([to_xz(*c[:2]) for c in wkb.loads(r['geometry']).coords]).buffer(300) for r in rows('infrastructure') if r['class'] == 'runway']
_a = np.asarray(img).copy()
for z, x in np.argwhere(_a == 2):
    if any(shapely.contains_xy(g, X0 + (x + .5) * LC, Z0 + (z + .5) * LC) for g in _run if abs(X0 + x * LC - g.centroid.x) < 900 and abs(Z0 + z * LC - g.centroid.y) < 900): _a[z, x] = 0
img = Image.fromarray(_a); LCG = np.asarray(img).copy(); print('landcover share', {k: round(float((LCG == v).mean()), 3) for k, v in CLS.items()})

# ---------------------------------------------------------------- roads -> graph of resampled polylines
WIDTH = dict(primary=7, secondary=6.4, tertiary=5, residential=4.2, living_street=4.2, unclassified=4.2, service=3.8, track=3.4)
CLSID = {k: i for i, k in enumerate(WIDTH)}
# surface: 0 asphalt, 1 gravel, 2 dirt, 3 rough 4x4
DEFSURF = dict(primary=0, secondary=0, tertiary=1, residential=1, living_street=1, unclassified=2, service=2, track=3)
frame = box(X0 + 60, Z0 + 60, X1 - 60, Z1 - 60)
names, nameidx = [''], {'': 0}
nodes, edges = {}, []
npos = []
def nid(p, cid=None):
    """Junction id by connector (exact in the source data); clipped ends fall back to position."""
    k = cid or (round(p[0], 1), round(p[1], 1))
    if k not in nodes: nodes[k] = len(nodes); npos.append(np.array(p, float))
    return nodes[k]
def catmull(P, step=10.):
    """Centripetal Catmull-Rom through the OSM points, then even arc-length resample."""
    P = np.asarray(P); P = P[np.r_[True, np.hypot(*np.diff(P, axis=0).T) > .02]]
    if len(P) < 2: return None
    if len(P) > 2:
        Q = np.vstack([2 * P[0] - P[1], P, 2 * P[-1] - P[-2]]); out = []
        for i in range(1, len(Q) - 2):
            p0, p1, p2, p3 = Q[i - 1:i + 3]
            t0 = 0; t1 = t0 + np.hypot(*(p1 - p0)) ** .5; t2 = t1 + np.hypot(*(p2 - p1)) ** .5; t3 = t2 + np.hypot(*(p3 - p2)) ** .5
            t = np.linspace(t1, t2, max(2, int(np.hypot(*(p2 - p1)) / 2) + 1), endpoint=False)[:, None]
            a1 = (t1 - t) / (t1 - t0) * p0 + (t - t0) / (t1 - t0) * p1; a2 = (t2 - t) / (t2 - t1) * p1 + (t - t1) / (t2 - t1) * p2
            a3 = (t3 - t) / (t3 - t2) * p2 + (t - t2) / (t3 - t2) * p3
            b1 = (t2 - t) / (t2 - t0) * a1 + (t - t0) / (t2 - t0) * a2; b2 = (t3 - t) / (t3 - t1) * a2 + (t - t1) / (t3 - t1) * a3
            out.append((t2 - t) / (t2 - t1) * b1 + (t - t1) / (t2 - t1) * b2)
        P = np.vstack(out + [P[-1:]])
    s = np.r_[0, np.cumsum(np.hypot(*np.diff(P, axis=0).T))]; n = max(1, round(s[-1] / step))
    q = np.linspace(0, s[-1], n + 1); return np.column_stack([np.interp(q, s, P[:, 0]), np.interp(q, s, P[:, 1])])

for r in rows('segment'):
    c = r['class']
    if r['subtype'] != 'road' or c not in WIDTH: continue
    line = geom(r['geometry'])
    if not line.intersects(frame): continue
    L = line.length
    snap = lambda t: 0. if t * L < .3 else 1. if (1 - t) * L < .3 else t
    cid = {snap(k['at']): k['connector_id'] for k in r['connectors'] or []}; cuts = sorted({0., 1., *cid})
    name = (r['names'] or {}).get('primary') or ''
    if name not in nameidx: nameidx[name] = len(names); names.append(name)
    surf = DEFSURF[c]
    for s in r['road_surface'] or []:
        surf = {'paved': 0, 'gravel': 1, 'unpaved': max(2, surf), 'dirt': 2}.get(s['value'], surf)
    if name == 'Kalinchok Road': surf = 2                       # famously rough climb to Kuri
    br = [x['between'] or [0, 1] for x in r['road_flags'] or [] if 'is_bridge' in x['values']]
    for a, b in zip(cuts, cuts[1:]):
        part = shapely.ops.substring(line, a, b, normalized=True)
        inside = part.intersection(frame)
        for g in getattr(inside, 'geoms', [inside]):
            if g.geom_type != 'LineString' or g.length < .05: continue
            P = catmull(g.coords)
            if P is None: continue
            pa, pb = part.coords[0], part.coords[-1]
            na = nid(P[0], cid.get(a) if np.hypot(*(P[0] - pa)) < .01 else None); nb = nid(P[-1], cid.get(b) if np.hypot(*(P[-1] - pb)) < .01 else None)
            u = np.linspace(0, 1, len(P))[:, None]; P = P + (1 - u) * (npos[na] - P[0]) + u * (npos[nb] - P[-1])   # snap to shared junction
            mid = (a + b) / 2
            isb = any(u - 1e-6 <= mid <= v + 1e-6 for u, v in br)
            edges.append(dict(P=P, a=na, b=nb, cls=CLSID[c], w=WIDTH[c], s=surf, n=nameidx[name], br=np.full(len(P), isb)))
# weld junctions that coincide but carry different connector ids
from scipy.spatial import cKDTree
par = list(range(len(npos)))
def root(i):
    while par[i] != i: i = par[i]
    return i
for i, j in cKDTree(np.array(npos)).query_pairs(2.): par[root(i)] = root(j)
for e in edges:
    e['a'], e['b'] = root(e['a']), root(e['b']); e['P'][0], e['P'][-1] = npos[e['a']], npos[e['b']]
# hairpins are mapped as sharp corners; open them to a turning circle a jeep and a bus can use
CHORD = {2: 15., 3: 16.4, 4: 15.5, 5: 14., 6: 13., 7: 12.5, 8: 12.5, 9: 12.5, 10: 12.5, 12: 12.5, 14: 12.5, 17: 12., 20: 12.}
def open_bends(P):
    O_ = P; O = P.copy(); n = len(P); hit = False
    if n < 5: return P
    for it in range(90):
        F = np.zeros_like(P); worst = 0
        for k, c in CHORD.items():
            if n <= k: continue
            d = P[k:] - P[:-k]; l = np.maximum(np.hypot(*d.T), .5); g = np.maximum(c - l, 0); worst = max(worst, g.max())
            f = (d / l[:, None]) * (g * .16)[:, None]; F[k:] += f; F[:-k] -= f
        if worst < .4: break
        hit = True; mv = np.hypot(*F.T); near = np.convolve(mv, np.ones(7), 'same')[:n] > .02
        P = P + F; sm = np.zeros_like(P); sm[1:-1] = (P[:-2] + P[2:]) / 2 - P[1:-1]; P = P + sm * (.22 * near)[:, None]; P[0], P[-1] = O[0], O[-1]
    return P if hit else O_
# join segments of the same road through junctions so bends are opened along whole roads
inc = collections.defaultdict(list)
for i, e in enumerate(edges): inc[e['a']].append((i, 0)); inc[e['b']].append((i, 1))
link = {}
for n, l in inc.items():
    c = []
    for x in range(len(l)):
        for y in range(x + 1, len(l)):
            (i, p_), (j, q_) = l[x], l[y]
            if i == j or edges[i]['cls'] != edges[j]['cls']: continue
            c.append((edges[i]['n'] == edges[j]['n'] and edges[i]['n'] > 0, len(edges[i]['P']) + len(edges[j]['P']), l[x], l[y]))
    used = set()
    for _, _, u, v in sorted(c, key=lambda t: (-t[0], -t[1])):
        if u in used or v in used: continue
        used |= {u, v}; link[u] = v; link[v] = u
opened, seen_e = 0, set()
for i0 in range(len(edges)):
    if i0 in seen_e: continue
    i, d = i0, 0; guard = {i0}                                   # walk to one end of the chain
    while (i, d) in link and link[(i, d)][0] not in guard: j, q_ = link[(i, d)]; i, d = j, 1 - q_; guard.add(i)
    ch, side = [], d; st = (i, 1 - d); seen_e.add(i); ch.append((i, d == 1)); cur = (i, 1 - d)
    while cur in link and link[cur][0] not in seen_e: j, q_ = link[cur]; seen_e.add(j); ch.append((j, q_ == 1)); cur = (j, 1 - q_)
    seq = [edges[j]['P'][::-1] if rev else edges[j]['P'] for j, rev in ch]
    P = np.vstack([seq[0]] + [q[1:] for q in seq[1:]]); Q = open_bends(P)
    if Q is P: continue
    opened += 1; o = 0
    for (j, rev), q in zip(ch, seq): part = Q[o:o + len(q)]; o += len(q) - 1; edges[j]['P'] = part[::-1].copy() if rev else part.copy()
for (i, e_) in [(k, s_) for k in range(len(edges)) for s_ in (0, 1)]:    # through-road ends define the junction position
    n = edges[i]['b' if e_ else 'a']
    if (i, e_) in link and len(edges[i]['P']) > 2: npos[n] = edges[i]['P'][-1 if e_ else 0].copy()
for e in edges:                                                  # side roads follow their junction, easing over 50 m
    P = e['P']; w = np.maximum(0, 1 - np.arange(len(P)) / 5.)[:, None]; da, db = npos[e['a']] - P[0], npos[e['b']] - P[-1]
    P = P + w * da + w[::-1] * db; P[0], P[-1] = npos[e['a']], npos[e['b']]; Q = catmull(P); e['P'] = Q if Q is not None else P; e['br'] = np.full(len(e['P']), e['br'].any())
print('edges with opened hairpins', opened)
print('edges', len(edges), 'nodes', len(nodes), 'km', sum(LineString(e['P']).length for e in edges) / 1000)

# ---------------------------------------------------------------- rivers
rivers = []
for r in rows('water'):
    if r['class'] != 'river': continue
    g = geom(r['geometry'])
    if 'Line' not in g.geom_type: continue
    nm = (r['names'] or {}).get('primary') or ''
    g = g.intersection(frame)
    hw = 15 if nm.startswith(('Tama', 'Tamba')) else 7 if nm.startswith(('Khimti', 'Chandra', 'Khare', 'Sagu')) else 4.5
    for p in getattr(g, 'geoms', [g]):
        if p.geom_type != 'LineString' or p.length < 30: continue
        P = catmull(p.coords, 16.); h = ground(*P.T)
        if h[0] < h[-1]: P, h = P[::-1], h[::-1]
        h = np.minimum.accumulate(h); h = np.convolve(np.pad(h, 4, 'edge'), np.ones(9) / 9, 'valid')
        rivers.append(dict(P=P, h=h - .6, w=hw * 2, nm=nm))
rt = shapely.STRtree([LineString(r['P']) for r in rivers])
for e in edges:                                                  # every road over a river gets a bridge
    line = LineString(e['P'])
    for i in rt.query(line, 'intersects'):
        x = line.intersection(LineString(rivers[i]['P']))
        for p in getattr(x, 'geoms', [x]):
            c = p.centroid; d = np.hypot(e['P'][:, 0] - c.x, e['P'][:, 1] - c.y)
            e['br'] |= d < rivers[i]['w'] / 2 + 7
    if e['br'][0] and not e['br'].all(): pass

# ---------------------------------------------------------------- road heights: smooth, grade-limited, consistent at junctions
off, idx = len(nodes), []
for e in edges:
    k = len(e['P']) - 2
    e['i'] = np.r_[e['a'], off + np.arange(k), e['b']].astype(int); off += k
XZ = np.zeros((off, 2)); BR = np.zeros(off, bool); EDG = []; TRI = []; GL = []
LIM = [.10, .10, .13, .17, .17, .18, .17, .22]
MAXCUT = 9.  # metres a road may sit above/below the natural slope
for e in edges:
    XZ[e['i']] = e['P']; BR[e['i'][1:-1]] = e['br'][1:-1]; i = e['i']
    EDG.append(np.column_stack([i[:-1], i[1:]])); GL.append(np.full(len(i) - 1, LIM[e['cls']])); TRI.append(np.column_stack([i[:-2], i[1:-1], i[2:]]))
EDG, TRI, GL = np.vstack(EDG), np.vstack(TRI), np.concatenate(GL)
D = ground(*XZ.T); wd = np.where(BR, 1e-4, 1.)
m = len(TRI); r_ = np.arange(m)
A2 = coo_matrix((np.r_[np.ones(m), -2 * np.ones(m), np.ones(m)], (np.r_[r_, r_, r_], TRI.T.ravel())), (m, off)).tocsr()
m = len(EDG); r_ = np.arange(m)
A1 = coo_matrix((np.r_[np.ones(m), -np.ones(m)], (np.r_[r_, r_], EDG.T.ravel())), (m, off)).tocsr()
# where two pavements touch (Y junctions, parallel starts) they must share one height
pr = cKDTree(XZ).query_pairs(8.5, output_type='ndarray'); ek = set(map(tuple, np.sort(EDG, 1))); pr = pr[[tuple(sorted(t)) not in ek for t in pr]]; pr = pr[~(BR[pr[:, 0]] | BR[pr[:, 1]])]
m = len(pr); r_ = np.arange(m); pw = 14 * (1 - np.hypot(*(XZ[pr[:, 0]] - XZ[pr[:, 1]]).T) / 9.) ** 1.5; print('touching pavement pairs', m)
A3 = coo_matrix((np.r_[np.ones(m), -np.ones(m)], (np.r_[r_, r_], pr.T.ravel())), (m, off)).tocsr(); TIE = A3.T @ diags(pw) @ A3
R = spsolve((diags(wd) + 30 * A2.T @ A2 + .6 * A1.T @ A1 + TIE).tocsc(), wd * D)
LEN = np.maximum(np.hypot(*(XZ[EDG[:, 0]] - XZ[EDG[:, 1]]).T), .5); deg = np.maximum(np.bincount(EDG.ravel(), minlength=off), 1)
free = BR.copy()
for it in range(1200):
    d = R[EDG[:, 0]] - R[EDG[:, 1]]; ex = np.sign(d) * np.maximum(np.abs(d) - GL * LEN, 0)
    if it % 500 == 0: print(' grade excess', it, float(np.abs(ex).max()), int((np.abs(ex) > .3).sum()))
    R += (np.bincount(EDG[:, 1], .5 * ex, off) - np.bincount(EDG[:, 0], .5 * ex, off)) / deg * 1.6
    if it % 4 == 0: R = np.where(free, R, np.clip(R, D - MAXCUT, D + MAXCUT))
R = spsolve((diags(np.ones(off)) + 6 * A2.T @ A2 + 2 * TIE).tocsc(), R)            # final ride-quality pass
d = np.abs(R[EDG[:, 0]] - R[EDG[:, 1]]) / np.maximum(LEN, 1); print(' grade p50,p95,p99.5,max', np.percentile(d, [50, 95, 99.5, 100]))
print('cut/fill |road-dem| p50,p95,max', np.percentile(np.abs(R - D)[~BR], [50, 95, 100]))
for e in edges:
    e['h'] = R[e['i']]; e['br'] = BR[e['i']]
# rivers must pass under their bridges
for r in rivers:
    r['line'] = LineString(r['P'])
for e in edges:
    if not e['br'].any(): continue
    line = LineString(e['P'])
    for i in rt.query(line, 'intersects'):
        c = line.intersection(rivers[i]['line']).centroid
        if c.is_empty: continue
        rh = e['h'][np.argmin(np.hypot(e['P'][:, 0] - c.x, e['P'][:, 1] - c.y))]; q = rivers[i]
        k = np.argmin(np.hypot(q['P'][:, 0] - c.x, q['P'][:, 1] - c.y)); q['h'][k] = min(q['h'][k], rh - 4)
for q in rivers:                                                 # keep flowing downhill, ease in upstream (max 12 %)
    q['h'] = np.minimum.accumulate(q['h'])
    for k in range(len(q['h']) - 2, -1, -1): q['h'][k] = min(q['h'][k], q['h'][k + 1] + 16 * .35)

# ---------------------------------------------------------------- buildings
B = []; tree = shapely.STRtree([LineString(e['P']) for e in edges]); fr2 = box(X0 + 80, Z0 + 80, X1 - 80, Z1 - 80); drop = 0
wt = rt
for r in pq.read_table(f'{RAW}/building.parquet', columns=['geometry', 'class', 'height', 'num_floors', 'names']).to_pylist():
    g = geom(r['geometry']); c = g.centroid
    if not fr2.contains(c) or g.area < 9: continue
    q = np.asarray(g.minimum_rotated_rectangle.exterior.coords) if g.minimum_rotated_rectangle.geom_type == 'Polygon' else None
    if q is None: continue
    u, v = q[1] - q[0], q[2] - q[1]; w, d = np.hypot(*u), np.hypot(*v)
    k = max(.55, min(1, (g.area / (w * d)) ** .5)); w, d = w * k, d * k
    if w < d: w, d, u = d, w, v
    cx, cz = c.x, c.y; best = 1e9; bi = -1
    for i in tree.query(Point(cx, cz).buffer(max(w, d) / 2 + 9)):
        dd = tree.geometries[i].distance(c) - edges[i]['w'] / 2
        if dd < best: best, bi = dd, i
    rot = np.arctan2(u[1], u[0]) % np.pi
    if bi >= 0:
        rect = LineString([(cx - u[0] / np.hypot(*u) * w / 2, cz - u[1] / np.hypot(*u) * w / 2), (cx + u[0] / np.hypot(*u) * w / 2, cz + u[1] / np.hypot(*u) * w / 2)]).buffer(d / 2, cap_style='flat')
        need = edges[bi]['w'] / 2 + 1.1; gap = tree.geometries[bi].distance(rect)
        if gap < need:                                           # nudge off the carriageway, else drop
            p = tree.geometries[bi].interpolate(tree.geometries[bi].project(c)); vx, vz = cx - p.x, cz - p.y; l = np.hypot(vx, vz)
            mv = need - gap
            if l < .5 or mv > 5: drop += 1; continue
            cx += vx / l * mv; cz += vz / l * mv
            rect = shapely.affinity.translate(rect, vx / l * mv, vz / l * mv)
            if any(tree.geometries[i].distance(rect) < edges[i]['w'] / 2 + .3 for i in tree.query(rect.buffer(5))): drop += 1; continue
    if any(rivers[i]['line'].distance(Point(cx, cz)) < rivers[i]['w'] / 2 + 5 for i in rt.query(Point(cx, cz).buffer(25))): drop += 1; continue
    B.append((cx, cz, min(w, 50), min(d, 50), rot, best, r['num_floors'] or 0, {'school': 1, 'hotel': 2}.get(r['class'], 0)))
B = np.array(B); print('buildings', len(B), 'dropped', drop)
from scipy.spatial import cKDTree
dens = np.array([len(x) for x in cKDTree(B[:, :2]).query_ball_point(B[:, :2], 60)])
CELL = 512; ncx, ncz = int((X1 - X0) // CELL) + 1, int((Z1 - Z0) // CELL) + 1
ci = ((B[:, 1] - Z0) // CELL).astype(int) * ncx + ((B[:, 0] - X0) // CELL).astype(int); o = np.argsort(ci, kind='stable'); B, ci, dens = B[o], ci[o], dens[o]
bstart = np.searchsorted(ci, np.arange(ncx * ncz + 1)).astype('<u4')
brec = np.zeros(len(B), dtype=[('x', '<u2'), ('z', '<u2'), ('w', 'u1'), ('d', 'u1'), ('r', 'u1'), ('t', 'u1')])
brec['x'] = (B[:, 0] - X0 - (ci % ncx) * CELL) * 100; brec['z'] = (B[:, 1] - Z0 - (ci // ncx) * CELL) * 100
brec['w'] = B[:, 2] * 5; brec['d'] = B[:, 3] * 5; brec['r'] = (B[:, 4] / np.pi * 256).astype(int) % 256
# t: bits 0-2 density class, bit 3 roadside, bits 4-5 special
brec['t'] = np.minimum(dens // 6, 7) | (((B[:, 5] - np.minimum(B[:, 2], B[:, 3]) / 2) < 9.5).astype(int) << 3) | (B[:, 7].astype(int) << 4)

# ---------------------------------------------------------------- write
blob, head = bytearray(), {}
def put(k, a):
    while len(blob) % 4: blob.append(0)
    b = a.tobytes(); head[k] = [len(blob), len(b)]; blob.extend(b)
HOFF = 500
put('dem', np.round((H - HOFF) * 16).astype('<u2'))
put('lc', LCG.astype('u1'))
def pack_lines(ls):
    m = np.zeros(len(ls), dtype=[('n', '<u2'), ('w', 'u1'), ('s', 'u1'), ('c', 'u1'), ('p', 'u1'), ('nm', '<u2'), ('a', '<u4'), ('b', '<u4')]); pts = []
    for i, e in enumerate(ls):
        P = np.round((e['P'] - [X0, Z0]) * 8).astype(int); h = np.round((e['h'] - HOFF) * 16).astype(int) * 2 + e.get('br', np.zeros(len(P), int)).astype(int)
        m[i] = (len(P), round(e['w'] * 10) if e['w'] < 25 else 255, e.get('s', 0), e.get('cls', 0), 0, e.get('n', 0), e.get('a', 0), e.get('b', 0))
        pts.append(np.column_stack([P, h]).astype('<i4'))
    V = np.vstack(pts).astype('<i4'); return m, V
em, ev = pack_lines(edges); rm, rv = pack_lines(rivers)
put('roadMeta', em); put('roadPts', ev); put('rivMeta', rm); put('rivPts', rv)
put('bStart', bstart); put('bRec', brec)
open(OUT + 'world.bin', 'wb').write(blob)
open(OUT + 'far.bin', 'wb').write(np.round(np.maximum(F, 0) * 4).astype('<u2').tobytes())
PL = [('Charikot', 'चरिकोट', 86.0483, 27.6632, 3), ('Dolakha Bazar', 'दोलखा बजार', 86.0763, 27.6779, 2), ('Kuri Village', 'कुरी', 86.0317, 27.7475, 3),
      ('Kalinchowk Temple', 'कालिन्चोक भगवती', 86.0336, 27.7578, 3), ('Mainapokhari', 'मैनापोखरी', 86.1369, 27.6487, 3), ('Jiri', 'जिरी', 86.2311, 27.6360, 3),
      ('Singati', 'सिंगटी', 86.1639, 27.7362, 2), ('Kiratichhap', 'किराँतिछाप', 86.0655, 27.6328, 1), ('Thulopatal', 'ठूलोपाताल', 86.1584, 27.6038, 1),
      ('Sunkhani', 'सुनखानी', 86.1169, 27.7037, 1), ('Hat Danda', 'हाट डाँडा', 86.2200, 27.6234, 1), ('Lamidanda', 'लामीडाँडा', 86.1425, 27.7319, 1)]
places = [dict(en=e, np=n, x=round(float(to_xz(a, b)[0])), z=round(float(to_xz(a, b)[1])), rank=k) for e, n, a, b, k in PL]
pois, seen, boards = [], set(), []
import re
# Real businesses, schools and offices: each gets a painted board on the nearest suitable building.
KIND = dict(school='school education college academy विद्यालय', health='hospital health physio', hotel='hotel lodg resort lounge', food='restaurant cafe food', office='government bank financial cooperative community',
            shop='store shop electronics supplier jewel tailor clothing beauty professional_service traders industrial arts gym machine mall computer repair nursery')
PLACEWORD = re.compile(r"\b(charikot|dolakha|dolakah|nepal|jiri|kalin\w*|kuri|bazar|bazaar|bichbazar|village|package\w*|district|ltd|pvt|of|the|switzerland)\b|दोलखा|नेपाल|जिरी|चरिकोट|मैनापोखरी|[^\w\u0900-\u097f]|\d", re.I)
used, bt = set(), cKDTree(B[:, :2]); road = (brec['t'] >> 3) & 1; area = B[:, 2] * B[:, 3]
for r in sorted(rows('place'), key=lambda r: -(r['confidence'] or 0)):
    n = (r['names'] or {}).get('primary'); g = geom(r['geometry']); conf = r['confidence'] or 0
    if not n or not frame.contains(g) or n.lower() in seen or conf < .5: continue
    seen.add(n.lower()); conf > .6 and pois.append([n[:40], round(g.x), round(g.y)])
    cat = ((r.get('taxonomy') or {}).get('primary') or (r.get('categories') or {}).get('primary') or '') + ' ' + n.lower(); kind = next((k for k, w in KIND.items() if any(x in cat for x in w.split())), None)
    if not kind or re.search('[\u0400-\u04ff]|official|tour|house$', n, re.I) or len(PLACEWORD.sub('', n)) < 3 or len(boards) >= 160: continue
    n = re.sub(r'\s*[,/;|(-]+\s*(jiri|charikot|kalin|dolakha|nepal|kuri|bhimeshwor|bichbazar).*$|\s*(pvt|ltd|private|limited)\b.*$', '', re.sub(r'\s+', ' ', n), flags=re.I).strip(' .,-')
    if kind == 'office' and ' ' not in n: continue                # a bare village name, not an office
    big = kind in ('school', 'health', 'office'); c = [(np.hypot(B[i, 0] - g.x, B[i, 1] - g.y) - (min(area[i], 400) * .1 if big else 0), i) for i in bt.query_ball_point([g.x, g.y], 90) if i not in used and area[i] > 30 and (big or road[i])]
    if len(n) > 2 and c: i = min(c)[1]; used.add(i); boards.append([int(i), n[:44], kind, round(float(B[i, 0])), round(float(B[i, 1]))])
print('boards', len(boards))
infra = {}                                                       # Kalinchowk cable car and the old Jiri airstrip, both from OSM
for r in rows('infrastructure'):
    if r['class'] in ('cable_car', 'runway'): g = geom(r['geometry']); infra[r['class']] = [[round(x, 1), round(z, 1)] for x, z in g.coords]
json.dump(dict(x0=X0, z0=Z0, x1=X1, z1=Z1, hoff=HOFF, dem=[nx, nz, STEP], lc=[lw, lh, LC], cell=[ncx, ncz, CELL], names=names, classes=list(WIDTH),
     far=dict(x0=fx0, z0=fz0, nx=fnx, nz=fnz, step=FAR), places=places, pois=pois, boards=boards, **infra, arrays=head,
     credits='© OpenStreetMap contributors, Overture Maps Foundation, Microsoft & Google building footprints, Copernicus GLO-30 DEM (ESA/Airbus)'),
     open(OUT + 'world.json', 'w'), ensure_ascii=False)
print('pts', len(ev), 'world.bin MB', len(blob) / 1e6, 'zipped', len(zlib.compress(bytes(blob))) / 1e6, {k: v[1] for k, v in head.items()}, 'pois', len(pois))
