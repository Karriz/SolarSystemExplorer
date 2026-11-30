import { useMemo, useState, type CSSProperties, type RefObject } from 'react'
import { ChevronDown, ChevronRight, Eye, EyeOff, Search, X } from 'lucide-react'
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
import {
  GROUND_STATIONS,
  GROUND_STATION_NETWORK_META,
  groundStationColor,
  searchGroundStations,
  type GroundStation,
} from '../spacecraft/groundStations'
import {
  SURFACE_FEATURE_KIND_META,
  searchPlanetaryFeatures,
  surfaceFeatureColor,
  type SurfaceFeature,
} from '../planetaryNomenclature'
import type { SatelliteCategoryFilter } from '../spacecraft/SatelliteLayer'
import { BodyGroup } from './BodyGroup'
import { radiusLabel } from './format'

export type SidebarProps = {
  open: boolean
  searchInputRef?: RefObject<HTMLInputElement | null>
  selected: BodyId
  selectedCatalog: CatalogSmallBody | null
  selectedSatellite: EarthSatellite | null
  selectedProbe: SpaceProbe | null
  selectedSurfaceMission: SurfaceMission | null
  selectedLaunchSite: LaunchSite | null
  selectedGroundStation: GroundStation | null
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
  showGroundStations: boolean
  satelliteCategories: SatelliteCategoryFilter
  collapsedParents: Partial<Record<BodyId, boolean>>
  collapsedGroups: Record<string, boolean>
  showAllMoons: Partial<Record<BodyId, boolean>>
  onOverview: () => void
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
  onChooseGroundStation: (station: GroundStation) => void
  onChooseFeature: (feature: SurfaceFeature) => void
  onTogglePinCatalog: (body: CatalogSmallBody) => void
  onTogglePinSatellite: (sat: EarthSatellite) => void
  onToggleSatellites: () => void
  onToggleProbes: () => void
  onToggleSurfaceMissions: () => void
  onToggleLaunchSites: () => void
  onToggleGroundStations: () => void
  onToggleSatelliteCategory: (cat: SatelliteCategory) => void
  onToggleParentMoons: (id: BodyId) => void
  onToggleGroup: (key: string) => void
  onToggleShowAllMoons: (id: BodyId) => void
}

function LayerEyeButton({
  visible,
  label,
  onToggle,
}: {
  visible: boolean
  label: string
  onToggle: () => void
}) {
  return (
    <button
      type="button"
      className={`category-eye ${visible ? 'is-on' : ''}`}
      aria-pressed={visible}
      aria-label={`${visible ? 'Hide' : 'Show'} ${label} on map`}
      title={visible ? `Hide ${label}` : `Show ${label}`}
      onClick={onToggle}
    >
      {visible ? <Eye size={13} /> : <EyeOff size={13} />}
    </button>
  )
}

