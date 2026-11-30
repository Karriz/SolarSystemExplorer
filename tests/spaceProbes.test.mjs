import assert from 'node:assert/strict'
import fs from 'node:fs'
import zlib from 'node:zlib'
import * as THREE from 'three'
import {
  SpaceProbeCatalogIndex,
  evaluateProbe,
  interpolateProbeOffset,
} from '../src/spacecraft/spaceProbes.ts'
import { orientQuaternionAlongVelocity } from '../src/spacecraft/ProbeLayer.ts'

const gz = fs.readFileSync(new URL('../public/catalog/probes.json.gz', import.meta.url))
const payload = JSON.parse(zlib.gunzipSync(gz).toString('utf8'))
assert.equal(payload.schema, 1)

const index = new SpaceProbeCatalogIndex(payload)
assert.ok(index.size >= 25, `Expected >= 25 active space probes, got ${index.size}`)

const now = new Date('2026-11-30T12:00:00Z')

// 1. Voyager 1: > 165 AU from Sun, ~23+ hours one-way light time
{
  const v1 = index.byId.get('probe:-31')
  assert.ok(v1 && v1.modelId === 'voyager')
  const st = evaluateProbe(v1, now)
  assert.ok(st, 'Voyager 1 should be in span on 2026-11-30')
  assert.ok(st.sunDistanceAu > 165 && st.sunDistanceAu < 180, `Voyager 1 sun distance: ${st.sunDistanceAu} AU`)
  assert.ok(st.oneWayLightSec > 22 * 3600 && st.oneWayLightSec < 26 * 3600, `Voyager 1 light time: ${st.oneWayLightSec} s`)
  assert.ok(st.speedKmS > 15 && st.speedKmS < 18, `Voyager 1 speed: ${st.speedKmS} km/s`)
}

// 2. JWST: Earth-centered around L2 (~1.1M - 1.9M km from Earth)
{
  const jwst = index.byId.get('probe:-170')
  assert.ok(jwst && jwst.centerBody === 'earth' && jwst.modelId === 'jwst')
  const st = evaluateProbe(jwst, now)
  assert.ok(st, 'JWST should be in span on 2026-11-30')
  assert.ok(st.centerDistanceKm > 1_000_000 && st.centerDistanceKm < 2_000_000, `JWST Earth dist: ${st.centerDistanceKm} km`)
}

// 3. MRO: Mars-centered low polar orbit (~3,500 - 4,200 km from Mars center)
{
  const mro = index.byId.get('probe:-74')
  assert.ok(mro && mro.centerBody === 'mars' && mro.modelId === 'mro')
  const st = evaluateProbe(mro, now)
  assert.ok(st, 'MRO should be in span on 2026-11-30')
  assert.ok(st.centerDistanceKm > 3500 && st.centerDistanceKm < 4200, `MRO Mars center dist: ${st.centerDistanceKm} km`)
}

// 4. Hermite interpolation held-out midpoint accuracy check (Europa Clipper)
{
  const clipper = index.byId.get('probe:-159')
  assert.ok(clipper)
  const midIdx = Math.floor(clipper.samples.length / 2)
  const heldOut = clipper.samples[midIdx]
  const reduced = {
    ...clipper,
    samples: [...clipper.samples.slice(0, midIdx), ...clipper.samples.slice(midIdx + 1)],
  }
  const interp = interpolateProbeOffset(reduced, heldOut[0])
  assert.ok(interp)
  const errAu = Math.hypot(
    interp.offsetAu.x - heldOut[1],
    interp.offsetAu.y - heldOut[2],
    interp.offsetAu.z - heldOut[3],
  )
  assert.ok(errAu < 1e-4, `Hermite midpoint error too high: ${errAu} AU`)
}

// 5. Out-of-span dates return null
{
  const jwst = index.byId.get('probe:-170')
  assert.equal(evaluateProbe(jwst, new Date('2010-01-01T00:00:00Z')), null)
}

// 6. Search by name and SPK-ID (including international missions)
{
  assert.ok(index.search('voyager', 5).length >= 2)
  assert.ok(index.search('jwst', 5).some(p => p.spkid === -170))
  assert.ok(index.search('-159', 5).some(p => p.name === 'Europa Clipper'))
  assert.ok(index.search('bepicolombo', 5).some(p => p.spkid === -121))
  assert.ok(index.search('aditya', 5).some(p => p.spkid === -156))
  assert.ok(index.search('danuri', 5).some(p => p.spkid === -155))
}

// 7. Verify all 15 NASA GLB models exist and are valid glTF 2.0 binaries
{
  const manifest = JSON.parse(fs.readFileSync(new URL('../public/models/spacecraft/manifest.json', import.meta.url), 'utf8'))
  assert.ok(Object.keys(manifest).length >= 15)
  for (const [id, info] of Object.entries(manifest)) {
    const buf = fs.readFileSync(new URL(`../public/models/spacecraft/${info.file}`, import.meta.url))
    assert.equal(buf.readUInt32LE(0), 0x46546C67, `${id} invalid GLB magic`)
    assert.equal(buf.readUInt32LE(4), 2, `${id} invalid glTF version`)
  }
}

// 8. Probe orientation stays a rigid right-handed rotation (no shear/skew) across Juno's full orbit
{
  const juno = index.byId.get('probe:-61')
  assert.ok(juno && juno.modelId === 'juno', 'Juno should be present in probe catalog')
  const q = new THREE.Quaternion()
  const mat = new THREE.Matrix4()
  const pos = new THREE.Vector3()
  const scale = new THREE.Vector3(1, 1, 1)
  const forward = new THREE.Vector3()
  const velDir = new THREE.Vector3()
  const xAxis = new THREE.Vector3()
  const yAxis = new THREE.Vector3()
  const zAxis = new THREE.Vector3()

  // Test both Juno's real trajectory samples and degenerate polar velocity vectors
  const testVelocities = [
    ...juno.samples.map(s => ({ x: s[4], y: s[5], z: s[6] })),
    { x: 0, y: 1, z: 0 },
    { x: 0, y: -1, z: 0 },
  ]
  for (const v of testVelocities) {
    assert.equal(orientQuaternionAlongVelocity(v, q), true)
    assert.ok(Math.abs(q.length() - 1) < 1e-6, `Quaternion not unit length: ${q.length()}`)
    mat.compose(pos, q, scale)
    assert.ok(Math.abs(mat.determinant() - 1) < 1e-6, `Non-rigid transform det=${mat.determinant()}`)
    mat.extractBasis(xAxis, yAxis, zAxis)
    assert.ok(Math.abs(xAxis.length() - 1) < 1e-6 && Math.abs(yAxis.length() - 1) < 1e-6 && Math.abs(zAxis.length() - 1) < 1e-6)
    assert.ok(Math.abs(xAxis.dot(yAxis)) < 1e-6 && Math.abs(yAxis.dot(zAxis)) < 1e-6 && Math.abs(xAxis.dot(zAxis)) < 1e-6)
    velDir.set(v.x, v.y, v.z).normalize()
    forward.set(0, 0, 1).applyQuaternion(q)
    assert.ok(forward.dot(velDir) > 0.999999, `Forward axis misaligned with velocity: dot=${forward.dot(velDir)}`)
  }
}

console.log('spaceProbes.test.mjs passed')
