import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Calendar, CalendarRange, ChevronDown, Pause, Play, Rewind, RotateCcw } from 'lucide-react'
import {
  TIME_RANGE_PRESETS,
  dateToFraction,
  formatDateReadout,
  formatRangeButtonLabel,
  formatRangeTick,
  fractionToDateMs,
  makeCustomRange,
  type TimeRangePresetId,
  type TimeRangeState,
} from './timeRange'

export const SPEED_OPTIONS: { value: number; label: string }[] = [
  { value: 1 / 86_400, label: 'Real-time' },
  { value: 1 / 1440, label: '1 min/s' },
  { value: 1 / 24, label: '1 hr/s' },
  { value: 1, label: '1 d/s' },
  { value: 10, label: '10 d/s' },
  { value: 100, label: '100 d/s' },
  { value: 365.25, label: '1 yr/s' },
]

const SLIDER_STEPS = 10_000

export type TimelineProps = {
  date: Date
  playing: boolean
  speed: number
  direction: 1 | -1
  rangeEnded: boolean
  timeRange: TimeRangeState
  sidebarOpen: boolean
  onTogglePlay: () => void
  onToggleDirection: () => void
  onDateChange: (date: Date) => void
  onSpeedChange: (speed: number) => void
  onResetNow: () => void
  onSelectRangePreset: (preset: Exclude<TimeRangePresetId, 'custom'>) => void
  onSetCustomRange: (range: TimeRangeState) => void
  onScrubStart?: () => void
  onScrubEnd?: () => void
}

function toIsoDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}

