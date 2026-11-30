#!/usr/bin/env python3
"""Build the baked active Earth satellite catalog from CelesTrak GP (OMM JSON) data.

Fetches curated active CelesTrak groups in CCSDS OMM JSON format (which supports
6-digit NORAD catalog numbers > 99999, unlike legacy TLE), deduplicates by
NORAD_CAT_ID with priority category assignment, attaches metadata for flagship
spacecraft (including optional NASA 3D GLB model IDs and physical spans), and
writes:
  - public/catalog/satellites.json.gz
  - updates public/catalog/manifest.json with checksum, counts, and epoch range
"""
import argparse
from datetime import datetime, timezone
import gzip
import hashlib
import json
from pathlib import Path
import statistics
import time
import urllib.error
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / '.terrain-cache/satellites'
OUT = ROOT / 'public/catalog'

CELESTRAK_GP_URL = 'https://celestrak.org/NORAD/elements/gp.php?GROUP={group}&FORMAT=json'
USER_AGENT = 'SolarSystemExplorer/0.1 (static-catalog-builder; +https://celestrak.org/)'

# Priority-ordered active CelesTrak groups: earlier groups win category on overlap.
# e.g., ISS appears in both 'stations' and 'visual' -> categorized as 'station'.
GROUPS: list[tuple[str, str]] = [
    ('stations', 'station'),
    ('science', 'science'),
    ('weather', 'weather'),
    ('resource', 'earth-obs'),
    ('gnss', 'navigation'),
    ('geo', 'geo'),
    ('visual', 'notable'),
]

# Opt-in mega-constellations & commercial LEO fleets baked into a separate
# lazy-loaded catalog (public/catalog/satellites-constellations.json.gz).
CONSTELLATION_GROUPS: list[tuple[str, str]] = [
    ('starlink', 'starlink'),
    ('oneweb', 'oneweb'),
    ('kuiper', 'kuiper'),
    ('qianfan', 'qianfan'),
    ('iridium-NEXT', 'constellations'),
    ('planet', 'constellations'),
    ('spire', 'constellations'),
    ('globalstar', 'constellations'),
    ('orbcomm', 'constellations'),
]

# Permanently docked station modules that duplicate their parent station's orbit
DOCKED_STATION_MODULES: set[int] = {
    36086,  # POISK (docked to ISS)
    49044,  # ISS (NAUKA) (docked to ISS)
    53239,  # CSS (WENTIAN) (docked to Tiangong)
    54216,  # CSS (MENGTIAN) (docked to Tiangong)
}

# Flagship spacecraft metadata keyed by NORAD_CAT_ID: (displayNameOverride, modelId, spanMeters)
FLAGSHIP_META: dict[int, tuple[str, str, float]] = {
    25544: ('International Space Station (ISS)', 'iss', 109.0),
    20580: ('Hubble Space Telescope (HST)', 'hubble', 13.2),
    48274: ('Tiangong / CSS (TIANHE)', '', 55.6),
    25994: ('Terra', 'terra', 6.8),
    27424: ('Aqua', 'aqua', 16.7),
    39084: ('Landsat 8', 'landsat8', 3.0),
    49260: ('Landsat 9', 'landsat8', 3.0),
    33053: ('Fermi (FGRST / GLAST)', 'fermi', 15.0),
    25867: ('Chandra X-ray Observatory (CXO)', 'chandra', 19.5),
}

# Category colors (hex) matching SolarSystemExplorer's restrained palette
CATEGORY_ORDER = (
    'station', 'science', 'weather', 'earth-obs', 'navigation', 'geo', 'notable',
    'starlink', 'oneweb', 'kuiper', 'qianfan', 'constellations',
)