export function Sidebar({
  open,
  searchInputRef,
  selected,
  selectedCatalog,
  selectedSatellite,
  selectedProbe,
  selectedSurfaceMission,
  selectedLaunchSite,
  selectedGroundStation,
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
  showGroundStations,
  satelliteCategories,
  collapsedParents,
  collapsedGroups,
  showAllMoons,
  onOverview,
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
  onChooseGroundStation,
  onChooseFeature,
  onTogglePinCatalog,
  onTogglePinSatellite,
  onToggleSatellites,
  onToggleProbes,
  onToggleSurfaceMissions,
  onToggleLaunchSites,
  onToggleGroundStations,
  onToggleSatelliteCategory,
  onToggleParentMoons,
  onToggleGroup,
  onToggleShowAllMoons,
}: SidebarProps) {
  const planetsAndSun = useMemo(() => [...bodiesByCategory('star'), ...bodiesByCategory('planet')], [])
  const smallBodyGroups = useMemo(() => [
    { key: 'dwarf-planets', label: 'Dwarf Planets', items: bodiesByCategory('dwarf-planet') },
    { key: 'asteroids', label: 'Asteroids', items: bodiesByCategory('asteroid') },
    { key: 'comets', label: 'Comets', items: bodiesByCategory('comet') },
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

  const groundStationResults = useMemo(() => {
    if (!query.trim()) return []
    return searchGroundStations(query, 6)
  }, [query])

  const featureResults = useMemo(() => {
    if (!query.trim()) return []
    return searchPlanetaryFeatures(query, 8)
  }, [query])

  const builtInNames = useMemo(
    () => new Set(bodyOrder.map(id => bodyInfo[id].name.toLowerCase())),
    [],
  )

  const catalogResults = useMemo(() => {
    if (!catalogIndex || !query.trim()) return []
    return catalogIndex
      .search(query, 14)
      .filter(body => {
        const trailingName = body.label.replace(/^\d+\s+/, '').toLowerCase()
        return !builtInNames.has(trailingName)
      })
      .slice(0, 10)
  }, [catalogIndex, query, builtInNames])

  const [launchTab, setLaunchTab] = useState<'schedule' | 'sites'>('schedule')
  const featuredSatellites = useMemo(() => satelliteIndex?.featured().slice(0, 12) ?? [], [satelliteIndex])
  const satellitesExpanded = !collapsedGroups['earth-satellites']
  const probesExpanded = !collapsedGroups['space-probes']
  const surfaceExpanded = !collapsedGroups['surface-missions']
  const launchesExpanded = !collapsedGroups['launch-sites']
  const stationsExpanded = !collapsedGroups['ground-stations']

  const anyLoading = catalogState === 'loading' || minorMoonState === 'loading' || satelliteState === 'loading' || probeState === 'loading'
  const hasAnyResults =
    results.length > 0 ||
    probeResults.length > 0 ||
    surfaceResults.length > 0 ||
    launchSiteResults.length > 0 ||
    groundStationResults.length > 0 ||
    featureResults.length > 0 ||
    satelliteResults.length > 0 ||
    minorMoonResults.length > 0 ||
    catalogResults.length > 0

  return (
    <aside className={`sidebar ${open ? 'open' : ''}`}>
      <div className="sidebar-header">
        <button type="button" className="brand" onClick={onOverview} title="Solar System overview">
          <span className="brand-mark"><span /></span>
          <strong>ORRERY</strong>
        </button>
        <button type="button" className="icon-button mobile-close" aria-label="Close explorer" onClick={onClose}>
          <X size={16} />
        </button>
      </div>

      <div className="search-wrap">
        <Search size={15} />
        <input
          ref={searchInputRef}
          aria-label="Search objects"
          placeholder="Search…"
          value={query}
          onFocus={() => {
            onSearchOpenChange(true)
            onEnsureCatalogLoaded()
            onEnsureSatellitesLoaded()
            onEnsureProbesLoaded()
            onEnsureSurfaceMissionsLoaded()
            onEnsureLaunchesLoaded()
          }}
          onChange={e => {
            onQueryChange(e.target.value)
            onSearchOpenChange(true)
            onEnsureCatalogLoaded()
            onEnsureSatellitesLoaded()
            onEnsureProbesLoaded()
            onEnsureSurfaceMissionsLoaded()
            onEnsureLaunchesLoaded()
          }}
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
            if (e.key === 'Escape') {
              onSearchOpenChange(false)
              ;(e.target as HTMLInputElement).blur()
            }
          }}
        />
        {query && (
          <button type="button" aria-label="Clear search" onClick={() => onQueryChange('')}>
            <X size={14} />
          </button>
        )}
      </div>

      {searchOpen && query && (
        <div className="search-results">
          {results.map(id => (
            <button key={id} type="button" onClick={() => onChoose(id)}>
              <span className="body-dot" style={{ background: bodyInfo[id].color }} />
              <span className="search-name">{bodyInfo[id].name}</span>
              <small>{bodyInfo[id].kind}</small>
            </button>
          ))}
          {probeResults.map(probe => (
            <button key={probe.id} type="button" onClick={() => onChooseProbe(probe)}>
              <span className="body-dot" style={{ background: probe.color }} />
              <span className="search-name">{probe.name}</span>
              <small>Probe · {probe.agency}</small>
            </button>
          ))}
          {surfaceResults.map(m => (
            <button key={m.id} type="button" onClick={() => onChooseSurfaceMission(m)}>
              <span className="body-dot" style={{ background: m.color }} />
              <span className="search-name">{m.name}</span>
              <small>{bodyInfo[m.body].name}</small>
            </button>
          ))}
          {launchSiteResults.map(site => (
            <button key={site.id} type="button" onClick={() => onChooseLaunchSite(site)}>
              <span className="body-dot" style={{ background: launchSiteColor(site) }} />
              <span className="search-name">{site.name}</span>
              <small>{site.country}</small>
            </button>
          ))}
          {groundStationResults.map(gs => (
            <button key={gs.id} type="button" onClick={() => onChooseGroundStation(gs)}>
              <span className="body-dot" style={{ background: groundStationColor(gs) }} />
              <span className="search-name">{gs.name}</span>
              <small>{GROUND_STATION_NETWORK_META[gs.network].shortLabel} · {gs.country}</small>
            </button>
          ))}
          {featureResults.map(feat => (
            <button key={feat.id} type="button" onClick={() => onChooseFeature(feat)}>
              <span className="body-dot" style={{ background: surfaceFeatureColor(feat) }} />
              <span className="search-name">{feat.name}</span>
              <small>{SURFACE_FEATURE_KIND_META[feat.kind].label} · {bodyInfo[feat.body]?.name ?? feat.body}</small>
            </button>
          ))}
          {satelliteResults.map(sat => (
            <button key={sat.id} type="button" onClick={() => onChooseSatellite(sat)}>
              <span className="body-dot" style={{ background: sat.color }} />
              <span className="search-name">{sat.name}</span>
              <small>{sat.orbitRegime}</small>
            </button>
          ))}
          {minorMoonResults.map(body => (
            <button key={body.id} type="button" onClick={() => onChooseCatalog(body)}>
              <span className="body-dot" style={{ background: body.color }} />
              <span className="search-name">{body.label}</span>
              <small>{body.parentId ? `${bodyInfo[body.parentId].name} moon` : 'Moon'} · {radiusLabel(body.radiusKm)}</small>
            </button>
          ))}
          {catalogResults.map(body => (
            <button key={body.id} type="button" onClick={() => onChooseCatalog(body)}>
              <span className="body-dot" style={{ background: body.color }} />
              <span className="search-name">{body.label}</span>
              <small>{body.cls} · {radiusLabel(body.radiusKm)}</small>
            </button>
          ))}
          {anyLoading && <div className="no-results">Loading…</div>}
          {!hasAnyResults && !anyLoading && <div className="no-results">No matches</div>}
        </div>
      )}

      <div className="body-list">
        <div className="nav-section-title">Solar System</div>
        <div className="nav-category nav-category-compact">
          <div className="nav-category-row">
            <button
              type="button"
              className="nav-category-toggle"
              aria-expanded={!collapsedGroups.planets}
              onClick={() => onToggleGroup('planets')}
            >
              <span>Sun &amp; Planets</span>
              <span className="nav-count">{planetsAndSun.length} {collapsedGroups.planets ? <ChevronRight size={12} /> : <ChevronDown size={12} />}</span>
            </button>
          </div>
          {!collapsedGroups.planets && planetsAndSun.map(descriptor => (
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
        </div>

        {smallBodyGroups.map(group => {
          const collapsed = !!collapsedGroups[group.key]
          return (
            <div key={group.key} className="nav-category">
              <div className="nav-category-row">
                <button type="button" className="nav-category-toggle" aria-expanded={!collapsed} onClick={() => onToggleGroup(group.key)}>
                  <span>{group.label}</span>
                  <span className="nav-count">{group.items.length} {collapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}</span>
                </button>
              </div>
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

        <div className="nav-section-title nav-section-spaced">Spacecraft &amp; Sites</div>

        <div className="nav-category nav-category-compact">
          <div className="nav-category-row">
            <button
              type="button"
              className="nav-category-toggle"
              aria-expanded={probesExpanded}
              onClick={() => { onEnsureProbesLoaded(); onToggleGroup('space-probes') }}
            >
              <span>Probes</span>
              <span className="nav-count">{probeIndex ? probeIndex.size : ''} {probesExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}</span>
            </button>
            <LayerEyeButton visible={showProbes} label="probes" onToggle={onToggleProbes} />
          </div>
          {probesExpanded && (
            <div className="satellite-nav-panel">
              {probeState === 'loading' && <div className="no-results">Loading probes…</div>}
              {probeState === 'error' && <div className="no-results">Unavailable</div>}
              {probeIndex?.probes.map(probe => {
                const isPinned = pinnedProbes.some(p => p.id === probe.id)
                return (
                  <div key={probe.id} className="body-group">
                    <div className="body-row-wrap">
                      <button
                        type="button"
                        className={`body-row ${selectedProbe?.id === probe.id ? 'active' : ''}`}
                        onClick={() => onChooseProbe(probe)}
                      >
                        <span className="body-icon" style={{ '--body-color': probe.color } as CSSProperties} />
                        <span>{probe.name}<small>{PROBE_CATEGORY_META[probe.category].shortLabel} · {probe.agency}{isPinned ? ' · Pinned' : ''}</small></span>
                        {selectedProbe?.id === probe.id && <span className="row-active-mark" />}
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <div className="nav-category nav-category-compact">
          <div className="nav-category-row">
            <button
              type="button"
              className="nav-category-toggle"
              aria-expanded={surfaceExpanded}
              onClick={() => { onEnsureSurfaceMissionsLoaded(); onToggleGroup('surface-missions') }}
            >
              <span>Landings</span>
              <span className="nav-count">{surfaceMissionIndex ? surfaceMissionIndex.size : ''} {surfaceExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}</span>
            </button>
            <LayerEyeButton visible={showSurfaceMissions} label="landing sites" onToggle={onToggleSurfaceMissions} />
          </div>
          {surfaceExpanded && (
            <div className="satellite-nav-panel">
              {surfaceMissionState === 'loading' && <div className="no-results">Loading missions…</div>}
              {surfaceMissionState === 'error' && <div className="no-results">Unavailable</div>}
              {surfaceMissionIndex?.missions.map(m => (
                <div key={m.id} className="body-group">
                  <div className="body-row-wrap">
                    <button
                      type="button"
                      className={`body-row ${selectedSurfaceMission?.id === m.id ? 'active' : ''}`}
                      onClick={() => onChooseSurfaceMission(m)}
                    >
                      <span className="body-icon" style={{ '--body-color': m.color } as CSSProperties} />
                      <span>
                        {m.name}
                        <small>{bodyInfo[m.body].name} · {m.landedDate.slice(0, 4)}</small>
                      </span>
                      {selectedSurfaceMission?.id === m.id && <span className="row-active-mark" />}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="nav-category nav-category-compact">
          <div className="nav-category-row">
            <button
              type="button"
              className="nav-category-toggle"
              aria-expanded={launchesExpanded}
              onClick={() => { onEnsureLaunchesLoaded(); onToggleGroup('launch-sites') }}
            >
              <span>Launches</span>
              <span className="nav-count">{launchIndex ? launchIndex.launchCount : ''} {launchesExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}</span>
            </button>
            <LayerEyeButton visible={showLaunchSites} label="launch sites" onToggle={onToggleLaunchSites} />
          </div>
          {launchesExpanded && (
            <div className="satellite-nav-panel">
              <div className="segmented-tabs">
                <button
                  type="button"
                  className={launchTab === 'schedule' ? 'is-active' : ''}
                  onClick={() => setLaunchTab('schedule')}
                >
                  Upcoming
                </button>
                <button
                  type="button"
                  className={launchTab === 'sites' ? 'is-active' : ''}
                  onClick={() => setLaunchTab('sites')}
                >
                  Spaceports
                </button>
              </div>
              {launchState === 'loading' && <div className="no-results">Loading launches…</div>}
              {launchState === 'error' && <div className="no-results">Unavailable</div>}
              {launchTab === 'schedule' && launchIndex?.launches.slice(0, 20).map(l => {
                const site = l.siteId ? launchIndex.bySiteId.get(l.siteId) : undefined
                return (
                  <div key={l.id} className="body-group">
                    <div className="body-row-wrap">
                      <button
                        type="button"
                        className={`body-row ${site && selectedLaunchSite?.id === site.id ? 'active' : ''}`}
                        onClick={() => { if (site) onChooseLaunchSite(site) }}
                      >
                        <span className="body-icon" style={{ '--body-color': '#38bdf8' } as CSSProperties} />
                        <span>
                          {l.name}
                          <small>{formatLaunchCountdown(l.net)} · {l.status}</small>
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
                      type="button"
                      className={`body-row ${selectedLaunchSite?.id === site.id ? 'active' : ''}`}
                      onClick={() => onChooseLaunchSite(site)}
                    >
                      <span className="body-icon" style={{ '--body-color': launchSiteColor(site) } as CSSProperties} />
                      <span>
                        {site.name}
                        <small>{site.country} · {site.upcomingCount > 0 ? `${site.upcomingCount} next` : `${site.totalLaunches} total`}</small>
                      </span>
                      {selectedLaunchSite?.id === site.id && <span className="row-active-mark" />}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="nav-category nav-category-compact">
          <div className="nav-category-row">
            <button
              type="button"
              className="nav-category-toggle"
              aria-expanded={stationsExpanded}
              onClick={() => onToggleGroup('ground-stations')}
            >
              <span>Ground Stations</span>
              <span className="nav-count">{GROUND_STATIONS.length} {stationsExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}</span>
            </button>
            <LayerEyeButton visible={showGroundStations} label="ground stations" onToggle={onToggleGroundStations} />
          </div>
          {stationsExpanded && (
            <div className="satellite-nav-panel">
              {GROUND_STATIONS.map(gs => (
                <div key={gs.id} className="body-group">
                  <div className="body-row-wrap">
                    <button
                      type="button"
                      className={`body-row ${selectedGroundStation?.id === gs.id ? 'active' : ''}`}
                      onClick={() => onChooseGroundStation(gs)}
                    >
                      <span className="body-icon" style={{ '--body-color': groundStationColor(gs) } as CSSProperties} />
                      <span>
                        {gs.name}
                        <small>{GROUND_STATION_NETWORK_META[gs.network].shortLabel} · {gs.country}</small>
                      </span>
                      {selectedGroundStation?.id === gs.id && <span className="row-active-mark" />}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="nav-category nav-category-compact">
          <div className="nav-category-row">
            <button
              type="button"
              className="nav-category-toggle"
              aria-expanded={satellitesExpanded}
              onClick={() => { onEnsureSatellitesLoaded(); onToggleGroup('earth-satellites') }}
            >
              <span>Satellites</span>
              <span className="nav-count">{satelliteIndex ? satelliteIndex.size : ''} {satellitesExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}</span>
            </button>
            <LayerEyeButton visible={showSatellites} label="satellites" onToggle={onToggleSatellites} />
          </div>
          {satellitesExpanded && (
            <div className="satellite-nav-panel">
              {showSatellites && (
                <div className="sidebar-sat-filters">
                  <div className="chip-grid">
                    {CORE_SATELLITE_CATEGORIES.map(cat => (
                      <button
                        key={cat}
                        type="button"
                        className={`filter-chip ${satelliteCategories[cat] ? 'is-on' : ''}`}
                        onClick={() => onToggleSatelliteCategory(cat)}
                      >
                        <span className="body-dot" style={{ background: SATELLITE_CATEGORY_META[cat].color }} />
                        {SATELLITE_CATEGORY_META[cat].shortLabel}
                      </button>
                    ))}
                    {OPT_IN_SATELLITE_CATEGORIES.map(cat => (
                      <button
                        key={cat}
                        type="button"
                        className={`filter-chip ${satelliteCategories[cat] ? 'is-on' : ''}`}
                        onClick={() => onToggleSatelliteCategory(cat)}
                      >
                        <span className="body-dot" style={{ background: SATELLITE_CATEGORY_META[cat].color }} />
                        {SATELLITE_CATEGORY_META[cat].shortLabel}
                      </button>
                    ))}
                  </div>
                  {constellationState === 'loading' && <div className="no-results">Loading constellations…</div>}
                </div>
              )}
              {satelliteState === 'loading' && <div className="no-results">Loading satellites…</div>}
              {satelliteState === 'error' && <div className="no-results">Unavailable</div>}
              {featuredSatellites.map(sat => (
                <div key={sat.id} className="body-group">
                  <div className="body-row-wrap">
                    <button
                      type="button"
                      className={`body-row ${selectedSatellite?.id === sat.id ? 'active' : ''}`}
                      onClick={() => onChooseSatellite(sat)}
                    >
                      <span className="body-icon" style={{ '--body-color': sat.color } as CSSProperties} />
                      <span>{sat.name}<small>{sat.orbitRegime} · {Math.round(sat.perigeeKm).toLocaleString()} km</small></span>
                      {selectedSatellite?.id === sat.id && <span className="row-active-mark" />}
                    </button>
                  </div>
                </div>
              ))}
              {pinnedSatellites.filter(s => !featuredSatellites.some(f => f.id === s.id)).map(sat => (
                <div key={sat.id} className="body-group">
                  <div className="body-row-wrap">
                    <button
                      type="button"
                      className={`body-row ${selectedSatellite?.id === sat.id ? 'active' : ''}`}
                      onClick={() => onChooseSatellite(sat)}
                    >
                      <span className="body-icon" style={{ '--body-color': sat.color } as CSSProperties} />
                      <span>{sat.name}<small>Pinned · {sat.orbitRegime}</small></span>
                      {selectedSatellite?.id === sat.id && <span className="row-active-mark" />}
                    </button>
                    <button type="button" className="moon-toggle" title={`Unpin ${sat.name}`} aria-label={`Unpin ${sat.name}`} onClick={() => onTogglePinSatellite(sat)}>
                      <X size={12} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {pinnedCatalog.length > 0 && (
          <div className="nav-category">
            <div className="nav-category-row">
              <button type="button" className="nav-category-toggle" aria-expanded={!collapsedGroups.pinned} onClick={() => onToggleGroup('pinned')}>
                <span>Pinned</span>
                <span className="nav-count">{pinnedCatalog.length} {collapsedGroups.pinned ? <ChevronRight size={12} /> : <ChevronDown size={12} />}</span>
              </button>
            </div>
            {!collapsedGroups.pinned && pinnedCatalog.map(body => (
              <div key={body.id} className="body-group">
                <div className="body-row-wrap">
                  <button type="button" className={`body-row ${selectedCatalog?.id === body.id ? 'active' : ''}`} onClick={() => onChooseCatalog(body)}>
                    <span className="body-icon" style={{ '--body-color': body.color } as CSSProperties} />
                    <span>{body.label}<small>{body.kindLabel}</small></span>
                    {selectedCatalog?.id === body.id && <span className="row-active-mark" />}
                  </button>
                  <button type="button" className="moon-toggle" title={`Unpin ${body.label}`} aria-label={`Unpin ${body.label}`} onClick={() => onTogglePinCatalog(body)}>
                    <X size={12} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  )
}
