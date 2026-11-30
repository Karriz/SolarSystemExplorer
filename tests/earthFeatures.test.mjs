import assert from 'node:assert/strict'
import fs from 'node:fs'
import { test } from 'node:test'
import * as THREE from 'three'
import {
  buildEarthFeatureTile,
  selectTreeBiome,
  TREE_STRIDE,
  treelineMeters,
  triangulatePolygon,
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
  atm.dispose()
})
