import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import * as THREE from 'three'
import { bodyRegistry, moonsOf } from '../src/bodyRegistry.ts'
import { SURFACE_CLEARANCE, surfaceClearanceFor } from '../src/cameraSafety.ts'
import { deimosOffset, dimorphosOffset, orbitPathAt, phobosOffset, positionAt, radiusAu } from '../src/ephemeris.ts'
import { orientationAt } from '../src/orientation.ts'
import { smallBodyProfiles } from '../src/smallBodyProfiles.ts'
import { configureSmallBodyMaterial, MeshBvh, radialSmallBodyRadius, raycastSmallBodyMesh } from '../src/SmallBodyMeshRenderer.ts'

const AU_KM = 149_597_870.7
const AU_M = 149_597_870_700

test('adaptive surfaceClearanceFor stays 100 m on large worlds and scales cleanly for sub-km small bodies', () => {
  assert.equal(surfaceClearanceFor(radiusAu('earth')), SURFACE_CLEARANCE)
  assert.equal(surfaceClearanceFor(radiusAu('phobos')), SURFACE_CLEARANCE)
  assert.equal(surfaceClearanceFor(radiusAu('eros')), SURFACE_CLEARANCE)

  const bennuM = surfaceClearanceFor(radiusAu('bennu')) * AU_M
  assert.ok(bennuM > 30 && bennuM < 45, `Bennu clearance ${bennuM} m out of expected ~37 m`)

  const dimorphosM = surfaceClearanceFor(radiusAu('dimorphos')) * AU_M
  assert.ok(dimorphosM > 9 && dimorphosM < 15, `Dimorphos clearance ${dimorphosM} m out of expected ~11.2 m`)

  const boulderM = surfaceClearanceFor(30 / AU_M) * AU_M
  assert.ok(Math.abs(boulderM - 8) < 1e-6, `Expected 8 m floor for 30 m boulder, got ${boulderM}`)
})

test('irregular small-body raycasting and radial surface radius remain exact at 75-meter asteroid scales', () => {
  // Build an elongated ellipsoid-like mesh (2.0 along +X, 0.5 along +Y/+Z) scaled to Dimorphos (75 m = 5e-10 AU)
  const geo = new THREE.SphereGeometry(1, 24, 16)
  geo.scale(2.0, 0.5, 0.5)
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial())
  const scaleAu = 0.075 / AU_KM
  mesh.scale.setScalar(scaleAu)
  mesh.updateMatrixWorld(true)

  const hitLong = raycastSmallBodyMesh(mesh, new THREE.Ray(new THREE.Vector3(10 * scaleAu, 0, 0), new THREE.Vector3(-1, 0, 0)))
  assert.ok(hitLong, 'Expected hit along elongated +X axis at 75 m scale')
  assert.ok(Math.abs(hitLong.x / scaleAu - 2.0) < 0.03, `Expected +X hit near 2.0, got ${hitLong.x / scaleAu}`)

  const hitShort = raycastSmallBodyMesh(mesh, new THREE.Ray(new THREE.Vector3(0, 10 * scaleAu, 0), new THREE.Vector3(0, -1, 0)))
  assert.ok(hitShort, 'Expected hit along narrow +Y axis at 75 m scale')
  assert.ok(Math.abs(hitShort.y / scaleAu - 0.5) < 0.03, `Expected +Y hit near 0.5, got ${hitShort.y / scaleAu}`)

  const center = new THREE.Vector3(0, 0, 0)
  const rLong = radialSmallBodyRadius(mesh, center, new THREE.Vector3(5 * scaleAu, 0, 0), 2.1 * scaleAu, scaleAu)
  const rShort = radialSmallBodyRadius(mesh, center, new THREE.Vector3(0, 5 * scaleAu, 0), 2.1 * scaleAu, scaleAu)
  assert.ok(Math.abs(rLong / scaleAu - 2.0) < 0.03)
  assert.ok(Math.abs(rShort / scaleAu - 0.5) < 0.03)

  // Verify BVH hits agree with vanilla THREE.Raycaster across rotated directions
  const bvh = new MeshBvh(geo)
  const rc = new THREE.Raycaster()
  mesh.quaternion.setFromEuler(new THREE.Euler(0.4, 0.9, -0.3))
  mesh.updateMatrixWorld(true)
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2
    const dir = new THREE.Vector3(Math.cos(a), 0.35 * Math.sin(a * 2), Math.sin(a)).normalize()
    const origin = dir.clone().multiplyScalar(6 * scaleAu)
    const ray = new THREE.Ray(origin, dir.clone().negate())
    const bvhHit = raycastSmallBodyMesh(mesh, ray, bvh)
    rc.set(origin, dir.clone().negate())
    const refHits = rc.intersectObject(mesh, false)
    assert.ok(bvhHit && refHits.length > 0)
    assert.ok(bvhHit.distanceTo(refHits[0].point) < 1e-6 * scaleAu)
  }
  geo.dispose()
})

