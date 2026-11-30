import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Info } from 'lucide-react'
import { ExplorerScene, type OrbitFilter, type ScreenMarker } from './ExplorerScene'
import { bodyInfo, bodyOrder, satelliteParents, type BodyId } from './ephemeris'
import { bodiesByCategory, bodyRegistry, moonsOf } from './bodyRegistry'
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
import { TopToolbar } from './ui/TopToolbar'
import { BodyInfoCard, CatalogInfoCard, LaunchSiteInfoCard, ProbeInfoCard, SatelliteInfoCard, SurfaceMissionInfoCard, type TerrainSettings } from './ui/InfoCard'
import { Timeline } from './ui/Timeline'
import { computeRangeForPreset, ensureDateInRange, type TimeRangePresetId, type TimeRangeState } from './ui/timeRange'

function isMobileViewport(): boolean {
  return typeof window !== 'undefined' && window.innerWidth <= 760
}

export default function App() {
  const canvasRef = useRef<HTMLDivElement>(null)
  const markerLayerRef = useRef<HTMLDivElement>(null)
  const sceneRef = useRef<ExplorerScene | null>(null)
  const markerRefs = useRef({} as Record<string, HTMLButtonElement | null>)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const dateRef = useRef(new Date())
  const wasPlayingBeforeScrubRef = useRef(false)

  const [date, setDate] = useState(dateRef.current)
  const [timeRange, setTimeRange] = useState<TimeRangeState>(() =>
    computeRangeForPreset('30d', dateRef.current.getTime()),
  )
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
  const [venusSurfaceView, setVenusSurfaceView] = useState(false)
  const [titanSurfaceView, setTitanSurfaceView] = useState(false)
  const [earthFeatures, setEarthFeatures] = useState(true)
  const [playing, setPlaying] = useState(false)
  const [rangeEnded, setRangeEnded] = useState(false)
  const [speed, setSpeed] = useState(1)
  const [direction, setDirection] = useState<1 | -1>(1)
  const [showOrbits, setShowOrbits] = useState(true)
  const [showLabels, setShowLabels] = useState(true)
  const [showBelts, setShowBelts] = useState(true)
  const [orbitFilter, setOrbitFilter] = useState<OrbitFilter>({ planets: true, dwarfPlanets: true, moons: true, smallBodies: false })
  const [collapsedParents, setCollapsedParents] = useState<Partial<Record<BodyId, boolean>>>(() => {
    const initial: Partial<Record<BodyId, boolean>> = {}
    for (const id of bodyOrder) {
      if (moonsOf(id).length > 0) initial[id] = true
    }
    return initial
  })
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({
    planets: false,
    'dwarf-planets': true,
    asteroids: true,
    comets: true,
    'earth-satellites': true,
    'space-probes': true,
    'surface-missions': true,
    'launch-sites': true,
  })
  const [query, setQuery] = useState('')
  const [searchOpen, setSearchOpen] = useState(false)
  const [infoOpen, setInfoOpen] = useState(true)
  const [sidebarOpen, setSidebarOpen] = useState(() => !isMobileViewport())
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
    () => bodiesByCategory('asteroid').length > 0 || bodiesByCategory('comet').length > 0,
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
        const seen = new Set<string>()
        for (const marker of markers) {
          seen.add(marker.id)
          const element = markerRefs.current[marker.id]
          if (!element) continue
          element.style.visibility = marker.visible ? 'visible' : 'hidden'
          if (marker.visible) {
            element.style.transform = `translate3d(${marker.x - 12}px, ${marker.y - 12}px, 0)`
            element.dataset.placement = marker.placement
            element.classList.toggle('label-hidden', !marker.showLabel)
            element.classList.toggle('point-hidden', !marker.showPoint)
          }
        }
        for (const [id, element] of Object.entries(markerRefs.current)) {
          if (element && !seen.has(id)) {
            element.style.visibility = 'hidden'
          }
        }
      },
      status => setTerrainStatuses(previous => ({ ...previous, [status.body]: status })),
      (id, metrics) => setRegionalStatuses(previous => ({ ...previous, [id]: metrics })),
      (body, status) => setSurfaceColorStatuses(previous => ({ ...previous, [body]: status })),
    )
    explorer.setDate(dateRef.current)
    let lastDateUi = 0
    explorer.onDateChange = (next, ended) => {
      dateRef.current = next
      const now = performance.now()
      if (ended || now - lastDateUi > 100) {
        lastDateUi = now
        setDate(next)
        setTimeRange(prev => ensureDateInRange(prev, next.getTime()))
      }
      if (ended) {
        setPlaying(false)
        setRangeEnded(true)
      }
    }
    explorer.onContextLossChange = lost => setContextLost(lost)
    explorer.onHoverSatellite = hover => setHoveredSatellite(hover)
    explorer.onSelectSatellite = sat => {
      setSelectedCatalog(null)
      setSelectedProbe(null)
      setSelectedSurfaceMission(null)
      setSelectedLaunchSite(null)
      setSelectedSatellite(sat)
      setSelected('earth')
      setInfoOpen(true)
      setSearchOpen(false)
      setQuery('')
      if (isMobileViewport()) setSidebarOpen(false)
      explorer.focusEarthSatellite(sat)
    }
    sceneRef.current = explorer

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
    sceneRef.current?.setPlayback(playing ? speed * direction : 0)
    if (!playing) setDate(dateRef.current)
  }, [playing, speed, direction])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      const tag = target?.tagName
      const isEditable = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable
      if (event.key === '/' && !isEditable && !event.metaKey && !event.ctrlKey) {
        event.preventDefault()
        setSidebarOpen(true)
        requestAnimationFrame(() => searchInputRef.current?.focus())
      } else if ((event.key === 'l' || event.key === 'L') && !isEditable && !event.metaKey && !event.ctrlKey && !event.altKey) {
        event.preventDefault()
        setShowLabels(v => !v)
      } else if (event.code === 'Space' && !isEditable && tag !== 'BUTTON') {
        event.preventDefault()
        setRangeEnded(false)
        setPlaying(p => !p)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  function closeMobileSidebar() {
    if (isMobileViewport()) setSidebarOpen(false)
  }

  function choose(id: BodyId) {
    const parent = satelliteParents[id]
    if (parent && collapsedParents[parent]) {
      setCollapsedParents(prev => ({ ...prev, [parent]: false }))
    }
    setSelectedCatalog(null)
    setSelectedSatellite(null)
    setSelectedProbe(null)
    setSelectedSurfaceMission(null)
    setSelectedLaunchSite(null)
    setSelected(id)
    setInfoOpen(true)
    setSearchOpen(false)
    setQuery('')
    closeMobileSidebar()
    sceneRef.current?.focus(id)
  }

  function chooseCatalog(body: CatalogSmallBody) {
    setSelectedSatellite(null)
    setSelectedProbe(null)
    setSelectedSurfaceMission(null)
    setSelectedLaunchSite(null)
    setSelectedCatalog(body)
    setInfoOpen(true)
    setSearchOpen(false)
    setQuery('')
    closeMobileSidebar()
    sceneRef.current?.focusCatalogBody(body)
  }

  function chooseSatellite(sat: EarthSatellite) {
    ensureSatellitesLoaded()
    setSelectedCatalog(null)
    setSelectedProbe(null)
    setSelectedSurfaceMission(null)
    setSelectedLaunchSite(null)
    setSelectedSatellite(sat)
    setSelected('earth')
    setInfoOpen(true)
    setSearchOpen(false)
    setQuery('')
    closeMobileSidebar()
    if (!showSatellites) {
      setShowSatellites(true)
      sceneRef.current?.setSatellitesVisible(true)
    }
    sceneRef.current?.focusEarthSatellite(sat)
  }

  function chooseProbe(probe: SpaceProbe) {
    ensureProbesLoaded()
    setSelectedCatalog(null)
    setSelectedSatellite(null)
    setSelectedSurfaceMission(null)
    setSelectedLaunchSite(null)
    setSelectedProbe(probe)
    setSelected(probe.centerBody)
    setInfoOpen(true)
    setSearchOpen(false)
    setQuery('')
    closeMobileSidebar()
    sceneRef.current?.focusSpaceProbe(probe)
  }

  function chooseSurfaceMission(mission: SurfaceMission) {
    ensureSurfaceMissionsLoaded()
    setSelectedCatalog(null)
    setSelectedSatellite(null)
    setSelectedProbe(null)
    setSelectedLaunchSite(null)
    setSelectedSurfaceMission(mission)
    setSelected(mission.body)
    setInfoOpen(true)
    setSearchOpen(false)
    setQuery('')
    closeMobileSidebar()
    if (!showSurfaceMissions) {
      setShowSurfaceMissions(true)
      sceneRef.current?.setSurfaceMissionsVisible(true)
    }
    sceneRef.current?.focusSurfaceMission(mission)
  }

  function chooseLaunchSite(site: LaunchSite) {
    ensureLaunchesLoaded()
    setSelectedCatalog(null)
    setSelectedSatellite(null)
    setSelectedProbe(null)
    setSelectedSurfaceMission(null)
    setSelectedLaunchSite(site)
    setSelected('earth')
    setInfoOpen(true)
    setSearchOpen(false)
    setQuery('')
    closeMobileSidebar()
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
    setTimeRange(prev => ensureDateInRange(prev, next.getTime()))
    sceneRef.current?.setDate(next)
  }

  function selectRangePreset(preset: Exclude<TimeRangePresetId, 'custom'>) {
    setTimeRange(computeRangeForPreset(preset, dateRef.current.getTime()))
  }

  function setCustomRange(nextRange: TimeRangeState) {
    setTimeRange(nextRange)
    const currentMs = dateRef.current.getTime()
    if (currentMs < nextRange.startMs) updateDate(new Date(nextRange.startMs))
    else if (currentMs > nextRange.endMs) updateDate(new Date(nextRange.endMs))
  }

  function goOverview(keepInfoOpen = false) {
    sceneRef.current?.overview()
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
            <p>Waiting to restore the WebGL context, or reload to continue.</p>
            <button type="button" onClick={() => window.location.reload()}>Reload</button>
          </div>
        </div>
      )}

      <TopToolbar
        sidebarOpen={sidebarOpen}
        showLabels={showLabels}
        showOrbits={showOrbits}
        orbitFilter={orbitFilter}
        showBelts={showBelts}
        hasSmallBodies={hasSmallBodies}
        showSatellites={showSatellites}
        satelliteCategories={satelliteCategories}
        constellationState={constellationState}
        showProbes={showProbes}
        showSurfaceMissions={showSurfaceMissions}
        showLaunchSites={showLaunchSites}
        onToggleSidebar={() => setSidebarOpen(o => !o)}
        onOverview={() => goOverview(true)}
        onToggleLabels={() => setShowLabels(v => !v)}
        onToggleOrbits={() => { sceneRef.current?.setOrbits(!showOrbits); setShowOrbits(!showOrbits) }}
        onToggleOrbitGroup={toggleOrbitGroup}
        onToggleBelts={() => { const next = !showBelts; setShowBelts(next); sceneRef.current?.setBelts(next) }}
        onToggleSatellites={toggleSatellitesVisible}
        onToggleSatelliteCategory={toggleSatelliteCategory}
        onToggleProbes={toggleProbesVisible}
        onToggleSurfaceMissions={toggleSurfaceMissionsVisible}
        onToggleLaunchSites={toggleLaunchSitesVisible}
      />

      <Sidebar
        open={sidebarOpen}
        searchInputRef={searchInputRef}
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
        onOverview={() => goOverview()}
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

      <div className={`marker-layer ${showLabels ? '' : 'markers-hidden'}`} ref={markerLayerRef}>
        {bodyOrder.map(id => {
          const cat = bodyRegistry[id].category
          const tierClass =
            cat === 'star' || cat === 'planet'
              ? 'marker-tier-primary'
              : cat === 'dwarf-planet' || cat === 'moon'
                ? 'marker-tier-secondary'
                : 'marker-kind-small'
          return (
            <button key={id} type="button" ref={element => { markerRefs.current[id] = element }} className={`marker ${tierClass} ${!selectedCatalog && !selectedSatellite && !selectedProbe && !selectedSurfaceMission && !selectedLaunchSite && selected === id ? 'selected' : ''} marker-${id}`} onClick={() => choose(id)} aria-label={`Focus ${bodyInfo[id].name}`}>
              <span className="marker-point" style={{ '--body-color': bodyInfo[id].color } as CSSProperties} />
              <span className="marker-label">{bodyInfo[id].name}</span>
            </button>
          )
        })}
        {dynamicMarkersList.map(body => (
          <button key={body.id} type="button" ref={element => { markerRefs.current[body.id] = element }} className={`marker marker-kind-small ${selectedCatalog?.id === body.id ? 'selected' : ''}`} onClick={() => chooseCatalog(body)} aria-label={`Focus ${body.label}`}>
            <span className="marker-point" style={{ '--body-color': body.color } as CSSProperties} />
            <span className="marker-label">{body.label}</span>
          </button>
        ))}
        {satelliteMarkersList.map(sat => (
          <button key={sat.id} type="button" ref={element => { markerRefs.current[sat.id] = element }} className={`marker marker-kind-craft ${selectedSatellite?.id === sat.id ? 'selected' : ''}`} onClick={() => chooseSatellite(sat)} aria-label={`Focus ${sat.name}`}>
            <span className="marker-point" style={{ '--body-color': sat.color } as CSSProperties} />
            <span className="marker-label">{sat.name}</span>
          </button>
        ))}
        {probeMarkersList.map(probe => (
          <button key={probe.id} type="button" ref={element => { markerRefs.current[probe.id] = element }} className={`marker marker-kind-craft ${selectedProbe?.id === probe.id ? 'selected' : ''}`} onClick={() => chooseProbe(probe)} aria-label={`Focus ${probe.name}`}>
            <span className="marker-point" style={{ '--body-color': probe.color } as CSSProperties} />
            <span className="marker-label">{probe.name}</span>
          </button>
        ))}
        {surfaceMarkersList.map(m => (
          <button key={m.id} type="button" ref={element => { markerRefs.current[m.id] = element }} className={`marker marker-kind-surface ${selectedSurfaceMission?.id === m.id ? 'selected' : ''}`} onClick={() => chooseSurfaceMission(m)} aria-label={`Focus ${m.name}`}>
            <span className="marker-point" style={{ '--body-color': m.color } as CSSProperties} />
            <span className="marker-label">{m.name}</span>
          </button>
        ))}
        {launchMarkersList.map(site => (
          <button key={site.id} type="button" ref={element => { markerRefs.current[site.id] = element }} className={`marker marker-kind-launch ${selectedLaunchSite?.id === site.id ? 'selected' : ''}`} onClick={() => chooseLaunchSite(site)} aria-label={`Focus ${site.name}`}>
            <span className="marker-point" style={{ '--body-color': launchSiteColor(site) } as CSSProperties} />
            <span className="marker-label">{site.upcomingCount > 0 ? `${site.name} (${site.upcomingCount})` : site.name}</span>
          </button>
        ))}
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
          onFocus={id => sceneRef.current?.focus(id)}
          onChoose={choose}
          onToggleVenusSurface={() => { const reveal = !venusSurfaceView; sceneRef.current?.setAtmosphereVisible('venus', !reveal); setVenusSurfaceView(reveal) }}
          onToggleTitanSurface={() => { const reveal = !titanSurfaceView; sceneRef.current?.setAtmosphereVisible('titan', !reveal); setTitanSurfaceView(reveal) }}
          onJumpToPerihelion={iso => { setPlaying(false); updateDate(new Date(iso)); sceneRef.current?.focus(selected) }}
          onPilot={id => sceneRef.current?.pilot(id)}
          onToggleTerrain={() => { sceneRef.current?.setTerrain(!currentTerrainSettings.enabled, selected); setTerrainSetting({ enabled: !currentTerrainSettings.enabled }) }}
          onToggleTerrainShadows={() => { sceneRef.current?.setTerrainShadows(!currentTerrainSettings.shadows, selected); setTerrainSetting({ shadows: !currentTerrainSettings.shadows }) }}
          earthFeatures={earthFeatures}
          onToggleEarthFeatures={() => { const next = !earthFeatures; setEarthFeatures(next); sceneRef.current?.setEarthFeaturesEnabled(next) }}
          onTerrainExaggeration={value => { sceneRef.current?.setTerrainExaggeration(value, selected); setTerrainSetting({ exaggeration: value }) }}
        />
      )}
      {!infoOpen && (
        <button type="button" className="reopen-info" onClick={() => setInfoOpen(true)}>
          <Info size={15} />
          <span>Details</span>
        </button>
      )}

      <Timeline
        date={date}
        playing={playing}
        speed={speed}
        direction={direction}
        rangeEnded={rangeEnded}
        timeRange={timeRange}
        sidebarOpen={sidebarOpen}
        onTogglePlay={() => { setRangeEnded(false); setPlaying(p => !p) }}
        onToggleDirection={() => { setRangeEnded(false); setDirection(d => (d === 1 ? -1 : 1)) }}
        onDateChange={updateDate}
        onSpeedChange={setSpeed}
        onResetNow={() => { setPlaying(false); updateDate(new Date()) }}
        onSelectRangePreset={selectRangePreset}
        onSetCustomRange={setCustomRange}
        onScrubStart={() => {
          wasPlayingBeforeScrubRef.current = playing
          if (playing) setPlaying(false)
        }}
        onScrubEnd={() => {
          if (wasPlayingBeforeScrubRef.current) {
            wasPlayingBeforeScrubRef.current = false
            setPlaying(true)
          }
        }}
      />
    </main>
  )
}
