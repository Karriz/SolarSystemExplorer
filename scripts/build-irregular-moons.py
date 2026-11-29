#!/usr/bin/env python3
"""Convert the 7 cached official NASA PDS irregular moon shape models (.cmod)
and Phoebe's Cassini ISS global mosaic (SP_1M_0_0_SIMP.IMG) into standardized
Three.js body-local glTF 2.0 binary (.glb) meshes in public/models/<id>.glb
and public/textures/phoebe-albedo.webp, updating public/models/catalog.json."""
import hashlib
import json
import math
from pathlib import Path
import struct
import warnings

import numpy as np
import rasterio
from rasterio.shutil import copy as raster_copy
from scipy.ndimage import distance_transform_edt, gaussian_filter, zoom

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / '.terrain-cache/irregular-moons'
MODELS_OUT = ROOT / 'public/models'
TEX_OUT = ROOT / 'public/textures'

# Published NASA/JPL/PDS volumetric mean radii (km)
EXPECTED_RADIUS_KM = {
    'amalthea': 83.5,
    'thebe': 49.3,
    'phoebe': 106.5,
    'hyperion': 135.0,
    'janus': 89.5,
    'epimetheus': 58.1,
    'proteus': 210.0,
}

FMT_SIZES = {0: 4, 1: 8, 2: 12, 3: 16, 4: 4}


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open('rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def read_cmod_binary(path: Path) -> tuple[np.ndarray, np.ndarray]:
    raw = path.read_bytes()
    if raw[:16] != b'#celmodel_binary':
        raise ValueError(f'Not binary cmod: {path}')
    pos = 16
    n = len(raw)

    def u16():
        nonlocal pos
        v = struct.unpack_from('<H', raw, pos)[0]
        pos += 2
        return v

    def u32():
        nonlocal pos
        v = struct.unpack_from('<I', raw, pos)[0]
        pos += 4
        return v

    def skip_val(dtype: int):
        nonlocal pos
        if dtype == 1: pos += 4
        elif dtype == 2: pos += 8
        elif dtype == 3: pos += 12
        elif dtype == 4: pos += 16
        elif dtype == 5: pos += u16()
        elif dtype == 6: pos += 4
        elif dtype == 7: pos += 12
        else: raise ValueError(f'Unknown material dtype {dtype}')

    all_verts, all_faces = [], []
    v_offset = 0
    while pos < n:
        tok = u16()
        if tok == 1001:  # material
            while True:
                mt = u16()
                if mt == 1002: break
                if mt in (1003, 1004, 1005, 1006, 1008): skip_val(u16())
                elif mt == 1007:
                    u16()
                    skip_val(u16())
                elif mt == 1014: u16()
                else: raise ValueError(f'Unknown material token {mt}')
        elif tok == 1009:  # mesh
            attrs = []
            stride = 0
            cur_verts = None
            while True:
                mt = u16()
                if mt == 1010: break
                elif mt == 1011:
                    while True:
                        sem = u16()
                        if sem == 1012: break
                        fmt = u16()
                        attrs.append((sem, fmt, stride))
                        stride += FMT_SIZES[fmt]
                elif mt == 1013:
                    vcount = u32()
                    vbytes = raw[pos:pos + vcount * stride]
                    pos += vcount * stride
                    arr = np.frombuffer(vbytes, dtype=np.uint8).reshape(vcount, stride)
                    for sem, fmt, off in attrs:
                        if sem == 0 and fmt == 2:
                            cur_verts = np.frombuffer(
                                np.ascontiguousarray(arr[:, off:off + 12]).tobytes(),
                                dtype='<f4',
                            ).reshape(vcount, 3).astype('float64')
                    all_verts.append(cur_verts)
                elif mt in (0, 1, 2):
                    _mat_idx = u32()
                    icount = u32()
                    idxs = np.frombuffer(raw, dtype='<u4', count=icount, offset=pos).astype('int32') + v_offset
                    pos += icount * 4
                    if mt == 0:
                        tris = idxs.reshape(-1, 3)
                    elif mt == 1:
                        t = [(idxs[k], idxs[k + 1], idxs[k + 2]) if k % 2 == 0 else (idxs[k], idxs[k + 2], idxs[k + 1])
                             for k in range(icount - 2)]
                        tris = np.asarray(t, dtype='int32')
                    else:
                        tris = np.asarray([(idxs[0], idxs[k], idxs[k + 1]) for k in range(1, icount - 1)], dtype='int32')
                    all_faces.append(tris)
                else:
                    raise ValueError(f'Unknown mesh token {mt}')
            if cur_verts is not None:
                v_offset += len(cur_verts)
        else:
            raise ValueError(f'Unknown top-level token {tok}')

    return np.vstack(all_verts), np.vstack(all_faces)


def weld_vertices(verts: np.ndarray, faces: np.ndarray, tol_frac: float = 1e-5) -> tuple[np.ndarray, np.ndarray]:
    """Weld duplicated seam vertices from Celestia CMOD so normals and AO are seamless."""
    scale = float(np.linalg.norm(verts.max(axis=0) - verts.min(axis=0)))
    q = max(scale * tol_frac, 1e-9)
    keys = np.round(verts / q).astype(np.int64)
    _, unique_idx, inv = np.unique(keys, axis=0, return_index=True, return_inverse=True)
    new_verts = verts[unique_idx]
    new_faces = inv[faces].astype('int32')
    valid = (new_faces[:, 0] != new_faces[:, 1]) & (new_faces[:, 1] != new_faces[:, 2]) & (new_faces[:, 2] != new_faces[:, 0])
    new_faces = new_faces[valid]
    used = np.unique(new_faces)
    remap = np.full(len(new_verts), -1, dtype='int32')
    remap[used] = np.arange(len(used), dtype='int32')
    return new_verts[used], remap[new_faces]


def signed_volume(verts: np.ndarray, faces: np.ndarray) -> float:
    v0, v1, v2 = verts[faces[:, 0]], verts[faces[:, 1]], verts[faces[:, 2]]
    return float(np.einsum('ij,ij->i', v0, np.cross(v1, v2)).sum() / 6.0)


def loop_subdivide(verts: np.ndarray, faces: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    n_v = len(verts)
    edge_opp: dict[tuple[int, int], list[int]] = {}
    nbrs: list[set[int]] = [set() for _ in range(n_v)]
    for a, b, c in faces:
        ia, ib, ic = int(a), int(b), int(c)
        nbrs[ia].update((ib, ic))
        nbrs[ib].update((ia, ic))
        nbrs[ic].update((ia, ib))
        for u, v, w in ((ia, ib, ic), (ib, ic, ia), (ic, ia, ib)):
            key = (u, v) if u < v else (v, u)
            edge_opp.setdefault(key, []).append(w)

    even = np.empty_like(verts)
    for i in range(n_v):
        nb = list(nbrs[i])
        k = len(nb)
        if k == 0:
            even[i] = verts[i]
        else:
            beta = 3.0 / 16.0 if k == 3 else 3.0 / (8.0 * k)
            even[i] = (1.0 - k * beta) * verts[i] + beta * verts[nb].sum(axis=0)

    edge_idx: dict[tuple[int, int], int] = {}
    odd_list = []
    for (u, v), opps in edge_opp.items():
        edge_idx[(u, v)] = n_v + len(odd_list)
        if len(opps) == 2:
            odd_list.append(0.375 * (verts[u] + verts[v]) + 0.125 * (verts[opps[0]] + verts[opps[1]]))
        else:
            odd_list.append(0.5 * (verts[u] + verts[v]))

    new_verts = np.vstack([even, np.asarray(odd_list, dtype='float64')])
    new_faces = np.empty((len(faces) * 4, 3), dtype='int32')
    for i, (a, b, c) in enumerate(faces):
        ia, ib, ic = int(a), int(b), int(c)
        ab = edge_idx[(ia, ib) if ia < ib else (ib, ia)]
        bc = edge_idx[(ib, ic) if ib < ic else (ic, ib)]
        ca = edge_idx[(ic, ia) if ic < ia else (ia, ic)]
        base = i * 4
        new_faces[base] = (ia, ab, ca)
        new_faces[base + 1] = (ib, bc, ab)
        new_faces[base + 2] = (ic, ca, bc)
        new_faces[base + 3] = (ab, bc, ca)
    return new_verts, new_faces


def compute_normals(verts: np.ndarray, faces: np.ndarray) -> np.ndarray:
    v0, v1, v2 = verts[faces[:, 0]], verts[faces[:, 1]], verts[faces[:, 2]]
    fn = np.cross(v1 - v0, v2 - v0)
    vn = np.zeros_like(verts, dtype='float64')
    np.add.at(vn, faces[:, 0], fn)
    np.add.at(vn, faces[:, 1], fn)
    np.add.at(vn, faces[:, 2], fn)
    vn /= np.maximum(np.linalg.norm(vn, axis=1, keepdims=True), 1e-12)
    return vn.astype('float32')


def compute_cavity_ao(verts: np.ndarray, faces: np.ndarray, normals: np.ndarray, strength: float = 0.25) -> np.ndarray:
    n = len(verts)
    nbr_sum = np.zeros_like(verts, dtype='float64')
    nbr_cnt = np.zeros(n, dtype='float64')
    for a, b in ((0, 1), (1, 2), (2, 0)):
        ia, ib = faces[:, a], faces[:, b]
        np.add.at(nbr_sum, ia, verts[ib])
        np.add.at(nbr_sum, ib, verts[ia])
        np.add.at(nbr_cnt, ia, 1.0)
        np.add.at(nbr_cnt, ib, 1.0)
    mean_nbr = nbr_sum / np.maximum(nbr_cnt[:, None], 1.0)
    lap1 = np.einsum('ij,ij->i', mean_nbr - verts, normals)
    edge_len = np.linalg.norm(mean_nbr - verts, axis=1)
    scale = float(np.percentile(edge_len, 75)) + 1e-6
    curv = np.clip(lap1 / (scale * 3.0), -1.0, 1.0)
    c_sum = np.zeros(n, dtype='float64')
    for a, b in ((0, 1), (1, 2), (2, 0)):
        ia, ib = faces[:, a], faces[:, b]
        np.add.at(c_sum, ia, curv[ib])
        np.add.at(c_sum, ib, curv[ia])
    curv_smooth = 0.5 * curv + 0.5 * (c_sum / np.maximum(nbr_cnt, 1.0))
    ao = np.clip(0.95 - strength * curv_smooth, 0.62, 1.06).astype('float32')
    return np.stack([ao, ao, ao], axis=1)


def compute_spherical_uvs_with_seam_split(
    verts: np.ndarray, faces: np.ndarray, normals: np.ndarray, colors: np.ndarray | None = None
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray, np.ndarray | None]:
    r = np.maximum(np.linalg.norm(verts, axis=1), 1e-9)
    lon = np.arctan2(-verts[:, 2], verts[:, 0])
    lat = np.arcsin(np.clip(verts[:, 1] / r, -1.0, 1.0))
    u = (lon / (2.0 * math.pi) + 0.5).astype('float32')
    v = (0.5 - lat / math.pi).astype('float32')

    v_list = verts.astype('float32').tolist()
    n_list = normals.astype('float32').tolist()
    uv_list = np.stack([u, v], axis=1).tolist()
    c_list = colors.astype('float32').tolist() if colors is not None else None
    new_faces = faces.copy()
    dup_cache: dict[int, int] = {}

    f_u = u[faces]
    seam_tris = np.where((f_u.max(axis=1) - f_u.min(axis=1)) > 0.5)[0]
    for fi in seam_tris:
        for corner in range(3):
            vi = int(new_faces[fi, corner])
            if uv_list[vi][0] < 0.25:
                if vi not in dup_cache:
                    dup_cache[vi] = len(v_list)
                    v_list.append(v_list[vi])
                    n_list.append(n_list[vi])
                    uv_list.append([uv_list[vi][0] + 1.0, uv_list[vi][1]])
                    if c_list is not None:
                        c_list.append(c_list[vi])
                new_faces[fi, corner] = dup_cache[vi]

    return (
        np.asarray(v_list, dtype='float32'),
        new_faces.astype('int32'),
        np.asarray(n_list, dtype='float32'),
        np.asarray(uv_list, dtype='float32'),
        np.asarray(c_list, dtype='float32') if c_list is not None else None,
    )


def write_glb(
    path: Path,
    positions: np.ndarray,
    normals: np.ndarray,
    indices: np.ndarray,
    uvs: np.ndarray | None = None,
    colors: np.ndarray | None = None,
) -> None:
    pos = np.ascontiguousarray(positions, dtype='<f4')
    nrm = np.ascontiguousarray(normals, dtype='<f4')
    use_u16 = len(pos) <= 65535
    idx = np.ascontiguousarray(indices.reshape(-1), dtype='<u2' if use_u16 else '<u4')
    buf = bytearray()
    views, accessors, attrs = [], [], {}

    def add_chunk(arr: np.ndarray, target: int, acc_type: str, comp_type: int, with_minmax: bool = False) -> int:
        while len(buf) % 4 != 0:
            buf.append(0)
        offset = len(buf)
        raw = arr.tobytes()
        buf.extend(raw)
        bv_idx = len(views)
        views.append({'buffer': 0, 'byteOffset': offset, 'byteLength': len(raw), 'target': target})
        acc = {'bufferView': bv_idx, 'componentType': comp_type, 'count': int(arr.shape[0]), 'type': acc_type}
        if with_minmax:
            acc['min'] = [float(x) for x in arr.min(axis=0)]
            acc['max'] = [float(x) for x in arr.max(axis=0)]
        acc_idx = len(accessors)
        accessors.append(acc)
        return acc_idx

    attrs['POSITION'] = add_chunk(pos, 34962, 'VEC3', 5126, with_minmax=True)
    attrs['NORMAL'] = add_chunk(nrm, 34962, 'VEC3', 5126)
    if uvs is not None:
        attrs['TEXCOORD_0'] = add_chunk(np.ascontiguousarray(uvs, dtype='<f4'), 34962, 'VEC2', 5126)
    if colors is not None:
        attrs['COLOR_0'] = add_chunk(np.ascontiguousarray(colors, dtype='<f4'), 34962, 'VEC3', 5126)
    idx_acc = add_chunk(idx, 34963, 'SCALAR', 5123 if use_u16 else 5125)
    while len(buf) % 4 != 0:
        buf.append(0)

    gltf = {
        'asset': {'version': '2.0', 'generator': 'SolarSystemExplorer build-irregular-moons.py'},
        'scene': 0,
        'scenes': [{'nodes': [0]}],
        'nodes': [{'mesh': 0}],
        'meshes': [{'primitives': [{'attributes': attrs, 'indices': idx_acc, 'mode': 4}]}],
        'buffers': [{'byteLength': len(buf)}],
        'bufferViews': views,
        'accessors': accessors,
    }
    json_bytes = json.dumps(gltf, separators=(',', ':')).encode('utf-8')
    while len(json_bytes) % 4 != 0:
        json_bytes += b' '
    total_len = 12 + 8 + len(json_bytes) + 8 + len(buf)
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open('wb') as f:
        f.write(struct.pack('<4sII', b'glTF', 2, total_len))
        f.write(struct.pack('<I4s', len(json_bytes), b'JSON'))
        f.write(json_bytes)
        f.write(struct.pack('<I4s', len(buf), b'BIN\x00'))
        f.write(buf)


def build_phoebe_albedo() -> dict:
    """Convert Cassini ISS COISS_3001 SP_1M_0_0_SIMP.IMG (2880x1440 uint8) into
    a clean 2048x1024 lossless WebP calibrated to Phoebe's dark charcoal-ice albedo."""
    raw_bytes = (CACHE / 'phoebe/mosaic.img').read_bytes()
    # Label = 3 records + VICAR header = 1 record -> image starts at record 5 (offset 4 * 2880)
    offset = 4 * 2880
    img = np.frombuffer(raw_bytes, dtype=np.uint8, count=1440 * 2880, offset=offset).reshape((1440, 2880)).astype('float32')
    # Resize smoothly to 2048x1024
    raw = zoom(img, (1024 / 1440, 2048 / 2880), order=1)
    valid = raw > 4.0
    valid = distance_transform_edt(valid) > 2.5
    med = float(np.median(raw[valid]))
    val = np.where(valid, raw, 0.0)
    wt = valid.astype('float32')
    out = np.where(valid, raw, np.nan)
    for sigma in (4, 16, 48, 120):
        miss = ~np.isfinite(out)
        if not np.any(miss):
            break
        num = gaussian_filter(val, sigma=sigma, mode=('nearest', 'wrap'))
        den = gaussian_filter(wt, sigma=sigma, mode=('nearest', 'wrap'))
        fill = np.where(den > 1e-4, num / np.maximum(den, 1e-6), np.nan)
        take = miss & np.isfinite(fill)
        out[take] = 0.85 * fill[take] + 0.15 * med
    out = np.where(np.isfinite(out), out, med)

    # Calibrate to Phoebe's observed dark neutral-gray surface (p_V ~ 0.081) with bright icy crater walls
    rel = np.clip(out / max(med, 1.0), 0.25, 3.2)
    albedo = np.clip(0.088 * (rel ** 0.88), 0.025, 0.34)
    # Cool neutral dark slate-charcoal with slightly brighter icy streaks
    tint = np.array([0.99, 1.00, 1.02], dtype='float32')[:, None, None]
    rgb = np.clip(albedo[None] * tint, 0.0, 1.0)
    srgb = np.rint(np.where(rgb <= 0.0031308, rgb * 12.92, 1.055 * (rgb ** (1.0 / 2.4)) - 0.055) * 255.0).astype('uint8')

    TEX_OUT.mkdir(parents=True, exist_ok=True)
    png_path = CACHE / 'phoebe/phoebe-albedo.png'
    webp_path = TEX_OUT / 'phoebe-albedo.webp'
    with warnings.catch_warnings():
        warnings.simplefilter('ignore', rasterio.errors.NotGeoreferencedWarning)
        with rasterio.Env(GDAL_PAM_ENABLED='NO'):
            with rasterio.open(png_path, 'w', driver='PNG', width=2048, height=1024, count=3, dtype='uint8') as dst:
                dst.write(srgb)
            raster_copy(png_path, webp_path, driver='WEBP', LOSSLESS='YES')
    print(f'[phoebe    ] Albedo map ready: {webp_path.name} ({webp_path.stat().st_size / 1e6:.2f} MB)', flush=True)
    return {'file': webp_path.name, 'bytes': webp_path.stat().st_size, 'sha256': sha256(webp_path)}


def build_moon(moon_id: str) -> dict:
    verts, faces = read_cmod_binary(CACHE / moon_id / 'shape.cmod')
    verts, faces = weld_vertices(verts, faces)

    # Smooth low-poly Stooke Thebe mesh once via Loop subdivision (5k -> 20k tris)
    while len(faces) < 12000:
        verts, faces = loop_subdivide(verts, faces)

    vol = signed_volume(verts, faces)
    if vol < 0:
        faces = faces[:, [0, 2, 1]]
        vol = -vol

    r_vol_raw = (3.0 * vol / (4.0 * math.pi)) ** (1.0 / 3.0)
    expected_km = EXPECTED_RADIUS_KM[moon_id]
    if 0.80 * expected_km <= r_vol_raw <= 1.20 * expected_km:
        ref_radius_km = r_vol_raw
    else:
        ref_radius_km = expected_km

    # Normalize to unit volumetric radius and rotate 180 deg about +Y so Celestia's
    # -X prime meridian maps to our Three.js +X prime meridian (+Y remains North).
    verts_norm = verts / r_vol_raw
    verts_local = np.stack([-verts_norm[:, 0], verts_norm[:, 1], -verts_norm[:, 2]], axis=1)

    normals = compute_normals(verts_local, faces)
    extents_km = ((verts_local.max(axis=0) - verts_local.min(axis=0)) * ref_radius_km).tolist()
    max_r_units = float(np.linalg.norm(verts_local, axis=1).max())

    # Stronger cavity AO on sponge-like Hyperion!
    ao_strength = 0.34 if moon_id == 'hyperion' else 0.24
    ao = compute_cavity_ao(verts_local, faces, normals, strength=ao_strength)

    if moon_id == 'phoebe':
        pos_out, faces_out, nrm_out, uvs, colors = compute_spherical_uvs_with_seam_split(verts_local, faces, normals, ao)
    else:
        pos_out = verts_local.astype('float32')
        faces_out = faces
        nrm_out = normals
        uvs = None
        colors = ao

    glb_path = MODELS_OUT / f'{moon_id}.glb'
    write_glb(glb_path, pos_out, nrm_out, faces_out, uvs=uvs, colors=colors)
    size_kb = glb_path.stat().st_size / 1024.0
    print(
        f'[{moon_id:10s}] {len(pos_out):6d} verts, {len(faces_out):6d} tris, '
        f'R_vol={ref_radius_km:.3f} km, maxR={max_r_units:.3f}x, '
        f'ext=({extents_km[0]:.1f}x{extents_km[1]:.1f}x{extents_km[2]:.1f} km), '
        f'glb={size_kb:.1f} KB',
        flush=True,
    )
    return {
        'file': glb_path.name,
        'bytes': glb_path.stat().st_size,
        'sha256': sha256(glb_path),
        'vertices': int(len(pos_out)),
        'triangles': int(len(faces_out)),
        'volumetricRadiusKm': round(float(ref_radius_km), 5),
        'maxRadiusUnits': round(max_r_units, 4),
        'extentsKm': [round(float(x), 3) for x in extents_km],
    }


def main():
    MODELS_OUT.mkdir(parents=True, exist_ok=True)
    catalog_path = MODELS_OUT / 'catalog.json'
    catalog = json.loads(catalog_path.read_text()) if catalog_path.exists() else {'schema': 1, 'models': {}}

    catalog['phoebeAlbedo'] = build_phoebe_albedo()
    for moon_id in EXPECTED_RADIUS_KM:
        catalog['models'][moon_id] = build_moon(moon_id)

    catalog_path.write_text(json.dumps(catalog, indent=2) + '\n')
    total_mb = sum(m['bytes'] for m in catalog['models'].values()) / 1e6
    print(f'Catalog updated: {len(catalog["models"])} GLBs ({total_mb:.2f} MB total)', flush=True)


if __name__ == '__main__':
    main()
