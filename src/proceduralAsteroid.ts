/** Deterministic, size- and spin-driven procedural 3D asteroid/TNO mesh
 * generator. Pure typed-array math (no DOM/WebGL dependency) so it runs both
 * off-thread in proceduralAsteroid.worker.ts and directly in Node unit tests. */

export type AsteroidArchetype =
  | 'dwarf-spheroid'
  | 'irregular-large'
  | 'spinning-top'
  | 'contact-binary'
  | 'monolith'
  | 'fragment'

export type ProceduralAsteroidParams = {
  spkid: number
  radiusKm: number
  rotPerHr: number
  cls: string
  /** Subdivision level: 4 = 5,120 tris, 5 = 20,480 tris (default 5). */
  subdivisions?: number
}

export type ProceduralAsteroidMeshData = {
  positions: Float32Array
  normals: Float32Array
  colors: Float32Array
  indices: Uint16Array
  maxRadiusUnits: number
  archetype: AsteroidArchetype
}

/** Deterministic Mulberry32 PRNG seeded strictly from SPK-ID. */
function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function smootherstep(x: number): number {
  const t = Math.max(0, Math.min(1, x))
  return t * t * t * (t * (t * 6 - 15) + 10)
}

/** Deterministic size- and spin-driven physical archetype selection. */
export function selectAsteroidArchetype(
  spkid: number,
  radiusKm: number,
  rotPerHr: number,
  cls: string,
): AsteroidArchetype {
  if (radiusKm >= 220) return 'dwarf-spheroid'
  if (radiusKm >= 20) return 'irregular-large'
  if (radiusKm < 0.15) return 'fragment'
  const rng = mulberry32(spkid ^ 0x9e3779b9)
  const roll = rng()
  // Fast rotators (< 4.5 h) strongly favor YORP-spun rubble-pile diamonds
  if (rotPerHr > 0 && rotPerHr < 4.5) {
    return roll < 0.68 ? 'spinning-top' : roll < 0.88 ? 'contact-binary' : 'monolith'
  }
  // TNOs & Trojans favor bilobed contact binaries
  if (cls === 'TNO' || cls === 'SDO' || cls === 'TJN') {
    return roll < 0.45 ? 'contact-binary' : roll < 0.80 ? 'monolith' : 'spinning-top'
  }
  if (roll < 0.28) return 'spinning-top'
  if (roll < 0.56) return 'contact-binary'
  return 'monolith'
}

/** Build a closed unit icosphere at subdivision level `detail` (4 -> 5120 tris, 5 -> 20480 tris). */
function buildIcosphere(detail: number): { verts: Float64Array; faces: Uint32Array } {
  const phi = (1 + Math.sqrt(5)) * 0.5
  const rawV = [
    -1, phi, 0, 1, phi, 0, -1, -phi, 0, 1, -phi, 0,
    0, -1, phi, 0, 1, phi, 0, -1, -phi, 0, 1, -phi,
    phi, 0, -1, phi, 0, 1, -phi, 0, -1, -phi, 0, 1,
  ]
  const vList: number[] = []
  for (let i = 0; i < rawV.length; i += 3) {
    const l = Math.hypot(rawV[i], rawV[i + 1], rawV[i + 2])
    vList.push(rawV[i] / l, rawV[i + 1] / l, rawV[i + 2] / l)
  }
  let faces = [
    0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11,
    1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8,
    3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9,
    4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1,
  ]
  for (let step = 0; step < detail; step++) {
    const midCache = new Map<number, number>()
    const nextFaces: number[] = []
    const mid = (a: number, b: number) => {
      const lo = a < b ? a : b
      const hi = a < b ? b : a
      const key = lo * 131072 + hi
      const existing = midCache.get(key)
      if (existing !== undefined) return existing
      const x = vList[lo * 3] + vList[hi * 3]
      const y = vList[lo * 3 + 1] + vList[hi * 3 + 1]
      const z = vList[lo * 3 + 2] + vList[hi * 3 + 2]
      const l = Math.hypot(x, y, z)
      const idx = vList.length / 3
      vList.push(x / l, y / l, z / l)
      midCache.set(key, idx)
      return idx
    }
    for (let i = 0; i < faces.length; i += 3) {
      const a = faces[i], b = faces[i + 1], c = faces[i + 2]
      const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a)
      nextFaces.push(a, ab, ca, b, bc, ab, c, ca, bc, ab, bc, ca)
    }
    faces = nextFaces
  }
  return { verts: Float64Array.from(vList), faces: Uint32Array.from(faces) }
}

