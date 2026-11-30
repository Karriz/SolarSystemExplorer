#!/usr/bin/env python3
"""Build the baked planetary landing sites & rover tracks catalog.

Pulls live official NASA JPL MMGIS GeoJSON traverse & waypoint feeds for
Perseverance (M20) and Curiosity (MSL), combines them with curated LROC/IAU
coordinates and milestone traverses for Moon (Apollo 11-17 + LRV tracks, Luna,
Surveyor, Lunokhod, Chang'e 3-6, Chandrayaan-3, SLIM), Mars (Ingenuity,
Opportunity, Spirit, InSight, Zhurong, Phoenix, Pathfinder, Viking 1-2),
Titan (Huygens), Venus (Venera 7, 13), and small bodies (Philae, Hayabusa2,
OSIRIS-REx, DART), and writes:
  - public/catalog/surface-missions.json.gz
  - updates public/catalog/manifest.json
"""
import argparse
from datetime import datetime, timezone
import gzip
import hashlib
import json
import math
from pathlib import Path
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / '.terrain-cache/surface-missions'
OUT = ROOT / 'public/catalog'
USER_AGENT = 'SolarSystemExplorer/0.1 (static-catalog-builder)'

MMGIS_URLS = {
    'm20_traverse': 'https://mars.nasa.gov/mmgis-maps/M20/Layers/json/M20_traverse.json',
    'm20_waypoints': 'https://mars.nasa.gov/mmgis-maps/M20/Layers/json/M20_waypoints.json',
    'msl_traverse': 'https://mars.nasa.gov/mmgis-maps/MSL/Layers/json/MSL_traverse.json',
    'msl_waypoints': 'https://mars.nasa.gov/mmgis-maps/MSL/Layers/json/MSL_waypoints.json',
}


def norm_lon(lon: float) -> float:
    return ((lon + 180.0) % 360.0) - 180.0


def fetch_json(key: str, offline: bool) -> dict:
    CACHE.mkdir(parents=True, exist_ok=True)
    path = CACHE / f'{key}.json'
    if offline:
        if not path.exists():
            raise FileNotFoundError(f'Missing cached MMGIS file {path}')
        return json.loads(path.read_text(encoding='utf-8'))
    req = urllib.request.Request(MMGIS_URLS[key], headers={'User-Agent': USER_AGENT})
    with urllib.request.urlopen(req, timeout=30) as resp:
        text = resp.read().decode('utf-8')
    path.write_text(text, encoding='utf-8')
    return json.loads(text)


def extract_mmgis_track(traverse_geojson: dict, waypoints_geojson: dict, max_points: int = 450) -> dict:
    raw_pts: list[tuple[float, float]] = []
    total_m = 0.0
    max_sol = 0

    for feat in traverse_geojson.get('features', []):
        props = feat.get('properties') or {}
        sol = props.get('sol') or props.get('SOL') or 0
        try:
            max_sol = max(max_sol, int(sol))
        except (TypeError, ValueError):
            pass
        length = props.get('length') or props.get('Length') or 0
        try:
            total_m += float(length)
        except (TypeError, ValueError):
            pass
        geom = feat.get('geometry') or {}
        gtype = geom.get('type')
        coords = geom.get('coordinates') or []
        lines = [coords] if gtype == 'LineString' else coords if gtype == 'MultiLineString' else []
        for line in lines:
            for c in line:
                if len(c) >= 2:
                    lon, lat = norm_lon(float(c[0])), float(c[1])
                    if not raw_pts or abs(lat - raw_pts[-1][0]) > 1e-6 or abs(lon - raw_pts[-1][1]) > 1e-6:
                        raw_pts.append((lat, lon))

    # Extract latest rover position & sol from waypoints
    latest_lat, latest_lon = (raw_pts[-1][0], raw_pts[-1][1]) if raw_pts else (0.0, 0.0)
    landing_lat, landing_lon = (raw_pts[0][0], raw_pts[0][1]) if raw_pts else (0.0, 0.0)
    wpts = waypoints_geojson.get('features', [])
    if wpts:
        first_c = (wpts[0].get('geometry') or {}).get('coordinates') or []
        last_c = (wpts[-1].get('geometry') or {}).get('coordinates') or []
        if len(first_c) >= 2:
            landing_lat, landing_lon = float(first_c[1]), norm_lon(float(first_c[0]))
        if len(last_c) >= 2:
            latest_lat, latest_lon = float(last_c[1]), norm_lon(float(last_c[0]))
        for w in wpts:
            s = (w.get('properties') or {}).get('sol') or 0
            try:
                max_sol = max(max_sol, int(s))
            except (TypeError, ValueError):
                pass

    # Downsample uniformly while preserving start and end points
    if len(raw_pts) > max_points:
        step = (len(raw_pts) - 1) / (max_points - 1)
        sampled = [raw_pts[int(round(i * step))] for i in range(max_points)]
    else:
        sampled = raw_pts

    track = [[round(lat, 5), round(lon, 5)] for lat, lon in sampled]
    return {
        'landingLat': round(landing_lat, 5),
        'landingLon': round(landing_lon, 5),
        'lat': round(latest_lat, 5),
        'lon': round(latest_lon, 5),
        'distanceKm': round(total_m / 1000.0, 2),
        'latestSol': max_sol,
        'track': track,
    }