export function Timeline({
  date,
  playing,
  speed,
  direction,
  rangeEnded,
  timeRange,
  sidebarOpen,
  onTogglePlay,
  onToggleDirection,
  onDateChange,
  onSpeedChange,
  onResetNow,
  onSelectRangePreset,
  onSetCustomRange,
  onScrubStart,
  onScrubEnd,
}: TimelineProps) {
  const [openPopover, setOpenPopover] = useState<'date' | 'range' | null>(null)
  const [customStart, setCustomStart] = useState(() => toIsoDate(timeRange.startMs))
  const [customEnd, setCustomEnd] = useState(() => toIsoDate(timeRange.endMs))
  const rootRef = useRef<HTMLElement>(null)

  useEffect(() => {
    setCustomStart(toIsoDate(timeRange.startMs))
    setCustomEnd(toIsoDate(timeRange.endMs))
  }, [timeRange.startMs, timeRange.endMs])

  useEffect(() => {
    if (!openPopover) return
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpenPopover(null)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenPopover(null)
    }
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [openPopover])

  const spanMs = Math.max(1, timeRange.endMs - timeRange.startMs)
  const fraction = dateToFraction(date.getTime(), timeRange)
  const sliderValue = Math.round(fraction * SLIDER_STEPS)
  const nowMs = Date.now()
  const nowInRange = nowMs >= timeRange.startMs && nowMs <= timeRange.endMs
  const nowFraction = nowInRange ? dateToFraction(nowMs, timeRange) : null

  const isoDate = date.toISOString().slice(0, 10)
  const isoTime = date.toISOString().slice(11, 16)

  function handleDatePartChange(nextDateStr: string) {
    if (!nextDateStr) return
    const next = new Date(`${nextDateStr}T${isoTime}:00Z`)
    if (!Number.isNaN(next.getTime())) onDateChange(next)
  }

  function handleTimePartChange(nextTimeStr: string) {
    if (!nextTimeStr) return
    const next = new Date(`${isoDate}T${nextTimeStr}:00Z`)
    if (!Number.isNaN(next.getTime())) onDateChange(next)
  }

  function handleApplyCustomRange() {
    const startMs = Date.parse(`${customStart}T00:00:00Z`)
    const endMs = Date.parse(`${customEnd}T23:59:59Z`)
    if (Number.isNaN(startMs) || Number.isNaN(endMs)) return
    onSetCustomRange(makeCustomRange(startMs, endMs))
    setOpenPopover(null)
  }

  return (
    <footer ref={rootRef} className={`timeline ${sidebarOpen ? 'sidebar-open' : ''}`}>
      <div className="timeline-scrubber-row">
        <span className="scrubber-tick">{formatRangeTick(timeRange.startMs, spanMs)}</span>
        <div
          className="scrubber-wrap"
          style={{ '--slider-pct': `${(fraction * 100).toFixed(3)}%` } as CSSProperties}
        >
          {nowFraction !== null && (
            <span
              className="scrubber-now-mark"
              style={{ left: `${(nowFraction * 100).toFixed(3)}%` }}
              title="Current time"
            />
          )}
          <input
            type="range"
            className="time-slider"
            aria-label="Simulation time"
            min={0}
            max={SLIDER_STEPS}
            step={1}
            value={sliderValue}
            onPointerDown={onScrubStart}
            onPointerUp={onScrubEnd}
            onPointerCancel={onScrubEnd}
            onChange={e => {
              const nextMs = fractionToDateMs(Number(e.target.value) / SLIDER_STEPS, timeRange)
              onDateChange(new Date(nextMs))
            }}
          />
        </div>
        <span className="scrubber-tick scrubber-tick-end">{formatRangeTick(timeRange.endMs, spanMs)}</span>
      </div>

      <div className="timeline-controls-row">
        <div className="timeline-transport">
          <button
            type="button"
            className={`direction-btn ${direction === -1 ? 'is-reverse' : ''}`}
            aria-pressed={direction === -1}
            aria-label={direction === -1 ? 'Reverse playback active' : 'Switch to reverse playback'}
            title={direction === -1 ? 'Direction: Reverse (click for Forward)' : 'Direction: Forward (click for Reverse)'}
            onClick={onToggleDirection}
          >
            <Rewind size={14} />
          </button>

          <button
            type="button"
            className="play-button"
            aria-label={playing ? 'Pause' : 'Play'}
            title={playing ? 'Pause (Space)' : 'Play (Space)'}
            onClick={onTogglePlay}
          >
            {playing ? <Pause size={15} fill="currentColor" /> : <Play size={15} fill="currentColor" />}
          </button>

          <label className="speed-select" title="Playback speed">
            <select
              aria-label="Playback speed"
              value={speed}
              onChange={e => onSpeedChange(Number(e.target.value))}
            >
              {SPEED_OPTIONS.map(opt => (
                <option key={opt.label} value={opt.value}>
                  {direction === -1 ? `−${opt.label}` : opt.label}
                </option>
              ))}
            </select>
            <ChevronDown size={13} />
          </label>

          <button type="button" className="now-button" onClick={onResetNow} title="Jump to current time">
            <RotateCcw size={13} />
            <span>Now</span>
          </button>
        </div>

        <div className="timeline-date-center">
          <button
            type="button"
            className={`date-trigger ${openPopover === 'date' ? 'is-active' : ''}`}
            aria-expanded={openPopover === 'date'}
            aria-haspopup="dialog"
            title="Set date and time (UTC)"
            onClick={() => setOpenPopover(p => (p === 'date' ? null : 'date'))}
          >
            <Calendar size={13} />
            <strong>{formatDateReadout(date)}</strong>
            <span>{isoTime} UTC</span>
            {rangeEnded && <em className="range-limit-tag">Limit</em>}
          </button>

          {openPopover === 'date' && (
            <div className="timeline-popover date-popover" role="dialog" aria-label="Set simulation date and time">
              <div className="popover-heading">Date &amp; Time (UTC)</div>
              <div className="date-popover-fields">
                <label>
                  <span>Date</span>
                  <input
                    className="date-input"
                    aria-label="Simulation date"
                    type="date"
                    min="1800-01-01"
                    max="2049-12-31"
                    value={isoDate}
                    onChange={e => handleDatePartChange(e.target.value)}
                  />
                </label>
                <label>
                  <span>Time</span>
                  <input
                    className="date-input"
                    aria-label="Simulation time UTC"
                    type="time"
                    value={isoTime}
                    onChange={e => handleTimePartChange(e.target.value)}
                  />
                </label>
              </div>
            </div>
          )}
        </div>

        <div className="timeline-range-right">
          <button
            type="button"
            className={`range-trigger ${openPopover === 'range' ? 'is-active' : ''}`}
            aria-expanded={openPopover === 'range'}
            aria-haspopup="dialog"
            title="Configure slider time range"
            onClick={() => setOpenPopover(p => (p === 'range' ? null : 'range'))}
          >
            <CalendarRange size={13} />
            <span>{formatRangeButtonLabel(timeRange)}</span>
          </button>

          {openPopover === 'range' && (
            <div className="timeline-popover range-popover" role="dialog" aria-label="Slider time range">
              <div className="popover-heading">Slider Range</div>
              <div className="range-preset-grid">
                {TIME_RANGE_PRESETS.map(preset => (
                  <button
                    key={preset.id}
                    type="button"
                    className={`range-preset-btn ${timeRange.preset === preset.id ? 'is-active' : ''}`}
                    onClick={() => {
                      onSelectRangePreset(preset.id)
                      setOpenPopover(null)
                    }}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <div className="popover-divider" />
              <div className="popover-heading">Custom Range</div>
              <div className="custom-range-fields">
                <label>
                  <span>Start</span>
                  <input
                    className="date-input"
                    type="date"
                    min="1800-01-01"
                    max="2049-12-31"
                    value={customStart}
                    onChange={e => setCustomStart(e.target.value)}
                  />
                </label>
                <label>
                  <span>End</span>
                  <input
                    className="date-input"
                    type="date"
                    min="1800-01-01"
                    max="2049-12-31"
                    value={customEnd}
                    onChange={e => setCustomEnd(e.target.value)}
                  />
                </label>
              </div>
              <button type="button" className="apply-range-btn" onClick={handleApplyCustomRange}>
                Apply custom range
              </button>
            </div>
          )}
        </div>
      </div>
    </footer>
  )
}
