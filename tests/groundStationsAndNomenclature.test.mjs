import test from 'node:test'
import assert from 'node:assert/strict'
import { computeSatelliteFootprint } from '../src/spacecraft/SatelliteLayer.ts'
import { GROUND_STATIONS, searchGroundStations } from '../src/spacecraft/groundStations.ts'
import {
  PLANETARY_FEATURES,
  featuresForBody,
  searchPlanetaryFeatures,
} from '../src/planetaryNomenclature.ts'
import { bodyRegistry } from '../src/bodyRegistry.ts'

test('computeSatelliteFootprint matches spherical horizon geometry for ISS and GEO', () => {
  // ISS (~420 km): geometric horizon ground radius ~2,260 km
  const iss = computeSatelliteFootprint(420)
  assert.ok(iss !== null)
  assert.ok(iss.groundRadiusKm > 2150 && iss.groundRadiusKm < 2380, `ISS groundRadiusKm=${iss.groundRadiusKm}`)
  assert.ok(iss.rimRadiusAu > 0 && iss.coneHeightAu > 0)

  // GEO (~35,786 km): central half-angle ~81.3°
  const geo = computeSatelliteFootprint(35_786)
  assert.ok(geo !== null)
  const geoDeg = geo.centralAngleRad * (180 / Math.PI)
  assert.ok(geoDeg > 80.5 && geoDeg < 82.0, `GEO centralAngleDeg=${geoDeg}`)

  // Higher elevation mask shrinks the footprint
  const iss10 = computeSatelliteFootprint(420, 10)
  assert.ok(iss10 !== null && iss10.groundRadiusKm < iss.groundRadiusKm)

  // Invalid altitude returns null
  assert.equal(computeSatelliteFootprint(0), null)
  assert.equal(computeSatelliteFootprint(-50), null)
})

test('ground stations catalog has unique IDs, valid coordinates, and finds DSN/ESTRACK/KSAT', () => {
  assert.ok(GROUND_STATIONS.length >= 20)
  const ids = new Set()
  for (const gs of GROUND_STATIONS) {
    assert.ok(!ids.has(gs.id), `duplicate ground station id: ${gs.id}`)
    ids.add(gs.id)
    assert.ok(gs.lat >= -90 && gs.lat <= 90, `invalid lat for ${gs.id}`)
    assert.ok(gs.lon >= -180 && gs.lon <= 180, `invalid lon for ${gs.id}`)
    assert.ok(gs.antennas.length > 0)
  }

  assert.ok(searchGroundStations('Goldstone').some(s => s.id === 'gs:goldstone'))
  assert.ok(searchGroundStations('Svalbard').some(s => s.id === 'gs:svalsat'))
  assert.ok(searchGroundStations('ESTRACK').length >= 3)
})

test('planetary nomenclature covers major solid worlds with valid coordinates and search', () => {
  assert.ok(PLANETARY_FEATURES.length >= 70)
  const ids = new Set()
  for (const f of PLANETARY_FEATURES) {
    assert.ok(!ids.has(f.id), `duplicate feature id: ${f.id}`)
    ids.add(f.id)
    assert.ok(Object.hasOwn(bodyRegistry, f.body), `unknown body: ${f.body}`)
    assert.ok(f.lat >= -90 && f.lat <= 90, `invalid lat for ${f.id}`)
    assert.ok(f.lon >= -180 && f.lon <= 180, `invalid lon for ${f.id}`)
    assert.ok(f.diameterKm > 0)
  }

  assert.ok(featuresForBody('moon').length >= 15)
  assert.ok(featuresForBody('mars').length >= 15)
  assert.ok(featuresForBody('titan').length >= 5)
  assert.ok(searchPlanetaryFeatures('Olympus Mons').some(f => f.id === 'feat:mars:olympus-mons'))
  assert.ok(searchPlanetaryFeatures('Tycho').some(f => f.id === 'feat:moon:tycho'))
  assert.ok(searchPlanetaryFeatures('Kraken Mare').some(f => f.id === 'feat:titan:kraken-mare'))
})