def curated_missions(m20: dict | None, msl: dict | None) -> list[dict]:
    missions: list[dict] = []

    # --- MARS ---
    if m20:
        missions.append({
            'id': 'site:perseverance', 'name': 'Perseverance (Mars 2020)', 'body': 'mars',
            'kind': 'rover', 'status': 'active', 'agency': 'NASA / JPL',
            'landedDate': '2021-02-18', 'siteName': 'Jezero Crater',
            'lat': m20['lat'], 'lon': m20['lon'],
            'landingLat': m20['landingLat'], 'landingLon': m20['landingLon'],
            'distanceKm': m20['distanceKm'], 'latestSol': m20['latestSol'],
            'color': '#ff9f1c', 'modelId': 'perseverance', 'spanMeters': 3.0,
            'description': 'Nuclear-powered astrobiology rover exploring Jezero Crater’s ancient river delta and caching Mars rock samples.',
            'source': 'NASA/JPL Mars 2020 MMGIS',
            'track': m20['track'],
        })
    if msl:
        missions.append({
            'id': 'site:curiosity', 'name': 'Curiosity (MSL)', 'body': 'mars',
            'kind': 'rover', 'status': 'active', 'agency': 'NASA / JPL',
            'landedDate': '2012-08-06', 'siteName': 'Gale Crater (Mount Sharp)',
            'lat': msl['lat'], 'lon': msl['lon'],
            'landingLat': msl['landingLat'], 'landingLon': msl['landingLon'],
            'distanceKm': msl['distanceKm'], 'latestSol': msl['latestSol'],
            'color': '#f59e0b', 'modelId': '', 'spanMeters': 3.0,
            'description': 'Mars Science Laboratory rover climbing Mount Sharp inside Gale Crater since 2012.',
            'source': 'NASA/JPL MSL MMGIS',
            'track': msl['track'],
        })

    missions.extend([
        {
            'id': 'site:ingenuity', 'name': 'Ingenuity Helicopter', 'body': 'mars',
            'kind': 'helicopter', 'status': 'historical', 'agency': 'NASA / JPL',
            'landedDate': '2021-02-18', 'siteName': 'Jezero Crater (Valinor Hills)',
            'lat': 18.5110, 'lon': 77.3670, 'landingLat': 18.4447, 'landingLon': 77.4509,
            'distanceKm': 17.0, 'color': '#38bdf8', 'modelId': 'ingenuity', 'spanMeters': 1.2,
            'description': 'First aircraft to achieve powered, controlled flight on another planet (72 flights, 17.0 km total).',
            'source': 'NASA/JPL Flight Log',
            'track': [[18.4447, 77.4509], [18.438, 77.452], [18.452, 77.440], [18.468, 77.425], [18.485, 77.401], [18.501, 77.382], [18.5110, 77.3670]],
        },
        {
            'id': 'site:opportunity', 'name': 'Opportunity (MER-B)', 'body': 'mars',
            'kind': 'rover', 'status': 'historical', 'agency': 'NASA / JPL',
            'landedDate': '2004-01-25', 'siteName': 'Meridiani Planum / Endeavour Crater',
            'lat': -2.2750, 'lon': norm_lon(354.7380), 'landingLat': -1.9462, 'landingLon': norm_lon(354.4734),
            'distanceKm': 45.16, 'color': '#fb923c', 'modelId': '', 'spanMeters': 2.3,
            'description': 'Record-setting Mars rover that drove 45.16 km from Eagle Crater to the rim of Endeavour Crater (2004–2018).',
            'source': 'NASA/JPL MER Traverse Milestones',
            'track': [
                [-1.9462, norm_lon(354.4734)], [-1.9510, norm_lon(354.4820)],
                [-2.0520, norm_lon(354.5020)], [-2.1850, norm_lon(354.6350)],
                [-2.2380, norm_lon(354.7250)], [-2.2750, norm_lon(354.7380)],
            ],
        },
        {
            'id': 'site:spirit', 'name': 'Spirit (MER-A)', 'body': 'mars',
            'kind': 'rover', 'status': 'historical', 'agency': 'NASA / JPL',
            'landedDate': '2004-01-04', 'siteName': 'Gusev Crater (Columbia Hills)',
            'lat': -14.6020, 'lon': 175.5240, 'landingLat': -14.5684, 'landingLon': 175.4726,
            'distanceKm': 7.73, 'color': '#fb7185', 'modelId': '', 'spanMeters': 2.3,
            'description': 'Explored Gusev Crater, climbed Husband Hill in the Columbia Hills, and discovered hydrothermal silica at Home Plate.',
            'source': 'NASA/JPL MER Traverse Milestones',
            'track': [[-14.5684, 175.4726], [-14.576, 175.490], [-14.588, 175.512], [-14.6020, 175.5240]],
        },
        {
            'id': 'site:insight', 'name': 'InSight Lander', 'body': 'mars',
            'kind': 'lander', 'status': 'historical', 'agency': 'NASA / JPL',
            'landedDate': '2018-11-26', 'siteName': 'Elysium Planitia',
            'lat': 4.5024, 'lon': 135.6234, 'color': '#f43f5e', 'modelId': 'insight', 'spanMeters': 6.0,
            'description': 'Geophysical lander that recorded over 1,300 marsquakes and measured Mars’s crust, mantle, and liquid core.',
            'source': 'NASA/JPL SEIS/RISE Localization',
        },
        {
            'id': 'site:zhurong', 'name': 'Zhurong (Tianwen-1)', 'body': 'mars',
            'kind': 'rover', 'status': 'historical', 'agency': 'CNSA',
            'landedDate': '2021-05-14', 'siteName': 'Utopia Planitia',
            'lat': 25.0480, 'lon': 109.9260, 'landingLat': 25.0660, 'landingLon': 109.9250,
            'distanceKm': 1.92, 'color': '#ef4444', 'modelId': '', 'spanMeters': 3.3,
            'description': 'China’s first Mars rover, driving 1.92 km southward across southern Utopia Planitia.',
            'source': 'CNSA / HiRISE Localization',
            'track': [[25.0660, 109.9250], [25.0580, 109.9255], [25.0480, 109.9260]],
        },
        {
            'id': 'site:phoenix', 'name': 'Phoenix Lander', 'body': 'mars',
            'kind': 'lander', 'status': 'historical', 'agency': 'NASA',
            'landedDate': '2008-05-25', 'siteName': 'Vastitas Borealis',
            'lat': 68.2188, 'lon': norm_lon(234.2492), 'color': '#93c5fd', 'modelId': '', 'spanMeters': 5.5,
            'description': 'Arctic Mars lander that directly uncovered and confirmed shallow subsurface water ice.',
            'source': 'NASA/JPL',
        },
        {
            'id': 'site:pathfinder', 'name': 'Mars Pathfinder & Sojourner', 'body': 'mars',
            'kind': 'rover', 'status': 'historical', 'agency': 'NASA / JPL',
            'landedDate': '1997-07-04', 'siteName': 'Ares Vallis',
            'lat': 19.1300, 'lon': norm_lon(326.7800), 'distanceKm': 0.1,
            'color': '#fde047', 'modelId': '', 'spanMeters': 1.0,
            'description': 'Delivered Sojourner, the first wheeled rover ever operated on another planet.',
            'source': 'NASA/JPL',
        },
        {
            'id': 'site:viking1', 'name': 'Viking 1 Lander', 'body': 'mars',
            'kind': 'lander', 'status': 'historical', 'agency': 'NASA',
            'landedDate': '1976-07-20', 'siteName': 'Chryse Planitia',
            'lat': 22.2700, 'lon': norm_lon(312.0500), 'color': '#e2e8f0', 'modelId': 'viking', 'spanMeters': 3.0,
            'description': 'First spacecraft to operate long-term on the surface of Mars (1976–1982).',
            'source': 'NASA / MRO HiRISE Localization',
        },
        {
            'id': 'site:viking2', 'name': 'Viking 2 Lander', 'body': 'mars',
            'kind': 'lander', 'status': 'historical', 'agency': 'NASA',
            'landedDate': '1976-09-03', 'siteName': 'Utopia Planitia',
            'lat': 47.6400, 'lon': 134.2900, 'color': '#cbd5e1', 'modelId': 'viking', 'spanMeters': 3.0,
            'description': 'Sister lander to Viking 1, capturing winter water-ice frost on Utopia Planitia.',
            'source': 'NASA / MRO HiRISE Localization',
        },

        # --- MOON ---
        {
            'id': 'site:apollo11', 'name': 'Apollo 11 (Tranquility Base)', 'body': 'moon',
            'kind': 'crewed', 'status': 'historical', 'agency': 'NASA',
            'landedDate': '1969-07-20', 'siteName': 'Mare Tranquillitatis',
            'lat': 0.6741, 'lon': 23.4730, 'color': '#ffd166', 'modelId': 'apollo-lm', 'spanMeters': 9.4,
            'description': 'First crewed landing on the Moon (Neil Armstrong & Buzz Aldrin, 21.6 hours on the lunar surface).',
            'source': 'LROC NAC Control Network',
        },
        {
            'id': 'site:apollo12', 'name': 'Apollo 12', 'body': 'moon',
            'kind': 'crewed', 'status': 'historical', 'agency': 'NASA',
            'landedDate': '1969-11-19', 'siteName': 'Oceanus Procellarum',
            'lat': -3.0124, 'lon': -23.4216, 'color': '#ffd166', 'modelId': 'apollo-lm', 'spanMeters': 9.4,
            'description': 'Pinpoint lunar landing 163 m from the Surveyor 3 spacecraft.',
            'source': 'LROC NAC Control Network',
        },
        {
            'id': 'site:apollo14', 'name': 'Apollo 14', 'body': 'moon',
            'kind': 'crewed', 'status': 'historical', 'agency': 'NASA',
            'landedDate': '1971-02-05', 'siteName': 'Fra Mauro Highlands',
            'lat': -3.6453, 'lon': -17.4714, 'color': '#ffd166', 'modelId': 'apollo-lm', 'spanMeters': 9.4,
            'description': 'Sampled Imbrium basin ejecta blanket in the Fra Mauro highlands.',
            'source': 'LROC NAC Control Network',
        },
        {
            'id': 'site:apollo15', 'name': 'Apollo 15 (Hadley–Apennine)', 'body': 'moon',
            'kind': 'crewed', 'status': 'historical', 'agency': 'NASA',
            'landedDate': '1971-07-30', 'siteName': 'Hadley Rille / Mons Hadley Delta',
            'lat': 26.1322, 'lon': 3.6339, 'distanceKm': 27.9,
            'color': '#ffd166', 'modelId': 'apollo-lm', 'spanMeters': 9.4,
            'description': 'First mission with the Lunar Roving Vehicle (27.9 km driven along Hadley Rille and Mons Hadley Delta).',
            'source': 'LROC / USGS Apollo 15 Traverse',
            'track': [
                [26.1322, 3.6339], [26.085, 3.610], [26.028, 3.595], [26.012, 3.618],
                [26.040, 3.662], [26.1322, 3.6339], [26.178, 3.612], [26.156, 3.578], [26.1322, 3.6339],
            ],
        },
        {
            'id': 'site:apollo16', 'name': 'Apollo 16', 'body': 'moon',
            'kind': 'crewed', 'status': 'historical', 'agency': 'NASA',
            'landedDate': '1972-04-21', 'siteName': 'Descartes Highlands',
            'lat': -8.9730, 'lon': 15.5002, 'distanceKm': 26.7,
            'color': '#ffd166', 'modelId': 'apollo-lm', 'spanMeters': 9.4,
            'description': 'Explored the lunar highlands by LRV (26.7 km driven to Stone Mountain and North Ray Crater).',
            'source': 'LROC / USGS Apollo 16 Traverse',
            'track': [
                [-8.9730, 15.5002], [-8.982, 15.458], [-8.9730, 15.5002],
                [-9.075, 15.515], [-9.055, 15.490], [-8.9730, 15.5002],
                [-8.838, 15.512], [-8.865, 15.525], [-8.9730, 15.5002],
            ],
        },
        {
            'id': 'site:apollo17', 'name': 'Apollo 17 (Taurus–Littrow)', 'body': 'moon',
            'kind': 'crewed', 'status': 'historical', 'agency': 'NASA',
            'landedDate': '1972-12-11', 'siteName': 'Taurus–Littrow Valley',
            'lat': 20.1908, 'lon': 30.7717, 'distanceKm': 35.9,
            'color': '#ffd166', 'modelId': 'apollo-lm', 'spanMeters': 9.4,
            'description': 'Final Apollo mission; drove the LRV 35.9 km across Taurus–Littrow Valley and discovered orange volcanic glass at Shorty Crater.',
            'source': 'LROC / USGS Apollo 17 Traverse',
            'track': [
                [20.1908, 30.7717], [20.145, 30.785], [20.1908, 30.7717],
                [20.105, 30.630], [20.128, 30.585], [20.192, 30.538], [20.180, 30.690], [20.1908, 30.7717],
                [20.268, 30.742], [20.278, 30.822], [20.245, 30.848], [20.1908, 30.7717],
            ],
        },
        {
            'id': 'site:luna9', 'name': 'Luna 9', 'body': 'moon',
            'kind': 'lander', 'status': 'historical', 'agency': 'USSR',
            'landedDate': '1966-02-03', 'siteName': 'Oceanus Procellarum',
            'lat': 7.0800, 'lon': -64.3700, 'color': '#94a3b8', 'modelId': '', 'spanMeters': 1.0,
            'description': 'First spacecraft to achieve a survivable soft landing on the Moon and transmit surface panoramas.',
            'source': 'IAU / NASA NSSDC',
        },
        {
            'id': 'site:surveyor1', 'name': 'Surveyor 1', 'body': 'moon',
            'kind': 'lander', 'status': 'historical', 'agency': 'NASA',
            'landedDate': '1966-06-02', 'siteName': 'Oceanus Procellarum',
            'lat': -2.4740, 'lon': -43.3390, 'color': '#cbd5e1', 'modelId': '', 'spanMeters': 3.0,
            'description': 'First US soft lunar landing, returning over 11,000 images confirming the surface could support Apollo.',
            'source': 'LROC NAC Localization',
        },
        {
            'id': 'site:lunokhod1', 'name': 'Lunokhod 1', 'body': 'moon',
            'kind': 'rover', 'status': 'historical', 'agency': 'USSR',
            'landedDate': '1970-11-17', 'siteName': 'Mare Imbrium',
            'lat': 38.3152, 'lon': -35.0080, 'landingLat': 38.2378, 'landingLon': -35.0017,
            'distanceKm': 10.54, 'color': '#a5b4fc', 'modelId': '', 'spanMeters': 2.2,
            'description': 'First remote-controlled robotic rover on another world, driving 10.54 km across Mare Imbrium.',
            'source': 'LROC NAC Localization',
            'track': [[38.2378, -35.0017], [38.260, -35.015], [38.290, -34.990], [38.3152, -35.0080]],
        },
        {
            'id': 'site:lunokhod2', 'name': 'Lunokhod 2', 'body': 'moon',
            'kind': 'rover', 'status': 'historical', 'agency': 'USSR',
            'landedDate': '1973-01-15', 'siteName': 'Le Monnier Crater',
            'lat': 25.8323, 'lon': 30.9221, 'landingLat': 25.8500, 'landingLon': 30.4500,
            'distanceKm': 39.0, 'color': '#818cf8', 'modelId': '', 'spanMeters': 2.2,
            'description': 'Drove ~39 km along the rim and floor of Le Monnier Crater in just 4 months.',
            'source': 'LROC NAC Localization',
            'track': [[25.8500, 30.4500], [25.79, 30.65], [25.77, 30.82], [25.8323, 30.9221]],
        },
        {
            'id': 'site:change4', 'name': 'Chang’e 4 & Yutu-2', 'body': 'moon',
            'kind': 'rover', 'status': 'active', 'agency': 'CNSA',
            'landedDate': '2019-01-03', 'siteName': 'Von Kármán Crater (Far Side)',
            'lat': -45.4446, 'lon': 177.5991, 'distanceKm': 1.61,
            'color': '#f87171', 'modelId': '', 'spanMeters': 1.5,
            'description': 'First soft landing on the lunar far side; Yutu-2 holds the record for longest-operating lunar rover.',
            'source': 'CNSA / LROC Localization',
        },
        {
            'id': 'site:change5', 'name': 'Chang’e 5', 'body': 'moon',
            'kind': 'lander', 'status': 'historical', 'agency': 'CNSA',
            'landedDate': '2020-12-01', 'siteName': 'Mons Rümker (Oceanus Procellarum)',
            'lat': 43.0576, 'lon': -51.9161, 'color': '#fca5a5', 'modelId': '', 'spanMeters': 4.0,
            'description': 'Returned 1.73 kg of young (~2 billion year old) lunar basaltic regolith to Earth.',
            'source': 'CNSA / LROC Localization',
        },
        {
            'id': 'site:chandrayaan3', 'name': 'Chandrayaan-3 (Vikram & Pragyan)', 'body': 'moon',
            'kind': 'rover', 'status': 'historical', 'agency': 'ISRO',
            'landedDate': '2023-08-23', 'siteName': 'Statio Shiv Shakti (South Polar Region)',
            'lat': -69.3730, 'lon': 32.3190, 'distanceKm': 0.1,
            'color': '#fbbf24', 'modelId': '', 'spanMeters': 2.0,
            'description': 'First soft landing near the lunar south pole; Pragyan rover confirmed elemental sulfur in highland regolith.',
            'source': 'ISRO / LROC Localization',
        },
        {
            'id': 'site:slim', 'name': 'SLIM (Moon Sniper)', 'body': 'moon',
            'kind': 'lander', 'status': 'historical', 'agency': 'JAXA',
            'landedDate': '2024-01-19', 'siteName': 'Shioli Crater',
            'lat': -13.3160, 'lon': 25.2510, 'color': '#34d399', 'modelId': '', 'spanMeters': 2.7,
            'description': 'Demonstrated 55-meter pinpoint optical-navigation landing on the rim of Shioli Crater.',
            'source': 'JAXA / LROC Localization',
        },
        {
            'id': 'site:change6', 'name': 'Chang’e 6', 'body': 'moon',
            'kind': 'lander', 'status': 'historical', 'agency': 'CNSA',
            'landedDate': '2024-06-01', 'siteName': 'Apollo Basin (South Pole–Aitken)',
            'lat': -41.6385, 'lon': -153.9852, 'color': '#fb7185', 'modelId': '', 'spanMeters': 4.0,
            'description': 'First mission in history to return samples (1.935 kg) from the far side of the Moon.',
            'source': 'CNSA / LROC Localization',
        },
        {
            'id': 'site:odysseus', 'name': 'Odysseus (IM-1)', 'body': 'moon',
            'kind': 'lander', 'status': 'historical', 'agency': 'Intuitive Machines / CLPS',
            'landedDate': '2024-02-22', 'siteName': 'Malapert A (South Polar Region)',
            'lat': -80.1300, 'lon': 1.4400, 'color': '#38bdf8', 'modelId': '', 'spanMeters': 4.3,
            'description': 'First commercial spacecraft to achieve a soft landing on the Moon (tipped ~30° on touchdown near Malapert A).',
            'source': 'LROC NAC Localization',
        },
        {
            'id': 'site:blueghost1', 'name': 'Blue Ghost Mission 1', 'body': 'moon',
            'kind': 'lander', 'status': 'historical', 'agency': 'Firefly Aerospace / CLPS',
            'landedDate': '2025-03-02', 'siteName': 'Mare Crisium (Mons Latreille)',
            'lat': 18.5620, 'lon': 61.8100, 'color': '#60a5fa', 'modelId': '', 'spanMeters': 3.5,
            'description': 'First fully upright commercial lunar landing, operating 14 Earth days on Mare Crisium and capturing a lunar solar eclipse.',
            'source': 'LROC NAC Localization',
        },
        {
            'id': 'site:athena', 'name': 'Athena (IM-2)', 'body': 'moon',
            'kind': 'lander', 'status': 'historical', 'agency': 'Intuitive Machines / CLPS',
            'landedDate': '2025-03-06', 'siteName': 'Mons Mouton (South Pole)',
            'lat': -84.7800, 'lon': 29.1300, 'color': '#7dd3fc', 'modelId': '', 'spanMeters': 4.3,
            'description': 'Touched down on Mons Mouton at 84.8° S — the closest landing to the lunar south pole to date (tipped inside a small crater).',
            'source': 'Intuitive Machines / LROC',
        },
        {
            'id': 'site:resilience', 'name': 'Resilience (HAKUTO-R M2)', 'body': 'moon',
            'kind': 'impact', 'status': 'historical', 'agency': 'ispace',
            'landedDate': '2025-06-05', 'siteName': 'Mare Frigoris',
            'lat': 60.5000, 'lon': -4.6000, 'color': '#94a3b8', 'modelId': '', 'spanMeters': 2.6,
            'description': 'Commercial lunar lander carrying the Tenacious micro-rover; impacted Mare Frigoris during final descent.',
            'source': 'ispace / LROC',
        },

        # --- OTHER WORLDS (TITAN, VENUS, SMALL BODIES) ---
        {
            'id': 'site:huygens', 'name': 'Huygens Probe', 'body': 'titan',
            'kind': 'lander', 'status': 'historical', 'agency': 'ESA / NASA',
            'landedDate': '2005-01-14', 'siteName': 'Shangri-La (Adiri Border)',
            'lat': -10.2000, 'lon': norm_lon(167.6800), 'color': '#fbbf24', 'modelId': 'huygens', 'spanMeters': 2.7,
            'description': 'Farthest landing from Earth ever achieved — parachuted through Titan’s haze onto icy hydrocarbon-soaked plains.',
            'source': 'ESA / Cassini-Huygens',
        },
        {
            'id': 'site:venera7', 'name': 'Venera 7', 'body': 'venus',
            'kind': 'lander', 'status': 'historical', 'agency': 'USSR',
            'landedDate': '1970-12-15', 'siteName': 'Venus Equatorial Plains',
            'lat': -5.0000, 'lon': -9.0000, 'color': '#f59e0b', 'modelId': '', 'spanMeters': 1.0,
            'description': 'First spacecraft to soft-land on another planet and transmit surface data back to Earth.',
            'source': 'IAU / NASA NSSDC',
        },
        {
            'id': 'site:venera13', 'name': 'Venera 13', 'body': 'venus',
            'kind': 'lander', 'status': 'historical', 'agency': 'USSR',
            'landedDate': '1982-03-01', 'siteName': 'Phoebe Regio',
            'lat': -7.5000, 'lon': norm_lon(303.0000), 'color': '#fb923c', 'modelId': '', 'spanMeters': 2.0,
            'description': 'Survived 127 minutes at 457 °C and 89 atm, returning the first color panoramas of the Venusian surface.',
            'source': 'IAU / NASA NSSDC',
        },
        {
            'id': 'site:philae', 'name': 'Philae (Rosetta)', 'body': 'churyumov',
            'kind': 'lander', 'status': 'historical', 'agency': 'ESA',
            'landedDate': '2014-11-12', 'siteName': 'Abydos (67P)',
            'lat': 12.0, 'lon': -25.0, 'color': '#7dd3fc', 'modelId': '', 'spanMeters': 1.0,
            'description': 'First controlled touchdown on a comet nucleus (67P/Churyumov–Gerasimenko).',
            'source': 'ESA Rosetta OSIRIS',
        },
        {
            'id': 'site:hayabusa2-ryugu', 'name': 'Hayabusa2 / MINERVA-II', 'body': 'ryugu',
            'kind': 'sample', 'status': 'historical', 'agency': 'JAXA',
            'landedDate': '2019-02-21', 'siteName': 'Tamatebako (Ryugu)',
            'lat': 4.3, 'lon': 206.5 - 360.0, 'color': '#38bdf8', 'modelId': '', 'spanMeters': 1.0,
            'description': 'Deployed hopping MINERVA-II rovers and collected pristine subsurface samples from asteroid Ryugu.',
            'source': 'JAXA Hayabusa2',
        },
        {
            'id': 'site:osiris-bennu', 'name': 'OSIRIS-REx (Nightingale)', 'body': 'bennu',
            'kind': 'sample', 'status': 'historical', 'agency': 'NASA',
            'landedDate': '2020-10-20', 'siteName': 'Nightingale Crater (Bennu)',
            'lat': 56.0, 'lon': 42.0, 'color': '#fb7185', 'modelId': '', 'spanMeters': 2.5,
            'description': 'Touch-and-Go sample collection site on asteroid Bennu, returning 121.6 g of carbonaceous regolith.',
            'source': 'NASA OSIRIS-REx',
        },
        {
            'id': 'site:dart-dimorphos', 'name': 'DART Impact Site', 'body': 'dimorphos',
            'kind': 'impact', 'status': 'historical', 'agency': 'NASA / APL',
            'landedDate': '2022-09-26', 'siteName': 'Dimorphos Leading Hemisphere',
            'lat': -8.8, 'lon': -95.0, 'color': '#f43f5e', 'modelId': '', 'spanMeters': 1.5,
            'description': 'First planetary defense kinetic impact test, shortening Dimorphos’s orbit around Didymos by 33 minutes.',
            'source': 'NASA/APL DART',
        },
    ])

    return missions


