#!/usr/bin/env python3
"""Build the baked active deep-space probe trajectory catalog from NASA JPL Horizons.

Queries the JPL Horizons REST API (server/build-side Python; browser CORS is
blocked by NASA policy) for state vectors (position in AU, velocity in AU/day)
in J2000 ecliptic coordinates, converts to SolarSystemExplorer scene axes
(scene.x = ecl.x, scene.y = ecl.z, scene.z = -ecl.y), and writes:
  - public/catalog/probes.json.gz
  - updates public/catalog/manifest.json

Heliocentric/interplanetary missions are sampled relative to the Sun (500@10).
Lagrange L1/L2 observatories (JWST, Euclid, SOHO, DSCOVR) and planetary orbiters
(Juno, MRO) are sampled relative to their host planet so they remain locked to
the planet in SolarSystemExplorer's approximate planetary ephemeris.
"""
import argparse
from datetime import datetime, timezone
import gzip
import hashlib
import json
from pathlib import Path
import re
import time
import urllib.parse
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / '.terrain-cache/probes'
OUT = ROOT / 'public/catalog'

HORIZONS_URL = 'https://ssd.jpl.nasa.gov/api/horizons.api'
USER_AGENT = 'SolarSystemExplorer/0.1 (static-catalog-builder)'

CENTER_CODES: dict[str, str] = {
    'sun': '500@10',
    'earth': '500@399',
    'moon': '500@301',
    'mars': '500@499',
    'jupiter': '500@599',
}

