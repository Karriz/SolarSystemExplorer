import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as THREE from 'three'
import { PlanetHeightSource } from '../src/PlanetHeightSource.ts'
import { GlobalHillshadeLayer } from '../src/GlobalHillshadeLayer.ts'
import { configurePlanetSurfaceMaterial, ENCELADUS_DETAIL_PROFILE, CALLISTO_DETAIL_PROFILE, MOON_DETAIL_PROFILE } from '../src/planetSurfaceMaterial.ts'
import { configureTerrainHillshade } from '../src/terrainHillshade.ts'
import { configurePlanetaryLighting, planetaryLightingState, updatePlanetaryLighting } from '../src/planetaryLighting.ts'
import { surfaceState } from '../src/surfaceMaterial.ts'
import { bodyDescriptors, bodyRegistry, bodiesByCategory, moonsOf } from '../src/bodyRegistry.ts'
import { heliocentricKeplerianPosition, keplerianSatelliteOffset, orbitPathAt, positionAt, solveEllipticalKepler } from '../src/ephemeris.ts'

const flush = () => new Promise(resolve => setImmediate(resolve))

test('lazy PlanetHeightSource defers network fetches and shares a single catalog request', async t => {
  const urls = []
  const original = globalThis.fetch
  const makeManifest = body => {
    const meta = bodyRegistry[body].terrain
    const tiles = {}
    for (let x = 0; x < 2; x++) tiles[`0/${x}/0`] = { min: -100, max: 100, error: 100, bytes: 2, sha256: 'a'.repeat(64) }
    return {
      schema: 2, body, version: 'lazy-test', grid: 'geographic-2x1', sampleSize: 65, maxZoom: 0,
      encoding: 'gzip-int16-le', scaleMeters: meta.scale, offsetMeters: 0, referenceRadiusMeters: meta.radius,
      frame: meta.frame, longitude: 'east-positive-minus180-to180', rowOrder: 'north-to-south',
      minHeightMeters: -100, maxHeightMeters: 100, sourceResolutionMeters: 500, verticalDatum: 'sphere',
      credit: 'test', sourceUrl: 'https://example.test', tileUrl: 'tiles/{z}/{x}/{y}.bin', tiles,
      noData: -32768, indexPages: { rootZoom: 3, pages: {} },
    }
  }
  globalThis.fetch = async url => {
    const href = String(url)
    urls.push(href)
    if (href.endsWith('catalog.json')) {
      return { ok: true, json: async () => ({ schema: 1, bodies: { io: 'io.json', europa: 'europa.json', ganymede: 'ganymede.json', callisto: 'callisto.json' } }) }
    }
    const body = href.split('/').pop().replace('.json', '')
    return { ok: true, json: async () => makeManifest(body) }
  }
  t.after(() => { globalThis.fetch = original })

  const sources = ['io', 'europa', 'ganymede', 'callisto'].map(id => new PlanetHeightSource('https://lazy.test/', () => {}, undefined, id, true))
  t.after(() => sources.forEach(s => s.dispose()))
  await flush()
  assert.equal(urls.length, 0, 'lazy height sources must not fetch on startup')

  sources[0].ensureManifest()
  sources[1].ensureManifest()
  sources[2].ensureManifest()
  await flush(); await flush()

  const catalogHits = urls.filter(u => u.endsWith('catalog.json')).length
  assert.equal(catalogHits, 1, `expected shared single catalog fetch, got ${catalogHits}`)
  assert.ok(sources[0].manifest && sources[1].manifest && sources[2].manifest)
  assert.equal(sources[3].manifest, undefined, 'unvisited body manifest must remain unloaded')
})

