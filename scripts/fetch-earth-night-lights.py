#!/usr/bin/env python3
"""Fetch official NASA Earth Observatory Black Marble (Suomi NPP VIIRS) global
night-lights equirectangular composite into .terrain-cache/earth-night/."""
import hashlib
import shutil
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / '.terrain-cache/earth-night/blackmarble.jpg'

CANDIDATES = [
    # Official NASA Black Marble / Solar System Scope 8K Earth Nightmap (CC BY 4.0, matches our Earth clouds source)
    'https://commons.wikimedia.org/wiki/Special:FilePath/Solarsystemscope_texture_8k_earth_nightmap.jpg',
    'https://commons.wikimedia.org/wiki/Special:FilePath/The_earth_at_night.jpg',
    'https://commons.wikimedia.org/wiki/Special:FilePath/Earth_lights_night.jpg',
    'https://assets.science.nasa.gov/content/dam/science/esd/eo/images/imagerecords/144000/144898/BlackMarble_2016_01deg.jpg',
]

UA = {'User-Agent': 'SolarSystemExplorer/1.0 (scientific planetary visualization)'}


def main():
    OUT.parent.mkdir(parents=True, exist_ok=True)
    if OUT.exists() and OUT.stat().st_size > 100_000:
        print(f'Cached {OUT.relative_to(ROOT)} ({OUT.stat().st_size} B)')
        return
    last_err = None
    for url in CANDIDATES:
        print(f'Trying {url} ...', flush=True)
        try:
            req = urllib.request.Request(url, headers=UA)
            tmp = OUT.with_suffix('.jpg.download')
            with urllib.request.urlopen(req, timeout=20) as resp, tmp.open('wb') as f:
                shutil.copyfileobj(resp, f)
            if tmp.stat().st_size > 100_000:
                tmp.replace(OUT)
                h = hashlib.sha256(OUT.read_bytes()).hexdigest()
                print(f'Saved {OUT.relative_to(ROOT)} ({OUT.stat().st_size} B, sha256={h[:16]}...) from {url}')
                (OUT.parent / 'source.txt').write_text(url + '\n')
                return
            tmp.unlink(missing_ok=True)
        except Exception as e:
            last_err = e
            print(f'  Failed: {e}', flush=True)
    raise RuntimeError(f'All Black Marble sources failed: {last_err}')


if __name__ == '__main__':
    main()
