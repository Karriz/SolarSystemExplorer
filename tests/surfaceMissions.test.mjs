import assert from 'node:assert/strict'
import fs from 'node:fs'
import zlib from 'node:zlib'
import { SurfaceMissionCatalogIndex } from '../src/spacecraft/surfaceMissions.ts'

const gz = fs.readFileSync(new URL('../public/catalog/surface-missions.json.gz', import.meta.url))
const payload = JSON.parse(zlib.gunzipSync(gz).toString('utf8'))
assert.equal(payload.schema, 1)

const index = new SurfaceMissionCatalogIndex(payload)
assert.ok(index.size >= 30, `Expected >= 30 surface missions, got ${index.size}`)

// Perseverance live MMGIS track
const perc = index.byId.get('site:perseverance')
assert.ok(perc && perc.body === 'mars' && perc.status === 'active' && perc.modelId === 'perseverance')
assert.ok(perc.track && perc.track.length >= 200, 'Perseverance should have dense MMGIS track')
assert.ok((perc.distanceKm ?? 0) > 25, `Perseverance distance: ${perc.distanceKm} km`)

// Curiosity live MMGIS track
const cur = index.byId.get('site:curiosity')
assert.ok(cur && cur.body === 'mars' && cur.status === 'active')
assert.ok(cur.track && cur.track.length >= 200, 'Curiosity should have dense MMGIS track')
assert.ok((cur.distanceKm ?? 0) > 30, `Curiosity distance: ${cur.distanceKm} km`)

// Apollo 15, 16, 17 LRV tracks + Apollo 11
const a11 = index.byId.get('site:apollo11')
assert.ok(a11 && a11.body === 'moon' && a11.modelId === 'apollo-lm')
const a17 = index.byId.get('site:apollo17')
assert.ok(a17 && a17.track && a17.track.length >= 6)

// Huygens on Titan
const huy = index.byId.get('site:huygens')
assert.ok(huy && huy.body === 'titan' && huy.modelId === 'huygens')

// Coordinate bounds sanity
for (const m of index.missions) {
  assert.ok(m.lat >= -90 && m.lat <= 90, `${m.id} lat out of range: ${m.lat}`)
  assert.ok(m.lon >= -180 && m.lon <= 180, `${m.id} lon out of range: ${m.lon}`)
}

// Search by name and site
assert.ok(index.search('jezero', 5).some(m => m.id === 'site:perseverance'))
assert.ok(index.search('apollo 11', 5).some(m => m.id === 'site:apollo11'))
assert.ok(index.search('chandrayaan', 5).some(m => m.id === 'site:chandrayaan3'))

console.log('surfaceMissions.test.mjs passed')
