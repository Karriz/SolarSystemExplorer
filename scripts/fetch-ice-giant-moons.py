#!/usr/bin/env python3
"""Fetch official USGS/JPL Voyager 2 mosaics, USGS/IAU nomenclature shapefiles,
and JPL Horizons reference orbits for Triton (Neptune) and Miranda, Ariel,
Umbriel, Titania, and Oberon (Uranus)."""
import hashlib
import json
import re
import shutil
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / '.terrain-cache'
FIXTURES = ROOT / 'tests/fixtures'

MOONS = {
    'triton': {
        'naifId': 801,
        'center': '500@899',
        'nomPrefix': 'TRITON',
        'mosaicFile': 'mosaic.tif',
        'mosaicUrl': 'https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/Triton_Voyager2_ClrMosaic_GlobalFill_600m.tif',
    },
    'miranda': {
        'naifId': 705,
        'center': '500@799',
        'nomPrefix': 'MIRANDA',
        'mosaicFile': 'mosaic.jpg',
        'mosaicUrl': 'https://upload.wikimedia.org/wikipedia/commons/8/81/Miranda_map_JPL_USGS.jpg',
    },
    'ariel': {
        'naifId': 701,
        'center': '500@799',
        'nomPrefix': 'ARIEL',
        'mosaicFile': 'mosaic.jpg',
        'mosaicUrl': 'https://upload.wikimedia.org/wikipedia/commons/7/74/Ariel_map_JPL_USGS.jpg',
    },
    'umbriel': {
        'naifId': 702,
        'center': '500@799',
        'nomPrefix': 'UMBRIEL',
        'mosaicFile': 'mosaic.jpg',
        'mosaicUrl': 'https://upload.wikimedia.org/wikipedia/commons/4/42/Umbriel_map_JPL_USGS.jpg',
    },
    'titania': {
        'naifId': 703,
        'center': '500@799',
        'nomPrefix': 'TITANIA',
        'mosaicFile': 'mosaic.jpg',
        'mosaicUrl': 'https://upload.wikimedia.org/wikipedia/commons/8/85/Titania_map_JPL_USGS.jpg',
    },
    'oberon': {
        'naifId': 704,
        'center': '500@799',
        'nomPrefix': 'OBERON',
        'mosaicFile': 'mosaic.jpg',
        'mosaicUrl': 'https://upload.wikimedia.org/wikipedia/commons/1/1d/Oberon_map_JPL_USGS.jpg',
    },
}

ORBIT_EPOCHS = [
    ('1900-01-01T12:00:00+00:00', 2415021.0),
    ('2000-01-01T12:00:00+00:00', 2451545.0),
    ('2026-11-15T12:00:00+00:00', 2461360.0),
    ('2049-12-31T12:00:00+00:00', 2469807.0),
]


def sha(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def download(url, target):
    target.parent.mkdir(parents=True, exist_ok=True)
    if target.exists() and target.stat().st_size > 0:
        print(f'Cached {target.relative_to(ROOT)} ({target.stat().st_size} B)', flush=True)
        return
    print(f'Downloading {url} -> {target.relative_to(ROOT)}', flush=True)
    tmp = target.with_suffix(target.suffix + '.download')
    req = urllib.request.Request(url, headers={'User-Agent': 'SolarSystemExplorer/1.0 (https://github.com)'})
    with urllib.request.urlopen(req, timeout=240) as response, tmp.open('wb') as out:
        shutil.copyfileobj(response, out)
    tmp.replace(target)
    print(f'  Saved {target.stat().st_size} B', flush=True)


def fetch_horizons_vectors(naif_id, center, jds):
    params = {
        'format': 'json',
        'COMMAND': f"'{naif_id}'",
        'OBJ_DATA': "'NO'",
        'MAKE_EPHEM': "'YES'",
        'EPHEM_TYPE': "'VECTORS'",
        'CENTER': f"'{center}'",
        'REF_PLANE': "'FRAME'",
        'REF_SYSTEM': "'ICRF'",
        'OUT_UNITS': "'KM-S'",
        'VEC_TABLE': "'2'",
        'CSV_FORMAT': "'YES'",
        'TLIST': ','.join(f"'{jd:.1f}'" for jd in jds),
    }
    url = 'https://ssd.jpl.nasa.gov/api/horizons.api?' + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={'User-Agent': 'SolarSystemExplorer/1.0'})
    with urllib.request.urlopen(req, timeout=30) as r:
        data = json.loads(r.read().decode('utf-8'))
    text = data['result']
    m = re.search(r'\$\$SOE\s*(.*?)\s*\$\$EOE', text, re.S)
    if not m:
        raise RuntimeError(f'No $$SOE block for {naif_id}: {text[:400]}')
    rows = []
    for line in m.group(1).strip().splitlines():
        parts = [p.strip() for p in line.split(',')]
        rows.append([float(parts[2]), float(parts[3]), float(parts[4])])
    return rows