test('airless solid worlds share compiled WebGL program keys while preserving per-body uniforms', () => {
  const build = (id, profile) => {
    const mat = new THREE.MeshStandardMaterial()
    const state = surfaceState()
    const hs = new GlobalHillshadeLayer(id)
    const pl = planetaryLightingState()
    configurePlanetSurfaceMaterial(mat, state, 149_597_870_700, true, undefined, undefined, profile)
    configureTerrainHillshade(mat, { value: 1 }, hs, { cubeMesh: true, radiusMeters: profile.radiusMeters })
    configurePlanetaryLighting(mat, pl, id)
    const shader = {
      uniforms: {},
      vertexShader: '#include <begin_vertex>\n',
      fragmentShader: '#include <clipping_planes_fragment>\n#include <map_fragment>\n#include <normal_fragment_begin>\n#include <normal_fragment_maps>\n#include <lights_physical_fragment>\n#include <lights_fragment_begin>\n#include <lights_fragment_end>\n',
    }
    mat.onBeforeCompile(shader, {})
    const key = mat.customProgramCacheKey()
    hs.dispose(); mat.dispose()
    return { key, uniforms: shader.uniforms }
  }

  const moon = build('moon', MOON_DETAIL_PROFILE)
  const enc = build('enceladus', { ...ENCELADUS_DETAIL_PROFILE, visibilityLift: 0.35 })
  const cal = build('callisto', CALLISTO_DETAIL_PROFILE)

  assert.equal(moon.key, enc.key)
  assert.equal(moon.key, cal.key)
  assert.equal(enc.uniforms.hsRadiusMeters.value, 252100)
  assert.equal(cal.uniforms.hsRadiusMeters.value, 2410300)
  assert.equal(enc.uniforms.moonVisibilityLift.value, 0.35)
  assert.equal(moon.uniforms.moonVisibilityLift.value, 0)
})

test('eclipse occluder selection prioritizes parent in slot 0 and angularly largest sibling moons next', () => {
  const bodies = new Map()
  const add = (id, xAu) => {
    const mesh = new THREE.Mesh()
    mesh.position.set(xAu, 0, 0)
    mesh.updateMatrixWorld(true)
    bodies.set(id, mesh)
  }
  add('sun', -5.2)
  add('jupiter', 0)
  add('io', 0.0028)
  add('europa', 0.0031)     // closest to Io (large angular size)
  add('ganymede', 0.0034)   // largest & close
  add('callisto', 0.02)     // far away (smallest angular size)
  const state = planetaryLightingState()
  updatePlanetaryLighting('io', state, bodies)
  assert.equal(state.plOccluderCount.value, 4)
  // Slot 0 must be Jupiter (equatorial radius 71492 km)
  assert.equal(state.plOccluders.value[0].w, 71492)
  // Slot 1 & 2 must be Europa/Ganymede (closest/largest), Slot 3 Callisto
  assert.equal(state.plOccluders.value[3].w, bodyRegistry.callisto.radiusKm)
})

test('universal elliptical Kepler solver and inclined satellite orbit helper stay accurate at high eccentricity', () => {
  for (const e of [0, 0.2056, 0.75, 0.967, 0.995]) {
    for (const M of [-2.5, -0.1, 0.01, 1.2, 3.1]) {
      const E = solveEllipticalKepler(M, e)
      const residual = Math.abs(E - e * Math.sin(E) - M)
      assert.ok(residual < 1e-11, `e=${e}, M=${M}, residual=${residual}`)
    }
  }
  // Inclined eccentric retrograde satellite (Triton/Iapetus-like test)
  const orbit = {
    aKm: 1_000_000, e: 0.2, incDeg: 155, nodeDeg: 40, argPeriDeg: 90,
    ma0Deg: 0, rateDegPerDay: 36, ra: [40, 0], dec: [83, 0],
  }
  const peri = keplerianSatelliteOffset(orbit, new Date('2000-01-01T12:00:00Z'))
  const apo = keplerianSatelliteOffset(orbit, new Date('2000-01-06T12:00:00Z'))
  const periKm = Math.hypot(peri.x, peri.y, peri.z) * 149_597_870.7
  const apoKm = Math.hypot(apo.x, apo.y, apo.z) * 149_597_870.7
  assert.ok(Math.abs(periKm - 800_000) < 1, `periapsis ${periKm}`)
  assert.ok(Math.abs(apoKm - 1_200_000) < 1, `apoapsis ${apoKm}`)

  // Heliocentric Keplerian helper (Ceres-like)
  const ceres = heliocentricKeplerianPosition({ a: 2.767, e: 0.0785, i: 10.59, om: 80.3, w: 73.6, ma: 0 }, new Date('2000-01-01T12:00:00Z'))
  const rAu = Math.hypot(ceres.x, ceres.y, ceres.z)
  assert.ok(Math.abs(rAu - 2.767 * (1 - 0.0785)) < 1e-5)

  // orbitPathAt first point matches exact planet position
  const date = new Date('2026-11-29T12:00:00Z')
  const merc = positionAt('mercury', date)
  const path = orbitPathAt('mercury', date, 64)
  assert.ok(Math.hypot(path[0].x - merc.x, path[0].y - merc.y, path[0].z - merc.z) < 1e-12)
})

