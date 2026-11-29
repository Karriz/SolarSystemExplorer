import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { test } from 'node:test'
import { bodyRegistry, moonsOf, satelliteParents } from '../src/bodyRegistry.ts'
import { positionAt } from '../src/ephemeris.ts'
import {
  catalogBodyOrbitPoints,
  catalogBodyPosition,
  catalogSpinState,
  MINOR_MOON_COUNTS,
  MinorMoonCatalogIndex,
} from '../src/SmallBodyCatalog.ts'
import { smallBodyProfiles } from '../src/smallBodyProfiles.ts'

const AU_KM = 149_597_870.7
const DEG = Math.PI / 180
const TILT = 23.43928 * DEG

function icrfKmToSceneKm(v) {
  return [
    v[0],
    -Math.sin(TILT) * v[1] + Math.cos(TILT) * v[2],
    -Math.cos(TILT) * v[1] - Math.sin(TILT) * v[2],
  ]
}

test('all 7 curated irregular moons register under their parents, verify Phoebe albedo mosaic, and match JPL Horizons envelopes', () => {
  const expectedParents = {
    amalthea: 'jupiter',
    thebe: 'jupiter',
    janus: 'saturn',
    epimetheus: 'saturn',
    hyperion: 'saturn',
    phoebe: 'saturn',
    proteus: 'neptune',
  }
  const catalog = JSON.parse(readFileSync(new URL('../public/models/catalog.json', import.meta.url), 'utf8'))
  const phoebeTex = readFileSync(new URL('../public/textures/phoebe-albedo.webp', import.meta.url))
  assert.equal(createHash('sha256').update(phoebeTex).digest('hex'), catalog.phoebeAlbedo.sha256)
  assert.equal(smallBodyProfiles.phoebe.albedoTexture, 'phoebe-albedo.webp')

  for (const [id, parent] of Object.entries(expectedParents)) {
    assert.equal(satelliteParents[id], parent)
    assert.equal(bodyRegistry[id].prominent, true)
    assert.ok(moonsOf(parent).some(m => m.id === id), `Expected ${id} in moonsOf(${parent})`)
  }

  const fixture = JSON.parse(readFileSync(new URL('./fixtures/irregular-moons-horizons.json', import.meta.url), 'utf8'))
  // Envelopes relative to semimajor axis (Janus/Epimetheus swap tracks every 4 yr so verify at 2026 anchor)
  const envelopes = {
    amalthea: { epochs: ['1990-01-01T12:00:00Z', '2000-01-01T12:00:00Z', '2026-11-15T12:00:00Z', '2040-01-01T12:00:00Z'], maxKm: 4000 },
    thebe: { epochs: ['1990-01-01T12:00:00Z', '2000-01-01T12:00:00Z', '2026-11-15T12:00:00Z', '2040-01-01T12:00:00Z'], maxKm: 12000 },
    phoebe: { epochs: ['1990-01-01T12:00:00Z', '2000-01-01T12:00:00Z', '2026-11-15T12:00:00Z', '2040-01-01T12:00:00Z'], maxKm: 550000 },
    hyperion: { epochs: ['2000-01-01T12:00:00Z', '2026-11-15T12:00:00Z'], maxKm: 360000 },
    janus: { epochs: ['2026-11-15T12:00:00Z'], maxKm: 6000 },
    epimetheus: { epochs: ['2026-11-15T12:00:00Z'], maxKm: 6000 },
    proteus: { epochs: ['1990-01-01T12:00:00Z', '2000-01-01T12:00:00Z', '2026-11-15T12:00:00Z', '2040-01-01T12:00:00Z'], maxKm: 500 },
  }

  for (const [id, spec] of Object.entries(envelopes)) {
    const parent = expectedParents[id]
    for (const iso of spec.epochs) {
      const date = new Date(iso)
      const pMoon = positionAt(id, date)
      const pParent = positionAt(parent, date)
      const relKm = [(pMoon.x - pParent.x) * AU_KM, (pMoon.y - pParent.y) * AU_KM, (pMoon.z - pParent.z) * AU_KM]
      const refKm = icrfKmToSceneKm(fixture.moons[id].vectorsKm[iso])
      const errKm = Math.hypot(relKm[0] - refKm[0], relKm[1] - refKm[1], relKm[2] - refKm[2])
      assert.ok(errKm < spec.maxKm, `${id} @ ${iso}: error ${errKm.toFixed(0)} km exceeded ${spec.maxKm} km`)
    }
  }
})

