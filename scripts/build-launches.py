#!/usr/bin/env python3
"""Build the baked Earth launch sites & upcoming launch timetable catalog
from The Space Devs Launch Library 2 (LL2) API v2.3.0.

Uses only 2-3 polite cached HTTP requests (well under LL2's 15 req/hr free
limit) to fetch:
  1. Upcoming orbital launches (/2.3.0/launches/upcoming/?limit=60&mode=normal)
  2. Active launch locations (/2.3.0/locations/?limit=60&ordering=-total_launch_count)

Writes:
  - public/catalog/launches.json.gz
  - updates public/catalog/manifest.json
"""
import argparse
from datetime import datetime, timezone
import gzip
import hashlib
import json
from pathlib import Path
import time
import urllib.parse
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / '.terrain-cache/launches'
OUT = ROOT / 'public/catalog'

LL2_BASE = 'https://ll.thespacedevs.com/2.3.0'
USER_AGENT = 'SolarSystemExplorer/0.1 (static-catalog-builder)'


def fetch_ll2(endpoint: str, cache_name: str, offline: bool, max_cache_age_sec: float = 3600.0) -> dict:
    CACHE.mkdir(parents=True, exist_ok=True)
    cache_path = CACHE / f'{cache_name}.json'
    if offline:
        if not cache_path.exists():
            raise FileNotFoundError(f'Missing cached LL2 response {cache_path}')
        return json.loads(cache_path.read_text(encoding='utf-8'))
    if cache_path.exists() and (time.time() - cache_path.stat().st_mtime) < max_cache_age_sec:
        return json.loads(cache_path.read_text(encoding='utf-8'))

    url = f'{LL2_BASE}{endpoint}'
    req = urllib.request.Request(
        url,
        headers={
            'User-Agent': USER_AGENT,
            'Accept': 'application/json',
            'Accept-Encoding': 'gzip',
        },
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        raw = resp.read()
        if resp.headers.get('Content-Encoding') == 'gzip':
            raw = gzip.decompress(raw)
    text = raw.decode('utf-8')
    data = json.loads(text)
    cache_path.write_text(text, encoding='utf-8')
    time.sleep(0.5)
    return data


# Mobile / non-fixed air-launch entries without a real ground pad
MOBILE_LOCATION_IDS: set[int] = {
    20,   # Air launch to orbit
    144,  # Air launch to Suborbital flight
}

# Earth sites that only conduct suborbital / sounding-rocket launches
SUBORBITAL_ONLY_IDS: set[int] = {
    1,    # Pacific Missile Range Facility, HI
    29,   # Corn Ranch, Van Horn, TX (New Shepard)
    31,   # Spaceport America, NM
    152,  # RAAF Woomera Range Complex
    155,  # White Sands Missile Range
    163,  # El Arenosillo Test Centre
    164,  # Koonibba Test Range
    178,  # Esrange Space Center
}

# Retired / inactive orbital sites that LL2 still marks active=True
INACTIVE_ORBITAL_IDS: set[int] = {
    3,    # Sea Launch (retired)
    5,    # Dombarovskiy (inactive since 2015)
    30,   # Kapustin Yar (inactive for orbital since 2008)
    142,  # Kwajalein Atoll / Omelek (inactive since 2009)
}


def classify_site(loc_id: int, ll2_active: bool) -> tuple[bool, str]:
    if loc_id in SUBORBITAL_ONLY_IDS:
        return (ll2_active, 'suborbital')
    if not ll2_active or loc_id in INACTIVE_ORBITAL_IDS:
        return (False, 'inactive')
    return (True, 'orbital')


def safe_float(val) -> float | None:
    try:
        f = float(val)
        return f if abs(f) <= 180 else None
    except (TypeError, ValueError):
        return None


def main() -> None:
    parser = argparse.ArgumentParser(description='Build baked Launch Library 2 launch sites & timetable catalog.')
    parser.add_argument('--offline', action='store_true', help='Reuse cached LL2 JSON in .terrain-cache/launches')
    args = parser.parse_args()

    upcoming_raw = fetch_ll2('/launches/upcoming/?limit=60&mode=normal', 'upcoming', args.offline)
    locations_raw = fetch_ll2('/locations/?limit=60&ordering=-total_launch_count', 'locations', args.offline)

    sites_by_id: dict[int, dict] = {}

    # Seed major global spaceports from /locations/ (Earth only, fixed pads)
    for loc in locations_raw.get('results', []):
        loc_id = loc.get('id')
        name = (loc.get('name') or '').strip()
        if not loc_id or not name or 'unknown' in name.lower():
            continue
        loc_int = int(loc_id)
        if loc_int in MOBILE_LOCATION_IDS:
            continue
        body_name = ((loc.get('celestial_body') or {}).get('name') or 'Earth').strip()
        if body_name.lower() != 'earth':
            continue
        lat = safe_float(loc.get('latitude'))
        lon = safe_float(loc.get('longitude'))
        if lat is None or lon is None or (abs(lat) < 1e-4 and abs(lon) < 1e-4):
            continue
        country = loc.get('country') or {}
        country_code = country.get('alpha_2_code') or country.get('alpha_3_code') or ''
        country_name = country.get('name') or ''
        total_launches = int(loc.get('total_launch_count') or 0)
        is_active, orbital_class = classify_site(loc_int, bool(loc.get('active', True)))
        sites_by_id[loc_int] = {
            'id': f'launchsite:{loc_int}',
            'locationId': loc_int,
            'name': name,
            'country': country_name or country_code,
            'countryCode': country_code,
            'lat': round(lat, 5),
            'lon': round(lon, 5),
            'totalLaunches': total_launches,
            'active': is_active,
            'orbitalClass': orbital_class,
            'pads': [],
            'upcomingCount': 0,
        }

    # Parse upcoming launches and attach them to their launch sites
    launches_out: list[dict] = []
    for item in upcoming_raw.get('results', []):
        pad = item.get('pad') or {}
        loc = pad.get('location') or {}
        loc_id = loc.get('id')
        pad_lat = safe_float(pad.get('latitude')) or safe_float(loc.get('latitude'))
        pad_lon = safe_float(pad.get('longitude')) or safe_float(loc.get('longitude'))
        pad_name = (pad.get('name') or '').strip()
        loc_name = (loc.get('name') or '').strip()

        if loc_id and int(loc_id) not in sites_by_id and int(loc_id) not in MOBILE_LOCATION_IDS and pad_lat is not None and pad_lon is not None and loc_name and 'unknown' not in loc_name.lower():
            loc_int = int(loc_id)
            country = loc.get('country') or {}
            is_active, orbital_class = classify_site(loc_int, bool(loc.get('active', True)))
            sites_by_id[loc_int] = {
                'id': f'launchsite:{loc_int}',
                'locationId': loc_int,
                'name': loc_name,
                'country': country.get('name') or country.get('alpha_2_code') or '',
                'countryCode': country.get('alpha_2_code') or '',
                'lat': round(pad_lat, 5),
                'lon': round(pad_lon, 5),
                'totalLaunches': int(loc.get('total_launch_count') or 0),
                'active': is_active,
                'orbitalClass': orbital_class,
                'pads': [],
                'upcomingCount': 0,
            }

        site_id = f'launchsite:{loc_id}' if loc_id and int(loc_id) in sites_by_id else ''
        if loc_id and int(loc_id) in sites_by_id:
            site = sites_by_id[int(loc_id)]
            site['upcomingCount'] += 1
            if pad_name and pad_name not in site['pads']:
                site['pads'].append(pad_name)

        status = item.get('status') or {}
        lsp = item.get('launch_service_provider') or {}
        rocket = (item.get('rocket') or {}).get('configuration') or {}
        mission = item.get('mission') or {}
        orbit = mission.get('orbit') or {}

        launches_out.append({
            'id': str(item.get('id') or ''),
            'name': str(item.get('name') or '').strip(),
            'net': str(item.get('net') or ''),
            'windowStart': str(item.get('window_start') or ''),
            'windowEnd': str(item.get('window_end') or ''),
            'status': str(status.get('abbrev') or status.get('name') or 'TBD'),
            'statusName': str(status.get('name') or ''),
            'provider': str(lsp.get('name') or ''),
            'vehicle': str(rocket.get('full_name') or rocket.get('name') or ''),
            'missionName': str(mission.get('name') or ''),
            'missionType': str(mission.get('type') or ''),
            'orbit': str(orbit.get('abbrev') or orbit.get('name') or ''),
            'description': str(mission.get('description') or '')[:280],
            'siteId': site_id,
            'siteName': loc_name,
            'padName': pad_name,
            'lat': round(pad_lat, 5) if pad_lat is not None else None,
            'lon': round(pad_lon, 5) if pad_lon is not None else None,
            'webcastLive': bool(item.get('webcast_live')),
        })

    # Sort sites: active upcoming launches first, then historical total launch count
    sites_out = sorted(
        sites_by_id.values(),
        key=lambda s: (-s['upcomingCount'], -s['totalLaunches'], s['name']),
    )

    generated_at = datetime.now(tz=timezone.utc).isoformat().replace('+00:00', 'Z')
    payload = {
        'schema': 1,
        'source': 'The Space Devs — Launch Library 2 (v2.3.0)',
        'url': 'https://thespacedevs.com/llapi',
        'generatedAt': generated_at,
        'sites': sites_out,
        'launches': launches_out,
    }

    OUT.mkdir(parents=True, exist_ok=True)
    gz_path = OUT / 'launches.json.gz'
    raw_bytes = json.dumps(payload, separators=(',', ':'), ensure_ascii=True).encode('utf-8')
    gz_bytes = gzip.compress(raw_bytes, compresslevel=9, mtime=0)
    gz_path.write_bytes(gz_bytes)
    sha256 = hashlib.sha256(gz_bytes).hexdigest()

    manifest_path = OUT / 'manifest.json'
    manifest = json.loads(manifest_path.read_text(encoding='utf-8')) if manifest_path.exists() else {}
    manifest['launches'] = {
        'file': 'launches.json.gz',
        'schema': 1,
        'siteCount': len(sites_out),
        'launchCount': len(launches_out),
        'generatedAt': generated_at,
        'bytes': len(gz_bytes),
        'sha256': sha256,
        'source': payload['source'],
        'url': payload['url'],
    }
    manifest_path.write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
    print(
        f'Wrote {gz_path} ({len(sites_out)} launch sites, {len(launches_out)} upcoming launches, '
        f'{len(gz_bytes) / 1024:.1f} KiB gz)'
    )


if __name__ == '__main__':
    main()
