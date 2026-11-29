import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { GlobalHillshadeLayer } from '../src/GlobalHillshadeLayer.ts'
import { configureTerrainHillshade } from '../src/terrainHillshade.ts'
import { configurePlanetSurfaceMaterial, MOON_DETAIL_PROFILE } from '../src/planetSurfaceMaterial.ts'
import { surfaceState } from '../src/surfaceMaterial.ts'

test('dynamic RG8 normal map shader injects before fine detail and cross-fades on cube terrain', () => {
  const layer = new GlobalHillshadeLayer('moon')
  const state = surfaceState()

  // Base globe (full authority for streamed normals)
  const globeMat = new THREE.MeshStandardMaterial()
  configurePlanetSurfaceMaterial(globeMat, state, 149_597_870_700, true, undefined, undefined, MOON_DETAIL_PROFILE)
  configureTerrainHillshade(globeMat, { value: 1 }, layer, { cubeMesh: false, radiusMeters: 1737400 })
  const globeShader = {
    uniforms: {},
    vertexShader: '#include <begin_vertex>\n',
    fragmentShader: '#include <map_fragment>\n#include <normal_fragment_begin>\n#include <normal_fragment_maps>\n#include <lights_physical_fragment>\n',
  }
  globeMat.onBeforeCompile(globeShader, {})
  assert.ok(globeShader.fragmentShader.includes('hsGlobalMode > 1.5'))
  assert.ok(globeShader.fragmentShader.includes('hsDynamicWeight = terrainHillshadeEnabled;'))
  assert.ok(globeShader.fragmentShader.includes('vec2 hsGlobalSample('))
  // Dynamic normal perturbation must occur before close-range detail in normal_fragment_maps
  assert.ok(globeShader.fragmentShader.indexOf('hsMapBodyNormal') < globeShader.fragmentShader.indexOf('moonFineOn'))
  assert.ok('hsGlobalMode' in globeShader.uniforms)

  // Cube terrain mesh (resolution-aware distance cross-fade keeps streamed relief on coarse tiles)
  const cubeMat = new THREE.MeshStandardMaterial()
  configurePlanetSurfaceMaterial(cubeMat, state, 1737400, true, undefined, undefined, MOON_DETAIL_PROFILE)
  configureTerrainHillshade(cubeMat, { value: 1 }, layer, { cubeMesh: true, radiusMeters: 1737400, meshSpacingMeters: 1200 })
  const cubeShader = {
    uniforms: {},
    vertexShader: '#include <begin_vertex>\n',
    fragmentShader: '#include <map_fragment>\n#include <normal_fragment_begin>\n#include <normal_fragment_maps>\n#include <lights_physical_fragment>\n',
  }
  cubeMat.onBeforeCompile(cubeShader, {})
  assert.ok(cubeShader.fragmentShader.includes('hsMeshSpacingMeters'))
  assert.ok(cubeShader.fragmentShader.includes('hsMeshReady'))
  assert.ok(cubeShader.fragmentShader.includes('hsTexelMeters * 15.0'))
  assert.ok(cubeShader.fragmentShader.includes('mix(hsMeshBodyNormal, hsMapBodyNormal, hsDynamicWeight)'))
  assert.equal(cubeShader.uniforms.hsMeshSpacingMeters.value, 1200)
  // Legacy schema 1 R8 fallback remains intact
  assert.ok(cubeShader.fragmentShader.includes('mix(0.55, 1.30, encoded)'))

  layer.dispose()
  globeMat.dispose()
  cubeMat.dispose()
})

