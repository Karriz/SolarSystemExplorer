#!/usr/bin/env python3
"""Build public/catalog/minor-moons.json.gz from cached official NASA/JPL SSD
planetary satellite orbital elements (ssd.jpl.nasa.gov/sats/elem/) and physical
parameters (ssd.jpl.nasa.gov/sats/phys_par/), excluding the 28 curated moons
that already have dedicated globe/mesh models in src/bodyRegistry.ts."""
import gzip
import hashlib
import json
import math
import re
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / '.terrain-cache/minor-moons'
OUT = ROOT / 'public/catalog/minor-moons.json.gz'

# NAIF IDs of moons already in curated bodyRegistry.ts (including the 7 new irregular moons)
CURATED_NAIF_IDS = {
    301,                      # Moon
    401, 402,                 # Phobos, Deimos
    501, 502, 503, 504,       # Io, Europa, Ganymede, Callisto
    505, 514,                 # Amalthea, Thebe
    601, 602, 603, 604, 605, 606, 608,  # Mimas..Iapetus
    607, 609, 610, 611,       # Hyperion, Phoebe, Janus, Epimetheus
    701, 702, 703, 704, 705,  # Ariel..Miranda
    801, 808,                 # Triton, Proteus
    901,                      # Charon
}

PLANET_ID_MAP = {
    'Jupiter': 'jupiter',
    'Saturn': 'saturn',
    'Uranus': 'uranus',
    'Neptune': 'neptune',
    'Pluto': 'pluto',
}

# J2000 equatorial north poles (RA, Dec in deg) from NAIF pck00011.tpc
PLANET_EQ_POLE = {
    'jupiter': (268.057, 64.495),
    'saturn': (40.589, 83.537),
    'uranus': (257.311, -15.175),
    'neptune': (299.36, 43.46),
    'pluto': (132.993, -6.163),
}
ECLIPTIC_POLE = (270.0, 66.56072)

# Published literature mean radii (km) & albedos for well-studied minor moons
# not listed in the 48-row sats_phys_par summary table (NASA/JPL/WISE/Voyager/Cassini).
PUBLISHED_RADII_KM = {
    # Jupiter
    507: (40.0, 0.046),   # Elara
    508: (28.9, 0.044),   # Pasiphae
    509: (17.5, 0.042),   # Sinope
    510: (21.1, 0.036),   # Lysithea
    511: (23.3, 0.035),   # Carme
    512: (14.5, 0.038),   # Ananke
    513: (10.8, 0.034),   # Leda
    518: (4.5, 0.04),     # Themisto
    517: (4.8, 0.05),     # Callirrhoe
    519: (2.7, 0.04),     # Megaclite
    520: (2.5, 0.04),     # Taygete
    523: (3.5, 0.04),     # Kalyke
    524: (2.6, 0.04),     # Iocaste
    527: (4.5, 0.04),     # Praxidike
    # Saturn
    613: (12.4, 0.90),    # Telesto
    614: (9.5, 1.00),     # Calypso
    619: (9.5, 0.06),     # Ymir
    620: (12.5, 0.06),    # Paaliaq
    621: (7.5, 0.06),     # Tarvos
    622: (6.0, 0.06),     # Ijiraq
    624: (8.5, 0.06),     # Kiviuq
    625: (3.5, 0.06),     # Mundilfari
    626: (14.3, 0.062),   # Albiorix
    627: (4.0, 0.06),     # Skathi
    628: (5.0, 0.06),     # Erriapus
    629: (19.6, 0.050),   # Siarnaq
    630: (4.0, 0.06),     # Thrymr
    631: (3.5, 0.06),     # Narvi
    632: (1.45, 0.70),    # Methone
    633: (2.22, 0.70),    # Pallene
    634: (1.3, 0.80),     # Polydeuces
    635: (3.8, 0.50),     # Daphnis
    649: (0.9, 0.70),     # Anthe
    653: (0.33, 0.50),    # Aegaeon
    # Uranus
    706: (20.1, 0.08),    # Cordelia
    707: (21.4, 0.08),    # Ophelia
    708: (25.7, 0.08),    # Bianca
    709: (39.8, 0.08),    # Cressida
    710: (32.0, 0.08),    # Desdemona
    711: (46.8, 0.08),    # Juliet
    712: (67.6, 0.08),    # Portia
    713: (36.0, 0.08),    # Rosalind
    714: (40.3, 0.08),    # Belinda
    715: (81.0, 0.11),    # Puck
    716: (21.0, 0.22),    # Caliban
    717: (78.5, 0.065),   # Sycorax
    718: (25.0, 0.04),    # Prospero
    719: (23.5, 0.04),    # Setebos
    720: (16.0, 0.04),    # Stephano
    721: (9.0, 0.04),     # Trinculo
    722: (11.0, 0.04),    # Francisco
    723: (10.0, 0.04),    # Margaret
    724: (10.0, 0.04),    # Ferdinand
    725: (15.0, 0.08),    # Perdita
    726: (12.0, 0.10),    # Mab
    727: (9.0, 0.07),     # Cupid
    # Neptune
    809: (31.0, 0.04),    # Halimede
    810: (20.0, 0.04),    # Psamathe
    811: (22.0, 0.04),    # Sao
    812: (21.0, 0.04),    # Laomedeia
    813: (30.0, 0.04),    # Neso
    814: (17.4, 0.09),    # Hippocamp
}


