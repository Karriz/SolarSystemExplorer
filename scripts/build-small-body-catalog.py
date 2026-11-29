#!/usr/bin/env python3
"""Build the Stage 3 compact search-on-demand small-body catalog from the public
JPL Small-Body Database (SBDB) Query API.

Queries:
  1. All permanently named asteroids & TNOs/Centaurs/Trojans (~26,600 objects)
  2. Notable large/bright unnamed TNOs & Centaurs (H <= 7.5) and bright PHAs (H <= 18.5)

Computes calibrated visible-reflectance sRGB colors from observed Bus-DeMeo /
Tholen taxonomy (or explicitly flagged dynamical-region priors), computes
radius from observed diameter or standard H-albedo conversion, and writes:
  - public/catalog/small-bodies.json.gz  (lazy-loaded in browser on first search)
  - public/catalog/manifest.json         (checksum, counts, provenance)
"""
import argparse
import gzip
import hashlib
import json
import math
from pathlib import Path
import urllib.parse
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / '.terrain-cache/small-bodies'
OUT = ROOT / 'public/catalog'

FIELDS = 'spkid,full_name,name,pdes,class,e,a,i,om,w,ma,epoch,diameter,albedo,rot_per,spec_B,spec_T,H'

# Bodies already present in curated Stage 1B/2 rosters (matched by SPK-ID -> BodyId)
CURATED_SPKIDS = {
    20000001: 'ceres',
    20000002: 'pallas',
    20000003: 'juno',
    20000004: 'vesta',
    20000010: 'hygiea',
    20000016: 'psyche',
    20000021: 'lutetia',
    20000216: 'kleopatra',
    20000433: 'eros',
    20002867: 'steins',
    20025143: 'itokawa',
    20065803: 'didymos',
    20099942: 'apophis',
    20101955: 'bennu',
    20134340: 'pluto',
    20162173: 'ryugu',
    20486958: 'arrokoth',
}

# Bus-DeMeo / Tholen taxonomy -> (base_chroma_rgb_normalized, default_albedo_pV, canonical_group)
# Chroma values derived from DeMeo et al. (2009) & Bus & Binzel (2002) visible reflectance slopes
# convolved with CIE 1931 color matching and solar spectrum.
SPEC_TABLE = {
    'A':   ((1.16, 0.98, 0.80), 0.24, 'A-type'),
    'S':   ((1.07, 1.00, 0.90), 0.22, 'S-type'),
    'Sa':  ((1.12, 0.99, 0.84), 0.22, 'S-type'),
    'Sq':  ((1.06, 1.00, 0.92), 0.24, 'Sq-type'),
    'Sr':  ((1.08, 1.00, 0.90), 0.25, 'Sr-type'),
    'Sk':  ((1.04, 1.00, 0.93), 0.21, 'Sk-type'),
    'Sw':  ((1.09, 1.00, 0.88), 0.22, 'S-type'),
    'Sl':  ((1.08, 1.00, 0.89), 0.22, 'S-type'),
    'Q':   ((1.03, 1.00, 0.95), 0.26, 'Q-type'),
    'V':   ((1.05, 1.00, 0.94), 0.36, 'V-type'),
    'R':   ((1.10, 0.99, 0.87), 0.30, 'R-type'),
    'O':   ((1.02, 1.00, 0.97), 0.30, 'O-type'),
    'K':   ((1.04, 1.00, 0.94), 0.14, 'K-type'),
    'L':   ((1.09, 0.99, 0.88), 0.17, 'L-type'),
    'Ld':  ((1.11, 0.98, 0.86), 0.16, 'L-type'),
    'C':   ((1.00, 1.00, 0.99), 0.060, 'C-type'),
    'Cb':  ((0.99, 1.00, 1.01), 0.065, 'C-type'),
    'Cg':  ((0.99, 1.00, 1.00), 0.060, 'C-type'),
    'Cgh': ((1.01, 1.00, 0.98), 0.060, 'C-type'),
    'Ch':  ((1.00, 1.00, 0.99), 0.060, 'C-type'),
    'B':   ((0.95, 0.99, 1.06), 0.090, 'B-type'),
    'F':   ((0.96, 0.99, 1.05), 0.055, 'B/C-type'),
    'G':   ((0.99, 1.00, 1.01), 0.085, 'C-type'),
    'D':   ((1.15, 0.97, 0.83), 0.045, 'D-type'),
    'T':   ((1.10, 0.98, 0.88), 0.065, 'T-type'),
    'P':   ((1.05, 0.99, 0.93), 0.048, 'P-type'),
    'M':   ((1.02, 1.00, 0.97), 0.16, 'M-type'),
    'E':   ((1.02, 1.00, 0.97), 0.42, 'E-type'),
    'X':   ((1.02, 1.00, 0.97), 0.12, 'X-type'),
    'Xc':  ((1.01, 1.00, 0.98), 0.13, 'X-type'),
    'Xe':  ((1.03, 1.00, 0.96), 0.35, 'Xe-type'),
    'Xk':  ((1.04, 1.00, 0.94), 0.14, 'Xk-type'),
}

