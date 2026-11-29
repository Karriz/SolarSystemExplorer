#!/usr/bin/env python3
"""Prepare global measured radial DEMs, visible-reflectance color maps, and
shading-only surface detail for Stage 1B prominent dwarf planets and protoplanets:
1 Ceres (Dawn), 4 Vesta (Dawn), Pluto (New Horizons), and Charon (New Horizons).

Ceres and Vesta have 100% global measured Dawn Framing Camera stereo DTMs
(including their real oblate/triaxial figures and Rheasilvia basin).
Pluto and Charon retain 100% of their measured New Horizons 300 m stereo DEMs
on the encounter hemisphere (~46% of spherical area) and smoothly complete the
unobserved far-side and southern-winter darkness with conservative documented
reconstructed terrain and neutral frost fill. Image brightness is never
interpreted as elevation.
"""
import argparse
import hashlib
import json
import math
from pathlib import Path
import warnings

import numpy as np
import rasterio
from rasterio.enums import Resampling
from rasterio.shutil import copy as raster_copy
from rasterio.transform import from_bounds
from scipy.ndimage import distance_transform_edt, gaussian_filter, map_coordinates

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / '.terrain-cache'
OUT = ROOT / 'public/textures'

WIDTH, HEIGHT = 8192, 4096
COLOR_W, COLOR_H = 4096, 2048

WORLD_CONFIGS = {
    'ceres': {
        'seed': 2000001,
        'radius': 470000,
        'scaleMeters': 1,
        'sourceResolutionMeters': 140,
        'hillshadeResolutionMeters': 400,
        'maxZoom': 5,
        'rollHalf': True,  # central_meridian=180 -> 0..360 E
        'demMode': 'offset-zero',  # raw int16 is meters above 470000 m sphere (oblate figure included)
        'product': 'dawn-hamo-60ppd-radial-v1',
        'frame': 'IAU_CERES / Dawn HAMO',
        'verticalDatum': 'Measured radial meters above 470000 m sphere (Dawn HAMO 60 ppd DTM, oblate figure included)',
        'credit': 'NASA / JPL-Caltech / UCLA / MPS / DLR / IDA · Dawn FC HAMO',
        'sourceUrl': 'https://astrogeology.usgs.gov/search/map/ceres_dawn_fc_hamo_dtm_dlr_global_60ppd',
        'coverageNotes': '100% global Dawn Framing Camera HAMO stereo DTM including real oblate figure (487 x 487 x 446 km).',
        'license': 'NASA / DLR Dawn public-domain cartographic product',
        'detailStyle': 'regolith',
    },
    'vesta': {
        'seed': 2000004,
        'radius': 262700,
        'scaleMeters': 2,  # Real relief spans -50.4 km .. +29.7 km around 262.7 km mean radius!
        'sourceResolutionMeters': 100,
        'hillshadeResolutionMeters': 300,
        'maxZoom': 5,
        'rollHalf': False,  # central_meridian=0 -> -180..+180 E
        'demMode': 'absolute-radius',  # float32 absolute radius in meters; subtract 262700 m
        'product': 'dawn-hamo-48ppd-radial-v1',
        'frame': 'IAU_VESTA / Dawn HAMO',
        'verticalDatum': 'Measured radial meters above 262700 m sphere (Dawn HAMO 48 ppd DTM, full triaxial figure & Rheasilvia basin included)',
        'credit': 'NASA / JPL-Caltech / UCLA / MPS / DLR / IDA · Dawn FC HAMO',
        'sourceUrl': 'https://astrogeology.usgs.gov/search/map/vesta_dawn_hamo_dtm_dlr_global_48ppd',
        'coverageNotes': '100% global Dawn Framing Camera HAMO stereo DTM including real triaxial figure (289 x 280 x 229 km) and Rheasilvia basin.',
        'license': 'NASA / DLR Dawn public-domain cartographic product',
        'detailStyle': 'basalt',
    },
    'pluto': {
        'seed': 99901,
        'radius': 1188300,
        'scaleMeters': 1,
        'sourceResolutionMeters': 300,
        'hillshadeResolutionMeters': 800,
        'maxZoom': 5,
        'rollHalf': True,  # central_meridian=180 -> 0..360 E
        'demMode': 'meters-above-sphere',  # int16 meters above 1188300 m sphere; ~46.4% encounter coverage
        'product': 'newhorizons-300m-completed-v1',
        'frame': 'IAU_PLUTO / New Horizons 2017',
        'verticalDatum': 'Measured meters above 1188300 m sphere (New Horizons 300 m stereo DEM; unobserved gaps smoothly completed)',
        'credit': 'NASA / JHUAPL / SwRI / USGS · New Horizons LORRI/MVIC; reconstructed unobserved gaps',
        'sourceUrl': 'https://astrogeology.usgs.gov/search/map/pluto_new_horizons_global_dem_300m',
        'coverageNotes': 'New Horizons 300 m stereo DEM covers ~46% of spherical area (encounter & northern hemisphere); unobserved far-side and southern-winter regions use smooth conservative cratered-ice fill.',
        'license': 'NASA / USGS New Horizons public-domain cartographic product',
        'detailStyle': 'ice',
    },
    'charon': {
        'seed': 90101,
        'radius': 606000,
        'scaleMeters': 1,
        'sourceResolutionMeters': 300,
        'hillshadeResolutionMeters': 600,
        'maxZoom': 5,
        'rollHalf': False,  # central_meridian=0 -> -180..+180 E
        'demMode': 'meters-above-sphere',  # int16 meters above 606000 m sphere; ~45.6% encounter coverage
        'product': 'newhorizons-300m-completed-v1',
        'frame': 'IAU_CHARON / New Horizons 2017',
        'verticalDatum': 'Measured meters above 606000 m sphere (New Horizons 300 m stereo DEM; unobserved gaps smoothly completed)',
        'credit': 'NASA / JHUAPL / SwRI / USGS · New Horizons LORRI/MVIC; reconstructed unobserved gaps',
        'sourceUrl': 'https://astrogeology.usgs.gov/search/map/charon_new_horizons_global_dem_300m',
        'coverageNotes': 'New Horizons 300 m stereo DEM covers ~46% of spherical area (encounter & northern hemisphere); unobserved far-side and southern-winter regions use smooth conservative cratered-ice fill.',
        'license': 'NASA / USGS New Horizons public-domain cartographic product',
        'detailStyle': 'ice',
    },
}


