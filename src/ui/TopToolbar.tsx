import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Compass, HelpCircle, Layers3, PanelLeft, PanelLeftClose } from 'lucide-react'
import type { OrbitFilter } from '../ExplorerScene'
import {
  CORE_SATELLITE_CATEGORIES,
  OPT_IN_SATELLITE_CATEGORIES,
  SATELLITE_CATEGORY_META,
  type SatelliteCategory,
} from '../spacecraft/earthSatellites'
import type { SatelliteCategoryFilter } from '../spacecraft/SatelliteLayer'

export type TopToolbarProps = {
  sidebarOpen: boolean
  showLabels: boolean
  showOrbits: boolean
  orbitFilter: OrbitFilter
  showBelts: boolean
  hasSmallBodies: boolean
  showSatellites: boolean
  showSatelliteCone: boolean
  satelliteCategories: SatelliteCategoryFilter
  constellationState: 'idle' | 'loading' | 'ready' | 'error'
  showProbes: boolean
  showSurfaceMissions: boolean
  showLaunchSites: boolean
  showGroundStations: boolean
  showNomenclature: boolean
  onToggleSidebar: () => void
  onOverview: () => void
  onToggleLabels: () => void
  onToggleOrbits: () => void
  onToggleOrbitGroup: (group: keyof OrbitFilter) => void
  onToggleBelts: () => void
  onToggleSatellites: () => void
  onToggleSatelliteCone: () => void
  onToggleSatelliteCategory: (cat: SatelliteCategory) => void
  onToggleProbes: () => void
  onToggleSurfaceMissions: () => void
  onToggleLaunchSites: () => void
  onToggleGroundStations: () => void
  onToggleNomenclature: () => void
}

function ToggleRow({
  label,
  checked,
  disabled,
  onToggle,
}: {
  label: string
  checked: boolean
  disabled?: boolean
  onToggle: () => void
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      className={`layer-row ${checked ? 'is-on' : ''}`}
      onClick={onToggle}
    >
      <span>{label}</span>
      <span className="switch-track" aria-hidden="true">
        <span className="switch-thumb" />
      </span>
    </button>
  )
}