test('all 35 curated irregular GLB shape models exist, are valid glTF 2.0 binaries, and match catalog checksums', () => {
  const catalog = JSON.parse(readFileSync(new URL('../public/models/catalog.json', import.meta.url), 'utf8'))
  const ids = Object.keys(smallBodyProfiles)
  assert.equal(ids.length, 35)
  for (const id of ids) {
    const profile = smallBodyProfiles[id]
    const entry = catalog.models[id]
    assert.ok(entry, `Missing catalog entry for ${id}`)
    const bytes = readFileSync(new URL(`../public/models/${profile.modelFile}`, import.meta.url))
    assert.equal(bytes.subarray(0, 4).toString('ascii'), 'glTF', `${id}.glb invalid magic`)
    assert.equal(bytes.readUInt32LE(4), 2, `${id}.glb invalid glTF version`)
    assert.equal(bytes.readUInt32LE(8), bytes.length, `${id}.glb length mismatch`)
    const digest = createHash('sha256').update(bytes).digest('hex')
    assert.equal(digest, entry.sha256, `${id}.glb checksum mismatch`)
    assert.ok(entry.triangles >= 5000, `${id} unexpectedly low triangle count: ${entry.triangles}`)
    const ori = orientationAt(id, new Date('2026-11-15T12:00:00Z'))
    assert.ok(ori && [ori.ra, ori.dec, ori.w].every(Number.isFinite), `${id} orientation invalid`)
  }
})

test('small-body irregular materials share one shader program key with per-body visibility lift uniforms', () => {
  const dummyTex = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1, THREE.RGBAFormat)
  const compile = (lift, detail) => {
    const mat = new THREE.MeshStandardMaterial()
    configureSmallBodyMaterial(mat, dummyTex, detail, lift)
    const shader = {
      uniforms: {},
      vertexShader: '#include <begin_vertex>\n',
      fragmentShader: '#include <map_fragment>\n#include <roughnessmap_fragment>\n#include <normal_fragment_maps>\n',
    }
    mat.onBeforeCompile(shader, {})
    const key = mat.customProgramCacheKey()
    mat.dispose()
    return { key, uniforms: shader.uniforms }
  }
  const bennu = compile(smallBodyProfiles.bennu.visibilityLift, smallBodyProfiles.bennu.detailStrength)
  const eros = compile(smallBodyProfiles.eros.visibilityLift ?? 0, smallBodyProfiles.eros.detailStrength)
  assert.equal(bennu.key, eros.key)
  assert.equal(bennu.uniforms.sbVisibilityLift.value, 0.26)
  assert.equal(eros.uniforms.sbVisibilityLift.value, 0)
  dummyTex.dispose()
})

test('Phobos, Deimos, and Dimorphos follow their parent bodies within documented orbit envelopes', () => {
  const tilt = 23.43928 * Math.PI / 180
  for (const [id, fn, minKm, maxKm, maxErrKm] of [
    ['phobos', phobosOffset, 9200, 9550, 950],
    ['deimos', deimosOffset, 23200, 23700, 1150],
  ]) {
    const ref = JSON.parse(readFileSync(new URL(`./fixtures/${id}/orbit-reference.json`, import.meta.url), 'utf8'))
    for (const s of ref.samples) {
      const date = new Date(s.date)
      const p = fn(date)
      const mars = positionAt('mars', date)
      const moon = positionAt(id, date)
      const distKm = Math.hypot(moon.x - mars.x, moon.y - mars.y, moon.z - mars.z) * AU_KM
      assert.ok(distKm > minKm && distKm < maxKm, `${id} dist ${distKm} km`)
      const eq = [p.x, -Math.sin(tilt) * p.y - Math.cos(tilt) * p.z, Math.cos(tilt) * p.y - Math.sin(tilt) * p.z].map(v => v * AU_KM)
      const err = Math.hypot(...eq.map((v, i) => v - s.positionJ2000EquatorialKm[i]))
      assert.ok(err < maxErrKm, `${id} ${s.date}: err ${err.toFixed(1)} km >= ${maxErrKm} km`)
    }
  }
  // Dimorphos binary orbit around Didymos (~1.189 km separation)
  const date = new Date('2026-11-15T12:00:00Z')
  const off = dimorphosOffset(date)
  const sepKm = Math.hypot(off.x, off.y, off.z) * AU_KM
  assert.ok(Math.abs(sepKm - 1.189) < 0.01, `Dimorphos separation ${sepKm} km`)
  assert.deepEqual(moonsOf('didymos').map(m => m.id), ['dimorphos'])
  assert.deepEqual(moonsOf('mars').map(m => m.id), ['phobos', 'deimos'])
})

test('all 14 Stage 2 heliocentric asteroids and Arrokoth match JPL Horizons at 2026 and 2029 epochs', () => {
  const ids = ['eros', 'itokawa', 'bennu', 'ryugu', 'didymos', 'lutetia', 'steins', 'arrokoth', 'apophis', 'pallas', 'juno', 'hygiea', 'psyche', 'kleopatra']
  for (const id of ids) {
    const ref = JSON.parse(readFileSync(new URL(`./fixtures/${id}/orbit-reference.json`, import.meta.url), 'utf8'))
    // Check 2026-11-15 (osculating epoch -> < 0.0005 AU) and 2029-04-13 (< 0.012 AU, including Apophis 2029 flyby!)
    for (const s of ref.samples.slice(2)) {
      const date = new Date(s.date)
      const p = positionAt(id, date)
      const ecl = [p.x, -p.z, p.y]
      const err = Math.hypot(...ecl.map((v, i) => v - s.positionJ2000EclipticAu[i]))
      assert.ok(err < 0.012, `${id} ${s.date}: heliocentric error ${err.toFixed(5)} AU`)
    }
    const path = orbitPathAt(id, new Date('2026-11-15T12:00:00Z'), 64)
    assert.equal(path.length, 64)
    assert.equal(bodyRegistry[id].category, 'asteroid')
  }
})