/** Fast deterministic 3D value noise for surface rockiness & harmonic perturbations. */
function makeNoise3D(seed: number) {
  const rng = mulberry32(seed)
  const perm = new Uint8Array(512)
  const vals = new Float32Array(256)
  for (let i = 0; i < 256; i++) { perm[i] = i; vals[i] = rng() * 2 - 1 }
  for (let i = 255; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    const t = perm[i]; perm[i] = perm[j]; perm[j] = t
  }
  for (let i = 0; i < 256; i++) perm[i + 256] = perm[i]
  const h = (x: number, y: number, z: number) => vals[perm[(perm[(perm[x & 255] + y) & 255] + z) & 255]]
  return (x: number, y: number, z: number) => {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z)
    const fx = x - xi, fy = y - yi, fz = z - zi
    const ux = fx * fx * (3 - 2 * fx)
    const uy = fy * fy * (3 - 2 * fy)
    const uz = fz * fz * (3 - 2 * fz)
    const c000 = h(xi, yi, zi), c100 = h(xi + 1, yi, zi)
    const c010 = h(xi, yi + 1, zi), c110 = h(xi + 1, yi + 1, zi)
    const c001 = h(xi, yi, zi + 1), c101 = h(xi + 1, yi, zi + 1)
    const c011 = h(xi, yi + 1, zi + 1), c111 = h(xi + 1, yi + 1, zi + 1)
    const x00 = c000 + (c100 - c000) * ux, x10 = c010 + (c110 - c010) * ux
    const x01 = c001 + (c101 - c001) * ux, x11 = c011 + (c111 - c011) * ux
    const y0 = x00 + (x10 - x00) * uy, y1 = x01 + (x11 - x01) * uy
    return y0 + (y1 - y0) * uz
  }
}

