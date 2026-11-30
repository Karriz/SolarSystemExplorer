export const DAY_MS = 86_400_000
export const EPHEMERIS_MIN_MS = Date.UTC(1800, 0, 1, 0, 0, 0)
export const EPHEMERIS_MAX_MS = Date.UTC(2049, 11, 31, 23, 59, 59)

export type TimeRangePresetId = '24h' | '7d' | '30d' | '1y' | '10y' | 'modern' | 'full' | 'custom'

export type TimeRangePreset = {
  id: Exclude<TimeRangePresetId, 'custom'>
  label: string
  shortLabel: string
  spanDays?: number
  fixedStartMs?: number
  fixedEndMs?: number
}

export const TIME_RANGE_PRESETS: TimeRangePreset[] = [
  { id: '24h', label: '24 hours', shortLabel: '24h', spanDays: 1 },
  { id: '7d', label: '7 days', shortLabel: '7d', spanDays: 7 },
  { id: '30d', label: '30 days', shortLabel: '30d', spanDays: 30 },
  { id: '1y', label: '1 year', shortLabel: '1y', spanDays: 365 },
  { id: '10y', label: '10 years', shortLabel: '10y', spanDays: 3652 },
  {
    id: 'modern',
    label: '1900–2050',
    shortLabel: '1900–2050',
    fixedStartMs: Date.UTC(1900, 0, 1, 0, 0, 0),
    fixedEndMs: EPHEMERIS_MAX_MS,
  },
  {
    id: 'full',
    label: 'Full (1800–2049)',
    shortLabel: '1800–2049',
    fixedStartMs: EPHEMERIS_MIN_MS,
    fixedEndMs: EPHEMERIS_MAX_MS,
  },
]

export type TimeRangeState = {
  preset: TimeRangePresetId
  startMs: number
  endMs: number
}

export function clampEphemerisMs(ms: number): number {
  return Math.min(EPHEMERIS_MAX_MS, Math.max(EPHEMERIS_MIN_MS, ms))
}

export function computeRangeForPreset(
  presetId: Exclude<TimeRangePresetId, 'custom'>,
  anchorMs: number,
): TimeRangeState {
  const preset = TIME_RANGE_PRESETS.find(p => p.id === presetId) ?? TIME_RANGE_PRESETS[2]
  if (preset.fixedStartMs !== undefined && preset.fixedEndMs !== undefined) {
    return { preset: preset.id, startMs: preset.fixedStartMs, endMs: preset.fixedEndMs }
  }
  const spanMs = (preset.spanDays ?? 30) * DAY_MS
  const clampedAnchor = clampEphemerisMs(anchorMs)
  let startMs = clampedAnchor - spanMs / 2
  let endMs = clampedAnchor + spanMs / 2
  if (startMs < EPHEMERIS_MIN_MS) {
    startMs = EPHEMERIS_MIN_MS
    endMs = Math.min(EPHEMERIS_MAX_MS, startMs + spanMs)
  }
  if (endMs > EPHEMERIS_MAX_MS) {
    endMs = EPHEMERIS_MAX_MS
    startMs = Math.max(EPHEMERIS_MIN_MS, endMs - spanMs)
  }
  return { preset: preset.id, startMs, endMs }
}

export function makeCustomRange(startMs: number, endMs: number): TimeRangeState {
  const s = clampEphemerisMs(Math.min(startMs, endMs))
  let e = clampEphemerisMs(Math.max(startMs, endMs))
  if (e - s < 3600_000) {
    e = Math.min(EPHEMERIS_MAX_MS, s + DAY_MS)
  }
  return { preset: 'custom', startMs: s, endMs: e }
}

export function ensureDateInRange(range: TimeRangeState, dateMs: number): TimeRangeState {
  const clamped = clampEphemerisMs(dateMs)
  if (clamped >= range.startMs && clamped <= range.endMs) return range
  if (range.preset !== 'custom' && range.preset !== 'modern' && range.preset !== 'full') {
    return computeRangeForPreset(range.preset, clamped)
  }
  return {
    ...range,
    startMs: Math.min(range.startMs, clamped),
    endMs: Math.max(range.endMs, clamped),
  }
}

export function dateToFraction(ms: number, range: TimeRangeState): number {
  const span = range.endMs - range.startMs
  if (span <= 0) return 0
  return Math.min(1, Math.max(0, (ms - range.startMs) / span))
}

export function fractionToDateMs(fraction: number, range: TimeRangeState): number {
  const f = Math.min(1, Math.max(0, fraction))
  return clampEphemerisMs(Math.round(range.startMs + f * (range.endMs - range.startMs)))
}

const fmtMonthDay = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
const fmtMonthYear = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' })
const fmtFullDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })

export function formatRangeTick(ms: number, spanMs: number): string {
  const d = new Date(ms)
  if (spanMs <= 2 * DAY_MS) {
    return `${fmtMonthDay.format(d)} ${d.toISOString().slice(11, 16)}`
  }
  if (spanMs <= 180 * DAY_MS) {
    return fmtMonthDay.format(d)
  }
  if (spanMs <= 5 * 365 * DAY_MS) {
    return fmtMonthYear.format(d)
  }
  return String(d.getUTCFullYear())
}

export function formatRangeButtonLabel(range: TimeRangeState): string {
  if (range.preset !== 'custom') {
    return TIME_RANGE_PRESETS.find(p => p.id === range.preset)?.shortLabel ?? '30d'
  }
  const s = new Date(range.startMs)
  const e = new Date(range.endMs)
  const sy = s.getUTCFullYear()
  const ey = e.getUTCFullYear()
  if (sy === ey) {
    return `${fmtMonthDay.format(s)}–${fmtMonthDay.format(e)}`
  }
  return `${sy}–${ey}`
}

export function formatDateReadout(date: Date): string {
  return fmtFullDate.format(date)
}