export function TopToolbar({
  sidebarOpen,
  showLabels,
  showOrbits,
  orbitFilter,
  showBelts,
  hasSmallBodies,
  showSatellites,
  showSatelliteCone,
  satelliteCategories,
  constellationState,
  showProbes,
  showSurfaceMissions,
  showLaunchSites,
  showGroundStations,
  showNomenclature,
  onToggleSidebar,
  onOverview,
  onToggleLabels,
  onToggleOrbits,
  onToggleOrbitGroup,
  onToggleBelts,
  onToggleSatellites,
  onToggleSatelliteCone,
  onToggleSatelliteCategory,
  onToggleProbes,
  onToggleSurfaceMissions,
  onToggleLaunchSites,
  onToggleGroundStations,
  onToggleNomenclature,
}: TopToolbarProps) {
  const [openMenu, setOpenMenu] = useState<'layers' | 'help' | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!openMenu) return
    const onPointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpenMenu(null)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenMenu(null)
    }
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [openMenu])

  const activeLayerCount =
    (showLabels ? 1 : 0) +
    (showOrbits ? 1 : 0) +
    (showBelts ? 1 : 0) +
    (showSatellites ? 1 : 0) +
    (showProbes ? 1 : 0) +
    (showSurfaceMissions ? 1 : 0) +
    (showLaunchSites ? 1 : 0) +
    (showGroundStations ? 1 : 0) +
    (showNomenclature ? 1 : 0)

  return (
    <div ref={rootRef} className={`top-toolbar ${sidebarOpen ? 'sidebar-open' : ''}`}>
      <div className="toolbar-group">
        <button
          type="button"
          className="toolbar-btn icon-only"
          aria-label={sidebarOpen ? 'Hide explorer' : 'Show explorer'}
          aria-expanded={sidebarOpen}
          title={sidebarOpen ? 'Hide explorer' : 'Show explorer'}
          onClick={onToggleSidebar}
        >
          {sidebarOpen ? <PanelLeftClose size={16} /> : <PanelLeft size={16} />}
        </button>

        <button
          type="button"
          className="toolbar-btn"
          title="Solar System overview"
          onClick={onOverview}
        >
          <Compass size={16} />
          <span>Overview</span>
        </button>

        <button
          type="button"
          className={`toolbar-btn ${openMenu === 'layers' ? 'is-active' : ''}`}
          aria-expanded={openMenu === 'layers'}
          aria-haspopup="dialog"
          title="Display layers"
          onClick={() => setOpenMenu(m => (m === 'layers' ? null : 'layers'))}
        >
          <Layers3 size={16} />
          <span>Layers</span>
          <span className="toolbar-badge">{activeLayerCount}</span>
        </button>

        <button
          type="button"
          className={`toolbar-btn icon-only ${openMenu === 'help' ? 'is-active' : ''}`}
          aria-label="Controls and credits"
          aria-expanded={openMenu === 'help'}
          aria-haspopup="dialog"
          title="Controls & credits"
          onClick={() => setOpenMenu(m => (m === 'help' ? null : 'help'))}
        >
          <HelpCircle size={16} />
        </button>
      </div>

      {openMenu === 'layers' && (
        <div className="toolbar-popover layers-popover" role="dialog" aria-label="Display layers">
          <div className="popover-section">
            <div className="popover-heading">Orbits</div>
            <ToggleRow label="Orbit paths" checked={showOrbits} onToggle={onToggleOrbits} />
            {showOrbits && (
              <div className="layer-sublist">
                <ToggleRow label="Dwarf planets" checked={orbitFilter.dwarfPlanets} onToggle={() => onToggleOrbitGroup('dwarfPlanets')} />
                <ToggleRow label="Moons" checked={orbitFilter.moons} onToggle={() => onToggleOrbitGroup('moons')} />
                {hasSmallBodies && (
                  <ToggleRow
                    label="Small bodies"
                    checked={orbitFilter.smallBodies}
                    onToggle={() => onToggleOrbitGroup('smallBodies')}
                  />
                )}
              </div>
            )}
          </div>

          <div className="popover-section">
            <div className="popover-heading">Display</div>
            <ToggleRow label="Labels & markers" checked={showLabels} onToggle={onToggleLabels} />
            <ToggleRow label="Planetary landmarks" checked={showNomenclature} onToggle={onToggleNomenclature} />
            <ToggleRow label="Asteroid & Kuiper belts" checked={showBelts} onToggle={onToggleBelts} />
          </div>

          <div className="popover-section">
            <div className="popover-heading">Spacecraft &amp; Sites</div>
            <ToggleRow label="Earth satellites" checked={showSatellites} onToggle={onToggleSatellites} />
            {showSatellites && (
              <div className="layer-chips-block">
                <ToggleRow label="Visibility cone (selected)" checked={showSatelliteCone} onToggle={onToggleSatelliteCone} />
                <div className="chip-grid">
                  {CORE_SATELLITE_CATEGORIES.map(cat => (
                    <button
                      key={cat}
                      type="button"
                      className={`filter-chip ${satelliteCategories[cat] ? 'is-on' : ''}`}
                      style={{ '--chip-color': SATELLITE_CATEGORY_META[cat].color } as CSSProperties}
                      onClick={() => onToggleSatelliteCategory(cat)}
                    >
                      <span className="body-dot" style={{ background: SATELLITE_CATEGORY_META[cat].color }} />
                      {SATELLITE_CATEGORY_META[cat].shortLabel}
                    </button>
                  ))}
                </div>
                <div className="popover-subhead">
                  Constellations {constellationState === 'loading' ? '· Loading…' : ''}
                </div>
                <div className="chip-grid">
                  {OPT_IN_SATELLITE_CATEGORIES.map(cat => (
                    <button
                      key={cat}
                      type="button"
                      className={`filter-chip ${satelliteCategories[cat] ? 'is-on' : ''}`}
                      style={{ '--chip-color': SATELLITE_CATEGORY_META[cat].color } as CSSProperties}
                      onClick={() => onToggleSatelliteCategory(cat)}
                    >
                      <span className="body-dot" style={{ background: SATELLITE_CATEGORY_META[cat].color }} />
                      {SATELLITE_CATEGORY_META[cat].shortLabel}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <ToggleRow label="Deep-space probes" checked={showProbes} onToggle={onToggleProbes} />
            <ToggleRow label="Landing sites & rovers" checked={showSurfaceMissions} onToggle={onToggleSurfaceMissions} />
            <ToggleRow label="Launch sites" checked={showLaunchSites} onToggle={onToggleLaunchSites} />
            <ToggleRow label="Ground stations" checked={showGroundStations} onToggle={onToggleGroundStations} />
          </div>
        </div>
      )}

      {openMenu === 'help' && (
        <div className="toolbar-popover help-popover" role="dialog" aria-label="Controls and credits">
          <div className="popover-section">
            <div className="popover-heading">Controls</div>
            <div className="shortcut-row"><span>Orbit</span><kbd>Left drag</kbd></div>
            <div className="shortcut-row"><span>Look / tilt</span><kbd>Right drag</kbd></div>
            <div className="shortcut-row"><span>Zoom</span><kbd>Scroll</kbd></div>
            <div className="shortcut-row"><span>Play / pause</span><kbd>Space</kbd></div>
            <div className="shortcut-row"><span>Toggle labels</span><kbd>L</kbd></div>
            <div className="shortcut-row"><span>Search</span><kbd>/</kbd></div>
          </div>
          <div className="popover-section">
            <div className="popover-heading">Ephemeris &amp; Scale</div>
            <p className="popover-note">
              Planets use <a href="https://ssd.jpl.nasa.gov/planets/approx_pos.html" target="_blank" rel="noreferrer">JPL approximate elements</a> (1800–2050). Moons use parent-relative models. Sizes and distances are physical scale.
            </p>
          </div>
        </div>
      )}
    </div>
  )
}
