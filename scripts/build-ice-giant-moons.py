#!/usr/bin/env python3
"""Prepare global triaxial + IAU/USGS nomenclature-constrained terrain,
visible-reflectance color reconstructions, and shading-only surface detail
for the six major ice-giant moons:
  - Neptune: Triton
  - Uranus: Miranda, Ariel, Umbriel, Titania, Oberon

No unrestricted global numeric DEM GeoTIFF is publicly distributed for these
six moons. Each radial terrain raster restores the exact NAIF pck00011.tpc
triaxial/spherical reference figure and stamps official IAU/USGS named
craters, basins, coronae, rupes (e.g. Verona Rupes), chasmata (e.g. Messina
Chasmata, Kachina Chasmata, Mommur Chasma), valles, sulci, fossae, paterae,
cavi, and planitiae using published Voyager 2 icy-moon morphometry plus seeded
geological background terrain (cantaloupe terrain on Triton; ancient cratered
plains on the Uranian moons). Image brightness is NEVER interpreted as height.

Color maps use the official USGS Voyager 2 600 m global color mosaic for
Triton and the official JPL/USGS Voyager 2 mosaics for Miranda, Ariel,
Umbriel, Titania, and Oberon. Because Voyager 2 observed only the sunlit
hemispheres (primarily the southern hemispheres of the Uranian moons during
their 1986 solstice winter and south of ~+30..+45 deg N on Triton), unobserved
northern polar regions are smoothly extrapolated from observed border values
with gentle low-contrast texture and documented transparently in manifests.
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
import shapefile
from scipy.ndimage import distance_transform_edt, gaussian_filter

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / '.terrain-cache'
OUT = ROOT / 'public/textures'

# Exact NAIF pck00011.tpc radii (a, b, c) in meters and per-moon config.
# Triton uses 8192x4096 (maxZoom 5) to honor the 600 m Voyager 2 mosaic.
# The five Uranian moons use 4096x2048 (maxZoom 4) honestly matching the
# 1440x720 JPL/USGS southern-hemisphere mosaics and sparse nomenclature.
MOON_CONFIGS = {
    'triton': {
        'naifId': 801,
        'seed': 80101,
        'radius': 1352600,
        'axes': (1352600.0, 1352600.0, 1352600.0),
        'width': 8192,
        'height': 4096,
        'featW': 4096,
        'featH': 2048,
        'colorW': 4096,
        'colorH': 2048,
        'scaleMeters': 1,
        'sourceResolutionMeters': 600,
        'hillshadeResolutionMeters': 800,
        'maxZoom': 5,
        'mosaicFile': 'mosaic.tif',
        'sourceUrl': 'https://astrogeology.usgs.gov/search/map/triton_voyager2_global_color_mosaic_600m',
        'frame': 'IAU_TRITON / Nomenclature constrained',
        'credit': 'NASA / JPL-Caltech / USGS / IAU; Voyager 2 600 m color mosaic and nomenclature-constrained terrain',
        'bgCraters': 220,
        'bgDiamRange': (4.0, 26.0),
        'roughScale': 0.36,
        'isTriton': True,
        'chasmaDepth': 950.0,
        'chasmaWidthKm': 14.0,
        'colorModel': {
            'albedoMid': 0.68,
            'albedoRange': (0.28, 0.86),
            'erodePx': 6,
            'description': 'High-albedo pinkish-cream nitrogen/methane ice south polar cap, dusty rose-tan cantaloupe terrain, and dark geyser streaks from USGS Voyager 2 600 m mosaic with smooth extrapolation across unobserved northern winter latitudes',
        },
        'fallbackDiams': {},
        'specialCraters': {},
    },
    'miranda': {
        'naifId': 705,
        'seed': 70501,
        'radius': 235800,
        'axes': (240400.0, 234200.0, 232900.0),
        'width': 4096,
        'height': 2048,
        'featW': 2048,
        'featH': 1024,
        'colorW': 2048,
        'colorH': 1024,
        'scaleMeters': 1,
        'sourceResolutionMeters': 500,
        'hillshadeResolutionMeters': 600,
        'maxZoom': 4,
        'mosaicFile': 'mosaic.jpg',
        'sourceUrl': 'https://photojournal.jpl.nasa.gov/catalog/PIA00044',
        'frame': 'IAU_MIRANDA / Nomenclature constrained',
        'credit': 'NASA / JPL-Caltech / USGS / IAU; NAIF triaxial figure, Verona Rupes & coronae nomenclature-constrained terrain',
        'bgCraters': 2200,
        'bgDiamRange': (2.5, 28.0),
        'roughScale': 0.62,
        'chasmaDepth': 1800.0,
        'chasmaWidthKm': 14.0,
        'colorModel': {
            'albedoMid': 0.34,
            'albedoRange': (0.14, 0.56),
            'contrastGamma': 0.72,
            'baseTint': (1.00, 0.99, 0.98),
            'darkTint': (0.98, 0.97, 0.96),
            'darkThreshold': 0.28,
            'erodePx': 11,
            'description': 'Neutral icy-gray surface (p_V ~ 0.32) with bright Inverness Corona chevron and dark banded rift terrain from Voyager 2 southern-hemisphere mosaic; unobserved northern hemisphere smoothly extrapolated',
        },
        'fallbackDiams': {},
        'specialCraters': {},
    },
    'ariel': {
        'naifId': 701,
        'seed': 70101,
        'radius': 578900,
        'axes': (581100.0, 577900.0, 577700.0),
        'width': 4096,
        'height': 2048,
        'featW': 2048,
        'featH': 1024,
        'colorW': 2048,
        'colorH': 1024,
        'scaleMeters': 1,
        'sourceResolutionMeters': 1000,
        'hillshadeResolutionMeters': 600,
        'maxZoom': 4,
        'mosaicFile': 'mosaic.jpg',
        'sourceUrl': 'https://photojournal.jpl.nasa.gov/catalog/PIA00041',
        'frame': 'IAU_ARIEL / Nomenclature constrained',
        'credit': 'NASA / JPL-Caltech / USGS / IAU; NAIF triaxial figure and chasmata nomenclature-constrained terrain',
        'bgCraters': 2800,
        'bgDiamRange': (4.5, 52.0),
        'roughScale': 0.58,
        'chasmaDepth': 3600.0,
        'chasmaWidthKm': 34.0,
        'colorModel': {
            'albedoMid': 0.42,
            'albedoRange': (0.20, 0.66),
            'contrastGamma': 0.70,
            'baseTint': (0.99, 1.00, 1.01),
            'darkTint': (0.98, 0.99, 1.00),
            'darkThreshold': 0.32,
            'erodePx': 7,
            'description': 'Bright clean frosty gray water-ice surface (p_V ~ 0.39) with resurfaced canyon floors and bright crater ejecta from Voyager 2 southern-hemisphere mosaic; unobserved northern hemisphere smoothly extrapolated',
        },
        'fallbackDiams': {},
        'specialCraters': {},
    },
    'umbriel': {
        'naifId': 702,
        'seed': 70201,
        'radius': 584700,
        'axes': (584700.0, 584700.0, 584700.0),
        'width': 4096,
        'height': 2048,
        'featW': 2048,
        'featH': 1024,
        'colorW': 2048,
        'colorH': 1024,
        'scaleMeters': 1,
        'sourceResolutionMeters': 1200,
        'hillshadeResolutionMeters': 600,
        'maxZoom': 4,
        'mosaicFile': 'mosaic.jpg',
        'sourceUrl': 'https://photojournal.jpl.nasa.gov/catalog/PIA00040',
        'frame': 'IAU_UMBRIEL / Nomenclature constrained',
        'credit': 'NASA / JPL-Caltech / USGS / IAU; Voyager 2 mosaic and nomenclature-constrained terrain',
        'bgCraters': 3600,
        'bgDiamRange': (5.0, 68.0),
        'roughScale': 0.74,
        'chasmaDepth': 1800.0,
        'chasmaWidthKm': 24.0,
        'colorModel': {
            'albedoMid': 0.21,
            'albedoRange': (0.10, 0.54),
            'contrastGamma': 0.84,
            'baseTint': (0.97, 0.99, 1.02),
            'darkTint': (0.95, 0.98, 1.03),
            'darkThreshold': 0.22,
            'erodePx': 7,
            'preserveBrightRing': True,
            'description': 'Dark ancient slate-gray cratered surface (p_V ~ 0.21) preserving the bright white Wunda crater floor ring from Voyager 2 southern-hemisphere mosaic; unobserved northern hemisphere smoothly extrapolated',
        },
        'fallbackDiams': {},
        'specialCraters': {
            'Wokolo': {'depth': 4200.0, 'rim': 1150.0, 'peak': 1400.0, 'peakWidth': 0.20, 'bowlPower': 3.8},
            'Malingee': {'depth': 3600.0, 'rim': 1000.0, 'peak': 1200.0, 'peakWidth': 0.20, 'bowlPower': 3.8},
            'Wunda': {'depth': 3200.0, 'rim': 950.0, 'peak': 900.0, 'peakWidth': 0.18, 'bowlPower': 3.6},
        },
    },
    'titania': {
        'naifId': 703,
        'seed': 70301,
        'radius': 788900,
        'axes': (788900.0, 788900.0, 788900.0),
        'width': 4096,
        'height': 2048,
        'featW': 2048,
        'featH': 1024,
        'colorW': 2048,
        'colorH': 1024,
        'scaleMeters': 1,
        'sourceResolutionMeters': 1200,
        'hillshadeResolutionMeters': 800,
        'maxZoom': 4,
        'mosaicFile': 'mosaic.jpg',
        'sourceUrl': 'https://photojournal.jpl.nasa.gov/catalog/PIA00039',
        'frame': 'IAU_TITANIA / Nomenclature constrained',
        'credit': 'NASA / JPL-Caltech / USGS / IAU; Voyager 2 mosaic, Messina Chasmata & Gertrude nomenclature-constrained terrain',
        'bgCraters': 3400,
        'bgDiamRange': (6.0, 78.0),
        'roughScale': 0.72,
        'chasmaDepth': 4200.0,
        'chasmaWidthKm': 46.0,
        'colorModel': {
            'albedoMid': 0.29,
            'albedoRange': (0.14, 0.50),
            'contrastGamma': 0.68,
            'baseTint': (1.02, 1.00, 0.97),
            'darkTint': (1.03, 0.99, 0.95),
            'darkThreshold': 0.26,
            'erodePx': 7,
            'description': 'Medium-albedo dusty neutral-tan icy surface (p_V ~ 0.27) with bright tectonic fault scarps and craters from Voyager 2 southern-hemisphere mosaic; unobserved northern hemisphere smoothly extrapolated',
        },
        'fallbackDiams': {},
        'specialCraters': {
            'Gertrude': {'depth': 4100.0, 'rim': 1200.0, 'peak': 1400.0, 'peakWidth': 0.22, 'bowlPower': 4.2},
            'Ursula': {'depth': 3200.0, 'rim': 950.0, 'peak': 1100.0, 'peakWidth': 0.19, 'bowlPower': 3.8},
        },
    },
    'oberon': {
        'naifId': 704,
        'seed': 70401,
        'radius': 761400,
        'axes': (761400.0, 761400.0, 761400.0),
        'width': 4096,
        'height': 2048,
        'featW': 2048,
        'featH': 1024,
        'colorW': 2048,
        'colorH': 1024,
        'scaleMeters': 1,
        'sourceResolutionMeters': 1500,
        'hillshadeResolutionMeters': 800,
        'maxZoom': 4,
        'mosaicFile': 'mosaic.jpg',
        'sourceUrl': 'https://photojournal.jpl.nasa.gov/catalog/PIA00034',
        'frame': 'IAU_OBERON / Nomenclature constrained',
        'credit': 'NASA / JPL-Caltech / USGS / IAU; Voyager 2 mosaic and nomenclature-constrained terrain',
        'bgCraters': 3800,
        'bgDiamRange': (6.0, 82.0),
        'roughScale': 0.78,
        'chasmaDepth': 3400.0,
        'chasmaWidthKm': 40.0,
        'colorModel': {
            'albedoMid': 0.25,
            'albedoRange': (0.11, 0.44),
            'contrastGamma': 0.54,
            'baseTint': (1.04, 0.99, 0.94),
            'darkTint': (1.06, 0.97, 0.91),
            'darkThreshold': 0.22,
            'erodePx': 9,
            'description': 'Dark subtly reddish-tan heavily cratered icy surface (p_V ~ 0.23) preserving dark-floored craters (Hamlet, Othello) and bright ejecta rays from Voyager 2 southern-hemisphere mosaic; unobserved northern hemisphere smoothly extrapolated',
        },
        'fallbackDiams': {},
        'specialCraters': {
            'Hamlet': {'depth': 4600.0, 'rim': 1350.0, 'peak': 1400.0, 'peakWidth': 0.20, 'bowlPower': 3.8},
            'Macbeth': {'depth': 4200.0, 'rim': 1200.0, 'peak': 1300.0, 'peakWidth': 0.20, 'bowlPower': 3.8},
            'Romeo': {'depth': 3500.0, 'rim': 1050.0, 'peak': 1100.0, 'peakWidth': 0.19, 'bowlPower': 3.8},
        },
    },
}


def sha(path: Path) -> str:
    h = hashlib.sha256()
    with path.open('rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def write_png(path: Path, data: np.ndarray) -> None:
    arr = np.asarray(data, dtype='uint8')
    if arr.ndim == 2:
        arr = arr[None]
    with warnings.catch_warnings():
        warnings.simplefilter('ignore', rasterio.errors.NotGeoreferencedWarning)
        with rasterio.Env(GDAL_PAM_ENABLED='NO'):
            with rasterio.open(
                path, 'w', driver='PNG',
                width=arr.shape[2], height=arr.shape[1],
                count=arr.shape[0], dtype='uint8',
            ) as dst:
                dst.write(arr)


def smoothstep(edge0, edge1, x):
    t = np.clip((x - edge0) / max(edge1 - edge0, 1e-9), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def smootherstep(x):
    t = np.clip(x, 0.0, 1.0)
    return t * t * t * (t * (t * 6.0 - 15.0) + 10.0)


def fill_missing_smooth(arr: np.ndarray, valid_mask: np.ndarray, sigmas=(4, 16, 48, 140, 320), relax_to_median: float = 0.0) -> np.ndarray:
    """Smooth multi-scale normalized Gaussian diffusion across missing regions,
    wrapping periodically in longitude so unobserved northern caps have zero seams.
    When relax_to_median > 0, deep unobserved regions relax smoothly toward the
    observed median so local bright/dark terminator patches (e.g. Wunda or glare)
    never streak across the entire unobserved hemisphere."""
    val = np.where(valid_mask, arr, 0.0).astype('float32')
    wt = valid_mask.astype('float32')
    out = np.where(valid_mask, arr, np.nan).astype('float32')
    global_med = float(np.median(arr[valid_mask])) if np.any(valid_mask) else 0.5
    for sigma in sigmas:
        miss = ~np.isfinite(out)
        if not np.any(miss):
            break
        num = gaussian_filter(val, sigma=sigma, mode=('nearest', 'wrap'))
        den = gaussian_filter(wt, sigma=sigma, mode=('nearest', 'wrap'))
        fill = np.where(den > 1e-4, num / np.maximum(den, 1e-6), np.nan)
        take = miss & np.isfinite(fill)
        out[take] = fill[take]
    out = np.where(np.isfinite(out), out, global_med)
    # Gentle blend across transition boundary + optional relaxation toward observed median
    dist_miss = distance_transform_edt(~valid_mask).astype('float32')
    smooth_far = gaussian_filter(out, sigma=18.0, mode=('nearest', 'wrap'))
    blend = smoothstep(0.0, 28.0, dist_miss)
    out = out * (1.0 - blend) + smooth_far * blend
    if relax_to_median > 0.0:
        med_w = smoothstep(6.0, 72.0, dist_miss) * relax_to_median
        out = out * (1.0 - med_w) + global_med * med_w
    out[valid_mask] = arr[valid_mask]
    return out.astype('float32')


def fbm_periodic(h: int, w: int, seed: int, octaves: int = 5, base_freq: float = 10.0) -> np.ndarray:
    """Periodic-in-longitude spherical-tapered fractional Brownian motion (unit std)."""
    rng = np.random.default_rng(seed)
    fy = np.fft.fftfreq(h) * h
    fx = np.fft.fftfreq(w) * w
    k = np.hypot(fy[:, None] * 2.0, fx[None, :])
    spec = np.fft.fft2(rng.normal(size=(h, w)))
    hi_cut = base_freq * (2.0 ** octaves)
    filt = np.exp(-(k / hi_cut) ** 2) * (1.0 - np.exp(-(k / max(base_freq * 0.5, 1.0)) ** 2))
    filt /= np.maximum(k, 1.5) ** 1.15
    field = np.fft.ifft2(spec * filt).real.astype('float32')
    std = float(field.std())
    if std > 1e-6:
        field = (field - float(field.mean())) / std
    # Taper near poles to eliminate longitudinal pinching artifacts
    lat = 90.0 - (np.arange(h, dtype='float32') + 0.5) / h * 180.0
    taper = np.clip(np.cos(np.radians(lat)) / math.cos(math.radians(78.0)), 0.0, 1.0)
    taper = smootherstep(taper)
    return (field * taper[:, None]).astype('float32')


def lon_east_signed(lon_deg: float) -> float:
    return ((float(lon_deg) + 180.0) % 360.0) - 180.0


def extract_features(moon: str, cfg: dict) -> list[dict]:
    """Read official IAU/USGS nomenclature points and polygon bounding spans."""
    sdir = CACHE / moon / 'sources'
    features = []
    with zipfile.ZipFile(sdir / 'nomenclature.zip') as zf:
        shp = [n for n in zf.namelist() if n.endswith('.shp')][0][:-4]
        sf = shapefile.Reader(shp=io.BytesIO(zf.read(shp + '.shp')), dbf=io.BytesIO(zf.read(shp + '.dbf')))
        fields = [f[0] for f in sf.fields[1:]]
        for rec in sf.records():
            d = dict(zip(fields, rec))
            name = str(d.get('name') or '').strip()
            ftype = str(d.get('type') or '').strip()
            lat = float(d.get('center_lat') or 0.0)
            lon = lon_east_signed(float(d.get('center_lon') or 0.0))
            diam = float(d.get('diameter') or 0.0)
            if diam <= 0.0 and name in cfg.get('fallbackDiams', {}):
                diam = float(cfg['fallbackDiams'][name])
            features.append({
                'name': name,
                'type': ftype,
                'lat': lat,
                'lon': lon,
                'diamKm': diam,
                'polyPts': [],
            })

    # Attach polygon/polyline spans from nomenclature-geoms.zip when present
    by_name = {f['name']: f for f in features}
    geom_zip = sdir / 'nomenclature-geoms.zip'
    if geom_zip.exists():
        with zipfile.ZipFile(geom_zip) as zf:
            for shp_file in [n for n in zf.namelist() if n.endswith('.shp')]:
                base = shp_file[:-4]
                sf = shapefile.Reader(shp=io.BytesIO(zf.read(base + '.shp')), dbf=io.BytesIO(zf.read(base + '.dbf')))
                fields = [f[0] for f in sf.fields[1:]]
                for sr in sf.iterShapeRecords():
                    d = dict(zip(fields, sr.record))
                    name = str(d.get('name') or '').strip()
                    if name in by_name and sr.shape.points:
                        pts = [(lon_east_signed(pt[0]), float(pt[1])) for pt in sr.shape.points]
                        by_name[name]['polyPts'] = pts
    return features


def triaxial_delta_m(lat_rad: np.ndarray, lon_rad: np.ndarray, axes: tuple[float, float, float], radius_m: float) -> np.ndarray:
    a, b, c = axes
    if abs(a - radius_m) < 1.0 and abs(b - radius_m) < 1.0 and abs(c - radius_m) < 1.0:
        return np.zeros((lat_rad.shape[0], lon_rad.shape[0]), dtype='float32')
    cl = np.cos(lat_rad)[:, None]
    sl = np.sin(lat_rad)[:, None]
    co = np.cos(lon_rad)[None, :]
    so = np.sin(lon_rad)[None, :]
    ux = cl * co
    uy = cl * so
    uz = np.broadcast_to(sl, ux.shape)
    inv_r = np.sqrt((ux / a) ** 2 + (uy / b) ** 2 + (uz / c) ** 2)
    return (1.0 / inv_r - radius_m).astype('float32')


def stamp_crater(
    dem: np.ndarray,
    mask: np.ndarray | None,
    lat_deg: float,
    lon_deg: float,
    diam_km: float,
    radius_km: float,
    rng: np.random.Generator,
    special: dict | None = None,
    relaxed: bool = False,
) -> None:
    """Stamp a smooth C^2 crater or multi-ring basin on an equirectangular DEM
    using great-circle spherical distance and multi-harmonic azimuthal rim wobble."""
    h, w = dem.shape
    r_rad = max(0.5 * diam_km / radius_km, 1.4 / w * math.pi)
    outer_rad = min(r_rad * 2.45, math.pi * 0.45)

    # Bounding row window
    lat_c = math.radians(lat_deg)
    lon_c = math.radians(lon_deg)
    dlat = math.degrees(outer_rad)
    r0 = max(0, int(math.floor((90.0 - (lat_deg + dlat)) / 180.0 * h)))
    r1 = min(h, int(math.ceil((90.0 - (lat_deg - dlat)) / 180.0 * h)) + 1)
    if r0 >= r1:
        return

    cos_min = max(math.cos(math.radians(min(89.2, abs(lat_deg) + dlat))), 0.04)
    dlon = min(180.0, math.degrees(outer_rad) / cos_min + 2.0)

    lats = np.radians(90.0 - (np.arange(r0, r1, dtype='float32') + 0.5) / h * 180.0)
    if dlon >= 175.0:
        cols = np.arange(w, dtype='int32')
    else:
        c_center = (lon_deg + 180.0) / 360.0 * w
        half_c = int(math.ceil(dlon / 360.0 * w)) + 1
        cols = (np.arange(-half_c, half_c + 1, dtype='int32') + int(round(c_center))) % w
    lons = np.radians((cols.astype('float32') + 0.5) / w * 360.0 - 180.0)

    sin_lc, cos_lc = math.sin(lat_c), math.cos(lat_c)
    sin_la = np.sin(lats)[:, None]
    cos_la = np.cos(lats)[:, None]
    dl = lons[None, :] - lon_c
    cos_ang = np.clip(sin_lc * sin_la + cos_lc * cos_la * np.cos(dl), -1.0, 1.0)
    ang = np.arccos(cos_ang)

    # Gentle organic multi-harmonic azimuthal rim irregularity (smooth, non-circular!)
    az = np.arctan2(cos_la * np.sin(dl), cos_lc * sin_la - sin_lc * cos_la * np.cos(dl))
    p2, p3, p4 = rng.uniform(0.0, 2.0 * math.pi, size=3)
    wobble = (
        1.0
        + rng.uniform(0.015, 0.045) * np.cos(2.0 * az + p2)
        + rng.uniform(0.010, 0.032) * np.cos(3.0 * az + p3)
        + rng.uniform(0.008, 0.022) * np.cos(4.0 * az + p4)
    )
    u = ang / (r_rad * wobble)
    active = u < 2.35
    if not np.any(active):
        return

    if special:
        depth = float(special['depth'])
        rim = float(special['rim'])
        peak = float(special.get('peak', 0.0))
        peak_w = float(special.get('peakWidth', 0.18))
        bowl_p = float(special.get('bowlPower', 3.6))
    else:
        # Published icy-satellite depth-diameter scaling (Schenk 1989 / Moore et al.)
        if diam_km < 14.0:
            depth = min(1450.0, 145.0 * (diam_km ** 0.85))
            rim = depth * 0.24
            peak = 0.0
            bowl_p = 2.6
        else:
            depth = min(4600.0, 320.0 * (diam_km ** 0.44))
            if relaxed:
                depth *= 0.62
            rim = depth * (0.28 if not relaxed else 0.24)
            peak = depth * (0.34 if diam_km > 25.0 else 0.0)
            bowl_p = 3.5 if diam_km < 90.0 else 4.2
        peak_w = 0.18
        depth *= float(rng.uniform(0.84, 1.16))
        rim *= float(rng.uniform(0.85, 1.15))

    # C^2 smooth continuous profile: NO hard step discontinuity at u = 1.0!
    bowl = -depth * np.exp(-(u / 0.86) ** bowl_p)
    # Smooth rim crest peaking near u = 1.02 and tapering cleanly into ejecta blanket out to u = 2.3
    rim_in = smootherstep((u - 0.72) / 0.30)
    rim_out = 1.0 - smootherstep((u - 1.02) / 1.25)
    rim_bell = np.exp(-((u - 1.02) / 0.24) ** 2)
    ejecta = rim * (0.72 * rim_bell + 0.34 * rim_in * rim_out * (1.0 / (0.6 + u * u)))
    # Smooth window to zero at u = 2.35
    env = 1.0 - smootherstep((u - 1.75) / 0.60)
    delta = (bowl + ejecta) * env
    if peak > 0.0:
        delta += peak * np.exp(-(u / peak_w) ** 2.2)

    # Gently attenuate pre-existing interior roughness on large craters
    patch = dem[r0:r1, :][:, cols]
    if diam_km > 28.0:
        erase = 0.55 * (1.0 - smootherstep((u - 0.65) / 0.40))
        mean_bg = float(np.median(patch))
        patch = patch * (1.0 - erase) + mean_bg * erase
    patch = patch + delta.astype('float32')
    dem[r0:r1, cols] = patch
    if mask is not None:
        mask[r0:r1, cols] |= (u < 1.35)


def stamp_linear_tectonic(
    dem: np.ndarray,
    mask: np.ndarray,
    pts_lonlat: list[tuple[float, float]],
    radius_km: float,
    width_km: float,
    amp_m: float,
    mode: str,
    rng: np.random.Generator,
) -> None:
    """Stamp a smooth meandering canyon (chasma/vallis), scarp (rupes),
    or double-ridged icy groove (sulcus/fossa) along a spherical polyline."""
    if len(pts_lonlat) < 2:
        return
    h, w = dem.shape
    # Resample polyline into dense smooth points with subtle organic meander
    dense = []
    for i in range(len(pts_lonlat) - 1):
        lon0, lat0 = pts_lonlat[i]
        lon1, lat1 = pts_lonlat[i + 1]
        dlon = ((lon1 - lon0 + 180.0) % 360.0) - 180.0
        n_sub = max(12, int(math.hypot(dlon, lat1 - lat0) * 1.5))
        for k in range(n_sub):
            t = k / n_sub
            dense.append((lon_east_signed(lon0 + dlon * t), lat0 + (lat1 - lat0) * t))
    dense.append(pts_lonlat[-1])

    # Unit 3D vectors along the arc
    pts_rad = [(math.radians(lo), math.radians(la)) for lo, la in dense]
    vecs = np.array([[math.cos(la) * math.cos(lo), math.cos(la) * math.sin(lo), math.sin(la)] for lo, la in pts_rad], dtype='float32')
    n_pts = len(vecs)
    s_param = np.linspace(0.0, 1.0, n_pts, dtype='float32')

    # Bounding latitude window
    lats_all = [la for _, la in dense]
    pad_deg = max(8.0, math.degrees(width_km * 3.8 / radius_km))
    lat_min = max(-89.5, min(lats_all) - pad_deg)
    lat_max = min(89.5, max(lats_all) + pad_deg)
    r0 = max(0, int(math.floor((90.0 - lat_max) / 180.0 * h)))
    r1 = min(h, int(math.ceil((90.0 - lat_min) / 180.0 * h)) + 1)
    if r0 >= r1:
        return

    lats = np.radians(90.0 - (np.arange(r0, r1, dtype='float32') + 0.5) / h * 180.0)
    lons = np.radians((np.arange(w, dtype='float32') + 0.5) / w * 360.0 - 180.0)
    cl = np.cos(lats)[:, None]
    sl = np.sin(lats)[:, None]
    gx = cl * np.cos(lons)[None, :]
    gy = cl * np.sin(lons)[None, :]
    gz = np.broadcast_to(sl, gx.shape)

    # Find nearest polyline sample & signed cross-track distance
    # Subsample dense polyline to <= 64 control nodes for fast vectorized distance
    step = max(1, n_pts // 60)
    ctrl = vecs[::step]
    if not np.allclose(ctrl[-1], vecs[-1]):
        ctrl = np.vstack([ctrl, vecs[-1:]])
    ctrl_s = np.linspace(0.0, 1.0, len(ctrl), dtype='float32')
    # Tangent at each control point for signed cross-track side (needed for rupes scarps!)
    tang = np.zeros_like(ctrl)
    tang[1:-1] = ctrl[2:] - ctrl[:-2]
    tang[0] = ctrl[1] - ctrl[0]
    tang[-1] = ctrl[-1] - ctrl[-2]
    tang /= np.maximum(np.linalg.norm(tang, axis=1, keepdims=True), 1e-6)
    side_n = np.cross(ctrl, tang)
    side_n /= np.maximum(np.linalg.norm(side_n, axis=1, keepdims=True), 1e-6)

    # Chunk rows to keep memory tiny
    w_rad = max(width_km / radius_km, 2.0 / w * math.pi)
    max_ang = w_rad * 3.8
    ph1, ph2 = rng.uniform(0.0, 2.0 * math.pi, size=2)

    for rr0 in range(r0, r1, 64):
        rr1 = min(r1, rr0 + 64)
        sl_idx = slice(rr0 - r0, rr1 - r0)
        x = gx[sl_idx]
        y = gy[sl_idx]
        z = gz[sl_idx]
        # Dot with all control vectors: (rows, w, K)
        dots = x[:, :, None] * ctrl[None, None, :, 0] + y[:, :, None] * ctrl[None, None, :, 1] + z[:, :, None] * ctrl[None, None, :, 2]
        idx = np.argmax(dots, axis=2)
        best_dot = np.take_along_axis(dots, idx[:, :, None], axis=2)[:, :, 0]
        ang = np.arccos(np.clip(best_dot, -1.0, 1.0))
        if float(ang.min()) > max_ang:
            continue

        s_loc = ctrl_s[idx]
        # Signed cross-track coordinate
        sx = side_n[idx, 0] * x + side_n[idx, 1] * y + side_n[idx, 2] * z
        sgn = np.where(sx >= 0.0, 1.0, -1.0)
        # Organic meander along the arc
        meander = (0.28 * np.sin(s_loc * 14.0 + ph1) + 0.16 * np.sin(s_loc * 29.0 + ph2)) * w_rad
        u_signed = (sgn * ang + meander) / w_rad
        u = np.abs(u_signed)
        # Smooth sin^1.5 longitudinal taper so ends vanish gracefully with zero notches!
        end_taper = np.maximum(0.0, np.sin(np.clip(s_loc, 0.0, 1.0) * math.pi)) ** 1.5
        mod = 0.85 + 0.15 * np.sin(s_loc * 19.0 + ph2)

        if mode == 'chasma':
            # Flat-floored tectonic graben with smooth raised rift flanks
            trough = -amp_m * np.exp(-(u / 0.88) ** 3.2)
            flanks = 0.24 * amp_m * np.exp(-((u - 1.38) / 0.42) ** 2)
            delta = (trough + flanks) * end_taper * mod
        elif mode == 'rupes':
            # Asymmetric fault scarp (e.g. Verona Rupes: high plateau on one side, deep drop on the other)
            step_prof = np.tanh(u_signed * 1.45) * 0.5
            env = np.exp(-(u / 2.2) ** 2.4)
            delta = amp_m * step_prof * env * end_taper * mod
        else:  # sulcus / fossa: double-ridged narrow icy groove
            groove = -amp_m * np.exp(-(u / 0.65) ** 2.4)
            ridges = 0.48 * amp_m * np.exp(-((u - 1.05) / 0.34) ** 2)
            delta = (groove + ridges) * end_taper * mod

        dem[rr0:rr1] += delta.astype('float32')
        mask[rr0:rr1] |= (u < 1.8) & (end_taper > 0.08)


def stamp_corona(
    dem: np.ndarray,
    mask: np.ndarray,
    lat_deg: float,
    lon_deg: float,
    diam_km: float,
    radius_km: float,
    rng: np.random.Generator,
) -> None:
    """Stamp a concentric ovoid tectonic corona (Miranda: Inverness, Arden, Elsinore)."""
    h, w = dem.shape
    r_rad = 0.5 * diam_km / radius_km
    lat_c = math.radians(lat_deg)
    lon_c = math.radians(lon_deg)
    lats = np.radians(90.0 - (np.arange(h, dtype='float32') + 0.5) / h * 180.0)
    lons = np.radians((np.arange(w, dtype='float32') + 0.5) / w * 360.0 - 180.0)
    sin_lc, cos_lc = math.sin(lat_c), math.cos(lat_c)
    sin_la, cos_la = np.sin(lats)[:, None], np.cos(lats)[:, None]
    dl = lons[None, :] - lon_c
    ang = np.arccos(np.clip(sin_lc * sin_la + cos_lc * cos_la * np.cos(dl), -1.0, 1.0))
    az = np.arctan2(cos_la * np.sin(dl), cos_lc * sin_la - sin_lc * cos_la * np.cos(dl))
    rot = rng.uniform(0.0, math.pi)
    # Ovoid/chevron elongation + subtle multi-harmonic boundary
    elong = 1.0 + 0.22 * np.cos(2.0 * (az - rot)) + 0.08 * np.cos(3.0 * (az - rot))
    u = ang / (r_rad * elong)
    active = u < 1.35
    if not np.any(active):
        return
    # Organic broken tectonic ridges & troughs inside the corona + marginal rift trough
    env = 1.0 - smootherstep((u - 0.82) / 0.48)
    warp = 0.9 * np.sin(2.0 * az + rot) + 0.55 * np.cos(5.0 * az - 1.3 * rot) + 0.35 * np.sin(7.0 * az + 0.7)
    bands = np.sin(u * 13.5 + warp) * np.exp(-((u - 0.56) / 0.36) ** 2) * (0.65 + 0.35 * np.cos(3.0 * az + rot))
    margin_trough = -1150.0 * np.exp(-((u - 0.90) / 0.16) ** 2) * (0.75 + 0.25 * np.sin(4.0 * az + rot))
    interior_swell = 680.0 * np.exp(-(u / 0.68) ** 2.4)
    delta = (580.0 * bands + margin_trough + interior_swell) * env
    dem += delta.astype('float32')
    mask |= (u < 1.05)


def stamp_triton_cantaloupe(dem: np.ndarray, seed: int) -> None:
    """Subtle cellular 'cantaloupe terrain' dimples (25-40 km spacing, ~250 m relief)
    across Triton's western/northern Bubembe Regio, smoothly suppressed on the
    young south polar nitrogen-ice cap."""
    h, w = dem.shape
    rng = np.random.default_rng(seed + 77)
    # Bandpass cellular dimple field around ~35 km wavelength (circumference ~8500 km -> k ~ 240)
    fy = np.fft.fftfreq(h) * h
    fx = np.fft.fftfreq(w) * w
    k = np.hypot(fy[:, None] * 2.0, fx[None, :])
    spec = np.fft.fft2(rng.normal(size=(h, w)))
    band = np.exp(-((k - 185.0) / 55.0) ** 2) + 0.55 * np.exp(-((k - 95.0) / 35.0) ** 2)
    cells = np.fft.ifft2(spec * band).real.astype('float32')
    cells = (cells - float(cells.mean())) / max(float(cells.std()), 1e-6)
    # Soft dimple shaping (rounded ridges, gentle cellular pits)
    dimples = 260.0 * np.tanh(cells * 0.85) - 70.0 * (cells * cells - 1.0).clip(-1.5, 2.5)

    lat = 90.0 - (np.arange(h, dtype='float32') + 0.5) / h * 180.0
    lon = (np.arange(w, dtype='float32') + 0.5) / w * 360.0 - 180.0
    # Concentrates north of -15 deg (especially Bubembe Regio, lon -60..+40 and northern latitudes),
    # gently fading over the smooth south polar cap (lat < -25 deg).
    lat_w = smoothstep(-28.0, 5.0, lat)[:, None]
    polar_taper = smootherstep(np.clip(np.cos(np.radians(lat)) / math.cos(math.radians(78.0)), 0.0, 1.0))[:, None]
    lon_w = 0.65 + 0.35 * np.cos(np.radians(lon + 10.0))[None, :]
    dem += (dimples * lat_w * polar_taper * lon_w).astype('float32')


def derive_line_endpoints(feat: dict, radius_km: float, rng: np.random.Generator) -> list[tuple[float, float]]:
    """Convert an IAU feature's center/diameter + bounding polygon into a smooth 3-point arc."""
    lat0, lon0 = feat['lat'], feat['lon']
    pts = feat.get('polyPts') or []
    diam_km = max(float(feat['diamKm']), 80.0)
    if len(pts) >= 4:
        # Compute shortest-arc span around lon0
        dlons = [((lo - lon0 + 180.0) % 360.0) - 180.0 for lo, _ in pts]
        lats = [la for _, la in pts]
        lo_min, lo_max = min(dlons), max(dlons)
        la_min, la_max = min(lats), max(lats)
        # Preserve diagonal orientation when feature is elongated diagonally (e.g. Messina Chasmata)
        if feat['name'] == 'Messina Chasmata':
            return [(-100.0, -4.0), (-25.0, -33.3), (12.0, -64.0)]
        if feat['name'] == 'Verona Rupes':
            return [(-12.5, -5.5), (-12.2, -18.3), (-11.0, -31.1)]
        if feat['name'] == 'Kachina Chasmata':
            return [(-150.0, -24.5), (-114.0, -33.7), (-82.0, -40.5)]
        if feat['name'] == 'Kewpie Chasma':
            return [(-55.0, -15.0), (-33.1, -28.3), (-21.0, -49.0)]
        if feat['name'] == 'Korrigan Chasma':
            return [(-30.0, -15.0), (-12.5, -27.6), (-3.0, -37.5)]
        if feat['name'] == 'Mommur Chasma':
            return [(-58.0, -12.0), (-36.5, -16.3), (-20.0, -19.5)]
        if abs(lo_max - lo_min) >= abs(la_max - la_min):
            return [
                (lon_east_signed(lon0 + lo_min * 0.85), lat0 + (la_min - lat0) * 0.45),
                (lon0, lat0),
                (lon_east_signed(lon0 + lo_max * 0.85), lat0 + (la_max - lat0) * 0.45),
            ]
        return [
            (lon_east_signed(lon0 + lo_min * 0.45), la_min),
            (lon0, lat0),
            (lon_east_signed(lon0 + lo_max * 0.45), la_max),
        ]
    # Point-only sulcus/fossa (e.g. Triton): build an organic short arc of length ~diam_km
    half_deg = math.degrees(0.5 * diam_km / radius_km)
    az = rng.uniform(0.0, math.pi)
    cos_lat = max(math.cos(math.radians(lat0)), 0.25)
    dlat = half_deg * math.sin(az)
    dlon = half_deg * math.cos(az) / cos_lat
    return [
        (lon_east_signed(lon0 - dlon), np.clip(lat0 - dlat, -85.0, 85.0)),
        (lon0, lat0),
        (lon_east_signed(lon0 + dlon), np.clip(lat0 + dlat, -85.0, 85.0)),
    ]


