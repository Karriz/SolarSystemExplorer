import assert from 'node:assert/strict'
import test from 'node:test'
import {
  DAY_MS,
  EPHEMERIS_MAX_MS,
  EPHEMERIS_MIN_MS,
  computeRangeForPreset,
  dateToFraction,
  ensureDateInRange,
  formatRangeButtonLabel,
  formatRangeTick,
  fractionToDateMs,
  makeCustomRange,
} from '../src/ui/timeRange.ts'

test('computeRangeForPreset centers 30d window around anchor and clamps to ephemeris bounds', () => {
  const anchor = Date.UTC(2026, 10, 30, 12, 0, 0)
  const r = computeRangeForPreset('30d', anchor)
  assert.equal(r.preset, '30d')
  assert.equal(r.endMs - r.startMs, 30 * DAY_MS)
  assert.equal(r.startMs, anchor - 15 * DAY_MS)

  const nearEnd = computeRangeForPreset('1y', EPHEMERIS_MAX_MS - 2 * DAY_MS)
  assert.equal(nearEnd.endMs, EPHEMERIS_MAX_MS)
  assert.equal(nearEnd.endMs - nearEnd.startMs, 365 * DAY_MS)

  const nearStart = computeRangeForPreset('1y', EPHEMERIS_MIN_MS + 2 * DAY_MS)
  assert.equal(nearStart.startMs, EPHEMERIS_MIN_MS)
})

test('ensureDateInRange recenters relative presets and expands custom/fixed ranges', () => {
  const anchor = Date.UTC(2026, 5, 15, 0, 0, 0)
  const rel = computeRangeForPreset('30d', anchor)
  assert.equal(ensureDateInRange(rel, anchor + 5 * DAY_MS), rel)

  const shifted = ensureDateInRange(rel, anchor + 60 * DAY_MS)
  assert.equal(shifted.preset, '30d')
  assert.equal(shifted.endMs - shifted.startMs, 30 * DAY_MS)
  assert.ok(shifted.startMs <= anchor + 60 * DAY_MS && shifted.endMs >= anchor + 60 * DAY_MS)

  const custom = makeCustomRange(Date.UTC(2025, 0, 1), Date.UTC(2026, 0, 1))
  const expanded = ensureDateInRange(custom, Date.UTC(2027, 0, 1))
  assert.equal(expanded.startMs, custom.startMs)
  assert.equal(expanded.endMs, Date.UTC(2027, 0, 1))
})

test('slider fraction conversions and labels stay consistent', () => {
  const r = computeRangeForPreset('30d', Date.UTC(2026, 10, 30, 0, 0, 0))
  assert.equal(dateToFraction(r.startMs, r), 0)
  assert.equal(dateToFraction(r.endMs, r), 1)
  assert.equal(fractionToDateMs(0.5, r), Date.UTC(2026, 10, 30, 0, 0, 0))
  assert.equal(formatRangeButtonLabel(r), '30d')
  assert.equal(formatRangeTick(Date.UTC(2026, 10, 30, 12, 0, 0), 30 * DAY_MS), 'Nov 30')
  assert.equal(formatRangeTick(Date.UTC(2026, 10, 30, 12, 0, 0), 10 * 365 * DAY_MS), '2026')
})
