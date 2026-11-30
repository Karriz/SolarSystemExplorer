#!/usr/bin/env python3
"""Download lean NASA public-domain spacecraft GLB models from nasa/NASA-3D-Resources
into public/models/spacecraft/ for lazy-loaded close-up inspection.
"""
import hashlib
import json
from pathlib import Path
import urllib.parse
import urllib.request

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'public/models/spacecraft'
RAW_BASE = 'https://raw.githubusercontent.com/nasa/NASA-3D-Resources/master/'
USER_AGENT = 'SolarSystemExplorer/0.1 (spacecraft-model-fetcher)'

MODELS: dict[str, str] = {
    'iss': '3D Models/International Space Station (ISS) (B)/International Space Station (ISS) (B).glb',
    'hubble': '3D Models/Hubble Space Telescope (A)/Hubble Space Telescope (A).glb',
    'chandra': '3D Models/Chandra X-ray Observatory/Chandra X-ray Observatory.glb',
    'fermi': '3D Models/Fermi Gamma-ray Large Area Space Telescope/Fermi Gamma-ray Large Area Space Telescope.glb',
    'landsat8': '3D Models/Landsat 8/Landsat 8.glb',
    'aqua': '3D Models/Aqua (A)/Aqua (A).glb',
    'terra': '3D Models/Terra/Terra.glb',
    'voyager': '3D Models/Voyager Probe (B)/Voyager Probe (B).glb',
    'jwst': '3D Models/James Webb Space Telescope (B)/James Webb Space Telescope (B).glb',
    'parker': '3D Models/Parker Solar Probe/Parker Solar Probe.glb',
    'juno': '3D Models/Juno (B)/Juno (B).glb',
    'osiris': '3D Models/Origins, Spectral Interpretation, Resource Identification, and Security - Regolith Explorer (OSIRIS-REx)/OSIRIS-REx.glb',
    'stereo': '3D Models/Solar TErrestrial RElations Observatory (STEREO)/Solar TErrestrial RElations Observatory (STEREO).glb',
    'dscovr': '3D Models/Deep Space Climate Observatory (DSCOVR) (Triana)/Deep Space Climate Observatory (DSCOVR) (Triana).glb',
    'soho': '3D Models/Solar and Heliospheric Observatory/Solar and Heliospheric Observatory.glb',
    'mro': '3D Models/Mars Reconnaissance Orbiter (MRO) (C)/Mars Reconnaissance Orbiter (MRO) (C).glb',
    'lro': '3D Models/Lunar Reconnaissance Orbiter (A)/Lunar Reconnaissance Orbiter (A).glb',
    'perseverance': '3D Models/Mars 2020 Perseverance Rover/Mars 2020 Perseverance Rover.glb',
    'ingenuity': '3D Models/Ingenuity Mars Helicopter/Ingenuity Mars Helicopter.glb',
    'apollo-lm': '3D Models/Apollo Lunar Module/Apollo Lunar Module.glb',
    'insight': '3D Models/InSight Cruise Lander/InSight Cruise Lander (arm deployed).glb',
    'viking': '3D Models/Viking Lander/Viking Lander.glb',
    'huygens': '3D Models/Cassini-Huygens (A)/Cassini-Huygens (A) (without Cassini).glb',
}


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    manifest: dict[str, dict] = {}
    for model_id, rel_path in MODELS.items():
        dest = OUT / f'{model_id}.glb'
        url = RAW_BASE + urllib.parse.quote(rel_path, safe='/')
        if not dest.exists():
            print(f'Fetching {model_id}.glb from {rel_path}...')
            req = urllib.request.Request(url, headers={'User-Agent': USER_AGENT})
            with urllib.request.urlopen(req, timeout=60) as resp:
                data = resp.read()
            dest.write_bytes(data)
        else:
            data = dest.read_bytes()
        manifest[model_id] = {
            'file': f'{model_id}.glb',
            'bytes': len(data),
            'sha256': hashlib.sha256(data).hexdigest(),
            'sourcePath': rel_path,
            'credit': 'NASA / NASA-3D-Resources (Public Domain)',
        }
        print(f'  {model_id}.glb ({len(data) / 1024:.1f} KiB)')

    (OUT / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
    print(f'Wrote {len(manifest)} spacecraft models to {OUT}')


if __name__ == '__main__':
    main()
