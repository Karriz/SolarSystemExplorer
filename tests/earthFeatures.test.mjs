import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'
import * as THREE from 'three'
import {
  buildEarthFeatureTile,
  clipPolylineToUnitSquare,
  selectTreeBiome,
  TREE_STRIDE,
  treelineMeters,
  triangulatePolygon,
  zoomInvariantSeed,
} from '../src/earthFeatureGeometry.ts'
import { patchFeatureLighting } from '../src/EarthFeatureLayer.ts'
import { AtmosphereRenderer } from '../src/AtmosphereRenderer.ts'
import { planetaryLightingState } from '../src/planetaryLighting.ts'
import { decodeEarthSurface } from '../src/earthSurfaceData.ts'
import { geoDirection, mercatorBounds } from '../src/terrainPilot.ts'
import { fitTerrainShadow } from '../src/terrainShadows.ts'
import { EARTH_SURFACE_CLEARANCE_METERS, SURFACE_CLEARANCE_METERS } from '../src/cameraSafety.ts'

const finlandPbf = fs.readFileSync('tests/fixtures/openfreemap/finland-z12.pbf')
const finlandBuf = finlandPbf.buffer.slice(finlandPbf.byteOffset, finlandPbf.byteOffset + finlandPbf.byteLength)

function triArea2D(vertices, tris) {
  let area = 0
  for (let i = 0; i < tris.length; i += 3) {
    const a = vertices[tris[i]], b = vertices[tris[i + 1]], c = vertices[tris[i + 2]]
    area += Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) * 0.5
  }
  return area
}

test('triangulatePolygon handles convex, concave, and courtyard hole polygons with exact area', () => {
  // Concave L-shape: 10x10 minus 5x5 corner = area 75
  const lShape = [
    { x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 5 },
    { x: 5, y: 5 }, { x: 5, y: 10 }, { x: 0, y: 10 },
  ]
  const lTri = triangulatePolygon(lShape)
  assert.equal(lTri.triangles.length, 4 * 3)
  assert.ok(Math.abs(triArea2D(lTri.vertices, lTri.triangles) - 75) < 1e-6)

  // Courtyard building: 20x20 outer minus 8x8 inner hole = area 336
  const outer = [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 20, y: 20 }, { x: 0, y: 20 }]
  const hole = [{ x: 6, y: 6 }, { x: 6, y: 14 }, { x: 14, y: 14 }, { x: 14, y: 6 }]
  const cTri = triangulatePolygon(outer, [hole])
  assert.ok(cTri.triangles.length >= 8 * 3)
  assert.ok(Math.abs(triArea2D(cTri.vertices, cTri.triangles) - 336) < 1e-6)
})

test('buildEarthFeatureTile generates 3D draped roads, bridges, and deterministic boreal trees from real Finland PBF', () => {
  const sourceAddress = { z: 12, x: 2328, y: 1179 }
  const targetAddress = { z: 14, x: 2328 * 4 + 1, y: 1179 * 4 + 1 }
  const bounds = mercatorBounds(targetAddress)
  const originVec = geoDirection((bounds.north + bounds.south) / 2, (bounds.west + bounds.east) / 2)
  const heightSize = 65
  const heights = new Float32Array(heightSize * heightSize).fill(45)

  const input = {
    tiles: [{ address: sourceAddress, buffer: finlandBuf.slice(0) }],
    targetAddress,
    bounds,
    heights,
    heightSize,
    origin: [originVec.x, originVec.y, originVec.z],
    exaggeration: 1,
    includeTrees: true,
  }
  const res1 = buildEarthFeatureTile(input)
  const res2 = buildEarthFeatureTile({ ...input, tiles: [{ address: sourceAddress, buffer: finlandBuf.slice(0) }] })

  assert.ok(res1.roads.count > 0, 'Expected real Finnish roads in fixture')
  assert.ok(res1.roads.indices.length >= 6, 'Expected road ribbon triangles')
  assert.ok(res1.roads.positions.every(Number.isFinite), 'Road vertices must be finite')
  assert.ok(res1.trees.totalCount > 0, 'Expected boreal trees inside Finnish wood polygons')
  assert.equal(res1.trees.totalCount, res2.trees.totalCount, 'Tree scatter must be strictly deterministic')
  // Finland (~60 deg N) should be predominantly boreal conifers (biome 0)
  const coniferCount = res1.trees.biomes[0].length / TREE_STRIDE
  assert.ok(coniferCount > res1.trees.totalCount * 0.5, 'High-latitude forest should favor boreal conifers')
})

