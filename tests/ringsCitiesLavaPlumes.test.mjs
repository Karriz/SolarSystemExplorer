import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import * as THREE from 'three'
import { AU_KM } from '../src/giantPlanetProfiles.ts'
import { bodyInfo } from '../src/ephemeris.ts'
import { GIANT_RING_BOUNDS, GiantPlanetRenderer, giantRingOpticalDepthKm } from '../src/GiantPlanetRenderer.ts'
import { configureEarthSurfaceMaterial } from '../src/earthSurfaceMaterial.ts'
import { configureAtmosphericLighting } from '../src/atmosphericLighting.ts'
import { earthAtmosphere } from '../src/atmosphereProfiles.ts'
import { surfaceState } from '../src/surfaceMaterial.ts'
import { configureIoVolcanoMaterial, IO_HOTSPOTS, ioVolcanoState, latLonEastToUnit } from '../src/ioVolcanoMaterial.ts'
import { isPlumeBody, MoonPlumeRenderer, plumeBodies, plumeSitesFor } from '../src/MoonPlumeRenderer.ts'

test('Jupiter, Saturn, Uranus, and Neptune analytical rings cover real physical boundaries and azimuthal structures', () => {
  // Jupiter: Halo, Main (122.5-129k km), Amalthea & Thebe gossamer rings
  assert.ok(giantRingOpticalDepthKm('jupiter', 126000) > giantRingOpticalDepthKm('jupiter', 160000))
  assert.ok(giantRingOpticalDepthKm('jupiter', 160000) > giantRingOpticalDepthKm('jupiter', 205000))
  assert.equal(giantRingOpticalDepthKm('jupiter', 80000), 0)
  assert.equal(giantRingOpticalDepthKm('jupiter', 240000), 0)

  // Uranus: narrow classical rings + eccentric epsilon ring (wider at apoapsis theta=0 than periapsis theta=pi)
  assert.ok(giantRingOpticalDepthKm('uranus', 47627) > 0.15)
  assert.ok(giantRingOpticalDepthKm('uranus', 51149, 0) > 0.4)
  assert.ok(giantRingOpticalDepthKm('uranus', 51195, 0) > giantRingOpticalDepthKm('uranus', 51195, Math.PI))
  assert.equal(giantRingOpticalDepthKm('uranus', 35000), 0)
  assert.equal(giantRingOpticalDepthKm('uranus', 55000), 0)

  // Neptune: Galle, Le Verrier, Lassell, Arago, and Adams ring with bright clumped arcs around theta ~0.56-0.76 rad
  assert.ok(giantRingOpticalDepthKm('neptune', 41900) > 0)
  assert.ok(giantRingOpticalDepthKm('neptune', 53200) > 0.03)
  const adamsArc = giantRingOpticalDepthKm('neptune', 62932, 0.76)
  const adamsQuiet = giantRingOpticalDepthKm('neptune', 62932, -2.0)
  assert.ok(adamsArc > adamsQuiet * 3.0, `Expected Adams ring arc (${adamsArc}) >> quiet azimuth (${adamsQuiet})`)

  // All 4 GiantPlanetRenderer proxies mount cleanly with expected ring bounds and shaders
  for (const id of ['jupiter', 'saturn', 'uranus', 'neptune']) {
    const body = new THREE.Mesh(new THREE.SphereGeometry(1), new THREE.MeshBasicMaterial())
    const giant = new GiantPlanetRenderer(id, body)
    assert.ok(giant.proxy.material.fragmentShader.includes('ringTau('))
    assert.ok(GIANT_RING_BOUNDS[id] > 2.0 && GIANT_RING_BOUNDS[id] < 3.5)
    giant.dispose()
    body.geometry.dispose()
    body.material.dispose()
  }
})

