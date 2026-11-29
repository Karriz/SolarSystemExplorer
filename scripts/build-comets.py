#!/usr/bin/env python3
"""Convert official spacecraft comet shape models (Rosetta 67P, Deep Impact 9P/Tempel 1,
EPOXI 103P/Hartley 2, Stardust 81P/Wild 2) and build deterministic illustrative nuclei
for unmapped periodic comets and confirmed interstellar visitors (1P/Halley, 2P/Encke,
19P/Borrelly, 29P/SW1, 1I/'Oumuamua, 2I/Borisov, 3I/ATLAS) into standardized glTF 2.0
binary (.glb) meshes in public/models/ and register them in public/models/catalog.json."""
import hashlib
import json
import math
from pathlib import Path
import re
import struct
import sys

import numpy as np

import importlib.util
_spec = importlib.util.spec_from_file_location('build_small_body', Path(__file__).resolve().parent / 'build-small-body.py')
_bsb = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_bsb)

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / '.terrain-cache/comets'
MODELS_OUT = ROOT / 'public/models'

EXPECTED_RADIUS_KM = {
    'churyumov': 1.65,
    'tempel1': 2.83,
    'hartley2': 0.58,
    'wild2': 2.0,
    'borrelly': 2.4,
    'halley': 5.5,
    'encke': 2.4,
    'sw1': 32.0,
    'oumuamua': 0.115,
    'borisov': 0.45,
    'atlas3i': 1.2,
}

# Illustrative procedural nucleus configs for bodies without public high-res spacecraft 3D meshes
PROCEDURAL_COMETS = {
    'borrelly': {'seed': 1901, 'axes': (1.75, 0.72, 0.68), 'pinch': 0.36, 'lobeAsym': 0.18, 'craters': 18},
    'halley':   {'seed': 1001, 'axes': (1.58, 0.80, 0.76), 'pinch': 0.28, 'lobeAsym': -0.14, 'craters': 22},
    'encke':    {'seed': 2001, 'axes': (1.28, 0.92, 0.78), 'pinch': 0.10, 'lobeAsym': 0.05, 'craters': 16},
    'sw1':      {'seed': 2901, 'axes': (1.12, 0.98, 0.90), 'pinch': 0.00, 'lobeAsym': 0.00, 'craters': 28},
    # 1I/'Oumuamua: iconic ~6:1 elongated / oblate tumbling interstellar body (Meech et al. 2017)
    'oumuamua': {'seed': 1101, 'axes': (2.65, 0.68, 0.44), 'pinch': 0.08, 'lobeAsym': 0.06, 'craters': 10},
    'borisov':  {'seed': 2201, 'axes': (1.42, 0.84, 0.74), 'pinch': 0.30, 'lobeAsym': 0.12, 'craters': 16},
    'atlas3i':  {'seed': 3301, 'axes': (1.52, 0.82, 0.72), 'pinch': 0.22, 'lobeAsym': -0.10, 'craters': 20},
}


def read_wild2_tab(path: Path) -> tuple[np.ndarray, np.ndarray]:
    lines = [l.strip() for l in path.read_text('utf-8', 'ignore').splitlines() if l.strip()]
    nv, nf = [int(x) for x in lines[0].split()[:2]]
    verts = np.empty((nv, 3), dtype='float64')
    faces = np.empty((nf, 3), dtype='int32')
    for i in range(nv):
        p = lines[1 + i].split()
        verts[i] = (float(p[0]), float(p[1]), float(p[2]))
    for i in range(nf):
        p = lines[1 + nv + i].split()
        faces[i] = (int(p[0]), int(p[1]), int(p[2]))  # 0-based!
    return verts, faces


def build_icosphere(detail: int = 4) -> tuple[np.ndarray, np.ndarray]:
    phi = (1.0 + math.sqrt(5.0)) * 0.5
    v = [
        (-1, phi, 0), (1, phi, 0), (-1, -phi, 0), (1, -phi, 0),
        (0, -1, phi), (0, 1, phi), (0, -1, -phi), (0, 1, -phi),
        (phi, 0, -1), (phi, 0, 1), (-phi, 0, -1), (-phi, 0, 1),
    ]
    verts = [tuple(c / math.sqrt(x*x + y*y + z*z) for c in (x, y, z)) for x, y, z in v]
    faces = [
        (0,11,5),(0,5,1),(0,1,7),(0,7,10),(0,10,11),
        (1,5,9),(5,11,4),(11,10,2),(10,7,6),(7,1,8),
        (3,9,4),(3,4,2),(3,2,6),(3,6,8),(3,8,9),
        (4,9,5),(2,4,11),(6,2,10),(8,6,7),(9,8,1),
    ]
    for _ in range(detail):
        cache = {}
        new_faces = []
        def mid(a, b):
            key = (a, b) if a < b else (b, a)
            if key in cache:
                return cache[key]
            x = verts[a][0] + verts[b][0]
            y = verts[a][1] + verts[b][1]
            z = verts[a][2] + verts[b][2]
            l = math.sqrt(x*x + y*y + z*z)
            idx = len(verts)
            verts.append((x/l, y/l, z/l))
            cache[key] = idx
            return idx
        for a, b, c in faces:
            ab, bc, ca = mid(a, b), mid(b, c), mid(c, a)
            new_faces.extend([(a, ab, ca), (b, bc, ab), (c, ca, bc), (ab, bc, ca)])
        faces = new_faces
    return np.asarray(verts, dtype='float64'), np.asarray(faces, dtype='int32')


