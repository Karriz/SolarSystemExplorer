import { useMemo, useState, type CSSProperties } from 'react'
import { ChevronDown, ChevronRight, Search, X } from 'lucide-react'
import { bodiesByCategory } from '../bodyRegistry'
import { bodyInfo, bodyOrder, type BodyId } from '../ephemeris'
import type { CatalogSmallBody, MinorMoonCatalogIndex, SmallBodyCatalogIndex } from '../SmallBodyCatalog'
import {
  CORE_SATELLITE_CATEGORIES,
  OPT_IN_SATELLITE_CATEGORIES,
  SATELLITE_CATEGORY_META,
  type EarthSatellite,
  type EarthSatelliteCatalogIndex,
  type SatelliteCategory,
} from '../spacecraft/earthSatellites'
import {
  PROBE_CATEGORY_META,
  type SpaceProbe,
  type SpaceProbeCatalogIndex,
} from '../spacecraft/spaceProbes'
import type { SurfaceMission, SurfaceMissionCatalogIndex } from '../spacecraft/surfaceMissions'
import {
  formatLaunchCountdown,
  isMapVisibleLaunchSite,
  launchSiteColor,
  type LaunchCatalogIndex,
  type LaunchSite,
} from '../spacecraft/launchSites'
import type { SatelliteCategoryFilter } from '../spacecraft/SatelliteLayer'
import { BodyGroup } from './BodyGroup'
import { radiusLabel } from './format'

export type SidebarProps = {
  open: boolean
  selected: BodyId
  selectedCatalog: CatalogSmallBody | null
  selectedSatellite: EarthSatellite | null
  selectedProbe: SpaceProbe | null
  selectedSurfaceMission: SurfaceMission | null
  selectedLaunchSite: LaunchSite | null
  pinnedCatalog: CatalogSmallBody[]
  pinnedSatellites: EarthSatellite[]
  pinnedProbes: SpaceProbe[]
  query: string
  searchOpen: boolean
  catalogIndex: SmallBodyCatalogIndex | null
  catalogState: 'idle' | 'loading' | 'ready' | 'error'
  minorMoonIndex: MinorMoonCatalogIndex | null
  minorMoonState: 'idle' | 'loading' | 'ready' | 'error'
  satelliteIndex: EarthSatelliteCatalogIndex | null
  satelliteState: 'idle' | 'loading' | 'ready' | 'error'
  constellationState: 'idle' | 'loading' | 'ready' | 'error'
  probeIndex: SpaceProbeCatalogIndex | null
  probeState: 'idle' | 'loading' | 'ready' | 'error'
  surfaceMissionIndex: SurfaceMissionCatalogIndex | null
  surfaceMissionState: 'idle' | 'loading' | 'ready' | 'error'
  launchIndex: LaunchCatalogIndex | null
  launchState: 'idle' | 'loading' | 'ready' | 'error'
  showSatellites: boolean
  showProbes: boolean
  showSurfaceMissions: boolean
  showLaunchSites: boolean
  satelliteCategories: SatelliteCategoryFilter
  collapsedParents: Partial<Record<BodyId, boolean>>
  collapsedGroups: Record<string, boolean>
  showAllMoons: Partial<Record<BodyId, boolean>>
  onClose: () => void
  onQueryChange: (q: string) => void
  onSearchOpenChange: (open: boolean) => void
  onEnsureCatalogLoaded: () => void
  onEnsureSatellitesLoaded: () => void
  onEnsureProbesLoaded: () => void
  onEnsureSurfaceMissionsLoaded: () => void
  onEnsureLaunchesLoaded: () => void
  onChoose: (id: BodyId) => void
  onChooseCatalog: (body: CatalogSmallBody) => void
  onChooseSatellite: (sat: EarthSatellite) => void
  onChooseProbe: (probe: SpaceProbe) => void
  onChooseSurfaceMission: (mission: SurfaceMission) => void
  onChooseLaunchSite: (site: LaunchSite) => void
  onTogglePinCatalog: (body: CatalogSmallBody) => void
  onTogglePinSatellite: (sat: EarthSatellite) => void
  onToggleSatellites: () => void
  onToggleProbes: () => void
  onToggleSurfaceMissions: () => void
  onToggleLaunchSites: () => void
  onToggleSatelliteCategory: (cat: SatelliteCategory) => void
  onToggleParentMoons: (id: BodyId) => void
  onToggleGroup: (key: string) => void
  onToggleShowAllMoons: (id: BodyId) => void
}