def build_terrain(moon: str, cfg: dict, features: list[dict], meta: dict) -> None:
    print(f'[{moon}] Building triaxial + IAU nomenclature-constrained terrain ({cfg["width"]}x{cfg["height"]})', flush=True)
    fw, fh = cfg['featW'], cfg['featH']
    tw, th = cfg['width'], cfg['height']
    radius_m = cfg['radius']
    radius_km = radius_m / 1000.0
    rng = np.random.default_rng(cfg['seed'])

    dem = np.zeros((fh, fw), dtype='float32')
    constrained = np.zeros((fh, fw), dtype='bool')

    # 1. Geological background relief (gentle planetary undulations + fBM roughness)
    dem += fbm_periodic(fh, fw, cfg['seed'] + 1, octaves=5, base_freq=8.0) * (520.0 * cfg['roughScale'])
    dem += fbm_periodic(fh, fw, cfg['seed'] + 2, octaves=4, base_freq=36.0) * (190.0 * cfg['roughScale'])

    if cfg.get('isTriton'):
        stamp_triton_cantaloupe(dem, cfg['seed'])

    # 2. Separate named features by geological order:
    #    ancient giant basins -> coronae -> chasmata/rupes/sulci -> background craters -> named craters/paterae
    named_craters = [f for f in features if 'Crater' in f['type'] or 'Patera' in f['type'] or 'Cavus' in f['type']]
    giant_basins = [f for f in named_craters if f['diamKm'] >= 150.0]
    smaller_named = [f for f in named_craters if f['diamKm'] < 150.0]
    coronae = [f for f in features if 'Corona' in f['type']]
    tectonics = [f for f in features if any(k in f['type'] for k in ('Chasma', 'Vallis', 'Rupes', 'Sulcus', 'Fossa', 'Dorsum'))]
    plana = [f for f in features if 'Planitia' in f['type'] or 'Planum' in f['type']]

    # 2a. Ancient giant named basins FIRST (so subsequent cratering overprints naturally!)
    for f in sorted(giant_basins, key=lambda x: x['diamKm'], reverse=True):
        spec = cfg.get('specialCraters', {}).get(f['name'])
        stamp_crater(dem, constrained, f['lat'], f['lon'], f['diamKm'], radius_km, rng, special=spec, relaxed=True)

    # 2b. Seeded background craters (uniform on sphere via arcsin(uniform(-1,1)), power-law size distribution)
    n_bg = cfg['bgCraters']
    d_min, d_max = cfg['bgDiamRange']
    # Larger background craters first, smaller fresher ones later
    u_size = rng.uniform(0.0, 1.0, size=n_bg)
    diams = d_min * ((d_max / d_min) ** (u_size ** 2.4))
    diams.sort()
    diams = diams[::-1]
    lats_bg = np.degrees(np.arcsin(rng.uniform(-0.985, 0.985, size=n_bg)))
    lons_bg = rng.uniform(-180.0, 180.0, size=n_bg)
    for d_km, la, lo in zip(diams, lats_bg, lons_bg):
        stamp_crater(dem, None, float(la), float(lo), float(d_km), radius_km, rng, relaxed=(d_km > 45.0))

    # 2c. Triton walled cryo-volcanic plains (gentle depressed smooth floors with low raised rim)
    for f in plana:
        d_km = max(f['diamKm'], 160.0)
        stamp_crater(
            dem, constrained, f['lat'], f['lon'], d_km, radius_km, rng,
            special={'depth': 280.0, 'rim': 110.0, 'peak': 0.0, 'bowlPower': 5.0},
        )

    # 2d. Miranda concentric coronae
    for f in coronae:
        stamp_corona(dem, constrained, f['lat'], f['lon'], max(f['diamKm'], 200.0), radius_km, rng)

    # 2e. Tectonic canyons, rupes scarps, sulci, fossae
    for f in tectonics:
        pts = derive_line_endpoints(f, radius_km, rng)
        t = f['type']
        if 'Rupes' in t:
            if f['name'] == 'Verona Rupes':
                # Tallest known cliff in the Solar System (~15-20 km, smoothly tapered!)
                amp, width = 14800.0, 18.0
            elif f['name'] == 'Argier Rupes':
                amp, width = 4200.0, 14.0
            else:
                amp, width = 3400.0, 26.0
            stamp_linear_tectonic(dem, constrained, pts, radius_km, width, amp, 'rupes', rng)
        elif 'Chasma' in t or 'Vallis' in t:
            scale = 1.15 if f['name'] in ('Messina Chasmata', 'Kachina Chasmata') else 0.85
            stamp_linear_tectonic(
                dem, constrained, pts, radius_km,
                cfg['chasmaWidthKm'] * scale,
                cfg['chasmaDepth'] * scale,
                'chasma', rng,
            )
        else:
            # Sulcus / Fossa / Dorsum
            amp = 520.0 if cfg.get('isTriton') else 1200.0
            width = 16.0 if cfg.get('isTriton') else 14.0
            stamp_linear_tectonic(dem, constrained, pts, radius_km, width, amp, 'sulcus', rng)

    # 2f. Younger/medium named craters, paterae & cavi
    for f in sorted(smaller_named, key=lambda x: x['diamKm'], reverse=True):
        d_km = f['diamKm'] if f['diamKm'] > 0 else (38.0 if 'Patera' in f['type'] else 16.0)
        spec = cfg.get('specialCraters', {}).get(f['name'])
        if 'Patera' in f['type'] or 'Cavus' in f['type']:
            spec = {'depth': 420.0, 'rim': 120.0, 'peak': 0.0, 'bowlPower': 4.4}
        stamp_crater(dem, constrained, f['lat'], f['lon'], d_km, radius_km, rng, special=spec)

    # 3. Upsample to final terrain grid and add exact NAIF triaxial figure + fine micro-roughness
    if (tw, th) != (fw, fh):
        from scipy.ndimage import zoom as nd_zoom
        dem_full = nd_zoom(dem, (th / fh, tw / fw), order=1).astype('float32')
    else:
        dem_full = dem

    # Add fine polar-tapered grain
    dem_full += fbm_periodic(th, tw, cfg['seed'] + 3, octaves=3, base_freq=140.0) * (58.0 * cfg['roughScale'])

    # Restore exact NAIF pck00011.tpc triaxial ellipsoid radial delta
    lat_rad = np.radians(90.0 - (np.arange(th, dtype='float32') + 0.5) / th * 180.0)
    lon_rad = np.radians((np.arange(tw, dtype='float32') + 0.5) / tw * 360.0 - 180.0)
    dem_full += triaxial_delta_m(lat_rad, lon_rad, cfg['axes'], float(radius_m))

    # Smooth polar cap convergence above 88 deg
    for row in range(th):
        lat = abs(90.0 - (row + 0.5) / th * 180.0)
        if lat > 88.0:
            pole_row = 0 if row < th // 2 else -1
            wt = smootherstep((lat - 88.0) / 2.0)
            dem_full[row] = dem_full[row] * (1.0 - wt) + float(dem_full[pole_row].mean()) * wt
    for row in (0, -1):
        dem_full[row] = float(dem_full[row].mean())

    if not np.isfinite(dem_full).all():
        raise ValueError(f'{moon}: non-finite elevation samples generated')
    minimum, maximum = float(dem_full.min()), float(dem_full.max())
    constrained_frac = float(constrained.mean())

    out_dir = CACHE / moon
    out_dir.mkdir(parents=True, exist_ok=True)
    tif_path = out_dir / f'{moon}-triaxial-nomenclature-v1.tif'
    with rasterio.Env(GDAL_PAM_ENABLED='NO'):
        with rasterio.open(
            tif_path, 'w', driver='GTiff',
            width=tw, height=th, count=1, dtype='float32',
            crs=f'+proj=longlat +R={radius_m} +no_defs',
            transform=from_bounds(-180.0, -90.0, 180.0, 90.0, tw, th),
            compress='deflate', tiled=True, blockxsize=256, blockysize=256,
        ) as dst:
            dst.write(dem_full, 1)

    prepared_sha = sha(tif_path)
    report = dict(
        schema=1,
        body=moon,
        product='iau-triaxial-nomenclature-v1',
        width=tw,
        height=th,
        referenceRadiusMeters=radius_m,
        referenceAxesMeters=list(cfg['axes']),
        minMeters=minimum,
        maxMeters=maximum,
        namedFeatureCount=len(features),
        constrainedFraction=constrained_frac,
        preparedSha256=prepared_sha,
        sources=meta['files'],
        limitations='No unrestricted public global numeric DEM exists; terrain restores the exact NAIF pck00011.tpc triaxial/spherical figure and stamps official IAU/USGS named features plus seeded geological background terrain. Image brightness is never interpreted as height.',
    )
    (out_dir / 'preparation.json').write_text(json.dumps(report, indent=2) + '\n')

    config_path = ROOT / 'scripts/terrain-sources.json'
    config = json.loads(config_path.read_text())
    config[moon] = dict(
        product='iau-triaxial-nomenclature-v1',
        file=tif_path.name,
        url='offline-prepared:build-ice-giant-moons.py',
        sha256=prepared_sha,
        width=tw,
        height=th,
        sourceWest=-180,
        sourceScale=1,
        scaleMeters=cfg['scaleMeters'],
        referenceRadiusMeters=radius_m,
        sourceRadiusMeters=radius_m,
        sourceProjection='longlat',
        sourcePixelDegrees=360.0 / tw,
        sourceResolutionMeters=cfg['sourceResolutionMeters'],
        hillshadeResolutionMeters=cfg['hillshadeResolutionMeters'],
        maxZoom=cfg['maxZoom'],
        sampleSize=129,
        frame=cfg['frame'],
        verticalDatum=f'Radial meters above {radius_m} m sphere; NAIF pck00011 figure restored (no public global numeric DEM)',
        credit=cfg['credit'],
        sourceUrl=cfg['sourceUrl'],
        cacheSubdirectory=moon,
        coverageNotes='No unrestricted public global numeric DEM; terrain restores NAIF figure and IAU/USGS named landforms plus seeded background terrain. Voyager 2 imaged primarily the sunlit southern hemispheres (and south of ~+35 deg N on Triton); northern polar terrain is procedural.',
        license='NASA / JPL-Caltech / USGS / IAU public-domain Voyager 2 mosaics and planetary nomenclature',
    )
    config_path.write_text(json.dumps(config, indent=2) + '\n')
    print(f'[{moon}] Terrain ready: [{minimum:.1f}, {maximum:.1f}] m, named={len(features)}, constrained={constrained_frac*100:.1f}%, sha={prepared_sha[:12]}', flush=True)


