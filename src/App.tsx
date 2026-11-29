import { isGiantBody, giantPlanetProfiles } from './giantPlanetProfiles'
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { ArrowLeft, ChevronDown, ChevronRight, Clock3, Compass, Focus, Info, Layers3, Pause, Pin, Play, RotateCcw, Search, X } from 'lucide-react'
import { ExplorerScene, type OrbitFilter, type ScreenMarker } from './ExplorerScene'
import { bodyInfo, bodyOrder, heliocentricKeplerianPosition, keplerianSatelliteOffset, positionAt, satelliteParents, parentOf, type BodyId } from './ephemeris'
import { bodiesByCategory, bodyRegistry, moonsOf } from './bodyRegistry'
import { atmosphereProfiles, isAtmosphereBody } from './atmosphereProfiles'
import { textureSources } from './textureSources'
import { surfaceTileSources, type TileBody } from './surfaceTiles'
import type { TerrainStatus } from './GlobeTerrainLayer'
import { isTerrainBody, type TerrainBody } from './terrain'
import type { RegionalMetrics } from './RegionalTerrainLayer'
import { earthRenderProfile } from './EarthSurfaceRenderer'
import { pilotLocations } from './terrainPilot'
import type { SurfaceColorStatus } from './PlanetSurfaceRenderer'
import { isSolidSurfaceBody, planetRenderProfiles, type SolidSurfaceBody } from './planetRenderProfiles'
import { smallBodyProfile } from './smallBodyProfiles'
import { cometProfile } from './CometActivityRenderer'
import {
  archetypeLabel,
  loadMinorMoonCatalog,
  loadSmallBodyCatalog,
  MINOR_MOON_COUNTS,
  previewArchetype,
  type CatalogSmallBody,
  type MinorMoonCatalogIndex,
  type SmallBodyCatalogIndex,
} from './SmallBodyCatalog'

const AU_KM = 149_597_870.7
const DAY_MS = 86_400_000
const speedOptions = [0.1, 1, 10, 100]

function distanceLabel(id: BodyId, date: Date): string {
  if (id === 'sun') return 'CENTER OF THE SOLAR SYSTEM'
  const p = positionAt(id, date)
  const parent = positionAt(parentOf(id), date)
  const d = satelliteParents[id]
    ? Math.hypot(p.x - parent.x, p.y - parent.y, p.z - parent.z) * AU_KM
    : Math.hypot(p.x, p.y, p.z)
  if (satelliteParents[id]) {
    const distStr = d < 100 ? d.toFixed(2) : Math.round(d).toLocaleString()
    return `${distStr} km FROM ${bodyInfo[parentOf(id)].name.toUpperCase()}`
  }
  return `${d.toFixed(3)} AU FROM SUN`
}

function radiusLabel(radiusKm: number): string {
  if (radiusKm < 1) return `${Math.round(radiusKm * 1000).toLocaleString()} m`
  if (radiusKm < 20) return `${radiusKm.toFixed(1)} km`
  return `${Math.round(radiusKm).toLocaleString()} km`
}

