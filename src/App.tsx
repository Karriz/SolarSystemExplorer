import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Compass, Info, Layers3 } from 'lucide-react'
import { ExplorerScene, type OrbitFilter, type ScreenMarker } from './ExplorerScene'
import { bodyInfo, bodyOrder, satelliteParents, type BodyId } from './ephemeris'
import { bodiesByCategory } from './bodyRegistry'
import type { TerrainStatus } from './GlobeTerrainLayer'
import { isTerrainBody, type TerrainBody } from './terrain'
import type { RegionalMetrics } from './RegionalTerrainLayer'
import { pilotLocations } from './terrainPilot'
import type { SurfaceColorStatus } from './PlanetSurfaceRenderer'
import { isSolidSurfaceBody, type SolidSurfaceBody } from './planetRenderProfiles'
import {
  loadMinorMoonCatalog,
  loadSmallBodyCatalog,
  type CatalogSmallBody,
  type MinorMoonCatalogIndex,
  type SmallBodyCatalogIndex,
} from './SmallBodyCatalog'
import { Sidebar } from './ui/Sidebar'
import { BodyInfoCard, CatalogInfoCard, type TerrainSettings } from './ui/InfoCard'
import { Timeline } from './ui/Timeline'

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
  const [rangeEnded, setRangeEnded] = useState(false)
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
  const [contextLost, setContextLost] = useState(false)

  const [regionalStatuses, setRegionalStatuses] = useState<Partial<Record<'earth' | 'moon', RegionalMetrics>>>({})
  const [surfaceColorStatuses, setSurfaceColorStatuses] = useState<Partial<Record<SolidSurfaceBody, SurfaceColorStatus>>>({})
  const [terrainSettings, setTerrainSettings] = useState<Partial<Record<BodyId, TerrainSettings>>>({})
  const [terrainStatuses, setTerrainStatuses] = useState<Partial<Record<TerrainBody, TerrainStatus>>>({})

  const currentTerrainSettings = terrainSettings[selected] ?? { enabled: true, exaggeration: 1, shadows: true }
  const setTerrainSetting = (patch: Partial<TerrainSettings>) => setTerrainSettings(previous => ({
    ...previous, [selected]: { ...currentTerrainSettings, ...patch },
  }))
  const terrainStatus: TerrainStatus = terrainStatuses[selected as TerrainBody] ?? {
    body: isTerrainBody(selected) ? selected : 'moon',
    state: 'loading',
    loadedTiles: 0,
    failedTiles: 0,
  }

  const hasSmallBodies = useMemo(
    () => bodiesByCategory('dwarf-planet').length > 0 || bodiesByCategory('asteroid').length > 0 || bodiesByCategory('comet').length > 0,
    [],
  )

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
    const explorer = new ExplorerScene(
      canvasRef.current,
      (markers: ScreenMarker[]) => {
        for (const marker of markers) {
          const element = markerRefs.current[marker.id]
          if (!element) continue
          element.style.visibility = marker.visible ? 'visible' : 'hidden'
          if (marker.visible) element.style.transform = `translate3d(${marker.x - 12}px, ${marker.y - 12}px, 0)`
        }
      },
      status => setTerrainStatuses(previous => ({ ...previous, [status.body]: status })),
      (id, metrics) => setRegionalStatuses(previous => ({ ...previous, [id]: metrics })),
      (body, status) => setSurfaceColorStatuses(previous => ({ ...previous, [body]: status })),
    )
    explorer.setDate(dateRef.current)
    // Playback advances time inside the render loop every frame; React only
    // needs the readout, so throttle state updates to keep the UI cheap.
    let lastDateUi = 0
    explorer.onDateChange = (next, ended) => {
      dateRef.current = next
      const now = performance.now()
      if (ended || now - lastDateUi > 100) {
        lastDateUi = now
        setDate(next)
      }
      if (ended) {
        setPlaying(false)
        setRangeEnded(true)
      }
    }
    explorer.onContextLossChange = lost => setContextLost(lost)
    sceneRef.current = explorer

    // Explicitly opt-in diagnostic bridge for repeatable pilot browser tests.
    if (new URLSearchParams(location.search).has('terrainPilot')) {
      Object.assign(window, {
        terrainPilot: {
          location: (body: BodyId, lat: number, lon: number, altitude?: number) => { explorer.surfaceLocation(body, lat, lon, altitude); setSelected(body) },
          point: (lat: number, lon: number, altitude?: number) => { explorer.surfaceLocation('earth', lat, lon, altitude); setSelected('earth') },
          visit: (id: string, altitude?: number) => { explorer.pilot(id, altitude); const p = pilotLocations.find(p => p.id === id); if (p) setSelected(p.body) },
          sample: () => explorer.pilotImageSample(),
          metrics: () => explorer.pilotMetrics(),
          date: (iso: string) => { const next = new Date(iso); if (!Number.isNaN(next.getTime())) { explorer.setDate(next); dateRef.current = next; setDate(next) } },
          detail: (enabled: boolean) => { explorer.setSurfaceDetail(enabled) },
        },
      })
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
    return () => {
      markerLayer?.removeEventListener('wheel', forwardWheel)
      explorer.dispose()
      sceneRef.current = null
      if ('terrainPilot' in window) delete (window as unknown as Record<string, unknown>).terrainPilot
    }
  }, [])

  useEffect(() => {
    sceneRef.current?.setPlayback(playing ? speed : 0)
    // Show the exact instant playback stopped at (the readout is throttled).
    if (!playing) setDate(dateRef.current)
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

  function toggleOrbitGroup(group: keyof OrbitFilter) {
    const next = { ...orbitFilter, [group]: !orbitFilter[group] }
    setOrbitFilter(next)
    sceneRef.current?.setOrbitFilter(next)
  }

  function updateDate(next: Date) {
    if (Number.isNaN(next.getTime())) return
    setRangeEnded(false)
    dateRef.current = next
    setDate(next)
    sceneRef.current?.setDate(next)
  }

  function goOverview(keepInfoOpen = false) {
    sceneRef.current?.overview()
    setShowIntroduction(true)
    setSelectedCatalog(null)
    setSelected('sun')
    if (keepInfoOpen) setInfoOpen(true)
  }

  return (
    <main className="app">
      <div className="scene" ref={canvasRef} />
      <div className="scene-vignette" />
      {contextLost && (
        <div className="context-lost-overlay" role="alert">
          <div>
            <strong>3D graphics context paused</strong>
            <p>The browser temporarily released the graphics context. Waiting to restore, or reload to continue.</p>
            <button onClick={() => window.location.reload()}>Reload view</button>
          </div>
        </div>
      )}

      <header className="topbar">
        <div className="brand" onClick={() => goOverview()} role="button" tabIndex={0} onKeyDown={e => { if (e.key === 'Enter') goOverview() }}>
          <span className="brand-mark"><span /></span>
          <span><strong>ORRERY</strong><small>SOLAR SYSTEM EXPLORER</small></span>
        </div>
        <div className="topbar-actions">
          <button className="icon-button mobile-menu" aria-label="Open explorer" onClick={() => setSidebarOpen(!sidebarOpen)}><Layers3 size={19} /></button>
        </div>
      </header>

      <Sidebar
        open={sidebarOpen}
        selected={selected}
        selectedCatalog={selectedCatalog}
        pinnedCatalog={pinnedCatalog}
        query={query}
        searchOpen={searchOpen}
        catalogIndex={catalogIndex}
        catalogState={catalogState}
        minorMoonIndex={minorMoonIndex}
        minorMoonState={minorMoonState}
        collapsedParents={collapsedParents}
        collapsedGroups={collapsedGroups}
        showAllMoons={showAllMoons}
        onClose={() => setSidebarOpen(false)}
        onQueryChange={setQuery}
        onSearchOpenChange={setSearchOpen}
        onEnsureCatalogLoaded={ensureCatalogLoaded}
        onChoose={choose}
        onChooseCatalog={chooseCatalog}
        onTogglePinCatalog={togglePinCatalog}
        onToggleParentMoons={id => setCollapsedParents(prev => ({ ...prev, [id]: !prev[id] }))}
        onToggleGroup={key => setCollapsedGroups(prev => ({ ...prev, [key]: !prev[key] }))}
        onToggleShowAllMoons={toggleShowAllMoons}
      />

      <div className="marker-layer" ref={markerLayerRef}>
        {bodyOrder.map(id => (
          <button key={id} ref={element => { markerRefs.current[id] = element }} className={`marker ${!selectedCatalog && selected === id ? 'selected' : ''} marker-${id}`} onClick={() => choose(id)} aria-label={`Focus ${bodyInfo[id].name}`}>
            <span className="marker-point" style={{ '--body-color': bodyInfo[id].color } as CSSProperties} />
            <span className="marker-label">{bodyInfo[id].name}</span>
          </button>
        ))}
        {dynamicMarkersList.map(body => (
          <button key={body.id} ref={element => { markerRefs.current[body.id] = element }} className={`marker ${selectedCatalog?.id === body.id ? 'selected' : ''}`} onClick={() => chooseCatalog(body)} aria-label={`Focus ${body.label}`}>
            <span className="marker-point" style={{ '--body-color': body.color } as CSSProperties} />
            <span className="marker-label">{body.label}</span>
          </button>
        ))}
      </div>

      {!selectedCatalog && selected === 'sun' && showIntroduction && (
        <div className="scene-caption">
          <span className="eyebrow">THE COSMOS, AT YOUR FINGERTIPS</span>
          <h1>Explore our<br /><em>Solar System.</em></h1>
          <p>Travel through space and time. Discover the worlds that orbit our Sun.</p>
        </div>
      )}

      <div className="view-controls">
        <button title="Solar System overview" onClick={() => goOverview(true)}><Compass size={18} /> <span>Overview</span></button>
        <button title="Toggle orbit paths" className={showOrbits ? 'control-on' : ''} onClick={() => { sceneRef.current?.setOrbits(!showOrbits); setShowOrbits(!showOrbits) }}><Layers3 size={18} /> <span>Orbits</span></button>
        {showOrbits && <button title="Toggle moon orbit paths" className={`orbit-chip ${orbitFilter.moons ? 'control-on' : ''}`} onClick={() => toggleOrbitGroup('moons')}><span>Moons</span></button>}
        <button title="Toggle subtle Main Asteroid Belt, Jupiter Trojans, and Kuiper Belt dust" className={`orbit-chip ${showBelts ? 'control-on' : ''}`} onClick={() => { const next = !showBelts; setShowBelts(next); sceneRef.current?.setBelts(next) }}><span>Belts</span></button>
        {hasSmallBodies && <button title="Show dwarf planets, asteroids, and comets in overview and orbits" className={`orbit-chip ${orbitFilter.smallBodies ? 'control-on' : ''}`} onClick={() => toggleOrbitGroup('smallBodies')}><span>Small Bodies</span></button>}
      </div>

      {infoOpen && selectedCatalog && (
        <CatalogInfoCard
          body={selectedCatalog}
          date={date}
          isPinned={pinnedCatalog.some(b => b.id === selectedCatalog.id)}
          onClose={() => setInfoOpen(false)}
          onFocus={body => sceneRef.current?.focusCatalogBody(body)}
          onTogglePin={togglePinCatalog}
          onChooseParent={choose}
        />
      )}
      {infoOpen && !selectedCatalog && (
        <BodyInfoCard
          selected={selected}
          date={date}
          venusSurfaceView={venusSurfaceView}
          titanSurfaceView={titanSurfaceView}
          regionalStatus={regionalStatuses[selected as 'earth' | 'moon']}
          surfaceColorStatus={isSolidSurfaceBody(selected) ? surfaceColorStatuses[selected] : undefined}
          terrainStatus={terrainStatus}
          terrainSettings={currentTerrainSettings}
          onClose={() => setInfoOpen(false)}
          onFocus={id => { setShowIntroduction(false); sceneRef.current?.focus(id) }}
          onChoose={choose}
          onToggleVenusSurface={() => { const reveal = !venusSurfaceView; sceneRef.current?.setAtmosphereVisible('venus', !reveal); setVenusSurfaceView(reveal) }}
          onToggleTitanSurface={() => { const reveal = !titanSurfaceView; sceneRef.current?.setAtmosphereVisible('titan', !reveal); setTitanSurfaceView(reveal) }}
          onJumpToPerihelion={iso => { setPlaying(false); updateDate(new Date(iso)); sceneRef.current?.focus(selected) }}
          onPilot={id => sceneRef.current?.pilot(id)}
          onToggleTerrain={() => { sceneRef.current?.setTerrain(!currentTerrainSettings.enabled, selected); setTerrainSetting({ enabled: !currentTerrainSettings.enabled }) }}
          onToggleTerrainShadows={() => { sceneRef.current?.setTerrainShadows(!currentTerrainSettings.shadows, selected); setTerrainSetting({ shadows: !currentTerrainSettings.shadows }) }}
          onTerrainExaggeration={value => { sceneRef.current?.setTerrainExaggeration(value, selected); setTerrainSetting({ exaggeration: value }) }}
        />
      )}
      {!infoOpen && <button className="reopen-info" onClick={() => setInfoOpen(true)}><Info size={17} /> Show details</button>}

      <Timeline
        date={date}
        playing={playing}
        speed={speed}
        rangeEnded={rangeEnded}
        onTogglePlay={() => { setRangeEnded(false); setPlaying(p => !p) }}
        onDateChange={updateDate}
        onSpeedChange={setSpeed}
        onResetNow={() => { setPlaying(false); updateDate(new Date()) }}
      />
    </main>
  )
}