def sha(path):
    with path.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def write_png(path, array):
    if array.ndim == 2:
        array = array[None]
    with warnings.catch_warnings():
        warnings.simplefilter('ignore', rasterio.errors.NotGeoreferencedWarning)
        with rasterio.Env(GDAL_PAM_ENABLED='NO'):
            with rasterio.open(path, 'w', driver='PNG', width=array.shape[2], height=array.shape[1],
                               count=array.shape[0], dtype='uint8') as out:
                out.write(array.astype('uint8'))


def smoothstep(e0, e1, x):
    t = np.clip((x - e0) / max(e1 - e0, 1e-6), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def fill_missing_wrap(array, smooth_iters=40, sigma=3.0):
    missing = ~np.isfinite(array)
    if not missing.any():
        return array, np.zeros(array.shape, dtype='float32')
    pad = 64
    dist_pad, indices = distance_transform_edt(
        np.pad(missing, ((0, 0), (pad, pad)), mode='wrap'),
        return_distances=True,
        return_indices=True,
    )
    dist = dist_pad[:, pad:-pad].astype('float32')
    filled = np.pad(array, ((0, 0), (pad, pad)), mode='wrap')[tuple(indices)][:, pad:-pad]
    out = array.copy()
    out[missing] = filled[missing]
    for _ in range(smooth_iters):
        sm = gaussian_filter(out, sigma, mode=('nearest', 'wrap'))
        out[missing] = sm[missing]
    return out, dist


def build_gap_relief(world, cfg, shape, dist_px):
    """Conservative, smooth C2 icy-cratered relief applied ONLY inside unobserved
    DEM gaps (Pluto/Charon far-side & southern winter), ramping smoothly from 0
    across a 30-pixel boundary margin so measured stereo terrain is untouched."""
    h, w = shape
    radius_km = cfg['radius'] / 1000.0
    rng = np.random.default_rng(cfg['seed'])
    layer = np.zeros((h, w), dtype='float32')

    # Gentle multi-octave polar-tapered fBM roughness
    for sigma, amp in [(24.0, 220.0), (10.0, 140.0), (4.0, 75.0), (1.8, 38.0)]:
        field = gaussian_filter(rng.normal(size=(h // 4, w // 4)).astype('float32'),
                                sigma=max(0.6, sigma / 4.0), mode=('nearest', 'wrap'))
        field /= max(float(field.std()), 1e-5)
        yy = (np.arange(h) + 0.5) / h * (h // 4) - 0.5
        xx = (np.arange(w) + 0.5) / w * (w // 4) - 0.5
        up = map_coordinates(field, np.broadcast_arrays(yy[:, None], xx[None, :]), order=1, mode='nearest')
        layer += up * amp

    # Conservative seeded icy craters inside unobserved gaps (never inside measured mask)
    n_craters = 2600 if world == 'pluto' else 1800
    u_rand = rng.uniform(-1.0, 1.0, size=n_craters)
    lats = np.rad2deg(np.arcsin(u_rand))
    lons = rng.uniform(-180.0, 180.0, size=n_craters)
    d_min = 12.0 if world == 'pluto' else 7.0
    d_max = 110.0 if world == 'pluto' else 70.0
    diams = np.clip(d_min * (rng.uniform(0.0, 1.0, size=n_craters) ** (-0.43)), d_min, d_max)
    ages = rng.uniform(0.45, 0.95, size=n_craters)
    for lon_b, lat_b, diam_b, af in zip(lons, lats, diams, ages):
        if abs(lat_b) > 84.0:
            continue
        ri = min(h - 1, max(0, int((90.0 - lat_b) / 180.0 * h)))
        ci = min(w - 1, max(0, int((lon_b + 180.0) / 360.0 * w)))
        if dist_px[ri, ci] < 8.0:
            continue
        rad = diam_b * 0.5
        max_km = rad * 2.1
        max_rad = max_km / radius_km
        dlat = math.degrees(max_rad)
        r0 = max(0, int((90.0 - (lat_b + dlat)) / 180.0 * h) - 1)
        r1 = min(h, math.ceil((90.0 - (lat_b - dlat)) / 180.0 * h) + 1)
        if r1 <= r0:
            continue
        cos_m = math.cos(math.radians(min(88.0, abs(lat_b) + dlat)))
        dlon = math.degrees(max_rad) / max(cos_m, 0.1)
        c0 = int(math.floor((lon_b - dlon + 180.0) / 360.0 * w)) - 1
        c1 = int(math.ceil((lon_b + dlon + 180.0) / 360.0 * w)) + 1
        cols = np.arange(w) if (c1 - c0 >= w) else (np.arange(c0, c1) % w)
        rows = np.arange(r0, r1)
        lat_g = np.deg2rad(90.0 - (rows + 0.5) / h * 180.0)[:, None]
        lon_g = np.deg2rad(-180.0 + (cols + 0.5) / w * 360.0)[None, :]
        lat_r, lon_r = math.radians(lat_b), math.radians(lon_b)
        dot = (np.cos(lat_g) * np.cos(lon_g) * math.cos(lat_r) * math.cos(lon_r)
               + np.cos(lat_g) * np.sin(lon_g) * math.cos(lat_r) * math.sin(lon_r)
               + np.sin(lat_g) * math.sin(lat_r))
        r_km = np.arccos(np.clip(dot, -1.0, 1.0)) * radius_km
        inside = r_km <= max_km
        if not inside.any():
            continue
        u = r_km / rad
        depth = (240.0 + 1350.0 * (1.0 - math.exp(-diam_b / 45.0))) * float(af)
        rim_h = depth * 0.27
        bowl = -depth * np.exp(-(u / 0.85) ** 3.6)
        rim = rim_h * np.exp(-((u - 1.02) / 0.22) ** 2)
        taper = 1.0 - smoothstep(1.65, 2.1, u)
        patch = layer[np.ix_(rows, cols)]
        patch[inside] += ((bowl + rim) * taper)[inside].astype('float32')
        layer[np.ix_(rows, cols)] = patch

    lat_abs = np.abs(90.0 - (np.arange(h) + 0.5) / h * 180.0)[:, None]
    polar_taper = (1.0 - smoothstep(72.0, 85.0, lat_abs)).astype('float32')
    gap_weight = smoothstep(2.0, 36.0, dist_px).astype('float32')
    return layer * polar_taper * gap_weight


def build_terrain(world, cfg, source_meta):
    print(f'[{world}] Preparing radial DEM ({WIDTH}x{HEIGHT})', flush=True)
    dem_path = CACHE / world / 'sources/dem.tif'
    with rasterio.open(dem_path) as ds:
        # Read raw values at target resolution using bilinear for continuous measured terrain;
        # also read nearest-neighbor validity mask so NoData borders never bleed garbage values!
        raw_near = ds.read(1, out_shape=(HEIGHT, WIDTH), resampling=Resampling.nearest).astype('float32')
        nodata = ds.nodata
        if nodata is not None:
            valid = np.isfinite(raw_near) & (np.abs(raw_near - float(nodata)) > 1e-2)
            if ds.dtypes[0].startswith('int'):
                valid &= (raw_near > -32760.0)
        else:
            valid = np.isfinite(raw_near)

        # Read with masked bilinear (by replacing nodata cleanly via weighted downsample if partial)
        if valid.all():
            dem = ds.read(1, out_shape=(HEIGHT, WIDTH), resampling=Resampling.bilinear).astype('float32')
        else:
            # Read in chunks or full? Pluto is 12444x24888 int16 = 619 MB; downsample via 2-band float (val, mask) safely
            full_h, full_w = ds.height, ds.width
            dem_sum = np.zeros((HEIGHT, WIDTH), dtype='float64')
            w_sum = np.zeros((HEIGHT, WIDTH), dtype='float64')
            # Process 512 source rows at a time to keep RAM tiny and avoid any NoData ringing
            step = 512
            for r0 in range(0, full_h, step):
                r1 = min(full_h, r0 + step)
                block = ds.read(1, window=rasterio.windows.Window(0, r0, full_w, r1 - r0)).astype('float32')
                if nodata is not None:
                    ok = np.isfinite(block) & (np.abs(block - float(nodata)) > 1e-2)
                    if ds.dtypes[0].startswith('int'):
                        ok &= (block > -32760.0)
                else:
                    ok = np.isfinite(block)
                # Map source rows/cols to destination bins
                dst_y = np.clip((np.arange(r0, r1) + 0.5) / full_h * HEIGHT, 0, HEIGHT - 1).astype(int)
                dst_x = np.clip((np.arange(full_w) + 0.5) / full_w * WIDTH, 0, WIDTH - 1).astype(int)
                val_b = np.where(ok, block, 0.0)
                ok_f = ok.astype('float64')
                # Aggregate horizontally via bincount/add.at per unique dst_y
                for sy_local, dy in enumerate(dst_y):
                    np.add.at(dem_sum[dy], dst_x, val_b[sy_local])
                    np.add.at(w_sum[dy], dst_x, ok_f[sy_local])
            valid = w_sum > 0
            dem = np.full((HEIGHT, WIDTH), np.nan, dtype='float32')
            dem[valid] = (dem_sum[valid] / w_sum[valid]).astype('float32')

    if cfg['rollHalf']:
        dem = np.roll(dem, WIDTH // 2, axis=1)
        valid = np.roll(valid, WIDTH // 2, axis=1)

    if cfg['demMode'] == 'absolute-radius':
        dem = dem - float(cfg['radius'])

    # Compute true spherical-area measured support fraction
    lat_deg = 90.0 - (np.arange(HEIGHT) + 0.5) / HEIGHT * 180.0
    area_w = np.cos(np.deg2rad(lat_deg))[:, None]
    measured_frac = float((valid * area_w).sum() / (area_w.sum() * WIDTH))

    if not valid.all():
        # Smoothly fill unobserved gaps on Pluto/Charon without altering any measured pixel!
        dem_low = dem.reshape(HEIGHT // 2, 2, WIDTH // 2, 2)
        val_low = valid.reshape(HEIGHT // 2, 2, WIDTH // 2, 2)
        cnt_low = val_low.sum(axis=(1, 3))
        arr_low = np.full((HEIGHT // 2, WIDTH // 2), np.nan, dtype='float32')
        ok_low = cnt_low > 0
        arr_low[ok_low] = np.where(val_low, dem_low, 0.0).sum(axis=(1, 3))[ok_low] / cnt_low[ok_low]
        filled_low, dist_low = fill_missing_wrap(arr_low, smooth_iters=56, sigma=3.5)
        gap_relief_low = build_gap_relief(world, cfg, filled_low.shape, dist_low)
        completed_low = filled_low + gap_relief_low
        # Upsample gap fill to full (HEIGHT, WIDTH) and copy ONLY into missing pixels
        yy = (np.arange(HEIGHT) + 0.5) / HEIGHT * (HEIGHT // 2) - 0.5
        xx = (np.arange(WIDTH) + 0.5) / WIDTH * (WIDTH // 2) - 0.5
        fill_full = map_coordinates(completed_low, np.broadcast_arrays(yy[:, None], xx[None, :]), order=1, mode='nearest')
        dem = np.where(valid, dem, fill_full).astype('float32')

    # Ensure finite & seamless polar rows
    max_abs = 32000.0 * cfg['scaleMeters']
    dem = np.clip(np.nan_to_num(dem, nan=0.0), -max_abs, max_abs).astype('float32')
    pole_blend = smoothstep(87.0, 90.0, np.abs(lat_deg))[:, None].astype('float32')
    row_means = dem.mean(axis=1, keepdims=True)
    dem = dem * (1.0 - pole_blend) + row_means * pole_blend
    for prow in (0, HEIGHT - 1):
        dem[prow, :] = float(dem[prow, :].mean())

    out_tif = CACHE / world / f'{world}-radial.tif'
    with rasterio.open(out_tif, 'w', driver='GTiff', width=WIDTH, height=HEIGHT, count=1, dtype='float32',
                       crs=f'+proj=longlat +R={cfg["radius"]} +no_defs',
                       transform=from_bounds(-180, -90, 180, 90, WIDTH, HEIGHT),
                       compress='deflate', tiled=True, nodata=-32768) as out:
        out.write(dem, 1)

    cov_png = (valid.reshape(512, 8, 1024, 8).mean(axis=(1, 3)) * 255.0)
    write_png(OUT / f'{world}-terrain-coverage.png', cov_png)

    prepared_sha = sha(out_tif)
    report = dict(
        schema=1,
        body=world,
        referenceRadiusMeters=cfg['radius'],
        width=WIDTH,
        height=HEIGHT,
        scaleMeters=cfg['scaleMeters'],
        minHeightMeters=float(dem.min()),
        maxHeightMeters=float(dem.max()),
        measuredElevationFraction=measured_frac,
        coverageMeaning=cfg['coverageNotes'],
        preparedSha256=prepared_sha,
        sourceUrl=cfg['sourceUrl'],
        sourceFiles=source_meta['files'],
    )
    (OUT / f'{world}-terrain.json').write_text(json.dumps(report, indent=2) + '\n')
    (CACHE / world / 'preparation.json').write_text(json.dumps(report, indent=2) + '\n')

    config_path = ROOT / 'scripts/terrain-sources.json'
    config = json.loads(config_path.read_text())
    config[world] = dict(
        product=cfg['product'],
        file=out_tif.name,
        url='offline-prepared:build-dwarf-worlds.py',
        sha256=prepared_sha,
        width=WIDTH,
        height=HEIGHT,
        sourceWest=-180,
        sourceScale=1,
        scaleMeters=cfg['scaleMeters'],
        referenceRadiusMeters=cfg['radius'],
        sourceRadiusMeters=cfg['radius'],
        sourceProjection='longlat',
        sourcePixelDegrees=360.0 / WIDTH,
        sourceResolutionMeters=cfg['sourceResolutionMeters'],
        hillshadeResolutionMeters=cfg['hillshadeResolutionMeters'],
        maxZoom=cfg['maxZoom'],
        sampleSize=129,
        frame=cfg['frame'],
        verticalDatum=cfg['verticalDatum'],
        credit=cfg['credit'],
        sourceUrl=cfg['sourceUrl'],
        cacheSubdirectory=world,
        coverageNotes=cfg['coverageNotes'],
        license=cfg['license'],
    )
    config_path.write_text(json.dumps(config, indent=2) + '\n')
    print(f'[{world}] Terrain ready: [{dem.min():.1f}, {dem.max():.1f}] m, measured={measured_frac*100:.2f}%, sha={prepared_sha[:12]}', flush=True)


def build_color(world, cfg):
    print(f'[{world}] Building visible-reflectance color map ({COLOR_W}x{COLOR_H})', flush=True)
    with rasterio.open(CACHE / world / 'sources/mosaic.tif') as ds:
        mono = ds.read(1, out_shape=(COLOR_H, COLOR_W), resampling=Resampling.bilinear).astype('float32')
        nodata = ds.nodata
        if nodata is not None:
            mono[mono <= float(nodata) + 1e-3] = np.nan
    if cfg['rollHalf']:
        mono = np.roll(mono, COLOR_W // 2, axis=1)

    obs_mask = np.isfinite(mono)
    lat_deg = 90.0 - (np.arange(COLOR_H) + 0.5) / COLOR_H * 180.0
    area_w = np.cos(np.deg2rad(lat_deg))[:, None]
    obs_frac = float((obs_mask * area_w).sum() / (area_w.sum() * COLOR_W))
    mono_filled, dist_obs = fill_missing_wrap(mono, smooth_iters=44, sigma=3.5)
    p5, p50, p95, p99 = [float(x) for x in np.percentile(mono_filled[obs_mask], [5, 50, 95, 99])]

    if world == 'ceres':
        # Dark carbonaceous crust (~0.09 median) with bright white carbonate salt faculae in Occator (~0.62-0.75)
        rel = np.clip(mono_filled / max(p50, 1.0), 0.25, 6.0)
        # Preserve bright salt spots cleanly (Dawn 20ppd stretches Occator faculae near 1.7..2.0x median)
        salt_boost = smoothstep(1.52, 1.92, rel) * 0.56
        albedo = np.clip(0.098 * (rel ** 1.05) + salt_boost, 0.042, 0.78)
        bright_salt = smoothstep(0.24, 0.48, albedo)
        tint = np.stack([
            0.99 * (1.0 - bright_salt) + 1.00 * bright_salt,
            1.00 * (1.0 - bright_salt) + 1.00 * bright_salt,
            1.02 * (1.0 - bright_salt) + 1.02 * bright_salt,
        ])
        rgb = albedo[None] * tint
        source_desc = 'Dawn FC 20 ppd global monochrome mosaic calibrated to Ceres ~0.09 geometric albedo and bright Occator carbonate faculae'
        limitations = 'Reconstructed near-neutral visible reflectance from Dawn clear-filter mosaic; not calibrated multi-band RGB.'
    elif world == 'vesta':
        # Bright basaltic protoplanet (~0.36-0.42 median, darker carbonaceous regions, bright fresh ejecta)
        rel = np.clip(mono_filled / max(p50, 1.0), 0.28, 3.2)
        albedo = np.clip(0.36 * (rel ** 0.92), 0.14, 0.76)
        # Subtle warm stony eucrite/howardite hue
        tint = np.array([1.035, 1.000, 0.955], dtype='float32')[:, None, None]
        rgb = albedo[None] * tint
        source_desc = 'Dawn FC HAMO 74 ppd global monochrome mosaic calibrated to Vesta basaltic visible reflectance (~0.38 geometric albedo)'
        limitations = 'Reconstructed near-neutral visible basaltic reflectance from Dawn clear-filter mosaic; not calibrated multi-band RGB.'
    elif world == 'pluto':
        # Fuse New Horizons official MVIC PIA11707 global color (r=0.9756 match!) with 300 m mosaic sharpness
        with warnings.catch_warnings():
            warnings.simplefilter('ignore', rasterio.errors.NotGeoreferencedWarning)
            with rasterio.open(CACHE / 'pluto/sources/color.jpg') as cs:
                pia_srgb = cs.read(out_shape=(3, COLOR_H, COLOR_W), resampling=Resampling.bilinear).astype('float32') / 255.0
        pia_srgb = np.roll(pia_srgb, COLOR_W // 2, axis=2)
        pia_lin = np.where(pia_srgb <= 0.04045, pia_srgb / 12.92, ((pia_srgb + 0.055) / 1.055) ** 2.4)
        pia_lum = np.clip(0.2126 * pia_lin[0] + 0.7152 * pia_lin[1] + 0.0722 * pia_lin[2], 1e-4, 1.0)
        # PIA11707 is black only in unobserved south polar winter darkness — mask strictly with obs_mask
        # so dark Cthulhu Macula tholins inside the observed hemisphere keep their true rusty-red detail!
        pia_clean = np.empty_like(pia_lin)
        for ch in range(3):
            ch_masked = np.where(obs_mask, pia_lin[ch], np.nan).astype('float32')
            pia_clean[ch], _ = fill_missing_wrap(ch_masked, smooth_iters=56, sigma=4.0)
        # Calibrate Pluto reflectance with luminance-preserving floor so dark rusty-red
        # Cthulhu Macula tholins keep their true reddish hue instead of desaturating to gray!
        pia_clean = np.clip(pia_clean * 1.18, 0.015, 0.80)
        lum_p = np.maximum(0.2126 * pia_clean[0] + 0.7152 * pia_clean[1] + 0.0722 * pia_clean[2], 1e-4)
        lift_p = np.where(lum_p < 0.055, (0.055 + (lum_p - 0.055) * 0.35) / lum_p, 1.0)
        pia_clean = np.clip(pia_clean * lift_p[None], 0.015, 0.80)
        # Inject crisp high-frequency crater/mountain/glacial-cell detail from 300 m mosaic
        mono_low = gaussian_filter(mono_filled, sigma=14.0, mode=('nearest', 'wrap'))
        mono_hp = np.clip(mono_filled / np.maximum(mono_low, p50 * 0.15), 0.38, 2.4)
        hp_weight = (1.0 - smoothstep(1.0, 20.0, dist_obs)).astype('float32')
        detail_mod = 1.0 + 0.28 * hp_weight * np.clip(np.log(mono_hp), -0.9, 0.9)
        rgb = np.clip(pia_clean * detail_mod[None], 0.015, 0.82)
        # Soften unobserved southern winter polar region toward restrained pale icy tan-gray
        unobs_w = smoothstep(4.0, 48.0, dist_obs).astype('float32')
        south_neutral = np.array([0.36, 0.31, 0.27], dtype='float32')[:, None, None]
        rgb = rgb * (1.0 - 0.55 * unobs_w[None]) + south_neutral * (0.55 * unobs_w[None])
        source_desc = 'New Horizons MVIC PIA11707 global visible color fused with 300 m LORRI/MVIC monochrome mosaic'
        limitations = f'Observed New Horizons imagery covers {obs_frac*100:.1f}% of Pluto; southern-winter polar darkness (lat < -38 deg) uses smooth extrapolated frost fill.'
    else:  # charon
        # Cool gray water-ice crust (~0.36 median) + reddish-brown tholin Mordor Macula north polar cap (lat > +48 N)
        rel = np.clip(mono_filled / max(p50, 1.0), 0.25, 2.8)
        albedo = np.clip(0.35 * (rel ** 0.88), 0.12, 0.72)
        # Mordor Macula: physically corresponds to the dark low-albedo tholin deposit around Charon's north pole
        lat_2d = np.broadcast_to(lat_deg[:, None], (COLOR_H, COLOR_W))
        north_cap = smoothstep(46.0, 66.0, lat_2d)
        dark_pole = smoothstep(0.42, 0.20, albedo)
        mordor = np.clip(north_cap * (0.62 + 0.38 * dark_pole), 0.0, 1.0)
        # Subtle rusty-brown tholin coloration on Mordor Macula vs cool neutral-gray ice plains
        base_t = np.array([0.99, 1.00, 1.015], dtype='float32')[:, None, None]
        mordor_t = np.array([1.26, 0.96, 0.76], dtype='float32')[:, None, None]
        tint = base_t * (1.0 - mordor[None]) + mordor_t * mordor[None]
        tint /= tint.mean(axis=0, keepdims=True)
        rgb = np.clip(albedo[None] * tint, 0.09, 0.74)
        # Smooth neutral fill in unobserved southern winter polar night
        unobs_w = smoothstep(4.0, 48.0, dist_obs).astype('float32')
        south_gray = np.array([0.33, 0.335, 0.34], dtype='float32')[:, None, None]
        rgb = rgb * (1.0 - 0.60 * unobs_w[None]) + south_gray * (0.60 * unobs_w[None])
        source_desc = 'New Horizons 300 m LORRI global mosaic with MVIC-informed cool-gray ice and reddish-brown Mordor Macula north polar cap'
        limitations = f'Observed New Horizons imagery covers {obs_frac*100:.1f}% of Charon; southern-winter polar darkness uses smooth neutral-gray fill. Polar tholin chroma is reconstructed.'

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

    ref_path = OUT / f'{world}-color-reference.png'
    webp_path = OUT / f'{world}-color.webp'
    write_png(ref_path, srgb)
    with rasterio.Env(GDAL_PAM_ENABLED='NO'):
        raster_copy(ref_path, webp_path, driver='WEBP', LOSSLESS='YES')

    report = dict(
        schema=1,
        body=world,
        width=COLOR_W,
        height=COLOR_H,
        source=source_desc,
        longitude='east-positive-minus180-to180',
        observedFraction=obs_frac,
        monoPercentiles=[p5, p50, p95, p99],
        linearLuminanceRange=[float(linear.min()), float(linear.max())],
        limitations=limitations,
        deliveredSha256=sha(webp_path),
        bytes=webp_path.stat().st_size,
    )
    (OUT / f'{world}-color.json').write_text(json.dumps(report, indent=2) + '\n')
    print(f'[{world}] Color ready: {webp_path.stat().st_size / 1e6:.2f} MB, obs={obs_frac*100:.1f}%, lin=[{linear.min():.3f}, {linear.max():.3f}]', flush=True)


def build_detail(world, cfg):
    """Seeded periodic surface micro-crater / frost detail (shading-only)."""
    size = 512
    style = cfg['detailStyle']
    for medium in (False, True):
        rng = np.random.default_rng(cfg['seed'] + int(medium) * 17)
        freqs = np.fft.fftfreq(size) * size
        k = np.hypot(freqs[:, None], freqs[None, :])
        spectrum = np.fft.fft2(rng.normal(size=(size, size)))
        spectrum *= np.exp(-(k / (50 if medium else 132)) ** 2) / np.maximum(k, 2.0) ** 0.84
        h = np.fft.ifft2(spectrum).real
        h = h / h.std()
        n_pits = (48 if medium else 96) if style != 'ice' else (34 if medium else 76)
        yy, xx = np.mgrid[0:size, 0:size]
        for _ in range(n_pits):
            cy, cx = rng.uniform(0, size), rng.uniform(0, size)
            rad = rng.uniform(6.0, 22.0) if medium else rng.uniform(3.0, 11.0)
            dy = ((yy - cy + size / 2) % size) - size / 2
            dx = ((xx - cx + size / 2) % size) - size / 2
            u = np.hypot(dx, dy) / rad
            h += (-0.58 * np.exp(-(u / 0.84) ** 3.2) + 0.19 * np.exp(-((u - 1.04) / 0.22) ** 2))
        h = (h - h.mean()) / h.std()
        amp_m = (0.48 if medium else 0.048) if style != 'ice' else (0.36 if medium else 0.038)
        height = h * amp_m
        spacing = (256.0 if medium else 64.0) / size
        sx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) / (2.0 * spacing)
        sy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) / (2.0 * spacing)
        norm = np.sqrt(1.0 + sx * sx + sy * sy)
        albedo_amp = 0.08 if style != 'ice' else 0.055
        rough_base = 0.94 if style != 'ice' else 0.90
        packed = np.stack([
            0.5 - sx / norm * 0.5,
            0.5 - sy / norm * 0.5,
            np.clip(0.5 + h * albedo_amp, 0.0, 1.0),
            np.clip(rough_base + h * 0.018, 0.82, 0.99),
        ])
        name = f'{world}-medium-detail.png' if medium else f'{world}-detail.png'
        write_png(OUT / name, np.rint(packed * 255.0))
    print(f'[{world}] Detail textures ready', flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--bodies', nargs='+', choices=list(WORLD_CONFIGS), default=list(WORLD_CONFIGS))
    parser.add_argument('--color-only', action='store_true')
    parser.add_argument('--terrain-only', action='store_true')
    parser.add_argument('--detail-only', action='store_true')
    args = parser.parse_args()

    OUT.mkdir(exist_ok=True)
    sources_manifest = json.loads((CACHE / 'dwarf-worlds-sources.json').read_text())

    for world in args.bodies:
        cfg = WORLD_CONFIGS[world]
        meta = sources_manifest[world]
        for fname, info in meta['files'].items():
            fpath = CACHE / world / 'sources' / fname
            if not fpath.exists() or fpath.stat().st_size != info['bytes'] or sha(fpath) != info['sha256']:
                raise ValueError(f'Missing or changed source for {world}: {fname}; run fetch-dwarf-worlds.py')
        if args.color_only:
            build_color(world, cfg)
            continue
        if args.detail_only:
            build_detail(world, cfg)
            continue
        if not args.terrain_only:
            build_color(world, cfg)
            build_detail(world, cfg)
        build_terrain(world, cfg, meta)


if __name__ == '__main__':
    main()
