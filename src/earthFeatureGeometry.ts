import { VectorTile } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import type { TileAddress, TileBounds } from './surfaceTiles.ts'

export const EARTH_RADIUS_METERS = 6_371_000
const DEG = Math.PI / 180

export type RoadMeshData = {
  positions: Float32Array
  normals: Float32Array
  uvs: Float32Array
  kinds: Float32Array
  indices: Uint32Array
  count: number
}

export type BuildingMeshData = {
  positions: Float32Array
  normals: Float32Array
  uvs: Float32Array
  colors: Float32Array
  styles: Float32Array
  indices: Uint32Array
  count: number
  measuredCount: number
  inferredCount: number
  maxHeight: number
  roofGrid: Float32Array
  roofGridSize: number
}

/** Packed per-instance tree data: 10 floats/tree =
 * [px, py, pz, nx, ny, nz, heightMeters, radiusMeters, yawRad, tint] */
export const TREE_STRIDE = 10
export type TreeBiome = 0 | 1 | 2 | 3 // 0=conifer, 1=broadleaf, 2=tropical, 3=scrub

export type TreeInstancesData = {
  /** Per-biome packed Float32Arrays (length = count * TREE_STRIDE). */
  biomes: [Float32Array, Float32Array, Float32Array, Float32Array]
  totalCount: number
}

export type EarthFeatureTileData = {
  roads: RoadMeshData
  buildings: BuildingMeshData
  trees: TreeInstancesData
  buildMs: number
}

export type EarthFeatureSourceTile = {
  address: TileAddress
  buffer: ArrayBuffer
}

export type EarthFeatureBuildInput = {
  tiles: EarthFeatureSourceTile[]
  targetAddress: TileAddress
  bounds: TileBounds
  heights: Float32Array
  heightSize: number
  origin: [number, number, number]
  exaggeration: number
  includeTrees: boolean
}

const ROAD_HALF_WIDTH: Record<string, { width: number; kind: number; lift: number }> = {
  motorway: { width: 7.5, kind: 0, lift: 0.44 },
  trunk: { width: 6.2, kind: 0, lift: 0.40 },
  primary: { width: 5.2, kind: 1, lift: 0.36 },
  secondary: { width: 4.4, kind: 1, lift: 0.32 },
  tertiary: { width: 3.6, kind: 2, lift: 0.28 },
  minor: { width: 2.9, kind: 2, lift: 0.24 },
  service: { width: 2.2, kind: 2, lift: 0.20 },
  rail: { width: 2.3, kind: 3, lift: 0.34 },
}

/** Deterministic 32-bit hash in [0, 1). */
export function hash2d(x: number, y: number, seed = 0): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1442695041)) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/** Zoom-invariant hash anchored to global zoom-14 Mercator coordinates so
 * buildings keep identical height, palette, and windows across z13/z14/z15. */
export function zoomInvariantSeed(address: TileAddress, fx: number, fy: number, salt = 137): number {
  const zScale = 2 ** (14 - address.z)
  const gx = Math.round((address.x + fx) * zScale * 256)
  const gy = Math.round((address.y + fy) * zScale * 256)
  return hash2d(gx, gy, salt)
}

/** Approximate alpine treeline elevation (meters) as a function of latitude. */
export function treelineMeters(latDeg: number): number {
  const absLat = Math.abs(latDeg)
  if (absLat >= 71) return 0
  return Math.max(0, 4600 - 75 * Math.max(0, absLat - 18))
}

/** Select biome mix from latitude and elevation. */
export function selectTreeBiome(latDeg: number, elevationMeters: number, rng: number): TreeBiome {
  const absLat = Math.abs(latDeg)
  if (absLat > 56 || elevationMeters > 1400) {
    return rng < 0.78 ? 0 : 1 // Boreal / alpine: mostly conifers, some birch/broadleaf
  }
  if (absLat < 22 && elevationMeters < 1100) {
    return rng < 0.75 ? 2 : 1 // Tropical canopy
  }
  if (absLat >= 22 && absLat <= 36 && elevationMeters < 900) {
    return rng < 0.45 ? 3 : rng < 0.8 ? 1 : 0 // Warm/Mediterranean mix
  }
  return rng < 0.65 ? 1 : 0 // Temperate broadleaf + conifer mix
}

/** Convert Web Mercator tile fractional (fx, fy in [0, 1]) to geographic (lon, lat) in degrees. */
function mercatorFracToLonLat(address: TileAddress, fx: number, fy: number): [number, number] {
  const n = 2 ** address.z
  const x = (address.x + fx) / n
  const y = (address.y + fy) / n
  const lon = x * 360 - 180
  const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) / DEG
  return [lon, lat]
}

/** Exact piecewise-linear height matching terrainGeometry's triangle split
 * (diagonal from top-right to bottom-left: fu + fv <= 1). Keeps roads and
 * buildings flush with rendered terrain triangles on steep slopes. */
function sampleHeight(bounds: TileBounds, heights: Float32Array, size: number, lon: number, lat: number): number {
  const u = Math.max(0, Math.min(1, (lon - bounds.west) / (bounds.east - bounds.west))) * (size - 1)
  const v = Math.max(0, Math.min(1, (bounds.north - lat) / (bounds.north - bounds.south))) * (size - 1)
  const c = Math.min(size - 2, Math.floor(u)), r = Math.min(size - 2, Math.floor(v))
  const fu = u - c, fv = v - r
  const h00 = heights[r * size + c], h10 = heights[r * size + c + 1]
  const h01 = heights[(r + 1) * size + c], h11 = heights[(r + 1) * size + c + 1]
  const h = fu + fv <= 1
    ? h00 + fu * (h10 - h00) + fv * (h01 - h00)
    : h11 + (1 - fu) * (h01 - h11) + (1 - fv) * (h10 - h11)
  return Number.isFinite(h) ? h : 0
}

