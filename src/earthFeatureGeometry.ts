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
  motorway: { width: 7.5, kind: 0, lift: 0.65 },
  trunk: { width: 6.0, kind: 0, lift: 0.60 },
  primary: { width: 5.2, kind: 1, lift: 0.55 },
  secondary: { width: 4.4, kind: 1, lift: 0.50 },
  tertiary: { width: 3.6, kind: 2, lift: 0.45 },
  minor: { width: 2.9, kind: 2, lift: 0.40 },
  service: { width: 2.2, kind: 2, lift: 0.35 },
  rail: { width: 2.3, kind: 3, lift: 0.48 },
}

/** Deterministic 32-bit hash in [0, 1). */
export function hash2d(x: number, y: number, seed = 0): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1442695041)) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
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

/** Bilinear sample of the tile's height grid (north-to-south rows, west-to-east cols). */
function sampleHeight(bounds: TileBounds, heights: Float32Array, size: number, lon: number, lat: number): number {
  const u = Math.max(0, Math.min(1, (lon - bounds.west) / (bounds.east - bounds.west))) * (size - 1)
  const v = Math.max(0, Math.min(1, (bounds.north - lat) / (bounds.north - bounds.south))) * (size - 1)
  const c = Math.min(size - 2, Math.floor(u)), r = Math.min(size - 2, Math.floor(v))
  const fu = u - c, fv = v - r
  const h00 = heights[r * size + c], h10 = heights[r * size + c + 1]
  const h01 = heights[(r + 1) * size + c], h11 = heights[(r + 1) * size + c + 1]
  const h = (h00 * (1 - fu) + h10 * fu) * (1 - fv) + (h01 * (1 - fu) + h11 * fu) * fv
  return Number.isFinite(h) ? h : 0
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

/** Lightweight ear-clipping triangulator with hole bridging for building roofs.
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
  const rPos: number[] = [], rNorm: number[] = [], rUv: number[] = [], rKind: number[] = [], rIdx: number[] = []
  let roadCount = 0
  const pt: [number, number, number] = [0, 0, 0]
  const nrm: [number, number, number] = [0, 0, 0]
  for (const { tile, toTarget } of decoded) {
    const transport = tile.layers.transportation
    for (let i = 0; i < (transport?.length ?? 0); i++) {
      const f = transport.feature(i)
      if (f.type !== 2 || f.properties.brunnel === 'tunnel') continue
      const spec = ROAD_HALF_WIDTH[String(f.properties.class ?? '')]
      if (!spec) continue
      const isBridge = f.properties.brunnel === 'bridge'
      const halfWidth = spec.width * (f.properties.ramp === 1 ? 0.65 : 1)
      const lines = f.loadGeometry().map(l => l.map(p => toTarget(p, f.extent)))
      if (vegGrid) {
        const roadHalfPx = Math.max(1.0, ((halfWidth + 2.5) / Math.max(1, tileWidthMeters)) * vegSize)
        paintGridPolyline(lines, roadHalfPx, vegGrid, vegSize, 3)
      }
      for (const line of lines) {
        if (line.length < 2) continue
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
        for (const p of line) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y) }
        if (maxX < -0.02 || minX > 1.02 || maxY < -0.02 || minY > 1.02) continue

        const sub: { x: number; y: number; dist: number }[] = [{ x: line[0].x, y: line[0].y, dist: 0 }]
        let totalDist = 0
        for (let j = 0; j + 1 < line.length; j++) {
          const a = line[j], b = line[j + 1]
          const segMeters = Math.hypot((b.x - a.x) * tileWidthMeters, (b.y - a.y) * tileHeightMeters)
          if (segMeters < 0.2) continue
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
        const kindCode = isBridge ? 4 : spec.kind
        for (let k = 0; k < sub.length; k++) {
          const curr = sub[k]
          const prev = sub[Math.max(0, k - 1)]
          const next = sub[Math.min(sub.length - 1, k + 1)]
          let tx = (next.x - prev.x) * tileWidthMeters
          let ty = (next.y - prev.y) * tileHeightMeters
          const tLen = Math.hypot(tx, ty)
          if (tLen < 1e-5) { tx = 1; ty = 0 } else { tx /= tLen; ty /= tLen }
          const px = -ty * halfWidth / Math.max(1, tileWidthMeters)
          const py = tx * halfWidth / Math.max(1, tileHeightMeters)
          const frac = totalDist > 0 ? curr.dist / totalDist : 0
          const [lonC, latC] = mercatorFracToLonLat(targetAddress, curr.x, curr.y)
          const groundH = sampleHeight(bounds, heights, heightSize, lonC, latC)
          const centerH = isBridge
            ? Math.max(groundH + 2.2, hStart + (hEnd - hStart) * frac + 1.5)
            : groundH + spec.lift

          for (const side of [-1, 1]) {
            const sx = curr.x + px * side, sy = curr.y + py * side
            const [lonS, latS] = mercatorFracToLonLat(targetAddress, sx, sy)
            const hS = isBridge ? centerH : Math.max(centerH, sampleHeight(bounds, heights, heightSize, lonS, latS) + spec.lift)
            toLocalPoint(lonS, latS, hS, exaggeration, origin, pt, nrm)
            rPos.push(pt[0], pt[1], pt[2])
            rNorm.push(nrm[0], nrm[1], nrm[2])
            rUv.push(side < 0 ? 0 : 1, curr.dist)
            rKind.push(kindCode)
          }
        }
        for (let k = 0; k + 1 < sub.length; k++) {
          const a = baseVertex + k * 2
          rIdx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3)
        }
        roadCount++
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

        const seed = hash2d(Math.round(cx * 8192) + targetAddress.x * 8192, Math.round(cy * 8192) + targetAddress.y * 8192, targetAddress.z)
        const rawHeight = Number(f.properties.render_height)
        const rawMinHeight = Number(f.properties.render_min_height)
        const hasMeasured = Number.isFinite(rawHeight) && rawHeight > 0.5
        const heightMeters = hasMeasured ? Math.min(850, rawHeight) : 6.5 + seed * 7.5
        const minHeightMeters = Number.isFinite(rawMinHeight) && rawMinHeight > 0 && rawMinHeight < heightMeters - 1 ? rawMinHeight : 0
        if (hasMeasured) measuredCount++; else inferredCount++

        let minGround = Infinity, maxGround = -Infinity
        for (const p of poly.outer) {
          const [lon, lat] = mercatorFracToLonLat(targetAddress, p.x, p.y)
          const h = sampleHeight(bounds, heights, heightSize, lon, lat)
          if (h < minGround) minGround = h
          if (h > maxGround) maxGround = h
        }
        if (!Number.isFinite(minGround)) { minGround = 0; maxGround = 0 }
        const baseH = minHeightMeters > 0 ? maxGround + minHeightMeters : minGround - 2.0
        const topH = maxGround + heightMeters
        if (heightMeters > maxBuildingHeight) maxBuildingHeight = heightMeters

        const gx = Math.min(roofGridSize - 1, Math.max(0, Math.floor(cx * roofGridSize)))
        const gy = Math.min(roofGridSize - 1, Math.max(0, Math.floor(cy * roofGridSize)))
        if (heightMeters > roofGrid[gy * roofGridSize + gx]) roofGrid[gy * roofGridSize + gx] = heightMeters

        const isTall = heightMeters > 32
        const glassFactor = isTall ? 0.65 + seed * 0.3 : heightMeters > 16 ? 0.35 + seed * 0.25 : 0.18 + seed * 0.2
        const wallPalette: [number, number, number][] = isTall
          ? [[0.24, 0.28, 0.33], [0.30, 0.32, 0.35], [0.22, 0.26, 0.30], [0.36, 0.35, 0.33]]
          : [[0.42, 0.39, 0.35], [0.46, 0.42, 0.36], [0.38, 0.32, 0.27], [0.35, 0.36, 0.37], [0.48, 0.45, 0.40]]
        const roofPalette: [number, number, number][] = isTall
          ? [[0.20, 0.21, 0.22], [0.24, 0.25, 0.26]]
          : [[0.26, 0.22, 0.20], [0.22, 0.23, 0.24], [0.32, 0.21, 0.17], [0.19, 0.20, 0.21]]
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
            bUv.push(v.x * tileWidthMeters, v.y * tileHeightMeters)
            bCol.push(rCol[0], rCol[1], rCol[2])
            bStyle.push(0, glassFactor, seed, heightMeters)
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
            let fnx = vy * uz - vz * uy, fny = vz * ux - vx * uz, fnz = vx * uy - vy * vx
            // Fix exact cross product vz*ux - vx*uz, vx*uy - vy*ux
            fnz = vx * uy - vy * ux
            const fl = Math.hypot(fnx, fny, fnz) || 1
            fnx /= fl; fny /= fl; fnz /= fl
            const wb = bPos.length / 3
            const wallH = topH - baseH
            bPos.push(p0b[0], p0b[1], p0b[2], p1b[0], p1b[1], p1b[2], p1t[0], p1t[1], p1t[2], p0t[0], p0t[1], p0t[2])
            bNorm.push(fnx, fny, fnz, fnx, fny, fnz, fnx, fny, fnz, fnx, fny, fnz)
            bUv.push(wallDist, 0, wallDist + segLen, 0, wallDist + segLen, wallH, wallDist, wallH)
            for (let q = 0; q < 4; q++) {
              bCol.push(wCol[0], wCol[1], wCol[2])
              bStyle.push(1, glassFactor, seed, heightMeters)
            }
            bIdx.push(wb, wb + 3, wb + 2, wb, wb + 2, wb + 1)
            wallDist += segLen
          }
        }
        buildingCount++
      }
    }
  }

  // ── 3. Biome-Aware Instanced Vegetation ───────────────────────────────────
  const biomeBuckets: [number[], number[], number[], number[]] = [[], [], [], []]
  let totalTrees = 0
  if (vegGrid && targetAddress.z >= 13) {
    // Jittered grid scatter: ~28 m nominal spacing (~900 max trees/tile for smooth 60fps)
    const spacingMeters = 28
    const cols = Math.max(4, Math.min(40, Math.round(tileWidthMeters / spacingMeters)))
    const rows = Math.max(4, Math.min(40, Math.round(tileHeightMeters / spacingMeters)))
    const maxTreesPerTile = 900
    for (let r = 0; r < rows && totalTrees < maxTreesPerTile; r++) {
      for (let c = 0; c < cols && totalTrees < maxTreesPerTile; c++) {
        const jx = hash2d(c + targetAddress.x * 64, r + targetAddress.y * 64, 11)
        const jy = hash2d(c + targetAddress.x * 64, r + targetAddress.y * 64, 29)
        const fx = (c + 0.15 + jx * 0.7) / cols
        const fy = (r + 0.15 + jy * 0.7) / rows
        const gx = Math.min(vegSize - 1, Math.max(0, Math.floor(fx * vegSize)))
        const gy = Math.min(vegSize - 1, Math.max(0, Math.floor(fy * vegSize)))
        const cell = vegGrid[gy * vegSize + gx]
        if (cell !== 1 && cell !== 2) continue
        const rPick = hash2d(c + targetAddress.x * 64, r + targetAddress.y * 64, 47)
        if (cell === 2 && rPick > 0.36) continue // Parks / wetlands are sparser than dense forest
        const [lon, lat] = mercatorFracToLonLat(targetAddress, fx, fy)
        const h = sampleHeight(bounds, heights, heightSize, lon, lat)
        if (h <= 0.3 || h > treelineMeters(lat)) continue
        const uFrac = (lon - bounds.west) / (bounds.east - bounds.west)
        const vFrac = (bounds.north - lat) / (bounds.north - bounds.south)
        if (sampleSlopeFast(heights, heightSize, uFrac, vFrac, tileWidthMeters, tileHeightMeters) > 0.78) continue
        const rBiome = hash2d(c + targetAddress.x * 64, r + targetAddress.y * 64, 71)
        const rSize = hash2d(c + targetAddress.x * 64, r + targetAddress.y * 64, 97)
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