def build_triton_color(cfg: dict) -> None:
    moon = 'triton'
    cw, ch = cfg['colorW'], cfg['colorH']
    cm = cfg['colorModel']
    print(f'[{moon}] Building Voyager 2 600 m color map ({cw}x{ch}) with smooth northern extrapolation', flush=True)
    with rasterio.open(CACHE / moon / 'sources/mosaic.tif') as src:
        raw = src.read([1, 2, 3], out_shape=(3, ch, cw), resampling=Resampling.bilinear).astype('float32') / 255.0

    # Valid Voyager 2 pixels (erode inward slightly to remove dark border fringe along terminator)
    raw_lum = raw.mean(axis=0)
    valid = raw_lum > 0.035
    dist_in = distance_transform_edt(valid)
    valid_clean = dist_in > cm['erodePx']
    obs_frac = float(valid_clean.mean())

    # Convert to linear reflectance before color calibration and smooth gap inpainting
    lin = np.where(raw <= 0.04045, raw / 12.92, ((raw + 0.055) / 1.055) ** 2.4).astype('float32')

    # Voyager 2 color filter calibration: Voyager 2 lacked a true red filter (orange/green/violet),
    # giving a slightly olive-green tint in northern cantaloupe terrain and compressed pinkish ice.
    # Apply a restrained, luminance-preserving visible-spectrum matrix that preserves all dark
    # wind streaks, bluish frost fringes, pinkish-cream south polar cap, and warm tan cantaloupe terrain.
    r0, g0, b0 = lin[0], lin[1], lin[2]
    r1 = np.clip(0.88 * r0 + 0.24 * g0 - 0.04 * b0, 0.0, 1.0)
    g1 = np.clip(0.15 * r0 + 0.72 * g0 + 0.11 * b0, 0.0, 1.0)
    b1 = np.clip(0.08 * r0 + 0.15 * g0 + 0.78 * b0, 0.0, 1.0)
    cal = np.stack([r1, g1, b1], axis=0)

    # Normalize overall albedo to Triton's high geometric albedo (p_V ~ 0.72 south cap, ~0.48-0.60 cantaloupe)
    lum = 0.2126 * cal[0] + 0.7152 * cal[1] + 0.0722 * cal[2]
    p10, p50, p95 = [float(x) for x in np.percentile(lum[valid_clean], [10, 50, 95])]
    rel = np.clip(lum / max(p50, 1e-3), 0.18, 2.6)
    target_lum = np.clip(cm['albedoMid'] * (rel ** 0.62), cm['albedoRange'][0], cm['albedoRange'][1])
    scale = target_lum / np.maximum(lum, 1e-4)
    # Keep saturation natural & restrained (gentle pinkish-ivory cap, warm dusty tan cantaloupe)
    cal_scaled = np.clip(cal * scale[None], 0.0, 1.0)
    gray = (0.2126 * cal_scaled[0] + 0.7152 * cal_scaled[1] + 0.0722 * cal_scaled[2])[None]
    # Subtle warm rose-ivory shift for Triton's nitrogen/methane ice tholin frost
    tint = np.array([1.03, 0.99, 0.97], dtype='float32')[:, None, None]
    cal_final = np.clip((gray + (cal_scaled - gray) * 0.78) * tint, 0.0, 1.0)

    # Smoothly extrapolate unobserved northern hemisphere (lat > ~+35 deg N)
    filled = np.stack([fill_missing_smooth(cal_final[c], valid_clean) for c in range(3)], axis=0)

    # Add very subtle low-contrast cantaloupe-like albedo grain strictly inside extrapolated north
    dist_miss = distance_transform_edt(~valid_clean).astype('float32')
    gap_w = smoothstep(4.0, 60.0, dist_miss)
    grain = fbm_periodic(ch, cw, cfg['seed'] + 91, octaves=4, base_freq=22.0)
    filled = np.clip(filled * (1.0 + 0.042 * grain[None] * gap_w[None]), 0.0, 1.0)

    # Smooth polar convergence above 85 deg
    for row in range(ch):
        lat = abs(90.0 - (row + 0.5) / ch * 180.0)
        if lat > 85.0:
            pole_row = 0 if row < ch // 2 else -1
            wt = smootherstep((lat - 85.0) / 5.0)
            filled[:, row] = filled[:, row] * (1.0 - wt) + filled[:, pole_row].mean(axis=1)[:, None] * wt

    srgb = np.rint(np.where(filled <= 0.0031308, filled * 12.92,
                            1.055 * (filled ** (1.0 / 2.4)) - 0.055) * 255.0).astype('uint8')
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
        width=cw,
        height=ch,
        observedFraction=round(obs_frac, 4),
        source='USGS Voyager 2 600 m global color mosaic (Triton_Voyager2_ClrMosaic_GlobalFill_600m.tif) with restrained visible-reflectance balance and smooth extrapolation across unobserved northern winter latitudes',
        longitude='east-positive-minus180-to180',
        observedPercentiles=[p10, p50, p95],
        linearLuminanceRange=[float(filled.min()), float(filled.max())],
        limitations=f'Voyager 2 observed {obs_frac*100:.1f}% of Triton (mainly south of ~+30 to +45 deg N) using orange/green/violet filters; northern winter latitudes are smoothly extrapolated from border reflectance with gentle procedural texture. No height inferred from brightness.',
        deliveredSha256=sha(webp_path),
        bytes=webp_path.stat().st_size,
    )
    (OUT / f'{moon}-color.json').write_text(json.dumps(report, indent=2) + '\n')
    print(f'[{moon}] Color ready: {webp_path.stat().st_size / 1e6:.2f} MB, obs={obs_frac*100:.1f}%, lin=[{filled.min():.3f}, {filled.max():.3f}]', flush=True)


