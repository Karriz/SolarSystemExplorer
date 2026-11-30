import { ChevronDown, Clock3, Pause, Play, RotateCcw } from 'lucide-react'

const SPEED_OPTIONS = [0.1, 1, 10, 100]

export type TimelineProps = {
  date: Date
  playing: boolean
  speed: number
  rangeEnded: boolean
  onTogglePlay: () => void
  onDateChange: (date: Date) => void
  onSpeedChange: (speed: number) => void
  onResetNow: () => void
}

export function Timeline({
  date,
  playing,
  speed,
  rangeEnded,
  onTogglePlay,
  onDateChange,
  onSpeedChange,
  onResetNow,
}: TimelineProps) {
  return (
    <footer className="timeline">
      <div className="timeline-label">
        <Clock3 size={17} />
        <span>TIME TRAVEL</span>
        <span className="approx-note">{rangeEnded ? 'END OF EPHEMERIS RANGE (2049)' : 'POSITIONS ARE APPROXIMATE'}</span>
      </div>
      <div className="timeline-main">
        <button className="play-button" aria-label={playing ? 'Pause time' : 'Play time'} onClick={onTogglePlay}>
          {playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}
        </button>
        <div className="date-readout">
          <strong>{new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(date)}</strong>
          <small>{date.toISOString().slice(11, 16)} UTC</small>
        </div>
        <input
          className="date-input"
          aria-label="Set simulation date"
          type="date"
          min="1800-01-01"
          max="2049-12-31"
          value={date.toISOString().slice(0, 10)}
          onChange={e => onDateChange(new Date(`${e.target.value}T12:00:00Z`))}
        />
        <div className="timeline-divider" />
        <label className="speed-select">
          SPEED{' '}
          <select aria-label="Simulation speed" value={speed} onChange={e => onSpeedChange(Number(e.target.value))}>
            {SPEED_OPTIONS.map(value => <option key={value} value={value}>{value} day{value === 1 ? '' : 's'}/sec</option>)}
          </select>
          <ChevronDown size={14} />
        </label>
        <button className="now-button" onClick={onResetNow}><RotateCcw size={15} /> Now</button>
      </div>
      <div className="timeline-source">
        Planet positions: <a href="https://ssd.jpl.nasa.gov/planets/approx_pos.html" target="_blank" rel="noreferrer">JPL approximate elements</a> (1800–2050) · Moons: simplified parent-relative orbit models · Sizes and distances use physical scale
      </div>
    </footer>
  )
}
