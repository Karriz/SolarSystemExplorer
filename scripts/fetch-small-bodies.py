#!/usr/bin/env python3
"""Fetch official open-access irregular 3D shape models (NASA NAIF, UMD PDS SBN,
JAXA DARTS, USGS Astropedia, DAMIT) and frozen JPL Horizons orbit fixtures for
Stage 2 irregular moons and asteroids."""
import argparse
import hashlib
import json
import math
from pathlib import Path
import re
import urllib.parse
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / '.terrain-cache/small-bodies'
FIXTURES = ROOT / 'tests/fixtures'

BODIES = {
    'phobos': {
        'kind': 'satellite',
        'horizonsCommand': '401',
        'horizonsCenter': '500@499',
        'files': {
            'shape.obj': 'https://naif.jpl.nasa.gov/pub/naif/MEX/kernels/dsk/PHOBOS_K137_DLR_V01.OBJ',
            'mosaic.tif': 'https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/Phobos_ME_SRC_Mosaic_Global_16ppd.tif',
        },
    },
    'deimos': {
        'kind': 'satellite',
        'horizonsCommand': '402',
        'horizonsCenter': '500@499',
        'files': {
            'shape.obj': 'https://naif.jpl.nasa.gov/pub/naif/MEX/kernels/dsk/DEIMOS_K005_THO_V02.OBJ',
        },
    },
    'eros': {
        'kind': 'heliocentric',
        'horizonsCommand': '433;',
        'files': {
            'shape.bds': 'https://naif.jpl.nasa.gov/pub/naif/generic_kernels/dsk/asteroids/eros/near-a-msi-5-erosshape-v1_0_64q.bds',
        },
    },
    'itokawa': {
        'kind': 'heliocentric',
        'horizonsCommand': '25143;',
        'files': {
            'shape.tab': 'https://data.darts.isas.jaxa.jp/pub/pds3/hay-a-amica-5-itokawashape-v1.0/data/vertex/ver64q.tab',
        },
    },
    'bennu': {
        'kind': 'heliocentric',
        'horizonsCommand': '101955;',
        'files': {
            'shape.bds': 'https://naif.jpl.nasa.gov/pub/naif/ORX/kernels/dsk/bennu_g_06370mm_alt_obj_0000n00000_v021.bds',
        },
    },
    'ryugu': {
        'kind': 'heliocentric',
        'horizonsCommand': '162173;',
        'files': {
            'shape.obj': 'https://data.darts.isas.jaxa.jp/pub/hayabusa2/paper/Watanabe_2019/SHAPE_SFM_49k_v20180804.obj',
        },
    },
    'didymos': {
        'kind': 'heliocentric',
        'horizonsCommand': '65803;',
        'files': {
            'shape.obj': 'https://pds-smallbodies.astro.umd.edu/holdings/pds4-dart_shapemodel:data_derived_didymos_model_v003-v1.0/didymos_g_9309mm_spc_obj_0000n00000_v003.obj',
        },
    },
    'dimorphos': {
        'kind': 'binary-moon',
        'parent': 'didymos',
        'files': {
            'shape.obj': 'https://pds-smallbodies.astro.umd.edu/holdings/pds4-dart_shapemodel:data_derived_dimorphos_model_v004-v1.0/dimorphos_g_1940mm_spc_obj_0000n00000_v004.obj',
        },
    },
    'lutetia': {
        'kind': 'heliocentric',
        'horizonsCommand': '21;',
        'files': {
            'shape.wrl': 'https://pds-smallbodies.astro.umd.edu/holdings/ro-a-osinac_osiwac-5-lutetia-shape-v1.0/data/lutetia_048k_cart.wrl',
        },
    },
    'steins': {
        'kind': 'heliocentric',
        'horizonsCommand': '2867;',
        'files': {
            'shape.wrl': 'https://pds-smallbodies.astro.umd.edu/holdings/ro-a-osinac_osiwac-5-steins-shape-v1.0/data/steins_cart.wrl',
        },
    },
    'arrokoth': {
        'kind': 'heliocentric',
        'horizonsCommand': '486958;',
        'files': {
            'shape.obj': 'https://pds-smallbodies.astro.umd.edu/holdings/pds4-nh_derived:arrokoth_shapemodel_porter2024-v1.0/arrokoth_porter_2024_v01.obj',
        },
    },
    'apophis': {
        'kind': 'heliocentric',
        'horizonsCommand': '99942;',
        'files': {
            'shape.bds': 'https://naif.jpl.nasa.gov/pub/naif/ORX/kernels/dsk/apophis_g_25000mm_rad_obj_0000n00000_v001.bds',
        },
    },
    'pallas': {
        'kind': 'heliocentric',
        'horizonsCommand': '2;',
        'files': {
            'shape.txt': 'https://astro.troja.mff.cuni.cz/projects/damit/stored_files/open/51211/shape.txt',
            'spin.txt': 'https://astro.troja.mff.cuni.cz/projects/damit/stored_files/open/51209/IAUspin',
        },
    },
    'juno': {
        'kind': 'heliocentric',
        'horizonsCommand': '3;',
        'files': {
            'shape.txt': 'https://astro.troja.mff.cuni.cz/projects/damit/stored_files/open/25/shape.txt',
            'spin.txt': 'https://astro.troja.mff.cuni.cz/projects/damit/stored_files/open/23/IAUspin.txt',
        },
    },
    'hygiea': {
        'kind': 'heliocentric',
        'horizonsCommand': '10;',
        'files': {
            'shape.txt': 'https://astro.troja.mff.cuni.cz/projects/damit/stored_files/open/50790/shape.txt',
            'spin.txt': 'https://astro.troja.mff.cuni.cz/projects/damit/stored_files/open/50787/IAUspin',
        },
    },
    'psyche': {
        'kind': 'heliocentric',
        'horizonsCommand': '16;',
        'files': {
            'shape.txt': 'https://astro.troja.mff.cuni.cz/projects/damit/stored_files/open/108/shape.txt',
            'spin.txt': 'https://astro.troja.mff.cuni.cz/projects/damit/stored_files/open/106/IAUspin.txt',
        },
    },
    'kleopatra': {
        'kind': 'heliocentric',
        'horizonsCommand': '216;',
        'files': {
            'shape.txt': 'https://astro.troja.mff.cuni.cz/projects/damit/stored_files/open/6120/shape.txt',
            'spin.txt': 'https://astro.troja.mff.cuni.cz/projects/damit/stored_files/open/6118/IAUspin.txt',
        },
    },
}