def main() -> None:
    parser = argparse.ArgumentParser(description='Build baked landing sites and rover tracks catalog.')
    parser.add_argument('--offline', action='store_true', help='Reuse cached MMGIS files in .terrain-cache/surface-missions')
    args = parser.parse_args()

    m20 = None
    msl = None
    try:
        m20 = extract_mmgis_track(
            fetch_json('m20_traverse', args.offline),
            fetch_json('m20_waypoints', args.offline),
        )
        print(f'  Perseverance (M20): sol {m20["latestSol"]}, {m20["distanceKm"]} km, {len(m20["track"])} track pts')
    except Exception as exc:
        print(f'WARN: Perseverance MMGIS unavailable: {exc}')

    try:
        msl = extract_mmgis_track(
            fetch_json('msl_traverse', args.offline),
            fetch_json('msl_waypoints', args.offline),
        )
        print(f'  Curiosity (MSL):    sol {msl["latestSol"]}, {msl["distanceKm"]} km, {len(msl["track"])} track pts')
    except Exception as exc:
        print(f'WARN: Curiosity MMGIS unavailable: {exc}')

    missions = curated_missions(m20, msl)
    generated_at = datetime.now(tz=timezone.utc).isoformat().replace('+00:00', 'Z')
    payload = {
        'schema': 1,
        'source': 'NASA/JPL MMGIS, LROC/USGS, ESA, JAXA, CNSA, ISRO',
        'generatedAt': generated_at,
        'missions': missions,
    }

    OUT.mkdir(parents=True, exist_ok=True)
    gz_path = OUT / 'surface-missions.json.gz'
    raw_bytes = json.dumps(payload, separators=(',', ':'), ensure_ascii=True).encode('utf-8')
    gz_bytes = gzip.compress(raw_bytes, compresslevel=9, mtime=0)
    gz_path.write_bytes(gz_bytes)
    sha256 = hashlib.sha256(gz_bytes).hexdigest()

    manifest_path = OUT / 'manifest.json'
    manifest = json.loads(manifest_path.read_text(encoding='utf-8')) if manifest_path.exists() else {}
    manifest['surfaceMissions'] = {
        'file': 'surface-missions.json.gz',
        'schema': 1,
        'count': len(missions),
        'generatedAt': generated_at,
        'bytes': len(gz_bytes),
        'sha256': sha256,
        'source': payload['source'],
    }
    manifest_path.write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
    print(f'Wrote {gz_path} ({len(missions)} landing sites & rovers, {len(gz_bytes) / 1024:.1f} KiB gz)')


if __name__ == '__main__':
    main()
