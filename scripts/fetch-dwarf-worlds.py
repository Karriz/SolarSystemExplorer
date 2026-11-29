#!/usr/bin/env python3
"""Fetch official Dawn (Ceres, Vesta) and New Horizons (Pluto, Charon) global
measured DEM GeoTIFFs, mosaics, color references, IAU/USGS nomenclature, and
JPL Horizons reference orbits."""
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

WORLDS = {
    'ceres': {
        'horizonsCmd': '1;',
        'center': '500@10',
        'refPlane': 'ECLIPTIC',
        'outUnits': 'AU-D',
        'files': {
            'dem.tif': 'https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/Ceres_Dawn_FC_HAMO_DTM_DLR_Global_60ppd_Oct2016.tif',
            'mosaic.tif': 'https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/Ceres_Dawn_FC_DLR_global_20ppd_Oct2015.tif',
            'nomenclature.zip': 'https://asc-planetarynames-data.s3.us-west-2.amazonaws.com/CERES_nomenclature_center_pts.zip',
        },
    },
    'vesta': {
        'horizonsCmd': '4;',
        'center': '500@10',
        'refPlane': 'ECLIPTIC',
        'outUnits': 'AU-D',
        'files': {
            'dem.tif': 'https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/Vesta_Dawn_HAMO_DTM_DLR_Global_48ppd.tif',
            'mosaic.tif': 'https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/Vesta_Dawn_FC_HAMO_Mosaic_Global_74ppd.tif',
            'nomenclature.zip': 'https://asc-planetarynames-data.s3.us-west-2.amazonaws.com/VESTA_nomenclature_center_pts.zip',
        },
    },
    'pluto': {
        'horizonsCmd': '999',
        'center': '500@10',
        'refPlane': 'ECLIPTIC',
        'outUnits': 'AU-D',
        'files': {
            'dem.tif': 'https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/Pluto_NewHorizons_Global_DEM_300m_Jul2017_16bit.tif',
            'mosaic.tif': 'https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/Pluto_NewHorizons_Global_Mosaic_300m_Jul2017_8bit.tif',
            'color.jpg': 'https://assets.science.nasa.gov/content/dam/science/psd/photojournal/pia/pia11/pia11707/PIA11707.jpg',
            'color2.jpg': 'https://assets.science.nasa.gov/content/dam/science/psd/photojournal/pia/pia20/pia20201/PIA20201.jpg',
            'nomenclature.zip': 'https://asc-planetarynames-data.s3.us-west-2.amazonaws.com/PLUTO_nomenclature_center_pts.zip',
        },
    },
    'charon': {
        'horizonsCmd': '901',
        'center': '500@999',
        'refPlane': 'FRAME',
        'outUnits': 'KM-S',
        'files': {
            'dem.tif': 'https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/Charon_NewHorizons_Global_DEM_300m_Jul2017_16bit.tif',
            'mosaic.tif': 'https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/Charon_NewHorizons_Global_Mosaic_300m_Jul2017_8bit.tif',
            'color.jpg': 'https://assets.science.nasa.gov/content/dam/science/psd/photojournal/pia/pia20/pia20200/PIA20200.jpg',
            'nomenclature.zip': 'https://asc-planetarynames-data.s3.us-west-2.amazonaws.com/CHARON_nomenclature_center_pts.zip',
        },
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
    with urllib.request.urlopen(req, timeout=300) as response, tmp.open('wb') as out:
        shutil.copyfileobj(response, out)
    tmp.replace(target)
    print(f'  Saved {target.stat().st_size} B', flush=True)


def fetch_horizons_vectors(cmd, center, ref_plane, out_units, jds):
    params = {
        'format': 'json',
        'COMMAND': f"'{cmd}'",
        'OBJ_DATA': "'NO'",
        'MAKE_EPHEM': "'YES'",
        'EPHEM_TYPE': "'VECTORS'",
        'CENTER': f"'{center}'",
        'REF_PLANE': f"'{ref_plane}'",
        'REF_SYSTEM': "'ICRF'",
        'OUT_UNITS': f"'{out_units}'",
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
        raise RuntimeError(f'No $$SOE block for {cmd}: {text[:500]}')
    rows = []
    for line in m.group(1).strip().splitlines():
        parts = [p.strip() for p in line.split(',')]
        rows.append([float(parts[2]), float(parts[3]), float(parts[4])])
    return rows


def fetch_horizons_elements(cmd, center, ref_plane, out_units, jd=2451545.0):
    params = {
        'format': 'json',
        'COMMAND': f"'{cmd}'",
        'OBJ_DATA': "'NO'",
        'MAKE_EPHEM': "'YES'",
        'EPHEM_TYPE': "'ELEMENTS'",
        'CENTER': f"'{center}'",
        'REF_PLANE': f"'{ref_plane}'",
        'REF_SYSTEM': "'ICRF'",
        'OUT_UNITS': f"'{out_units}'",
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
        raise RuntimeError(f'No $$SOE elements block for {cmd}: {text[:500]}')
    parts = [p.strip() for p in m.group(1).strip().splitlines()[0].split(',')]
    # JDTDB, Calendar, EC, QR, IN, OM, W, Tp, N, MA, TA, A, AD, PR
    is_au = out_units == 'AU-D'
    return {
        'e': float(parts[2]),
        'q': float(parts[3]),
        'iDeg': float(parts[4]),
        'omegaNodeDeg': float(parts[5]),
        'argPeriDeg': float(parts[6]),
        'meanMotionDegPerDay': float(parts[8]) if is_au else float(parts[8]) * 86400.0,
        'meanAnomalyDeg': float(parts[9]),
        'a': float(parts[11]),
        'periodDays': float(parts[13]) if is_au else float(parts[13]) / 86400.0,
    }


def main():
    manifest = {}
    jds = [jd for _, jd in ORBIT_EPOCHS]
    for world, cfg in WORLDS.items():
        sdir = CACHE / world / 'sources'
        sdir.mkdir(parents=True, exist_ok=True)
        entry = {'horizonsCmd': cfg['horizonsCmd'], 'files': {}}
        # Fetch JPL Horizons orbits FIRST so they're immediately available
        vecs = fetch_horizons_vectors(cfg['horizonsCmd'], cfg['center'], cfg['refPlane'], cfg['outUnits'], jds)
        el_plane = 'BODY EQUATOR' if world == 'charon' else 'ECLIPTIC'
        el = fetch_horizons_elements(cfg['horizonsCmd'], cfg['center'], el_plane, cfg['outUnits'], 2451545.0)
        pos_key = 'positionJ2000EquatorialKm' if world == 'charon' else 'positionJ2000EclipticAu'
        fixture = {
            'source': f"JPL Horizons, target {cfg['horizonsCmd']}, center {cfg['center']}, {cfg['refPlane']} vectors, {cfg['outUnits']}, retrieved 2026-11-29",
            'url': 'https://ssd.jpl.nasa.gov/api/horizons.api',
            'timeConvention': 'Reference states use TDB; tests use the same Julian number as approximate UTC, consistent with the visual model.',
            'j2000Elements': el,
            'samples': [
                {'date': iso, 'julianDateTDB': jd, pos_key: vec}
                for (iso, jd), vec in zip(ORBIT_EPOCHS, vecs)
            ],
        }
        fpath = FIXTURES / world / 'orbit-reference.json'
        fpath.parent.mkdir(parents=True, exist_ok=True)
        fpath.write_text(json.dumps(fixture, indent=2) + '\n')
        entry['orbitFixture'] = str(fpath.relative_to(ROOT))
        entry['j2000Elements'] = el
        print(f'{world}: Horizons a={el["a"]:.6f}, e={el["e"]:.6f}, i={el["iDeg"]:.3f} deg, P={el["periodDays"]:.3f} d', flush=True)

        for fname, url in cfg['files'].items():
            path = sdir / fname
            download(url, path)
            entry['files'][fname] = {
                'url': url,
                'bytes': path.stat().st_size,
                'sha256': sha(path),
            }
        manifest[world] = entry

    out_path = CACHE / 'dwarf-worlds-sources.json'
    out_path.write_text(json.dumps(manifest, indent=2) + '\n')
    print(f'Wrote {out_path.relative_to(ROOT)}', flush=True)


if __name__ == '__main__':
    main()