# Epochs for frozen JPL Horizons orbit verification:
# Satellites & main-belt/KBO span 1900-2049; NEAs use 2000-2035 (around J2000 & current epoch,
# before close planetary encounters change osculating elements).
SAT_EPOCHS = ['1900-01-01 12:00', '2000-01-01 12:00', '2026-11-15 12:00', '2049-12-31 12:00']
HELIO_EPOCHS = ['2000-01-01 12:00', '2015-06-01 12:00', '2026-11-15 12:00', '2029-04-13 21:46']


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open('rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def download(url: str, dest: Path) -> dict:
    dest.parent.mkdir(parents=True, exist_ok=True)
    if not dest.exists() or dest.stat().st_size == 0:
        print(f'  GET {url} -> {dest.name}', flush=True)
        req = urllib.request.Request(url, headers={'User-Agent': 'SolarSystemExplorer-Fetch/1.0'})
        with urllib.request.urlopen(req, timeout=60) as r:
            tmp = dest.with_suffix(dest.suffix + '.part')
            with tmp.open('wb') as out:
                while True:
                    buf = r.read(1 << 18)
                    if not buf:
                        break
                    out.write(buf)
            tmp.replace(dest)
    return {'url': url, 'bytes': dest.stat().st_size, 'sha256': sha256(dest)}


def horizons_query(params: dict) -> str:
    q = urllib.parse.urlencode(params)
    url = f'https://ssd.jpl.nasa.gov/api/horizons.api?{q}'
    req = urllib.request.Request(url, headers={'User-Agent': 'SolarSystemExplorer-Fetch/1.0'})
    with urllib.request.urlopen(req, timeout=30) as r:
        data = json.loads(r.read().decode('utf-8'))
    if 'result' not in data:
        raise RuntimeError(f'Horizons error: {data}')
    return data['result']


def parse_vectors(text: str) -> list[dict]:
    m = re.search(r'\$\$SOE(.*?)\$\$EOE', text, re.S)
    if not m:
        raise RuntimeError(f'No $$SOE/$$EOE in Horizons output:\n{text[:600]}')
    out = []
    for line in m.group(1).strip().splitlines():
        parts = [p.strip() for p in line.split(',')]
        if len(parts) < 5:
            continue
        jd = float(parts[0])
        cal = parts[1].replace('A.D.', '').strip()
        # Convert '2000-Jan-01 12:00:00.0000' -> ISO
        import datetime as dt
        d = dt.datetime.strptime(cal[:20], '%Y-%b-%d %H:%M:%S').replace(tzinfo=dt.timezone.utc)
        out.append({
            'date': d.isoformat(),
            'julianDateTDB': jd,
            'vec': [float(parts[2]), float(parts[3]), float(parts[4])],
        })
    return out


def parse_elements(text: str) -> dict:
    m = re.search(r'\$\$SOE(.*?)\$\$EOE', text, re.S)
    if not m:
        raise RuntimeError(f'No elements in Horizons output:\n{text[:600]}')
    line = m.group(1).strip().splitlines()[0]
    parts = [p.strip() for p in line.split(',')]
    # CSV_FORMAT=YES columns: JDTDB, Calendar, EC, QR, IN, OM, W, Tp, N, MA, TA, A, AD, PR
    return {
        'epochJd': float(parts[0]),
        'e': float(parts[2]),
        'q': float(parts[3]),
        'i': float(parts[4]),
        'om': float(parts[5]),
        'w': float(parts[6]),
        'n': float(parts[8]),
        'ma': float(parts[9]),
        'a': float(parts[11]),
        'periodDays': float(parts[13]),
    }


def fetch_orbit_fixture(body_id: str, cfg: dict) -> dict | None:
    if cfg['kind'] == 'binary-moon':
        return None
    fdir = FIXTURES / body_id
    fdir.mkdir(parents=True, exist_ok=True)
    fpath = fdir / 'orbit-reference.json'
    cmd = f"'{cfg['horizonsCommand']}'"
    is_sat = cfg['kind'] == 'satellite'
    center = f"'{cfg['horizonsCenter']}'" if is_sat else "'500@10'"
    ref_plane = "'FRAME'" if is_sat else "'ECLIPTIC'"
    out_units = "'KM-S'" if is_sat else "'AU-D'"
    epochs = SAT_EPOCHS if is_sat else HELIO_EPOCHS
    # Format TLIST as single-quoted comma-separated JDs
    import datetime as dt
    jds = []
    for e in epochs:
        d = dt.datetime.strptime(e, '%Y-%m-%d %H:%M').replace(tzinfo=dt.timezone.utc)
        jds.append(f'{d.timestamp() / 86400.0 + 2440587.5:.6f}')
    tlist = ' '.join(jds)

    vec_text = horizons_query({
        'format': 'json',
        'COMMAND': cmd,
        'OBJ_DATA': 'NO',
        'MAKE_EPHEM': 'YES',
        'EPHEM_TYPE': 'VECTORS',
        'CENTER': center,
        'REF_PLANE': ref_plane,
        'REF_SYSTEM': 'ICRF',
        'OUT_UNITS': out_units,
        'VEC_TABLE': '1',
        'CSV_FORMAT': 'YES',
        'TLIST': tlist,
    })
    vecs = parse_vectors(vec_text)

    # Fetch osculating elements at 2026-11-15 12:00 (current epoch) for NEAs/asteroids, or J2000 for satellites
    el_epoch = '2451545.0' if is_sat else '2461360.0'
    el_plane = "'BODY EQUATOR'" if is_sat else "'ECLIPTIC'"
    el_text = horizons_query({
        'format': 'json',
        'COMMAND': cmd,
        'OBJ_DATA': 'NO',
        'MAKE_EPHEM': 'YES',
        'EPHEM_TYPE': 'ELEMENTS',
        'CENTER': center,
        'REF_PLANE': el_plane,
        'REF_SYSTEM': 'ICRF',
        'OUT_UNITS': out_units,
        'CSV_FORMAT': 'YES',
        'TLIST': el_epoch,
    })
    elements = parse_elements(el_text)

    key_name = 'positionJ2000EquatorialKm' if is_sat else 'positionJ2000EclipticAu'
    fixture = {
        'source': 'JPL Horizons API',
        'url': 'https://ssd.jpl.nasa.gov/api/horizons.api',
        'timeConvention': 'TDB',
        'osculatingElements': elements,
        'samples': [
            {'date': v['date'], 'julianDateTDB': v['julianDateTDB'], key_name: v['vec']}
            for v in vecs
        ],
    }
    fpath.write_text(json.dumps(fixture, indent=2) + '\n')
    print(f'  Horizons fixture saved: {fpath.relative_to(ROOT)} (a={elements["a"]:.5f}, e={elements["e"]:.4f}, i={elements["i"]:.2f})', flush=True)
    return elements


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--bodies', nargs='+', choices=list(BODIES), default=list(BODIES))
    args = parser.parse_args()

    CACHE.mkdir(parents=True, exist_ok=True)
    manifest_path = CACHE / 'sources.json'
    manifest = json.loads(manifest_path.read_text()) if manifest_path.exists() else {}

    for body_id in args.bodies:
        cfg = BODIES[body_id]
        print(f'[{body_id}] Fetching shape & orbit references...', flush=True)
        bdir = CACHE / body_id
        files_meta = {}
        for fname, url in cfg['files'].items():
            files_meta[fname] = download(url, bdir / fname)
        elements = fetch_orbit_fixture(body_id, cfg)
        manifest[body_id] = {
            'kind': cfg['kind'],
            'files': files_meta,
            'osculatingElements': elements,
        }
        manifest_path.write_text(json.dumps(manifest, indent=2) + '\n')
    print(f'Done! Cached {len(args.bodies)} Stage 2 bodies in {CACHE.relative_to(ROOT)}', flush=True)


if __name__ == '__main__':
    main()
