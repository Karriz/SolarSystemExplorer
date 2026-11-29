#!/usr/bin/env python3
"""Fetch official spacecraft comet shape models (Rosetta 67P, Deep Impact 9P/Tempel 1,
EPOXI 103P/Hartley 2, Stardust 81P/Wild 2) and exact JPL SBDB osculating elements
plus frozen JPL Horizons verification fixtures for all 11 Stage 4 periodic comets
and confirmed interstellar visitors (1I/'Oumuamua, 2I/Borisov, 3I/ATLAS)."""
import datetime as dt
import hashlib
import json
from pathlib import Path
import re
import urllib.parse
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / '.terrain-cache/comets'
FIXTURES = ROOT / 'tests/fixtures'

COMETS = {
    'churyumov': {
        'sbdb': '67P',
        'horizons': '90000691',  # 67P current apparition or '1000012'
        'epochs': ['2015-08-13 02:00', '2021-11-02 00:00', '2026-11-15 12:00'],
        'files': {
            'shape.obj': 'https://naif.jpl.nasa.gov/pub/naif/ROSETTA/kernels/dsk/ROS_CG_K024_OMSDLAM_N_V1.OBJ',
        },
    },
    'tempel1': {
        'sbdb': '9P',
        'epochs': ['2005-07-04 06:00', '2016-08-02 12:00', '2026-11-15 12:00'],
        'files': {
            'shape.wrl': 'https://pds-smallbodies.astro.umd.edu/holdings/dif-c-hriv_its_mri-5-tempel1-shape-v2.0/data/tempel1_2012_cart.wrl',
        },
    },
    'hartley2': {
        'sbdb': '103P',
        'epochs': ['2010-11-04 14:00', '2023-10-12 12:00', '2026-11-15 12:00'],
        'files': {
            'shape.wrl': 'https://pds-smallbodies.astro.umd.edu/holdings/dif-c-hriv_mri-5-hartley2-shape-v1.0/data/hartley2_2012_cart.wrl',
        },
    },
    'wild2': {
        'sbdb': '81P',
        'epochs': ['2004-01-02 19:00', '2022-12-15 12:00', '2026-11-15 12:00'],
        'files': {
            'shape.tab': 'https://pds-smallbodies.astro.umd.edu/holdings/sdu-c-navcam-5-wild2-shape-model-v2.1/data/wild2_cart_full.tab',
        },
    },
    'borrelly': {
        'sbdb': '19P',
        'epochs': ['2001-09-22 22:00', '2022-02-01 12:00', '2026-11-15 12:00'],
        'files': {},
    },
    'halley': {
        'sbdb': '1P',
        'epochs': ['1986-02-09 12:00', '2026-11-15 12:00'],
        'files': {},
    },
    'encke': {
        'sbdb': '2P',
        'epochs': ['2023-10-22 12:00', '2026-11-15 12:00', '2027-02-09 12:00'],
        'files': {},
    },
    'sw1': {
        'sbdb': '29P',
        'epochs': ['2019-04-15 12:00', '2026-11-15 12:00'],
        'files': {},
    },
    'oumuamua': {
        'sbdb': '1I',
        'epochs': ['2017-09-09 12:00', '2017-10-19 12:00', '2026-11-15 12:00'],
        'files': {},
    },
    'borisov': {
        'sbdb': '2I',
        'epochs': ['2019-12-08 12:00', '2020-01-15 12:00', '2026-11-15 12:00'],
        'files': {},
    },
    'atlas3i': {
        'sbdb': '3I',
        'epochs': ['2025-10-29 12:00', '2025-12-15 12:00', '2026-11-15 12:00'],
        'files': {},
    },
}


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


def fetch_sbdb(sstr: str) -> dict:
    url = 'https://ssd-api.jpl.nasa.gov/sbdb.api?full-prec=true&sstr=' + urllib.parse.quote(sstr)
    req = urllib.request.Request(url, headers={'User-Agent': 'SolarSystemExplorer-Fetch/1.0'})
    with urllib.request.urlopen(req, timeout=30) as r:
        data = json.loads(r.read().decode('utf-8'))
    orb = data['orbit']
    els = {el['name']: float(el['value']) for el in orb['elements'] if el.get('value') is not None}
    return {
        'fullname': data['object']['fullname'],
        'spkid': int(data['object']['spkid']),
        'epochJd': float(orb['epoch']),
        'e': els['e'],
        'q': els['q'],
        'a': els.get('a', els['q'] / (1.0 - els['e'])),
        'i': els['i'],
        'om': els['om'],
        'w': els['w'],
        'ma': els.get('ma', 0.0),
        'tpJd': els['tp'],
    }


