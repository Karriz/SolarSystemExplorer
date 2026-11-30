import assert from 'node:assert/strict'
import fs from 'node:fs'
import zlib from 'node:zlib'
import {
  LaunchCatalogIndex,
  formatLaunchCountdown,
  isMapVisibleLaunchSite,
} from '../src/spacecraft/launchSites.ts'

const gz = fs.readFileSync(new URL('../public/catalog/launches.json.gz', import.meta.url))
const payload = JSON.parse(zlib.gunzipSync(gz).toString('utf8'))
assert.equal(payload.schema, 1)

const index = new LaunchCatalogIndex(payload)
assert.ok(index.siteCount >= 30, `Expected >= 30 launch sites, got ${index.siteCount}`)
assert.ok(index.launchCount >= 20, `Expected >= 20 upcoming launches, got ${index.launchCount}`)

// Coordinate bounds & no Moon sites leaked onto Earth
for (const site of index.sites) {
  assert.ok(site.lat >= -90 && site.lat <= 90, `${site.name} lat out of range`)
  assert.ok(site.lon >= -180 && site.lon <= 180, `${site.name} lon out of range`)
  assert.ok(!site.name.toLowerCase().includes(', moon'), `Lunar site should not be in Earth launches: ${site.name}`)
}

// Suborbital and inactive sites are searchable but excluded from map view
const cornRanch = index.searchSites('corn ranch', 3)[0]
assert.ok(cornRanch && cornRanch.orbitalClass === 'suborbital' && !isMapVisibleLaunchSite(cornRanch))
const broglio = index.searchSites('broglio', 3)[0]
assert.ok(broglio && broglio.orbitalClass === 'inactive' && !isMapVisibleLaunchSite(broglio))
const mapVisible = index.sites.filter(isMapVisibleLaunchSite)
assert.ok(mapVisible.length >= 20 && mapVisible.length < index.siteCount)

// Search major spaceports
assert.ok(index.searchSites('cape canaveral', 5).length >= 1 || index.searchSites('kennedy', 5).length >= 1)
assert.ok(index.searchSites('vandenberg', 5).length >= 1)

// Countdown formatting
const baseMs = Date.parse('2026-12-01T12:00:00Z')
assert.equal(formatLaunchCountdown('2026-12-03T15:30:00Z', baseMs), 'T-2d 3h')
assert.equal(formatLaunchCountdown('2026-12-01T14:15:00Z', baseMs), 'T-2h 15m')
assert.equal(formatLaunchCountdown('2026-12-01T11:30:00Z', baseMs), 'T+30m')

console.log('launchSites.test.mjs passed')