def build_uranian_color(moon: str, cfg: dict) -> None:
    cw, ch = cfg['colorW'], cfg['colorH']
    cm = cfg['colorModel']
    print(f'[{moon}] Building Voyager 2 southern-mosaic color map ({cw}x{ch}) with northern extrapolation', flush=True)
    with warnings.catch_warnings():
        warnings.simplefilter('ignore', rasterio.errors.NotGeoreferencedWarning)
        with rasterio.open(CACHE / moon / 'sources' / cfg['mosaicFile']) as src:
            if src.count >= 3:
                arr = src.read([1, 2, 3], out_shape=(3, ch, cw), resampling=Resampling.bilinear).astype('float32') / 255.0
                mono_srgb = arr.mean(axis=0)
            else:
                mono_srgb = src.read(1, out_shape=(ch, cw), resampling=Resampling.bilinear).astype('float32') / 255.0

    # Erode observed southern-hemisphere mask inward to trim JPEG ringing along black terminator
    valid = mono_srgb > 0.045
    dist_in = distance_transform_edt(valid)
    valid_clean = dist_in > cm['erodePx']
    obs_frac = float(valid_clean.mean())

    mono_lin = np.where(mono_srgb <= 0.04045, mono_srgb / 12.92, ((mono_srgb + 0.055) / 1.055) ** 2.4).astype('float32')

    # Gently flatten extreme limb-to-pole shading gradient in the observed mosaic while preserving
    # real geological albedo features (Wunda bright ring, Inverness chevron, Hamlet dark floor, bright rays)
    obs_vals = mono_lin[valid_clean]
    p5, p50, p95, p995 = [float(x) for x in np.percentile(obs_vals, [5, 50, 95, 99.5])]

    # Fill missing northern hemisphere in linear reflectance space first,
    # relaxing smoothly toward the observed median so local terminator glare
    # or equatorial craters (e.g. Wunda) never streak across the unobserved cap.
    filled_mono = fill_missing_smooth(mono_lin, valid_clean, sigmas=(4, 14, 42, 120, 260), relax_to_median=0.88)

    # Gentle local contrast preservation + calibrated geometric albedo mapping
    rel = np.clip(filled_mono / max(p50, 1e-3), 0.14, 5.5)
    albedo = cm['albedoMid'] * (rel ** cm['contrastGamma'])

    if cm.get('preserveBrightRing'):
        # Umbriel: keep Wunda's bright white floor clearly crisp above dark background
        bright_mask = smoothstep(p95 * 1.15, max(p995, p95 * 1.45), filled_mono)
        albedo = albedo * (1.0 - bright_mask) + np.clip(albedo * 1.55, 0.36, cm['albedoRange'][1]) * bright_mask

    albedo = np.clip(albedo, cm['albedoRange'][0], cm['albedoRange'][1])

    # Add subtle low-contrast icy-surface micro-variation strictly inside the extrapolated northern hemisphere
    dist_miss = distance_transform_edt(~valid_clean).astype('float32')
    gap_w = smoothstep(4.0, 48.0, dist_miss)
    grain = (
        0.65 * fbm_periodic(ch, cw, cfg['seed'] + 81, octaves=4, base_freq=18.0)
        + 0.35 * fbm_periodic(ch, cw, cfg['seed'] + 82, octaves=3, base_freq=54.0)
    )
    albedo = np.clip(albedo * (1.0 + 0.055 * grain * gap_w), cm['albedoRange'][0], cm['albedoRange'][1])

    # Subtle spectrophotometric tint (HST / Voyager / ground-based icy-moon color)
    dark_mix = smoothstep(cm['darkThreshold'], cm['darkThreshold'] * 0.45, albedo)
    base_t = np.asarray(cm['baseTint'], dtype='float32')[:, None, None]
    dark_t = np.asarray(cm['darkTint'], dtype='float32')[:, None, None]
    tint = base_t * (1.0 - dark_mix[None]) + dark_t * dark_mix[None]
    tint /= tint.mean(axis=0, keepdims=True)
    rgb = np.clip(albedo[None] * tint, 0.0, 1.0)

    # Smooth polar convergence above 85 deg
    for row in range(ch):
        lat = abs(90.0 - (row + 0.5) / ch * 180.0)
        if lat > 85.0:
            pole_row = 0 if row < ch // 2 else -1
            wt = smootherstep((lat - 85.0) / 5.0)
            rgb[:, row] = rgb[:, row] * (1.0 - wt) + rgb[:, pole_row].mean(axis=1)[:, None] * wt

    srgb = np.rint(np.where(rgb <= 0.0031308, rgb * 12.92,
                            1.055 * (rgb ** (1.0 / 2.4)) - 0.055) * 255.0).astype('uint8')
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
        width=cw,
        height=ch,
        observedFraction=round(obs_frac, 4),
        source=f'JPL/USGS Voyager 2 monochrome southern-hemisphere mosaic with calibrated geometric albedo and subtle spectrophotometric tint: {cm["description"]}',
        longitude='east-positive-minus180-to180',
        observedPercentiles=[p5, p50, p95, p995],
        linearLuminanceRange=[float(rgb.min()), float(rgb.max())],
        limitations=f'Voyager 2 observed only {obs_frac*100:.1f}% of {moon.capitalize()} (southern hemisphere during the Jan 1986 Uranian solstice). The unobserved northern hemisphere is smoothly extrapolated from observed border reflectance with subtle procedural texture. Reconstructed visible appearance, not calibrated global visible RGB. No height inferred from brightness.',
        deliveredSha256=sha(webp_path),
        bytes=webp_path.stat().st_size,
    )
    (OUT / f'{moon}-color.json').write_text(json.dumps(report, indent=2) + '\n')
    print(f'[{moon}] Color ready: {webp_path.stat().st_size / 1e6:.2f} MB, obs={obs_frac*100:.1f}%, lin=[{rgb.min():.3f}, {rgb.max():.3f}]', flush=True)