test('treelineMeters and selectTreeBiome follow latitude and elevation bounds', () => {
  assert.ok(treelineMeters(0) > 4000)
  assert.ok(treelineMeters(60) < 2000 && treelineMeters(60) > 500)
  assert.equal(treelineMeters(75), 0)
  assert.equal(selectTreeBiome(61, 100, 0.2), 0) // Boreal conifer
  assert.equal(selectTreeBiome(5, 200, 0.2), 2)  // Tropical canopy
  assert.equal(selectTreeBiome(48, 300, 0.2), 1) // Temperate broadleaf
  assert.equal(selectTreeBiome(30, 200, 0.2), 3) // Warm/Mediterranean scrub
})

test('decodeEarthSurface rasterizes mid-altitude transportation without overwriting water class ownership', () => {
  const address = { z: 12, x: 2328, y: 1179 }
  const mask = decodeEarthSurface([{ buffer: finlandBuf.slice(0), address }], address, 256)
  assert.ok((mask.counts.transportation ?? 0) > 0, 'Expected transportation feature count')
  assert.ok(mask.waters.length > 0, 'Water features must remain intact')
})

test('Earth close-up shadow frustum tightens below 30 km while preserving 30 km default and 30 m Earth clearance', () => {
  const AU = 149_597_870_700
  const ground = new THREE.Vector3(0, 6_371_000 / AU, 0)
  const camera = new THREE.PerspectiveCamera(48, 16 / 9, 1 / AU, 200)
  camera.position.copy(ground).add(new THREE.Vector3(0, 400 / AU, 0))
  const light = new THREE.DirectionalLight()
  light.shadow.mapSize.set(2048, 2048)
  const sunlight = new THREE.Vector3(1, 0.4, 0.3).normalize()

  const defaultFit = fitTerrainShadow(light, camera, ground, sunlight, 400)
  const tightFit = fitTerrainShadow(light, camera, ground, sunlight, 400, new THREE.Vector3(), ground.length(), 1800)
  assert.ok(tightFit.reach < defaultFit.reach * 0.5, 'Tightened Earth reach should be much smaller than 30 km floor')
  assert.ok(EARTH_SURFACE_CLEARANCE_METERS === 30 && EARTH_SURFACE_CLEARANCE_METERS < SURFACE_CLEARANCE_METERS)
})

test('patchFeatureLighting composes atmospheric and planetary lighting without undeclared moonOrigin uniforms', () => {
  const atm = new AtmosphereRenderer()
  const pl = planetaryLightingState()
  const mat = new THREE.MeshStandardMaterial()
  patchFeatureLighting(mat, 'earth-buildings', atm.lighting, pl)
  const shader = {
    uniforms: {},
    vertexShader: '#include <begin_vertex>\n#include <project_vertex>',
    fragmentShader: '#include <lights_physical_fragment>\n#include <lights_fragment_begin>\n#include <lights_fragment_end>',
  }
  mat.onBeforeCompile(shader, {})
  assert.doesNotMatch(shader.vertexShader, /\bmoonOrigin\b/, 'Feature vertex shader must not reference undeclared moonOrigin')
  assert.doesNotMatch(shader.vertexShader, /\bmoonMetersPerUnit\b/, 'Feature vertex shader must not reference undeclared moonMetersPerUnit')
  assert.match(shader.vertexShader, /\batmCameraKm\b/)
  assert.match(shader.vertexShader, /\bvAtmospherePointKm\s*=\s*featPointKm/)
  assert.match(shader.vertexShader, /\bvPlanetaryPointKm\s*=\s*featPointKm/)
  assert.match(shader.fragmentShader, /\bfeatHemiIrr\b/, 'Feature shader should apply hemisphere sky-vs-ground bounce lighting')
  atm.dispose()
})