test('unified body registry organizes categories and parent-moon relationships consistently', () => {
  assert.equal(bodyDescriptors.length, 73)
  assert.equal(bodiesByCategory('star').length, 1)
  assert.equal(bodiesByCategory('planet').length, 8)
  assert.equal(bodiesByCategory('dwarf-planet').length, 9)
  assert.equal(bodiesByCategory('asteroid').length, 15)
  assert.equal(bodiesByCategory('comet').length, 11)
  assert.equal(bodiesByCategory('moon').length, 29)
  assert.deepEqual(moonsOf('mars').map(m => m.id), ['phobos', 'deimos'])
  assert.deepEqual(moonsOf('jupiter').map(m => m.id), ['amalthea', 'thebe', 'io', 'europa', 'ganymede', 'callisto'])
  assert.deepEqual(moonsOf('saturn').map(m => m.id), ['janus', 'epimetheus', 'mimas', 'enceladus', 'tethys', 'dione', 'rhea', 'titan', 'hyperion', 'iapetus', 'phoebe'])
  assert.deepEqual(moonsOf('uranus').map(m => m.id), ['miranda', 'ariel', 'umbriel', 'titania', 'oberon'])
  assert.deepEqual(moonsOf('neptune').map(m => m.id), ['proteus', 'triton'])
  assert.deepEqual(moonsOf('didymos').map(m => m.id), ['dimorphos'])
  assert.deepEqual(moonsOf('pluto').map(m => m.id), ['charon'])
})

