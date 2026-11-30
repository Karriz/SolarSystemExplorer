import { useState, type RefObject } from 'react'
import type { ExplorerScene } from '../ExplorerScene'
import {
  loadMinorMoonCatalog,
  loadSmallBodyCatalog,
  type MinorMoonCatalogIndex,
  type SmallBodyCatalogIndex,
} from '../SmallBodyCatalog'
import {
  loadConstellationSatellites,
  loadEarthSatelliteCatalog,
  type EarthSatelliteCatalogIndex,
} from '../spacecraft/earthSatellites'
import {
  loadSpaceProbeCatalog,
  type SpaceProbeCatalogIndex,
} from '../spacecraft/spaceProbes'
import {
  loadSurfaceMissionCatalog,
  type SurfaceMissionCatalogIndex,
} from '../spacecraft/surfaceMissions'
import {
  loadLaunchCatalog,
  type LaunchCatalogIndex,
} from '../spacecraft/launchSites'

export type LoadState = 'idle' | 'loading' | 'ready' | 'error'

/**
 * Manages lazy-loaded catalog indices (small bodies, minor moons, Earth satellites,
 * constellations, deep-space probes, surface missions, and launch sites) and syncs
 * loaded catalogs into the active ExplorerScene.
 */
export function useCatalogs(sceneRef: RefObject<ExplorerScene | null>) {
  const [catalogIndex, setCatalogIndex] = useState<SmallBodyCatalogIndex | null>(null)
  const [catalogState, setCatalogState] = useState<LoadState>('idle')

  const [minorMoonIndex, setMinorMoonIndex] = useState<MinorMoonCatalogIndex | null>(null)
  const [minorMoonState, setMinorMoonState] = useState<LoadState>('idle')

  const [satelliteIndex, setSatelliteIndex] = useState<EarthSatelliteCatalogIndex | null>(null)
  const [satelliteState, setSatelliteState] = useState<LoadState>('idle')
  const [constellationState, setConstellationState] = useState<LoadState>('idle')

  const [probeIndex, setProbeIndex] = useState<SpaceProbeCatalogIndex | null>(null)
  const [probeState, setProbeState] = useState<LoadState>('idle')

  const [surfaceMissionIndex, setSurfaceMissionIndex] = useState<SurfaceMissionCatalogIndex | null>(null)
  const [surfaceMissionState, setSurfaceMissionState] = useState<LoadState>('idle')

  const [launchIndex, setLaunchIndex] = useState<LaunchCatalogIndex | null>(null)
  const [launchState, setLaunchState] = useState<LoadState>('idle')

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

  function ensureSatellitesAndConstellationsLoaded() {
    if (satelliteIndex) {
      ensureConstellationsLoaded(satelliteIndex)
      return
    }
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

  return {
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
    ensureLaunchesLoaded,
    ensureSurfaceMissionsLoaded,
    ensureProbesLoaded,
    ensureSatellitesLoaded,
    ensureConstellationsLoaded,
    ensureSatellitesAndConstellationsLoaded,
    ensureMinorMoonsLoaded,
    ensureCatalogLoaded,
  }
}
