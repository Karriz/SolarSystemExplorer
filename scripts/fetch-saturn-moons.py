#!/usr/bin/env python3
"""Fetch official USGS Cassini mosaics, USGS/IAU nomenclature, NASA PIA color maps,
and JPL Horizons reference orbits for Mimas, Tethys, Dione, Rhea, and Iapetus."""
import hashlib
import json
import re
import shutil
import urllib.parse
import urllib.request
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / '.terrain-cache'
FIXTURES = ROOT / 'tests/fixtures'

MOONS = {
    'mimas': {
        'naifId': 601,
        'mosaicFile': 'mosaic.zip',
        'mosaicUrl': 'https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/Mimas/Cassini_DLR_Mimas.zip',
        'colorUrl': 'https://assets.science.nasa.gov/content/dam/science/psd/photojournal/pia/pia18/pia18437/PIA18437.jpg',
        'nomPrefix': 'MIMAS',
    },
    'tethys': {
        'naifId': 603,
        'mosaicFile': 'mosaic.tif',
        'mosaicUrl': 'https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/Tethys_Cassini_mosaic_global_293m.tif',
        'colorUrl': 'https://assets.science.nasa.gov/content/dam/science/psd/photojournal/pia/pia18/pia18439/PIA18439.jpg',
        'nomPrefix': 'TETHYS',
    },
    'dione': {
        'naifId': 604,
        'mosaicFile': 'mosaic.tif',
        'mosaicUrl': 'https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/Dione_Cassini_Voyager_mosaic_global_154m.tif',
        'colorUrl': 'https://assets.science.nasa.gov/content/dam/science/psd/photojournal/pia/pia18/pia18434/PIA18434.jpg',
        'nomPrefix': 'DIONE',
    },
    'rhea': {
        'naifId': 605,
        'mosaicFile': 'mosaic.tif',
        'mosaicUrl': 'https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/Rhea_Cassini_Voyager_mosaic_global_417m.tif',
        'colorUrl': 'https://assets.science.nasa.gov/content/dam/science/psd/photojournal/pia/pia18/pia18438/PIA18438.jpg',
        'nomPrefix': 'RHEA',
    },
    'iapetus': {
        'naifId': 608,
        'mosaicFile': 'mosaic.tif',
        'mosaicUrl': 'https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/Iapetus_Cassini_Voyager_mosaic_global_783m.tif',
        'colorUrl': 'https://assets.science.nasa.gov/content/dam/science/psd/photojournal/pia/pia18/pia18436/PIA18436.jpg',
        'nomPrefix': 'IAPETUS',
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
    req = urllib.request.Request(url, headers={'User-Agent': 'SolarSystemExplorer/1.0'})
    with urllib.request.urlopen(req, timeout=180) as response, tmp.open('wb') as out:
        shutil.copyfileobj(response, out)
    tmp.replace(target)
    print(f'  Saved {target.stat().st_size} B', flush=True)


def fetch_horizons_vectors(naif_id, jds):
    params = {
        'format': 'json',
        'COMMAND': f"'{naif_id}'",
        'OBJ_DATA': "'NO'",
        'MAKE_EPHEM': "'YES'",
        'EPHEM_TYPE': "'VECTORS'",
        'CENTER': "'500@699'",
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
    if len(rows) != len(jds):
        raise RuntimeError(f'Expected {len(jds)} rows for {naif_id}, got {len(rows)}')
    return rows


def fetch_horizons_elements(naif_id, jd=2451545.0, ref_plane='ECLIPTIC'):
    params = {
        'format': 'json',
        'COMMAND': f"'{naif_id}'",
        'OBJ_DATA': "'NO'",
        'MAKE_EPHEM': "'YES'",
        'EPHEM_TYPE': "'ELEMENTS'",
        'CENTER': "'500@699'",
        'REF_PLANE': f"'{ref_plane}'",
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
    line = m.group(1).strip().splitlines()[0]
    parts = [p.strip() for p in line.split(',')]
    # JDTDB, Calendar, EC, QR, IN, OM, W, Tp, N, MA, TA, A, AD, PR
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
    for moon, cfg in MOONS.items():
        sdir = CACHE / moon / 'sources'
        sdir.mkdir(parents=True, exist_ok=True)
        nom_base = 'https://asc-planetarynames-data.s3.us-west-2.amazonaws.com'
        files = {
            cfg['mosaicFile']: cfg['mosaicUrl'],
            'color.jpg': cfg['colorUrl'],
            'nomenclature.zip': f"{nom_base}/{cfg['nomPrefix']}_nomenclature_center_pts.zip",
            'nomenclature-geoms.zip': f"{nom_base}/{cfg['nomPrefix']}_nomenclature_geometries_internal.zip",
        }
        entry = {'naifId': cfg['naifId'], 'files': {}}
        for name, url in files.items():
            path = sdir / name
            download(url, path)
            entry['files'][name] = {
                'url': url,
                'bytes': path.stat().st_size,
                'sha256': sha(path),
            }
        # Inspect Mimas mosaic zip contents
        if cfg['mosaicFile'].endswith('.zip'):
            with zipfile.ZipFile(sdir / cfg['mosaicFile']) as zf:
                entry['zipContents'] = [
                    {'name': info.filename, 'bytes': info.file_size}
                    for info in zf.infolist()
                ]
        # Fetch JPL Horizons reference vectors & J2000 elements
        jds = [jd for _, jd in ORBIT_EPOCHS]
        vecs = fetch_horizons_vectors(cfg['naifId'], jds)
        el_ecl = fetch_horizons_elements(cfg['naifId'], 2451545.0, 'ECLIPTIC')
        el_eq = fetch_horizons_elements(cfg['naifId'], 2451545.0, 'BODY EQUATOR')
        fixture = {
            'source': f"JPL Horizons, target {cfg['naifId']}, center 500@699, geometric J2000 FRAME vectors, KM-S, retrieved 2026-11-29",
            'url': 'https://ssd.jpl.nasa.gov/api/horizons.api',
            'timeConvention': 'Reference states use TDB; tests use the same Julian number as approximate UTC, consistent with the visual model.',
            'j2000EclipticElements': el_ecl,
            'j2000BodyEquatorElements': el_eq,
            'samples': [
                {
                    'date': iso,
                    'julianDateTDB': jd,
                    'positionJ2000EquatorialKm': vec,
                }
                for (iso, jd), vec in zip(ORBIT_EPOCHS, vecs)
            ],
        }
        fpath = FIXTURES / moon / 'orbit-reference.json'
        fpath.parent.mkdir(parents=True, exist_ok=True)
        fpath.write_text(json.dumps(fixture, indent=2) + '\n')
        entry['orbitFixture'] = str(fpath.relative_to(ROOT))
        entry['j2000EclipticElements'] = el_ecl
        entry['j2000BodyEquatorElements'] = el_eq
        manifest[moon] = entry
        print(f'{moon}: Horizons a={el_eq["aKm"]:.1f} km, e={el_eq["e"]:.5f}, i_eq={el_eq["iDeg"]:.3f} deg, P={el_eq["periodDays"]:.6f} d', flush=True)

    out_path = CACHE / 'saturn-moons-sources.json'
    out_path.write_text(json.dumps(manifest, indent=2) + '\n')
    print(f'Wrote {out_path.relative_to(ROOT)}', flush=True)


if __name__ == '__main__':
    main()
