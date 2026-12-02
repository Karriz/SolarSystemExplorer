import * as THREE from 'three'
import type { TileAddress, TileBounds } from './surfaceTiles.ts'
import { bodyDescriptors, type BodyId, type TerrainContract } from './bodyRegistry.ts'

export const terrainBodies = bodyDescriptors.filter(d => d.terrain).map(d => d.id) as BodyId[]
export type TerrainBody = BodyId
const adapters = Object.fromEntries(
  bodyDescriptors.filter(d => d.terrain).map(d => [d.id, d.terrain!]),
) as Partial<Record<BodyId, TerrainContract>>
export function isTerrainBody(id: string): id is TerrainBody { return Object.hasOwn(adapters, id) }
export type TerrainTileInfo = { min: number; max: number; error: number; bytes: number; sha256: string }
export type TerrainIndexPage = { url: string; bytes: number; sha256: string }
export type TerrainManifest = {
  schema: 1 | 2; body: TerrainBody; version: string; grid: 'geographic-2x1'
  sampleSize: number; maxZoom: number; encoding: 'gzip-int16-le'
  scaleMeters: number; offsetMeters: number; referenceRadiusMeters: number
  frame: string; longitude: 'east-positive-minus180-to180'; rowOrder: 'north-to-south'
  minHeightMeters: number; maxHeightMeters: number; sourceResolutionMeters: number
  credit: string; sourceUrl: string; tileUrl: string; tiles: Record<string, TerrainTileInfo>
  license?: string; licenseUrl?: string
  noData?: number; missingPixels?: number; verticalDatum?: string; referenceSurfaceApproximation?: boolean
  indexPages?: { rootZoom: number; pages: Record<string, TerrainIndexPage> }
}

function validTile(t: TerrainTileInfo, m: TerrainManifest) {
  return t && [t.min, t.max, t.error, t.bytes].every(Number.isFinite)
    && t.min >= m.minHeightMeters && t.max <= m.maxHeightMeters && t.min <= t.max
    && t.error >= 0 && t.bytes > 0 && t.bytes <= 65536 && /^[a-f0-9]{64}$/.test(t.sha256)
}

export function parseTerrainManifest(value: unknown): TerrainManifest {
  const m = value as TerrainManifest
  const contract = m && isTerrainBody(m.body) ? adapters[m.body] : undefined
  if (!m || !contract || (m.schema !== 1 && m.schema !== 2) || (m.schema === 1 && m.body !== 'moon')
    || m.grid !== 'geographic-2x1' || m.encoding !== 'gzip-int16-le'
    || m.referenceRadiusMeters !== contract.radius || m.scaleMeters !== contract.scale
    || m.frame !== contract.frame || m.longitude !== 'east-positive-minus180-to180' || m.rowOrder !== 'north-to-south'
    || m.offsetMeters !== 0 || m.tileUrl !== 'tiles/{z}/{x}/{y}.bin'
    || (m.sampleSize !== 65 && !(m.schema === 2 && contract.allow129 && m.sampleSize === 129))
    || !Number.isInteger(m.maxZoom) || m.maxZoom < 0 || m.maxZoom > (contract.maxZoom ?? 8)
    || !Number.isFinite(m.minHeightMeters) || !Number.isFinite(m.maxHeightMeters)
    || m.minHeightMeters < -32767 * m.scaleMeters || m.maxHeightMeters > 32767 * m.scaleMeters || m.minHeightMeters > m.maxHeightMeters
    || !m.tiles || typeof m.credit !== 'string' || typeof m.sourceUrl !== 'string'
    || (m.schema === 2 && (m.noData !== -32768 || !m.indexPages || m.indexPages.rootZoom !== 3
      || !Number.isFinite(m.sourceResolutionMeters) || m.sourceResolutionMeters <= 0 || typeof m.verticalDatum !== 'string'))) {
    throw new Error('Unsupported terrain manifest')
  }
  const rootZoom = m.schema === 2 ? Math.min(3, m.maxZoom) : m.maxZoom
  for (let z = 0; z <= rootZoom; z++) for (let x = 0; x < 2 ** (z + 1); x++) for (let y = 0; y < 2 ** z; y++) {
    if (!validTile(m.tiles[`${z}/${x}/${y}`], m)) throw new Error('Incomplete or invalid terrain tile index')
  }
  if (m.schema === 2 && m.maxZoom > 3) {
    const maxPageBytes = contract.maxIndexPageBytes ?? 512000
    for (let x = 0; x < 16; x++) for (let y = 0; y < 8; y++) {
      const page = m.indexPages!.pages[`${x}/${y}`]
      if (!page || page.url !== `indices/${x}/${y}.json` || !Number.isInteger(page.bytes)
        || page.bytes <= 0 || page.bytes > maxPageBytes || !/^[a-f0-9]{64}$/.test(page.sha256)) throw new Error('Invalid terrain metadata page')
    }
  }
  return m
}

