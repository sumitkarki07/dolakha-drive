"""Download free source data for the game world into <raw dir>.

  python3 tools/fetch_raw.py <raw dir>

- Overture Maps (OpenStreetMap roads/water/places, building footprints) from public S3
- Copernicus GLO-30 elevation from public S3
"""
import os, sys, urllib.request
from concurrent.futures import ThreadPoolExecutor
import pyarrow.compute as pc, pyarrow.dataset as ds, pyarrow.fs as fs, pyarrow.parquet as pq

RAW = sys.argv[1]; os.makedirs(RAW, exist_ok=True)
RELEASE = 'overturemaps-us-west-2/release/2026-12-16.0/'
W, S, E, N = 85.93, 27.55, 86.32, 27.80
kw = dict(anonymous=True, region='us-west-2')
if os.environ.get('HTTPS_PROXY'): kw['proxy_options'] = os.environ['HTTPS_PROXY']
if os.environ.get('SSL_CERT_FILE'): kw['tls_ca_file_path'] = os.environ['SSL_CERT_FILE']
s3 = fs.S3FileSystem(**kw)
b = lambda k: pc.field('bbox', k)
FILTER = (b('xmin') < E) & (b('xmax') > W) & (b('ymin') < N) & (b('ymax') > S)

def table(a):
    theme, ty = a
    t = ds.dataset(f'{RELEASE}theme={theme}/type={ty}/', filesystem=s3, format='parquet').to_table(filter=FILTER)
    pq.write_table(t, f'{RAW}/{ty}.parquet'); print(ty, t.num_rows)

def dem(tile):
    n = f'Copernicus_DSM_COG_10_{tile}_00_DEM'
    urllib.request.urlretrieve(f'https://copernicus-dem-30m.s3.amazonaws.com/{n}/{n}.tif', f'{RAW}/{tile}.tif'); print(tile)

with ThreadPoolExecutor(4) as ex:
    list(ex.map(dem, ['N27_00_E085', 'N27_00_E086', 'N28_00_E085', 'N28_00_E086']))
    list(ex.map(table, [('transportation', 'segment'), ('places', 'place'), ('divisions', 'division'), ('base', 'water'),
                        ('base', 'land_use'), ('base', 'infrastructure'), ('base', 'land_cover'), ('buildings', 'building')]))
