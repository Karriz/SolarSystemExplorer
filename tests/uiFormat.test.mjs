import assert from 'node:assert/strict'
import test from 'node:test'
import { distanceLabel, radiusLabel } from '../src/ui/format.ts'

test('radiusLabel formats meters, small km, and large km cleanly', () => {
  assert.equal(radiusLabel(0.245), '245 m')
  assert.equal(radiusLabel(11.1), '11.1 km')
  assert.equal(radiusLabel(6371), '6,371 km')
})

test('distanceLabel formats Sun, planets, and moons', () => {
  const date = new Date('2026-11-30T12:00:00Z')
  assert.equal(distanceLabel('sun', date), 'CENTER OF THE SOLAR SYSTEM')
  assert.match(distanceLabel('earth', date), /^\d+\.\d{3} AU FROM SUN$/)
  assert.match(distanceLabel('moon', date), /km FROM EARTH$/)
})
