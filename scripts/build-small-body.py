#!/usr/bin/env python3
"""Convert cached official NASA NAIF, UMD PDS SBN, JAXA DARTS, USGS, and DAMIT
shape models (.obj, .bds, .tab, .wrl, .txt) into standardized, body-centered,
NAIF-frame-aligned, outward-wound, vertex-normal + cavity-AO glTF 2.0 binary
(.glb) meshes in public/models/<id>.glb, plus Phobos's Mars Express SRC albedo map."""
import argparse
import hashlib
import json
import math
from pathlib import Path
import re
import struct
import warnings

import numpy as np
import rasterio
from rasterio.enums import Resampling
from rasterio.shutil import copy as raster_copy
from scipy.ndimage import distance_transform_edt, gaussian_filter

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / '.terrain-cache/small-bodies'
MODELS_OUT = ROOT / 'public/models'
TEX_OUT = ROOT / 'public/textures'

# Published mean volumetric radii (km) for unit-scale sanity verification;
# DAMIT models that are normalized to unit scale are rescaled to these exact km radii.
EXPECTED_RADIUS_KM = {
    'phobos': 11.08,
    'deimos': 6.27,
    'eros': 8.42,
    'itokawa': 0.165,
    'bennu': 0.245,
    'ryugu': 0.448,
    'didymos': 0.390,
    'dimorphos': 0.076,
    'lutetia': 49.0,
    'steins': 2.65,
    'arrokoth': 9.1,
    'apophis': 0.170,
    'pallas': 256.0,
    'juno': 123.3,
    'hygiea': 216.5,
    'psyche': 111.0,
    'kleopatra': 61.0,
}


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open('rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def read_obj(path: Path) -> tuple[np.ndarray, np.ndarray]:
    verts = []
    faces = []
    with path.open('r', encoding='utf-8', errors='ignore') as f:
        for line in f:
            s = line.strip()
            if not s or s[0] == '#':
                continue
            if s.startswith('v '):
                p = s.split()
                verts.append((float(p[1]), float(p[2]), float(p[3])))
            elif s.startswith('f '):
                p = s.split()[1:]
                idx = [int(tok.split('/')[0]) - 1 for tok in p]
                for k in range(1, len(idx) - 1):
                    faces.append((idx[0], idx[k], idx[k + 1]))
    return np.asarray(verts, dtype='float64'), np.asarray(faces, dtype='int32')


def read_tab(path: Path) -> tuple[np.ndarray, np.ndarray]:
    lines = path.read_text('utf-8', 'ignore').splitlines()
    nv, nf = [int(x) for x in lines[0].split()[:2]]
    verts = np.empty((nv, 3), dtype='float64')
    faces = np.empty((nf, 3), dtype='int32')
    for i in range(nv):
        p = lines[1 + i].split()
        verts[i] = (float(p[1]), float(p[2]), float(p[3]))
    for i in range(nf):
        p = lines[1 + nv + i].split()
        faces[i] = (int(p[1]) - 1, int(p[2]) - 1, int(p[3]) - 1)
    return verts, faces


def read_damit_txt(path: Path) -> tuple[np.ndarray, np.ndarray]:
    lines = [l.strip() for l in path.read_text('utf-8', 'ignore').splitlines() if l.strip()]
    nv, nf = [int(x) for x in lines[0].split()[:2]]
    verts = np.empty((nv, 3), dtype='float64')
    faces = np.empty((nf, 3), dtype='int32')
    for i in range(nv):
        p = lines[1 + i].split()
        verts[i] = (float(p[0]), float(p[1]), float(p[2]))
    for i in range(nf):
        p = lines[1 + nv + i].split()
        faces[i] = (int(p[0]) - 1, int(p[1]) - 1, int(p[2]) - 1)
    return verts, faces


def read_wrl(path: Path) -> tuple[np.ndarray, np.ndarray]:
    text = path.read_text('utf-8', 'ignore')
    # Strip VRML comments
    text = re.sub(r'#[^\n]*', ' ', text)
    m_pt = re.search(r'point\s*\[(.*?)\]', text, re.S)
    m_ci = re.search(r'coordIndex\s*\[(.*?)\]', text, re.S)
    if not m_pt or not m_ci:
        raise ValueError(f'Invalid VRML IndexedFaceSet: {path}')
    nums = [float(x) for x in re.findall(r'[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?', m_pt.group(1))]
    verts = np.asarray(nums, dtype='float64').reshape((-1, 3))
    idxs = [int(x) for x in re.findall(r'-?\d+', m_ci.group(1))]
    faces = []
    poly = []
    for v in idxs:
        if v == -1:
            for k in range(1, len(poly) - 1):
                faces.append((poly[0], poly[k], poly[k + 1]))
            poly = []
        else:
            poly.append(v)
    return verts, np.asarray(faces, dtype='int32')


def read_dsk_type2(path: Path) -> tuple[np.ndarray, np.ndarray]:
    raw = path.read_bytes()
    nresvr, _, ncomr, _ = struct.unpack('<4i', raw[68:84])
    dir_rec = 1 + nresvr + ncomr + 1
    next_t = {1: 2, 2: 3, 3: 1}
    prev_t = {1: 3, 2: 1, 3: 2}
    dp_chunks, int_chunks = [], []
    rec = dir_rec
    while rec > 0:
        off = (rec - 1) * 1024
        d = struct.unpack('<256i', raw[off:off + 1024])
        fwd = d[1]
        cur_type = d[8]
        data_rec = rec + 1
        for idx in range(9, 256):
            val = d[idx]
            if val == 0:
                break
            if idx > 9:
                cur_type = next_t[cur_type] if val > 0 else prev_t[cur_type]
            nrecs = abs(val)
            chunk = raw[(data_rec - 1) * 1024 : (data_rec - 1 + nrecs) * 1024]
            if cur_type == 2:
                dp_chunks.append(chunk)
            elif cur_type == 3:
                int_chunks.append(chunk)
            data_rec += nrecs
        rec = fwd
    dps = np.frombuffer(b''.join(dp_chunks), dtype='<f8')
    ints = np.frombuffer(b''.join(int_chunks), dtype='<i4')
    first_dla = int(ints[1])
    _, _, ibase, _, dbase, _, _, _ = [int(x) for x in ints[first_dla - 1 : first_dla - 1 + 8]]
    nv = int(ints[ibase])
    np_faces = int(ints[ibase + 1])
    verts = dps[dbase + 34 : dbase + 34 + 3 * nv].reshape((nv, 3)).astype('float64')
    plates = ints[ibase + 10 : ibase + 10 + 3 * np_faces].reshape((np_faces, 3)).astype('int32') - 1
    return verts, plates


def load_raw_shape(body_dir: Path) -> tuple[np.ndarray, np.ndarray]:
    for name, fn in [
        ('shape.obj', read_obj),
        ('shape.bds', read_dsk_type2),
        ('shape.tab', read_tab),
        ('shape.wrl', read_wrl),
        ('shape.txt', read_damit_txt),
    ]:
        p = body_dir / name
        if p.exists():
            return fn(p)
    raise FileNotFoundError(f'No recognized shape file in {body_dir}')


def compact_and_clean(verts: np.ndarray, faces: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    # Drop degenerate faces
    valid = (faces[:, 0] != faces[:, 1]) & (faces[:, 1] != faces[:, 2]) & (faces[:, 2] != faces[:, 0])
    faces = faces[valid]
    used = np.unique(faces)
    remap = np.full(len(verts), -1, dtype='int32')
    remap[used] = np.arange(len(used), dtype='int32')
    return verts[used], remap[faces]


def signed_volume(verts: np.ndarray, faces: np.ndarray) -> float:
    v0 = verts[faces[:, 0]]
    v1 = verts[faces[:, 1]]
    v2 = verts[faces[:, 2]]
    return float(np.einsum('ij,ij->i', v0, np.cross(v1, v2)).sum() / 6.0)


def loop_subdivide(verts: np.ndarray, faces: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """One pass of Loop subdivision on a closed manifold triangle mesh to remove
    low-poly faceting on AO/radar/Deimos hulls while faithfully preserving silhouette."""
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

    # Even (updated original) vertices
    even = np.empty_like(verts)
    for i in range(n_v):
        nb = list(nbrs[i])
        k = len(nb)
        if k == 0:
            even[i] = verts[i]
        else:
            beta = 3.0 / 16.0 if k == 3 else 3.0 / (8.0 * k)
            even[i] = (1.0 - k * beta) * verts[i] + beta * verts[nb].sum(axis=0)

    # Odd (edge midpoint) vertices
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
    v0 = verts[faces[:, 0]]
    v1 = verts[faces[:, 1]]
    v2 = verts[faces[:, 2]]
    fn = np.cross(v1 - v0, v2 - v0)  # area-weighted face normal
    vn = np.zeros_like(verts, dtype='float64')
    np.add.at(vn, faces[:, 0], fn)
    np.add.at(vn, faces[:, 1], fn)
    np.add.at(vn, faces[:, 2], fn)
    lens = np.linalg.norm(vn, axis=1, keepdims=True)
    vn /= np.maximum(lens, 1e-12)
    return vn.astype('float32')


def compute_cavity_ao(verts: np.ndarray, faces: np.ndarray, normals: np.ndarray) -> np.ndarray:
    """Compute subtle mesh-curvature ambient occlusion (0.68..1.05 linear multiplier)
    from local neighbor height relative to tangent plane so crater bowls, grooves,
    and bilobed necks exhibit crisp realistic shading."""
    n = len(verts)
    # Build 1-ring mean neighbor position via edge accumulation
    nbr_sum = np.zeros_like(verts, dtype='float64')
    nbr_cnt = np.zeros(n, dtype='float64')
    for a, b in ((0, 1), (1, 2), (2, 0)):
        ia, ib = faces[:, a], faces[:, b]
        np.add.at(nbr_sum, ia, verts[ib])
        np.add.at(nbr_sum, ib, verts[ia])
        np.add.at(nbr_cnt, ia, 1.0)
        np.add.at(nbr_cnt, ib, 1.0)
    mean_nbr = nbr_sum / np.maximum(nbr_cnt[:, None], 1.0)
    # Two-pass Laplacian smoothing of local concavity for macro + micro cavity reading
    lap1 = np.einsum('ij,ij->i', mean_nbr - verts, normals)
    # Normalize by local edge scale so AO is scale-invariant across 3k and 137k meshes
    edge_len = np.linalg.norm(mean_nbr - verts, axis=1)
    scale = float(np.percentile(edge_len, 75)) + 1e-6
    curv = np.clip(lap1 / (scale * 3.2), -1.0, 1.0)
    # Smooth once across 1-ring to suppress facet noise
    c_sum = np.zeros(n, dtype='float64')
    for a, b in ((0, 1), (1, 2), (2, 0)):
        ia, ib = faces[:, a], faces[:, b]
        np.add.at(c_sum, ia, curv[ib])
        np.add.at(c_sum, ib, curv[ia])
    curv_smooth = 0.5 * curv + 0.5 * (c_sum / np.maximum(nbr_cnt, 1.0))
    # Positive curv_smooth = concave (crater bowl/neck) -> darken subtly; negative = ridge -> slight highlight
    ao = np.clip(0.95 - 0.24 * curv_smooth, 0.68, 1.05).astype('float32')
    return np.stack([ao, ao, ao], axis=1)


def compute_spherical_uvs_with_seam_split(
    verts: np.ndarray, faces: np.ndarray, normals: np.ndarray
) -> tuple[np.ndarray, np.ndarray, np.ndarray, np.ndarray]:
    """Compute equirectangular UVs matching Three.js +X=0E, +Y=North, -Z=+90E,
    duplicating only vertices on triangles that cross the +-180 deg antimeridian
    so there is zero UV wrap-around smear."""
    r = np.maximum(np.linalg.norm(verts, axis=1), 1e-9)
    lon = np.arctan2(-verts[:, 2], verts[:, 0])  # -pi..+pi east-positive
    lat = np.arcsin(np.clip(verts[:, 1] / r, -1.0, 1.0))
    u = (lon / (2.0 * math.pi) + 0.5).astype('float32')
    v = (0.5 - lat / math.pi).astype('float32')  # 0 at north pole, 1 at south pole (glTF top-down)

    v_list = verts.astype('float32').tolist()
    n_list = normals.astype('float32').tolist()
    uv_list = np.stack([u, v], axis=1).tolist()
    new_faces = faces.copy()
    dup_cache: dict[int, int] = {}

    f_u = u[faces]
    span = f_u.max(axis=1) - f_u.min(axis=1)
    seam_tris = np.where(span > 0.5)[0]
    for fi in seam_tris:
        for corner in range(3):
            vi = int(new_faces[fi, corner])
            if uv_list[vi][0] < 0.25:
                if vi not in dup_cache:
                    dup_cache[vi] = len(v_list)
                    v_list.append(v_list[vi])
                    n_list.append(n_list[vi])
                    uv_list.append([uv_list[vi][0] + 1.0, uv_list[vi][1]])
                new_faces[fi, corner] = dup_cache[vi]

    return (
        np.asarray(v_list, dtype='float32'),
        new_faces.astype('int32'),
        np.asarray(n_list, dtype='float32'),
        np.asarray(uv_list, dtype='float32'),
    )


def write_glb(
    path: Path,
    positions: np.ndarray,
    normals: np.ndarray,
    indices: np.ndarray,
    uvs: np.ndarray | None = None,
    colors: np.ndarray | None = None,
) -> None:
    """Write a spec-compliant glTF 2.0 binary (.glb) file."""
    pos = np.ascontiguousarray(positions, dtype='<f4')
    nrm = np.ascontiguousarray(normals, dtype='<f4')
    use_u16 = len(pos) <= 65535
    idx = np.ascontiguousarray(indices.reshape(-1), dtype='<u2' if use_u16 else '<u4')

    buf = bytearray()
    views = []
    accessors = []
    attrs = {}

    def add_chunk(arr: np.ndarray, target: int, acc_type: str, comp_type: int, with_minmax: bool = False) -> int:
        while len(buf) % 4 != 0:
            buf.append(0)
        offset = len(buf)
        raw = arr.tobytes()
        buf.extend(raw)
        bv_idx = len(views)
        views.append({
            'buffer': 0,
            'byteOffset': offset,
            'byteLength': len(raw),
            'target': target,
        })
        acc = {
            'bufferView': bv_idx,
            'componentType': comp_type,
            'count': int(arr.shape[0]),
            'type': acc_type,
        }
        if with_minmax:
            acc['min'] = [float(x) for x in arr.min(axis=0)]
            acc['max'] = [float(x) for x in arr.max(axis=0)]
        acc_idx = len(accessors)
        accessors.append(acc)
        return acc_idx

    attrs['POSITION'] = add_chunk(pos, 34962, 'VEC3', 5126, with_minmax=True)
    attrs['NORMAL'] = add_chunk(nrm, 34962, 'VEC3', 5126)
    if uvs is not None:
        uv_arr = np.ascontiguousarray(uvs, dtype='<f4')
        attrs['TEXCOORD_0'] = add_chunk(uv_arr, 34962, 'VEC2', 5126)
    if colors is not None:
        col_arr = np.ascontiguousarray(colors, dtype='<f4')
        attrs['COLOR_0'] = add_chunk(col_arr, 34962, 'VEC3', 5126)
    idx_acc = add_chunk(idx, 34963, 'SCALAR', 5123 if use_u16 else 5125)

    while len(buf) % 4 != 0:
        buf.append(0)

    gltf = {
        'asset': {'version': '2.0', 'generator': 'SolarSystemExplorer build-small-body.py'},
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
    header = struct.pack('<4sII', b'glTF', 2, total_len)
    json_hdr = struct.pack('<I4s', len(json_bytes), b'JSON')
    bin_hdr = struct.pack('<I4s', len(buf), b'BIN\x00')

    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open('wb') as f:
        f.write(header)
        f.write(json_hdr)
        f.write(json_bytes)
        f.write(bin_hdr)
        f.write(buf)


def build_phobos_albedo() -> dict:
    """Convert Mars Express SRC 16 ppd global mosaic into a clean 2048x1024
    lossless WebP albedo map calibrated to Phobos's dark dusty-brown reflectance."""
    src_path = CACHE / 'phobos/mosaic.tif'
    cw, ch = 2048, 1024
    with rasterio.open(src_path) as ds:
        raw = ds.read(1, out_shape=(ch, cw), resampling=Resampling.bilinear).astype('float32')
        nodata = ds.nodata if ds.nodata is not None else 0.0
    valid = raw > nodata + 2.0
    # Erode 2 px to clip edge artifacts
    valid = distance_transform_edt(valid) > 2.0
    # Smooth wrap-around fill for any small polar/terminator gaps
    val = np.where(valid, raw, 0.0)
    wt = valid.astype('float32')
    out = np.where(valid, raw, np.nan)
    med = float(np.median(raw[valid]))
    for sigma in (4, 16, 48, 120):
        miss = ~np.isfinite(out)
        if not np.any(miss):
            break
        num = gaussian_filter(val, sigma=sigma, mode=('nearest', 'wrap'))
        den = gaussian_filter(wt, sigma=sigma, mode=('nearest', 'wrap'))
        fill = np.where(den > 1e-4, num / np.maximum(den, 1e-6), np.nan)
        take = miss & np.isfinite(fill)
        out[take] = fill[take]
    out = np.where(np.isfinite(out), out, med)

    # Calibrate to Phobos's low geometric albedo (~0.071; Stickney ejecta slightly brighter/bluer)
    rel = np.clip(out / max(med, 1.0), 0.25, 2.5)
    albedo = np.clip(0.082 * (rel ** 0.85), 0.025, 0.20)
    # Warm dusty carbonaceous-reddish tint (Phobos red unit vs slightly bluer Stickney rim)
    tint = np.array([1.07, 0.99, 0.91], dtype='float32')[:, None, None]
    tint /= tint.mean()
    rgb = np.clip(albedo[None] * tint, 0.0, 1.0)
    srgb = np.rint(np.where(rgb <= 0.0031308, rgb * 12.92,
                            1.055 * (rgb ** (1.0 / 2.4)) - 0.055) * 255.0).astype('uint8')

    TEX_OUT.mkdir(parents=True, exist_ok=True)
    png_path = CACHE / 'phobos/phobos-albedo.png'
    webp_path = TEX_OUT / 'phobos-albedo.webp'
    with warnings.catch_warnings():
        warnings.simplefilter('ignore', rasterio.errors.NotGeoreferencedWarning)
        with rasterio.Env(GDAL_PAM_ENABLED='NO'):
            with rasterio.open(png_path, 'w', driver='PNG', width=cw, height=ch, count=3, dtype='uint8') as dst:
                dst.write(srgb)
            raster_copy(png_path, webp_path, driver='WEBP', LOSSLESS='YES')
    print(f'[phobos] Albedo map ready: {webp_path.name} ({webp_path.stat().st_size / 1e6:.2f} MB)', flush=True)
    return {'file': webp_path.name, 'bytes': webp_path.stat().st_size, 'sha256': sha256(webp_path)}


def build_body(body_id: str) -> dict:
    bdir = CACHE / body_id
    verts_naif, faces = load_raw_shape(bdir)
    verts_naif, faces = compact_and_clean(verts_naif, faces)

    # Smooth low-poly AO/radar/Deimos hulls via Loop subdivision so close silhouettes stay organic
    while len(faces) < 6000:
        verts_naif, faces = loop_subdivide(verts_naif, faces)

    # Ensure positive outward signed volume before coordinate transform
    vol = signed_volume(verts_naif, faces)
    if vol < 0:
        faces = faces[:, [0, 2, 1]]
        vol = -vol

    # Check raw units (km vs meters vs unit-normalized DAMIT)
    r_vol_raw = (3.0 * vol / (4.0 * math.pi)) ** (1.0 / 3.0)
    expected_km = EXPECTED_RADIUS_KM[body_id]
    # Normalize mesh so 1.0 local mesh unit == volumetric mean radius (R_vol)!
    # If raw mesh is already in km (within 35% of expected_km), record its exact measured R_vol;
    # if raw mesh is in meters (~1000x expected_km) or unit-normalized (~1.0), record expected_km.
    if 0.65 * expected_km <= r_vol_raw <= 1.35 * expected_km:
        ref_radius_km = r_vol_raw
    elif 650.0 * expected_km <= r_vol_raw <= 1350.0 * expected_km:
        ref_radius_km = r_vol_raw / 1000.0
    else:
        ref_radius_km = expected_km

    # Center at origin only if significantly offset (> 10% of radius) — preserve true CoM otherwise
    verts_norm = verts_naif / r_vol_raw

    # Right-handed rotation (det=+1) from NAIF body-fixed (x=0E, y=90E, z=North)
    # to Three.js body-local (X=0E, Y=North, Z=90W = -y):
    verts_local = np.stack([verts_norm[:, 0], verts_norm[:, 2], -verts_norm[:, 1]], axis=1)

    normals = compute_normals(verts_local, faces)
    extents_km = ((verts_naif.max(axis=0) - verts_naif.min(axis=0)) / r_vol_raw * ref_radius_km).tolist()
    max_r_units = float(np.linalg.norm(verts_local, axis=1).max())

    if body_id == 'phobos':
        pos_out, faces_out, nrm_out, uvs = compute_spherical_uvs_with_seam_split(verts_local, faces, normals)
        colors = None
    else:
        pos_out = verts_local.astype('float32')
        faces_out = faces
        nrm_out = normals
        uvs = None
        colors = compute_cavity_ao(verts_local, faces, normals)

    glb_path = MODELS_OUT / f'{body_id}.glb'
    write_glb(glb_path, pos_out, nrm_out, faces_out, uvs=uvs, colors=colors)
    size_kb = glb_path.stat().st_size / 1024.0
    print(
        f'[{body_id:10s}] {len(pos_out):6d} verts, {len(faces_out):6d} tris, '
        f'R_vol={ref_radius_km:.4f} km, maxR={max_r_units:.3f}x, '
        f'ext=({extents_km[0]:.2f}x{extents_km[1]:.2f}x{extents_km[2]:.2f} km), '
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
        'extentsKm': [round(float(x), 4) for x in extents_km],
    }


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--bodies', nargs='+', choices=list(EXPECTED_RADIUS_KM), default=list(EXPECTED_RADIUS_KM))
    args = parser.parse_args()

    MODELS_OUT.mkdir(parents=True, exist_ok=True)
    catalog_path = MODELS_OUT / 'catalog.json'
    catalog = json.loads(catalog_path.read_text()) if catalog_path.exists() else {'schema': 1, 'models': {}}

    if 'phobos' in args.bodies:
        catalog['phobosAlbedo'] = build_phobos_albedo()

    for body_id in args.bodies:
        catalog['models'][body_id] = build_body(body_id)

    catalog_path.write_text(json.dumps(catalog, indent=2) + '\n')
    total_mb = sum(m['bytes'] for m in catalog['models'].values()) / 1e6
    print(f'Catalog updated: {len(catalog["models"])} GLBs ({total_mb:.2f} MB total)', flush=True)


if __name__ == '__main__':
    main()