def fetch_group(group: str, offline: bool, max_cache_age_sec: float = 7200.0) -> list[dict]:
    CACHE.mkdir(parents=True, exist_ok=True)
    cache_path = CACHE / f'{group}.json'
    if offline:
        if not cache_path.exists():
            raise FileNotFoundError(f'Missing cached group {cache_path}; run without --offline first')
        return json.loads(cache_path.read_text(encoding='utf-8'))

    if cache_path.exists() and (time.time() - cache_path.stat().st_mtime) < max_cache_age_sec:
        return json.loads(cache_path.read_text(encoding='utf-8'))

    url = CELESTRAK_GP_URL.format(group=group)
    req = urllib.request.Request(
        url,
        headers={
            'User-Agent': USER_AGENT,
            'Accept-Encoding': 'gzip',
            'Accept': 'application/json',
        },
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        raw = resp.read()
        if resp.headers.get('Content-Encoding') == 'gzip':
            raw = gzip.decompress(raw)
    text = raw.decode('utf-8')
    data = json.loads(text)
    if not isinstance(data, list):
        raise ValueError(f'Unexpected CelesTrak response for group={group}: {type(data)}')
    cache_path.write_text(text, encoding='utf-8')
    time.sleep(0.4)
    return data


def parse_epoch_ts(epoch_iso: str) -> float:
    # CelesTrak OMM EPOCH is UTC ISO-8601 without trailing Z, e.g. "2026-11-30T08:12:34.123456"
    s = epoch_iso.strip()
    if s.endswith('Z'):
        s = s[:-1] + '+00:00'
    elif '+' not in s[10:]:
        s = s + '+00:00'
    return datetime.fromisoformat(s).timestamp()


def to_compact_row(omm: dict, category: str) -> list | None:
    try:
        norad_id = int(omm['NORAD_CAT_ID'])
        name = str(omm['OBJECT_NAME']).strip()
        intl_des = str(omm.get('OBJECT_ID', '')).strip()
        epoch = str(omm['EPOCH']).strip()
        mean_motion = float(omm['MEAN_MOTION'])
        ecc = float(omm['ECCENTRICITY'])
        inc = float(omm['INCLINATION'])
        raan = float(omm['RA_OF_ASC_NODE'])
        argp = float(omm['ARG_OF_PERICENTER'])
        ma = float(omm['MEAN_ANOMALY'])
        bstar = float(omm.get('BSTAR', 0.0))
        mm_dot = float(omm.get('MEAN_MOTION_DOT', 0.0))
        mm_ddot = float(omm.get('MEAN_MOTION_DDOT', 0.0))
        rev = int(omm.get('REV_AT_EPOCH', 0))
        eph_type = int(omm.get('EPHEMERIS_TYPE', 0))
        elset_no = int(omm.get('ELEMENT_SET_NO', 999))
        classification = str(omm.get('CLASSIFICATION_TYPE', 'U')).strip() or 'U'
    except (KeyError, TypeError, ValueError):
        return None

    if not name or not epoch or mean_motion <= 0 or ecc < 0 or ecc >= 1:
        return None
    if norad_id in DOCKED_STATION_MODULES:
        return None

    # Validate epoch parses cleanly
    try:
        parse_epoch_ts(epoch)
    except ValueError:
        return None

    display_override, model_id, span_m = FLAGSHIP_META.get(norad_id, ('', '', 0.0))
    if display_override:
        name = display_override
    return [
        norad_id,
        name,
        intl_des,
        category,
        epoch,
        round(mean_motion, 8),
        round(ecc, 7),
        round(inc, 4),
        round(raan, 4),
        round(argp, 4),
        round(ma, 4),
        bstar,
        mm_dot,
        mm_ddot,
        rev,
        eph_type,
        elset_no,
        classification,
        model_id,
        span_m,
    ]


def build_catalog(
    groups: list[tuple[str, str]],
    offline: bool,
    exclude_norad: set[int] | None = None,
) -> tuple[dict, set[int]]:
    by_norad: dict[int, list] = {}
    cats_in_scope = list(dict.fromkeys(cat for _, cat in groups))
    counts: dict[str, int] = {cat: 0 for cat in cats_in_scope}
    fetched_groups: list[str] = []
    skip = exclude_norad or set()

    for group, category in groups:
        try:
            records = fetch_group(group, offline=offline)
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            print(f'WARN: failed to fetch group {group}: {exc}')
            continue
        fetched_groups.append(group)
        added = 0
        for omm in records:
            row = to_compact_row(omm, category)
            if row is None:
                continue
            norad_id = row[0]
            if norad_id in by_norad or norad_id in skip:
                continue
            by_norad[norad_id] = row
            counts[category] += 1
            added += 1
        print(f'  group={group:<14} category={category:<14} raw={len(records):>6} added={added:>6}')

    if not by_norad:
        raise RuntimeError('No satellite records collected from CelesTrak')

    # Sort: flagship models first, then category order, then name
    cat_rank = {cat: idx for idx, cat in enumerate(CATEGORY_ORDER)}
    rows = sorted(
        by_norad.values(),
        key=lambda r: (0 if r[18] else 1, cat_rank.get(r[3], 99), r[1]),
    )

    epoch_timestamps = [parse_epoch_ts(r[4]) for r in rows]
    epoch_min = datetime.fromtimestamp(min(epoch_timestamps), tz=timezone.utc).isoformat().replace('+00:00', 'Z')
    epoch_max = datetime.fromtimestamp(max(epoch_timestamps), tz=timezone.utc).isoformat().replace('+00:00', 'Z')
    epoch_med = datetime.fromtimestamp(statistics.median(epoch_timestamps), tz=timezone.utc).isoformat().replace('+00:00', 'Z')
    generated_at = datetime.now(tz=timezone.utc).isoformat().replace('+00:00', 'Z')

    payload = {
        'schema': 1,
        'source': 'CelesTrak GP (CCSDS OMM)',
        'url': 'https://celestrak.org/NORAD/elements/',
        'groups': fetched_groups,
        'generatedAt': generated_at,
        'epochMinIso': epoch_min,
        'epochMaxIso': epoch_max,
        'epochMedianIso': epoch_med,
        'counts': counts,
        'rows': rows,
    }
    return payload, set(by_norad.keys())


def write_catalog_file(filename: str, manifest_key: str, payload: dict) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    gz_path = OUT / filename
    raw_bytes = json.dumps(payload, separators=(',', ':'), ensure_ascii=True).encode('utf-8')
    gz_bytes = gzip.compress(raw_bytes, compresslevel=9, mtime=0)
    gz_path.write_bytes(gz_bytes)
    sha256 = hashlib.sha256(gz_bytes).hexdigest()

    manifest_path = OUT / 'manifest.json'
    manifest = json.loads(manifest_path.read_text(encoding='utf-8')) if manifest_path.exists() else {}
    manifest[manifest_key] = {
        'file': filename,
        'schema': payload['schema'],
        'count': len(payload['rows']),
        'counts': payload['counts'],
        'groups': payload['groups'],
        'generatedAt': payload['generatedAt'],
        'epochMedianIso': payload['epochMedianIso'],
        'bytes': len(gz_bytes),
        'sha256': sha256,
        'source': payload['source'],
        'url': payload['url'],
    }
    manifest_path.write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
    print(
        f'Wrote {gz_path} ({len(payload["rows"])} active satellites, '
        f'{len(gz_bytes) / 1024:.1f} KiB gz, epoch median {payload["epochMedianIso"]})'
    )


def main() -> None:
    parser = argparse.ArgumentParser(description='Build baked CelesTrak active Earth satellite catalogs.')
    parser.add_argument('--offline', action='store_true', help='Reuse cached CelesTrak JSON files in .terrain-cache/satellites')
    args = parser.parse_args()
    print('Building core active Earth satellites...')
    core_payload, core_ids = build_catalog(GROUPS, offline=args.offline)
    write_catalog_file('satellites.json.gz', 'satellites', core_payload)
    print('Building opt-in constellation satellites...')
    const_payload, _ = build_catalog(CONSTELLATION_GROUPS, offline=args.offline, exclude_norad=core_ids)
    write_catalog_file('satellites-constellations.json.gz', 'satelliteConstellations', const_payload)


if __name__ == '__main__':
    main()