# Dynamical-region prior fallback when no spectrum exists
def dynamical_prior(cls: str, a_au: float) -> tuple[tuple[float, float, float], float, str]:
    if cls in ('TNO', 'SDO'):
        return ((1.14, 0.97, 0.84), 0.10, 'TNO')
    if cls == 'CEN':
        return ((1.12, 0.98, 0.86), 0.08, 'Centaur')
    if cls == 'TJN':
        return ((1.13, 0.97, 0.85), 0.048, 'Trojan (D/P)')
    if cls in ('APO', 'ATE', 'AMO', 'IEO', 'MCA'):
        return ((1.06, 1.00, 0.91), 0.18, 'NEA (S-prior)')
    if a_au < 2.5:
        return ((1.06, 1.00, 0.91), 0.20, 'Inner Belt (S-prior)')
    if a_au < 2.82:
        return ((1.03, 1.00, 0.95), 0.12, 'Mid Belt (S/C-prior)')
    return ((1.01, 1.00, 0.98), 0.065, 'Outer Belt (C-prior)')


def srgb_hex_from_albedo_chroma(albedo: float, chroma: tuple[float, float, float]) -> str:
    # Convert physical geometric albedo into linear display reflectance with natural dynamic range
    # (very dark bodies p_V ~ 0.04 stay realistically dark; visibilityLift handles readability in shader)
    lin_lum = max(0.035, min(0.76, (albedo ** 0.72) * 0.68 + 0.02))
    c_mean = (chroma[0] + chroma[1] + chroma[2]) / 3.0
    rgb = [max(0.0, min(1.0, lin_lum * (c / c_mean))) for c in chroma]
    srgb = [
        int(round((v * 12.92 if v <= 0.0031308 else 1.055 * (v ** (1.0 / 2.4)) - 0.055) * 255.0))
        for v in rgb
    ]
    return f'#{srgb[0]:02x}{srgb[1]:02x}{srgb[2]:02x}'


def query_sbdb(extra_params: dict) -> list[list]:
    params = {'fields': FIELDS, 'sb-kind': 'a', **extra_params}
    url = 'https://ssd-api.jpl.nasa.gov/sbdb_query.api?' + urllib.parse.urlencode(params)
    print(f'Querying JPL SBDB ({extra_params})...', flush=True)
    req = urllib.request.Request(url, headers={'User-Agent': 'SolarSystemExplorer-Catalog/1.0'})
    with urllib.request.urlopen(req, timeout=120) as r:
        payload = json.loads(r.read().decode('utf-8'))
    rows = payload.get('data') or []
    print(f'  -> {len(rows)} rows returned', flush=True)
    return rows


def fetch_raw_rows() -> list[list]:
    CACHE.mkdir(parents=True, exist_ok=True)
    raw_path = CACHE / 'sbdb-raw.json'
    # 1. All permanently named asteroids/TNOs/Centaurs/Trojans (~26,600)
    rows_named = query_sbdb({'sb-cdata': json.dumps({'AND': ['name|DF']})})
    # 2. Bright/large unnamed TNOs & Centaurs (H <= 7.5)
    rows_tno = query_sbdb({'sb-class': 'TNO,CEN', 'sb-cdata': json.dumps({'AND': ['H|LE|7.5']})})
    # 3. Notable bright unnamed PHAs (H <= 18.5)
    rows_pha = query_sbdb({'sb-group': 'pha', 'sb-cdata': json.dumps({'AND': ['H|LE|18.5']})})
    by_spk = {}
    for row in rows_named + rows_tno + rows_pha:
        spkid = int(row[0])
        by_spk[spkid] = row
    merged = list(by_spk.values())
    raw_path.write_text(json.dumps(merged))
    print(f'Cached {len(merged)} unique SBDB rows -> {raw_path.relative_to(ROOT)}', flush=True)
    return merged


def parse_spec(spec_b: str | None, spec_t: str | None) -> tuple[tuple[float, float, float], float, str] | None:
    for raw in (spec_b, spec_t):
        if not raw:
            continue
        tok = raw.strip().split()[0].rstrip(':?')
        if tok in SPEC_TABLE:
            return SPEC_TABLE[tok]
        if tok and tok[0] in SPEC_TABLE:
            return SPEC_TABLE[tok[0]]
    return None


def fnum(val) -> float | None:
    if val is None or val == '':
        return None
    try:
        x = float(val)
        return x if math.isfinite(x) else None
    except ValueError:
        return None


