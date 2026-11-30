import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import {
  heliocentricOrbitPoint,
  heliocentricOrbitRange,
  parentOf,
  positionAt,
  satelliteOffsetAt,
  satellitePeriods,
} from '../src/ephemeris.ts'
import { computeOrbitScope, denseOrbitOffsets, isOrbitInScope, isProbeInOrbitScope, OrbitLine } from '../src/orbitLines.ts'

const DAY_MS = 86_400_000

test('denseOrbitOffsets anchors on 0 and refines geometrically around the body', () => {
  const closed = denseOrbitOffsets(-Math.PI, Math.PI, 256, true)
  const zeroIdx = closed.indexOf(0)
  assert.ok(zeroIdx > 0 && zeroIdx < closed.length - 1, '0 offset should sit inside the sorted loop')
  assert.ok(Math.abs(closed[zeroIdx - 1]) <= 2e-8 && Math.abs(closed[zeroIdx + 1]) <= 2e-8, 'neighbors of 0 should be ultra-close')
  for (let i = 1; i < closed.length; i++) {
    assert.ok(closed[i] > closed[i - 1], 'offsets must be strictly increasing')
  }
  assert.ok(closed[closed.length - 1] - closed[0] < 2 * Math.PI - 1e-4, 'closed loop must not duplicate +-pi')

  const open = denseOrbitOffsets(-1.2, 2.4, 256, false)
  assert.ok(open.includes(0))
  assert.ok(Math.abs(open[0] - (-1.2)) < 0.05)
  assert.ok(Math.abs(open[open.length - 1] - 2.4) < 0.05)
})

test('OrbitLine lands its anchor vertex exactly on the focused body in float32 for planets, outer worlds, moons, and hyperbolic comets', () => {
  const date = new Date('2026-11-30T12:00:00Z')
  const mat = new THREE.LineBasicMaterial()

  for (const id of ['earth', 'neptune', 'pluto', 'atlas3i']) {
    const range = heliocentricOrbitRange(id, date)
    const orbit = new OrbitLine({
      point: (d, offset) => heliocentricOrbitPoint(id, d, offset),
      range: d => heliocentricOrbitRange(id, d),
      samples: 256,
    }, mat, range.closed)
    orbit.build(date)

    const bodyPos = positionAt(id, date)
    const origin = new THREE.Vector3(bodyPos.x, bodyPos.y, bodyPos.z)
    orbit.place(null, origin)

    assert.equal(orbit.line.position.length(), 0, `${id} orbit line should be centered at origin when focused`)

    const pos = orbit.line.geometry.getAttribute('position')
    let minDist = Infinity
    for (let i = 0; i < pos.count; i++) {
      const d = Math.hypot(pos.getX(i), pos.getY(i), pos.getZ(i))
      if (d < minDist) minDist = d
    }
    assert.equal(minDist, 0, `${id} orbit geometry must have an exact (0,0,0) vertex at the body`)
    orbit.dispose()
  }

  // Test a distant outer-planet moon (Enceladus around Saturn at ~9.5 AU)
  const satId = 'enceladus'
  const periodMs = satellitePeriods[satId] * DAY_MS
  const moonOrbit = new OrbitLine({
    point: (d, offset) => satelliteOffsetAt(satId, offset === 0 ? d : new Date(d.getTime() + offset / (2 * Math.PI) * periodMs)),
    range: () => ({ closed: true, lo: -Math.PI, hi: Math.PI }),
    samples: 160,
  }, mat, true)
  moonOrbit.build(date)

  const parentPos = positionAt(parentOf(satId), date)
  const moonPos = positionAt(satId, date)
  moonOrbit.place(new THREE.Vector3(parentPos.x, parentPos.y, parentPos.z), new THREE.Vector3(moonPos.x, moonPos.y, moonPos.z))
  assert.ok(moonOrbit.line.position.length() < 1e-14, 'Enceladus orbit line should align to sub-millimeter precision')
  moonOrbit.dispose()
  mat.dispose()
})