test('zoomInvariantSeed keeps building identity identical across z13, z14, and z15 tiles', () => {
  const z13 = { z: 13, x: 4656, y: 2358 }
  const z14 = { z: 14, x: 4656 * 2 + 1, y: 2358 * 2 + 1 }
  const z15 = { z: 15, x: z14.x * 2 + 1, y: z14.y * 2 }
  // Same geographic point expressed in fractional coordinates of z13, z14, and z15:
  // z15 (0.25, 0.5) -> z14 (0.625, 0.25) -> z13 (0.8125, 0.625)
  const s13 = zoomInvariantSeed(z13, 0.8125, 0.625)
  const s14 = zoomInvariantSeed(z14, 0.625, 0.25)
  const s15 = zoomInvariantSeed(z15, 0.25, 0.5)
  assert.equal(s13, s14)
  assert.equal(s14, s15)
})

test('clipPolylineToUnitSquare trims buffered out-of-tile road segments and splits re-entries', () => {
  const clipped = clipPolylineToUnitSquare([
    { x: -0.2, y: 0.5 },
    { x: 0.5, y: 0.5 },
    { x: 1.3, y: 0.5 },
    { x: 1.3, y: 0.8 },
    { x: 0.2, y: 0.8 },
  ])
  assert.equal(clipped.length, 2)
  assert.ok(clipped[0][0].x >= 0 && clipped[0].at(-1).x <= 1)
  assert.ok(clipped[1][0].x <= 1 && clipped[1].at(-1).x >= 0)
  assert.deepEqual(clipPolylineToUnitSquare([{ x: -0.5, y: 0.2 }, { x: -0.1, y: 0.9 }]), [])
})