/** Terrain surface normal in unit-sphere body space, combining radial up with
 * local terrain east/north slope so sloped roads match hillside lighting. */
function sampleTerrainNormal(
  bounds: TileBounds,
  heights: Float32Array,
  size: number,
  lon: number,
  lat: number,
  tileWidthMeters: number,
  tileHeightMeters: number,
  exaggeration: number,
  out: [number, number, number],
) {
  const u = Math.max(0, Math.min(1, (lon - bounds.west) / (bounds.east - bounds.west))) * (size - 1)
  const v = Math.max(0, Math.min(1, (bounds.north - lat) / (bounds.north - bounds.south))) * (size - 1)
  const c = Math.min(size - 2, Math.floor(u)), r = Math.min(size - 2, Math.floor(v))
  const fu = u - c, fv = v - r
  const h00 = heights[r * size + c], h10 = heights[r * size + c + 1]
  const h01 = heights[(r + 1) * size + c], h11 = heights[(r + 1) * size + c + 1]
  const cellW = Math.max(1, tileWidthMeters / (size - 1))
  const cellH = Math.max(1, tileHeightMeters / (size - 1))
  const dEast = (fu + fv <= 1 ? (h10 - h00) : (h11 - h01)) * exaggeration / cellW
  // Row increases southward, so north derivative is -(hSouth - hNorth) / cellH.
  const dNorth = -(fu + fv <= 1 ? (h01 - h00) : (h11 - h10)) * exaggeration / cellH
  const phi = lon * DEG, theta = lat * DEG
  const ct = Math.cos(theta), st = Math.sin(theta), cp = Math.cos(phi), sp = Math.sin(phi)
  const rx = ct * cp, ry = st, rz = -ct * sp
  const ex = -sp, ey = 0, ez = -cp
  const nx = -st * cp, ny = ct, nz = st * sp
  const sx = rx - ex * dEast - nx * dNorth
  const sy = ry - ey * dEast - ny * dNorth
  const sz = rz - ez * dEast - nz * dNorth
  const inv = 1 / (Math.hypot(sx, sy, sz) || 1)
  out[0] = sx * inv; out[1] = sy * inv; out[2] = sz * inv
}

/** Fast central-difference slope estimate directly on the height grid (tan(angle)). */
function sampleSlopeFast(heights: Float32Array, size: number, uFrac: number, vFrac: number, tileWidthMeters: number, tileHeightMeters: number): number {
  const c = Math.min(size - 2, Math.max(1, Math.round(uFrac * (size - 1))))
  const r = Math.min(size - 2, Math.max(1, Math.round(vFrac * (size - 1))))
  const dhx = heights[r * size + c + 1] - heights[r * size + c - 1]
  const dhy = heights[(r + 1) * size + c] - heights[(r - 1) * size + c]
  const dx = Math.max(1, (2 * tileWidthMeters) / (size - 1))
  const dy = Math.max(1, (2 * tileHeightMeters) / (size - 1))
  return Math.hypot(dhx / dx, dhy / dy)
}

/** Convert (lon, lat, heightMeters) to tile-local unit-sphere coordinates relative to origin. */
function toLocalPoint(
  lon: number,
  lat: number,
  heightMeters: number,
  exaggeration: number,
  origin: [number, number, number],
  out: [number, number, number],
  outNormal?: [number, number, number],
) {
  const phi = lon * DEG, theta = lat * DEG
  const ct = Math.cos(theta), st = Math.sin(theta), cp = Math.cos(phi), sp = Math.sin(phi)
  const nx = ct * cp, ny = st, nz = -ct * sp
  const r = 1 + (heightMeters * exaggeration) / EARTH_RADIUS_METERS
  out[0] = r * nx - origin[0]
  out[1] = r * ny - origin[1]
  out[2] = r * nz - origin[2]
  if (outNormal) { outNormal[0] = nx; outNormal[1] = ny; outNormal[2] = nz }
}

/** Liang-Barsky clip of a polyline to [0, 1] x [0, 1], preventing road overlap
 * and z-fighting across neighboring tile MVT buffers. */
export function clipPolylineToUnitSquare(line: { x: number; y: number }[]): { x: number; y: number }[][] {
  const out: { x: number; y: number }[][] = []
  let current: { x: number; y: number }[] | null = null
  for (let i = 0; i + 1 < line.length; i++) {
    const a = line[i], b = line[i + 1]
    const dx = b.x - a.x, dy = b.y - a.y
    let t0 = 0, t1 = 1
    const clip = (p: number, q: number): boolean => {
      if (Math.abs(p) < 1e-12) return q >= 0
      const r = q / p
      if (p < 0) {
        if (r > t1) return false
        if (r > t0) t0 = r
      } else {
        if (r < t0) return false
        if (r < t1) t1 = r
      }
      return true
    }
    if (!clip(-dx, a.x) || !clip(dx, 1 - a.x) || !clip(-dy, a.y) || !clip(dy, 1 - a.y)) {
      current = null
      continue
    }
    const p0 = { x: a.x + dx * t0, y: a.y + dy * t0 }
    const p1 = { x: a.x + dx * t1, y: a.y + dy * t1 }
    if (!current || t0 > 1e-6) {
      current = [p0, p1]
      out.push(current)
    } else {
      current.push(p1)
    }
    if (t1 < 1 - 1e-6) current = null
  }
  return out
}

/** Signed 2D area of a polygon ring (positive = CCW in standard Y-up, negative = CW). */
function ringSignedArea(ring: { x: number; y: number }[]): number {
  let area = 0
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    area += (ring[j].x - ring[i].x) * (ring[j].y + ring[i].y)
  }
  return area * 0.5
}