def build_procedural_nucleus(cfg: dict) -> tuple[np.ndarray, np.ndarray]:
    rng = np.random.default_rng(cfg['seed'])
    uv, faces = build_icosphere(detail=5)  # 10,242 verts, 20,480 tris
    ux, uy, uz = uv[:, 0], uv[:, 1], uv[:, 2]
    r = np.ones(len(uv), dtype='float64')
    if cfg['pinch'] > 0:
        r *= 1.0 - cfg['pinch'] * np.exp(-((ux - 0.05) / 0.30) ** 2)
        r *= 1.0 + cfg['lobeAsym'] * np.tanh(ux * 2.2)
    # Organic low-order bumps & sublimation pits
    for _ in range(7):
        v = rng.normal(size=3)
        v /= np.linalg.norm(v)
        d = np.clip(uv @ v, 0.0, 1.0)
        r += rng.uniform(-0.11, 0.11) * (d ** rng.uniform(1.8, 3.6))
    # Smooth C^2 craters / sublimation depressions
    for _ in range(cfg['craters']):
        v = rng.normal(size=3)
        v /= np.linalg.norm(v)
        rad = rng.uniform(0.08, 0.34)
        ang = np.arccos(np.clip(uv @ v, -1.0, 1.0))
        u = ang / rad
        depth = rad * rng.uniform(0.14, 0.24)
        t = np.clip((u - 1.4) / 0.6, 0.0, 1.0)
        env = 1.0 - t*t*t*(t*(t*6 - 15) + 10)
        r += (-depth * np.exp(-(u / 0.85) ** 3.2) + depth * 0.22 * np.exp(-((u - 1.04) / 0.25) ** 2)) * env
    # Subtle multi-frequency surface rockiness
    for freq, amp in ((3.0, 0.030), (6.5, 0.016), (12.0, 0.008)):
        ph = rng.uniform(0, 2*math.pi, size=3)
        r += amp * np.sin(ux * freq + ph[0]) * np.cos(uy * freq + ph[1]) * np.sin(uz * freq + ph[2])
    r = np.maximum(0.32, r)
    ax, ay, az = cfg['axes']
    verts = np.stack([ux * ax * r, uy * ay * r, uz * az * r], axis=1)
    return verts, faces


def build_comet(cid: str) -> dict:
    cdir = CACHE / cid
    if cid == 'churyumov':
        verts_naif, faces = _bsb.read_obj(cdir / 'shape.obj')
    elif cid in ('tempel1', 'hartley2'):
        verts_naif, faces = _bsb.read_wrl(cdir / 'shape.wrl')
    elif cid == 'wild2':
        verts_naif, faces = read_wild2_tab(cdir / 'shape.tab')
    else:
        verts_naif, faces = build_procedural_nucleus(PROCEDURAL_COMETS[cid])

    verts_naif, faces = _bsb.compact_and_clean(verts_naif, faces)
    vol = _bsb.signed_volume(verts_naif, faces)
    if vol < 0:
        faces = faces[:, [0, 2, 1]]
        vol = -vol
    r_vol_raw = (3.0 * vol / (4.0 * math.pi)) ** (1.0 / 3.0)
    expected_km = EXPECTED_RADIUS_KM[cid]
    if 0.65 * expected_km <= r_vol_raw <= 1.35 * expected_km:
        ref_radius_km = r_vol_raw
    elif 650.0 * expected_km <= r_vol_raw <= 1350.0 * expected_km:
        ref_radius_km = r_vol_raw / 1000.0
    else:
        ref_radius_km = expected_km

    verts_norm = verts_naif / r_vol_raw
    verts_local = np.stack([verts_norm[:, 0], verts_norm[:, 2], -verts_norm[:, 1]], axis=1)
    normals = _bsb.compute_normals(verts_local, faces)
    colors = _bsb.compute_cavity_ao(verts_local, faces, normals)
    max_r = float(np.linalg.norm(verts_local, axis=1).max())
    ext_km = ((verts_naif.max(axis=0) - verts_naif.min(axis=0)) / r_vol_raw * ref_radius_km).tolist()

    glb_path = MODELS_OUT / f'{cid}.glb'
    _bsb.write_glb(glb_path, verts_local.astype('float32'), normals, faces, colors=colors)
    print(
        f'[{cid:10s}] {len(verts_local):6d} verts, {len(faces):6d} tris, '
        f'R_vol={ref_radius_km:.4f} km, maxR={max_r:.3f}x, '
        f'ext=({ext_km[0]:.2f}x{ext_km[1]:.2f}x{ext_km[2]:.2f} km), glb={glb_path.stat().st_size/1024:.1f} KB',
        flush=True,
    )
    return {
        'file': glb_path.name,
        'bytes': glb_path.stat().st_size,
        'sha256': _bsb.sha256(glb_path),
        'vertices': int(len(verts_local)),
        'triangles': int(len(faces)),
        'volumetricRadiusKm': round(float(ref_radius_km), 5),
        'maxRadiusUnits': round(max_r, 4),
        'extentsKm': [round(float(x), 4) for x in ext_km],
    }


def main() -> None:
    MODELS_OUT.mkdir(parents=True, exist_ok=True)
    catalog_path = MODELS_OUT / 'catalog.json'
    catalog = json.loads(catalog_path.read_text())
    for cid in EXPECTED_RADIUS_KM:
        catalog['models'][cid] = build_comet(cid)
    catalog_path.write_text(json.dumps(catalog, indent=2) + '\n')
    print(f'Catalog updated: {len(catalog["models"])} total GLBs', flush=True)


if __name__ == '__main__':
    main()