def build_catalog(rows: list[list]) -> None:
    entries = []
    obs_spec_count = 0
    obs_diam_count = 0

    for row in rows:
        spkid = int(row[0])
        if spkid in CURATED_SPKIDS:
            continue
        full_name = str(row[1] or '').strip()
        name = str(row[2] or '').strip()
        pdes = str(row[3] or '').strip()
        cls = str(row[4] or 'MBA').strip()
        e = fnum(row[5])
        a = fnum(row[6])
        inc = fnum(row[7])
        om = fnum(row[8])
        w = fnum(row[9])
        ma = fnum(row[10])
        epoch = fnum(row[11])
        diam = fnum(row[12])
        alb_obs = fnum(row[13])
        rot_per = fnum(row[14])
        spec_b = row[15]
        spec_t = row[16]
        h_mag = fnum(row[17])

        # Skip unbound/broken orbits (hyperbolic comets handled in Stage 4)
        if None in (e, a, inc, om, w, ma, epoch) or a <= 0.05 or e < 0.0 or e >= 0.999:
            continue

        spec_info = parse_spec(spec_b, spec_t)
        flags = 0
        if spec_info is not None:
            chroma, default_alb, spec_label = spec_info
            flags |= 4  # bit 2: observed spectral taxonomy
            obs_spec_count += 1
        else:
            chroma, default_alb, spec_label = dynamical_prior(cls, a)

        if alb_obs is not None and 0.01 <= alb_obs <= 1.0:
            albedo = alb_obs
            flags |= 2  # bit 1: observed albedo
            # High-albedo icy dwarf-planet TNOs (Eris, Makemake, Haumea) are brighter/less red than dark TNOs
            if cls in ('TNO', 'SDO') and albedo > 0.35 and spec_info is None:
                chroma = (1.03, 1.00, 0.97)
                spec_label = 'Icy TNO (albedo-informed)'
        else:
            albedo = default_alb

        if diam is not None and diam > 0.005:
            radius_km = diam * 0.5
            flags |= 1  # bit 0: observed diameter
            obs_diam_count += 1
        elif h_mag is not None:
            diam_est = (1329.0 / math.sqrt(max(albedo, 0.02))) * (10.0 ** (-0.2 * h_mag))
            radius_km = max(0.01, diam_est * 0.5)
        else:
            radius_km = 1.0

        color_hex = srgb_hex_from_albedo_chroma(albedo, chroma)

        # Clean display label: "136199 Eris" or "90377 Sedna" or "2024 YR4"
        if name:
            label = f'{pdes} {name}' if pdes and pdes != name else name
        else:
            label = full_name.strip()

        rot_val = round(rot_per, 3) if (rot_per is not None and 0.05 <= rot_per <= 10000.0) else 0

        # Compact tuple:
        # [spkid, label, cls, a, e, i, om, w, ma, epoch, radiusKm, albedo, rotPerHr, colorHex, specLabel, flags]
        entries.append([
            spkid,
            label,
            cls,
            round(a, 6),
            round(e, 6),
            round(inc, 4),
            round(om, 4),
            round(w, 4),
            round(ma, 4),
            round(epoch, 1),
            round(radius_km, 4 if radius_km < 1 else 2),
            round(albedo, 3),
            rot_val,
            color_hex,
            spec_label,
            flags,
        ])

    # Sort prominent/largest first so prefix search surfaces Eris, Haumea, Makemake, Hektor, Sedna, Phaethon cleanly
    entries.sort(key=lambda r: (-r[10], r[0]))

    OUT.mkdir(parents=True, exist_ok=True)
    payload = {
        'schema': 1,
        'source': 'NASA/JPL Small-Body Database (SBDB) Query API',
        'url': 'https://ssd-api.jpl.nasa.gov/sbdb_query.api',
        'fields': ['spkid', 'label', 'cls', 'a', 'e', 'i', 'om', 'w', 'ma', 'epoch', 'radiusKm', 'albedo', 'rotPerHr', 'color', 'spec', 'flags'],
        'rows': entries,
    }
    raw_bytes = json.dumps(payload, separators=(',', ':')).encode('utf-8')
    gz_path = OUT / 'small-bodies.json.gz'
    with gzip.open(gz_path, 'wb', compresslevel=9) as f:
        f.write(raw_bytes)
    gz_sha = hashlib.sha256(gz_path.read_bytes()).hexdigest()
    manifest = {
        'schema': 1,
        'file': gz_path.name,
        'count': len(entries),
        'observedDiameterCount': obs_diam_count,
        'observedTaxonomyCount': obs_spec_count,
        'rawBytes': len(raw_bytes),
        'gzipBytes': gz_path.stat().st_size,
        'sha256': gz_sha,
        'source': payload['source'],
        'url': payload['url'],
        'limitations': 'Orbits use osculating J2000 ecliptic elements from JPL SBDB; sizes/albedos/spectral colors come from SBDB measurements where flagged and dynamical-region priors otherwise. 3D shapes for catalog-only entries are deterministically generated from SPK-ID, size, and spin period.',
    }
    (OUT / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n')
    print(
        f'Catalog ready: {len(entries):,} bodies ({obs_diam_count:,} obs diam, {obs_spec_count:,} obs spec), '
        f'raw={len(raw_bytes)/1e6:.2f} MB, gzip={gz_path.stat().st_size/1e6:.2f} MB, sha={gz_sha[:12]}',
        flush=True,
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--offline', action='store_true', help='Rebuild from cached .terrain-cache/small-bodies/sbdb-raw.json')
    args = parser.parse_args()
    raw_path = CACHE / 'sbdb-raw.json'
    if args.offline and raw_path.exists():
        rows = json.loads(raw_path.read_text())
    else:
        rows = fetch_raw_rows()
    build_catalog(rows)


if __name__ == '__main__':
    main()