# Active deep-space probes roster
# Fields: spkid, name, agency, category, centerBody, launchDate,
#         startTime, stopTime, stepSize, color, modelId, spanMeters, description
PROBES: list[dict] = [
    # Interstellar & Outer Solar System
    {
        'spkid': -31, 'name': 'Voyager 1', 'agency': 'NASA / JPL',
        'category': 'interstellar', 'centerBody': 'sun', 'launchDate': '1977-09-05',
        'startTime': '1977-09-06', 'stopTime': '2030-12-31', 'stepSize': '60d',
        'color': '#ffd166', 'modelId': 'voyager', 'spanMeters': 13.0,
        'description': 'Farthest human-made object, exploring interstellar space beyond the heliopause.',
    },
    {
        'spkid': -32, 'name': 'Voyager 2', 'agency': 'NASA / JPL',
        'category': 'interstellar', 'centerBody': 'sun', 'launchDate': '1977-08-20',
        'startTime': '1977-08-21', 'stopTime': '2030-12-31', 'stepSize': '60d',
        'color': '#f4a261', 'modelId': 'voyager', 'spanMeters': 13.0,
        'description': 'Only spacecraft to have visited all four giant planets; now cruising through interstellar space.',
    },
    {
        'spkid': -98, 'name': 'New Horizons', 'agency': 'NASA / APL',
        'category': 'outer', 'centerBody': 'sun', 'launchDate': '2006-01-19',
        'startTime': '2006-01-20', 'stopTime': '2030-12-31', 'stepSize': '30d',
        'color': '#90e0ef', 'modelId': '', 'spanMeters': 2.7,
        'description': 'Explored the Pluto–Charon system and Arrokoth; now traversing the outer Kuiper Belt.',
    },
    # Inner Solar System & Solar Physics
    {
        'spkid': -96, 'name': 'Parker Solar Probe', 'agency': 'NASA / APL',
        'category': 'solar', 'centerBody': 'sun', 'launchDate': '2018-08-12',
        'startTime': '2024-01-01', 'stopTime': '2027-06-01', 'stepSize': '2d',
        'color': '#ff9f1c', 'modelId': 'parker', 'spanMeters': 3.0,
        'description': 'Fastest human-made object, diving repeatedly through the Sun’s outer corona.',
    },
    {
        'spkid': -144, 'name': 'Solar Orbiter', 'agency': 'ESA / NASA',
        'category': 'solar', 'centerBody': 'sun', 'launchDate': '2020-02-10',
        'startTime': '2024-01-01', 'stopTime': '2028-01-01', 'stepSize': '4d',
        'color': '#ffbf69', 'modelId': '', 'spanMeters': 18.0,
        'description': 'ESA/NASA Sun-observing mission climbing out of the ecliptic to image the solar poles.',
    },
    {
        'spkid': -234, 'name': 'STEREO-A', 'agency': 'NASA',
        'category': 'solar', 'centerBody': 'sun', 'launchDate': '2006-10-26',
        'startTime': '2023-01-01', 'stopTime': '2028-01-01', 'stepSize': '10d',
        'color': '#fde047', 'modelId': 'stereo', 'spanMeters': 6.5,
        'description': 'Heliocentric solar observatory monitoring coronal mass ejections and space weather.',
    },
    # Sun-Earth Lagrange L1 / L2 Observatories (Earth-centered for tight visual alignment)
    {
        'spkid': -170, 'name': 'James Webb Space Telescope (JWST)', 'agency': 'NASA / ESA / CSA',
        'category': 'observatory', 'centerBody': 'earth', 'launchDate': '2021-12-25',
        'startTime': '2024-01-01', 'stopTime': '2028-01-01', 'stepSize': '5d',
        'color': '#e9c46a', 'modelId': 'jwst', 'spanMeters': 21.2,
        'description': 'Infrared space observatory orbiting the Sun–Earth L2 Lagrange point ~1.5 million km from Earth.',
    },
    {
        'spkid': -680, 'name': 'Euclid', 'agency': 'ESA',
        'category': 'observatory', 'centerBody': 'earth', 'launchDate': '2023-07-01',
        'startTime': '2024-01-01', 'stopTime': '2028-01-01', 'stepSize': '5d',
        'color': '#a78bfa', 'modelId': '', 'spanMeters': 4.7,
        'description': 'ESA dark-universe space telescope mapping the geometry of dark matter and dark energy from L2.',
    },
    {
        'spkid': -21, 'name': 'SOHO', 'agency': 'ESA / NASA',
        'category': 'observatory', 'centerBody': 'earth', 'launchDate': '1995-12-02',
        'startTime': '2024-01-01', 'stopTime': '2028-01-01', 'stepSize': '5d',
        'color': '#fbbf24', 'modelId': 'soho', 'spanMeters': 9.5,
        'description': 'Solar and Heliospheric Observatory stationed in a halo orbit around the Sun–Earth L1 point.',
    },
    {
        'spkid': -78, 'name': 'DSCOVR', 'agency': 'NOAA / NASA',
        'category': 'observatory', 'centerBody': 'earth', 'launchDate': '2015-02-11',
        'startTime': '2024-01-01', 'stopTime': '2028-01-01', 'stepSize': '5d',
        'color': '#60a5fa', 'modelId': 'dscovr', 'spanMeters': 5.6,
        'description': 'Space weather monitor and full-disk Earth imager stationed at the Sun–Earth L1 point.',
    },
    # Planetary & Small-Body Deep-Space Missions
    {
        'spkid': -159, 'name': 'Europa Clipper', 'agency': 'NASA / JPL',
        'category': 'planetary', 'centerBody': 'sun', 'launchDate': '2024-10-14',
        'startTime': '2024-10-15', 'stopTime': '2030-05-01', 'stepSize': '10d',
        'color': '#7dd3fc', 'modelId': '', 'spanMeters': 30.5,
        'description': 'En route to Jupiter to conduct dozens of close flybys of the ocean moon Europa.',
    },
    {
        'spkid': -28, 'name': 'JUICE', 'agency': 'ESA',
        'category': 'planetary', 'centerBody': 'sun', 'launchDate': '2023-04-14',
        'startTime': '2023-04-16', 'stopTime': '2031-08-01', 'stepSize': '10d',
        'color': '#38bdf8', 'modelId': '', 'spanMeters': 27.0,
        'description': 'ESA Jupiter Icy Moons Explorer en route to study Ganymede, Callisto, and Europa.',
    },
    {
        'spkid': -49, 'name': 'Lucy', 'agency': 'NASA',
        'category': 'small-body', 'centerBody': 'sun', 'launchDate': '2021-10-16',
        'startTime': '2021-10-17', 'stopTime': '2033-06-01', 'stepSize': '15d',
        'color': '#c084fc', 'modelId': '', 'spanMeters': 15.8,
        'description': 'First mission to the Jupiter Trojan asteroids, visiting both L4 and L5 swarms.',
    },
    {
        'spkid': -255, 'name': 'Psyche', 'agency': 'NASA / JPL',
        'category': 'small-body', 'centerBody': 'sun', 'launchDate': '2023-10-13',
        'startTime': '2023-10-14', 'stopTime': '2030-01-01', 'stepSize': '10d',
        'color': '#f472b6', 'modelId': '', 'spanMeters': 24.8,
        'description': 'Solar-electric spacecraft en route to explore the metal-rich main-belt asteroid 16 Psyche.',
    },
    {
        'spkid': -64, 'name': 'OSIRIS-APEX', 'agency': 'NASA',
        'category': 'small-body', 'centerBody': 'sun', 'launchDate': '2016-09-08',
        'startTime': '2023-09-25', 'stopTime': '2029-10-01', 'stepSize': '10d',
        'color': '#fb7185', 'modelId': 'osiris', 'spanMeters': 6.2,
        'description': 'Former OSIRIS-REx sample-return craft now en route to rendezvous with asteroid Apophis in 2029.',
    },
    {
        'spkid': -91, 'name': 'Hera', 'agency': 'ESA',
        'category': 'small-body', 'centerBody': 'sun', 'launchDate': '2024-10-07',
        'startTime': '2024-10-08', 'stopTime': '2027-06-01', 'stepSize': '6d',
        'color': '#34d399', 'modelId': '', 'spanMeters': 11.5,
        'description': 'ESA planetary defense mission arriving at the Didymos–Dimorphos binary asteroid system.',
    },
    {
        'spkid': -61, 'name': 'Juno', 'agency': 'NASA / JPL',
        'category': 'planetary', 'centerBody': 'jupiter', 'launchDate': '2011-08-05',
        'startTime': '2025-01-01', 'stopTime': '2027-01-01', 'stepSize': '12h',
        'color': '#f59e0b', 'modelId': 'juno', 'spanMeters': 20.0,
        'description': 'Polar-orbiting Jupiter mission probing the giant planet’s interior, magnetosphere, and Galilean moons.',
    },
    {
        'spkid': -74, 'name': 'Mars Reconnaissance Orbiter (MRO)', 'agency': 'NASA / JPL',
        'category': 'planetary', 'centerBody': 'mars', 'launchDate': '2005-08-12',
        'startTime': '2026-11-20', 'stopTime': '2026-12-15', 'stepSize': '15m',
        'color': '#fb923c', 'modelId': 'mro', 'spanMeters': 13.6,
        'description': 'High-resolution Mars orbiter mapping the Red Planet and relaying surface rover communications.',
    },
    # International ESA, JAXA, ISRO, KARI, UAE & Lunar Missions
    {
        'spkid': -121, 'name': 'BepiColombo', 'agency': 'ESA / JAXA',
        'category': 'planetary', 'centerBody': 'sun', 'launchDate': '2018-10-20',
        'startTime': '2024-01-01', 'stopTime': '2027-06-01', 'stepSize': '4d',
        'color': '#a8a29e', 'modelId': '', 'spanMeters': 30.0,
        'description': 'Joint ESA/JAXA dual-orbiter mission completing its cruise and orbit insertion at Mercury.',
    },
    {
        'spkid': -37, 'name': 'Hayabusa2#', 'agency': 'JAXA',
        'category': 'small-body', 'centerBody': 'sun', 'launchDate': '2014-12-03',
        'startTime': '2021-01-01', 'stopTime': '2031-08-01', 'stepSize': '15d',
        'color': '#38bdf8', 'modelId': '', 'spanMeters': 6.0,
        'description': 'JAXA Ryugu sample-return spacecraft on its extended mission toward fast-rotating asteroid 1998 KY26.',
    },
    {
        'spkid': -239, 'name': 'MMX (Martian Moons eXploration)', 'agency': 'JAXA',
        'category': 'planetary', 'centerBody': 'sun', 'launchDate': '2026-10-01',
        'startTime': '2026-10-05', 'stopTime': '2031-08-01', 'stepSize': '10d',
        'color': '#e879f9', 'modelId': '', 'spanMeters': 9.0,
        'description': 'JAXA mission to explore Mars’s moons Phobos and Deimos and return a sample from Phobos.',
    },
    {
        'spkid': -156, 'name': 'Aditya-L1', 'agency': 'ISRO',
        'category': 'observatory', 'centerBody': 'earth', 'launchDate': '2023-09-02',
        'startTime': '2024-01-01', 'stopTime': '2028-01-01', 'stepSize': '5d',
        'color': '#f97316', 'modelId': '', 'spanMeters': 4.5,
        'description': 'India’s first solar observatory, monitoring the solar corona and space weather from Sun–Earth L1.',
    },
    {
        'spkid': -41, 'name': 'Mars Express', 'agency': 'ESA',
        'category': 'planetary', 'centerBody': 'mars', 'launchDate': '2003-06-02',
        'startTime': '2026-11-20', 'stopTime': '2026-12-15', 'stepSize': '30m',
        'color': '#60a5fa', 'modelId': '', 'spanMeters': 12.0,
        'description': 'ESA’s long-lived Mars orbiter imaging the Martian surface (HRSC) and sounding subsurface water ice.',
    },
    {
        'spkid': -143, 'name': 'ExoMars Trace Gas Orbiter', 'agency': 'ESA',
        'category': 'planetary', 'centerBody': 'mars', 'launchDate': '2016-03-14',
        'startTime': '2026-11-20', 'stopTime': '2026-12-15', 'stepSize': '15m',
        'color': '#2dd4bf', 'modelId': '', 'spanMeters': 17.5,
        'description': 'ESA Mars orbiter studying atmospheric trace gases and providing data relay for Mars surface missions.',
    },
    {
        'spkid': -62, 'name': 'Hope (Emirates Mars Mission)', 'agency': 'UAE / MBRSC',
        'category': 'planetary', 'centerBody': 'mars', 'launchDate': '2020-07-19',
        'startTime': '2026-11-15', 'stopTime': '2026-12-15', 'stepSize': '2h',
        'color': '#f43f5e', 'modelId': '', 'spanMeters': 7.9,
        'description': 'UAE high-altitude elliptical Mars orbiter capturing full-disk weather and atmospheric dynamics.',
    },
    {
        'spkid': -152, 'name': 'Chandrayaan-2 Orbiter', 'agency': 'ISRO',
        'category': 'planetary', 'centerBody': 'moon', 'launchDate': '2019-07-22',
        'startTime': '2026-11-25', 'stopTime': '2026-12-10', 'stepSize': '15m',
        'color': '#facc15', 'modelId': '', 'spanMeters': 6.0,
        'description': 'ISRO’s active polar lunar orbiter mapping lunar mineralogy, water ice, and high-resolution topography.',
    },
    {
        'spkid': -155, 'name': 'Danuri (KPLO)', 'agency': 'KARI',
        'category': 'planetary', 'centerBody': 'moon', 'launchDate': '2022-08-04',
        'startTime': '2026-11-25', 'stopTime': '2026-12-10', 'stepSize': '15m',
        'color': '#818cf8', 'modelId': '', 'spanMeters': 6.3,
        'description': 'South Korea’s Korea Pathfinder Lunar Orbiter mapping permanently shadowed polar craters.',
    },
    {
        'spkid': -85, 'name': 'Lunar Reconnaissance Orbiter (LRO)', 'agency': 'NASA',
        'category': 'planetary', 'centerBody': 'moon', 'launchDate': '2009-06-18',
        'startTime': '2026-11-25', 'stopTime': '2026-12-10', 'stepSize': '15m',
        'color': '#cbd5e1', 'modelId': 'lro', 'spanMeters': 4.3,
        'description': 'NASA lunar orbiter that produced the global LOLA laser-altimetry topography and LROC surface maps.',
    },
]

