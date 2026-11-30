import assert from 'node:assert/strict'
import fs from 'node:fs'
import zlib from 'node:zlib'
import {
  AU_KM,
  EarthSatelliteCatalogIndex,
  SATELLITE_EPOCH_VALID_DAYS,
  eciKmToSceneOffsetAu,
  propagateSatellite,
  satelliteScenePosition,
} from '../src/spacecraft/earthSatellites.ts'
import { positionAt } from '../src/ephemeris.ts'

// 1. ECI -> scene J2000 ecliptic obliquity rotation preserves vector norm and tilts Earth pole by 23.43928°
{
  const poleEci = { x: 0, y: 0, z: 10000 }
  const poleScene = eciKmToSceneOffsetAu(poleEci)
  const normKm = Math.hypot(poleScene.x, poleScene.y, poleScene.z) * AU_KM
  assert.ok(Math.abs(normKm - 10000) < 1e-6, `Norm should be preserved, got ${normKm}`)
  const tiltDeg = Math.atan2(-poleScene.z, poleScene.y) * (180 / Math.PI)
  assert.ok(Math.abs(tiltDeg - 23.43928) < 1e-4, `Expected 23.43928° obliquity tilt, got ${tiltDeg}`)
}

// 2. Load baked CelesTrak OMM catalog and verify ISS, Hubble, GEO, and search/validity
{
  const gz = fs.readFileSync(new URL('../public/catalog/satellites.json.gz', import.meta.url))
  const payload = JSON.parse(zlib.gunzipSync(gz).toString('utf8'))
  assert.equal(payload.schema, 1)
  const index = new EarthSatelliteCatalogIndex(payload)
  assert.ok(index.size >= 500, `Expected >= 500 active satellites, got ${index.size}`)

  const iss = index.byId.get('sat:25544')
  assert.ok(iss, 'ISS (NORAD 25544) should exist in catalog')
  assert.equal(iss.category, 'station')
  assert.equal(iss.modelId, 'iss')
  assert.equal(iss.orbitRegime, 'LEO')

  const epochDate = new Date(iss.epochMs)
  const state = propagateSatellite(iss, epochDate)
  assert.ok(state, 'ISS propagation at epoch should succeed')
  assert.ok(state.altitudeKm > 350 && state.altitudeKm < 470, `ISS altitude out of range: ${state.altitudeKm}`)
  assert.ok(state.speedKmS > 7.2 && state.speedKmS < 8.0, `ISS speed out of range: ${state.speedKmS}`)
  assert.equal(state.inValidityWindow, true)

  // Heliocentric scene position equals Earth + offset
  const earth = positionAt('earth', epochDate)
  const fullPos = satelliteScenePosition(iss, epochDate)
  assert.ok(fullPos)
  const distFromEarthKm = Math.hypot(fullPos.x - earth.x, fullPos.y - earth.y, fullPos.z - earth.z) * AU_KM
  assert.ok(distFromEarthKm > 6700 && distFromEarthKm < 6900, `ISS radius from Earth center: ${distFromEarthKm}`)

  // Validity window guard far from epoch
  const farFuture = new Date(iss.epochMs + (SATELLITE_EPOCH_VALID_DAYS + 30) * 86_400_000)
  const farState = propagateSatellite(iss, farFuture)
  assert.ok(!farState || !farState.inValidityWindow, 'Date > 14 days from epoch should be flagged outside validity window')
  assert.equal(index.isDateNearEpoch(farFuture), false)

  // Search by name and NORAD ID
  const byName = index.search('ISS', 5)
  assert.ok(byName.some(s => s.noradId === 25544), 'Search by name should find ISS')
  const byHubble = index.search('hubble', 5)
  assert.ok(byHubble.some(s => s.noradId === 20580 && s.modelId === 'hubble'), 'Search by "hubble" should find Hubble')
  const byNorad = index.search('20580', 5)
  assert.ok(byNorad.some(s => s.noradId === 20580 && s.modelId === 'hubble'), 'Search by NORAD ID should find Hubble')

  // Verify a GEO satellite stays at ~35,786 km altitude
  const geos = index.byCategory.get('geo') ?? []
  assert.ok(geos.length > 50, 'Should have active GEO satellites')
  const geoState = propagateSatellite(geos[0], new Date(geos[0].epochMs))
  assert.ok(geoState && geoState.altitudeKm > 35000 && geoState.altitudeKm < 36600, `GEO altitude: ${geoState?.altitudeKm}`)

  // 3. Verify opt-in constellations catalog merges cleanly without duplicates
  const constGz = fs.readFileSync(new URL('../public/catalog/satellites-constellations.json.gz', import.meta.url))
  const constPayload = JSON.parse(zlib.gunzipSync(constGz).toString('utf8'))
  const beforeSize = index.size
  const added = index.mergePayload(constPayload)
  assert.ok(added > 500, `Expected > 500 opt-in constellation satellites, got ${added}`)
  assert.equal(index.size, beforeSize + added)
  assert.equal(index.constellationsLoaded, true)
  const oneweb = index.byCategory.get('oneweb') ?? []
  assert.ok(oneweb.length > 100, `Expected > 100 OneWeb satellites, got ${oneweb.length}`)
}

console.log('earthSatellites.test.mjs passed')