export function parseTerrainPage(value: unknown, m: TerrainManifest, pageKey: string): Record<string, TerrainTileInfo> {
  const tiles = value as Record<string, TerrainTileInfo>
  const [px, py] = pageKey.split('/').map(Number)
  if (!tiles || typeof tiles !== 'object') throw new Error('Invalid terrain index page')
  let count = 0
  for (let z = 4; z <= m.maxZoom; z++) {
    const factor = 2 ** (z - 3)
    for (let x = px * factor; x < (px + 1) * factor; x++) for (let y = py * factor; y < (py + 1) * factor; y++) {
      if (!validTile(tiles[`${z}/${x}/${y}`], m)) throw new Error('Incomplete terrain metadata page')
      count++
    }
  }
  if (Object.keys(tiles).length !== count) throw new Error('Unexpected terrain metadata entries')
  return tiles
}

export function terrainBounds({ z, x, y }: TileAddress): TileBounds {
  const span = 180 / 2 ** z
  return { west: -180 + x * span, east: -180 + (x + 1) * span,
    north: 90 - y * span, south: 90 - (y + 1) * span, span }
}

export function terrainChildren({ z, x, y }: TileAddress): TileAddress[] {
  return [0, 1, 2, 3].map(i => ({ z: z + 1, x: x * 2 + i % 2, y: y * 2 + Math.floor(i / 2) }))
}