test('searchable minor moons catalog verifies JPL counts, avoids curated duplicates, and evaluates planetocentric orbits', () => {
  const gzBytes = readFileSync(new URL('../public/catalog/minor-moons.json.gz', import.meta.url))
  assert.ok(gzBytes.length < 40_000, `Minor moons gzip unexpectedly large: ${gzBytes.length}`)
  const payload = JSON.parse(gunzipSync(gzBytes).toString('utf8'))
  const index = new MinorMoonCatalogIndex(payload.rows)
  assert.equal(index.size, 432)

  // Parent counts match UI Show All counts exactly
  for (const [parent, expectedCount] of Object.entries(MINOR_MOON_COUNTS)) {
    assert.equal(index.byParent(parent).length, expectedCount, `Count mismatch for ${parent}`)
  }

  // No curated moons duplicated in the minor moons catalog
  for (const curated of ['Amalthea', 'Thebe', 'Phoebe', 'Hyperion', 'Janus', 'Epimetheus', 'Proteus', 'Io', 'Titan', 'Triton', 'Charon']) {
    const exact = index.search(curated, 5).filter(m => m.label.toLowerCase() === curated.toLowerCase())
    assert.equal(exact.length, 0, `Curated moon ${curated} must not appear in minor-moons catalog`)
  }

  // Famous minor moons searchable & produce valid planetocentric positions and orbits
  const date = new Date('2026-11-15T12:00:00Z')
  const probes = [
    ['Himalia', 'jupiter', 9_000_000, 14_000_000],
    ['Metis', 'jupiter', 120_000, 136_000],
    ['Adrastea', 'jupiter', 122_000, 136_000],
    ['Prometheus', 'saturn', 135_000, 144_000],
    ['Pan', 'saturn', 130_000, 138_000],
    ['Puck', 'uranus', 80_000, 92_000],
    ['Nereid', 'neptune', 1_200_000, 10_000_000],
    ['Nix', 'pluto', 45_000, 52_000],
    ['Hydra', 'pluto', 60_000, 70_000],
  ]
  for (const [name, parent, minKm, maxKm] of probes) {
    const hits = index.search(name, 5)
    assert.ok(hits.length > 0 && hits[0].label === name, `Missed minor moon ${name}`)
    const moon = hits[0]
    assert.equal(moon.parentId, parent)
    assert.equal(moon.isMinorMoon, true)

    const pos = catalogBodyPosition(moon, date)
    const pParent = positionAt(parent, date)
    const distKm = Math.hypot(pos.x - pParent.x, pos.y - pParent.y, pos.z - pParent.z) * AU_KM
    assert.ok(distKm >= minKm && distKm <= maxKm, `${name} distance ${distKm.toFixed(0)} km outside [${minKm}, ${maxKm}]`)

    const orbit = catalogBodyOrbitPoints(moon, date)
    assert.equal(orbit.parentId, parent)
    assert.equal(orbit.points.length, 160)
    const spin = catalogSpinState(moon)
    assert.ok([spin.ra, spin.dec, spin.rateDegPerDay].every(Number.isFinite))
  }

  // Provisional designation search tolerant of slashes/spaces
  const prov = index.search('S/2021 J 8', 3)
  assert.ok(prov.length > 0 && prov[0].label === 'S/2021 J 8')
  const provCompact = index.search('s2021j8', 3)
  assert.ok(provCompact.length > 0 && provCompact[0].label === 'S/2021 J 8')
})