export function Sidebar({
  open,
  selected,
  selectedCatalog,
  selectedSatellite,
  selectedProbe,
  selectedSurfaceMission,
  selectedLaunchSite,
  pinnedCatalog,
  pinnedSatellites,
  pinnedProbes,
  query,
  searchOpen,
  catalogIndex,
  catalogState,
  minorMoonIndex,
  minorMoonState,
  satelliteIndex,
  satelliteState,
  constellationState,
  probeIndex,
  probeState,
  surfaceMissionIndex,
  surfaceMissionState,
  launchIndex,
  launchState,
  showSatellites,
  showProbes,
  showSurfaceMissions,
  showLaunchSites,
  satelliteCategories,
  collapsedParents,
  collapsedGroups,
  showAllMoons,
  onClose,
  onQueryChange,
  onSearchOpenChange,
  onEnsureCatalogLoaded,
  onEnsureSatellitesLoaded,
  onEnsureProbesLoaded,
  onEnsureSurfaceMissionsLoaded,
  onEnsureLaunchesLoaded,
  onChoose,
  onChooseCatalog,
  onChooseSatellite,
  onChooseProbe,
  onChooseSurfaceMission,
  onChooseLaunchSite,
  onTogglePinCatalog,
  onTogglePinSatellite,
  onToggleSatellites,
  onToggleProbes,
  onToggleSurfaceMissions,
  onToggleLaunchSites,
  onToggleSatelliteCategory,
  onToggleParentMoons,
  onToggleGroup,
  onToggleShowAllMoons,
}: SidebarProps) {
  const planetsAndSun = useMemo(() => [...bodiesByCategory('star'), ...bodiesByCategory('planet')], [])
  const smallBodyGroups = useMemo(() => [
    { key: 'dwarf-planets', label: 'DWARF PLANETS', items: bodiesByCategory('dwarf-planet') },
    { key: 'asteroids', label: 'ASTEROIDS', items: bodiesByCategory('asteroid') },
    { key: 'comets', label: 'COMETS', items: bodiesByCategory('comet') },
  ].filter(group => group.items.length > 0), [])

  const results = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return []
    return bodyOrder.filter(id => bodyInfo[id].name.toLowerCase().includes(q) || id.includes(q))
  }, [query])

  const minorMoonResults = useMemo(() => {
    if (!minorMoonIndex || !query.trim()) return []
    return minorMoonIndex.search(query, 8)
  }, [minorMoonIndex, query])

  const satelliteResults = useMemo(() => {
    if (!satelliteIndex || !query.trim()) return []
    return satelliteIndex.search(query, 8)
  }, [satelliteIndex, query])

  const probeResults = useMemo(() => {
    if (!probeIndex || !query.trim()) return []
    return probeIndex.search(query, 8)
  }, [probeIndex, query])

  const surfaceResults = useMemo(() => {
    if (!surfaceMissionIndex || !query.trim()) return []
    return surfaceMissionIndex.search(query, 8)
  }, [surfaceMissionIndex, query])

  const launchSiteResults = useMemo(() => {
    if (!launchIndex || !query.trim()) return []
    return launchIndex.searchSites(query, 6)
  }, [launchIndex, query])

  const catalogResults = useMemo(() => {
    if (!catalogIndex || !query.trim()) return []
    return catalogIndex.search(query, 10)
  }, [catalogIndex, query])

  const [launchTab, setLaunchTab] = useState<'schedule' | 'sites'>('schedule')
  const featuredSatellites = useMemo(() => satelliteIndex?.featured().slice(0, 12) ?? [], [satelliteIndex])
  const satellitesExpanded = !collapsedGroups['earth-satellites']
  const probesExpanded = !collapsedGroups['space-probes']
  const surfaceExpanded = !collapsedGroups['surface-missions']
  const launchesExpanded = !collapsedGroups['launch-sites']

  return (
    <aside className={`sidebar ${open ? 'open' : ''}`}>
      <div className="sidebar-heading">
        <span>EXPLORE</span>
        <button className="icon-button mobile-close" aria-label="Close explorer" onClick={onClose}><X size={18} /></button>
      </div>
      <div className="search-wrap">
        <Search size={18} />
        <input
          aria-label="Search celestial bodies and spacecraft"
          placeholder="Search planets, probes, rovers, launch pads..."
          value={query}
          onFocus={() => { onSearchOpenChange(true); onEnsureCatalogLoaded(); onEnsureSatellitesLoaded(); onEnsureProbesLoaded(); onEnsureSurfaceMissionsLoaded(); onEnsureLaunchesLoaded() }}
          onChange={e => { onQueryChange(e.target.value); onSearchOpenChange(true); onEnsureCatalogLoaded(); onEnsureSatellitesLoaded(); onEnsureProbesLoaded(); onEnsureSurfaceMissionsLoaded(); onEnsureLaunchesLoaded() }}
          onKeyDown={e => {
            if (e.key === 'Enter') {
              if (results[0]) onChoose(results[0])
              else if (probeResults[0]) onChooseProbe(probeResults[0])
              else if (surfaceResults[0]) onChooseSurfaceMission(surfaceResults[0])
              else if (launchSiteResults[0]) onChooseLaunchSite(launchSiteResults[0])
              else if (satelliteResults[0]) onChooseSatellite(satelliteResults[0])
              else if (minorMoonResults[0]) onChooseCatalog(minorMoonResults[0])
              else if (catalogResults[0]) onChooseCatalog(catalogResults[0])
            }
            if (e.key === 'Escape') onSearchOpenChange(false)
          }}
        />
        {query && <button aria-label="Clear search" onClick={() => onQueryChange('')}><X size={15} /></button>}
      </div>
      {searchOpen && query && (
        <div className="search-results">
          {results.map(id => (
            <button key={id} onClick={() => onChoose(id)}>
              <span className="body-dot" style={{ background: bodyInfo[id].color }} />
              {bodyInfo[id].name}
              <small>{bodyInfo[id].kind}</small>
            </button>
          ))}
          {probeResults.map(probe => (
            <button key={probe.id} onClick={() => onChooseProbe(probe)}>
              <span className="body-dot" style={{ background: probe.color }} />
              {probe.name}
              <small>PROBE · {probe.agency}</small>
            </button>
          ))}
          {surfaceResults.map(m => (
            <button key={m.id} onClick={() => onChooseSurfaceMission(m)}>
              <span className="body-dot" style={{ background: m.color }} />
              {m.name}
              <small>{bodyInfo[m.body].name.toUpperCase()} · {m.siteName}</small>
            </button>
          ))}
          {launchSiteResults.map(site => (
            <button key={site.id} onClick={() => onChooseLaunchSite(site)}>
              <span className="body-dot" style={{ background: launchSiteColor(site) }} />
              {site.name}
              <small>
                {site.orbitalClass === 'suborbital' ? 'SUBORBITAL ONLY' : site.orbitalClass === 'inactive' ? 'INACTIVE SITE' : 'ORBITAL SITE'} · {site.country}
              </small>
            </button>
          ))}
          {satelliteResults.map(sat => (
            <button key={sat.id} onClick={() => onChooseSatellite(sat)}>
              <span className="body-dot" style={{ background: sat.color }} />
              {sat.name}
              <small>{sat.orbitRegime} · NORAD {sat.noradId}</small>
            </button>
          ))}
          {minorMoonResults.map(body => (
            <button key={body.id} onClick={() => onChooseCatalog(body)}>
              <span className="body-dot" style={{ background: body.color }} />
              {body.label}
              <small>{body.parentId ? `${bodyInfo[body.parentId].name.toUpperCase()} MOON` : 'MOON'} · {radiusLabel(body.radiusKm)}</small>
            </button>
          ))}
          {catalogResults.map(body => (
            <button key={body.id} onClick={() => onChooseCatalog(body)}>
              <span className="body-dot" style={{ background: body.color }} />
              {body.label}
              <small>{body.cls} · {radiusLabel(body.radiusKm)}</small>
            </button>
          ))}
          {(catalogState === 'loading' || minorMoonState === 'loading' || satelliteState === 'loading' || probeState === 'loading') && <div className="no-results">Loading catalogs…</div>}
          {!results.length && !probeResults.length && !satelliteResults.length && !minorMoonResults.length && !catalogResults.length && catalogState !== 'loading' && minorMoonState !== 'loading' && satelliteState !== 'loading' && probeState !== 'loading' && <div className="no-results">No matching object</div>}
        </div>
      )}
      <div className="nav-section-title">OUR SOLAR SYSTEM <span>{bodyOrder.length} OBJECTS</span></div>
      <div className="body-list">
        {planetsAndSun.map(descriptor => (
          <BodyGroup
            key={descriptor.id}
            descriptor={descriptor}
            selected={selected}
            selectedCatalog={selectedCatalog}
            collapsed={!!collapsedParents[descriptor.id]}
            showAllMoons={!!showAllMoons[descriptor.id]}
            minorMoonIndex={minorMoonIndex}
            minorMoonState={minorMoonState}
            onChoose={onChoose}
            onChooseCatalog={onChooseCatalog}
            onToggleMoons={onToggleParentMoons}
            onToggleShowAllMoons={onToggleShowAllMoons}
          />
        ))}
        {smallBodyGroups.map(group => {
          const collapsed = !!collapsedGroups[group.key]
          return (
            <div key={group.key} className="nav-category">
              <button className="nav-category-toggle" aria-expanded={!collapsed} onClick={() => onToggleGroup(group.key)}>
                <span>{group.label}</span>
                <span>{group.items.length} {collapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}</span>
              </button>
              {!collapsed && group.items.map(item => (
                <BodyGroup
                  key={item.id}
                  descriptor={item}
                  selected={selected}
                  selectedCatalog={selectedCatalog}
                  collapsed={!!collapsedParents[item.id]}
                  showAllMoons={!!showAllMoons[item.id]}
                  minorMoonIndex={minorMoonIndex}
                  minorMoonState={minorMoonState}
                  onChoose={onChoose}
                  onChooseCatalog={onChooseCatalog}
                  onToggleMoons={onToggleParentMoons}
                  onToggleShowAllMoons={onToggleShowAllMoons}
                />
              ))}
            </div>
          )
        })}
        <div className="nav-category">
          <button
            className="nav-category-toggle"
            aria-expanded={probesExpanded}
            onClick={() => { onEnsureProbesLoaded(); onToggleGroup('space-probes') }}
          >
            <span>SPACE PROBES</span>
            <span>{probeIndex ? probeIndex.size : 'ACTIVE'} {probesExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}</span>
          </button>
          {probesExpanded && (
            <div className="satellite-nav-panel">
              <div className="satellite-nav-controls">
                <button
                  className={`orbit-chip ${showProbes ? 'control-on' : ''}`}
                  onClick={onToggleProbes}
                >
                  {showProbes ? 'Tracks on' : 'Show all tracks'}
                </button>
              </div>
              {probeState === 'loading' && <div className="no-results">Loading JPL Horizons probes…</div>}
              {probeState === 'error' && <div className="no-results">Space probe catalog unavailable</div>}
              {probeIndex?.probes.map(probe => {
                const isPinned = pinnedProbes.some(p => p.id === probe.id)
                return (
                  <div key={probe.id} className="body-group">
                    <div className="body-row-wrap">
                      <button
                        className={`body-row ${selectedProbe?.id === probe.id ? 'active' : ''}`}
                        onClick={() => onChooseProbe(probe)}
                      >
                        <span className="body-icon" style={{ '--body-color': probe.color } as CSSProperties} />
                        <span>{probe.name}<small>{PROBE_CATEGORY_META[probe.category].shortLabel} · {probe.agency}{isPinned ? ' · PINNED' : ''}</small></span>
                        {selectedProbe?.id === probe.id && <span className="row-active-mark" />}
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
        <div className="nav-category">
          <button
            className="nav-category-toggle"
            aria-expanded={surfaceExpanded}
            onClick={() => { onEnsureSurfaceMissionsLoaded(); onToggleGroup('surface-missions') }}
          >
            <span>LANDING SITES &amp; ROVERS</span>
            <span>{surfaceMissionIndex ? surfaceMissionIndex.size : '37'} {surfaceExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}</span>
          </button>
          {surfaceExpanded && (
            <div className="satellite-nav-panel">
              <div className="satellite-nav-controls">
                <button
                  className={`orbit-chip ${showSurfaceMissions ? 'control-on' : ''}`}
                  onClick={onToggleSurfaceMissions}
                >
                  {showSurfaceMissions ? 'Pins & tracks on' : 'Show pins & tracks'}
                </button>
              </div>
              {surfaceMissionState === 'loading' && <div className="no-results">Loading landing sites &amp; rover tracks…</div>}
              {surfaceMissionState === 'error' && <div className="no-results">Surface missions catalog unavailable</div>}
              {surfaceMissionIndex?.missions.map(m => (
                <div key={m.id} className="body-group">
                  <div className="body-row-wrap">
                    <button
                      className={`body-row ${selectedSurfaceMission?.id === m.id ? 'active' : ''}`}
                      onClick={() => onChooseSurfaceMission(m)}
                    >
                      <span className="body-icon" style={{ '--body-color': m.color } as CSSProperties} />
                      <span>
                        {m.name}
                        <small>{bodyInfo[m.body].name.toUpperCase()} · {m.distanceKm ? `${m.distanceKm} km` : m.landedDate.slice(0, 4)}</small>
                      </span>
                      {selectedSurfaceMission?.id === m.id && <span className="row-active-mark" />}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="nav-category">
          <button
            className="nav-category-toggle"
            aria-expanded={launchesExpanded}
            onClick={() => { onEnsureLaunchesLoaded(); onToggleGroup('launch-sites') }}
          >
            <span>LAUNCH SITES &amp; SCHEDULE</span>
            <span>{launchIndex ? `${launchIndex.launchCount} NEXT` : 'LL2'} {launchesExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}</span>
          </button>
          {launchesExpanded && (
            <div className="satellite-nav-panel">
              <div className="satellite-nav-controls">
                <button
                  className={`orbit-chip ${showLaunchSites ? 'control-on' : ''}`}
                  onClick={onToggleLaunchSites}
                >
                  {showLaunchSites ? 'Pins on' : 'Show pins'}
                </button>
                <button
                  className={`orbit-chip ${launchTab === 'schedule' ? 'control-on' : ''}`}
                  onClick={() => setLaunchTab('schedule')}
                >
                  Timetable
                </button>
                <button
                  className={`orbit-chip ${launchTab === 'sites' ? 'control-on' : ''}`}
                  onClick={() => setLaunchTab('sites')}
                >
                  Spaceports
                </button>
              </div>
              {launchState === 'loading' && <div className="no-results">Loading Launch Library 2 schedule…</div>}
              {launchState === 'error' && <div className="no-results">Launch schedule unavailable</div>}
              {launchTab === 'schedule' && launchIndex?.launches.slice(0, 20).map(l => {
                const site = l.siteId ? launchIndex.bySiteId.get(l.siteId) : undefined
                return (
                  <div key={l.id} className="body-group">
                    <div className="body-row-wrap">
                      <button
                        className={`body-row ${site && selectedLaunchSite?.id === site.id ? 'active' : ''}`}
                        onClick={() => { if (site) onChooseLaunchSite(site) }}
                      >
                        <span className="body-icon" style={{ '--body-color': '#38bdf8' } as CSSProperties} />
                        <span>
                          {l.name}
                          <small>{formatLaunchCountdown(l.net)} · {l.status}{l.siteName ? ` · ${l.siteName}` : ''}</small>
                        </span>
                      </button>
                    </div>
                  </div>
                )
              })}
              {launchTab === 'sites' && launchIndex?.sites.filter(isMapVisibleLaunchSite).map(site => (
                <div key={site.id} className="body-group">
                  <div className="body-row-wrap">
                    <button
                      className={`body-row ${selectedLaunchSite?.id === site.id ? 'active' : ''}`}
                      onClick={() => onChooseLaunchSite(site)}
                    >
                      <span className="body-icon" style={{ '--body-color': launchSiteColor(site) } as CSSProperties} />
                      <span>
                        {site.name}
                        <small>{site.country} · {site.upcomingCount > 0 ? `${site.upcomingCount} upcoming` : `${site.totalLaunches} total`}</small>
                      </span>
                      {selectedLaunchSite?.id === site.id && <span className="row-active-mark" />}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="nav-category">
          <button
            className="nav-category-toggle"
            aria-expanded={satellitesExpanded}
            onClick={() => { onEnsureSatellitesLoaded(); onToggleGroup('earth-satellites') }}
          >
            <span>EARTH SATELLITES</span>
            <span>{satelliteIndex ? satelliteIndex.size : 'ACTIVE'} {satellitesExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}</span>
          </button>
          {satellitesExpanded && (
            <div className="satellite-nav-panel">
              <div className="satellite-nav-controls">
                <button
                  className={`orbit-chip ${showSatellites ? 'control-on' : ''}`}
                  onClick={onToggleSatellites}
                >
                  {showSatellites ? 'Cloud on' : 'Show cloud'}
                </button>
              </div>
              {showSatellites && (
                <>
                  <div className="satellite-cat-chips">
                    {CORE_SATELLITE_CATEGORIES.map(cat => (
                      <button
                        key={cat}
                        className={`orbit-chip ${satelliteCategories[cat] ? 'control-on' : ''}`}
                        style={{ '--chip-dot': SATELLITE_CATEGORY_META[cat].color } as CSSProperties}
                        onClick={() => onToggleSatelliteCategory(cat)}
                      >
                        <span className="body-dot" style={{ background: SATELLITE_CATEGORY_META[cat].color }} />
                        {SATELLITE_CATEGORY_META[cat].shortLabel}
                      </button>
                    ))}
                  </div>
                  <div className="satellite-subhead">OPT-IN CONSTELLATIONS {constellationState === 'loading' ? '· LOADING…' : ''}</div>
                  <div className="satellite-cat-chips">
                    {OPT_IN_SATELLITE_CATEGORIES.map(cat => (
                      <button
                        key={cat}
                        className={`orbit-chip ${satelliteCategories[cat] ? 'control-on' : ''}`}
                        style={{ '--chip-dot': SATELLITE_CATEGORY_META[cat].color } as CSSProperties}
                        onClick={() => onToggleSatelliteCategory(cat)}
                      >
                        <span className="body-dot" style={{ background: SATELLITE_CATEGORY_META[cat].color }} />
                        {SATELLITE_CATEGORY_META[cat].shortLabel}
                      </button>
                    ))}
                  </div>
                </>
              )}
              {satelliteState === 'loading' && <div className="no-results">Loading active satellites…</div>}
              {satelliteState === 'error' && <div className="no-results">Satellite catalog unavailable</div>}
              {featuredSatellites.map(sat => (
                <div key={sat.id} className="body-group">
                  <div className="body-row-wrap">
                    <button
                      className={`body-row ${selectedSatellite?.id === sat.id ? 'active' : ''}`}
                      onClick={() => onChooseSatellite(sat)}
                    >
                      <span className="body-icon" style={{ '--body-color': sat.color } as CSSProperties} />
                      <span>{sat.name}<small>{sat.orbitRegime} · {Math.round(sat.perigeeKm).toLocaleString()}–{Math.round(sat.apogeeKm).toLocaleString()} km</small></span>
                      {selectedSatellite?.id === sat.id && <span className="row-active-mark" />}
                    </button>
                  </div>
                </div>
              ))}
              {pinnedSatellites.filter(s => !featuredSatellites.some(f => f.id === s.id)).map(sat => (
                <div key={sat.id} className="body-group">
                  <div className="body-row-wrap">
                    <button
                      className={`body-row ${selectedSatellite?.id === sat.id ? 'active' : ''}`}
                      onClick={() => onChooseSatellite(sat)}
                    >
                      <span className="body-icon" style={{ '--body-color': sat.color } as CSSProperties} />
                      <span>{sat.name}<small>PINNED · {sat.orbitRegime}</small></span>
                      {selectedSatellite?.id === sat.id && <span className="row-active-mark" />}
                    </button>
                    <button className="moon-toggle" title={`Unpin ${sat.name}`} aria-label={`Unpin ${sat.name}`} onClick={() => onTogglePinSatellite(sat)}><X size={12} /></button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
        {pinnedCatalog.length > 0 && (
          <div className="nav-category">
            <button className="nav-category-toggle" aria-expanded={!collapsedGroups.pinned} onClick={() => onToggleGroup('pinned')}>
              <span>PINNED CATALOG</span>
              <span>{pinnedCatalog.length} {collapsedGroups.pinned ? <ChevronRight size={12} /> : <ChevronDown size={12} />}</span>
            </button>
            {!collapsedGroups.pinned && pinnedCatalog.map(body => (
              <div key={body.id} className="body-group">
                <div className="body-row-wrap">
                  <button className={`body-row ${selectedCatalog?.id === body.id ? 'active' : ''}`} onClick={() => onChooseCatalog(body)}>
                    <span className="body-icon" style={{ '--body-color': body.color } as CSSProperties} />
                    <span>{body.label}<small>{body.kindLabel}</small></span>
                    {selectedCatalog?.id === body.id && <span className="row-active-mark" />}
                  </button>
                  <button className="moon-toggle" title={`Unpin ${body.label}`} aria-label={`Unpin ${body.label}`} onClick={() => onTogglePinCatalog(body)}><X size={12} /></button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="sidebar-bottom"><span className="tiny-orbit" /> <span>Left drag to orbit <b>·</b> Right drag to turn / tilt nearby <b>·</b> Scroll to zoom</span></div>
    </aside>
  )
}