/** Input rows run north to south; UVs address the existing global color map. */
export function terrainGeometry(bounds: TileBounds, heights: Float32Array, size: number,
  referenceRadius: number, renderRadius: number, exaggeration: number, origin = new THREE.Vector3()): THREE.BufferGeometry {
  const { west, east, north, south } = bounds
  const span = Math.max(east - west, north - south)
  const gridCount = size * size
  const edgeCount = 4 * (size - 1)
  const totalVerts = gridCount + edgeCount
  const gridIdxCount = 6 * (size - 1) * (size - 1)
  const totalIdx = gridIdxCount + 6 * edgeCount

  const positions = new Float32Array(totalVerts * 3)
  const uvs = new Float32Array(totalVerts * 2)
  const coverage = new Float32Array(totalVerts)
  const skirt = new Float32Array(totalVerts)
  skirt.fill(1, gridCount)
  const indices = totalVerts <= 65535 ? new Uint16Array(totalIdx) : new Uint32Array(totalIdx)

  const ox = origin.x, oy = origin.y, oz = origin.z
  const invSize = 1 / (size - 1)
  const lonSpan = east - west, latSpan = south - north
  const deg = Math.PI / 180
  const invRender = 1 / renderRadius

  // Precompute cos/sin for columns (longitude) to avoid redundant trig per row.
  const cosPhi = new Float64Array(size)
  const sinPhi = new Float64Array(size)
  const colU = new Float32Array(size)
  for (let c = 0; c < size; c++) {
    const lon = west + lonSpan * c * invSize
    const phi = lon * deg
    cosPhi[c] = Math.cos(phi)
    sinPhi[c] = Math.sin(phi)
    colU[c] = (lon + 180) / 360
  }

  let idxOffset = 0
  for (let r = 0; r < size; r++) {
    const lat = north + latSpan * r * invSize
    const theta = lat * deg
    const ct = Math.cos(theta), st = Math.sin(theta)
    const vUv = (lat + 90) / 180
    const rowBase = r * size
    for (let c = 0; c < size; c++) {
      const i = rowBase + c
      const height = heights[i]
      const finite = Number.isFinite(height)
      const radius = (referenceRadius + (finite ? height : 0) * exaggeration) * invRender
      coverage[i] = finite ? 1 : 0
      const rct = radius * ct
      const p3 = i * 3
      positions[p3] = rct * cosPhi[c] - ox
      positions[p3 + 1] = radius * st - oy
      positions[p3 + 2] = -rct * sinPhi[c] - oz
      const u2 = i * 2
      uvs[u2] = colU[c]
      uvs[u2 + 1] = vUv
      if (r < size - 1 && c < size - 1) {
        indices[idxOffset++] = i
        indices[idxOffset++] = i + size
        indices[idxOffset++] = i + 1
        indices[idxOffset++] = i + 1
        indices[idxOffset++] = i + size
        indices[idxOffset++] = i + size + 1
      }
    }
  }

  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setIndex(new THREE.BufferAttribute(indices.subarray(0, gridIdxCount), 1))
  geometry.computeVertexNormals()
  const normalAttr = geometry.getAttribute('normal') as THREE.BufferAttribute
  const normals = normalAttr.array as Float32Array

  // Every longitude converges to the same pole. Per-tile triangle normals at
  // that singular row otherwise point in different azimuths and form bright
  // radial wedges even when the measured heights are identical.
  for (const row of [north === 90 ? 0 : -1, south === -90 ? size - 1 : -1]) if (row >= 0) {
    for (let c = 0; c < size; c++) {
      const i = row * size + c, p3 = i * 3
      const wx = positions[p3] + ox, wy = positions[p3 + 1] + oy, wz = positions[p3 + 2] + oz
      const invLen = 1 / (Math.hypot(wx, wy, wz) || 1)
      normals[p3] = wx * invLen
      normals[p3 + 1] = wy * invLen
      normals[p3 + 2] = wz * invLen
    }
  }

  // Skirts cover mixed-LOD boundaries; preserve the surface's computed normals.
  const edge = new Int32Array(edgeCount)
  let e = 0
  for (let c = 0; c < size; c++) edge[e++] = c
  for (let r = 1; r < size; r++) edge[e++] = r * size + size - 1
  for (let c = size - 2; c >= 0; c--) edge[e++] = (size - 1) * size + c
  for (let r = size - 2; r >= 1; r--) edge[e++] = r * size

  const skirtDrop = Math.max(1500, referenceRadius * (1 - Math.cos(span * invSize * deg))) * exaggeration * invRender
  for (let k = 0; k < edgeCount; k++) {
    const src = edge[k]
    const dst = gridCount + k
    const s3 = src * 3, d3 = dst * 3
    const wx = positions[s3] + ox, wy = positions[s3 + 1] + oy, wz = positions[s3 + 2] + oz
    const len = Math.hypot(wx, wy, wz) || 1
    const scale = (len - skirtDrop) / len
    positions[d3] = wx * scale - ox
    positions[d3 + 1] = wy * scale - oy
    positions[d3 + 2] = wz * scale - oz
    normals[d3] = normals[s3]
    normals[d3 + 1] = normals[s3 + 1]
    normals[d3 + 2] = normals[s3 + 2]
    uvs[dst * 2] = uvs[src * 2]
    uvs[dst * 2 + 1] = uvs[src * 2 + 1]
    coverage[dst] = coverage[src]
  }
  for (let k = 0; k < edgeCount; k++) {
    const next = (k + 1) % edgeCount
    const a = edge[k], b = edge[next], c = gridCount + k, d = gridCount + next
    indices[idxOffset++] = a
    indices[idxOffset++] = b
    indices[idxOffset++] = c
    indices[idxOffset++] = b
    indices[idxOffset++] = d
    indices[idxOffset++] = c
  }

  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
  geometry.setAttribute('terrainCoverage', new THREE.BufferAttribute(coverage, 1))
  geometry.setAttribute('terrainSkirt', new THREE.BufferAttribute(skirt, 1))
  geometry.setIndex(new THREE.BufferAttribute(indices, 1))
  geometry.computeBoundingSphere()
  return geometry
}
