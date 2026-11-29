#!/usr/bin/env python3
"""Convert cached NASA Earth Observatory Black Marble (Suomi NPP VIIRS) global
composite into public/textures/earth-night-lights.webp (4096x2048), cleanly
isolating genuine artificial city light emission from the print composite's
faint blue land/ocean background."""
import hashlib
import json
from pathlib import Path
import warnings

import numpy as np
import rasterio
from rasterio.enums import Resampling
from rasterio.shutil import copy as raster_copy

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / '.terrain-cache/earth-night/blackmarble.jpg'
OUT = ROOT / 'public/textures/earth-night-lights.webp'
TMP_PNG = ROOT / '.terrain-cache/earth-night/earth-night-lights.png'


def main():
    w, h = 4096, 2048
    with warnings.catch_warnings():
        warnings.simplefilter('ignore', rasterio.errors.NotGeoreferencedWarning)
        with rasterio.open(SRC) as ds:
            print(f'Source Black Marble: {ds.width}x{ds.height}, bands={ds.count}')
            rgb_u8 = ds.read([1, 2, 3], out_shape=(3, h, w), resampling=Resampling.lanczos)

    srgb = rgb_u8.astype('float32') / 255.0
    # Convert to linear light
    lin = np.where(srgb <= 0.04045, srgb / 12.92, ((srgb + 0.055) / 1.055) ** 2.4)

    # NASA Black Marble JPEG composites overlay warm city lights on a dim dark-blue
    # bathymetry/topography background (~sRGB 12-30 in blue/green, ~5-15 in red).
    # Isolate true artificial illumination: city lights are warm (R >= B*0.95) and bright.
    r, g, b = lin[0], lin[1], lin[2]
    luma = 0.2126 * r + 0.7152 * g + 0.0722 * b
    warmth = np.clip((r - b * 0.78) * 6.0 + (luma - 0.025) * 4.0, 0.0, 1.0)
    # Soft noise floor removes faint ocean/land background while preserving fine road/town filaments
    floor_mask = np.clip((luma - 0.008) / 0.032, 0.0, 1.0)
    city_mask = np.clip(floor_mask * (0.35 + 0.65 * warmth), 0.0, 1.0)

    # Subtract residual dark blue background and shape warm sodium-vapor / LED spectrum
    out_r = np.clip((r - 0.004) * city_mask * 1.12, 0.0, 1.0)
    out_g = np.clip((g - 0.005) * city_mask * 0.96, 0.0, 1.0)
    out_b = np.clip((b - 0.009) * city_mask * 0.72, 0.0, 1.0)

    # Slight warm highlight preservation so megacity cores read crisp golden-white
    core = np.clip((luma - 0.25) / 0.55, 0.0, 1.0)
    out_g = np.clip(out_g + core * 0.14 * out_r, 0.0, 1.0)
    out_b = np.clip(out_b + core * 0.18 * out_r, 0.0, 1.0)

    out_lin = np.stack([out_r, out_g, out_b], axis=0)
    out_srgb = np.rint(
        np.where(out_lin <= 0.0031308, out_lin * 12.92, 1.055 * (out_lin ** (1.0 / 2.4)) - 0.055) * 255.0
    ).clip(0, 255).astype('uint8')

    OUT.parent.mkdir(parents=True, exist_ok=True)
    with warnings.catch_warnings():
        warnings.simplefilter('ignore', rasterio.errors.NotGeoreferencedWarning)
        with rasterio.Env(GDAL_PAM_ENABLED='NO'):
            with rasterio.open(TMP_PNG, 'w', driver='PNG', width=w, height=h, count=3, dtype='uint8') as dst:
                dst.write(out_srgb)
            raster_copy(TMP_PNG, OUT, driver='WEBP', QUALITY='90')

    lit_pct = float((out_srgb.max(axis=0) > 12).mean() * 100.0)
    sha = hashlib.sha256(OUT.read_bytes()).hexdigest()
    meta = {
        'file': OUT.name,
        'width': w,
        'height': h,
        'bytes': OUT.stat().st_size,
        'sha256': sha,
        'source': 'NASA Earth Observatory Black Marble (Suomi NPP VIIRS)',
        'litPixelPercent': round(lit_pct, 2),
    }
    (OUT.parent / 'earth-night-lights.json').write_text(json.dumps(meta, indent=2) + '\n')
    print(f'Wrote {OUT.relative_to(ROOT)} ({OUT.stat().st_size / 1e6:.2f} MB, {lit_pct:.2f}% lit pixels)')


if __name__ == '__main__':
    main()