/** Remove duplicate closing vertex and collinear/zero-length consecutive vertices. */
function cleanRing(ring: { x: number; y: number }[]): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = []
  for (const p of ring) {
    const prev = out[out.length - 1]
    if (!prev || Math.abs(p.x - prev.x) > 1e-5 || Math.abs(p.y - prev.y) > 1e-5) out.push({ x: p.x, y: p.y })
  }
  if (out.length > 1) {
    const first = out[0], last = out[out.length - 1]
    if (Math.abs(first.x - last.x) <= 1e-5 && Math.abs(first.y - last.y) <= 1e-5) out.pop()
  }
  return out
}

function pointInTri(px: number, py: number, ax: number, ay: number, bx: number, by: number, cx: number, cy: number): boolean {
  const v0x = cx - ax, v0y = cy - ay, v1x = bx - ax, v1y = by - ay, v2x = px - ax, v2y = py - ay
  const dot00 = v0x * v0x + v0y * v0y, dot01 = v0x * v1x + v0y * v1y, dot02 = v0x * v2x + v0y * v2y
  const dot11 = v1x * v1x + v1y * v1y, dot12 = v1x * v2x + v1y * v2y
  const invDenom = dot00 * dot11 - dot01 * dot01
  if (Math.abs(invDenom) < 1e-12) return false
  const u = (dot11 * dot02 - dot01 * dot12) / invDenom
  const v = (dot00 * dot12 - dot01 * dot02) / invDenom
  return u >= -1e-7 && v >= -1e-7 && u + v <= 1 + 1e-7
}

/** Lightweight ear-clipping triangulator with hole bridging and convex-quad fast path for building roofs.
 * Returns triangle index triples into the flattened `vertices` array. */
export function triangulatePolygon(outer: { x: number; y: number }[], holes: { x: number; y: number }[][] = []): {
  vertices: { x: number; y: number }[]
  triangles: number[]
} {
  // Ensure outer is CCW (positive cross in Y-down tile coords means signedArea > 0)
  const poly = ringSignedArea(outer) < 0 ? [...outer].reverse() : [...outer]
  const validHoles = holes
    .filter(h => h.length >= 3)
    .map(h => (ringSignedArea(h) > 0 ? [...h].reverse() : [...h]))
    // Bridge rightmost holes first
    .sort((a, b) => Math.max(...b.map(p => p.x)) - Math.max(...a.map(p => p.x)))

  if (validHoles.length === 0) {
    if (poly.length === 3) return { vertices: poly, triangles: [0, 1, 2] }
    if (poly.length === 4) {
      const [a, b, c, d] = poly
      const c0 = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
      const c1 = (c.x - b.x) * (d.y - b.y) - (c.y - b.y) * (d.x - b.x)
      const c2 = (d.x - c.x) * (a.y - c.y) - (d.y - c.y) * (a.x - c.x)
      const c3 = (a.x - d.x) * (b.y - d.y) - (a.y - d.y) * (b.x - d.x)
      if (c0 > 1e-7 && c1 > 1e-7 && c2 > 1e-7 && c3 > 1e-7) {
        return { vertices: poly, triangles: [0, 1, 2, 0, 2, 3] }
      }
    }
  }

  // Bridge each hole into the outer polygon via a mutually visible vertex
  let ring = poly
  for (const hole of validHoles) {
    let holeIdx = 0
    for (let i = 1; i < hole.length; i++) if (hole[i].x > hole[holeIdx].x) holeIdx = i
    const hp = hole[holeIdx]
    let bestOuter = 0, bestDist = Infinity
    for (let i = 0; i < ring.length; i++) {
      const d = (ring[i].x - hp.x) ** 2 + (ring[i].y - hp.y) ** 2
      if (ring[i].x >= hp.x - 1e-5 && d < bestDist) { bestDist = d; bestOuter = i }
    }
    if (!Number.isFinite(bestDist)) {
      for (let i = 0; i < ring.length; i++) {
        const d = (ring[i].x - hp.x) ** 2 + (ring[i].y - hp.y) ** 2
        if (d < bestDist) { bestDist = d; bestOuter = i }
      }
    }
    const merged: { x: number; y: number }[] = []
    for (let i = 0; i <= bestOuter; i++) merged.push(ring[i])
    for (let i = 0; i <= hole.length; i++) merged.push(hole[(holeIdx + i) % hole.length])
    for (let i = bestOuter; i < ring.length; i++) merged.push(ring[i])
    ring = merged
  }

  const vertices = ring
  const indices = vertices.map((_, i) => i)
  const triangles: number[] = []
  let guard = indices.length * indices.length + 16
  while (indices.length > 3 && guard-- > 0) {
    let earFound = false
    for (let i = 0; i < indices.length; i++) {
      const i0 = indices[(i - 1 + indices.length) % indices.length]
      const i1 = indices[i]
      const i2 = indices[(i + 1) % indices.length]
      const a = vertices[i0], b = vertices[i1], c = vertices[i2]
      const cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
      if (cross <= 1e-7) continue // reflex or collinear in Y-down CW
      let contains = false
      for (let j = 0; j < indices.length; j++) {
        const idx = indices[j]
        if (idx === i0 || idx === i1 || idx === i2) continue
        const p = vertices[idx]
        if ((p.x === a.x && p.y === a.y) || (p.x === b.x && p.y === b.y) || (p.x === c.x && p.y === c.y)) continue
        if (pointInTri(p.x, p.y, a.x, a.y, b.x, b.y, c.x, c.y)) { contains = true; break }
      }
      if (!contains) {
        triangles.push(i0, i1, i2)
        indices.splice(i, 1)
        earFound = true
        break
      }
    }
    if (!earFound) break
  }
  if (indices.length === 3) triangles.push(indices[0], indices[1], indices[2])
  return { vertices, triangles }
}