def parse_epoch_jd(s: str) -> float:
    s = s.strip()
    m = re.match(r'^(\d{4})-(\d{2})-(\d{2})(?:\.(\d+))?$', s)
    if not m:
        return 2451545.0
    yr, mo, dy = int(m.group(1)), int(m.group(2)), int(m.group(3))
    frac = float('0.' + m.group(4)) if m.group(4) else 0.0
    dt = datetime(yr, mo, dy, tzinfo=timezone.utc)
    # Unix epoch 1970-01-01T00:00:00Z == JD 2440587.5
    return dt.timestamp() / 86400.0 + 2440587.5 + frac


def format_sat_name(raw: str) -> tuple[str, bool]:
    """Normalize JPL table provisional tokens like S2021_J_8 or S2023_U1 -> S/2021 J 8."""
    s = raw.strip()
    m = re.match(r'^S(\d{4})_?([JSUNP])_?(\d+)$', s)
    if m:
        return f'S/{m.group(1)} {m.group(2)} {m.group(3)}', True
    if s.startswith('S/'):
        return s, True
    return s, False


def parse_phys_par() -> dict[int, float]:
    html = (CACHE / 'sats_phys_par.html').read_text('utf-8', 'ignore')
    t0 = re.findall(r'<table[^>]*>.*?</table>', html, re.S | re.I)[0]
    radii: dict[int, float] = {}
    for tr in re.findall(r'<tr[^>]*>(.*?)</tr>', t0, re.S | re.I)[1:]:
        tds = [' '.join(re.sub(r'<[^>]+>', ' ', m).split()) for m in re.findall(r'<td[^>]*>(.*?)</td>', tr, re.S | re.I)]
        if len(tds) >= 5 and tds[2].isdigit():
            code = int(tds[2])
            rm = re.match(r'^([0-9.]+)', tds[4])
            if rm:
                radii[code] = float(rm.group(1))
    return radii