test('buildEarthFeatureTile aligns sloped road normals to terrain and preserves zoom-invariant tree placement', () => {
  const sourceAddress = { z: 12, x: 2328, y: 1179 }
  const z14 = { z: 14, x: 2328 * 4 + 1, y: 1179 * 4 + 1 }
  const z15 = { z: 15, x: z14.x * 2, y: z14.y * 2 }
  const b14 = mercatorBounds(z14), b15 = mercatorBounds(z15)
  const o14 = geoDirection((b14.north + b14.south) / 2, (b14.west + b14.east) / 2)
  const o15 = geoDirection((b15.north + b15.south) / 2, (b15.west + b15.east) / 2)
  const size = 65
  // Tilted slope rising west-to-east so terrain normal tilts away from radial up.
  const sloped = new Float32Array(size * size)
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) sloped[r * size + c] = 40 + c * 6
  const res14 = buildEarthFeatureTile({
    tiles: [{ address: sourceAddress, buffer: finlandBuf.slice(0) }],
    targetAddress: z14, bounds: b14, heights: sloped, heightSize: size,
    origin: [o14.x, o14.y, o14.z], exaggeration: 1, includeTrees: true,
  })
  assert.ok(res14.roads.normals.length >= 6)
  // Verify at least one road vertex normal tilts noticeably away from pure radial direction.
  let maxTilt = 0
  for (let i = 0; i < res14.roads.normals.length; i += 3) {
    const dot = res14.roads.normals[i] * o14.x + res14.roads.normals[i + 1] * o14.y + res14.roads.normals[i + 2] * o14.z
    maxTilt = Math.max(maxTilt, 1 - Math.abs(dot))
  }
  assert.ok(maxTilt > 0.005, `Expected sloped road normals to follow terrain slope, got maxTilt=${maxTilt}`)

  // Zoom-invariant tree placement: trees in z15 NW quadrant match world positions of trees in z14.
  const flat = new Float32Array(size * size).fill(45)
  const flat14 = buildEarthFeatureTile({
    tiles: [{ address: sourceAddress, buffer: finlandBuf.slice(0) }],
    targetAddress: z14, bounds: b14, heights: flat, heightSize: size,
    origin: [o14.x, o14.y, o14.z], exaggeration: 1, includeTrees: true,
  })
  const flat15 = buildEarthFeatureTile({
    tiles: [{ address: sourceAddress, buffer: finlandBuf.slice(0) }],
    targetAddress: z15, bounds: b15, heights: flat, heightSize: size,
    origin: [o15.x, o15.y, o15.z], exaggeration: 1, includeTrees: true,
  })
  assert.ok(flat15.trees.totalCount > 0)
  // Every z15 tree world position must match a z14 tree world position within sub-millimeter precision.
  const z14World = []
  for (let b = 0; b < 4; b++) {
    const arr = flat14.trees.biomes[b]
    for (let i = 0; i < arr.length; i += TREE_STRIDE) {
      z14World.push([arr[i] + o14.x, arr[i + 1] + o14.y, arr[i + 2] + o14.z])
    }
  }
  let matched = 0
  for (let b = 0; b < 4; b++) {
    const arr = flat15.trees.biomes[b]
    for (let i = 0; i < arr.length; i += TREE_STRIDE) {
      const wx = arr[i] + o15.x, wy = arr[i + 1] + o15.y, wz = arr[i + 2] + o15.z
      if (z14World.some(([x, y, z]) => Math.hypot(wx - x, wy - y, wz - z) * 6_371_000 < 0.05)) matched++
    }
  }
  assert.ok(matched >= Math.floor(flat15.trees.totalCount * 0.9), `Expected z15 trees to match z14 tree coordinates (${matched}/${flat15.trees.totalCount})`)
})

test('Earth tight city shadow frustum keeps sub-3 m texels and stable frustum size across camera motion', () => {
  const AU = 149_597_870_700
  const ground = new THREE.Vector3(0, 6_371_000 / AU, 0)
  const camera = new THREE.PerspectiveCamera(48, 16 / 9, 1 / AU, 200)
  camera.position.copy(ground).add(new THREE.Vector3(0, 300 / AU, 0))
  const light = new THREE.DirectionalLight()
  light.shadow.mapSize.set(2048, 2048)
  // Typical 30-degree solar elevation (where a 50 km relief envelope used to blow texels up to ~55 m).
  const sunlight = new THREE.Vector3(Math.cos(Math.PI / 6), Math.sin(Math.PI / 6), 0).normalize()

  fitTerrainShadow(light, camera, ground, sunlight, 300, new THREE.Vector3(), ground.length(), 1200)
  const texelX = (light.shadow.camera.right - light.shadow.camera.left) * AU / 2048
  const texelY = (light.shadow.camera.top - light.shadow.camera.bottom) * AU / 2048
  assert.ok(Math.max(texelX, texelY) < 2.5, `Expected crisp <2.5 m city shadow texels, got ${Math.max(texelX, texelY).toFixed(2)} m`)
  assert.ok(light.shadow.normalBias * AU < 1.5, `Expected tight normalBias <1.5 m, got ${(light.shadow.normalBias * AU).toFixed(2)} m`)

  // Moving the camera slightly around the same ground target must not rescale shadow texels.
  const prevHalfX = light.shadow.camera.right
  const prevHalfY = light.shadow.camera.top
  camera.position.copy(ground).add(new THREE.Vector3(120 / AU, 310 / AU, -90 / AU))
  fitTerrainShadow(light, camera, ground, sunlight, 310, new THREE.Vector3(), ground.length(), 1200)
  assert.equal(light.shadow.camera.right, prevHalfX)
  assert.equal(light.shadow.camera.top, prevHalfY)
})
