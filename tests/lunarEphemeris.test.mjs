import test from 'node:test'
import assert from 'node:assert/strict'
import { lunarEclipticOfDate, lunarOffsetJ2000Au } from '../src/lunarEphemeris.ts'
import { julianDate, positionAt, satelliteOffsetAt } from '../src/ephemeris.ts'

const AU_KM = 149_597_870.7
const RAD2DEG = 180 / Math.PI

function angleDeg(a, b) {
  const dot = a.x * b.x + a.y * b.y + a.z * b.z
  const la = Math.hypot(a.x, a.y, a.z)
  const lb = Math.hypot(b.x, b.y, b.z)
  return Math.acos(Math.max(-1, Math.min(1, dot / (la * lb)))) * RAD2DEG
}

test('Meeus Example 47.a (1992-04-12 00:00 TD) matches textbook reference', () => {
  // Jean Meeus, Astronomical Algorithms 2nd ed., p. 342:
  // JD = 2448724.5 -> lambda = 133.162655° (mean), beta = -3.229126°, delta = 368409.7 km
  const res = lunarEclipticOfDate(2448724.5)
  assert.ok(Math.abs(res.lonDeg - 133.162655) < 0.005, `lonDeg=${res.lonDeg}`)
  assert.ok(Math.abs(res.latDeg - (-3.229126)) < 0.002, `latDeg=${res.latDeg}`)
  assert.ok(Math.abs(res.distKm - 368409.7) < 15, `distKm=${res.distKm}`)
})

test('lunar distance stays within physical perigee-apogee envelope over a full year', () => {
  let minKm = Infinity
  let maxKm = -Infinity
  const start = Date.UTC(2026, 0, 1)
  for (let d = 0; d < 366; d++) {
    const off = satelliteOffsetAt('moon', new Date(start + d * 86_400_000))
    const km = Math.hypot(off.x, off.y, off.z) * AU_KM
    if (km < minKm) minKm = km
    if (km > maxKm) maxKm = km
  }
  assert.ok(minKm >= 355_000 && minKm <= 364_000, `minKm=${minKm}`)
  assert.ok(maxKm >= 404_000 && maxKm <= 407_500, `maxKm=${maxKm}`)
})

test('Moon aligns with Sun during known total solar and lunar eclipses', () => {
  // Total solar eclipses: Moon geocentric vector should point toward Sun from Earth.
  const solarEclipses = [
    '2017-08-21T18:26:40Z',
    '2024-04-08T18:17:16Z',
    '2026-08-12T17:47:06Z',
  ]
  for (const iso of solarEclipses) {
    const date = new Date(iso)
    const earth = positionAt('earth', date)
    const moonOff = satelliteOffsetAt('moon', date)
    const earthToSun = { x: -earth.x, y: -earth.y, z: -earth.z }
    const sep = angleDeg(moonOff, earthToSun)
    // Geocentric separation at greatest eclipse is bounded by Earth's horizontal parallax (~0.95°).
    assert.ok(sep < 0.95, `${iso} solar eclipse geocentric separation=${sep.toFixed(3)}°`)
  }

  // Total lunar eclipse (2025-03-14 06:58 UTC): Moon should be nearly opposite the Sun.
  const lunarDate = new Date('2025-03-14T06:58:46Z')
  const earth = positionAt('earth', lunarDate)
  const moonOff = satelliteOffsetAt('moon', lunarDate)
  const antiSun = { x: earth.x, y: earth.y, z: earth.z }
  const oppSep = angleDeg(moonOff, antiSun)
  assert.ok(oppSep < 0.5, `2025-03-14 lunar eclipse opposition separation=${oppSep.toFixed(3)}°`)

  // Sanity check that J2000 precession preserves distance exactly.
  const jd = julianDate(lunarDate)
  const raw = lunarEclipticOfDate(jd)
  const j2000 = lunarOffsetJ2000Au(jd)
  assert.ok(Math.abs(Math.hypot(j2000.x, j2000.y, j2000.z) * AU_KM - raw.distKm) < 1e-3)
})