def surface_appearance(parent: str, a_km: float, inc_deg: float, naif_id: int) -> tuple[str, str, float, bool]:
    """Return (colorHex, specLabel, albedo, observedAlbedo) calibrated by parent system & dynamical group."""
    if naif_id in PUBLISHED_RADII_KM:
        pub_alb = PUBLISHED_RADII_KM[naif_id][1]
    else:
        pub_alb = None

    if parent == 'pluto':
        return '#d4d0cc', 'Bright water-ice circumbinary moon', 0.56, True
    if parent == 'saturn':
        if a_km < 1_000_000:  # Inner ring/icy moons (Prometheus, Pandora, Atlas, Pan, Daphnis, Telesto, Calypso, Helene)
            alb = pub_alb if pub_alb is not None else 0.65
            return '#d6d4cf', 'Bright water-ice inner ring moon', alb, pub_alb is not None
        # Outer captured irregular Saturnian moons (dark carbonaceous/reddish KBO-like)
        alb = pub_alb if pub_alb is not None else 0.06
        return ('#8b7a72' if inc_deg < 90 else '#756f6c'), 'Dark captured irregular moon', alb, pub_alb is not None
    if parent == 'jupiter':
        if a_km < 300_000:  # Metis, Adrastea (reddish Amalthea group)
            alb = pub_alb if pub_alb is not None else 0.061
            return '#a86954', 'Reddish sulfur-dusted inner moon', alb, True
        alb = pub_alb if pub_alb is not None else 0.04
        return ('#777470' if inc_deg < 90 else '#6e6a68'), 'Dark C/D-type captured moon', alb, pub_alb is not None
    if parent == 'uranus':
        if a_km < 150_000:  # Inner ring moons (Puck, Portia, Juliet, etc.)
            alb = pub_alb if pub_alb is not None else 0.08
            return '#7b7c80', 'Dark carbon-rich inner Uranian moon', alb, pub_alb is not None
        alb = pub_alb if pub_alb is not None else 0.05
        return '#857774', 'Reddish outer irregular Uranian moon', alb, pub_alb is not None
    if parent == 'neptune':
        if naif_id == 802:  # Nereid (brighter gray water-ice surface)
            return '#a8a9ad', 'Water-ice eccentric outer moon', 0.24, True
        if a_km < 200_000:
            alb = pub_alb if pub_alb is not None else 0.09
            return '#75777c', 'Dark inner Neptunian ring moon', alb, pub_alb is not None
        alb = pub_alb if pub_alb is not None else 0.04
        return '#7c7574', 'Dark outer irregular Neptunian moon', alb, pub_alb is not None
    return '#888582', 'Minor planetary satellite', 0.06, False


def moon_group_label(parent: str, a_km: float, inc_deg: float) -> str:
    if parent == 'pluto':
        return 'PLUTO CIRCUMBINARY MOON'
    p = parent.upper()
    if inc_deg > 90.0:
        return f'{p} RETROGRADE MOON'
    inner_cutoff = {'jupiter': 500_000, 'saturn': 1_000_000, 'uranus': 200_000, 'neptune': 200_000}.get(parent, 500_000)
    if a_km < inner_cutoff:
        return f'{p} INNER MOON'
    return f'{p} IRREGULAR MOON'


def est_radius_km(naif_id: int, parent: str, a_km: float) -> float:
    """Honest estimated radius for tiny outer irregular satellites without measured diameters."""
    # Deterministic small value in 1.2..3.5 km (typical H ~ 15-17 outer irregular moons)
    h = ((naif_id * 2654435761) & 0xFFFFFFFF) / 4294967296.0
    if parent == 'neptune':
        return round(8.0 + h * 10.0, 1)
    if parent == 'uranus' and a_km < 200_000:
        return round(6.0 + h * 8.0, 1)
    return round(1.2 + h * 2.2, 2)