def fetch_horizons_elements(naif_id, center, jd=2451545.0):
    params = {
        'format': 'json',
        'COMMAND': f"'{naif_id}'",
        'OBJ_DATA': "'NO'",
        'MAKE_EPHEM': "'YES'",
        'EPHEM_TYPE': "'ELEMENTS'",
        'CENTER': f"'{center}'",
        'REF_PLANE': "'BODY EQUATOR'",
        'REF_SYSTEM': "'ICRF'",
        'OUT_UNITS': "'KM-S'",
        'CSV_FORMAT': "'YES'",
        'TLIST': f"'{jd:.1f}'",
    }
    url = 'https://ssd.jpl.nasa.gov/api/horizons.api?' + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={'User-Agent': 'SolarSystemExplorer/1.0'})
    with urllib.request.urlopen(req, timeout=30) as r:
        data = json.loads(r.read().decode('utf-8'))
    text = data['result']
    m = re.search(r'\$\$SOE\s*(.*?)\s*\$\$EOE', text, re.S)
    if not m:
        raise RuntimeError(f'No $$SOE elements block for {naif_id}: {text[:400]}')
    parts = [p.strip() for p in m.group(1).strip().splitlines()[0].split(',')]
    return {
        'e': float(parts[2]),
        'qKm': float(parts[3]),
        'iDeg': float(parts[4]),
        'omegaNodeDeg': float(parts[5]),
        'argPeriDeg': float(parts[6]),
        'meanMotionDegPerDay': float(parts[8]) * 86400.0,
        'meanAnomalyDeg': float(parts[9]),
        'aKm': float(parts[11]),
        'periodDays': float(parts[13]) / 86400.0,
    }


def main():
    manifest = {}
    jds = [jd for _, jd in ORBIT_EPOCHS]
    nom_base = 'https://asc-planetarynames-data.s3.us-west-2.amazonaws.com'
    for moon, cfg in MOONS.items():
        sdir = CACHE / moon / 'sources'
        sdir.mkdir(parents=True, exist_ok=True)
        entry = {'naifId': cfg['naifId'], 'files': {}}
        vecs = fetch_horizons_vectors(cfg['naifId'], cfg['center'], jds)
        el = fetch_horizons_elements(cfg['naifId'], cfg['center'], 2451545.0)
        fixture = {
            'source': f"JPL Horizons, target {cfg['naifId']}, center {cfg['center']}, geometric J2000 FRAME vectors, KM-S, retrieved 2026-11-29",
            'url': 'https://ssd.jpl.nasa.gov/api/horizons.api',
            'timeConvention': 'Reference states use TDB; tests use the same Julian number as approximate UTC, consistent with the visual model.',
            'j2000BodyEquatorElements': el,
            'samples': [
                {'date': iso, 'julianDateTDB': jd, 'positionJ2000EquatorialKm': vec}
                for (iso, jd), vec in zip(ORBIT_EPOCHS, vecs)
            ],
        }
        fpath = FIXTURES / moon / 'orbit-reference.json'
        fpath.parent.mkdir(parents=True, exist_ok=True)
        fpath.write_text(json.dumps(fixture, indent=2) + '\n')
        entry['orbitFixture'] = str(fpath.relative_to(ROOT))
        entry['j2000BodyEquatorElements'] = el
        print(f'{moon:8s}: Horizons a={el["aKm"]:.1f} km, e={el["e"]:.5f}, i_eq={el["iDeg"]:.3f} deg, P={el["periodDays"]:.5f} d', flush=True)

        files = {
            cfg['mosaicFile']: cfg['mosaicUrl'],
            'nomenclature.zip': f"{nom_base}/{cfg['nomPrefix']}_nomenclature_center_pts.zip",
            'nomenclature-geoms.zip': f"{nom_base}/{cfg['nomPrefix']}_nomenclature_geometries_internal.zip",
        }
        for name, url in files.items():
            path = sdir / name
            download(url, path)
            entry['files'][name] = {'url': url, 'bytes': path.stat().st_size, 'sha256': sha(path)}
        manifest[moon] = entry

    out_path = CACHE / 'ice-giant-moons-sources.json'
    out_path.write_text(json.dumps(manifest, indent=2) + '\n')
    print(f'Wrote {out_path.relative_to(ROOT)}', flush=True)


if __name__ == '__main__':
    main()
