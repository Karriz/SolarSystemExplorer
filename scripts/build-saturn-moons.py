#!/usr/bin/env python3
"""Prepare global triaxial + IAU/USGS nomenclature-constrained terrain,
visible-reflectance color reconstructions, and shading-only surface detail
for Saturn's five remaining classical icy moons:
Mimas, Tethys, Dione, Rhea, and Iapetus.

No unrestricted global numeric DEM GeoTIFF is publicly distributed for these
five moons. Each radial terrain raster restores the exact NAIF pck00011.tpc
triaxial reference figure and stamps official IAU/USGS named craters, basins,
chasmata, fossae, dorsa, catenae, and equatorial montes (e.g. Herschel,
Odysseus, Ithaca Chasma, Eurotas/Palatine/Padua Chasmata, Tirawa/Mamaldi,
Toledo/Carcassone Montes) using published Cassini icy-moon morphometry plus
seeded cratered icy plains. Image brightness is NEVER interpreted as elevation.

Color maps combine official USGS Cassini global monochrome mosaics with
restrained visible-spectrum albedo and chromatic cues anchored to NASA Cassini
PIA18434/36/37/38/39. All derived maps are explicitly documented as
reconstructed visible appearances, not calibrated global visible RGB.
"""
import argparse
import hashlib
import io
import json
import math
from pathlib import Path
import warnings
import zipfile

import numpy as np
import rasterio
from rasterio.enums import Resampling
from rasterio.shutil import copy as raster_copy
from rasterio.transform import from_bounds
from rasterio.windows import Window
import shapefile
from scipy.ndimage import distance_transform_edt, gaussian_filter, map_coordinates

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / '.terrain-cache'
OUT = ROOT / 'public/textures'

WIDTH, HEIGHT = 8192, 4096
FEAT_W, FEAT_H = 4096, 2048
COLOR_W, COLOR_H = 4096, 2048