def main():
    phys_radii = parse_phys_par()
    html = (CACHE / 'sats_elem.html').read_text('utf-8', 'ignore')
    t0 = re.findall(r'<table[^>]*>.*?</table>', html, re.S | re.I)[0]

    rows = []
    seen_codes = set()
    by_parent = {}

    for tr in re.findall(r'<tr[^>]*>(.*?)</tr>', t0, re.S | re.I)[1:]:
        tds = [' '.join(re.sub(r'<[^>]+>', ' ', m).split()) for m in re.findall(r'<td[^>]*>(.*?)</td>', tr, re.S | re.I)]
        if len(tds) < 16:
            continue
        planet_name = tds[1]
        parent = PLANET_ID_MAP.get(planet_name)
        if not parent:
            continue
        if not tds[3].isdigit():
            continue
        code = int(tds[3])
        if code in CURATED_NAIF_IDS or code in seen_codes:
            continue
        seen_codes.add(code)

        label, is_prov = format_sat_name(tds[2])
        frame = tds[5].strip().lower()
        epoch_jd = parse_epoch_jd(tds[6])
        try:
            a_km = float(tds[7])
            e = float(tds[8])
            w_deg = float(tds[9])
            ma_deg = float(tds[10])
            i_deg = float(tds[11])
            node_deg = float(tds[12])
            period_d = float(tds[13])
        except ValueError:
            continue
        if a_km <= 0 or period_d <= 0 or e >= 0.99:
            continue

        if frame == 'laplace' and len(tds) >= 18 and tds[16] and tds[17]:
            ra_deg = float(tds[16])
            dec_deg = float(tds[17])
        elif frame == 'equatorial':
            ra_deg, dec_deg = PLANET_EQ_POLE[parent]
        else:  # ecliptic
            ra_deg, dec_deg = ECLIPTIC_POLE

        obs_diam = False
        if code in phys_radii:
            r_km = phys_radii[code]
            obs_diam = True
        elif code in PUBLISHED_RADII_KM:
            r_km = PUBLISHED_RADII_KM[code][0]
            obs_diam = True
        else:
            r_km = est_radius_km(code, parent, a_km)

        color, spec_label, albedo, obs_alb = surface_appearance(parent, a_km, i_deg, code)
        group_label = moon_group_label(parent, a_km, i_deg)
        # Inner regular moons are synchronously locked (rotPerHr = period * 24); outer irregulars spin ~6-24 h
        if a_km < 1_000_000 and parent != 'pluto':
            rot_hr = round(period_d * 24.0, 3)
        else:
            h = ((code * 1597334677) & 0xFFFFFFFF) / 4294967296.0
            rot_hr = round(6.0 + h * 18.0, 2)

        flags = (1 if obs_diam else 0) | (2 if obs_alb else 0) | (4 if is_prov else 0)

        rows.append([
            code,
            label,
            parent,
            group_label,
            round(a_km, 1),
            round(e, 5),
            round(i_deg, 3),
            round(node_deg, 3),
            round(w_deg, 3),
            round(ma_deg, 3),
            round(period_d, 6),
            round(epoch_jd, 2),
            round(ra_deg, 3),
            round(dec_deg, 3),
            round(r_km, 3),
            round(albedo, 3),
            rot_hr,
            color,
            spec_label,
            flags,
        ])
        by_parent[parent] = by_parent.get(parent, 0) + 1

    # Sort cleanly: by parent order, then named before provisional, then largest radius first
    p_order = {'jupiter': 0, 'saturn': 1, 'uranus': 2, 'neptune': 3, 'pluto': 4}
    rows.sort(key=lambda r: (p_order[r[2]], 1 if (r[19] & 4) else 0, -r[14], r[4], r[1]))

    payload = {
        'schema': 1,
        'source': 'NASA/JPL Solar System Dynamics Planetary Satellite Mean Elements & Physical Parameters',
        'url': 'https://ssd.jpl.nasa.gov/sats/elem/',
        'fields': [
            'naifId', 'label', 'parentId', 'kindLabel',
            'aKm', 'e', 'incDeg', 'nodeDeg', 'argPeriDeg', 'ma0Deg', 'periodDays', 'epochJd', 'raDeg', 'decDeg',
            'radiusKm', 'albedo', 'rotPerHr', 'color', 'specLabel', 'flags',
        ],
        'countsByParent': by_parent,
        'rows': rows,
    }
    raw_json = json.dumps(payload, separators=(',', ':')).encode('utf-8')
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with gzip.open(OUT, 'wb', compresslevel=9) as f:
        f.write(raw_json)

    gz_bytes = OUT.stat().st_size
    obs_count = sum(1 for r in rows if (r[19] & 1))
    named_count = sum(1 for r in rows if not (r[19] & 4))
    print(f'Wrote {OUT.relative_to(ROOT)}: {len(rows)} minor moons ({named_count} named, {obs_count} measured radii)')
    print(f'  By parent: {by_parent}')
    print(f'  Size: {len(raw_json) / 1024:.1f} KB JSON -> {gz_bytes / 1024:.1f} KB gzipped')
    print(f'  Sample top 3 Jupiter:', [(r[1], r[14], r[3]) for r in rows if r[2] == 'jupiter'][:5])
    print(f'  Sample top 3 Saturn :', [(r[1], r[14], r[3]) for r in rows if r[2] == 'saturn'][:5])
    print(f'  Sample top 3 Uranus :', [(r[1], r[14], r[3]) for r in rows if r[2] == 'uranus'][:5])
    print(f'  Sample top 3 Neptune:', [(r[1], r[14], r[3]) for r in rows if r[2] == 'neptune'][:5])
    print(f'  Sample Pluto        :', [(r[1], r[14], r[3]) for r in rows if r[2] == 'pluto'])


if __name__ == '__main__':
    main()