test('GlobalHillshadeLayer prioritizes close finest-level center tiles above outer perimeter tiles', async t => {
  const { gzipSync } = await import('node:zlib')
  const { createHash } = await import('node:crypto')
  const originalFetch = globalThis.fetch
  const originalLocation = globalThis.location
  const sha = buf => createHash('sha256').update(buf).digest('hex')
  // Mars-scale 6-level manifest (22016 x 11008 at z=5) so >96 tiles fall in the frustum.
  const levels = [
    { width: 688, height: 344 },
    { width: 1376, height: 688 },
    { width: 2752, height: 1376 },
    { width: 5504, height: 2752 },
    { width: 11008, height: 5504 },
    { width: 22016, height: 11008 },
  ]
  const baseRaw = Buffer.alloc(688 * 344 * 2, 127)
  const baseGz = gzipSync(baseRaw)
  const pageRaw = Buffer.alloc(260 * 260 * 2, 127)
  const pageGz = gzipSync(pageRaw)
  const pageHash = sha(pageRaw)
  const tiles = {}
  for (let z = 1; z < 6; z++) {
    const cols = Math.ceil(levels[z].width / 256), rows = Math.ceil(levels[z].height / 256)
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) tiles[`${z}/${x}/${y}`] = { bytes: pageGz.length, sha256: pageHash }
  }
  const manifest = {
    schema: 2, body: 'mars', version: 'mars-prio-test', tileSize: 256, gutter: 2,
    channels: 2, encoding: 'rg8-tangent-normal', neutral: 127, levels, tiles, baseSha256: sha(baseRaw),
  }
  globalThis.location = { href: 'https://mars-prio.test/' }
  globalThis.fetch = async url => {
    const href = String(url)
    if (href.endsWith('catalog.json')) return { ok: true, json: async () => ({ schema: 1, bodies: { mars: 'mars/manifest.json' } }) }
    if (href.endsWith('manifest.json')) return { ok: true, json: async () => manifest }
    const payload = href.endsWith('base.bin.gz') ? baseGz : pageGz
    return {
      ok: true,
      headers: new Headers(),
      body: new ReadableStream({ start(c) { c.enqueue(new Uint8Array(payload)); c.close() } }),
    }
  }
  t.after(() => { globalThis.fetch = originalFetch; globalThis.location = originalLocation })

  const layer = new GlobalHillshadeLayer('mars')
  t.after(() => layer.dispose())
  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 8, 8), new THREE.MeshStandardMaterial())
  body.updateMatrixWorld(true)
  // Camera at ~170 km altitude over Mars equator/prime meridian (lon=0, lat=0 -> u=0.5, v=0.5 -> z=5 tile x=43, y=21)
  const camera = new THREE.PerspectiveCamera(48, 16 / 9, 0.0001, 100)
  camera.position.set(1.05, 0, 0)
  camera.lookAt(0, 0, 0)
  camera.updateMatrixWorld(true)

  layer.update(camera, body, 1080, 0, true)
  for (let i = 0; i < 100 && !layer.metrics().ready; i++) await new Promise(r => setTimeout(r, 5))
  assert.ok(layer.metrics().ready, 'expected Mars hillshade manifest + base to load')
  layer.update(camera, body, 1080, 300, true)

  const selectedKeys = layer.selectionSignature().split('|')
  assert.ok(selectedKeys.length > 0 && selectedKeys.length <= 128)
  // The tile directly beneath the camera (lon=0, lat=0 -> x=43, y=21 at z=5) MUST be selected.
  assert.ok(selectedKeys.includes('5/43/21'), `expected center nadir tile 5/43/21 in wanted pool, got sample: ${selectedKeys.slice(0, 10).join(', ')}`)

  // Sweep continuously from 35 km altitude out to 8,500 km (full globe) at dpr=2:
  // at EVERY zoom level, the nadir tile at the exact shader-requested mip level must be in the wanted pool.
  let tMs = 600
  const focal = 2000 / (2 * Math.tan(48 * Math.PI / 360))
  for (const distRadii of [1.01, 1.03, 1.08, 1.15, 1.3, 1.5, 1.75, 2.0, 2.4, 3.0, 3.5]) {
    camera.position.set(distRadii, 0, 0)
    camera.lookAt(0, 0, 0)
    camera.updateMatrixWorld(true)
    tMs += 300
    layer.update(camera, body, 2000, tMs, true)
    const keys = new Set(layer.selectionSignature().split('|'))
    assert.ok(keys.size > 0 && keys.size <= 128)
    const footprint = levels[5].height * (distRadii - 1) / (Math.PI * focal)
    const targetZ = Math.max(1, Math.min(5, Math.round(5 - Math.log2(Math.max(1, footprint)))))
    const x = Math.floor(0.5 * levels[targetZ].width / 256)
    const y = Math.floor(0.5 * levels[targetZ].height / 256)
    assert.ok(keys.has(`${targetZ}/${x}/${y}`), `nadir tile ${targetZ}/${x}/${y} missing at distance ${distRadii} radii! wanted count=${keys.size}`)
  }
})