# Exact NAIF pck00011.tpc radii (a_subsaturn, b_trailing, c_polar) in meters
# and mean spherical radii, plus per-moon physical/cartographic configuration.
MOON_CONFIGS = {
    'mimas': {
        'naifId': 601,
        'seed': 60101,
        'radius': 198200,
        'axes': (207800.0, 196700.0, 190600.0),
        'scaleMeters': 1,
        'sourceResolutionMeters': 300,
        'hillshadeResolutionMeters': 300,
        'maxZoom': 5,
        'nomPrefix': 'MIMAS',
        'mosaicZipMember': 'Cassini_DLR/MI_170630_DLR_basemap_degrees.tif',
        'sourceUrl': 'https://astrogeology.usgs.gov/search/map/mimas_cassini_global_mosaic_216m',
        'colorUrl': 'https://science.nasa.gov/photojournal/color-maps-of-mimas-2014/',
        'piaId': 'PIA18437',
        'frame': 'IAU_MIMAS / Nomenclature constrained',
        'credit': 'NASA / JPL-Caltech / SSI / DLR / USGS / IAU; triaxial figure and nomenclature-constrained terrain',
        'bgCraters': 3600,
        'bgDiamRange': (2.5, 34.0),
        'roughScale': 0.55,
        'colorModel': {
            'albedoMid': 0.66,
            'albedoRange': (0.44, 0.84),
            'mosaicDetail': 0.16,
            'piaEnvelope': 0.25,
            'chromaWeight': 0.045,
            'baseTint': (1.00, 1.00, 1.01),
            'darkTint': (1.03, 1.00, 0.96),
            'darkThreshold': 0.50,
            'description': 'High-albedo frosty water-ice surface with subtle bluish leading-hemisphere lens and faint reddish trailing tint informed by PIA18437',
        },
        'fallbackDiams': {'Herschel': 139.0},
        'specialCraters': {
            # Herschel: 139 km diameter, ~10 km deep, ~6 km tall central peak!
            'Herschel': {'depth': 9800.0, 'rim': 2100.0, 'peak': 5600.0, 'peakWidth': 0.18, 'bowlPower': 3.6},
        },
        'chasmaDepth': 1100.0,
        'chasmaWidthKm': 10.0,
    },
    'tethys': {
        'naifId': 603,
        'seed': 60301,
        'radius': 531100,
        'axes': (538400.0, 528300.0, 526300.0),
        'scaleMeters': 1,
        'sourceResolutionMeters': 500,
        'hillshadeResolutionMeters': 600,
        'maxZoom': 5,
        'nomPrefix': 'TETHYS',
        'mosaicFile': 'mosaic.tif',
        'sourceUrl': 'https://astrogeology.usgs.gov/search/map/tethys_cassini_global_mosaic_293m',
        'colorUrl': 'https://science.nasa.gov/photojournal/color-maps-of-tethys-2014/',
        'piaId': 'PIA18439',
        'frame': 'IAU_TETHYS / Nomenclature constrained',
        'credit': 'NASA / JPL-Caltech / SSI / USGS / IAU; triaxial figure and nomenclature-constrained terrain',
        'bgCraters': 4800,
        'bgDiamRange': (4.5, 58.0),
        'roughScale': 0.72,
        'colorModel': {
            'albedoMid': 0.74,
            'albedoRange': (0.50, 0.88),
            'mosaicDetail': 0.15,
            'piaEnvelope': 0.35,
            'chromaWeight': 0.055,
            'baseTint': (1.00, 1.00, 1.01),
            'darkTint': (0.97, 0.99, 1.04),
            'darkThreshold': 0.62,
            'description': 'Very bright clean water-ice surface with subtle darker bluish equatorial lens on the leading hemisphere informed by PIA18439',
        },
        'fallbackDiams': {'Odysseus': 445.0},
        'specialCraters': {
            # Odysseus: 445 km relaxed giant basin with Scheria Montes central peak complex
            'Odysseus': {'depth': 3600.0, 'rim': 1250.0, 'peak': 2100.0, 'peakWidth': 0.24, 'bowlPower': 4.4},
            'Telemus': {'depth': 2800.0, 'rim': 950.0, 'peak': 900.0, 'peakWidth': 0.22, 'bowlPower': 3.8},
            'Penelope': {'depth': 2500.0, 'rim': 850.0, 'peak': 950.0, 'peakWidth': 0.20, 'bowlPower': 3.8},
        },
        'chasmaDepth': 3600.0,
        'chasmaWidthKm': 42.0,
    },
    'dione': {
        'naifId': 604,
        'seed': 60401,
        'radius': 561400,
        'axes': (563400.0, 561300.0, 559600.0),
        'scaleMeters': 1,
        'sourceResolutionMeters': 500,
        'hillshadeResolutionMeters': 600,
        'maxZoom': 5,
        'nomPrefix': 'DIONE',
        'mosaicFile': 'mosaic.tif',
        'sourceUrl': 'https://astrogeology.usgs.gov/search/map/dione_cassini_voyager_global_mosaic_154m',
        'colorUrl': 'https://science.nasa.gov/photojournal/color-maps-of-dione-2014/',
        'piaId': 'PIA18434',
        'frame': 'IAU_DIONE / Nomenclature constrained',
        'credit': 'NASA / JPL-Caltech / SSI / USGS / IAU; triaxial figure and nomenclature-constrained terrain',
        'bgCraters': 5200,
        'bgDiamRange': (4.5, 62.0),
        'roughScale': 0.78,
        'colorModel': {
            'albedoMid': 0.56,
            'albedoRange': (0.24, 0.84),
            'mosaicDetail': 0.22,
            'piaEnvelope': 0.55,
            'chromaWeight': 0.085,
            'baseTint': (1.00, 1.00, 1.00),
            'darkTint': (1.08, 1.00, 0.91),
            'darkThreshold': 0.45,
            'description': 'Bright icy leading hemisphere transitioning to darker warm-taupe trailing plains cut by bright tectonic ice chasmata informed by PIA18434',
        },
        'fallbackDiams': {'Evander': 350.0, 'Andromache': 439.0},
        'specialCraters': {
            'Evander': {'depth': 2800.0, 'rim': 950.0, 'peak': 1100.0, 'peakWidth': 0.22, 'bowlPower': 4.0},
            'Andromache': {'depth': 2400.0, 'rim': 800.0, 'peak': 900.0, 'peakWidth': 0.24, 'bowlPower': 4.0},
            'Aeneas': {'depth': 2400.0, 'rim': 820.0, 'peak': 950.0, 'peakWidth': 0.20, 'bowlPower': 3.8},
        },
        'chasmaDepth': 1700.0,
        'chasmaWidthKm': 18.0,
    },
    'rhea': {
        'naifId': 605,
        'seed': 60501,
        'radius': 763800,
        'axes': (765000.0, 763100.0, 762400.0),
        'scaleMeters': 1,
        'sourceResolutionMeters': 600,
        'hillshadeResolutionMeters': 800,
        'maxZoom': 5,
        'nomPrefix': 'RHEA',
        'mosaicFile': 'mosaic.tif',
        'sourceUrl': 'https://astrogeology.usgs.gov/search/map/rhea_cassini_voyager_global_mosaic_417m',
        'colorUrl': 'https://science.nasa.gov/photojournal/color-maps-of-rhea-2014/',
        'piaId': 'PIA18438',
        'frame': 'IAU_RHEA / Nomenclature constrained',
        'credit': 'NASA / JPL-Caltech / SSI / USGS / IAU; triaxial figure and nomenclature-constrained terrain',
        'bgCraters': 6500,
        'bgDiamRange': (5.5, 76.0),
        'roughScale': 0.85,
        'colorModel': {
            'albedoMid': 0.54,
            'albedoRange': (0.26, 0.86),
            'mosaicDetail': 0.20,
            'piaEnvelope': 0.50,
            'chromaWeight': 0.075,
            'baseTint': (1.00, 1.00, 1.01),
            'darkTint': (1.06, 1.00, 0.93),
            'darkThreshold': 0.44,
            'description': 'Heavily cratered bright icy leading hemisphere with fresh white Inktomi rays and darker mottled trailing plains cut by chasmata informed by PIA18438',
        },
        'fallbackDiams': {'Tirawa': 360.0, 'Mamaldi': 480.0},
        'specialCraters': {
            'Mamaldi': {'depth': 3200.0, 'rim': 1050.0, 'peak': 1250.0, 'peakWidth': 0.24, 'bowlPower': 4.2},
            'Tirawa': {'depth': 3800.0, 'rim': 1300.0, 'peak': 1400.0, 'peakWidth': 0.22, 'bowlPower': 4.0},
            'Powehiwehi': {'depth': 2900.0, 'rim': 1000.0, 'peak': 1100.0, 'peakWidth': 0.21, 'bowlPower': 3.8},
            'Inktomi': {'depth': 2100.0, 'rim': 760.0, 'peak': 650.0, 'peakWidth': 0.19, 'bowlPower': 3.4},
        },
        'chasmaDepth': 1600.0,
        'chasmaWidthKm': 22.0,
    },
    'iapetus': {
        'naifId': 608,
        'seed': 60801,
        'radius': 734500,
        'axes': (745700.0, 745700.0, 712100.0),
        'scaleMeters': 2,  # Supports +-65 km range so oblate figure (-22 km) + 18 km equatorial ridge never clips int16
        'sourceResolutionMeters': 800,
        'hillshadeResolutionMeters': 800,
        'maxZoom': 5,
        'nomPrefix': 'IAPETUS',
        'mosaicFile': 'mosaic.tif',
        'sourceUrl': 'https://astrogeology.usgs.gov/search/map/iapetus_cassini_voyager_global_mosaic_783m',
        'colorUrl': 'https://science.nasa.gov/photojournal/color-maps-of-iapetus-2014/',
        'piaId': 'PIA18436',
        'frame': 'IAU_IAPETUS / Nomenclature constrained',
        'credit': 'NASA / JPL-Caltech / SSI / USGS / IAU; oblate figure, equatorial ridge and nomenclature-constrained terrain',
        'bgCraters': 5800,
        'bgDiamRange': (6.0, 82.0),
        'roughScale': 0.90,
        'colorModel': {
            'albedoMid': 0.36,
            'albedoRange': (0.045, 0.72),
            'mosaicDetail': 0.42,
            'piaEnvelope': 0.90,  # Preserve true extreme Cassini Regio vs Roncevaux/Saragossa dichotomy!
            'chromaWeight': 0.14,
            'baseTint': (1.00, 1.00, 1.01),
            'darkTint': (1.26, 0.97, 0.74),
            'darkThreshold': 0.28,
            'description': 'Two-tone dichotomy combining USGS monochrome crater/ridge detail with PIA18436 global albedo: dark reddish-brown carbonaceous Cassini Regio (~0.05) and bright icy Roncevaux/Saragossa Terra (~0.55–0.70)',
        },
        'fallbackDiams': {'Abisme': 767.7, 'Turgis': 580.0, 'Engelier': 504.0, 'Gerin': 445.0, 'Falsaron': 424.0},
        'specialCraters': {
            'Abisme': {'depth': 5600.0, 'rim': 1600.0, 'peak': 1400.0, 'peakWidth': 0.26, 'bowlPower': 4.4},
            'Turgis': {'depth': 6200.0, 'rim': 1950.0, 'peak': 1800.0, 'peakWidth': 0.24, 'bowlPower': 4.2},
            'Engelier': {'depth': 5400.0, 'rim': 1700.0, 'peak': 1600.0, 'peakWidth': 0.23, 'bowlPower': 4.2},
            'Gerin': {'depth': 4600.0, 'rim': 1450.0, 'peak': 1350.0, 'peakWidth': 0.22, 'bowlPower': 4.0},
            'Falsaron': {'depth': 4800.0, 'rim': 1550.0, 'peak': 1450.0, 'peakWidth': 0.22, 'bowlPower': 4.0},
        },
        'chasmaDepth': 1200.0,
        'chasmaWidthKm': 20.0,
    },
}