/** Group MVT polygon rings into [outer, holes[]] pairs per MVT spec (outer has positive area in Y-down). */
function classifyPolygonRings(rings: { x: number; y: number }[][]): { outer: { x: number; y: number }[]; holes: { x: number; y: number }[][] }[] {
  const result: { outer: { x: number; y: number }[]; holes: { x: number; y: number }[][] }[] = []
  let current: { outer: { x: number; y: number }[]; holes: { x: number; y: number }[][] } | null = null
  for (const raw of rings) {
    const r = cleanRing(raw)
    if (r.length < 3) continue
    const area = ringSignedArea(r)
    if (Math.abs(area) < 1e-4) continue
    // In MVT Y-down coordinates, outer rings are clockwise (area > 0 in our formula)
    if (area > 0 || !current) {
      current = { outer: r, holes: [] }
      result.push(current)
    } else {
      current.holes.push(r)
    }
  }
  return result
}

/** Fast scan-convert of a polygon into a small boolean/uint8 tile grid (e.g. 128x128)
 * for vegetation placement and road/building/water exclusion. */
function paintGridPolygon(rings: { x: number; y: number }[][], grid: Uint8Array, gridSize: number, value: number) {
  const edges: [number, number, number, number][] = []
  let minY = gridSize, maxY = 0
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[j], b = ring[i]
      if (a.y === b.y) continue
      const ax = a.x * gridSize, ay = a.y * gridSize, bx = b.x * gridSize, by = b.y * gridSize
      edges.push([ax, ay, bx, by])
      minY = Math.min(minY, ay, by); maxY = Math.max(maxY, ay, by)
    }
  }
  for (let y = Math.max(0, Math.floor(minY)); y < Math.min(gridSize, Math.ceil(maxY)); y++) {
    const row = y + 0.5, xs: number[] = []
    for (const [ax, ay, bx, by] of edges) {
      if ((ay <= row && by > row) || (by <= row && ay > row)) xs.push(ax + (row - ay) / (by - ay) * (bx - ax))
    }
    xs.sort((a, b) => a - b)
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const s = Math.max(0, Math.floor(xs[i])), e = Math.min(gridSize, Math.ceil(xs[i + 1]))
      for (let x = s; x < e; x++) grid[y * gridSize + x] = value
    }
  }
}

function paintGridPolyline(lines: { x: number; y: number }[][], halfPx: number, grid: Uint8Array, gridSize: number, value: number) {
  const r = Math.max(0.75, halfPx), r2 = r * r
  for (const line of lines) for (let i = 0; i + 1 < line.length; i++) {
    const ax = line[i].x * gridSize, ay = line[i].y * gridSize
    const bx = line[i + 1].x * gridSize, by = line[i + 1].y * gridSize
    const minX = Math.max(0, Math.floor(Math.min(ax, bx) - r)), maxX = Math.min(gridSize - 1, Math.ceil(Math.max(ax, bx) + r))
    const minY = Math.max(0, Math.floor(Math.min(ay, by) - r)), maxY = Math.min(gridSize - 1, Math.ceil(Math.max(ay, by) + r))
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy
    for (let y = minY; y <= maxY; y++) {
      const py = y + 0.5
      for (let x = minX; x <= maxX; x++) {
        const px = x + 0.5
        const t = len2 > 1e-8 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0
        const cx = ax + dx * t - px, cy = ay + dy * t - py
        if (cx * cx + cy * cy <= r2) grid[y * gridSize + x] = value
      }
    }
  }
}

/** Build 3D draped road ribbons, extruded buildings, and biome-aware tree instances
 * for one visible Earth terrain tile from its cached OpenFreeMap PBF and height grid. */