test('cube terrain shares one material per LOD level and passes exact vertex spacing for seamless relief handoff', async t => {
  const { CubeTerrainLayer } = await import('../src/CubeTerrainLayer.ts')
  const { cubeSphereGeometry } = await import('../src/cubeSphere.ts')
  const original = globalThis.fetch
  const meta = bodyRegistry.mars.terrain
  const tiles = {}
  for (let z = 0; z <= 1; z++) for (let x = 0; x < 2 ** (z + 1); x++) for (let y = 0; y < 2 ** z; y++) {
    tiles[`${z}/${x}/${y}`] = { min: -100, max: 100, error: 100, bytes: 2, sha256: 'a'.repeat(64) }
  }
  globalThis.fetch = async url => ({
    ok: true,
    json: async () => String(url).endsWith('catalog.json')
      ? { schema: 1, bodies: { mars: 'mars.json' } }
      : {
          schema: 2, body: 'mars', version: 'mars-lod-test', grid: 'geographic-2x1', sampleSize: 65, maxZoom: 1,
          encoding: 'gzip-int16-le', scaleMeters: meta.scale, offsetMeters: 0, referenceRadiusMeters: meta.radius,
          frame: meta.frame, longitude: 'east-positive-minus180-to180', rowOrder: 'north-to-south',
          minHeightMeters: -100, maxHeightMeters: 100, sourceResolutionMeters: 500, verticalDatum: 'sphere',
          credit: 'test', sourceUrl: 'https://example.test', tileUrl: 'tiles/{z}/{x}/{y}.bin', tiles,
          noData: -32768, indexPages: { rootZoom: 3, pages: {} },
        },
    arrayBuffer: async () => new ArrayBuffer(2),
  })
  t.after(() => { globalThis.fetch = original })

  const body = new THREE.Mesh(cubeSphereGeometry(1), new THREE.MeshStandardMaterial())
  const hs = new GlobalHillshadeLayer('mars')
  const layer = new CubeTerrainLayer(body, () => {}, 'https://mars-lod.test/', surfaceState(), { value: 1 }, 'mars', hs)
  layer.source.dispose()
  layer.source = new PlanetHeightSource('https://mars-lod.test/', () => {}, () => ({ decode: async () => new Float32Array(65 * 65), dispose() {} }), 'mars', true)
  t.after(() => { layer.dispose(); hs.dispose() })

  const camera = new THREE.PerspectiveCamera(48, 1, 0.001, 20)
  camera.position.set(2.5, 0, 0); camera.lookAt(0, 0, 0); camera.updateMatrixWorld()
  for (let i = 0; i < 30; i++) { layer.update(camera, 800, i * 150, true); await flush() }
  assert.ok(layer.active)
  const rootMeshes = [...layer.nodes.values()].filter(n => n.address.z === 0 && n.mesh).map(n => n.mesh)
  assert.equal(rootMeshes.length, 6)
  // All 6 root tiles share the exact same material instance (no per-tile cloning).
  assert.equal(new Set(rootMeshes.map(m => m.material)).size, 1)
  const shader = {
    uniforms: {},
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader,
  }
  rootMeshes[0].material.onBeforeCompile(shader, {})
  const expectedRootSpacing = (Math.PI / 2 * 3389500) / 32
  assert.ok(Math.abs(shader.uniforms.hsMeshSpacingMeters.value - expectedRootSpacing) < 1)

  // Zoom closer so z=1 tiles build while body.material.visible is false;
  // lazily created z>=1 level materials must remain visible.
  assert.equal(body.material.visible, false)
  camera.position.set(1.2, 0, 0); camera.lookAt(0, 0, 0); camera.updateMatrixWorld()
  for (let i = 30; i < 80; i++) { layer.update(camera, 800, i * 150, true); await flush() }
  const childMeshes = [...layer.nodes.values()].filter(n => n.address.z >= 1 && n.mesh).map(n => n.mesh)
  assert.ok(childMeshes.length > 0, 'expected z>=1 tiles to build at close range')
  assert.ok(childMeshes.every(m => m.material.visible === true), 'z>=1 materials must never inherit hidden base.visible=false')
})

test('AtmosphereRenderPipeline keeps OutputPass sampler count well below WebGL 16-unit limit with 5+ atmospheres', async () => {
  const { AtmosphereRenderPipeline } = await import('../src/AtmosphereRenderPipeline.ts')
  const { atmosphereBodyOrder } = await import('../src/atmosphereProfiles.ts')
  const mockRenderer = {
    getContext: () => ({ getInternalformatParameter: () => new Int32Array([0]), checkFramebufferStatus: () => 36053 }),
    extensions: { has: () => false },
    getDrawingBufferSize: (v) => v.set(800, 600),
    getSize: (v) => v.set(800, 600),
    getRenderTarget: () => null,
    setRenderTarget: () => {},
    info: { autoReset: true, reset: () => {} },
    render: () => {},
  }
  const pipeline = new AtmosphereRenderPipeline(mockRenderer, { forceDirect: true })
  try {
    assert.ok(atmosphereBodyOrder.length >= 5)
    for (const id of atmosphereBodyOrder) assert.ok(pipeline.atmospheres[id], `missing atmosphere renderer for ${id}`)
    const fs = pipeline.output.material.fragmentShader
    const samplers = [...fs.matchAll(/uniform\s+sampler2D\s+(\w+)\s*;/g)].map(m => m[1])
    // Leave generous headroom for tDiffuse + solarDepth under WebGL2 MAX_TEXTURE_IMAGE_UNITS = 16.
    assert.ok(samplers.length <= 12, `OutputPass declared ${samplers.length} sampler2D uniforms (${samplers.join(', ')}), risking WebGL 16-unit link failure`)
    assert.equal(samplers.filter(s => s.includes('Depth')).length, 1, 'all atmosphere slots must share one atmSceneDepth sampler')
    assert.ok(fs.includes('atmSlot1_Composite') && fs.includes('atmSlot2_Composite'))
  } finally {
    pipeline.dispose()
  }
})