def sha(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def normalize_lon(lon):
    return ((lon + 180.0) % 360.0) - 180.0


def write_png(path, array):
    if array.ndim == 2:
        array = array[None]
    with warnings.catch_warnings():
        warnings.simplefilter('ignore', rasterio.errors.NotGeoreferencedWarning)
        with rasterio.Env(GDAL_PAM_ENABLED='NO'):
            with rasterio.open(path, 'w', driver='PNG', width=array.shape[2], height=array.shape[1],
                               count=array.shape[0], dtype='uint8') as out:
                out.write(array.astype('uint8'))


def fill_missing_wrap(array):
    missing = ~np.isfinite(array)
    if not missing.any():
        return array
    pad = 48
    _, indices = distance_transform_edt(np.pad(missing, ((0, 0), (pad, pad)), mode='wrap'), return_indices=True)
    filled = np.pad(array, ((0, 0), (pad, pad)), mode='wrap')[tuple(indices)][:, pad:-pad]
    out = array.copy()
    out[missing] = filled[missing]
    for _ in range(36):
        smooth = gaussian_filter(out, 2.5, mode=('nearest', 'wrap'))
        out[missing] = smooth[missing]
    return out


def sample_small(array, rows, cols, out_w=WIDTH, out_h=HEIGHT):
    yy = (rows + 0.5) / out_h * array.shape[0] - 0.5
    xx = (cols + 0.5) / out_w * array.shape[1] - 0.5
    return map_coordinates(array, np.broadcast_arrays(yy[:, None], xx[None, :]), order=1, mode='nearest')


def principal_segment(pts, center_lon, center_lat, diameter_km, radius_m):
    """Extract a spherical great-circle segment [start, end] from a shapefile polygon or polyline."""
    arr = np.asarray(pts, dtype='float64')
    if len(arr) < 2:
        half_deg = math.degrees((diameter_km * 500.0) / radius_m)
        return [normalize_lon(center_lon - half_deg), center_lat], [normalize_lon(center_lon + half_deg), center_lat]
    # Remove duplicate closing vertex on polygons
    if len(arr) > 2 and np.allclose(arr[0], arr[-1]):
        arr = arr[:-1]
    lons = np.rad2deg(np.unwrap(np.deg2rad(arr[:, 0])))
    lats = arr[:, 1]
    if len(arr) == 2:
        return [normalize_lon(float(lons[0])), float(lats[0])], [normalize_lon(float(lons[1])), float(lats[1])]
    # Scale longitude by cos(mean_lat) so PCA finds true physical strike
    cos_lat = max(0.15, math.cos(math.radians(float(lats.mean()))))
    xy = np.column_stack([(lons - lons.mean()) * cos_lat, lats - lats.mean()])
    cov = np.cov(xy.T)
    _, eigvecs = np.linalg.eigh(cov)
    axis = eigvecs[:, -1]
    proj = xy @ axis
    p0_xy = axis * float(proj.min())
    p1_xy = axis * float(proj.max())
    p0 = [normalize_lon(float(lons.mean() + p0_xy[0] / cos_lat)), float(np.clip(lats.mean() + p0_xy[1], -89.0, 89.0))]
    p1 = [normalize_lon(float(lons.mean() + p1_xy[0] / cos_lat)), float(np.clip(lats.mean() + p1_xy[1], -89.0, 89.0))]
    return p0, p1


def extract_features(moon, cfg):
    sdir = CACHE / moon / 'sources'
    pref = cfg['nomPrefix']
    craters = []
    linear_feats = []

    with zipfile.ZipFile(sdir / 'nomenclature.zip') as zf:
        base = f'{pref}_nomenclature_center_pts'
        r = shapefile.Reader(**{ext: io.BytesIO(zf.read(base + '.' + ext)) for ext in ['shp', 'shx', 'dbf']})
        for rec in r.records():
            ftype = str(rec['type'])
            name = str(rec['name'])
            diam = float(rec['diameter'])
            if diam <= 0:
                diam = cfg['fallbackDiams'].get(name, 0.0)
            entry = dict(
                name=name,
                lon=normalize_lon(float(rec['center_lon'])),
                lat=float(rec['center_lat']),
                diameterKm=diam,
                type=ftype,
            )
            if ftype == 'Crater, craters' and diam > 0:
                craters.append(entry)

    # Extract geometry segments for chasmata, fossae, dorsa, catenae, lineae, and montes
    seen_linear = {}
    with zipfile.ZipFile(sdir / 'nomenclature-geoms.zip') as zf:
        shp_names = [n for n in zf.namelist() if n.endswith('.shp')]
        for shp in shp_names:
            base = shp[:-4]
            r = shapefile.Reader(**{ext: io.BytesIO(zf.read(base + '.' + ext)) for ext in ['shp', 'shx', 'dbf']})
            for sr in r.shapeRecords():
                ftype = str(sr.record['type'])
                if ftype in ('Crater, craters', 'Regio, regiones', 'Terra, terrae'):
                    continue
                name = str(sr.record['name'])
                diam = float(sr.record['diameter'])
                clon = normalize_lon(float(sr.record['center_lon']))
                clat = float(sr.record['center_lat'])
                p0, p1 = principal_segment(sr.shape.points, clon, clat, max(diam, 20.0), cfg['radius'])
                key = (name, round(clon, 1), round(clat, 1))
                seen_linear[key] = dict(
                    name=name,
                    type=ftype,
                    diameterKm=diam,
                    center=[clon, clat],
                    start=p0,
                    end=p1,
                )
    linear_feats = sorted(seen_linear.values(), key=lambda x: (-x['diameterKm'], x['name']))
    craters.sort(key=lambda c: -c['diameterKm'])
    features = dict(
        source=f'IAU / USGS Gazetteer of Planetary Nomenclature ({moon.title()})',
        craters=craters,
        linearFeatures=linear_feats,
    )
    (CACHE / moon / 'nomenclature.json').write_text(json.dumps(features, indent=2) + '\n')
    print(f'[{moon}] Extracted {len(craters)} craters, {len(linear_feats)} linear/tectonic/montes features', flush=True)
    return features


def build_feature_layer(moon, cfg, features):
    radius_m = cfg['radius']
    radius_km = radius_m / 1000.0
    h, w = FEAT_H, FEAT_W
    layer = np.zeros((h, w), dtype='float32')
    constraint_mask = np.zeros((h, w), dtype='float32')

    def stamp_disk(lon_deg, lat_deg, max_km, fn, mark_constraint=True):
        if max_km <= 0:
            return
        max_rad = min(math.pi * 0.65, max_km / radius_km)
        lat_rad = math.radians(lat_deg)
        lon_rad = math.radians(lon_deg)
        cx = math.cos(lat_rad) * math.cos(lon_rad)
        cy = math.cos(lat_rad) * math.sin(lon_rad)
        cz = math.sin(lat_rad)
        dlat = math.degrees(max_rad)
        r0 = max(0, int((90.0 - (lat_deg + dlat)) / 180.0 * h) - 1)
        r1 = min(h, math.ceil((90.0 - (lat_deg - dlat)) / 180.0 * h) + 1)
        if r1 <= r0:
            return
        if abs(lat_deg) + dlat >= 84.0 or dlat >= 80.0:
            col_indices = np.arange(w)
        else:
            cos_min_lat = math.cos(math.radians(min(89.0, max(abs(lat_deg) + dlat, 0.0))))
            dlon = math.degrees(max_rad) / max(cos_min_lat, 0.08)
            c0 = int(math.floor((lon_deg - dlon + 180.0) / 360.0 * w)) - 1
            c1 = int(math.ceil((lon_deg + dlon + 180.0) / 360.0 * w)) + 1
            col_indices = np.arange(w) if (c1 - c0 >= w) else (np.arange(c0, c1) % w)
        rows = np.arange(r0, r1)
        lat_g = np.deg2rad(90.0 - (rows + 0.5) / h * 180.0)[:, None]
        lon_g = np.deg2rad(-180.0 + (col_indices + 0.5) / w * 360.0)[None, :]
        px = np.cos(lat_g) * np.cos(lon_g)
        py = np.cos(lat_g) * np.sin(lon_g)
        pz = np.sin(lat_g)
        dot = px * cx + py * cy + pz * cz
        dist_km = np.arccos(np.clip(dot, -1.0, 1.0)) * radius_km
        inside = dist_km <= max_km
        if not inside.any():
            return
        az = np.arctan2(py * cx - px * cy, pz - cz * dot)
        delta = fn(dist_km, az)
        patch = layer[np.ix_(rows, col_indices)]
        patch[inside] += delta[inside].astype('float32')
        layer[np.ix_(rows, col_indices)] = patch
        if mark_constraint:
            cm = constraint_mask[np.ix_(rows, col_indices)]
            cm[inside] = np.maximum(cm[inside], np.clip(1.0 - dist_km[inside] / max_km, 0.0, 1.0))
            constraint_mask[np.ix_(rows, col_indices)] = cm

    def stamp_segment(p0, p1, half_width_km, fn):
        """Stamp an elongated trough, ridge, or equatorial mountain belt along great-circle segment p0->p1."""
        lon0, lat0 = math.radians(p0[0]), math.radians(p0[1])
        lon1, lat1 = math.radians(p1[0]), math.radians(p1[1])
        v0 = np.array([math.cos(lat0) * math.cos(lon0), math.cos(lat0) * math.sin(lon0), math.sin(lat0)])
        v1 = np.array([math.cos(lat1) * math.cos(lon1), math.cos(lat1) * math.sin(lon1), math.sin(lat1)])
        seg_ang = math.acos(float(np.clip(np.dot(v0, v1), -1.0, 1.0)))
        if seg_ang < 1e-4:
            return
        # Bounding box in lat/lon
        mid_lat_min = min(p0[1], p1[1]) - math.degrees(half_width_km / radius_km) - 4.0
        mid_lat_max = max(p0[1], p1[1]) + math.degrees(half_width_km / radius_km) + 4.0
        r0 = max(0, int((90.0 - mid_lat_max) / 180.0 * h) - 1)
        r1 = min(h, math.ceil((90.0 - mid_lat_min) / 180.0 * h) + 1)
        if r1 <= r0:
            return
        # Sample along segment as piecewise great-circle projection
        rows = np.arange(r0, r1)
        cols = np.arange(w)
        lat_g = np.deg2rad(90.0 - (rows + 0.5) / h * 180.0)[:, None]
        lon_g = np.deg2rad(-180.0 + (cols + 0.5) / w * 360.0)[None, :]
        px = np.cos(lat_g) * np.cos(lon_g)
        py = np.cos(lat_g) * np.sin(lon_g)
        pz = np.sin(lat_g)
        # Plane normal of great circle
        n_vec = np.cross(v0, v1)
        n_len = float(np.linalg.norm(n_vec))
        if n_len < 1e-6:
            return
        n_vec /= n_len
        t_vec = np.cross(n_vec, v0)  # orthogonal tangent in plane toward v1
        # Cross-track distance in km
        cross_sin = px * n_vec[0] + py * n_vec[1] + pz * n_vec[2]
        cross_km = np.arcsin(np.clip(cross_sin, -1.0, 1.0)) * radius_km
        # Along-track angle from v0
        a0 = px * v0[0] + py * v0[1] + pz * v0[2]
        a1 = px * t_vec[0] + py * t_vec[1] + pz * t_vec[2]
        along_ang = np.arctan2(a1, a0)
        # Distance to segment endpoints when outside [0, seg_ang]
        end_margin = half_width_km / radius_km
        near = (np.abs(cross_km) <= half_width_km) & (along_ang >= -end_margin) & (along_ang <= seg_ang + end_margin)
        if not near.any():
            return
        u_along = np.clip(along_ang / seg_ang, 0.0, 1.0)
        end_excess = np.where(along_ang < 0.0, -along_ang, np.where(along_ang > seg_ang, along_ang - seg_ang, 0.0)) * radius_km
        dist_km = np.hypot(cross_km, end_excess)
        inside = dist_km <= half_width_km
        if not inside.any():
            return
        delta = fn(dist_km, cross_km, u_along)
        patch = layer[r0:r1, :]
        patch[inside] += delta[inside].astype('float32')
        layer[r0:r1, :] = patch
        cm = constraint_mask[r0:r1, :]
        cm[inside] = np.maximum(cm[inside], np.clip(1.0 - dist_km[inside] / half_width_km, 0.0, 1.0))
        constraint_mask[r0:r1, :] = cm

    def smoothstep(e0, e1, x):
        t = np.clip((x - e0) / max(e1 - e0, 1e-6), 0.0, 1.0)
        return t * t * (3.0 - 2.0 * t)

    def make_crater_fn(rad, depth, rim_h, peak_h, peak_w, bpow, seed_val, ancient=False):
        """Smooth C2 organically scalloped crater/basin profile with zero step discontinuities."""
        crng = np.random.default_rng(seed_val)
        p2, p3, p4, p5, p7 = crng.uniform(0.0, 2.0 * math.pi, size=5)
        # Larger / older basins have more polygonal & eroded irregular rims
        irreg = 0.065 if ancient else 0.032
        a2, a3, a4, a5 = irreg * crng.uniform(0.4, 1.0, size=4)
        rim_w = 0.26 if ancient else 0.19
        ejecta_scale = 0.22 if ancient else 0.30

        def fn(r_km, az):
            r_mod = 1.0 + a2 * np.cos(2.0 * az + p2) + a3 * np.cos(3.0 * az + p3) + a4 * np.cos(4.0 * az + p4) + a5 * np.cos(5.0 * az + p5)
            u = r_km / (rad * r_mod)
            # Eroded rim-height modulation around azimuth so rims break up naturally
            rim_az = 1.0 + (0.26 if ancient else 0.14) * np.cos(2.0 * az + p3) + (0.18 if ancient else 0.09) * np.sin(3.0 * az + p5) + 0.10 * np.cos(5.0 * az + p7)
            bowl = -depth * np.exp(-(u / 0.85) ** bpow)
            rim = (rim_h * rim_az) * np.exp(-((u - 1.02) / rim_w) ** 2)
            # C2 smooth ejecta apron — no discontinuous step at u == 1.0!
            ejecta = (rim_h * ejecta_scale * rim_az) * smoothstep(0.84, 1.18, u) * np.exp(-np.maximum(0.0, u - 0.95) / 0.55)
            peak = peak_h * np.exp(-(u / peak_w) ** 2) * (0.85 + 0.15 * np.cos(3.0 * az + p4)) if peak_h > 0 else 0.0
            taper = 1.0 - smoothstep(1.75, 2.25, u)
            return (bowl + rim + ejecta + peak) * taper

        return fn

    def stamp_named_crater(c, ancient=False):
        diam = max(6.0, min(c['diameterKm'], radius_km * 1.4))
        rad = diam * 0.5
        sp = cfg['specialCraters'].get(c['name'])
        if sp:
            depth = sp['depth']
            rim_h = sp['rim']
            peak_h = sp['peak']
            peak_w = sp['peakWidth']
            bpow = sp['bowlPower']
        else:
            depth = (320.0 + 1950.0 * (1.0 - math.exp(-diam / 78.0))) * min(1.3, grav_scale)
            rim_h = depth * (0.24 if ancient else 0.29)
            peak_h = depth * (0.24 if diam >= 25.0 else 0.10)
            peak_w = 0.22
            bpow = 3.6 if ancient else 3.8
        seed_val = (cfg['seed'] + abs(hash(c['name']))) & 0xFFFFFFFF
        fn = make_crater_fn(rad, depth, rim_h, peak_h, peak_w, bpow, seed_val, ancient=ancient)
        stamp_disk(c['lon'], c['lat'], rad * 2.35, fn, mark_constraint=True)

    # Geological age order:
    # 1. Giant ancient relaxed basins FIRST (so subsequent craters & roughness batter their floors/rims!)
    grav_scale = (530.0 / radius_km) ** 0.25
    fresh_large = {'Herschel', 'Inktomi'}
    ancient_basins = [c for c in features['craters'] if c['diameterKm'] >= 150.0 and c['name'] not in fresh_large]
    younger_named = [c for c in features['craters'] if c['diameterKm'] < 150.0 or c['name'] in fresh_large]
    for c in ancient_basins:
        stamp_named_crater(c, ancient=True)

    # 2. Tectonic features: Chasmata, Fossae, Dorsa, Lineae, Catenae, and Iapetus's Equatorial Ridge!
    for feat in features['linearFeatures']:
        ftype = feat['type']
        name = feat['name']
        p0, p1 = feat['start'], feat['end']
        diam = max(feat['diameterKm'], 25.0)
        if ftype == 'Chasma, chasmata':
            w_km = cfg['chasmaWidthKm'] * (1.7 if name == 'Ithaca Chasma' else 1.0)
            depth = cfg['chasmaDepth'] * (1.15 if name == 'Ithaca Chasma' else 0.85)
            ph = (abs(hash(name)) & 0xFF) * 0.05

            def chasma_fn(dist_km, cross_km, u_along, w_km=w_km, depth=depth, ph=ph):
                # Subtle organic sinuous meander and C2 smooth endpoints (sin^2)
                meander = w_km * 0.28 * np.sin(u_along * 9.0 + ph) + w_km * 0.14 * np.cos(u_along * 17.0 - ph)
                u = np.abs(cross_km - meander) / w_km
                end_taper = np.sin(np.pi * np.clip(u_along, 0.0, 1.0)) ** 1.5
                trough = -depth * np.exp(-(u / 0.62) ** 2.4)
                shoulders = (depth * 0.24) * np.exp(-((u - 0.96) / 0.30) ** 2)
                taper = 1.0 - smoothstep(1.65, 2.15, dist_km / w_km)
                return (trough + shoulders) * end_taper * taper

            stamp_segment(p0, p1, w_km * 2.15, chasma_fn)
        elif ftype in ('Fossa, fossae', 'Linea, lineae'):
            w_km = cfg['chasmaWidthKm'] * 0.65
            depth = cfg['chasmaDepth'] * 0.55
            ph = (abs(hash(name)) & 0xFF) * 0.05

            def fossa_fn(dist_km, cross_km, u_along, w_km=w_km, depth=depth, ph=ph):
                meander = w_km * 0.24 * np.sin(u_along * 11.0 + ph)
                u = np.abs(cross_km - meander) / w_km
                end_taper = np.sin(np.pi * np.clip(u_along, 0.0, 1.0)) ** 1.5
                trough = -depth * np.exp(-(u / 0.56) ** 2.2)
                shoulders = (depth * 0.20) * np.exp(-((u - 0.90) / 0.28) ** 2)
                taper = 1.0 - smoothstep(1.55, 2.05, dist_km / w_km)
                return (trough + shoulders) * end_taper * taper

            stamp_segment(p0, p1, w_km * 2.05, fossa_fn)
        elif ftype == 'Dorsum, dorsa':
            w_km = 28.0
            height_m = 1350.0

            def dorsum_fn(dist_km, cross_km, u_along, w_km=w_km, height_m=height_m):
                u = np.abs(cross_km) / w_km
                end_taper = np.sin(np.pi * np.clip(u_along, 0.0, 1.0)) ** 1.5
                ridge = height_m * np.exp(-(u / 0.68) ** 2.0)
                taper = 1.0 - smoothstep(1.55, 2.05, dist_km / w_km)
                return ridge * end_taper * taper

            stamp_segment(p0, p1, w_km * 2.05, dorsum_fn)
        elif ftype == 'Mons, montes' and moon != 'iapetus':
            rad = max(25.0, diam * 0.45)
            stamp_disk(feat['center'][0], feat['center'][1], rad,
                       lambda r_km, az, rad=rad: 1400.0 * np.exp(-((r_km / (rad * 0.55)) ** 2)) * (0.75 + 0.25 * np.cos(3.0 * az)))
        elif ftype == 'Catena, catenae':
            lon0, lat0 = p0
            lon1, lat1 = p1
            dlon = ((lon1 - lon0 + 180.0) % 360.0) - 180.0
            n_c = max(5, min(14, int(round(diam / 22.0))))
            cr_d = max(8.0, min(22.0, diam / max(n_c * 0.9, 1.0)))
            rad = cr_d * 0.5
            depth = 420.0 + 14.0 * cr_d
            rim_h = depth * 0.28
            for i in range(n_c):
                t = i / max(n_c - 1, 1)
                clon = normalize_lon(lon0 + dlon * t)
                clat = lat0 + (lat1 - lat0) * t
                stamp_disk(clon, clat, rad * 1.9,
                           lambda r_km, az, rad=rad, depth=depth, rim_h=rim_h: (
                               -depth * np.exp(-((r_km / (rad * 0.82)) ** 3.2))
                               + rim_h * np.exp(-(((r_km / rad) - 1.02) / 0.22) ** 2)
                           ) * (1.0 - smoothstep(1.45, 1.9, r_km / rad)))

    # Iapetus equatorial mountain ridge (Toledo Montes, Carcassone Montes & discrete equatorial massifs):
    # Built as one unified C2 smooth, gently meandering mountain range with multi-peak massifs and saddles
    # (no sharp ruler-like triangle crease and no vertical endpoint notches!).
    if moon == 'iapetus':
        eq_rows = np.arange(int(h * 0.36), int(h * 0.64))
        lat_e = 90.0 - (eq_rows + 0.5) / h * 180.0
        lon_e = -180.0 + (np.arange(w) + 0.5) / w * 360.0
        lat_grid = lat_e[:, None]
        lon_grid = lon_e[None, :]
        # Gentle natural latitude meander (+-1.4 deg) along the equatorial belt
        lon_rad = np.deg2rad(lon_grid)
        ridge_lat = (
            0.75 * np.sin(3.0 * lon_rad + 0.6)
            + 0.45 * np.cos(7.0 * lon_rad - 1.1)
            + 0.28 * np.sin(13.0 * lon_rad + 2.3)
        )
        # Broad smooth envelope across Cassini Regio (strongest -155E..-25E, fading softly into isolated peaks elsewhere)
        d_cassini = ((lon_grid - (-92.0) + 180.0) % 360.0) - 180.0
        belt_env = np.exp(-((np.abs(d_cassini) / 68.0) ** 3.2))
        # Multi-scale mountain chain peaks & saddles (avoiding a constant extruded bar)
        peak_mod = (
            0.52
            + 0.24 * np.sin(5.0 * lon_rad + 0.4)
            + 0.16 * np.cos(11.0 * lon_rad - 0.9)
            + 0.12 * np.sin(23.0 * lon_rad + 1.7)
            + 0.08 * np.cos(37.0 * lon_rad - 2.1)
        )
        peak_mod = np.clip(peak_mod, 0.18, 1.12)
        # Smooth C2 rounded mountain-range cross section (1 / (1 + (d/w)^2)^1.7 -> zero slope kink at crest!)
        w_deg = 4.6 + 1.1 * np.sin(9.0 * lon_rad + 0.5)
        dy_deg = lat_grid - ridge_lat
        cross_prof = 1.0 / ((1.0 + (dy_deg / w_deg) ** 2) ** 1.75)
        # Subtle cross-flank spurs/buttresses so the flanks look mountainous rather than smooth plastic
        spur_mod = 1.0 + 0.22 * np.sin(19.0 * lon_rad + dy_deg * 0.9) * np.exp(-((dy_deg / 6.5) ** 2))
        ridge_h = (11800.0 * belt_env * peak_mod * cross_prof * spur_mod).astype('float32')

        # Stamp the 9 official IAU equatorial Montes as overlapping smooth rounded mountain massifs (blended smoothly)
        montes_h = np.zeros_like(ridge_h)
        mrng = np.random.default_rng(60899)
        for feat in features['linearFeatures']:
            if feat['type'] != 'Mons, montes':
                continue
            p0, p1 = feat['start'], feat['end']
            n_peaks = max(3, min(14, int(round(max(feat['diameterKm'], 60.0) / 75.0))))
            dlon = ((p1[0] - p0[0] + 180.0) % 360.0) - 180.0
            for i in range(n_peaks):
                t = (i + 0.5) / n_peaks
                plon = normalize_lon(p0[0] + dlon * t + float(mrng.uniform(-1.2, 1.2)))
                plat = p0[1] + (p1[1] - p0[1]) * t + float(mrng.uniform(-1.1, 1.1))
                pk_h = float(mrng.uniform(5500.0, 9500.0)) * (0.45 + 0.55 * math.sin(math.pi * t))
                rx = float(mrng.uniform(2.6, 5.2))
                ry = float(mrng.uniform(2.2, 4.2))
                dx_m = ((lon_grid - plon + 180.0) % 360.0) - 180.0
                dy_m = lat_grid - plat
                m_peak = pk_h / ((1.0 + (dx_m / rx) ** 2 + (dy_m / ry) ** 2) ** 1.6)
                montes_h = np.maximum(montes_h, m_peak.astype('float32'))

        # Soft-max combination of base ridge and discrete massifs (keeps total peak realistic ~12-16 km)
        total_ridge = (0.72 * ridge_h + 0.58 * montes_h).astype('float32')
        layer[eq_rows, :] += total_ridge
        constraint_mask[eq_rows, :] = np.maximum(constraint_mask[eq_rows, :], np.clip(total_ridge / 7500.0, 0.0, 1.0))

    # 3. Seeded heavily cratered ancient icy plains STAMPED AFTER giant basins & ridge
    #    so realistic craters pockmark basin floors/rims and batter the flanks of the ridge!
    rng = np.random.default_rng(cfg['seed'])
    n_bg = cfg['bgCraters']
    d_min, d_max = cfg['bgDiamRange']
    u_rand = rng.uniform(-1.0, 1.0, size=n_bg)
    lats_bg = np.rad2deg(np.arcsin(u_rand))
    lons_bg = rng.uniform(-180.0, 180.0, size=n_bg)
    diams_bg = d_min * (rng.uniform(0.0, 1.0, size=n_bg) ** (-0.43))
    diams_bg = np.clip(diams_bg, d_min, d_max)
    age_bg = rng.uniform(0.42, 0.98, size=n_bg)
    for idx_b, (lon_b, lat_b, diam_b, af) in enumerate(zip(lons_bg, lats_bg, diams_bg, age_bg)):
        if abs(lat_b) > 84.5:
            continue
        rad = diam_b * 0.5
        depth = (180.0 + 950.0 * (1.0 - math.exp(-diam_b / 28.0))) * min(1.35, grav_scale) * float(af)
        rim_h = depth * 0.27
        has_peak = diam_b >= 16.0
        p2 = float(rng.uniform(0.0, 2.0 * math.pi))
        a2 = float(rng.uniform(0.015, 0.045))

        def bg_fn(r_km, az, rad=rad, depth=depth, rim_h=rim_h, has_peak=has_peak, p2=p2, a2=a2):
            u = r_km / (rad * (1.0 + a2 * np.cos(2.0 * az + p2)))
            bowl = -depth * np.exp(-(u / 0.84) ** 3.4)
            rim = rim_h * np.exp(-((u - 1.02) / 0.22) ** 2)
            peak = (depth * 0.20) * np.exp(-(u / 0.21) ** 2) if has_peak else 0.0
            taper = 1.0 - smoothstep(1.60, 2.05, u)
            return (bowl + rim + peak) * taper

        stamp_disk(float(lon_b), float(lat_b), rad * 2.05, bg_fn, mark_constraint=False)

    # 4. Smaller & fresher IAU-named craters (plus Herschel & Inktomi) stamped cleanly on top
    for c in younger_named:
        stamp_named_crater(c, ancient=False)

    # 5. Multi-octave spherical-seamless fractal terrain roughness (eliminates sterile smooth interiors)
    nrng = np.random.default_rng(cfg['seed'] + 777)
    noise = np.zeros((h, w), dtype='float32')
    for sigma, amp in [(24.0, 180.0), (10.0, 120.0), (4.0, 75.0), (1.8, 42.0)]:
        field = gaussian_filter(nrng.normal(size=(h // 4, w // 4)).astype('float32'),
                                sigma=max(0.6, sigma / 4.0), mode=('nearest', 'wrap'))
        field /= max(float(field.std()), 1e-5)
        # Upsample bilinearly to (h, w)
        yy = (np.arange(h) + 0.5) / h * (h // 4) - 0.5
        xx = (np.arange(w) + 0.5) / w * (w // 4) - 0.5
        up = map_coordinates(field, np.broadcast_arrays(yy[:, None], xx[None, :]), order=1, mode='nearest')
        noise += up * (amp * cfg['roughScale'])
    # Taper equirectangular fBM smoothly toward poles to avoid 1/cos(lat) azimuthal striping
    lat_f = np.abs(90.0 - (np.arange(h) + 0.5) / h * 180.0)[:, None]
    noise *= (1.0 - smoothstep(70.0, 84.0, lat_f)).astype('float32')
    layer += noise

    return layer, constraint_mask


def build_terrain(moon, cfg, features, source_meta):
    print(f'[{moon}] Building global triaxial + nomenclature-constrained radial terrain', flush=True)
    feat_layer, feat_mask = build_feature_layer(moon, cfg, features)
    radius_m = cfg['radius']
    axes = cfg['axes']
    rs = cfg['roughScale']

    rng = np.random.default_rng(cfg['naifId'])
    broad_waves = [(f, a * rs, rng.normal(size=3), rng.uniform(0, 2 * np.pi))
                   for f, a in [(4, 180), (9, 130), (20, 85), (44, 48)]]
    rough_waves = [(f, a * rs, rng.normal(size=3), rng.uniform(0, 2 * np.pi))
                   for f, a in [(110, 44), (245, 26), (520, 14), (1050, 7)]]
    for lst in (broad_waves, rough_waves):
        for i in range(len(lst)):
            f, a, d, p = lst[i]
            lst[i] = (f, a, d / np.linalg.norm(d), p)

    cols = np.arange(WIDTH)
    lon = np.deg2rad(-180.0 + (cols + 0.5) / WIDTH * 360.0)[None, :]
    path = CACHE / moon / f'{moon}-radial.tif'
    coverage = np.zeros((512, 1024), dtype='float32')
    minimum, maximum = np.inf, -np.inf
    max_abs_allowed = 32000.0 * cfg['scaleMeters']

    with rasterio.open(path, 'w', driver='GTiff', width=WIDTH, height=HEIGHT, count=1, dtype='float32',
                       crs=f'+proj=longlat +R={radius_m} +no_defs',
                       transform=from_bounds(-180, -90, 180, 90, WIDTH, HEIGHT),
                       compress='deflate', tiled=True, nodata=-32768) as out:
        for row in range(0, HEIGHT, 64):
            rows = np.arange(row, min(row + 64, HEIGHT))
            lat_deg = 90.0 - (rows + 0.5) / HEIGHT * 180.0
            lat = np.deg2rad(lat_deg)[:, None]
            x = np.cos(lat) * np.cos(lon)
            y = np.cos(lat) * np.sin(lon)
            z = np.sin(lat)

            # Exact planetocentric radial distance to NAIF triaxial reference ellipsoid
            figure = (1.0 / np.sqrt((x / axes[0]) ** 2 + (y / axes[1]) ** 2 + (z / axes[2]) ** 2) - radius_m).astype('float32')

            polar = np.clip((85.0 - np.abs(lat_deg)) / 10.0, 0.0, 1.0)[:, None]
            polar = (polar * polar * (3.0 - 2.0 * polar)).astype('float32')

            relief = np.zeros(x.shape, dtype='float32')
            for f, a, d, p in broad_waves:
                relief += a * np.sin(f * (d[0] * x + d[1] * y + d[2] * z) + p)
            for f, a, d, p in rough_waves:
                relief += a * np.sin(f * (d[0] * x + d[1] * y + d[2] * z) + p)

            relief += sample_small(feat_layer, rows, cols) * (0.2 + 0.8 * polar)

            height = np.clip(figure + relief, -max_abs_allowed, max_abs_allowed)

            pole_blend = np.clip((np.abs(lat_deg) - 86.0) / 4.0, 0.0, 1.0)[:, None]
            if (pole_blend > 0).any():
                pole_blend = (pole_blend * pole_blend * (3.0 - 2.0 * pole_blend)).astype('float32')
                row_means = height.mean(axis=1, keepdims=True)
                height = height * (1.0 - pole_blend) + row_means * pole_blend

            assert np.isfinite(height).all()
            minimum = min(minimum, float(height.min()))
            maximum = max(maximum, float(height.max()))
            out.write(height, 1, window=Window(0, row, WIDTH, len(rows)))

            support = sample_small(feat_mask, rows, cols)
            coverage[row // 8:(row + len(rows)) // 8] = support.reshape(len(rows) // 8, 8, 1024, 8).mean(axis=(1, 3))

    with rasterio.open(path, 'r+') as out:
        for prow in (0, HEIGHT - 1):
            line = out.read(1, window=Window(0, prow, WIDTH, 1))
            line[:] = float(line.mean())
            out.write(line, 1, window=Window(0, prow, WIDTH, 1))

    write_png(OUT / f'{moon}-terrain-coverage.png', np.clip(coverage * 255.0, 0, 255))
    area_w = np.cos(np.deg2rad(90.0 - (np.arange(512) + 0.5) / 512.0 * 180.0))[:, None]
    constrained_frac = float(((coverage > 0.15) * area_w).sum() / (area_w.sum() * 1024))

    prepared_sha = sha(path)
    report = dict(
        schema=1,
        body=moon,
        referenceRadiusMeters=radius_m,
        referenceEllipsoidMeters=list(axes),
        referenceFigure=f'NAIF pck00011.tpc BODY{cfg["naifId"]}_RADII triaxial ellipsoid ({axes[0]/1000:.1f} x {axes[1]/1000:.1f} x {axes[2]/1000:.1f} km)',
        width=WIDTH,
        height=HEIGHT,
        scaleMeters=cfg['scaleMeters'],
        minHeightMeters=minimum,
        maxHeightMeters=maximum,
        measuredElevationFraction=0.0,
        namedFeatureConstrainedFraction=constrained_frac,
        coverageMeaning=f'IAU/USGS named feature constraint footprints ({len(features["craters"])} craters, {len(features["linearFeatures"])} tectonic/montes features); 0% unrestricted global stereo DEM',
        preparedSha256=prepared_sha,
        seed=cfg['seed'],
        sourceFiles=source_meta['files'],
    )
    (OUT / f'{moon}-terrain.json').write_text(json.dumps(report, indent=2) + '\n')
    (CACHE / moon / 'preparation.json').write_text(json.dumps(report, indent=2) + '\n')

    config_path = ROOT / 'scripts/terrain-sources.json'
    config = json.loads(config_path.read_text())
    config[moon] = dict(
        product='iau-triaxial-nomenclature-v1',
        file=path.name,
        url='offline-prepared:build-saturn-moons.py',
        sha256=prepared_sha,
        width=WIDTH,
        height=HEIGHT,
        sourceWest=-180,
        sourceScale=1,
        scaleMeters=cfg['scaleMeters'],
        referenceRadiusMeters=radius_m,
        sourceRadiusMeters=radius_m,
        sourceProjection='longlat',
        sourcePixelDegrees=360.0 / WIDTH,
        sourceResolutionMeters=cfg['sourceResolutionMeters'],
        hillshadeResolutionMeters=cfg['hillshadeResolutionMeters'],
        maxZoom=cfg['maxZoom'],
        sampleSize=129,
        frame=cfg['frame'],
        verticalDatum=f'Radial meters above {radius_m} m sphere; NAIF pck00011 triaxial figure restored (no public global numeric DEM)',
        credit=cfg['credit'],
        sourceUrl=cfg['sourceUrl'],
        cacheSubdirectory=moon,
        coverageNotes='No unrestricted public global numeric DEM; terrain restores NAIF triaxial figure and IAU/USGS named craters, basins, chasmata, fossae and montes plus seeded icy cratered plains.',
        license='USGS / NASA public-domain Cassini mosaics and IAU/USGS planetary nomenclature',
    )
    config_path.write_text(json.dumps(config, indent=2) + '\n')
    print(f'[{moon}] Terrain ready: [{minimum:.1f}, {maximum:.1f}] m, constrained={constrained_frac*100:.1f}%, sha={prepared_sha[:12]}', flush=True)


def load_mosaic_array(moon, cfg):
    sdir = CACHE / moon / 'sources'
    if 'mosaicZipMember' in cfg:
        extracted = sdir / Path(cfg['mosaicZipMember']).name
        if not extracted.exists():
            with zipfile.ZipFile(sdir / 'mosaic.zip') as zf:
                extracted.write_bytes(zf.read(cfg['mosaicZipMember']))
        mosaic_path = extracted
    else:
        mosaic_path = sdir / cfg['mosaicFile']

    # All five verified USGS Cassini global mosaics span -180..+180 E across columns 0..W.
    # Reading directly in raster space avoids Rhea's GeoTIFF central_meridian=180 metadata quirk.
    with rasterio.open(mosaic_path) as src:
        raw = src.read(1, out_shape=(COLOR_H, COLOR_W), resampling=Resampling.bilinear).astype('float32')
        nodata = src.nodata
        if nodata is not None:
            raw[raw <= nodata + 1e-3] = np.nan
    return fill_missing_wrap(raw)


def build_color(moon, cfg):
    print(f'[{moon}] Building visible-reflectance color reconstruction', flush=True)
    cm = cfg['colorModel']
    mono = load_mosaic_array(moon, cfg)
    p5, p50, p95, p99 = [float(x) for x in np.percentile(mono, [5, 50, 95, 99])]

    with warnings.catch_warnings():
        warnings.simplefilter('ignore', rasterio.errors.NotGeoreferencedWarning)
        with rasterio.open(CACHE / moon / 'sources/color.jpg') as cs:
            pia_srgb = cs.read(out_shape=(3, COLOR_H, COLOR_W), resampling=Resampling.bilinear).astype('float32') / 255.0
    # All NASA Cassini 2014 PIA1843x global maps run 0..360 E; roll by W//2 to -180..+180 E.
    pia_srgb = np.roll(pia_srgb, COLOR_W // 2, axis=2)
    pia_lin = np.where(pia_srgb <= 0.04045, pia_srgb / 12.92, ((pia_srgb + 0.055) / 1.055) ** 2.4)
    pia_lum = np.clip(0.2126 * pia_lin[0] + 0.7152 * pia_lin[1] + 0.0722 * pia_lin[2], 1e-4, 1.0)

    # Low-frequency albedo envelope from PIA (preserves true global hemispheric dichotomy
    # such as Iapetus Cassini Regio and Dione/Rhea leading-vs-trailing contrast), combined
    # with high-frequency crater/fracture reflectance from the USGS monochrome mosaic.
    pia_sigma = 0.8 if moon == 'iapetus' else 4.5
    pia_low = gaussian_filter(pia_lum, sigma=pia_sigma, mode=('nearest', 'wrap'))
    pia_med = float(np.median(pia_low))
    pia_rel = np.clip(pia_low / max(pia_med, 1e-4), 0.08, 4.5)

    mono_low = gaussian_filter(mono, sigma=24.0 if moon == 'iapetus' else 18.0, mode=('nearest', 'wrap'))
    mono_hp = np.clip(mono / np.maximum(mono_low, p50 * 0.15), 0.30, 3.0)
    mono_rel = np.clip(mono / max(p50, 1e-3), 0.25, 3.0)

    env_w = cm['piaEnvelope']
    if moon == 'iapetus':
        # Iapetus: PIA18436 keeps crisp feathery Cassini Regio boundary & bright crater walls (0.045..0.72);
        # USGS 783m mosaic injects sharp crater & ridge reflectance contrast inside both hemispheres.
        p10_p, p90_p = [float(x) for x in np.percentile(pia_low, [10, 90])]
        t_albedo = np.clip((pia_low - p10_p * 0.85) / max(p90_p - p10_p * 0.85, 0.05), 0.0, 1.0)
        base_albedo = cm['albedoRange'][0] + (cm['albedoRange'][1] - cm['albedoRange'][0]) * (t_albedo ** 1.12)
        detail_mod = 1.0 + cm['mosaicDetail'] * np.clip(np.log(mono_hp), -1.1, 1.1)
        albedo = np.clip(base_albedo * detail_mod, cm['albedoRange'][0] * 0.80, cm['albedoRange'][1])
    else:
        combined = (pia_rel ** env_w) * (mono_rel ** (1.0 - env_w))
        # Add subtle crispness from local monochrome contrast
        combined *= (mono_hp ** (cm['mosaicDetail'] * 0.65))
        albedo = np.clip(cm['albedoMid'] * (combined ** 0.58), cm['albedoRange'][0], cm['albedoRange'][1])

    # Restrained visible-spectrum chromaticity: never pass raw UV/IR colors through directly.
    pia_chroma = pia_lin / np.maximum(pia_lin.mean(axis=0, keepdims=True), 0.02) - 1.0
    pia_chroma = gaussian_filter(np.clip(pia_chroma, -0.8, 0.8), sigma=(0.0, 2.0, 2.0), mode=('nearest', 'nearest', 'wrap'))
    pia_chroma *= cm['chromaWeight']

    # Physical dark-vs-bright ice tint blend (especially important for Iapetus Cassini Regio
    # dark reddish-brown carbonaceous lag vs bright icy Roncevaux/Saragossa Terra).
    dark_mix = np.clip((cm['darkThreshold'] - albedo) / max(cm['darkThreshold'] * 0.75, 0.08), 0.0, 1.0)
    dark_mix = dark_mix * dark_mix * (3.0 - 2.0 * dark_mix)
    base_t = np.asarray(cm['baseTint'], dtype='float32')[:, None, None]
    dark_t = np.asarray(cm['darkTint'], dtype='float32')[:, None, None]
    tint = base_t * (1.0 - dark_mix[None]) + dark_t * dark_mix[None]
    tint /= tint.mean(axis=0, keepdims=True)

    rgb = np.clip(albedo[None] * tint * (1.0 + pia_chroma), 0.0, 1.0)

    # Smooth polar convergence above 85 deg
    for row in range(COLOR_H):
        lat = abs(90.0 - (row + 0.5) / COLOR_H * 180.0)
        if lat > 85.0:
            pole_row = 0 if row < COLOR_H // 2 else -1
            t = (lat - 85.0) / 5.0
            wt = t * t * (3.0 - 2.0 * t)
            pole_mean = rgb[:, pole_row].mean(axis=1)[:, None]
            rgb[:, row] = rgb[:, row] * (1.0 - wt) + pole_mean * wt

    linear = np.clip(rgb, 0.0, 1.0)
    srgb = np.rint(np.where(linear <= 0.0031308, linear * 12.92,
                            1.055 * (linear ** (1.0 / 2.4)) - 0.055) * 255.0).astype('uint8')
    for row in (0, -1):
        srgb[:, row] = np.rint(srgb[:, row].mean(axis=1))[:, None]

    ref_path = OUT / f'{moon}-color-reference.png'
    webp_path = OUT / f'{moon}-color.webp'
    write_png(ref_path, srgb)
    with rasterio.Env(GDAL_PAM_ENABLED='NO'):
        raster_copy(ref_path, webp_path, driver='WEBP', LOSSLESS='YES')

    report = dict(
        schema=1,
        body=moon,
        width=COLOR_W,
        height=COLOR_H,
        source=f'USGS Cassini global monochrome mosaic with restrained visible-reflectance reconstruction informed by NASA {cm["description"]}',
        colorReference=f'NASA/JPL-Caltech/SSI/LPI {cfg["piaId"]} (UV/green/IR enhanced global map; used only for restrained hemispheric albedo envelope and subtle chroma, never raw UV/IR RGB)',
        longitude='east-positive-minus180-to180',
        monoPercentiles=[p5, p50, p95, p99],
        linearLuminanceRange=[float(linear.min()), float(linear.max())],
        limitations=f'Reconstructed visible appearance, not calibrated global visible RGB. {cfg["piaId"]} includes UV/IR bands. Monochrome mosaic shading is compressed, not fully removed. No height inferred from brightness.',
        deliveredSha256=sha(webp_path),
        bytes=webp_path.stat().st_size,
    )
    (OUT / f'{moon}-color.json').write_text(json.dumps(report, indent=2) + '\n')
    print(f'[{moon}] Color ready: {webp_path.stat().st_size / 1e6:.2f} MB, lin=[{linear.min():.3f}, {linear.max():.3f}]', flush=True)


def build_detail(moon, cfg):
    """Seeded periodic icy-regolith micro-crater & frost detail (shading-only)."""
    size = 512
    is_dark = moon == 'iapetus'
    for medium in (False, True):
        rng = np.random.default_rng(cfg['naifId'] * 10 + int(medium))
        freqs = np.fft.fftfreq(size) * size
        k = np.hypot(freqs[:, None], freqs[None, :])
        spectrum = np.fft.fft2(rng.normal(size=(size, size)))
        spectrum *= np.exp(-(k / (52 if medium else 136)) ** 2) / np.maximum(k, 2.0) ** 0.82
        h = np.fft.ifft2(spectrum).real
        h = h / h.std()
        n_pits = 38 if medium else 84
        yy, xx = np.mgrid[0:size, 0:size]
        for _ in range(n_pits):
            cy, cx = rng.uniform(0, size), rng.uniform(0, size)
            rad = rng.uniform(6.0, 22.0) if medium else rng.uniform(3.0, 11.0)
            dy = ((yy - cy + size / 2) % size) - size / 2
            dx = ((xx - cx + size / 2) % size) - size / 2
            u = np.hypot(dx, dy) / rad
            h += (-0.56 * np.exp(-(u / 0.84) ** 3.2) + 0.18 * np.exp(-((u - 1.04) / 0.22) ** 2))
        h = (h - h.mean()) / h.std()
        height = h * (0.40 if medium else 0.042)
        spacing = (256.0 if medium else 64.0) / size
        sx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) / (2.0 * spacing)
        sy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) / (2.0 * spacing)
        norm = np.sqrt(1.0 + sx * sx + sy * sy)
        albedo_amp = 0.085 if is_dark else 0.06
        rough_base = 0.93 if is_dark else 0.91
        packed = np.stack([
            0.5 - sx / norm * 0.5,
            0.5 - sy / norm * 0.5,
            np.clip(0.5 + h * albedo_amp, 0.0, 1.0),
            np.clip(rough_base + h * 0.018, 0.82, 0.98),
        ])
        name = f'{moon}-medium-detail.png' if medium else f'{moon}-detail.png'
        write_png(OUT / name, np.rint(packed * 255.0))
    print(f'[{moon}] Detail textures ready', flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--bodies', nargs='+', choices=list(MOON_CONFIGS), default=list(MOON_CONFIGS))
    parser.add_argument('--color-only', action='store_true')
    parser.add_argument('--terrain-only', action='store_true')
    parser.add_argument('--detail-only', action='store_true')
    args = parser.parse_args()

    OUT.mkdir(exist_ok=True)
    sources_manifest = json.loads((CACHE / 'saturn-moons-sources.json').read_text())

    for moon in args.bodies:
        cfg = MOON_CONFIGS[moon]
        meta = sources_manifest[moon]
        # Verify cached source checksums before building
        for fname, info in meta['files'].items():
            fpath = CACHE / moon / 'sources' / fname
            if not fpath.exists() or fpath.stat().st_size != info['bytes'] or sha(fpath) != info['sha256']:
                raise ValueError(f'Missing or changed source for {moon}: {fname}; run fetch-saturn-moons.py')
        if args.color_only:
            build_color(moon, cfg)
            continue
        if args.detail_only:
            build_detail(moon, cfg)
            continue
        features = extract_features(moon, cfg)
        if not args.terrain_only:
            build_color(moon, cfg)
            build_detail(moon, cfg)
        build_terrain(moon, cfg, features, meta)


if __name__ == '__main__':
    main()
