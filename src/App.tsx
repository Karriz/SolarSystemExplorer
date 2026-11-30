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
import {
  OPT_IN_SATELLITE_CATEGORIES,
  loadConstellationSatellites,
  loadEarthSatelliteCatalog,
  type EarthSatellite,
  type EarthSatelliteCatalogIndex,
  type SatelliteCategory,
} from './spacecraft/earthSatellites'
import { defaultSatelliteCategoryFilter, type SatelliteCategoryFilter } from './spacecraft/SatelliteLayer'
import {
  loadSpaceProbeCatalog,
  type SpaceProbe,
  type SpaceProbeCatalogIndex,
} from './spacecraft/spaceProbes'
import {
  loadSurfaceMissionCatalog,
  type SurfaceMission,
  type SurfaceMissionCatalogIndex,
} from './spacecraft/surfaceMissions'
import {
  isMapVisibleLaunchSite,
  launchSiteColor,
  loadLaunchCatalog,
  type LaunchCatalogIndex,
  type LaunchSite,
} from './spacecraft/launchSites'
import { Sidebar } from './ui/Sidebar'
import { BodyInfoCard, CatalogInfoCard, LaunchSiteInfoCard, ProbeInfoCard, SatelliteInfoCard, SurfaceMissionInfoCard, type TerrainSettings } from './ui/InfoCard'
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
  const [satelliteIndex, setSatelliteIndex] = useState<EarthSatelliteCatalogIndex | null>(null)
  const [satelliteState, setSatelliteState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const [constellationState, setConstellationState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const [selectedSatellite, setSelectedSatellite] = useState<EarthSatellite | null>(null)
  const [hoveredSatellite, setHoveredSatellite] = useState<{ sat: EarthSatellite; x: number; y: number } | null>(null)
  const [pinnedSatellites, setPinnedSatellites] = useState<EarthSatellite[]>([])
  const [showSatellites, setShowSatellites] = useState(false)
  const [satelliteCategories, setSatelliteCategories] = useState<SatelliteCategoryFilter>(() => defaultSatelliteCategoryFilter())
  const [probeIndex, setProbeIndex] = useState<SpaceProbeCatalogIndex | null>(null)
  const [probeState, setProbeState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const [selectedProbe, setSelectedProbe] = useState<SpaceProbe | null>(null)
  const [pinnedProbes, setPinnedProbes] = useState<SpaceProbe[]>([])
  const [showProbes, setShowProbes] = useState(false)
  const [surfaceMissionIndex, setSurfaceMissionIndex] = useState<SurfaceMissionCatalogIndex | null>(null)
  const [surfaceMissionState, setSurfaceMissionState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const [selectedSurfaceMission, setSelectedSurfaceMission] = useState<SurfaceMission | null>(null)
  const [showSurfaceMissions, setShowSurfaceMissions] = useState(false)
  const [launchIndex, setLaunchIndex] = useState<LaunchCatalogIndex | null>(null)
  const [launchState, setLaunchState] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const [selectedLaunchSite, setSelectedLaunchSite] = useState<LaunchSite | null>(null)
  const [showLaunchSites, setShowLaunchSites] = useState(false)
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
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({ 'earth-satellites': true, 'space-probes': true, 'surface-missions': true, 'launch-sites': true })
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

  const satelliteMarkersList = useMemo(() => {
    const byId = new Map<string, EarthSatellite>()
    for (const s of pinnedSatellites) byId.set(s.id, s)
    if (selectedSatellite) byId.set(selectedSatellite.id, selectedSatellite)
    return [...byId.values()]
  }, [pinnedSatellites, selectedSatellite])

  const probeMarkersList = useMemo(() => {
    const byId = new Map<string, SpaceProbe>()
    if (showProbes && probeIndex) {
      for (const p of probeIndex.probes) byId.set(p.id, p)
    }
    for (const p of pinnedProbes) byId.set(p.id, p)
    if (selectedProbe) byId.set(selectedProbe.id, selectedProbe)
    return [...byId.values()]
  }, [showProbes, probeIndex, pinnedProbes, selectedProbe])

  const surfaceMarkersList = useMemo(() => {
    const byId = new Map<string, SurfaceMission>()
    if (showSurfaceMissions && surfaceMissionIndex) {
      for (const m of surfaceMissionIndex.missions) byId.set(m.id, m)
    }
    if (selectedSurfaceMission) byId.set(selectedSurfaceMission.id, selectedSurfaceMission)
    return [...byId.values()]
  }, [showSurfaceMissions, surfaceMissionIndex, selectedSurfaceMission])

  const launchMarkersList = useMemo(() => {
    const byId = new Map<string, LaunchSite>()
    if (showLaunchSites && launchIndex) {
      for (const s of launchIndex.sites) {
        if (isMapVisibleLaunchSite(s)) byId.set(s.id, s)
      }
    }
    if (selectedLaunchSite) byId.set(selectedLaunchSite.id, selectedLaunchSite)
    return [...byId.values()]
  }, [showLaunchSites, launchIndex, selectedLaunchSite])

  function ensureLaunchesLoaded() {
    if (launchIndex || launchState === 'loading') return
    setLaunchState('loading')
    loadLaunchCatalog()
      .then(index => {
        setLaunchIndex(index)
        setLaunchState('ready')
        sceneRef.current?.setLaunchCatalog(index)
      })
      .catch(() => setLaunchState('error'))
  }

  function ensureSurfaceMissionsLoaded() {
    if (surfaceMissionIndex || surfaceMissionState === 'loading') return
    setSurfaceMissionState('loading')
    loadSurfaceMissionCatalog()
      .then(index => {
        setSurfaceMissionIndex(index)
        setSurfaceMissionState('ready')
        sceneRef.current?.setSurfaceMissionCatalog(index)
      })
      .catch(() => setSurfaceMissionState('error'))
  }

  function ensureProbesLoaded() {
    if (probeIndex || probeState === 'loading') return
    setProbeState('loading')
    loadSpaceProbeCatalog()
      .then(index => {
        setProbeIndex(index)
        setProbeState('ready')
        sceneRef.current?.setProbeCatalog(index)
      })
      .catch(() => setProbeState('error'))
  }

  function ensureSatellitesLoaded() {
    if (satelliteIndex || satelliteState === 'loading') return
    setSatelliteState('loading')
    loadEarthSatelliteCatalog()
      .then(index => {
        setSatelliteIndex(index)
        setSatelliteState('ready')
        sceneRef.current?.setSatelliteCatalog(index)
      })
      .catch(() => setSatelliteState('error'))
  }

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
    explorer.onHoverSatellite = hover => setHoveredSatellite(hover)
    explorer.onSelectSatellite = sat => {
      setShowIntroduction(false)
      setSelectedCatalog(null)
      setSelectedProbe(null)
      setSelectedSatellite(sat)
      setSelected('earth')
      setInfoOpen(true)
      setSearchOpen(false)
      setQuery('')
      setSidebarOpen(false)
      explorer.focusEarthSatellite(sat)
    }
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
    setSelectedSatellite(null)
    setSelectedProbe(null)
    setSelectedSurfaceMission(null)
    setSelectedLaunchSite(null)
    setSelected(id)
    setInfoOpen(true)
    setSearchOpen(false)
    setQuery('')
    setSidebarOpen(false)
    sceneRef.current?.focus(id)
  }

  function chooseCatalog(body: CatalogSmallBody) {
    setShowIntroduction(false)
    setSelectedSatellite(null)
    setSelectedProbe(null)
    setSelectedSurfaceMission(null)
    setSelectedLaunchSite(null)
    setSelectedCatalog(body)
    setInfoOpen(true)
    setSearchOpen(false)
    setQuery('')
    setSidebarOpen(false)
    sceneRef.current?.focusCatalogBody(body)
  }

  function chooseSatellite(sat: EarthSatellite) {
    ensureSatellitesLoaded()
    setShowIntroduction(false)
    setSelectedCatalog(null)
    setSelectedProbe(null)
    setSelectedSurfaceMission(null)
    setSelectedLaunchSite(null)
    setSelectedSatellite(sat)
    setSelected('earth')
    setInfoOpen(true)
    setSearchOpen(false)
    setQuery('')
    setSidebarOpen(false)
    if (!showSatellites) {
      setShowSatellites(true)
      sceneRef.current?.setSatellitesVisible(true)
    }
    sceneRef.current?.focusEarthSatellite(sat)
  }

  function chooseProbe(probe: SpaceProbe) {
    ensureProbesLoaded()
    setShowIntroduction(false)
    setSelectedCatalog(null)
    setSelectedSatellite(null)
    setSelectedSurfaceMission(null)
    setSelectedLaunchSite(null)
    setSelectedProbe(probe)
    setSelected(probe.centerBody)
    setInfoOpen(true)
    setSearchOpen(false)
    setQuery('')
    setSidebarOpen(false)
    sceneRef.current?.focusSpaceProbe(probe)
  }

  function chooseSurfaceMission(mission: SurfaceMission) {
    ensureSurfaceMissionsLoaded()
    setShowIntroduction(false)
    setSelectedCatalog(null)
    setSelectedSatellite(null)
    setSelectedProbe(null)
    setSelectedLaunchSite(null)
    setSelectedSurfaceMission(mission)
    setSelected(mission.body)
    setInfoOpen(true)
    setSearchOpen(false)
    setQuery('')
    setSidebarOpen(false)
    if (!showSurfaceMissions) {
      setShowSurfaceMissions(true)
      sceneRef.current?.setSurfaceMissionsVisible(true)
    }
    sceneRef.current?.focusSurfaceMission(mission)
  }

  function chooseLaunchSite(site: LaunchSite) {
    ensureLaunchesLoaded()
    setShowIntroduction(false)
    setSelectedCatalog(null)
    setSelectedSatellite(null)
    setSelectedProbe(null)
    setSelectedSurfaceMission(null)
    setSelectedLaunchSite(site)
    setSelected('earth')
    setInfoOpen(true)
    setSearchOpen(false)
    setQuery('')
    setSidebarOpen(false)
    if (!showLaunchSites) {
      setShowLaunchSites(true)
      sceneRef.current?.setLaunchSitesVisible(true)
    }
    sceneRef.current?.focusLaunchSite(site)
  }

  function toggleLaunchSitesVisible() {
    const next = !showLaunchSites
    if (next) ensureLaunchesLoaded()
    setShowLaunchSites(next)
    sceneRef.current?.setLaunchSitesVisible(next)
  }

  function toggleSurfaceMissionsVisible() {
    const next = !showSurfaceMissions
    if (next) ensureSurfaceMissionsLoaded()
    setShowSurfaceMissions(next)
    sceneRef.current?.setSurfaceMissionsVisible(next)
  }

  function togglePinProbe(probe: SpaceProbe) {
    const exists = pinnedProbes.some(p => p.id === probe.id)
    if (exists) {
      setPinnedProbes(prev => prev.filter(p => p.id !== probe.id))
      sceneRef.current?.setSpaceProbePinned(probe, false)
    } else {
      setPinnedProbes(prev => [...prev, probe])
      sceneRef.current?.setSpaceProbePinned(probe, true)
    }
  }

  function toggleProbesVisible() {
    const next = !showProbes
    if (next) ensureProbesLoaded()
    setShowProbes(next)
    sceneRef.current?.setProbesVisible(next)
  }

  function togglePinSatellite(sat: EarthSatellite) {
    const exists = pinnedSatellites.some(s => s.id === sat.id)
    if (exists) {
      setPinnedSatellites(prev => prev.filter(s => s.id !== sat.id))
      sceneRef.current?.setEarthSatellitePinned(sat, false)
    } else {
      setPinnedSatellites(prev => [...prev, sat])
      sceneRef.current?.setEarthSatellitePinned(sat, true)
    }
  }

  function toggleSatellitesVisible() {
    const next = !showSatellites
    if (next) ensureSatellitesLoaded()
    setShowSatellites(next)
    sceneRef.current?.setSatellitesVisible(next)
  }

  function ensureConstellationsLoaded(indexOverride?: EarthSatelliteCatalogIndex) {
    const idx = indexOverride ?? satelliteIndex
    if (!idx || idx.constellationsLoaded || constellationState === 'loading') return
    setConstellationState('loading')
    loadConstellationSatellites(idx)
      .then(() => {
        setConstellationState('ready')
        sceneRef.current?.setSatelliteCatalog(idx)
      })
      .catch(() => setConstellationState('error'))
  }

  function toggleSatelliteCategory(cat: SatelliteCategory) {
    const turningOn = !satelliteCategories[cat]
    const next = { ...satelliteCategories, [cat]: turningOn }
    setSatelliteCategories(next)
    sceneRef.current?.setSatelliteCategoryFilter(next)
    if (turningOn && OPT_IN_SATELLITE_CATEGORIES.includes(cat)) {
      if (satelliteIndex) {
        ensureConstellationsLoaded(satelliteIndex)
      } else {
        setSatelliteState('loading')
        loadEarthSatelliteCatalog()
          .then(index => {
            setSatelliteIndex(index)
            setSatelliteState('ready')
            sceneRef.current?.setSatelliteCatalog(index)
            ensureConstellationsLoaded(index)
          })
          .catch(() => setSatelliteState('error'))
      }
    }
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
    setSelectedSatellite(null)
    setSelectedProbe(null)
    setSelectedSurfaceMission(null)
    setSelectedLaunchSite(null)
    setSelected('sun')
    if (keepInfoOpen) setInfoOpen(true)
  }

  return (
    <main className="app">
      <div className="scene" ref={canvasRef} />
      <div className="scene-vignette" />
      {hoveredSatellite && (
        <div
          className="satellite-hover-tip"
          style={{ transform: `translate3d(${hoveredSatellite.x + 14}px, ${hoveredSatellite.y - 12}px, 0)` }}
        >
          <span className="body-dot" style={{ background: hoveredSatellite.sat.color }} />
          <strong>{hoveredSatellite.sat.name}</strong>
          <small>{hoveredSatellite.sat.orbitRegime}</small>
        </div>
      )}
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
        selectedSatellite={selectedSatellite}
        selectedProbe={selectedProbe}
        selectedSurfaceMission={selectedSurfaceMission}
        selectedLaunchSite={selectedLaunchSite}
        pinnedCatalog={pinnedCatalog}
        pinnedSatellites={pinnedSatellites}
        pinnedProbes={pinnedProbes}
        query={query}
        searchOpen={searchOpen}
        catalogIndex={catalogIndex}
        catalogState={catalogState}
        minorMoonIndex={minorMoonIndex}
        minorMoonState={minorMoonState}
        satelliteIndex={satelliteIndex}
        satelliteState={satelliteState}
        constellationState={constellationState}
        probeIndex={probeIndex}
        probeState={probeState}
        surfaceMissionIndex={surfaceMissionIndex}
        surfaceMissionState={surfaceMissionState}
        launchIndex={launchIndex}
        launchState={launchState}
        showSatellites={showSatellites}
        showProbes={showProbes}
        showSurfaceMissions={showSurfaceMissions}
        showLaunchSites={showLaunchSites}
        satelliteCategories={satelliteCategories}
        collapsedParents={collapsedParents}
        collapsedGroups={collapsedGroups}
        showAllMoons={showAllMoons}
        onClose={() => setSidebarOpen(false)}
        onQueryChange={setQuery}
        onSearchOpenChange={setSearchOpen}
        onEnsureCatalogLoaded={ensureCatalogLoaded}
        onEnsureSatellitesLoaded={ensureSatellitesLoaded}
        onEnsureProbesLoaded={ensureProbesLoaded}
        onEnsureSurfaceMissionsLoaded={ensureSurfaceMissionsLoaded}
        onEnsureLaunchesLoaded={ensureLaunchesLoaded}
        onChoose={choose}
        onChooseCatalog={chooseCatalog}
        onChooseSatellite={chooseSatellite}
        onChooseProbe={chooseProbe}
        onChooseSurfaceMission={chooseSurfaceMission}
        onChooseLaunchSite={chooseLaunchSite}
        onTogglePinCatalog={togglePinCatalog}
        onTogglePinSatellite={togglePinSatellite}
        onToggleSatellites={toggleSatellitesVisible}
        onToggleProbes={toggleProbesVisible}
        onToggleSurfaceMissions={toggleSurfaceMissionsVisible}
        onToggleLaunchSites={toggleLaunchSitesVisible}
        onToggleSatelliteCategory={toggleSatelliteCategory}
        onToggleParentMoons={id => setCollapsedParents(prev => ({ ...prev, [id]: !prev[id] }))}
        onToggleGroup={key => setCollapsedGroups(prev => ({ ...prev, [key]: !prev[key] }))}
        onToggleShowAllMoons={toggleShowAllMoons}
      />

      <div className="marker-layer" ref={markerLayerRef}>
        {bodyOrder.map(id => (
          <button key={id} ref={element => { markerRefs.current[id] = element }} className={`marker ${!selectedCatalog && !selectedSatellite && !selectedProbe && selected === id ? 'selected' : ''} marker-${id}`} onClick={() => choose(id)} aria-label={`Focus ${bodyInfo[id].name}`}>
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
        {satelliteMarkersList.map(sat => (
          <button key={sat.id} ref={element => { markerRefs.current[sat.id] = element }} className={`marker ${selectedSatellite?.id === sat.id ? 'selected' : ''}`} onClick={() => chooseSatellite(sat)} aria-label={`Focus ${sat.name}`}>
            <span className="marker-point" style={{ '--body-color': sat.color } as CSSProperties} />
            <span className="marker-label">{sat.name}</span>
          </button>
        ))}
        {probeMarkersList.map(probe => (
          <button key={probe.id} ref={element => { markerRefs.current[probe.id] = element }} className={`marker ${selectedProbe?.id === probe.id ? 'selected' : ''}`} onClick={() => chooseProbe(probe)} aria-label={`Focus ${probe.name}`}>
            <span className="marker-point" style={{ '--body-color': probe.color } as CSSProperties} />
            <span className="marker-label">{probe.name}</span>
          </button>
        ))}
        {surfaceMarkersList.map(m => (
          <button key={m.id} ref={element => { markerRefs.current[m.id] = element }} className={`marker ${selectedSurfaceMission?.id === m.id ? 'selected' : ''}`} onClick={() => chooseSurfaceMission(m)} aria-label={`Fly to ${m.name}`}>
            <span className="marker-point" style={{ '--body-color': m.color } as CSSProperties} />
            <span className="marker-label">{m.name}</span>
          </button>
        ))}
        {launchMarkersList.map(site => (
          <button key={site.id} ref={element => { markerRefs.current[site.id] = element }} className={`marker ${selectedLaunchSite?.id === site.id ? 'selected' : ''}`} onClick={() => chooseLaunchSite(site)} aria-label={`Fly to ${site.name}`}>
            <span className="marker-point" style={{ '--body-color': launchSiteColor(site) } as CSSProperties} />
            <span className="marker-label">{site.upcomingCount > 0 ? `${site.name} (${site.upcomingCount})` : site.name}</span>
          </button>
        ))}
      </div>

      {!selectedCatalog && !selectedSatellite && !selectedProbe && !selectedSurfaceMission && !selectedLaunchSite && selected === 'sun' && showIntroduction && (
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
        <button title="Toggle active Earth satellites (CelesTrak OMM)" className={`orbit-chip ${showSatellites ? 'control-on' : ''}`} onClick={toggleSatellitesVisible}><span>Satellites</span></button>
        <button title="Toggle active deep-space probes (NASA/JPL Horizons)" className={`orbit-chip ${showProbes ? 'control-on' : ''}`} onClick={toggleProbesVisible}><span>Probes</span></button>
        <button title="Toggle planetary landing sites and rover tracks" className={`orbit-chip ${showSurfaceMissions ? 'control-on' : ''}`} onClick={toggleSurfaceMissionsVisible}><span>Landings</span></button>
        <button title="Toggle orbital launch sites and upcoming launch schedule (Launch Library 2)" className={`orbit-chip ${showLaunchSites ? 'control-on' : ''}`} onClick={toggleLaunchSitesVisible}><span>Launches</span></button>
      </div>

      {infoOpen && selectedLaunchSite && (
        <LaunchSiteInfoCard
          site={selectedLaunchSite}
          launches={launchIndex?.launchesForSite(selectedLaunchSite.id) ?? []}
          generatedAt={launchIndex?.generatedAt ?? ''}
          onClose={() => setInfoOpen(false)}
          onFocus={site => sceneRef.current?.focusLaunchSite(site)}
          onChooseEarth={() => choose('earth')}
        />
      )}
      {infoOpen && !selectedLaunchSite && selectedSurfaceMission && (
        <SurfaceMissionInfoCard
          mission={selectedSurfaceMission}
          onClose={() => setInfoOpen(false)}
          onFocus={m => sceneRef.current?.focusSurfaceMission(m)}
          onChooseBody={choose}
          onJumpDate={next => { setPlaying(false); updateDate(next) }}
        />
      )}
      {infoOpen && !selectedLaunchSite && !selectedSurfaceMission && selectedProbe && (
        <ProbeInfoCard
          probe={selectedProbe}
          date={date}
          isPinned={pinnedProbes.some(p => p.id === selectedProbe.id)}
          onClose={() => setInfoOpen(false)}
          onFocus={probe => sceneRef.current?.focusSpaceProbe(probe)}
          onTogglePin={togglePinProbe}
          onChooseBody={choose}
          onJumpDate={next => { setPlaying(false); updateDate(next); sceneRef.current?.focusSpaceProbe(selectedProbe) }}
        />
      )}
      {infoOpen && !selectedLaunchSite && !selectedSurfaceMission && !selectedProbe && selectedSatellite && (
        <SatelliteInfoCard
          satellite={selectedSatellite}
          date={date}
          isPinned={pinnedSatellites.some(s => s.id === selectedSatellite.id)}
          onClose={() => setInfoOpen(false)}
          onFocus={sat => sceneRef.current?.focusEarthSatellite(sat)}
          onTogglePin={togglePinSatellite}
          onChooseEarth={() => choose('earth')}
          onResetNow={() => { setPlaying(false); updateDate(new Date()) }}
        />
      )}
      {infoOpen && !selectedLaunchSite && !selectedSurfaceMission && !selectedProbe && !selectedSatellite && selectedCatalog && (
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
      {infoOpen && !selectedLaunchSite && !selectedSurfaceMission && !selectedProbe && !selectedSatellite && !selectedCatalog && (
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