def fetch_horizons_vectors(spkid: int, epochs: list[str]) -> list[dict]:
    jds = []
    for e in epochs:
        d = dt.datetime.strptime(e, '%Y-%m-%d %H:%M').replace(tzinfo=dt.timezone.utc)
        jds.append(f'{d.timestamp() / 86400.0 + 2440587.5:.6f}')
    cmd = f"'DES={spkid};'" if spkid == 50788063 else f"'DES={spkid}; CAP'"
    params = urllib.parse.urlencode({
        'format': 'json',
        'COMMAND': cmd,
        'OBJ_DATA': 'NO',
        'MAKE_EPHEM': 'YES',
        'EPHEM_TYPE': 'VECTORS',
        'CENTER': "'500@10'",
        'REF_PLANE': "'ECLIPTIC'",
        'REF_SYSTEM': 'ICRF',
        'OUT_UNITS': "'AU-D'",
        'VEC_TABLE': '1',
        'CSV_FORMAT': 'YES',
        'TLIST': ' '.join(jds),
    })
    url = f'https://ssd.jpl.nasa.gov/api/horizons.api?{params}'
    req = urllib.request.Request(url, headers={'User-Agent': 'SolarSystemExplorer-Fetch/1.0'})
    with urllib.request.urlopen(req, timeout=30) as r:
        res = json.loads(r.read().decode('utf-8'))['result']
    m = re.search(r'\$\$SOE(.*?)\$\$EOE', res, re.S)
    if not m:
        raise RuntimeError(f'Horizons failed for spkid={spkid}:\n{res[:400]}')
    out = []
    for line in m.group(1).strip().splitlines():
        parts = [p.strip() for p in line.split(',')]
        if len(parts) < 5:
            continue
        cal = parts[1].replace('A.D.', '').strip()
        d = dt.datetime.strptime(cal[:20], '%Y-%b-%d %H:%M:%S').replace(tzinfo=dt.timezone.utc)
        out.append({
            'date': d.isoformat(),
            'julianDateTDB': float(parts[0]),
            'positionJ2000EclipticAu': [float(parts[2]), float(parts[3]), float(parts[4])],
        })
    return out


def main() -> None:
    CACHE.mkdir(parents=True, exist_ok=True)
    manifest = {}
    for cid, cfg in COMETS.items():
        print(f'[{cid}] Fetching comet data ({cfg["sbdb"]})...', flush=True)
        cdir = CACHE / cid
        files_meta = {}
        for fname, url in cfg['files'].items():
            files_meta[fname] = download(url, cdir / fname)
        sbdb = fetch_sbdb(cfg['sbdb'])
        samples = []
        try:
            samples = fetch_horizons_vectors(sbdb['spkid'], cfg['epochs'])
        except Exception as err:
            print(f'  Horizons DES={sbdb["spkid"]} fallback notice: {err}', flush=True)
        fdir = FIXTURES / cid
        fdir.mkdir(parents=True, exist_ok=True)
        fixture = {
            'source': 'JPL SBDB & Horizons API',
            'url': 'https://ssd-api.jpl.nasa.gov/sbdb.api',
            'timeConvention': 'TDB',
            'osculatingElements': sbdb,
            'samples': samples,
        }
        (fdir / 'orbit-reference.json').write_text(json.dumps(fixture, indent=2) + '\n')
        print(
            f'  {sbdb["fullname"]}: e={sbdb["e"]:.5f}, q={sbdb["q"]:.4f} AU, i={sbdb["i"]:.2f} deg, '
            f'tp={sbdb["tpJd"]:.3f}, samples={len(samples)}',
            flush=True,
        )
        manifest[cid] = {'files': files_meta, 'osculatingElements': sbdb}
    (CACHE / 'sources.json').write_text(json.dumps(manifest, indent=2) + '\n')
    print(f'Done! Cached {len(COMETS)} Stage 4 comets & interstellar visitors.', flush=True)


if __name__ == '__main__':
    main()