SOE_RE = re.compile(r'\$\$SOE\s*(.*?)\s*\$\$EOE', re.S)
BOUND_PRIOR_RE = re.compile(r'prior to A\.D\.\s+(\d{4}-[A-Za-z]{3}-\d{2})')
BOUND_AFTER_RE = re.compile(r'after A\.D\.\s+(\d{4}-[A-Za-z]{3}-\d{2})')

MONTH_MAP = {
    'Jan': '01', 'Feb': '02', 'Mar': '03', 'Apr': '04', 'May': '05', 'Jun': '06',
    'Jul': '07', 'Aug': '08', 'Sep': '09', 'Oct': '10', 'Nov': '11', 'Dec': '12',
}


def horizons_date_to_iso(d: str) -> str:
    y, mon, day = d.split('-')
    return f'{y}-{MONTH_MAP[mon.title()]}-{day}'


def query_horizons_vectors(spkid: int, center: str, start: str, stop: str, step: str) -> str:
    params = {
        'format': 'json',
        'COMMAND': f"'{spkid}'",
        'OBJ_DATA': "'NO'",
        'MAKE_EPHEM': "'YES'",
        'EPHEM_TYPE': "'VECTORS'",
        'CENTER': f"'{center}'",
        'REF_PLANE': "'ECLIPTIC'",
        'REF_SYSTEM': "'ICRF'",
        'OUT_UNITS': "'AU-D'",
        'VEC_TABLE': "'2'",
        'CSV_FORMAT': "'YES'",
        'START_TIME': f"'{start}'",
        'STOP_TIME': f"'{stop}'",
        'STEP_SIZE': f"'{step}'",
    }
    url = HORIZONS_URL + '?' + urllib.parse.urlencode(params)
    req = urllib.request.Request(url, headers={'User-Agent': USER_AGENT})
    with urllib.request.urlopen(req, timeout=45) as resp:
        payload = json.loads(resp.read().decode('utf-8'))
    return payload.get('result', '')


