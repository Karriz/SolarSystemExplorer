#!/usr/bin/env python3
"""Fetch official NASA PDS spacecraft 3D shape models (via CelestiaContent PDS archive mirror),
Phoebe's Cassini ISS global mosaic (PDS Ring-Moon Systems Node COISS_3001),
JPL Horizons planetocentric reference orbits for the 7 curated irregular moons,
and JPL SSD planetary satellite orbital/physical tables for the searchable minor moons catalog."""
import hashlib
import json
import re
import shutil
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / '.terrain-cache/irregular-moons'
MINOR_CACHE = ROOT / '.terrain-cache/minor-moons'
FIXTURES = ROOT / 'tests/fixtures'

UA = {'User-Agent': 'SolarSystemExplorer/1.0 (scientific planetary visualization)'}

MOONS = {
    'amalthea': {
        'naifId': 505,
        'parent': 'jupiter',
        'center': '500@599',
        'files': {
            'shape.cmod': 'https://raw.githubusercontent.com/CelestiaProject/CelestiaContent/master/models/amalthea.cmod',
        },
    },
    'thebe': {
        'naifId': 514,
        'parent': 'jupiter',
        'center': '500@599',
        'files': {
            'shape.cmod': 'https://raw.githubusercontent.com/CelestiaProject/CelestiaContent/master/models/thebe.cmod',
        },
    },
    'phoebe': {
        'naifId': 609,
        'parent': 'saturn',
        'center': '500@699',
        'files': {
            'shape.cmod': 'https://raw.githubusercontent.com/CelestiaProject/CelestiaContent/master/models/phoebe.cmod',
            'mosaic.img': 'https://pds-rings.seti.org/holdings/volumes/COISS_3xxx/COISS_3001/data/images/SP_1M_0_0_SIMP.IMG',
        },
    },
    'hyperion': {
        'naifId': 607,
        'parent': 'saturn',
        'center': '500@699',
        'files': {
            'shape.cmod': 'https://raw.githubusercontent.com/CelestiaProject/CelestiaContent/master/models/hyperion.cmod',
        },
    },
    'janus': {
        'naifId': 610,
        'parent': 'saturn',
        'center': '500@699',
        'files': {
            'shape.cmod': 'https://raw.githubusercontent.com/CelestiaProject/CelestiaContent/master/models/janus.cmod',
        },
    },
    'epimetheus': {
        'naifId': 611,
        'parent': 'saturn',
        'center': '500@699',
        'files': {
            'shape.cmod': 'https://raw.githubusercontent.com/CelestiaProject/CelestiaContent/master/models/epimetheus.cmod',
        },
    },
    'proteus': {
        'naifId': 808,
        'parent': 'neptune',
        'center': '500@899',
        'files': {
            'shape.cmod': 'https://raw.githubusercontent.com/CelestiaProject/CelestiaContent/master/models/proteus.cmod',
        },
    },
}

# Epochs spanning 1990-2045 for orbit fitting & regression tests
VECTOR_EPOCHS = [
    ('1990-01-01T12:00:00Z', 2447893.0),
    ('2000-01-01T12:00:00Z', 2451545.0),
    ('2010-01-01T12:00:00Z', 2455198.0),
    ('2020-01-01T12:00:00Z', 2458850.0),
    ('2026-11-15T12:00:00Z', 2461360.0),
    ('2040-01-01T12:00:00Z', 2466155.0),
]

# Also sample a dense 30-day arc around J2000 + 2026 for high-precision short-period fitting
EXTRA_SAMPLES_DAYS = [0.0, 0.2, 0.5, 1.0, 2.5, 5.0, 11.0, 25.0, 60.0, 140.0, 270.0]


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open('rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def download(url: str, target: Path):
    target.parent.mkdir(parents=True, exist_ok=True)
    if target.exists() and target.stat().st_size > 0:
        print(f'Cached {target.relative_to(ROOT)} ({target.stat().st_size} B)', flush=True)
        return
    print(f'Downloading {url} -> {target.relative_to(ROOT)}', flush=True)
    tmp = target.with_suffix(target.suffix + '.download')
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=120) as resp, tmp.open('wb') as out:
        shutil.copyfileobj(resp, out)
    tmp.replace(target)
    print(f'  Saved {target.stat().st_size} B', flush=True)


def fetch_horizons_vectors(naif_id: int, center: str, jds: list[float]) -> list[list[float]]:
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
        'TLIST': ','.join(f"'{jd:.4f}'" for jd in jds),
    }
    url = 'https://ssd.jpl.nasa.gov/api/horizons.api?' + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers=UA)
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


def main():
    CACHE.mkdir(parents=True, exist_ok=True)
    MINOR_CACHE.mkdir(parents=True, exist_ok=True)
    FIXTURES.mkdir(parents=True, exist_ok=True)

    # 1. Download shapes and Phoebe mosaic
    manifest = {}
    for moon_id, cfg in MOONS.items():
        m_dir = CACHE / moon_id
        manifest[moon_id] = {'naifId': cfg['naifId'], 'parent': cfg['parent'], 'files': {}}
        for fname, url in cfg['files'].items():
            dst = m_dir / fname
            download(url, dst)
            manifest[moon_id]['files'][fname] = {
                'url': url,
                'bytes': dst.stat().st_size,
                'sha256': sha256(dst),
            }
    (CACHE / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n')

    # 2. Download JPL SSD satellite tables (for Step 3 minor moons catalog + mean elements reference)
    download('https://ssd.jpl.nasa.gov/sats/elem/', MINOR_CACHE / 'sats_elem.html')
    download('https://ssd.jpl.nasa.gov/sats/phys_par/', MINOR_CACHE / 'sats_phys_par.html')

    # 3. Fetch JPL Horizons planetocentric ICRF vectors for the 7 curated moons
    fixture_path = FIXTURES / 'irregular-moons-horizons.json'
    base_jds = [jd for _, jd in VECTOR_EPOCHS]
    fit_jds = sorted(set(
        base_jds
        + [2451545.0 + d for d in EXTRA_SAMPLES_DAYS]
        + [2461360.0 + d for d in EXTRA_SAMPLES_DAYS]
    ))
    fixture = {
        'source': 'NASA/JPL Horizons API (planetocentric ICRF vectors in km)',
        'epochs': [{'iso': iso, 'jd': jd} for iso, jd in VECTOR_EPOCHS],
        'fitJds': fit_jds,
        'moons': {},
    }
    for moon_id, cfg in MOONS.items():
        print(f'Fetching Horizons ICRF vectors for {moon_id} ({cfg["naifId"]} @ {cfg["center"]})...', flush=True)
        vecs = fetch_horizons_vectors(cfg['naifId'], cfg['center'], fit_jds)
        by_jd = {f'{jd:.4f}': v for jd, v in zip(fit_jds, vecs)}
        fixture['moons'][moon_id] = {
            'naifId': cfg['naifId'],
            'parent': cfg['parent'],
            'vectorsKm': {iso: by_jd[f'{jd:.4f}'] for iso, jd in VECTOR_EPOCHS},
            'fitVectorsKm': [[jd, v[0], v[1], v[2]] for jd, v in zip(fit_jds, vecs)],
        }
    fixture_path.write_text(json.dumps(fixture, indent=2) + '\n')
    print(f'Wrote {fixture_path.relative_to(ROOT)}', flush=True)


if __name__ == '__main__':
    main()