export default function App() {
  const canvasRef = useRef<HTMLDivElement>(null)
  const markerLayerRef = useRef<HTMLDivElement>(null)
  const sceneRef = useRef<ExplorerScene | null>(null)
  const markerRefs = useRef({} as Record<string, HTMLButtonElement | null>)
  const dateRef = useRef(new Date())
  const [date, setDate] = useState(dateRef.current)
  const [selected, setSelected] = useState<BodyId>('sun')
  const [selectedCatalog, setSelectedCatalog] = useState<CatalogSmallBody | null>(null)
  const [pinnedCatalog, setPinnedCatalog] = useState<CatalogSmallBody[]>([])
  const [catalogIndex, setCatalogIndex] = useState<SmallBodyCatalogIndex | null>(null)
  const [catalogState, setCatalogState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const [minorMoonIndex, setMinorMoonIndex] = useState<MinorMoonCatalogIndex | null>(null)
  const [minorMoonState, setMinorMoonState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const [showAllMoons, setShowAllMoons] = useState<Partial<Record<BodyId, boolean>>>({})
  const [showIntroduction, setShowIntroduction] = useState(true)
  const [venusSurfaceView, setVenusSurfaceView] = useState(false)
  const [titanSurfaceView, setTitanSurfaceView] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1)
  const [showOrbits, setShowOrbits] = useState(true)
  const [showBelts, setShowBelts] = useState(true)
  const [orbitFilter, setOrbitFilter] = useState<OrbitFilter>({ planets: true, moons: true, smallBodies: false })
  const [collapsedParents, setCollapsedParents] = useState<Partial<Record<BodyId, boolean>>>({})
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({})
  const [query, setQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [infoOpen, setInfoOpen] = useState(true)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [regionalStatuses, setRegionalStatuses] = useState<Partial<Record<'earth' | 'moon', RegionalMetrics>>>({})
  const regionalStatus = regionalStatuses[selected as 'earth' | 'moon']
  const [surfaceColorStatuses, setSurfaceColorStatuses] = useState<Partial<Record<SolidSurfaceBody, SurfaceColorStatus>>>({})
  const surfaceProfile = isSolidSurfaceBody(selected) ? planetRenderProfiles[selected] : undefined
  const terrainDescription = surfaceProfile && 'terrainDescription' in surfaceProfile ? surfaceProfile.terrainDescription : undefined
  const surfaceColorStatus = isSolidSurfaceBody(selected) ? surfaceColorStatuses[selected] : undefined
  const [terrainSettings, setTerrainSettings] = useState<Partial<Record<BodyId, { enabled: boolean; exaggeration: number; shadows: boolean }>>>({})
  const currentTerrainSettings = terrainSettings[selected] ?? { enabled: true, exaggeration: 1, shadows: true }
  const { enabled: terrainEnabled, exaggeration: terrainExaggeration, shadows: terrainShadows } = currentTerrainSettings
  const setTerrainSetting = (patch: Partial<typeof currentTerrainSettings>) => setTerrainSettings(previous => ({
    ...previous, [selected]: { ...currentTerrainSettings, ...patch },
  }))
  const [terrainStatuses, setTerrainStatuses] = useState<Partial<Record<TerrainBody, TerrainStatus>>>({})
  const terrainStatus: TerrainStatus = terrainStatuses[selected as TerrainBody] ?? { body: isTerrainBody(selected) ? selected : 'moon', state: 'loading', loadedTiles: 0, failedTiles: 0 }
  const selectedInfo = bodyInfo[selected]
  const results = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return []
    return bodyOrder.filter(id => bodyInfo[id].name.toLowerCase().includes(q) || id.includes(q))
  }, [query])
  const minorMoonResults = useMemo(() => {
    if (!minorMoonIndex || !query.trim()) return []
    return minorMoonIndex.search(query, 8)
  }, [minorMoonIndex, query])
  const catalogResults = useMemo(() => {
    if (!catalogIndex || !query.trim()) return []
    return catalogIndex.search(query, 10)
  }, [catalogIndex, query])
  const dynamicMarkersList = useMemo(() => {
    const byId = new Map<string, CatalogSmallBody>()
    for (const b of pinnedCatalog) byId.set(b.id, b)
    if (selectedCatalog) byId.set(selectedCatalog.id, selectedCatalog)
    return [...byId.values()]
  }, [pinnedCatalog, selectedCatalog])

  function ensureMinorMoonsLoaded() {
    if (minorMoonIndex || minorMoonState === 'loading') return
    setMinorMoonState('loading')
    loadMinorMoonCatalog()
      .then(index => { setMinorMoonIndex(index); setMinorMoonState('ready') })
      .catch(() => setMinorMoonState('error'))
  }

  function ensureCatalogLoaded() {
    ensureMinorMoonsLoaded()
    if (catalogIndex || catalogState === 'loading') return
    setCatalogState('loading')
    loadSmallBodyCatalog()
      .then(index => { setCatalogIndex(index); setCatalogState('ready') })
      .catch(() => setCatalogState('error'))
  }

  function toggleShowAllMoons(parentId: BodyId) {
    ensureMinorMoonsLoaded()
    setShowAllMoons(prev => ({ ...prev, [parentId]: !prev[parentId] }))
  }

  useEffect(() => {
    if (!canvasRef.current) return
    const explorer = new ExplorerScene(canvasRef.current, (markers: ScreenMarker[]) => {
      for (const marker of markers) {
        const element = markerRefs.current[marker.id]
        if (!element) continue
        element.style.visibility = marker.visible ? 'visible' : 'hidden'
        if (marker.visible) element.style.transform = `translate3d(${marker.x - 12}px, ${marker.y - 12}px, 0)`
      }
    }, status => setTerrainStatuses(previous => ({ ...previous, [status.body]: status })),
      (id, metrics) => setRegionalStatuses(previous => ({ ...previous, [id]: metrics })),
      (body, status) => setSurfaceColorStatuses(previous => ({ ...previous, [body]: status })))
    explorer.setDate(dateRef.current)
    sceneRef.current = explorer
    // Explicitly opt-in diagnostic bridge for repeatable pilot browser tests.
    if (new URLSearchParams(location.search).has('terrainPilot')) {
      Object.assign(window, { terrainPilot: { location: (body: BodyId, lat: number, lon: number, altitude?: number) => { explorer.surfaceLocation(body, lat, lon, altitude); setSelected(body) }, point: (lat: number, lon: number, altitude?: number) => { explorer.surfaceLocation('earth', lat, lon, altitude); setSelected('earth') }, visit: (id: string, altitude?: number) => { explorer.pilot(id, altitude); const p = pilotLocations.find(p => p.id === id); if (p) setSelected(p.body) },
        sample: () => explorer.pilotImageSample(), metrics: () => explorer.pilotMetrics(), date: (iso: string) => { const next = new Date(iso); if (!Number.isNaN(next.getTime())) { explorer.setDate(next); dateRef.current = next; setDate(next) } }, detail: (enabled: boolean) => { explorer.setSurfaceDetail(enabled) } } })
    }
    const markerLayer = markerLayerRef.current
    const forwardWheel = (event: WheelEvent) => {
      event.preventDefault()
      explorer.renderer.domElement.dispatchEvent(new WheelEvent('wheel', {
        clientX: event.clientX,
        clientY: event.clientY,
        deltaX: event.deltaX,
        deltaY: event.deltaY,
        deltaZ: event.deltaZ,
        deltaMode: event.deltaMode,
        ctrlKey: event.ctrlKey,
        shiftKey: event.shiftKey,
        altKey: event.altKey,
        metaKey: event.metaKey,
        cancelable: true,
      }))
    }
    markerLayer?.addEventListener('wheel', forwardWheel, { passive: false })
    return () => { markerLayer?.removeEventListener('wheel', forwardWheel); explorer.dispose(); sceneRef.current = null; if ('terrainPilot' in window) delete (window as unknown as Record<string, unknown>).terrainPilot }
  }, [])

  useEffect(() => {
    if (!playing) return
    let last = performance.now()
    const timer = window.setInterval(() => {
      const now = performance.now()
      const elapsed = Math.min((now - last) / 1000, 1)
      last = now
      const next = new Date(dateRef.current.getTime() + elapsed * speed * DAY_MS)
      if (next.getUTCFullYear() > 2049) { setPlaying(false); return }
      dateRef.current = next
      setDate(next)
      sceneRef.current?.setDate(next)
    }, 100)
    return () => window.clearInterval(timer)
  }, [playing, speed])

  function choose(id: BodyId) {
    const parent = satelliteParents[id]
    if (parent && collapsedParents[parent]) {
      setCollapsedParents(prev => ({ ...prev, [parent]: false }))
    }
    setShowIntroduction(false)
    setSelectedCatalog(null)
    setSelected(id)
    setInfoOpen(true)
    setSearchOpen(false)
    setQuery('')
    setSidebarOpen(false)
    sceneRef.current?.focus(id)
  }

  function chooseCatalog(body: CatalogSmallBody) {
    setShowIntroduction(false)
    setSelectedCatalog(body)
    setInfoOpen(true)
    setSearchOpen(false)
    setQuery('')
    setSidebarOpen(false)
    sceneRef.current?.focusCatalogBody(body)
  }

  function togglePinCatalog(body: CatalogSmallBody) {
    const exists = pinnedCatalog.some(b => b.id === body.id)
    if (exists) {
      setPinnedCatalog(prev => prev.filter(b => b.id !== body.id))
      sceneRef.current?.setCatalogBodyPinned(body.id, false)
    } else {
      setPinnedCatalog(prev => [...prev, body])
      sceneRef.current?.setCatalogBodyPinned(body.id, true)
    }
  }

  function toggleParentMoons(id: BodyId) {
    setCollapsedParents(prev => ({ ...prev, [id]: !prev[id] }))
  }

  function toggleGroup(key: string) {
    setCollapsedGroups(prev => ({ ...prev, [key]: !prev[key] }))
  }

  function toggleOrbitGroup(group: keyof OrbitFilter) {
    const next = { ...orbitFilter, [group]: !orbitFilter[group] }
    setOrbitFilter(next)
    sceneRef.current?.setOrbitFilter(next)
  }

  const dwarfPlanets = useMemo(() => bodiesByCategory('dwarf-planet'), [])
  const asteroids = useMemo(() => bodiesByCategory('asteroid'), [])
  const comets = useMemo(() => bodiesByCategory('comet'), [])
  const planetsAndSun = useMemo(() => [...bodiesByCategory('star'), ...bodiesByCategory('planet')], [])

  function updateDate(next: Date) {
    if (Number.isNaN(next.getTime())) return
    dateRef.current = next
    setDate(next)
    sceneRef.current?.setDate(next)
  }

  function resetNow() { setPlaying(false); updateDate(new Date()) }

  return (
    <main className="app">
      <div className="scene" ref={canvasRef} />
      <div className="scene-vignette" />

      <header className="topbar">
        <div className="brand" onClick={() => { sceneRef.current?.overview(); setShowIntroduction(true); setSelectedCatalog(null); setSelected('sun') }} role="button" tabIndex={0} onKeyDown={e => { if (e.key === 'Enter') { sceneRef.current?.overview(); setShowIntroduction(true); setSelectedCatalog(null); setSelected('sun') } }}>
          <span className="brand-mark"><span /></span>
          <span><strong>ORRERY</strong><small>SOLAR SYSTEM EXPLORER</small></span>
        </div>
        <div className="topbar-actions">
          <span className="prototype-pill"><span /> INTERACTIVE PROTOTYPE</span>
          <button className="icon-button mobile-menu" aria-label="Open explorer" onClick={() => setSidebarOpen(!sidebarOpen)}><Layers3 size={19} /></button>
        </div>
      </header>

      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`}>
        <div className="sidebar-heading"><span>EXPLORE</span><button className="icon-button mobile-close" aria-label="Close explorer" onClick={() => setSidebarOpen(false)}><X size={18} /></button></div>
        <div className="search-wrap">
          <Search size={18} />
          <input
            aria-label="Search celestial bodies"
            placeholder="Search planets, 450+ moons, 30k+ asteroids..."
            value={query}
            onFocus={() => { setSearchOpen(true); ensureCatalogLoaded() }}
            onChange={e => { setQuery(e.target.value); setSearchOpen(true); ensureCatalogLoaded() }}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                if (results[0]) choose(results[0])
                else if (minorMoonResults[0]) chooseCatalog(minorMoonResults[0])
                else if (catalogResults[0]) chooseCatalog(catalogResults[0])
              }
              if (e.key === 'Escape') setSearchOpen(false)
            }}
          />
          {query && <button aria-label="Clear search" onClick={() => setQuery('')}><X size={15} /></button>}
        </div>
        {searchOpen && query && <div className="search-results">
          {results.map(id => <button key={id} onClick={() => choose(id)}><span className="body-dot" style={{ background: bodyInfo[id].color }} />{bodyInfo[id].name}<small>{bodyInfo[id].kind}</small></button>)}
          {minorMoonResults.map(body => <button key={body.id} onClick={() => chooseCatalog(body)}><span className="body-dot" style={{ background: body.color }} />{body.label}<small>{body.parentId ? `${bodyInfo[body.parentId].name.toUpperCase()} MOON` : 'MOON'} · {radiusLabel(body.radiusKm)}</small></button>)}
          {catalogResults.map(body => <button key={body.id} onClick={() => chooseCatalog(body)}><span className="body-dot" style={{ background: body.color }} />{body.label}<small>{body.cls} · {radiusLabel(body.radiusKm)}</small></button>)}
          {(catalogState === 'loading' || minorMoonState === 'loading') && <div className="no-results">Loading JPL moons &amp; 30,800+ SBDB catalog…</div>}
          {!results.length && !minorMoonResults.length && !catalogResults.length && catalogState !== 'loading' && minorMoonState !== 'loading' && <div className="no-results">No matching body</div>}
        </div>}
        <div className="nav-section-title">OUR SOLAR SYSTEM <span>{bodyOrder.length} OBJECTS</span></div>
        <div className="body-list">
          {planetsAndSun.map(descriptor => {
            const id = descriptor.id
            const moons = moonsOf(id)
            const collapsed = !!collapsedParents[id]
            return (
              <div key={id} className="body-group">
                <div className="body-row-wrap">
                  <button className={`body-row ${selected === id ? 'active' : ''}`} onClick={() => choose(id)}>
                    <span className={`body-icon icon-${id}`} style={{ '--body-color': descriptor.color } as React.CSSProperties} />
                    <span>{descriptor.name}<small>{id === 'sun' ? 'STAR' : descriptor.kind}</small></span>
                    {selected === id && <span className="row-active-mark" />}
                  </button>
                  {moons.length > 0 && (
                    <button
                      className="moon-toggle"
                      aria-expanded={!collapsed}
                      aria-label={`${collapsed ? 'Show' : 'Hide'} ${descriptor.name} moons (${moons.length})`}
                      title={`${collapsed ? 'Show' : 'Hide'} ${moons.length} moon${moons.length === 1 ? '' : 's'}`}
                      onClick={() => toggleParentMoons(id)}
                    >
                      <span>{moons.length}</span>
                      {collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                    </button>
                  )}
                </div>
                {!collapsed && moons.map(moon => (
                  <button key={moon.id} className={`body-row ${!selectedCatalog && selected === moon.id ? 'active' : ''} moon-row`} onClick={() => choose(moon.id)}>
                    <span className={`body-icon icon-${moon.id}`} style={{ '--body-color': moon.color } as React.CSSProperties} />
                    <span>{moon.name}<small>{descriptor.name.toUpperCase()}’S MOON</small></span>
                    {!selectedCatalog && selected === moon.id && <span className="row-active-mark" />}
                  </button>
                ))}
                {!collapsed && (MINOR_MOON_COUNTS[id] ?? 0) > 0 && (() => {
                  const minorCount = MINOR_MOON_COUNTS[id]!
                  const expanded = !!showAllMoons[id]
                  const minorList = expanded && minorMoonIndex ? minorMoonIndex.byParent(id) : []
                  return <>
                    <button
                      className="moon-show-all"
                      aria-expanded={expanded}
                      onClick={() => toggleShowAllMoons(id)}
                    >
                      {expanded ? `Hide ${minorCount} minor moons` : `Show all (+${minorCount} moons)`}
                    </button>
                    {expanded && minorMoonState === 'loading' && <div className="moon-show-all-note">Loading JPL satellite catalog…</div>}
                    {expanded && minorList.map(moon => (
                      <button key={moon.id} className={`body-row ${selectedCatalog?.id === moon.id ? 'active' : ''} moon-row minor-moon-row`} onClick={() => chooseCatalog(moon)}>
                        <span className="body-icon minor-moon-icon" style={{ '--body-color': moon.color } as React.CSSProperties} />
                        <span>{moon.label}<small>{radiusLabel(moon.radiusKm)} · {moon.provisional ? 'PROVISIONAL' : 'MINOR MOON'}</small></span>
                        {selectedCatalog?.id === moon.id && <span className="row-active-mark" />}
                      </button>
                    ))}
                  </>
                })()}
              </div>
            )
          })}
          {[
            { key: 'dwarf-planets', label: 'DWARF PLANETS', items: dwarfPlanets },
            { key: 'asteroids', label: 'ASTEROIDS', items: asteroids },
            { key: 'comets', label: 'COMETS', items: comets },
          ].filter(group => group.items.length > 0).map(group => {
            const collapsed = !!collapsedGroups[group.key]
            return (
              <div key={group.key} className="nav-category">
                <button className="nav-category-toggle" aria-expanded={!collapsed} onClick={() => toggleGroup(group.key)}>
                  <span>{group.label}</span>
                  <span>{group.items.length} {collapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}</span>
                </button>
                {!collapsed && group.items.map(item => {
                  const moons = moonsOf(item.id)
                  const moonsCollapsed = !!collapsedParents[item.id]
                  return (
                    <div key={item.id} className="body-group">
                      <div className="body-row-wrap">
                        <button className={`body-row ${selected === item.id ? 'active' : ''}`} onClick={() => choose(item.id)}>
                          <span className={`body-icon icon-${item.id}`} style={{ '--body-color': item.color } as React.CSSProperties} />
                          <span>{item.name}<small>{item.kind}</small></span>
                          {selected === item.id && <span className="row-active-mark" />}
                        </button>
                        {moons.length > 0 && (
                          <button
                            className="moon-toggle"
                            aria-expanded={!moonsCollapsed}
                            aria-label={`${moonsCollapsed ? 'Show' : 'Hide'} ${item.name} moons (${moons.length})`}
                            title={`${moonsCollapsed ? 'Show' : 'Hide'} ${moons.length} moon${moons.length === 1 ? '' : 's'}`}
                            onClick={() => toggleParentMoons(item.id)}
                          >
                            <span>{moons.length}</span>
                            {moonsCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                          </button>
                        )}
                      </div>
                      {!moonsCollapsed && moons.map(moon => (
                        <button key={moon.id} className={`body-row ${!selectedCatalog && selected === moon.id ? 'active' : ''} moon-row`} onClick={() => choose(moon.id)}>
                          <span className={`body-icon icon-${moon.id}`} style={{ '--body-color': moon.color } as React.CSSProperties} />
                          <span>{moon.name}<small>{item.name.toUpperCase()}’S MOON</small></span>
                          {!selectedCatalog && selected === moon.id && <span className="row-active-mark" />}
                        </button>
                      ))}
                      {!moonsCollapsed && (MINOR_MOON_COUNTS[item.id] ?? 0) > 0 && (() => {
                        const minorCount = MINOR_MOON_COUNTS[item.id]!
                        const expanded = !!showAllMoons[item.id]
                        const minorList = expanded && minorMoonIndex ? minorMoonIndex.byParent(item.id) : []
                        return <>
                          <button
                            className="moon-show-all"
                            aria-expanded={expanded}
                            onClick={() => toggleShowAllMoons(item.id)}
                          >
                            {expanded ? `Hide ${minorCount} minor moons` : `Show all (+${minorCount} moons)`}
                          </button>
                          {expanded && minorMoonState === 'loading' && <div className="moon-show-all-note">Loading JPL satellite catalog…</div>}
                          {expanded && minorList.map(moon => (
                            <button key={moon.id} className={`body-row ${selectedCatalog?.id === moon.id ? 'active' : ''} moon-row minor-moon-row`} onClick={() => chooseCatalog(moon)}>
                              <span className="body-icon minor-moon-icon" style={{ '--body-color': moon.color } as React.CSSProperties} />
                              <span>{moon.label}<small>{radiusLabel(moon.radiusKm)} · {moon.provisional ? 'PROVISIONAL' : 'MINOR MOON'}</small></span>
                              {selectedCatalog?.id === moon.id && <span className="row-active-mark" />}
                            </button>
                          ))}
                        </>
                      })()}
                    </div>
                  )
                })}
              </div>
            )
          })}
          {pinnedCatalog.length > 0 && <div className="nav-category">
            <button className="nav-category-toggle" aria-expanded={!collapsedGroups.pinned} onClick={() => toggleGroup('pinned')}>
              <span>PINNED CATALOG</span>
              <span>{pinnedCatalog.length} {collapsedGroups.pinned ? <ChevronRight size={12} /> : <ChevronDown size={12} />}</span>
            </button>
            {!collapsedGroups.pinned && pinnedCatalog.map(body => (
              <div key={body.id} className="body-group">
                <div className="body-row-wrap">
                  <button className={`body-row ${selectedCatalog?.id === body.id ? 'active' : ''}`} onClick={() => chooseCatalog(body)}>
                    <span className="body-icon" style={{ '--body-color': body.color } as React.CSSProperties} />
                    <span>{body.label}<small>{body.kindLabel}</small></span>
                    {selectedCatalog?.id === body.id && <span className="row-active-mark" />}
                  </button>
                  <button className="moon-toggle" title={`Unpin ${body.label}`} aria-label={`Unpin ${body.label}`} onClick={() => togglePinCatalog(body)}><X size={12} /></button>
                </div>
              </div>
            ))}
          </div>}
        </div>
        <div className="sidebar-bottom"><span className="tiny-orbit" /> <span>Left drag to orbit <b>·</b> Right drag to turn / tilt nearby <b>·</b> Scroll to zoom</span></div>
      </aside>

      <div className="marker-layer" ref={markerLayerRef}>
        {bodyOrder.map(id => <button key={id} ref={element => { markerRefs.current[id] = element }} className={`marker ${!selectedCatalog && selected === id ? 'selected' : ''} marker-${id}`} onClick={() => choose(id)} aria-label={`Focus ${bodyInfo[id].name}`}>
          <span className="marker-point" style={{ '--body-color': bodyInfo[id].color } as CSSProperties} />
          <span className="marker-label">{bodyInfo[id].name}</span>
        </button>)}
        {dynamicMarkersList.map(body => <button key={body.id} ref={element => { markerRefs.current[body.id] = element }} className={`marker ${selectedCatalog?.id === body.id ? 'selected' : ''}`} onClick={() => chooseCatalog(body)} aria-label={`Focus ${body.label}`}>
          <span className="marker-point" style={{ '--body-color': body.color } as CSSProperties} />
          <span className="marker-label">{body.label}</span>
        </button>)}
      </div>

      {!selectedCatalog && selected === 'sun' && showIntroduction && <div className="scene-caption"><span className="eyebrow">THE COSMOS, AT YOUR FINGERTIPS</span><h1>Explore our<br /><em>Solar System.</em></h1><p>Travel through space and time. Discover the worlds that orbit our Sun.</p></div>}

      <div className="view-controls">
        <button title="Solar System overview" onClick={() => { sceneRef.current?.overview(); setShowIntroduction(true); setSelectedCatalog(null); setSelected('sun'); setInfoOpen(true) }}><Compass size={18} /> <span>Overview</span></button>
        <button title="Toggle orbit paths" className={showOrbits ? 'control-on' : ''} onClick={() => { sceneRef.current?.setOrbits(!showOrbits); setShowOrbits(!showOrbits) }}><Layers3 size={18} /> <span>Orbits</span></button>
        {showOrbits && <button title="Toggle moon orbit paths" className={`orbit-chip ${orbitFilter.moons ? 'control-on' : ''}`} onClick={() => toggleOrbitGroup('moons')}><span>Moons</span></button>}
        <button title="Toggle subtle Main Asteroid Belt, Jupiter Trojans, and Kuiper Belt dust" className={`orbit-chip ${showBelts ? 'control-on' : ''}`} onClick={() => { const next = !showBelts; setShowBelts(next); sceneRef.current?.setBelts(next) }}><span>Belts</span></button>
        {(dwarfPlanets.length > 0 || asteroids.length > 0 || comets.length > 0) && <button title="Show dwarf planets, asteroids, and comets in overview and orbits" className={`orbit-chip ${orbitFilter.smallBodies ? 'control-on' : ''}`} onClick={() => toggleOrbitGroup('smallBodies')}><span>Small Bodies</span></button>}
      </div>

      {infoOpen && selectedCatalog && (() => {
        const isMoon = Boolean(selectedCatalog.isMinorMoon && selectedCatalog.parentId && selectedCatalog.satelliteOrbit)
        const parentName = isMoon ? bodyInfo[selectedCatalog.parentId!].name : ''
        const positionText = isMoon
          ? (() => {
              const off = keplerianSatelliteOffset(selectedCatalog.satelliteOrbit!, date)
              const km = Math.hypot(off.x, off.y, off.z) * AU_KM
              return `${Math.round(km).toLocaleString()} km FROM ${parentName.toUpperCase()}`
            })()
          : (() => {
              const pos = heliocentricKeplerianPosition(selectedCatalog.elements, date)
              return `${Math.hypot(pos.x, pos.y, pos.z).toFixed(3)} AU FROM SUN`
            })()
        const isPinned = pinnedCatalog.some(b => b.id === selectedCatalog.id)
        const arch = archetypeLabel(previewArchetype(selectedCatalog))
        return <section className="info-card">
          <div className="info-top"><span className="eyebrow">{isMoon ? 'JPL SATELLITE CATALOG' : 'JPL SBDB CATALOG'}</span><button className="icon-button" aria-label="Close information panel" onClick={() => setInfoOpen(false)}><X size={17} /></button></div>
          <div className="info-title"><span className="info-planet" style={{ '--body-color': selectedCatalog.color } as React.CSSProperties} /><div><h2>{selectedCatalog.label}</h2><span>{selectedCatalog.kindLabel}</span></div></div>
          {isMoon
            ? <p>Dynamically loaded from NASA/JPL Solar System Dynamics orbiting {parentName} (a = {Math.round(selectedCatalog.satelliteOrbit!.aKm).toLocaleString()} km, e = {selectedCatalog.satelliteOrbit!.e.toFixed(3)}, i = {selectedCatalog.satelliteOrbit!.incDeg.toFixed(1)}°, P = {(selectedCatalog.periodDays ?? 0) < 10 ? (selectedCatalog.periodDays ?? 0).toFixed(2) : Math.round(selectedCatalog.periodDays ?? 0).toLocaleString()} d).</p>
            : <p>Dynamically loaded from the NASA/JPL Small-Body Database with observed Keplerian orbit (a = {selectedCatalog.elements.a.toFixed(3)} AU, e = {selectedCatalog.elements.e.toFixed(3)}, i = {selectedCatalog.elements.i.toFixed(1)}°).</p>}
          <div className="info-stat"><span>{selectedCatalog.observedDiameter ? 'MEAN RADIUS' : 'EST. RADIUS'}</span><strong>{radiusLabel(selectedCatalog.radiusKm)}</strong></div>
          <div className="info-stat"><span>POSITION</span><strong>{positionText}</strong></div>
          {selectedCatalog.rotPerHr > 0 && <div className="info-stat"><span>{isMoon ? 'EST. ROTATION' : 'ROTATION PERIOD'}</span><strong>{selectedCatalog.rotPerHr < 100 ? `${selectedCatalog.rotPerHr.toFixed(2)} h` : `${(selectedCatalog.rotPerHr / 24).toFixed(1)} d`}</strong></div>}
          {isMoon
            ? <div className="surface-source">Orbit &amp; data: <a href="https://ssd.jpl.nasa.gov/sats/elem/" target="_blank" rel="noreferrer">NASA/JPL SSD Satellite #{selectedCatalog.spkid}</a></div>
            : <div className="surface-source">Orbit &amp; data: <a href={`https://ssd.jpl.nasa.gov/tools/sbdb_lookup.html#/?sstr=${selectedCatalog.spkid}`} target="_blank" rel="noreferrer">NASA/JPL SBDB #{selectedCatalog.spkid}</a></div>}
          <div className="surface-source">Color: {selectedCatalog.specLabel} ({selectedCatalog.observedSpectrum ? 'observed taxonomy' : 'dynamical-group estimate'}; {selectedCatalog.observedAlbedo ? `measured p_V = ${selectedCatalog.albedo.toFixed(3)}` : `assumed p_V ≈ ${selectedCatalog.albedo.toFixed(2)}`}).</div>
          <div className="surface-source">Shape: procedural 3D {arch.toLowerCase()} deterministically seeded from NAIF/SPK ID and size · observed JPL orbit.</div>
          {selectedCatalog.visibilityLift > 0 && <div className="surface-source">Visibility: gentle documented brightness lift applied for dark surface (p_V ≈ {selectedCatalog.albedo.toFixed(3)}).</div>}
          <div className="info-actions">
            <button onClick={() => sceneRef.current?.focusCatalogBody(selectedCatalog)}><Focus size={16} /> Focus view</button>
            <button className="quiet" onClick={() => togglePinCatalog(selectedCatalog)}><Pin size={15} /> {isPinned ? 'Unpin' : 'Pin'}</button>
            {isMoon && selectedCatalog.parentId && <button className="quiet" onClick={() => choose(selectedCatalog.parentId!)}><ArrowLeft size={15} /> {parentName}</button>}
          </div>
        </section>
      })()}
      {infoOpen && !selectedCatalog && <section className="info-card">
        <div className="info-top"><span className="eyebrow">CURRENTLY EXPLORING</span><button className="icon-button" aria-label="Close information panel" onClick={() => setInfoOpen(false)}><X size={17} /></button></div>
        <div className="info-title"><span className={`info-planet icon-${selected}`} style={{ '--body-color': selectedInfo.color } as React.CSSProperties} /><div><h2>{selectedInfo.name}</h2><span>{selectedInfo.kind}</span></div></div>
        <p>{selectedInfo.description}</p>
        <div className="info-stat"><span>MEAN RADIUS</span><strong>{radiusLabel(selectedInfo.radiusKm)}</strong></div>
        <div className="info-stat"><span>POSITION</span><strong>{distanceLabel(selected, date)}</strong></div>
        {selected === 'venus' && <div className="terrain-controls">
          <div className="terrain-options"><button aria-pressed={venusSurfaceView} onClick={() => { const reveal = !venusSurfaceView; sceneRef.current?.setAtmosphereVisible('venus', !reveal); setVenusSurfaceView(reveal) }}>{venusSurfaceView ? 'Show atmosphere and clouds' : 'Reveal surface'}</button></div>
          <div className="surface-source">{venusSurfaceView ? 'Scientific surface view · atmosphere and clouds hidden' : 'Visible-light model · the cloud deck obscures the surface'}</div>
        </div>}
        {selected === 'titan' && <div className="terrain-controls">
          <div className="terrain-options"><button aria-pressed={titanSurfaceView} onClick={() => { const reveal = !titanSurfaceView; sceneRef.current?.setAtmosphereVisible('titan', !reveal); setTitanSurfaceView(reveal) }}>{titanSurfaceView ? 'Show atmosphere and haze' : 'Reveal surface'}</button></div>
          <div className="surface-source">{titanSurfaceView ? 'Scientific surface view · layered haze hidden' : 'Visible-light model · dense tholin haze obscures the surface'}</div>
        </div>}
        {isGiantBody(selected) && <div className="surface-source">Atmosphere &amp; rings: modeled clouds, haze, and {selected === 'saturn' ? 'C/B/A ring system' : selected === 'jupiter' ? 'halo, main, and gossamer dust rings' : selected === 'uranus' ? 'classical narrow dark rings (ζ through ε)' : 'Galle, Le Verrier, Lassell, Arago, and Adams ring arcs'} · illustrative motion<br /><a href={giantPlanetProfiles[selected].source} target="_blank" rel="noreferrer">NASA reference shape</a> · 1 bar level</div>}
        {selected === 'io' && <div className="surface-source">Volcanism: modeled night-side lava lakes at 18 Galileo/Juno hotspots (Loki, Pele, Tvashtar, Prometheus, etc.) and 6 persistent umbrella plumes · illustrative glow &amp; motion</div>}
        {selected === 'enceladus' && <div className="surface-source">Cryovolcanism: modeled persistent south-polar Tiger Stripe water-ice plumes (Alexandria, Cairo, Baghdad, Damascus Sulci) · illustrative motion</div>}
        {selected === 'triton' && <div className="surface-source">Cryovolcanism: modeled Voyager 2 south-polar nitrogen geysers (Mahilani, Hili, and southern cap vents) sheared into downwind trails · illustrative motion</div>}
        {selected === 'sun' && <div className="surface-source">Modeled <a href="https://science.nasa.gov/sun/facts/" target="_blank" rel="noreferrer">visible-light photosphere</a> and sunspots · corona and photographic glare enhanced for visibility</div>}
        {selected !== 'sun' && <div className="surface-source">Rotation: <a href={selected === 'earth' ? 'https://aa.usno.navy.mil/faq/GAST' : 'https://naif.jpl.nasa.gov/pub/naif/generic_kernels/pck/pck00011.tpc'} target="_blank" rel="noreferrer">{selected === 'earth' ? 'USNO sidereal time' : 'JPL NAIF planetary constants'}</a> · approximate</div>}
        {textureSources[selected] && !surfaceProfile && <div className="surface-source">Surface: <a href={textureSources[selected]!.page} target="_blank" rel="noreferrer">{textureSources[selected]!.label}</a> · {textureSources[selected]!.credit}</div>}
        {surfaceProfile && <>
          {surfaceColorStatus?.mode !== 'unavailable' && <div className="surface-source">Color: <a href={surfaceColorStatus?.mode === 'original' && !('fallbackColor' in surfaceProfile) ? textureSources[selected]!.page : surfaceProfile.colorSource.url} target="_blank" rel="noreferrer">{surfaceColorStatus?.mode === 'original' && !('fallbackColor' in surfaceProfile) ? textureSources[selected]!.label : surfaceProfile.colorSource.label}</a> · {surfaceColorStatus?.mode === 'original' && !('fallbackColor' in surfaceProfile) ? textureSources[selected]!.credit : surfaceProfile.colorSource.credit}</div>}
          {(!surfaceColorStatus || surfaceColorStatus.mode === 'compact' || ('fallbackColor' in surfaceProfile && surfaceColorStatus.mode === 'original')) && <div className="surface-source">{surfaceProfile.colorDescription}</div>}
          {(bodyRegistry[selected].visibilityLift ?? 0) > 0 && <div className="surface-source">Visibility: gentle documented brightness lift applied for low-albedo surface detail.</div>}
          {surfaceColorStatus?.message && <div role="status" className="surface-source">{surfaceColorStatus.message}</div>}
        </>}
        {(() => {
          const sb = smallBodyProfile(selected)
          if (!sb) return null
          const cp = cometProfile(selected)
          return <>
            <div className="surface-source">Shape: <a href={sb.shapeSource.url} target="_blank" rel="noreferrer">{sb.shapeSource.label}</a> · {sb.shapeSource.credit}</div>
            <div className="surface-source">{sb.shapeDescription}</div>
            {cp && <div className="surface-source">{cp.active ? 'Activity: Modeled solar-distance coma and tails · illustrative geometry' : 'Activity: Observed inactive interstellar body · no coma or tail'}</div>}
            {(sb.visibilityLift ?? 0) > 0 && <div className="surface-source">Visibility: gentle documented brightness lift applied for low-albedo surface (p_V ≈ {sb.albedo.toFixed(3)}).</div>}
            {cp && <div className="terrain-controls"><div className="terrain-options"><button onClick={() => { setPlaying(false); updateDate(new Date(cp.perihelionIso)); sceneRef.current?.focus(selected) }}>Jump to perihelion ({cp.perihelionIso.slice(0, 10)})</button></div></div>}
          </>
        })()}
        {selected !== 'earth' && !surfaceProfile && selected in surfaceTileSources && <div className="surface-source">Detail: <a href={surfaceTileSources[selected as TileBody].page} target="_blank" rel="noreferrer">{surfaceTileSources[selected as TileBody].label}</a> · {surfaceTileSources[selected as TileBody].credit}</div>}
        {isAtmosphereBody(selected) && <div className="surface-source">Atmosphere: <a href={atmosphereProfiles[selected].source} target="_blank" rel="noreferrer">{selected === 'earth' ? 'Modeled air and global clouds' : selected === 'mars' ? 'Modeled dust haze' : selected === 'titan' ? 'Modeled nitrogen air and layered haze' : selected === 'pluto' || selected === 'triton' ? 'Modeled tenuous nitrogen and blue haze' : 'Modeled dense air and clouds'}</a> · {selected === 'venus' || selected === 'titan' ? 'generated structure · illustrative motion' : selected === 'earth' ? 'fixed Blue Marble cloud mosaic' : 'fixed conditions'}</div>}

        {selected === 'earth' && <div className="terrain-controls">
          <div className="surface-source">Explore measured terrain</div>
          <div role="status" className="surface-source">{!terrainEnabled ? 'Terrain off' : regionalStatus?.ready ? 'Measured terrain' : regionalStatus?.failed ? 'Regional detail unavailable · showing fallback' : regionalStatus?.requests ? 'Loading regional relief…' : 'Terrain loads as you explore'}</div>
          <div className="terrain-options pilot-places">{pilotLocations.filter(p => p.body === selected).map(p => <button key={p.id} onClick={() => sceneRef.current?.pilot(p.id)}>{p.name}</button>)}</div>
          <div className="surface-source">Color: <a href={earthRenderProfile.colorSource.url} target="_blank" rel="noreferrer">NASA compact base composite</a> · {regionalStatus?.surface?.color === 'original' ? 'original fallback' : regionalStatus?.surface?.color === 'unavailable' ? 'unavailable · placeholder' : regionalStatus?.surface?.color === 'compact' ? 'loaded' : 'loading'}</div>
          <div className="surface-source">Materials & water: <a href="https://openfreemap.org/" target="_blank" rel="noreferrer">OpenFreeMap</a> · <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">© OpenMapTiles</a> · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a></div>
          <div role="status" className="surface-source">{regionalStatus?.surface?.vectors.ready ? 'Mapped local surfaces' : regionalStatus?.surface?.vectors.failed ? 'Local mapping unavailable · global fallback' : regionalStatus?.surface?.vectors.requests ? 'Loading mapped surfaces…' : 'Local mapping loads nearby'} · generated ground detail</div>
          <div className="surface-source">Global ocean outline: <a href="https://www.naturalearthdata.com/" target="_blank" rel="noreferrer">Natural Earth</a> · Clouds &amp; city lights: <a href="https://commons.wikimedia.org/wiki/File:Solarsystemscope_texture_8k_earth_clouds.jpg" target="_blank" rel="noreferrer">NASA Blue/Black Marble / Solar System Scope</a> (CC BY 4.0)</div>
          {regionalStatus?.surface?.water === 'unavailable' && <div role="status" className="surface-source">Global water mask unavailable · showing base composite</div>}
          <div className="surface-source">Elevation: <a href="https://mapterhorn.com/attribution/" target="_blank" rel="noreferrer">© Mapterhorn</a> · streamed terrain</div>
        </div>}
        {(isTerrainBody(selected) || selected === 'earth') && <div className="terrain-controls">
          {!surfaceProfile && <div className="terrain-options">
            <button aria-pressed={terrainEnabled} onClick={() => { sceneRef.current?.setTerrain(!terrainEnabled, selected); setTerrainSetting({ enabled: !terrainEnabled }) }}>Terrain {terrainEnabled ? 'on' : 'off'}</button>
            {selected === 'earth' && <button aria-pressed={terrainShadows} disabled={!terrainEnabled} onClick={() => { sceneRef.current?.setTerrainShadows(!terrainShadows, selected); setTerrainSetting({ shadows: !terrainShadows }) }}>Shadows {terrainShadows ? 'on' : 'off'}</button>}
            <label>Relief <select aria-label="Terrain relief" value={terrainExaggeration} disabled={!terrainEnabled} onChange={e => { const value = Number(e.target.value); sceneRef.current?.setTerrainExaggeration(value, selected); setTerrainSetting({ exaggeration: value }) }}><option value={1}>True scale</option><option value={4}>4× exaggerated</option></select></label>
          </div>}
          {selected !== 'earth' && !regionalStatus?.ready && <div role="status" className="surface-source">{terrainStatus.state === 'ready' ? (terrainStatus.failedTiles ? 'Terrain on · some detail unavailable' : terrainDescription ?? `Measured relief · ${terrainStatus.source && terrainStatus.source.resolution < 1000 ? `${Math.round(terrainStatus.source.resolution)} m` : `${((terrainStatus.source?.resolution ?? 0) / 1000).toFixed(1)} km`} source grid`) : terrainStatus.state === 'unavailable' ? 'Terrain unavailable · showing imagery' : terrainStatus.state === 'off' ? 'Terrain off · showing imagery' : terrainStatus.failedTiles ? 'Terrain unavailable · retrying' : 'Loading terrain…'}</div>}
          {terrainStatus.source && !regionalStatus?.ready && <div className="surface-source">Elevation: <a href={terrainStatus.source.url} target="_blank" rel="noreferrer">{terrainStatus.source.credit}</a>{terrainStatus.source.licenseUrl && <> · <a href={terrainStatus.source.licenseUrl} target="_blank" rel="noreferrer">License</a></>}</div>}
          {terrainStatus.source?.gaps && <div className="surface-source">Elevation gaps use the reference sphere without measured relief.</div>}
          {terrainStatus.source?.approximate && <div className="surface-source">Heights above the Martian areoid, shown on a mean-radius sphere.</div>}
        </div>}
        <div className="info-actions"><button onClick={() => { setShowIntroduction(false); sceneRef.current?.focus(selected) }}><Focus size={16} /> Focus view</button>{selected !== 'sun' && <button className="quiet" onClick={() => { choose(parentOf(selected)) }}><ArrowLeft size={16} /> {bodyInfo[parentOf(selected)].name}</button>}</div>
      </section>}
      {!infoOpen && <button className="reopen-info" onClick={() => setInfoOpen(true)}><Info size={17} /> Show details</button>}

      <footer className="timeline">
        <div className="timeline-label"><Clock3 size={17} /><span>TIME TRAVEL</span><span className="approx-note">POSITIONS ARE APPROXIMATE</span></div>
        <div className="timeline-main">
          <button className="play-button" aria-label={playing ? 'Pause time' : 'Play time'} onClick={() => setPlaying(!playing)}>{playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}</button>
          <div className="date-readout"><strong>{new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(date)}</strong><small>{date.toISOString().slice(11, 16)} UTC</small></div>
          <input className="date-input" aria-label="Set simulation date" type="date" min="1900-01-01" max="2049-12-31" value={date.toISOString().slice(0, 10)} onChange={e => updateDate(new Date(`${e.target.value}T12:00:00Z`))} />
          <div className="timeline-divider" />
          <label className="speed-select">SPEED <select aria-label="Simulation speed" value={speed} onChange={e => setSpeed(Number(e.target.value))}>{speedOptions.map(value => <option key={value} value={value}>{value} day{value === 1 ? '' : 's'}/sec</option>)}</select><ChevronDown size={14} /></label>
          <button className="now-button" onClick={resetNow}><RotateCcw size={15} /> Now</button>
        </div>
        <div className="timeline-source">Planet positions: <a href="https://ssd.jpl.nasa.gov/planets/approx_pos.html" target="_blank" rel="noreferrer">JPL approximate elements</a> (1800–2050) · Moons: simplified parent-relative orbit models · Sizes and distances use physical scale</div>
      </footer>
    </main>
  )
}