def parse_csv_vectors(result_text: str) -> list[list[float]]:
    m = SOE_RE.search(result_text)
    if not m:
        return []
    rows: list[list[float]] = []
    for line in m.group(1).splitlines():
        line = line.strip()
        if not line:
            continue
        parts = [p.strip() for p in line.split(',')]
        if len(parts) < 8:
            continue
        try:
            jd = float(parts[0])
            ex, ey, ez = float(parts[2]), float(parts[3]), float(parts[4])
            vx, vy, vz = float(parts[5]), float(parts[6]), float(parts[7])
        except ValueError:
            continue
        # Convert J2000 ecliptic (ex, ey, ez) -> SolarSystemExplorer scene (ex, ez, -ey)
        rows.append([
            round(jd, 6),
            round(ex, 8), round(ez, 8), round(-ey, 8),
            round(vx, 9), round(vz, 9), round(-vy, 9),
        ])
    return rows


def fetch_probe_samples(spec: dict, offline: bool, force: bool = False) -> list[list[float]]:
    CACHE.mkdir(parents=True, exist_ok=True)
    spkid = spec['spkid']
    cache_path = CACHE / f'probe_{spkid}.json'
    if offline:
        if not cache_path.exists():
            raise FileNotFoundError(f'Missing cached probe {cache_path}')
        return json.loads(cache_path.read_text(encoding='utf-8'))
    if not force and cache_path.exists() and (time.time() - cache_path.stat().st_mtime) < 7200.0:
        return json.loads(cache_path.read_text(encoding='utf-8'))

    center = CENTER_CODES[spec['centerBody']]
    start = spec['startTime']
    stop = spec['stopTime']
    step = spec['stepSize']

    # Try up to 3 times, automatically clamping to Horizons SPK coverage bounds if needed
    for _ in range(3):
        result = query_horizons_vectors(spkid, center, start, stop, step)
        samples = parse_csv_vectors(result)
        if samples:
            cache_path.write_text(json.dumps(samples, separators=(',', ':')), encoding='utf-8')
            time.sleep(0.25)
            return samples
        m_prior = BOUND_PRIOR_RE.search(result)
        m_after = BOUND_AFTER_RE.search(result)
        changed = False
        if m_prior:
            new_start = horizons_date_to_iso(m_prior.group(1))
            if new_start != start:
                start = new_start
                changed = True
        if m_after:
            new_stop = horizons_date_to_iso(m_after.group(1))
            if new_stop != stop:
                stop = new_stop
                changed = True
        if not changed:
            print(f'WARN: Horizons returned no vectors for {spec["name"]} ({spkid})')
            return []
        time.sleep(0.25)
    return []