export function buildEarthFeatureTile(input: EarthFeatureBuildInput): EarthFeatureTileData {
  const started = performance.now()
  const { tiles, targetAddress, bounds, heights, heightSize, origin, exaggeration, includeTrees } = input
  const decoded = tiles.map(({ buffer, address }) => {
    const factor = 2 ** (targetAddress.z - address.z)
    const offsetX = address.x * factor - targetAddress.x
    const offsetY = address.y * factor - targetAddress.y
    return {
      tile: new VectorTile(new PbfReader(buffer)),
      toTarget: (p: { x: number; y: number }, extent: number) => ({
        x: (p.x / extent) * factor + offsetX,
        y: (p.y / extent) * factor + offsetY,
      }),
    }
  })
  const midLat = (bounds.north + bounds.south) * 0.5
  const tileWidthMeters = (bounds.east - bounds.west) * DEG * EARTH_RADIUS_METERS * Math.cos(midLat * DEG)
  const tileHeightMeters = (bounds.north - bounds.south) * DEG * EARTH_RADIUS_METERS

  // Optional 128x128 vegetation mask: 0=none, 1=forest(dense), 2=park/wetland(sparse), 3=excluded(water/building/road)
  const vegSize = 128
  const vegGrid = includeTrees ? new Uint8Array(vegSize * vegSize) : null
  if (vegGrid) {
    for (const { tile, toTarget } of decoded) {
      const landcover = tile.layers.landcover
      for (let i = 0; i < (landcover?.length ?? 0); i++) {
        const f = landcover.feature(i)
        if (f.type !== 3) continue
        const cls = String(f.properties.class ?? '')
        if (cls !== 'wood' && cls !== 'wetland') continue
        const rings = f.loadGeometry().map(r => r.map(p => toTarget(p, f.extent)))
        paintGridPolygon(rings, vegGrid, vegSize, cls === 'wood' ? 1 : 2)
      }
      const landuse = tile.layers.landuse
      for (let i = 0; i < (landuse?.length ?? 0); i++) {
        const f = landuse.feature(i)
        if (f.type !== 3) continue
        const cls = String(f.properties.class ?? '')
        if (cls === 'cemetery' || cls === 'recreation_ground' || cls === 'orchard' || cls === 'vineyard') {
          const rings = f.loadGeometry().map(r => r.map(p => toTarget(p, f.extent)))
          paintGridPolygon(rings, vegGrid, vegSize, 2)
        }
      }
      const park = tile.layers.park
      for (let i = 0; i < (park?.length ?? 0); i++) {
        const f = park.feature(i)
        if (f.type !== 3) continue
        const rings = f.loadGeometry().map(r => r.map(p => toTarget(p, f.extent)))
        paintGridPolygon(rings, vegGrid, vegSize, 2)
      }
      const water = tile.layers.water
      for (let i = 0; i < (water?.length ?? 0); i++) {
        const f = water.feature(i)
        if (f.type !== 3 || f.properties.brunnel === 'tunnel') continue
        const rings = f.loadGeometry().map(r => r.map(p => toTarget(p, f.extent)))
        paintGridPolygon(rings, vegGrid, vegSize, 3)
      }
    }
  }

  // ── 1. 3D Draped Road & Bridge Ribbons ────────────────────────────────────
  // Road kind codes: 0=motorway/trunk, 1=primary/secondary, 2=tertiary/minor/service,
  // 3=rail, 4=road bridge, 5=rail bridge, 6=bridge side concrete girder/parapet.
  const rPos: number[] = [], rNorm: number[] = [], rUv: number[] = [], rKind: number[] = [], rIdx: number[] = []
  let roadCount = 0
  const pt: [number, number, number] = [0, 0, 0]
  const nrm: [number, number, number] = [0, 0, 0]
  const invTileW = 1 / Math.max(1, tileWidthMeters)
  const invTileH = 1 / Math.max(1, tileHeightMeters)
  for (const { tile, toTarget } of decoded) {
    const transport = tile.layers.transportation
    for (let i = 0; i < (transport?.length ?? 0); i++) {
      const f = transport.feature(i)
      if (f.type !== 2 || f.properties.brunnel === 'tunnel') continue
      const spec = ROAD_HALF_WIDTH[String(f.properties.class ?? '')]
      if (!spec) continue
      const isBridge = f.properties.brunnel === 'bridge'
      const halfWidth = spec.width * (f.properties.ramp === 1 ? 0.65 : 1)
      const rawLines = f.loadGeometry().map(l => l.map(p => toTarget(p, f.extent)))
      if (vegGrid) {
        const roadHalfPx = Math.max(1.0, ((halfWidth + 2.5) * invTileW) * vegSize)
        paintGridPolyline(rawLines, roadHalfPx, vegGrid, vegSize, 3)
      }
      for (const rawLine of rawLines) {
        if (rawLine.length < 2) continue
        const clippedLines = clipPolylineToUnitSquare(rawLine)
        for (const line of clippedLines) {
          if (line.length < 2) continue
          const sub: { x: number; y: number; dist: number }[] = [{ x: line[0].x, y: line[0].y, dist: 0 }]
          let totalDist = 0
          for (let j = 0; j + 1 < line.length; j++) {
            const a = line[j], b = line[j + 1]
            const segMeters = Math.hypot((b.x - a.x) * tileWidthMeters, (b.y - a.y) * tileHeightMeters)
            if (segMeters < 0.25) continue
            const steps = Math.max(1, Math.min(24, Math.ceil(segMeters / 16)))
            for (let s = 1; s <= steps; s++) {
              const t = s / steps
              totalDist += segMeters / steps
              sub.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, dist: totalDist })
            }
          }
          if (sub.length < 2) continue

          const [lonStart, latStart] = mercatorFracToLonLat(targetAddress, sub[0].x, sub[0].y)
          const [lonEnd, latEnd] = mercatorFracToLonLat(targetAddress, sub[sub.length - 1].x, sub[sub.length - 1].y)
          const hStart = sampleHeight(bounds, heights, heightSize, lonStart, latStart)
          const hEnd = sampleHeight(bounds, heights, heightSize, lonEnd, latEnd)

          const baseVertex = rPos.length / 3
          const kindCode = isBridge ? (spec.kind === 3 ? 5 : 4) : spec.kind
          const leftTop: [number, number, number][] | null = isBridge ? [] : null
          const rightTop: [number, number, number][] | null = isBridge ? [] : null
          const leftBot: [number, number, number][] | null = isBridge ? [] : null
          const rightBot: [number, number, number][] | null = isBridge ? [] : null
          const sideNorms: [number, number, number][] | null = isBridge ? [] : null

          for (let k = 0; k < sub.length; k++) {
            const curr = sub[k]
            // Clamped miter join preserves crisp road width around 90-degree corners
            // and mountain switchbacks without pinching or spikes.
            let px: number, py: number
            if (k === 0 || k === sub.length - 1) {
              const a = sub[Math.max(0, k - 1)], b = sub[Math.min(sub.length - 1, k + 1)]
              let tx = (b.x - a.x) * tileWidthMeters, ty = (b.y - a.y) * tileHeightMeters
              const tLen = Math.hypot(tx, ty)
              if (tLen < 1e-5) { tx = 1; ty = 0 } else { tx /= tLen; ty /= tLen }
              px = -ty * halfWidth * invTileW
              py = tx * halfWidth * invTileH
            } else {
              const prev = sub[k - 1], next = sub[k + 1]
              let t1x = (curr.x - prev.x) * tileWidthMeters, t1y = (curr.y - prev.y) * tileHeightMeters
              let t2x = (next.x - curr.x) * tileWidthMeters, t2y = (next.y - curr.y) * tileHeightMeters
              const l1 = Math.hypot(t1x, t1y), l2 = Math.hypot(t2x, t2y)
              if (l1 > 1e-5) { t1x /= l1; t1y /= l1 } else { t1x = 1; t1y = 0 }
              if (l2 > 1e-5) { t2x /= l2; t2y /= l2 } else { t2x = t1x; t2y = t1y }
              const n1x = -t1y, n1y = t1x
              const n2x = -t2y, n2y = t2x
              let mx = n1x + n2x, my = n1y + n2y
              const mLen = Math.hypot(mx, my)
              if (mLen < 1e-4) {
                px = n1x * halfWidth * invTileW
                py = n1y * halfWidth * invTileH
              } else {
                mx /= mLen; my /= mLen
                const miterCos = Math.max(0.62, mx * n1x + my * n1y)
                const scale = Math.min(1.55, 1 / miterCos) * halfWidth
                px = mx * scale * invTileW
                py = my * scale * invTileH
              }
            }

            const frac = totalDist > 0 ? curr.dist / totalDist : 0
            const [lonC, latC] = mercatorFracToLonLat(targetAddress, curr.x, curr.y)
            const groundH = sampleHeight(bounds, heights, heightSize, lonC, latC)
            // Gentle arch clearance over water/valleys with smooth abutment ramps.
            const archLift = isBridge ? Math.sin(frac * Math.PI) * 0.9 + 1.6 : 0
            const centerH = isBridge
              ? Math.max(groundH + 2.6, hStart + (hEnd - hStart) * frac + archLift)
              : groundH + spec.lift

            if (!isBridge) {
              sampleTerrainNormal(bounds, heights, heightSize, lonC, latC, tileWidthMeters, tileHeightMeters, exaggeration, nrm)
            }

            for (const side of [-1, 1]) {
              const sx = curr.x + px * side, sy = curr.y + py * side
              const [lonS, latS] = mercatorFracToLonLat(targetAddress, sx, sy)
              const hS = isBridge ? centerH : Math.max(centerH, sampleHeight(bounds, heights, heightSize, lonS, latS) + spec.lift)
              toLocalPoint(lonS, latS, hS, exaggeration, origin, pt, isBridge ? nrm : undefined)
              rPos.push(pt[0], pt[1], pt[2])
              rNorm.push(nrm[0], nrm[1], nrm[2])
              rUv.push(side < 0 ? 0 : 1, curr.dist)
              rKind.push(kindCode)
              if (isBridge) {
                const topPt: [number, number, number] = [pt[0], pt[1], pt[2]]
                const botPt: [number, number, number] = [0, 0, 0]
                toLocalPoint(lonS, latS, hS - 1.35, exaggeration, origin, botPt)
                if (side < 0) { leftTop!.push(topPt); leftBot!.push(botPt) }
                else { rightTop!.push(topPt); rightBot!.push(botPt) }
              }
            }
            if (isBridge && sideNorms) {
              const lPt = leftTop![k], rPt = rightTop![k]
              const dx = rPt[0] - lPt[0], dy = rPt[1] - lPt[1], dz = rPt[2] - lPt[2]
              const inv = 1 / (Math.hypot(dx, dy, dz) || 1)
              sideNorms.push([dx * inv, dy * inv, dz * inv])
            }
          }
          for (let k = 0; k + 1 < sub.length; k++) {
            const a = baseVertex + k * 2
            rIdx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3)
          }
          // Add solid concrete side girders/parapets to 3D bridges.
          if (isBridge && leftTop && rightTop && leftBot && rightBot && sideNorms) {
            for (const isRight of [false, true]) {
              const topArr = isRight ? rightTop : leftTop
              const botArr = isRight ? rightBot : leftBot
              const sign = isRight ? 1 : -1
              const girderBase = rPos.length / 3
              for (let k = 0; k < sub.length; k++) {
                const sn = sideNorms[k]
                const nx = sn[0] * sign, ny = sn[1] * sign, nz = sn[2] * sign
                rPos.push(topArr[k][0], topArr[k][1], topArr[k][2], botArr[k][0], botArr[k][1], botArr[k][2])
                rNorm.push(nx, ny, nz, nx, ny, nz)
                rUv.push(0.5, sub[k].dist, 0.0, sub[k].dist)
                rKind.push(6, 6)
              }
              for (let k = 0; k + 1 < sub.length; k++) {
                const a = girderBase + k * 2
                if (isRight) rIdx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3)
                else rIdx.push(a, a + 2, a + 1, a + 2, a + 3, a + 1)
              }
            }
          }
          roadCount++
        }
      }
    }
  }

  // ── 2. 3D Building Extrusions ─────────────────────────────────────────────
  const bPos: number[] = [], bNorm: number[] = [], bUv: number[] = [], bCol: number[] = [], bStyle: number[] = [], bIdx: number[] = []
  let buildingCount = 0, measuredCount = 0, inferredCount = 0, maxBuildingHeight = 0
  const roofGridSize = 16
  const roofGrid = new Float32Array(roofGridSize * roofGridSize)

  for (const { tile, toTarget } of decoded) {
    const buildingLayer = tile.layers.building
    for (let i = 0; i < (buildingLayer?.length ?? 0); i++) {
      const f = buildingLayer.feature(i)
      if (f.type !== 3 || f.properties.hide_3d === 1) continue
      const rawRings = f.loadGeometry().map(r => r.map(p => toTarget(p, f.extent)))
      if (vegGrid) paintGridPolygon(rawRings, vegGrid, vegSize, 3)

      const polys = classifyPolygonRings(rawRings)
      for (const poly of polys) {
        let cx = 0, cy = 0
        for (const p of poly.outer) { cx += p.x; cy += p.y }
        cx /= poly.outer.length; cy /= poly.outer.length
        if (cx < 0 || cx >= 1 || cy < 0 || cy >= 1) continue

        // Zoom-invariant seed guarantees buildings keep exact height, palette, and windows across z13/z14/z15.
        const seed = zoomInvariantSeed(targetAddress, cx, cy, 137)
        const rawHeight = Number(f.properties.render_height)
        const rawMinHeight = Number(f.properties.render_min_height)
        const hasMeasured = Number.isFinite(rawHeight) && rawHeight > 0.5
        const heightMeters = hasMeasured ? Math.min(850, rawHeight) : 6.5 + seed * 7.5
        const minHeightMeters = Number.isFinite(rawMinHeight) && rawMinHeight > 0 && rawMinHeight < heightMeters - 1 ? rawMinHeight : 0
        if (hasMeasured) measuredCount++; else inferredCount++

        let minGround = Infinity, maxGround = -Infinity, sumGround = 0
        for (const p of poly.outer) {
          const [lon, lat] = mercatorFracToLonLat(targetAddress, p.x, p.y)
          const h = sampleHeight(bounds, heights, heightSize, lon, lat)
          if (h < minGround) minGround = h
          if (h > maxGround) maxGround = h
          sumGround += h
        }
        if (!Number.isFinite(minGround)) { minGround = 0; maxGround = 0; sumGround = 0 }
        const avgGround = sumGround / poly.outer.length
        const groundRef = minHeightMeters > 0 ? maxGround + minHeightMeters : maxGround
        const baseH = minHeightMeters > 0 ? groundRef : minGround - 2.5
        const topH = Math.max(maxGround + 2.8, avgGround + heightMeters)
        const aboveGroundH = Math.max(2.5, topH - groundRef)
        if (aboveGroundH > maxBuildingHeight) maxBuildingHeight = aboveGroundH

        const gx = Math.min(roofGridSize - 1, Math.max(0, Math.floor(cx * roofGridSize)))
        const gy = Math.min(roofGridSize - 1, Math.max(0, Math.floor(cy * roofGridSize)))
        if (aboveGroundH > roofGrid[gy * roofGridSize + gx]) roofGrid[gy * roofGridSize + gx] = aboveGroundH

        const isTall = heightMeters > 32
        const isMid = !isTall && heightMeters > 14
        const glassFactor = isTall ? 0.68 + seed * 0.28 : isMid ? 0.36 + seed * 0.24 : 0.18 + seed * 0.18
        const wallPalette: [number, number, number][] = isTall
          ? [[0.22, 0.27, 0.33], [0.28, 0.31, 0.35], [0.20, 0.24, 0.29], [0.35, 0.34, 0.32], [0.26, 0.30, 0.31]]
          : isMid
            ? [[0.44, 0.42, 0.38], [0.39, 0.38, 0.37], [0.47, 0.43, 0.37], [0.36, 0.34, 0.32], [0.42, 0.36, 0.31]]
            : [[0.46, 0.42, 0.36], [0.49, 0.46, 0.40], [0.39, 0.31, 0.26], [0.37, 0.38, 0.39], [0.44, 0.39, 0.33], [0.48, 0.44, 0.35]]
        const roofPalette: [number, number, number][] = isTall
          ? [[0.18, 0.19, 0.21], [0.23, 0.24, 0.25], [0.20, 0.21, 0.20]]
          : isMid
            ? [[0.22, 0.22, 0.23], [0.26, 0.24, 0.22], [0.18, 0.19, 0.20], [0.29, 0.22, 0.18]]
            : [[0.34, 0.20, 0.15], [0.24, 0.23, 0.23], [0.18, 0.19, 0.21], [0.29, 0.22, 0.17], [0.22, 0.25, 0.26]]
        const wCol = wallPalette[Math.floor(seed * wallPalette.length) % wallPalette.length]
        const rCol = roofPalette[Math.floor((seed * 7.3) % roofPalette.length)]

        const tri = triangulatePolygon(poly.outer, poly.holes)
        if (tri.triangles.length >= 3) {
          const roofBase = bPos.length / 3
          for (const v of tri.vertices) {
            const [lon, lat] = mercatorFracToLonLat(targetAddress, v.x, v.y)
            toLocalPoint(lon, lat, topH, exaggeration, origin, pt, nrm)
            bPos.push(pt[0], pt[1], pt[2])
            bNorm.push(nrm[0], nrm[1], nrm[2])
            bUv.push((v.x - cx) * tileWidthMeters, (v.y - cy) * tileHeightMeters)
            bCol.push(rCol[0], rCol[1], rCol[2])
            bStyle.push(0, glassFactor, seed, aboveGroundH)
          }
          for (let t = 0; t < tri.triangles.length; t += 3) {
            bIdx.push(roofBase + tri.triangles[t], roofBase + tri.triangles[t + 2], roofBase + tri.triangles[t + 1])
          }
        }

        const outerCw = ringSignedArea(poly.outer) < 0 ? [...poly.outer].reverse() : poly.outer
        const holesCcw = poly.holes.map(h => (ringSignedArea(h) > 0 ? [...h].reverse() : h))
        const allRings = [outerCw, ...holesCcw]
        const p0b: [number, number, number] = [0, 0, 0], p1b: [number, number, number] = [0, 0, 0]
        const p0t: [number, number, number] = [0, 0, 0], p1t: [number, number, number] = [0, 0, 0]
        const uvBottom = baseH - groundRef
        const uvTop = topH - groundRef
        for (const ring of allRings) {
          let wallDist = 0
          for (let k = 0; k < ring.length; k++) {
            const a = ring[k], b = ring[(k + 1) % ring.length]
            const segLen = Math.hypot((b.x - a.x) * tileWidthMeters, (b.y - a.y) * tileHeightMeters)
            if (segLen < 0.3) continue
            const [lonA, latA] = mercatorFracToLonLat(targetAddress, a.x, a.y)
            const [lonB, latB] = mercatorFracToLonLat(targetAddress, b.x, b.y)
            toLocalPoint(lonA, latA, baseH, exaggeration, origin, p0b)
            toLocalPoint(lonB, latB, baseH, exaggeration, origin, p1b)
            toLocalPoint(lonA, latA, topH, exaggeration, origin, p0t)
            toLocalPoint(lonB, latB, topH, exaggeration, origin, p1t)
            const ux = p1b[0] - p0b[0], uy = p1b[1] - p0b[1], uz = p1b[2] - p0b[2]
            const vx = p0t[0] - p0b[0], vy = p0t[1] - p0b[1], vz = p0t[2] - p0b[2]
            let fnx = vy * uz - vz * uy, fny = vz * ux - vx * uz, fnz = vx * uy - vy * ux
            const fl = Math.hypot(fnx, fny, fnz) || 1
            fnx /= fl; fny /= fl; fnz /= fl
            const wb = bPos.length / 3
            bPos.push(p0b[0], p0b[1], p0b[2], p1b[0], p1b[1], p1b[2], p1t[0], p1t[1], p1t[2], p0t[0], p0t[1], p0t[2])
            bNorm.push(fnx, fny, fnz, fnx, fny, fnz, fnx, fny, fnz, fnx, fny, fnz)
            // Anchor v=0 at ground level (buried foundation is negative) so plinth, AO, and parapet align cleanly.
            bUv.push(wallDist, uvBottom, wallDist + segLen, uvBottom, wallDist + segLen, uvTop, wallDist, uvTop)
            for (let q = 0; q < 4; q++) {
              bCol.push(wCol[0], wCol[1], wCol[2])
              bStyle.push(1, glassFactor, seed, aboveGroundH)
            }
            bIdx.push(wb, wb + 3, wb + 2, wb, wb + 2, wb + 1)
            wallDist += segLen
          }
        }
        buildingCount++
      }
    }
  }

  // ── 3. Zoom-Invariant Biome-Aware Instanced Vegetation ────────────────────
  // Anchor tree scatter to a fixed global z14 cell grid (36x36 cells per z14 tile)
  // so trees stay locked to the exact same geographic locations across z13/z14/z15.
  const biomeBuckets: [number[], number[], number[], number[]] = [[], [], [], []]
  let totalTrees = 0
  if (vegGrid && targetAddress.z >= 13) {
    const CELLS_PER_Z14 = 36
    const zScale = 2 ** (14 - targetAddress.z)
    const gxMin = Math.floor(targetAddress.x * zScale * CELLS_PER_Z14)
    const gxMax = Math.ceil((targetAddress.x + 1) * zScale * CELLS_PER_Z14)
    const gyMin = Math.floor(targetAddress.y * zScale * CELLS_PER_Z14)
    const gyMax = Math.ceil((targetAddress.y + 1) * zScale * CELLS_PER_Z14)
    // At z13 (2x2 z14 footprint), keep every 2nd cell per axis so density stays bounded
    // and every z13 tree is an exact subset of the z14/z15 trees (zero jumping!).
    const step = targetAddress.z <= 13 ? 2 : 1
    const maxTreesPerTile = 900
    const startGy = Math.ceil(gyMin / step) * step
    const startGx = Math.ceil(gxMin / step) * step
    for (let gyCell = startGy; gyCell < gyMax && totalTrees < maxTreesPerTile; gyCell += step) {
      for (let gxCell = startGx; gxCell < gxMax && totalTrees < maxTreesPerTile; gxCell += step) {
        const jx = hash2d(gxCell, gyCell, 11)
        const jy = hash2d(gxCell, gyCell, 29)
        const fx = ((gxCell + 0.15 + jx * 0.7) / (CELLS_PER_Z14 * zScale)) - targetAddress.x
        const fy = ((gyCell + 0.15 + jy * 0.7) / (CELLS_PER_Z14 * zScale)) - targetAddress.y
        if (fx < 0 || fx >= 1 || fy < 0 || fy >= 1) continue
        const gx = Math.min(vegSize - 1, Math.max(0, Math.floor(fx * vegSize)))
        const gy = Math.min(vegSize - 1, Math.max(0, Math.floor(fy * vegSize)))
        const cell = vegGrid[gy * vegSize + gx]
        if (cell !== 1 && cell !== 2) continue
        const rPick = hash2d(gxCell, gyCell, 47)
        if (cell === 2 && rPick > 0.36) continue // Parks / wetlands are sparser than dense forest
        const [lon, lat] = mercatorFracToLonLat(targetAddress, fx, fy)
        const h = sampleHeight(bounds, heights, heightSize, lon, lat)
        if (h <= 0.3 || h > treelineMeters(lat)) continue
        const uFrac = (lon - bounds.west) / (bounds.east - bounds.west)
        const vFrac = (bounds.north - lat) / (bounds.north - bounds.south)
        if (sampleSlopeFast(heights, heightSize, uFrac, vFrac, tileWidthMeters, tileHeightMeters) > 0.78) continue
        const rBiome = hash2d(gxCell, gyCell, 71)
        const rSize = hash2d(gxCell, gyCell, 97)
        const biome = selectTreeBiome(lat, h, rBiome)
        const heightM = biome === 3 ? 4 + rSize * 4.5 : biome === 2 ? 14 + rSize * 12 : 9 + rSize * 11
        const radiusM = biome === 0 ? heightM * 0.25 : biome === 2 ? heightM * 0.44 : heightM * 0.36
        const yaw = rBiome * Math.PI * 2
        const tint = 0.78 + rSize * 0.42
        toLocalPoint(lon, lat, h - 0.6, exaggeration, origin, pt, nrm)
        biomeBuckets[biome].push(pt[0], pt[1], pt[2], nrm[0], nrm[1], nrm[2], heightM, radiusM, yaw, tint)
        totalTrees++
      }
    }
  }

  return {
    roads: {
      positions: new Float32Array(rPos),
      normals: new Float32Array(rNorm),
      uvs: new Float32Array(rUv),
      kinds: new Float32Array(rKind),
      indices: new Uint32Array(rIdx),
      count: roadCount,
    },
    buildings: {
      positions: new Float32Array(bPos),
      normals: new Float32Array(bNorm),
      uvs: new Float32Array(bUv),
      colors: new Float32Array(bCol),
      styles: new Float32Array(bStyle),
      indices: new Uint32Array(bIdx),
      count: buildingCount,
      measuredCount,
      inferredCount,
      maxHeight: maxBuildingHeight,
      roofGrid,
      roofGridSize,
    },
    trees: {
      biomes: [
        new Float32Array(biomeBuckets[0]),
        new Float32Array(biomeBuckets[1]),
        new Float32Array(biomeBuckets[2]),
        new Float32Array(biomeBuckets[3]),
      ],
      totalCount: totalTrees,
    },
    buildMs: performance.now() - started,
  }
}
