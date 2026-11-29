import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import * as THREE from 'three'
import { bodyRegistry } from '../src/bodyRegistry.ts'
import { CometActivityRenderer, cometProfiles, computeCometActivity, isActiveComet } from '../src/CometActivityRenderer.ts'
import {
  heliocentricVelocityAt,
  isHyperbolicBody,
  orbitPathAt,
  positionAt,
  radiusAu,
  solveHyperbolicKepler,
} from '../src/ephemeris.ts'

test('hyperbolic Kepler solver converges to < 1e-11 across interstellar eccentricities', () => {
  for (const e of [1.05, 1.20113, 3.35648, 6.12347, 10.0]) {
    for (const mh of [-40, -5, -0.5, 0, 0.5, 5, 40]) {
      const H = solveHyperbolicKepler(mh, e)
      const residual = Math.abs(e * Math.sinh(H) - H - mh)
      assert.ok(residual < 1e-11, `e=${e}, mh=${mh}, residual=${residual}`)
    }
  }
})

test('interstellar visitors 1I/Oumuamua, 2I/Borisov, and 3I/ATLAS follow open hyperbolic JPL Horizons trajectories', () => {
  for (const [id, expectedQ, maxErrAu] of [
    ['oumuamua', 0.2559, 0.015],
    ['borisov', 2.0065, 0.015],
    ['atlas3i', 1.3520, 0.015],
  ]) {
    assert.equal(isHyperbolicBody(id), true, `${id} should be hyperbolic`)
    assert.equal(bodyRegistry[id].category, 'comet')
    const ref = JSON.parse(readFileSync(new URL(`./fixtures/${id}/orbit-reference.json`, import.meta.url), 'utf8'))
    assert.ok(ref.samples.length >= 2)
    // Check perihelion / encounter reference samples against Horizons
    for (const s of ref.samples.slice(0, 2)) {
      const p = positionAt(id, new Date(s.date))
      const ecl = [p.x, -p.z, p.y]
      const err = Math.hypot(...ecl.map((v, i) => v - s.positionJ2000EclipticAu[i]))
      assert.ok(err < maxErrAu, `${id} ${s.date}: hyperbolic error ${err.toFixed(5)} AU >= ${maxErrAu} AU`)
    }
    // Open hyperbolic arc: endpoints must be far apart (> 30 AU), minimum distance matches perihelion q
    const arc = orbitPathAt(id, new Date(ref.samples[0].date), 121)
    assert.equal(arc.length, 121)
    const endDist = Math.hypot(arc[0].x - arc[120].x, arc[0].y - arc[120].y, arc[0].z - arc[120].z)
    assert.ok(endDist > 30, `${id} hyperbolic arc must be open, endpoint separation ${endDist.toFixed(2)} AU`)
    const mid = arc[60]
    const periR = Math.hypot(mid.x, mid.y, mid.z)
    assert.ok(Math.abs(periR - expectedQ) < 0.01, `${id} perihelion ${periR.toFixed(4)} AU != ${expectedQ}`)
  }
})

test('periodic comets match JPL Horizons near their osculating apparitions', () => {
  for (const [id, sampleIdx, maxErrAu] of [
    ['churyumov', 0, 0.015],
    ['tempel1', 1, 0.015],
    ['hartley2', 1, 0.06],
    ['wild2', 1, 0.015],
    ['borrelly', 1, 0.015],
    ['halley', 0, 0.05],
    ['encke', 0, 0.025],
    ['sw1', 0, 0.05],
  ]) {
    assert.equal(isHyperbolicBody(id), false)
    const ref = JSON.parse(readFileSync(new URL(`./fixtures/${id}/orbit-reference.json`, import.meta.url), 'utf8'))
    const s = ref.samples[sampleIdx]
    const p = positionAt(id, new Date(s.date))
    const ecl = [p.x, -p.z, p.y]
    const err = Math.hypot(...ecl.map((v, i) => v - s.positionJ2000EclipticAu[i]))
    assert.ok(err < maxErrAu, `${id} ${s.date}: orbit error ${err.toFixed(5)} AU >= ${maxErrAu} AU`)
    const v = heliocentricVelocityAt(id, new Date(s.date))
    const speedKmS = Math.hypot(v.x, v.y, v.z) * 149_597_870.7 / 86400
    assert.ok(speedKmS > 5 && speedKmS < 90, `${id} speed ${speedKmS.toFixed(1)} km/s out of physical range`)
  }
})

test('CometActivityRenderer activates inside sublimation radius, culls when dormant, and keeps Oumuamua inactive', () => {
  assert.equal(isActiveComet('oumuamua'), false)
  assert.equal(isActiveComet('halley'), true)
  assert.equal(isActiveComet('borisov'), true)
  assert.equal(isActiveComet('atlas3i'), true)
  assert.equal(isActiveComet('churyumov'), true)

  const halleyProf = cometProfiles.halley
  assert.equal(computeCometActivity(15.0, halleyProf).strength, 0)
  const peri = computeCometActivity(0.58, halleyProf)
  assert.ok(peri.strength > 0.7 && peri.ionTailLengthAu > 0.25 && peri.dustTailLengthAu > 0.15)
  assert.equal(computeCometActivity(0.3, cometProfiles.oumuamua).strength, 0)

  const renderer = new CometActivityRenderer(halleyProf, radiusAu('halley'))
  const cam = new THREE.PerspectiveCamera(48, 1, 1e-9, 200)
  cam.position.set(0, 0, 1)
  // Dormant at 20 AU -> invisible
  renderer.update(new THREE.Vector3(20, 0, 0), new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 0.01), cam)
  assert.equal(renderer.group.visible, false)
  // Active at 0.8 AU -> visible
  renderer.update(new THREE.Vector3(0.8, 0, 0), new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 0.025), cam)
  assert.equal(renderer.group.visible, true)
  renderer.dispose()
})