def main() -> None:
    parser = argparse.ArgumentParser(description='Build baked JPL Horizons space probe trajectory catalog.')
    parser.add_argument('--offline', action='store_true', help='Reuse cached Horizons JSON in .terrain-cache/probes')
    args = parser.parse_args()

    probes_out: list[dict] = []
    for spec in PROBES:
        try:
            samples = fetch_probe_samples(spec, offline=args.offline)
        except Exception as exc:
            print(f'WARN: failed to fetch {spec["name"]} ({spec["spkid"]}): {exc}')
            continue
        if len(samples) < 2:
            print(f'SKIP: {spec["name"]} ({spec["spkid"]}) has < 2 samples')
            continue
        probes_out.append({
            'id': f'probe:{spec["spkid"]}',
            'spkid': spec['spkid'],
            'name': spec['name'],
            'agency': spec['agency'],
            'category': spec['category'],
            'centerBody': spec['centerBody'],
            'launchDate': spec['launchDate'],
            'description': spec['description'],
            'color': spec['color'],
            'modelId': spec['modelId'],
            'spanMeters': spec['spanMeters'],
            'startJd': samples[0][0],
            'endJd': samples[-1][0],
            'samples': samples,
        })
        print(
            f'  {spec["name"]:<35} center={spec["centerBody"]:<8} '
            f'samples={len(samples):>4} JD=[{samples[0][0]:.1f}, {samples[-1][0]:.1f}]'
        )

    if not probes_out:
        raise RuntimeError('No probe trajectories built')

    generated_at = datetime.now(tz=timezone.utc).isoformat().replace('+00:00', 'Z')
    payload = {
        'schema': 1,
        'source': 'NASA/JPL Horizons (J2000 Ecliptic State Vectors)',
        'url': 'https://ssd.jpl.nasa.gov/horizons/',
        'generatedAt': generated_at,
        'probes': probes_out,
    }

    OUT.mkdir(parents=True, exist_ok=True)
    gz_path = OUT / 'probes.json.gz'
    raw_bytes = json.dumps(payload, separators=(',', ':'), ensure_ascii=True).encode('utf-8')
    gz_bytes = gzip.compress(raw_bytes, compresslevel=9, mtime=0)
    gz_path.write_bytes(gz_bytes)
    sha256 = hashlib.sha256(gz_bytes).hexdigest()

    manifest_path = OUT / 'manifest.json'
    manifest = json.loads(manifest_path.read_text(encoding='utf-8')) if manifest_path.exists() else {}
    manifest['probes'] = {
        'file': 'probes.json.gz',
        'schema': 1,
        'count': len(probes_out),
        'generatedAt': generated_at,
        'bytes': len(gz_bytes),
        'sha256': sha256,
        'source': payload['source'],
        'url': payload['url'],
    }
    manifest_path.write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
    print(f'Wrote {gz_path} ({len(probes_out)} active space probes, {len(gz_bytes) / 1024:.1f} KiB gz)')


if __name__ == '__main__':
    main()