test('orbit scope restricts tracks to viewed body locally and reveals wider system when zoomed far out', () => {
  // Close to Earth: Earth + Moon orbits show, Mars/Jupiter/heliocentric probes hide.
  const earthClose = computeOrbitScope({
    selectedBody: 'earth',
    selectedParent: null,
    selectedBodyRadiusAu: 4.26e-5,
    camDistAu: 0.002,
    focusedCraftOrCatalog: false,
  })
  assert.equal(earthClose.farZoom, false)
  assert.equal(isOrbitInScope('earth', undefined, earthClose), true)
  assert.equal(isOrbitInScope('moon', 'earth', earthClose), true)
  assert.equal(isOrbitInScope('mars', undefined, earthClose), false)
  assert.equal(isOrbitInScope('io', 'jupiter', earthClose), false)
  assert.equal(isProbeInOrbitScope('earth', false, false, earthClose), true)
  assert.equal(isProbeInOrbitScope('sun', false, false, earthClose), false)
  assert.equal(isProbeInOrbitScope('mars', false, false, earthClose), false)

  // Zoomed very far out from Earth (>= 0.35 AU): wider Solar System orbits & probes appear.
  const earthFar = computeOrbitScope({
    selectedBody: 'earth',
    selectedParent: null,
    selectedBodyRadiusAu: 4.26e-5,
    camDistAu: 0.6,
    focusedCraftOrCatalog: false,
  })
  assert.equal(earthFar.farZoom, true)
  assert.equal(isOrbitInScope('mars', undefined, earthFar), true)
  assert.equal(isProbeInOrbitScope('sun', false, false, earthFar), true)

  // Viewing Europa: close-up shows only Europa; mid-zoom reveals Jupiter's system; far zoom reveals Solar System.
  const europaR = 1.04e-5
  const europaClose = computeOrbitScope({
    selectedBody: 'europa',
    selectedParent: 'jupiter',
    selectedBodyRadiusAu: europaR,
    camDistAu: europaR * 5,
    focusedCraftOrCatalog: false,
  })
  assert.equal(isOrbitInScope('europa', 'jupiter', europaClose), true)
  assert.equal(isOrbitInScope('io', 'jupiter', europaClose), false)
  assert.equal(isProbeInOrbitScope('jupiter', false, false, europaClose), false)

  const europaSystem = computeOrbitScope({
    selectedBody: 'europa',
    selectedParent: 'jupiter',
    selectedBodyRadiusAu: europaR,
    camDistAu: europaR * 40,
    focusedCraftOrCatalog: false,
  })
  assert.equal(isOrbitInScope('io', 'jupiter', europaSystem), true)
  assert.equal(isProbeInOrbitScope('jupiter', false, false, europaSystem), true)
  assert.equal(isOrbitInScope('saturn', undefined, europaSystem), false)

  // Focused heliocentric probe (e.g. Voyager) close up: only the selected probe shows, not planet tracks.
  const probeClose = computeOrbitScope({
    selectedBody: 'sun',
    selectedParent: null,
    selectedBodyRadiusAu: 0.00465,
    camDistAu: 0.0001,
    focusedCraftOrCatalog: true,
    craftCenterBody: 'sun',
  })
  assert.equal(isOrbitInScope('earth', undefined, probeClose), false)
  assert.equal(isProbeInOrbitScope('sun', true, false, probeClose), true)
  assert.equal(isProbeInOrbitScope('sun', false, false, probeClose), false)

  // Solar System overview on Sun: all orbits & probes show.
  const overview = computeOrbitScope({
    selectedBody: 'sun',
    selectedParent: null,
    selectedBodyRadiusAu: 0.00465,
    camDistAu: 20,
    focusedCraftOrCatalog: false,
  })
  assert.equal(overview.farZoom, true)
  assert.equal(isOrbitInScope('neptune', undefined, overview), true)
  assert.equal(isProbeInOrbitScope('sun', false, false, overview), true)
})