export function generateProceduralAsteroidGeometry(params: ProceduralAsteroidParams): ProceduralAsteroidMeshData {
  const { spkid, radiusKm, rotPerHr, cls, subdivisions = 5 } = params
  const archetype = selectAsteroidArchetype(spkid, radiusKm, rotPerHr, cls)
  const rng = mulberry32(spkid ^ 0x51a7f319)
  const noise = makeNoise3D(spkid ^ 0x2c1b3c6d)

  const { verts: unitVerts, faces } = buildIcosphere(subdivisions)
  const nv = unitVerts.length / 3
  const nf = faces.length / 3
  const pos = new Float64Array(nv * 3)

  // Archetype triaxial & macro shape parameters
  let ax = 1, ay = 1, az = 1
  if (archetype === 'dwarf-spheroid') {
    const fast = rotPerHr > 0 && rotPerHr < 5.0
    ax = fast ? 1.36 + rng() * 0.14 : 1.02 + rng() * 0.04
    az = fast ? 1.00 + rng() * 0.08 : 1.00 + rng() * 0.03
    ay = fast ? 0.66 + rng() * 0.08 : 0.91 + rng() * 0.06
  } else if (archetype === 'irregular-large') {
    ax = 1.18 + rng() * 0.36
    az = 0.88 + rng() * 0.18
    ay = 0.68 + rng() * 0.18
  } else if (archetype === 'spinning-top') {
    ax = 1.04 + rng() * 0.08
    az = 1.00 + rng() * 0.08
    ay = 0.84 + rng() * 0.10
  } else if (archetype === 'contact-binary') {
    ax = 1.62 + rng() * 0.35
    az = 0.84 + rng() * 0.16
    ay = 0.72 + rng() * 0.14
  } else if (archetype === 'monolith') {
    ax = 1.38 + rng() * 0.50
    az = 0.78 + rng() * 0.22
    ay = 0.62 + rng() * 0.20
  } else {
    // fragment
    ax = 1.35 + rng() * 0.60
    az = 0.75 + rng() * 0.25
    ay = 0.55 + rng() * 0.25
  }

  // Contact-binary lobe asymmetry & neck pinch
  const neckShift = (rng() - 0.5) * 0.18
  const neckPinch = archetype === 'contact-binary' ? 0.44 + rng() * 0.16 : 0
  const lobeAsym = archetype === 'contact-binary' ? (rng() - 0.5) * 0.28 : 0

  // Spinning-top equatorial ridge strength
  const eqRidge = archetype === 'spinning-top' ? 0.14 + rng() * 0.08 : 0

  // Random planar cleavage facets for small fragments
  const facetPlanes: Array<[number, number, number, number]> = []
  if (archetype === 'fragment') {
    const nPlanes = 8 + Math.floor(rng() * 6)
    for (let k = 0; k < nPlanes; k++) {
      const z = rng() * 2 - 1
      const th = rng() * Math.PI * 2
      const s = Math.sqrt(1 - z * z)
      facetPlanes.push([s * Math.cos(th), z, s * Math.sin(th), 0.72 + rng() * 0.28])
    }
  }

  // Random spherical-harmonic-like organic bulges & depressions
  const harmonics: Array<[number, number, number, number, number]> = []
  const nHarm = archetype === 'dwarf-spheroid' ? 3 : 6
  const harmScale = archetype === 'dwarf-spheroid' ? 0.022 : archetype === 'spinning-top' ? 0.055 : 0.115
  for (let k = 0; k < nHarm; k++) {
    const z = rng() * 2 - 1
    const th = rng() * Math.PI * 2
    const s = Math.sqrt(1 - z * z)
    harmonics.push([s * Math.cos(th), z, s * Math.sin(th), (rng() - 0.5) * 2 * harmScale, 1.5 + rng() * 2.2])
  }

  // Procedural impact craters (geological order: largest basins first, smaller craters later)
  const nCraters = archetype === 'fragment' ? 6 : archetype === 'dwarf-spheroid' ? 38 : 26
  const craters: Array<{ x: number; y: number; z: number; rad: number; depth: number; rim: number; wPh: number; wAmp: number }> = []
  for (let k = 0; k < nCraters; k++) {
    const z = rng() * 2 - 1
    const th = rng() * Math.PI * 2
    const s = Math.sqrt(1 - z * z)
    const u = rng()
    const maxRad = archetype === 'dwarf-spheroid' ? 0.42 : archetype === 'irregular-large' ? 0.52 : 0.44
    const minRad = 0.075
    const rad = minRad + (maxRad - minRad) * Math.pow(u, 2.3)
    const depth = rad * (archetype === 'dwarf-spheroid' ? 0.14 : 0.24) * (0.75 + rng() * 0.5)
    craters.push({
      x: s * Math.cos(th), y: z, z: s * Math.sin(th),
      rad, depth, rim: depth * 0.26,
      wPh: rng() * Math.PI * 2, wAmp: 0.04 + rng() * 0.06,
    })
  }
  craters.sort((a, b) => b.rad - a.rad)

  // Rubble-pile boulders on spinning tops and small contact binaries
  const boulders: Array<{ x: number; y: number; z: number; rad: number; height: number }> = []
  if (archetype === 'spinning-top' || archetype === 'contact-binary') {
    const nb = archetype === 'spinning-top' ? 28 : 16
    for (let k = 0; k < nb; k++) {
      const z = rng() * 2 - 1
      const th = rng() * Math.PI * 2
      const s = Math.sqrt(1 - z * z)
      const rad = 0.04 + rng() * 0.075
      boulders.push({ x: s * Math.cos(th), y: z, z: s * Math.sin(th), rad, height: rad * (0.35 + rng() * 0.45) })
    }
  }

  const fbmAmp = archetype === 'dwarf-spheroid' ? 0.018 : archetype === 'fragment' ? 0.065 : 0.052
  const nOffX = rng() * 31, nOffY = rng() * 31, nOffZ = rng() * 31

  for (let i = 0; i < nv; i++) {
    const ux = unitVerts[i * 3]
    const uy = unitVerts[i * 3 + 1]
    const uz = unitVerts[i * 3 + 2]

    // Macro radius modulation
    let r = 1.0
    if (eqRidge > 0) {
      // Diamond spinning-top equatorial bulge
      r += eqRidge * Math.exp(-Math.pow(uy / 0.34, 2))
    }
    if (neckPinch > 0) {
      // Bilobed contact binary neck pinch along X axis + asymmetric lobes
      const nx = ux - neckShift
      r *= 1.0 - neckPinch * Math.exp(-Math.pow(nx / 0.28, 2))
      r *= 1.0 + lobeAsym * Math.tanh(nx * 2.2)
    }

    for (let k = 0; k < harmonics.length; k++) {
      const [hx, hy, hz, amp, pow] = harmonics[k]
      const d = Math.max(0, ux * hx + uy * hy + uz * hz)
      r += amp * Math.pow(d, pow)
    }

    // 3-octave 3D rock noise
    const n1 = noise(ux * 2.2 + nOffX, uy * 2.2 + nOffY, uz * 2.2 + nOffZ)
    const n2 = noise(ux * 5.0 + nOffX, uy * 5.0 + nOffY, uz * 5.0 + nOffZ)
    const n3 = noise(ux * 10.5 + nOffX, uy * 10.5 + nOffY, uz * 10.5 + nOffZ)
    r += fbmAmp * (0.58 * n1 + 0.28 * n2 + 0.14 * n3)

    // Smooth C^2 impact craters
    for (let k = 0; k < craters.length; k++) {
      const c = craters[k]
      const dot = ux * c.x + uy * c.y + uz * c.z
      if (dot < Math.cos(c.rad * 2.2)) continue
      const ang = Math.acos(Math.max(-1, Math.min(1, dot)))
      const az = Math.atan2(uz - c.z * dot, ux - c.x * dot)
      const u = ang / (c.rad * (1 + c.wAmp * Math.cos(3 * az + c.wPh)))
      if (u >= 2.1) continue
      const bowl = -c.depth * Math.exp(-Math.pow(u / 0.85, 3.2))
      const rimBell = c.rim * Math.exp(-Math.pow((u - 1.03) / 0.25, 2))
      const env = 1 - smootherstep((u - 1.5) / 0.6)
      r += (bowl + rimBell) * env
    }

    // Rubble-pile boulders
    for (let k = 0; k < boulders.length; k++) {
      const b = boulders[k]
      const dot = ux * b.x + uy * b.y + uz * b.z
      if (dot < Math.cos(b.rad * 1.6)) continue
      const ang = Math.acos(Math.max(-1, Math.min(1, dot)))
      const u = ang / b.rad
      if (u < 1.4) r += b.height * Math.exp(-Math.pow(u, 3.0))
    }

    r = Math.max(0.28, r)
    let px = ux * ax * r
    let py = uy * ay * r
    let pz = uz * az * r

    // Angular facet clipping for small rocky fragments
    if (facetPlanes.length > 0) {
      for (let k = 0; k < facetPlanes.length; k++) {
        const [fx, fy, fz, lim] = facetPlanes[k]
        const proj = px * fx + py * fy + pz * fz
        if (proj > lim) {
          const excess = (proj - lim) * 0.72
          px -= fx * excess
          py -= fy * excess
          pz -= fz * excess
        }
      }
    }

    pos[i * 3] = px
    pos[i * 3 + 1] = py
    pos[i * 3 + 2] = pz
  }

  // Compute signed volume and normalize so volumetric mean radius == 1.0
  let vol6 = 0
  for (let t = 0; t < nf; t++) {
    const i0 = faces[t * 3] * 3, i1 = faces[t * 3 + 1] * 3, i2 = faces[t * 3 + 2] * 3
    const ax0 = pos[i0], ay0 = pos[i0 + 1], az0 = pos[i0 + 2]
    const bx = pos[i1], by = pos[i1 + 1], bz = pos[i1 + 2]
    const cx = pos[i2], cy = pos[i2 + 1], cz = pos[i2 + 2]
    vol6 += ax0 * (by * cz - bz * cy) + ay0 * (bz * cx - bx * cz) + az0 * (bx * cy - by * cx)
  }
  const rVol = Math.cbrt(Math.abs(vol6) / (8 * Math.PI))
  const invR = rVol > 1e-9 ? 1 / rVol : 1
  const positions = new Float32Array(nv * 3)
  let maxRadiusUnits = 0
  for (let i = 0; i < nv; i++) {
    const x = pos[i * 3] * invR
    const y = pos[i * 3 + 1] * invR
    const z = pos[i * 3 + 2] * invR
    positions[i * 3] = x
    positions[i * 3 + 1] = y
    positions[i * 3 + 2] = z
    const rad = Math.hypot(x, y, z)
    if (rad > maxRadiusUnits) maxRadiusUnits = rad
  }

  // Smooth area-weighted vertex normals
  const nrm = new Float64Array(nv * 3)
  for (let t = 0; t < nf; t++) {
    const a = faces[t * 3], b = faces[t * 3 + 1], c = faces[t * 3 + 2]
    const a3 = a * 3, b3 = b * 3, c3 = c * 3
    const e1x = positions[b3] - positions[a3], e1y = positions[b3 + 1] - positions[a3 + 1], e1z = positions[b3 + 2] - positions[a3 + 2]
    const e2x = positions[c3] - positions[a3], e2y = positions[c3 + 1] - positions[a3 + 1], e2z = positions[c3 + 2] - positions[a3 + 2]
    const nx = e1y * e2z - e1z * e2y
    const ny = e1z * e2x - e1x * e2z
    const nz = e1x * e2y - e1y * e2x
    nrm[a3] += nx; nrm[a3 + 1] += ny; nrm[a3 + 2] += nz
    nrm[b3] += nx; nrm[b3 + 1] += ny; nrm[b3 + 2] += nz
    nrm[c3] += nx; nrm[c3 + 1] += ny; nrm[c3 + 2] += nz
  }
  const normals = new Float32Array(nv * 3)
  for (let i = 0; i < nv; i++) {
    const i3 = i * 3
    const l = Math.hypot(nrm[i3], nrm[i3 + 1], nrm[i3 + 2]) || 1
    normals[i3] = nrm[i3] / l
    normals[i3 + 1] = nrm[i3 + 1] / l
    normals[i3 + 2] = nrm[i3 + 2] / l
  }

  // Local curvature ambient occlusion vertex colors (darkens crater bowls & binary necks)
  const nbrSum = new Float64Array(nv * 3)
  const nbrCnt = new Float64Array(nv)
  for (let t = 0; t < nf; t++) {
    const a = faces[t * 3], b = faces[t * 3 + 1], c = faces[t * 3 + 2]
    const pairs: [number, number][] = [[a, b], [b, c], [c, a]]
    for (const [u, v] of pairs) {
      nbrSum[u * 3] += positions[v * 3]; nbrSum[u * 3 + 1] += positions[v * 3 + 1]; nbrSum[u * 3 + 2] += positions[v * 3 + 2]
      nbrSum[v * 3] += positions[u * 3]; nbrSum[v * 3 + 1] += positions[u * 3 + 1]; nbrSum[v * 3 + 2] += positions[u * 3 + 2]
      nbrCnt[u] += 1; nbrCnt[v] += 1
    }
  }
  const colors = new Float32Array(nv * 3)
  for (let i = 0; i < nv; i++) {
    const i3 = i * 3
    const invC = 1 / Math.max(1, nbrCnt[i])
    const dx = nbrSum[i3] * invC - positions[i3]
    const dy = nbrSum[i3 + 1] * invC - positions[i3 + 1]
    const dz = nbrSum[i3 + 2] * invC - positions[i3 + 2]
    const lap = dx * normals[i3] + dy * normals[i3 + 1] + dz * normals[i3 + 2]
    const curv = Math.max(-1, Math.min(1, lap * 160))
    const ao = Math.max(0.68, Math.min(1.06, 0.95 - 0.24 * curv))
    colors[i3] = ao; colors[i3 + 1] = ao; colors[i3 + 2] = ao
  }

  const indices = new Uint16Array(faces.length)
  for (let i = 0; i < faces.length; i++) indices[i] = faces[i]

  return { positions, normals, colors, indices, maxRadiusUnits, archetype }
}