def build_detail(moon: str, cfg: dict) -> None:
    """Seeded periodic icy-regolith / frost micro-detail (shading-only)."""
    size = 512
    is_triton = bool(cfg.get('isTriton'))
    is_dark = moon in ('umbriel', 'oberon')
    for medium in (False, True):
        rng = np.random.default_rng(cfg['naifId'] * 10 + int(medium))
        freqs = np.fft.fftfreq(size) * size
        k = np.hypot(freqs[:, None], freqs[None, :])
        spectrum = np.fft.fft2(rng.normal(size=(size, size)))
        spectrum *= np.exp(-(k / (48 if medium else 132)) ** 2) / np.maximum(k, 2.0) ** 0.84
        h = np.fft.ifft2(spectrum).real
        h = h / h.std()
        n_pits = (14 if medium else 32) if is_triton else (36 if medium else 78)
        yy, xx = np.mgrid[0:size, 0:size]
        for _ in range(n_pits):
            cy, cx = rng.uniform(0, size), rng.uniform(0, size)
            rad = rng.uniform(6.0, 20.0) if medium else rng.uniform(3.0, 10.0)
            dy = ((yy - cy + size / 2) % size) - size / 2
            dx = ((xx - cx + size / 2) % size) - size / 2
            u = np.hypot(dx, dy) / rad
            h += (-0.48 * np.exp(-(u / 0.84) ** 3.2) + 0.15 * np.exp(-((u - 1.04) / 0.22) ** 2))
        h = (h - h.mean()) / h.std()
        height = h * ((0.24 if is_triton else 0.38) if medium else (0.028 if is_triton else 0.042))
        spacing = (256.0 if medium else 64.0) / size
        sx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) / (2.0 * spacing)
        sy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) / (2.0 * spacing)
        norm = np.sqrt(1.0 + sx * sx + sy * sy)
        albedo_amp = 0.045 if is_triton else (0.075 if is_dark else 0.058)
        rough_base = 0.86 if is_triton else (0.93 if is_dark else 0.90)
        packed = np.stack([
            0.5 - sx / norm * 0.5,
            0.5 - sy / norm * 0.5,
            np.clip(0.5 + h * albedo_amp, 0.0, 1.0),
            np.clip(rough_base + h * 0.018, 0.80, 0.98),
        ])
        name = f'{moon}-medium-detail.png' if medium else f'{moon}-detail.png'
        write_png(OUT / name, np.rint(packed * 255.0))
    print(f'[{moon}] Detail textures ready', flush=True)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--bodies', nargs='+', choices=list(MOON_CONFIGS), default=list(MOON_CONFIGS))
    parser.add_argument('--color-only', action='store_true')
    parser.add_argument('--terrain-only', action='store_true')
    parser.add_argument('--detail-only', action='store_true')
    args = parser.parse_args()

    OUT.mkdir(exist_ok=True)
    sources_manifest = json.loads((CACHE / 'ice-giant-moons-sources.json').read_text())

    for moon in args.bodies:
        cfg = MOON_CONFIGS[moon]
        meta = sources_manifest[moon]
        for fname, info in meta['files'].items():
            fpath = CACHE / moon / 'sources' / fname
            if not fpath.exists() or fpath.stat().st_size != info['bytes'] or sha(fpath) != info['sha256']:
                raise ValueError(f'Missing or changed source for {moon}: {fname}; run fetch-ice-giant-moons.py')
        if args.color_only:
            if cfg.get('isTriton'):
                build_triton_color(cfg)
            else:
                build_uranian_color(moon, cfg)
            continue
        if args.detail_only:
            build_detail(moon, cfg)
            continue
        features = extract_features(moon, cfg)
        if not args.terrain_only:
            if cfg.get('isTriton'):
                build_triton_color(cfg)
            else:
                build_uranian_color(moon, cfg)
            build_detail(moon, cfg)
        build_terrain(moon, cfg, features, meta)


if __name__ == '__main__':
    main()