test('Earth night-lights WebP asset matches checksum and Earth shader integrates night city lights with cloud attenuation', () => {
  const meta = JSON.parse(readFileSync(new URL('../public/textures/earth-night-lights.json', import.meta.url), 'utf8'))
  const bytes = readFileSync(new URL(`../public/textures/${meta.file}`, import.meta.url))
  assert.equal(createHash('sha256').update(bytes).digest('hex'), meta.sha256)
  assert.equal(meta.width, 4096)
  assert.equal(meta.height, 2048)

  const mat = new THREE.MeshStandardMaterial()
  const state = surfaceState()
  const dummy = new THREE.DataTexture(new Uint8Array([0]), 1, 1, THREE.RedFormat)
  configureEarthSurfaceMaterial(mat, state, {
    global: { value: dummy }, globalReady: { value: 1 }, time: { value: 0 },
    night: { value: dummy }, nightReady: { value: 1 }, sunDir: { value: new THREE.Vector3(1, 0, 0) },
  }, 149_597_870_700, true)
  configureAtmosphericLighting(mat, {
    atmTransmittance: { value: dummy }, atmScattering: { value: dummy }, atmIrradiance: { value: dummy },
    atmSunDirection: { value: new THREE.Vector3(1, 0, 0) }, atmCameraKm: { value: new THREE.Vector3(0, 0, 12000) },
    atmViewForward: { value: new THREE.Vector3(0, 0, -1) }, atmDepthCoefficients: { value: new THREE.Vector2(1, 0) },
    atmViewToBody: { value: new THREE.Matrix3() }, atmEnabled: { value: 1 },
    atmEarthClouds: { value: dummy }, atmEarthCloudsReady: { value: 1 },
  }, true, earthAtmosphere)

  const shader = {
    uniforms: {},
    vertexShader: '#include <begin_vertex>\n#include <uv_vertex>\n',
    fragmentShader: '#include <clipping_planes_fragment>\n#include <map_fragment>\n#include <normal_fragment_maps>\n#include <lights_physical_fragment>\n#include <lights_fragment_begin>\n#include <lights_fragment_end>\n',
  }
  mat.onBeforeCompile(shader, {})
  assert.ok(shader.fragmentShader.includes('earthNightMap'))
  assert.ok(shader.fragmentShader.includes('earthCityLights'))
  assert.ok(shader.fragmentShader.includes('float closeFade=smoothstep(8000.0,22000.0,vEarthDistance);'))
  assert.ok(shader.fragmentShader.includes('float atmEarthCloudDensity('))
  assert.ok(shader.fragmentShader.includes('atmEarthCloudDensity(atmSurfacePoint, 1000.0)'))
  const declIdx = shader.fragmentShader.indexOf('vec3 atmSurfacePoint')
  const useIdx = shader.fragmentShader.indexOf('atmEarthCloudDensity(atmSurfacePoint, 1000.0)')
  assert.ok(declIdx >= 0 && useIdx > declIdx, 'atmSurfacePoint must be declared before atmEarthCloudDensity uses it')
  dummy.dispose()
  mat.dispose()
})

test('Io volcanic hotspot shader registers 18 Galileo/Juno centers and injects emissive lava lakes without extra samplers', () => {
  assert.equal(IO_HOTSPOTS.length, 18)
  const loki = IO_HOTSPOTS.find(h => h.name === 'Loki Patera')
  assert.ok(loki && Math.abs(loki.latDeg - 13.0) < 0.1 && Math.abs(loki.lonEastDeg - 51.2) < 0.2)
  for (const hs of IO_HOTSPOTS) {
    const [x, y, z] = latLonEastToUnit(hs.latDeg, hs.lonEastDeg)
    assert.ok(Math.abs(Math.hypot(x, y, z) - 1) < 1e-6)
  }

  const mat = new THREE.MeshStandardMaterial()
  const state = ioVolcanoState()
  configureIoVolcanoMaterial(mat, state)
  const shader = {
    uniforms: {},
    vertexShader: '',
    fragmentShader: '#include <lights_physical_fragment>\n',
  }
  mat.onBeforeCompile(shader, {})
  assert.ok(shader.fragmentShader.includes('ioVolcanicEmission(normalize(vMoonDir), diffuseColor.rgb)'))
  assert.ok(!shader.fragmentShader.includes('sampler2D'), 'Io volcano glow must not consume extra texture samplers')
  mat.dispose()
})

test('MoonPlumeRenderer builds Io umbrellas, Enceladus Tiger Stripe jets, and Triton geysers with distance culling', () => {
  assert.deepEqual([...plumeBodies], ['io', 'enceladus', 'triton'])
  assert.equal(isPlumeBody('io'), true)
  assert.equal(isPlumeBody('enceladus'), true)
  assert.equal(isPlumeBody('triton'), true)
  assert.equal(isPlumeBody('europa'), false)

  for (const id of plumeBodies) {
    const rAu = bodyInfo[id].radiusKm / AU_KM
    const body = new THREE.Mesh(new THREE.SphereGeometry(rAu), new THREE.MeshBasicMaterial())
    const renderer = new MoonPlumeRenderer(id, body)
    assert.equal(renderer.group.children.length, plumeSitesFor(id).length)
    assert.ok(renderer.group.children.length >= 5)

    const cam = new THREE.PerspectiveCamera(48, 1, rAu * 0.01, 100)
    const sun = new THREE.Vector3(5, 0, 0)

    // Active when viewing the moon closely
    cam.position.set(0, 0, rAu * 6)
    renderer.update(sun, cam, 12.5)
    assert.equal(renderer.active, true)

    // Automatically distance-culled when far away
    cam.position.set(0, 0, rAu * 200)
    renderer.update(sun, cam, 13.0)
    assert.equal(renderer.active, false)

    renderer.dispose()
    assert.equal(renderer.group.parent, null)
    body.geometry.dispose()
    body.material.dispose()
  }
})
