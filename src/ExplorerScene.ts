import * as THREE from 'three'
import { rayEllipsoidInterval } from './atmosphereMath'
import { giantBodies, giantPlanetProfiles, giantBoundaryRadius, isGiantBody, AU_KM } from './giantPlanetProfiles'
import {
  applyKuiperEllipsoid,
  createKuiperDwarfMaterial,
  createKuiperDwarfRing,
  isKuiperDwarf,
  kuiperDwarfMaxRadiusAu,
  kuiperDwarfProfiles,
  kuiperDwarfSurfaceRadiusAu,
} from './kuiperDwarfMaterial'
import { bodyInfo, bodyOrder, heliocentricOrbitPoint, heliocentricOrbitRange, heliocentricVelocityAt, isHyperbolicBody, julianDate, positionAt, radiusAu, satelliteOffsetAt, satelliteOrder, satelliteParents, satellitePeriods, parentOf, type BodyId } from './ephemeris'
import { heliocentricKeplerianPosition, keplerianSatelliteOffset } from './ephemeris'
import { OrbitLine, type OrbitSampler } from './orbitLines'
import { bodyRegistry } from './bodyRegistry'
import { textureSources } from './textureSources'
import { orientationAt } from './orientation'
import { constrainCamera, EARTH_SURFACE_CLEARANCE, SURFACE_CLEARANCE, surfaceClearanceFor } from './cameraSafety'
import { createCameraOrbit, type BodyCameraControls } from './cameraOrbit'
import { GlobeTerrainLayer, type TerrainStatus } from './GlobeTerrainLayer'
import { CubeTerrainLayer } from './CubeTerrainLayer'
import { cubeSphereGeometry } from './cubeSphere'
import { PlanetSurfaceRenderer, type SurfaceColorStatus } from './PlanetSurfaceRenderer'
import { isSolidSurfaceBody, planetRenderProfiles, type SolidSurfaceProfile, type SolidSurfaceBody } from './planetRenderProfiles'
import { isSmallBodyMesh, smallBodyProfiles } from './smallBodyProfiles'
import { acquireRegolithTexture, configureSmallBodyMaterial, MeshBvh, radialSmallBodyRadius, raycastSmallBodyMesh, releaseRegolithTexture, SmallBodyMeshRenderer } from './SmallBodyMeshRenderer'
import { buildProceduralAsteroidMesh, catalogBodyPosition, catalogSpinState, previewArchetype, type CatalogSmallBody } from './SmallBodyCatalog'
import type { AsteroidArchetype } from './proceduralAsteroid'
import { CometActivityRenderer, cometProfiles, isActiveComet } from './CometActivityRenderer'
import { isPlumeBody, MoonPlumeRenderer, type PlumeBody } from './MoonPlumeRenderer'
import { AuroraRenderer, isAuroraBody, type AuroraBody } from './AuroraRenderer'
import { BeltDustRenderer } from './BeltDustRenderer'
import { RingParticlesRenderer } from './RingParticlesRenderer'
import { terrainBodies, type TerrainBody } from './terrain'
import { RegionalTerrainLayer, type RegionalMetrics } from './RegionalTerrainLayer'
import { EarthSurfaceRenderer } from './EarthSurfaceRenderer'
import { surfaceState, type SurfaceState } from './surfaceMaterial'
import { geoDirection, pilotLocations } from './terrainPilot'
import { fitSmallBodyShadow, fitTerrainShadow } from './terrainShadows'
import { AtmosphereRenderPipeline } from './AtmosphereRenderPipeline'
import { atmosphereBodyOrder, isAtmosphereBody, type AtmosphereBody } from './atmosphereProfiles'
import { CelestialSky } from './celestialSky'
import { planetaryLightingState, updatePlanetaryLighting, type PlanetaryLightingState } from './planetaryLighting'
import {
  satelliteScenePosition,
  type EarthSatellite,
  type EarthSatelliteCatalogIndex,
} from './spacecraft/earthSatellites'
import { SatelliteLayer, type SatelliteCategoryFilter } from './spacecraft/SatelliteLayer'
import {
  probeScenePosition,
  type SpaceProbe,
  type SpaceProbeCatalogIndex,
} from './spacecraft/spaceProbes'
import { ProbeLayer } from './spacecraft/ProbeLayer'
import type { SurfaceMission, SurfaceMissionCatalogIndex } from './spacecraft/surfaceMissions'
import { SurfaceMissionLayer } from './spacecraft/SurfaceMissionLayer'
import type { LaunchCatalogIndex, LaunchSite } from './spacecraft/launchSites'
import { LaunchSiteLayer } from './spacecraft/LaunchSiteLayer'
import {
  isPointOccluded,
  MarkerDeclutterer,
  type DeclutterInput,
  type LabelPlacement,
  type MarkerKind,
  type OccludingSphere,
} from './markerDeclutter'

export type ScreenMarker = {
  id: string
  x: number
  y: number
  visible: boolean
  showPoint: boolean
  showLabel: boolean
  placement: LabelPlacement
  label?: string
  color?: string
  isCatalog?: boolean
  isSatellite?: boolean
  isProbe?: boolean
  isSurfaceMission?: boolean
  isLaunchSite?: boolean
}
export type OrbitFilter = { planets: boolean; dwarfPlanets: boolean; moons: boolean; smallBodies: boolean }

const PLANET_PRIORITY: Partial<Record<BodyId, number>> = {
  sun: 1000,
  earth: 920,
  jupiter: 915,
  saturn: 914,
  mars: 912,
  venus: 910,
  mercury: 908,
  uranus: 906,
  neptune: 905,
  moon: 740,
  titan: 725,
  ganymede: 722,
  europa: 720,
  io: 718,
  callisto: 716,
  enceladus: 712,
  triton: 710,
  charon: 708,
  pluto: 660,
  ceres: 655,
}

function bodyMarkerKind(id: BodyId): MarkerKind {
  const cat = bodyRegistry[id].category
  if (cat === 'asteroid' || cat === 'comet') return 'small-body'
  return cat
}

function bodyMarkerPriority(id: BodyId): number {
  const override = PLANET_PRIORITY[id]
  if (override !== undefined) return override
  const desc = bodyRegistry[id]
  switch (desc.category) {
    case 'star': return 1000
    case 'planet': return 900
    case 'moon': return desc.prominent ? 700 : 420
    case 'dwarf-planet': return desc.prominent ? 640 : 600
    case 'asteroid':
    case 'comet':
      return desc.prominent ? 410 : 380
  }
}

type DynamicSmallBodyEntry = {
  body: CatalogSmallBody
  mesh: THREE.Mesh
  childMesh: THREE.Mesh | null
  bvh: MeshBvh | null
  orbit: THREE.Line
  orbitLine: OrbitLine
  pinned: boolean
  maxRadiusAu: number
  archetype: AsteroidArchetype
  spin: { ra: number; dec: number; w0: number; rateDegPerDay: number }
}
const DAY_MS = 86400000
const DEG = Math.PI / 180
const MAX_RESIDENT_SOLID_SURFACES = 4
const MAX_RESIDENT_SMALL_BODIES = 6
/** Close-up ring gravel field (RingParticlesRenderer). Disabled for now. */
const RING_PARTICLES_ENABLED = false

function vector(id: BodyId, date: Date): THREE.Vector3 {
  const p = positionAt(id, date)
  return new THREE.Vector3(p.x, p.y, p.z)
}

function makeTexture(id: BodyId): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 256
  const ctx = canvas.getContext('2d')!
  const color = id === 'venus' || id === 'titan' ? '#575552' : bodyInfo[id].color
  ctx.fillStyle = color
  ctx.fillRect(0, 0, 512, 256)
  let seed = id.split('').reduce((a, c) => a + c.charCodeAt(0), 1)
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 }

  if (id === 'venus' || id === 'titan') {
    // Neutral inferred surface remains valid while color assets load or are offline.
  } else if (id === 'earth') {
    ctx.fillStyle = '#2c6c9f'
    ctx.fillRect(0, 0, 512, 256)
    ctx.fillStyle = '#9cbd8f'
    for (let i = 0; i < 25; i++) {
      const x = rand() * 512, y = 35 + rand() * 180
      ctx.beginPath(); ctx.ellipse(x, y, 8 + rand() * 35, 4 + rand() * 19, rand() * 3, 0, Math.PI * 2); ctx.fill()
    }
    ctx.fillStyle = 'rgba(236,248,244,.65)'
    for (let i = 0; i < 22; i++) {
      ctx.beginPath(); ctx.ellipse(rand() * 512, rand() * 256, 14 + rand() * 35, 2 + rand() * 6, 0, 0, Math.PI * 2); ctx.fill()
    }
  } else {
    for (let i = 0; i < 100; i++) {
      ctx.fillStyle = rand() > .5 ? 'rgba(255,246,226,.11)' : 'rgba(43,40,39,.09)'
      ctx.beginPath(); ctx.arc(rand() * 512, rand() * 256, 1 + rand() * 10, 0, Math.PI * 2); ctx.fill()
    }
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

export class ExplorerScene {
  readonly renderer: THREE.WebGLRenderer
  private readonly renderPipeline: AtmosphereRenderPipeline
  readonly camera: THREE.PerspectiveCamera
  controls: BodyCameraControls
  readonly scene = new THREE.Scene()
  readonly bodies = new Map<BodyId, THREE.Mesh>()
  readonly orbits: THREE.Object3D[] = []
  readonly origin = new THREE.Vector3()
  readonly sky = new CelestialSky()
  readonly stars = this.sky.stars
  selected: BodyId = 'sun'
  date = new Date()
  showOrbits = true
  private orbitFilter: OrbitFilter = { planets: true, dwarfPlanets: true, moons: true, smallBodies: false }
  onMarkers: (markers: ScreenMarker[]) => void
  private frame = 0
  private previousFrameTime: number | null = null
  private focusDistance: number | null = null
  private focusDirection: THREE.Vector3 | null = null
  private resizeObserver: ResizeObserver
  private container: HTMLElement
  private sunLight: THREE.PointLight
  private terrainSun = new THREE.DirectionalLight('#fff0d0', 0)
  private satelliteOrbits = new Map<BodyId, THREE.Line>()
  private orbitRebuildCursor = 0
  /** Simulated days per real second while time plays inside the render loop (0 = paused). */
  private playbackRate = 0
  /** Earliest playable instant (JPL approximate elements start in 1800). */
  static readonly PLAYBACK_START = Date.UTC(1800, 0, 1, 0, 0, 0)
  /** Latest playable instant (JPL approximate elements end in 2050). */
  static readonly PLAYBACK_END = Date.UTC(2049, 11, 31, 23, 59, 59)
  /** Called every frame time advances during playback; `ended` when the data range end stops it. */
  onDateChange: ((date: Date, ended: boolean) => void) | null = null
  /** Called when the browser drops or restores the WebGL drawing context. */
  onContextLossChange: ((lost: boolean) => void) | null = null
  /** Called when the user clicks a satellite dot directly in the 3D scene. */
  onSelectSatellite: ((sat: EarthSatellite) => void) | null = null
  /** Called when hovering over (or leaving) a satellite dot in the 3D scene. */
  onHoverSatellite: ((hover: { sat: EarthSatellite; x: number; y: number } | null) => void) | null = null
  private pointerDownPos: { x: number; y: number } | null = null
  private lastHoveredSatId: string | null = null
  private markerDeclutterer = new MarkerDeclutterer()
  private readonly handlePointerDown = (event: PointerEvent) => {
    if (event.button !== 0) return
    this.pointerDownPos = { x: event.clientX, y: event.clientY }
  }
  private readonly handlePointerUp = (event: PointerEvent) => {
    if (event.button !== 0 || !this.pointerDownPos) return
    const dx = event.clientX - this.pointerDownPos.x
    const dy = event.clientY - this.pointerDownPos.y
    this.pointerDownPos = null
    if (dx * dx + dy * dy > 25) return // Drag, not click
    const rect = this.renderer.domElement.getBoundingClientRect()
    const sat = this.satelliteLayer.pickAtScreenPoint(
      event.clientX - rect.left,
      event.clientY - rect.top,
      rect.width,
      rect.height,
      vector('earth', this.date),
      this.origin,
      this.camera,
      12,
    )
    if (sat) {
      this.onHoverSatellite?.(null)
      this.lastHoveredSatId = null
      this.renderer.domElement.style.cursor = ''
      this.onSelectSatellite?.(sat)
    }
  }
  private readonly handlePointerMove = (event: PointerEvent) => {
    if (event.buttons !== 0 || !this.satelliteLayer.isEnabled()) {
      if (this.lastHoveredSatId !== null) {
        this.lastHoveredSatId = null
        this.renderer.domElement.style.cursor = ''
        this.onHoverSatellite?.(null)
      }
      return
    }
    const rect = this.renderer.domElement.getBoundingClientRect()
    const localX = event.clientX - rect.left
    const localY = event.clientY - rect.top
    const sat = this.satelliteLayer.pickAtScreenPoint(
      localX,
      localY,
      rect.width,
      rect.height,
      vector('earth', this.date),
      this.origin,
      this.camera,
      10,
    )
    if (sat) {
      this.renderer.domElement.style.cursor = 'pointer'
      this.lastHoveredSatId = sat.id
      this.onHoverSatellite?.({ sat, x: event.clientX, y: event.clientY })
    } else if (this.lastHoveredSatId !== null) {
      this.renderer.domElement.style.cursor = ''
      this.lastHoveredSatId = null
      this.onHoverSatellite?.(null)
    }
  }
  private readonly handlePointerLeave = () => {
    this.pointerDownPos = null
    if (this.lastHoveredSatId !== null) {
      this.renderer.domElement.style.cursor = ''
      this.lastHoveredSatId = null
      this.onHoverSatellite?.(null)
    }
  }
  private contextLost = false
  private readonly handleContextLost = (event: Event) => {
    event.preventDefault()
    if (this.contextLost || this.disposed) return
    this.contextLost = true
    cancelAnimationFrame(this.frame)
    this.frame = 0
    this.onContextLossChange?.(true)
  }
  private readonly handleContextRestored = () => {
    if (!this.contextLost || this.disposed) return
    this.contextLost = false
    this.previousFrameTime = null
    this.resize()
    this.onContextLossChange?.(false)
    this.frame = requestAnimationFrame(this.tick)
  }
  private textureLoader = new THREE.TextureLoader()
  private earthSurface!: EarthSurfaceRenderer
  private planetSurfaces = new Map<SolidSurfaceBody, PlanetSurfaceRenderer>()
  private recentSolidSurfaces: SolidSurfaceBody[] = []
  private smallBodies = new Map<BodyId, SmallBodyMeshRenderer>()
  private recentSmallBodies: BodyId[] = []
  private cometActivities = new Map<BodyId, CometActivityRenderer>()
  private moonPlumes = new Map<PlumeBody, MoonPlumeRenderer>()
  private aurorae = new Map<AuroraBody, AuroraRenderer>()
  private beltDust!: BeltDustRenderer
  private ringParticles: RingParticlesRenderer | null = null
  private satelliteLayer!: SatelliteLayer
  private selectedSatellite: EarthSatellite | null = null
  private probeLayer!: ProbeLayer
  private selectedProbe: SpaceProbe | null = null
  private surfaceMissionLayer!: SurfaceMissionLayer
  private launchSiteLayer!: LaunchSiteLayer
  private dynamicBodies = new Map<string, DynamicSmallBodyEntry>()
  private selectedDynamicId: string | null = null
  private dynamicRegolithTex: THREE.DataTexture | null = null
  private terrainHillshade = { value: 1 }
  private venusHillshade = { value: 0 }
  private titanHillshade = { value: 0 }
  private disposed = false
  private terrain = new Map<TerrainBody, GlobeTerrainLayer | CubeTerrainLayer>()
  private planetaryLights = new Map<BodyId, PlanetaryLightingState>()
  private surfaces = new Map<BodyId, SurfaceState>()
  private regional = new Map<'earth' | 'moon', RegionalTerrainLayer>()
  private pilotMetricsKey = ''
  private lastPilotMetricsAt = -Infinity
  private earthShadowReach = 30000
  private onPilotStatus?: (body: 'earth' | 'moon', metrics: RegionalMetrics) => void
  private pilotAltitude: { direction: THREE.Vector3; altitude: number; until: number } | null = null
  private lastAltitudeMeters = 0
  private hitGround = (ray: THREE.Ray) => {
    if (this.selectedSatellite || this.selectedProbe) return null
    if (this.selectedDynamicId) {
      const dyn = this.dynamicBodies.get(this.selectedDynamicId)
      return dyn?.childMesh ? raycastSmallBodyMesh(dyn.childMesh, ray, dyn.bvh ?? undefined) : null
    }
    return this.giantHit(ray) ?? this.smallBodies.get(this.selected)?.hitGround(ray)
      ?? this.regional.get(this.selected as 'earth' | 'moon')?.hitGround(ray)
      ?? this.terrain.get(this.selected as TerrainBody)?.hitGround(ray) ?? null
  }
  private groundRadius = (position: THREE.Vector3) => {
    if (this.selectedSatellite) return this.satelliteLayer.getFocusedRadiusAu()
    if (this.selectedProbe) return this.probeLayer.getFocusedRadiusAu()
    if (this.selectedDynamicId) {
      const dyn = this.dynamicBodies.get(this.selectedDynamicId)
      if (!dyn) return radiusAu(this.selected)
      const baseR = dyn.body.radiusKm / AU_KM
      return dyn.childMesh
        ? radialSmallBodyRadius(dyn.childMesh, dyn.mesh.position, position, dyn.maxRadiusAu, baseR, dyn.bvh ?? undefined)
        : dyn.maxRadiusAu
    }
    return this.giantRadius(this.selected, position)
      ?? this.kuiperDwarfRadius(this.selected, position)
      ?? this.smallBodies.get(this.selected)?.cameraSurfaceRadius(position)
      ?? this.regional.get(this.selected as 'earth' | 'moon')?.cameraSurfaceRadius(position)
      ?? this.terrain.get(this.selected as TerrainBody)?.cameraSurfaceRadius(position) ?? radiusAu(this.selected)
  }
  private kuiperDwarfRadius(id: BodyId, position: THREE.Vector3) {
    if (!isKuiperDwarf(id)) return undefined
    const body = this.bodies.get(id)!
    const local = position.clone().sub(body.position).applyQuaternion(body.quaternion.clone().invert())
    return kuiperDwarfSurfaceRadiusAu(id, local) ?? undefined
  }
  private giantRadius(id: BodyId, position: THREE.Vector3) {
    if (!isGiantBody(id)) return undefined
    const body = this.bodies.get(id)!
    const local = position.clone().sub(body.position).applyQuaternion(body.quaternion.clone().invert())
    return giantBoundaryRadius(giantPlanetProfiles[id], local)
  }
  private giantHit(ray: THREE.Ray) {
    if (!isGiantBody(this.selected)) return null
    const body = this.bodies.get(this.selected)!, p = giantPlanetProfiles[this.selected]
    const axes = new THREE.Vector3(p.equatorialKm, p.polarKm, p.equatorialKm).divideScalar(AU_KM)
    const inverse = body.quaternion.clone().invert()
    const interval = rayEllipsoidInterval(ray.origin.clone().sub(body.position).applyQuaternion(inverse),
      ray.direction.clone().applyQuaternion(inverse), axes)
    return interval && interval[1] >= 0 ? ray.at(interval[0] >= 0 ? interval[0] : interval[1], new THREE.Vector3()) : null
  }
  private onControlStart = () => { this.focusDistance = null; this.focusDirection = null; this.pilotAltitude = null }

  constructor(container: HTMLElement, onMarkers: (markers: ScreenMarker[]) => void,
    onTerrainStatus: (status: TerrainStatus) => void = () => {}, onPilotStatus?: (body: 'earth' | 'moon', metrics: RegionalMetrics) => void,
    onColorStatus: (body: SolidSurfaceBody, status: SurfaceColorStatus) => void = () => {}) {
    this.onPilotStatus = onPilotStatus
    this.container = container
    this.onMarkers = onMarkers
    // At AU-scale close-ups, logarithmic depth loses precision in 1 + clip.w
    // and makes imagery patches flicker. Adaptive near clipping keeps ordinary
    // perspective depth precise at both globe and Solar System distances.
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    this.terrainSun.castShadow = true
    this.terrainSun.shadow.mapSize.set(2048, 2048)
    this.scene.add(this.terrainSun, this.terrainSun.target)
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.7
    this.renderPipeline = new AtmosphereRenderPipeline(this.renderer)
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost)
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored)
    this.renderer.domElement.addEventListener('pointerdown', this.handlePointerDown)
    this.renderer.domElement.addEventListener('pointerup', this.handlePointerUp)
    this.renderer.domElement.addEventListener('pointermove', this.handlePointerMove)
    this.renderer.domElement.addEventListener('pointerleave', this.handlePointerLeave)
    container.appendChild(this.renderer.domElement)
    this.camera = new THREE.PerspectiveCamera(48, 1, 0.000001, 200)
    this.camera.position.set(0, 8, 19)
    this.camera.lookAt(0, 0, 0)
    this.controls = createCameraOrbit(this.camera, this.renderer.domElement, new THREE.Vector3(),
      radiusAu('sun') + SURFACE_CLEARANCE, this.onControlStart, this.hitGround, this.groundRadius)

    // Restrained dark-space floor; moons receive directional planetshine instead of flat fill.
    this.scene.add(new THREE.AmbientLight('#c5d8f0', .045))
    // Normalize brightness across orbital distances so every globe shows its solar terminator.
    this.sunLight = new THREE.PointLight('#fff0d0', 3, 0, 0)
    this.scene.add(this.sunLight)
    // Draw the black celestial sky (Milky Way dome + J2000 starfield) before
    // transmitting cloud/ring proxies, so their alpha attenuates background light.
    this.sky.setPixelRatio(this.renderer.getPixelRatio())
    this.scene.add(this.sky.group)
    this.satelliteLayer = new SatelliteLayer(this.scene)
    this.probeLayer = new ProbeLayer(this.scene)
    this.createBodies()
    this.surfaceMissionLayer = new SurfaceMissionLayer(this.bodies, (body, localDir) => {
      const host = this.bodies.get(body)
      const base = radiusAu(body)
      if (!host) return base
      host.updateMatrixWorld()
      // Must stay within < 1.15 * radius so CubeTerrainLayer / GlobeTerrainLayer
      // sample actual local terrain height instead of returning the global max-height cap.
      const probeWorld = localDir.clone().applyQuaternion(host.quaternion).multiplyScalar(base * 1.02).add(host.position)
      const terrainLayer = this.terrain.get(body as TerrainBody)
      if (terrainLayer) {
        const r = terrainLayer.cameraSurfaceRadius(probeWorld)
        if (r !== undefined && Number.isFinite(r)) return r
      }
      const sb = this.smallBodies.get(body)
      if (sb) {
        const r = sb.cameraSurfaceRadius(probeWorld)
        if (r !== undefined && Number.isFinite(r)) return r
      }
      return base
    })
    this.launchSiteLayer = new LaunchSiteLayer(this.bodies.get('earth')!, localDir => {
      const earth = this.bodies.get('earth')!
      const base = radiusAu('earth')
      earth.updateMatrixWorld()
      const probeWorld = localDir.clone().applyQuaternion(earth.quaternion).multiplyScalar(base * 1.02).add(earth.position)
      const earthRegional = this.regional.get('earth')
      if (earthRegional) {
        const r = earthRegional.cameraSurfaceRadius(probeWorld)
        if (r !== undefined && Number.isFinite(r)) return r
      }
      return base
    })
    for (const id of bodyOrder) {
      if (id !== 'sun' && !isGiantBody(id)) this.planetaryLights.set(id, planetaryLightingState())
      if (id === 'earth' || isSolidSurfaceBody(id)) this.surfaces.set(id, surfaceState())
    }
    const terrainUrl = new URL(import.meta.env.VITE_TERRAIN_BASE_URL || `${import.meta.env.BASE_URL}terrain/`, window.location.href).href
    for (const id of terrainBodies) {
      if (isSolidSurfaceBody(id)) {
        const surface = new PlanetSurfaceRenderer(id, this.bodies.get(id)!, this.surfaces.get(id)!,
          this.renderer, terrainUrl, id === 'venus' ? this.venusHillshade : id === 'titan' ? this.titanHillshade : this.terrainHillshade, onTerrainStatus, onColorStatus,
          isAtmosphereBody(id) ? this.renderPipeline.atmospheres[id].lighting : undefined,
          this.planetaryLights.get(id), () => makeTexture(id))
        this.planetSurfaces.set(id, surface)
        this.terrain.set(id, surface.terrain)
      } else {
        this.terrain.set(id, new GlobeTerrainLayer(this.bodies.get(id)!, onTerrainStatus,
          terrainUrl, undefined, id, undefined, this.terrainHillshade))
      }
    }
    for (const id of bodyOrder) {
      if (isSmallBodyMesh(id)) {
        this.smallBodies.set(id, new SmallBodyMeshRenderer(
          smallBodyProfiles[id]!, this.bodies.get(id)!, this.renderer, this.planetaryLights.get(id),
        ))
      }
      if (isActiveComet(id)) {
        const comet = new CometActivityRenderer(cometProfiles[id]!, radiusAu(id))
        this.scene.add(comet.group)
        this.cometActivities.set(id, comet)
      }
      if (isPlumeBody(id)) {
        this.moonPlumes.set(id, new MoonPlumeRenderer(id, this.bodies.get(id)!))
      }
      if (isAuroraBody(id)) {
        this.aurorae.set(id, new AuroraRenderer(id, this.bodies.get(id)!))
      }
    }
    this.beltDust = new BeltDustRenderer()
    this.scene.add(this.beltDust.points)
    if (RING_PARTICLES_ENABLED) {
      this.ringParticles = new RingParticlesRenderer()
      this.scene.add(this.ringParticles.mesh)
    }
    this.earthSurface = new EarthSurfaceRenderer(this.bodies.get('earth')!, this.surfaces.get('earth')!, this.renderer, this.renderPipeline.atmosphere.lighting, this.planetaryLights.get('earth'))
    this.regional.set('earth', this.earthSurface.terrain)
    this.regional.set('moon', new RegionalTerrainLayer(this.bodies.get('moon')!, 'moon', this.surfaces.get('moon')!))
    this.updateBodyOrientations()
    this.createOrbits()
    this.resizeObserver = new ResizeObserver(() => this.resize())
    this.resizeObserver.observe(container)
    this.resize()
    this.frame = requestAnimationFrame(this.tick)
  }

  private createBodies() {
    for (const id of bodyOrder) {
      const radius = radiusAu(id)
      const geometry = isSolidSurfaceBody(id)?cubeSphereGeometry(radius):new THREE.SphereGeometry(radius, id === 'sun' ? 96 : 128, 96)
      const profile: SolidSurfaceProfile | undefined = isSolidSurfaceBody(id) ? planetRenderProfiles[id] : undefined
      if (profile?.referenceAxesMeters) {
        const axes = profile.referenceAxesMeters, position = geometry.getAttribute('position'), normal = geometry.getAttribute('normal'), d = new THREE.Vector3()
        for (let i = 0; i < position.count; i++) {
          d.fromBufferAttribute(position, i).normalize()
          const radial = 1 / Math.hypot(d.x / axes[0], d.y / axes[1], d.z / axes[2])
          d.multiplyScalar(radial / 149_597_870_700)
          position.setXYZ(i, d.x, d.y, d.z)
          d.set(d.x / axes[0] ** 2, d.y / axes[1] ** 2, d.z / axes[2] ** 2).normalize()
          normal.setXYZ(i, d.x, d.y, d.z)
        }
        geometry.computeBoundingSphere(); geometry.computeBoundingBox()
      }
      const kdProfile = isKuiperDwarf(id) ? kuiperDwarfProfiles[id] : undefined
      if (kdProfile?.axesKm) {
        applyKuiperEllipsoid(geometry, kdProfile.axesKm)
      }
      const material = id === 'sun' || isGiantBody(id)
        ? new THREE.MeshBasicMaterial({ color: '#ffda87' })
        : kdProfile
          ? createKuiperDwarfMaterial(kdProfile.id)
          : new THREE.MeshStandardMaterial({ map: makeTexture(id), roughness: 1, metalness: 0 })
      const mesh = new THREE.Mesh(geometry, material)
      if (kdProfile?.ring) {
        mesh.add(createKuiperDwarfRing(kdProfile.ring))
      }
      mesh.castShadow = id !== 'earth'
      mesh.receiveShadow = id !== 'earth'
      mesh.userData.bodyId = id
      this.scene.add(mesh)
      this.bodies.set(id, mesh)
      if (textureSources[id] && id !== 'earth' && !isSolidSurfaceBody(id)) this.loadSurface(id)
    }
    for (const id of giantBodies) this.renderPipeline.attachGiant(id, this.bodies.get(id)!)
    this.renderPipeline.attachSun(this.bodies.get('sun')!)
  }

  private loadSurface(id: BodyId) {
    const source = textureSources[id]!
    this.textureLoader.load(`${import.meta.env.BASE_URL}textures/${source.file}`, texture => {
      if (this.disposed) { texture.dispose(); return }
      texture.colorSpace = THREE.SRGBColorSpace
      texture.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy())
      texture.wrapS = THREE.RepeatWrapping
      // SphereGeometry's default UVs put west of 0° at u < 0.5 for our
      // right-handed scene. These NASA maps must not be flipped horizontally.
      const material = this.bodies.get(id)!.material as THREE.MeshStandardMaterial
      material.map?.dispose()
      material.map = texture
      material.emissive.set('#ffffff')
      material.emissiveMap = texture
      material.emissiveIntensity = id === 'earth' ? 0 : .02
      material.needsUpdate = true
    }, undefined, () => {
      // Keep the procedural map when an asset is unavailable.
    })
  }

  private updateBodyOrientations() {
    // Convert the NAIF J2000 equatorial axes to the scene's J2000 ecliptic axes.
    const tilt = 23.43928 * DEG
    const toScene = (v: THREE.Vector3) => new THREE.Vector3(
      v.x,
      -Math.sin(tilt) * v.y + Math.cos(tilt) * v.z,
      -Math.cos(tilt) * v.y - Math.sin(tilt) * v.z,
    )
    const equatorialNorth = new THREE.Vector3(0, 0, 1)
    for (const id of bodyOrder) {
      const angles = orientationAt(id, this.date)
      if (!angles) continue
      const ra = angles.ra * DEG, dec = angles.dec * DEG
      const poleEq = new THREE.Vector3(Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec))
      const meridianEq = id === 'earth'
        ? new THREE.Vector3(Math.cos(angles.w * DEG), Math.sin(angles.w * DEG), 0)
        : new THREE.Vector3().crossVectors(equatorialNorth, poleEq).normalize().applyAxisAngle(poleEq, angles.w * DEG)
      const prime = toScene(meridianEq).normalize()
      const pole = toScene(poleEq).normalize()
      const eastBasis = new THREE.Vector3().crossVectors(prime, pole).normalize()
      const basis = new THREE.Matrix4().makeBasis(prime, pole, eastBasis)
      this.bodies.get(id)!.quaternion.setFromRotationMatrix(basis)
    }
  }

  private createOrbits() {
    const heliocentricBodies = bodyOrder.filter(id => id !== 'sun' && !satelliteParents[id])
    for (const id of heliocentricBodies) {
      const cat = bodyRegistry[id].category
      const isPlanet = cat === 'planet'
      const isDwarf = cat === 'dwarf-planet'
      const isProminent = Boolean(bodyRegistry[id].prominent)
      const hyperbolic = isHyperbolicBody(id)
      const color = id === 'earth' ? '#6b9fc2' : hyperbolic ? '#8ea8ff' : isPlanet ? '#668092' : isDwarf ? '#7b92a4' : '#7b8794'
      const opacity = id === 'earth' ? .37 : hyperbolic ? .28 : isPlanet ? .21 : isDwarf ? .22 : isProminent ? .24 : .13
      const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false })
      const sampler: OrbitSampler = {
        point: (date, offset) => heliocentricOrbitPoint(id, date, offset),
        range: date => heliocentricOrbitRange(id, date),
        samples: 256,
      }
      const orbit = new OrbitLine(sampler, mat, !hyperbolic)
      const orbitGroup: keyof OrbitFilter = isPlanet ? 'planets' : isDwarf ? 'dwarfPlanets' : 'smallBodies'
      this.addOrbitLine(orbit, { bodyId: id, orbitGroup })
    }
    for (const id of satelliteOrder) {
      const periodMs = satellitePeriods[id]! * DAY_MS
      // Built-in moons use several analytic models, so sample them in time;
      // one radian of offset is 1/(2 pi) of an orbital period.
      const sampler: OrbitSampler = {
        point: (date, offset) => satelliteOffsetAt(id, offset === 0 ? date : new Date(date.getTime() + offset / (2 * Math.PI) * periodMs)),
        range: () => ({ closed: true, lo: -Math.PI, hi: Math.PI }),
        samples: 160,
      }
      const orbit = new OrbitLine(sampler, new THREE.LineBasicMaterial({ color: '#b1b9c0', transparent: true, opacity: .5, depthWrite: false }), true)
      this.addOrbitLine(orbit, { bodyId: id, parent: parentOf(id), orbitGroup: 'moons' })
      this.satelliteOrbits.set(id, orbit.line)
    }
    this.applyOrbitVisibility()
  }

  private addOrbitLine(orbit: OrbitLine, userData: { bodyId: BodyId; parent?: BodyId; orbitGroup: keyof OrbitFilter }) {
    orbit.build(this.date)
    Object.assign(orbit.line.userData, userData, { orbitLine: orbit })
    this.scene.add(orbit.line)
    this.orbits.push(orbit.line)
  }

  /**
   * Rebuild orbit lines whose body has moved since they were built, so the
   * densely sampled vertices around each body follow it. The focused orbit is
   * refreshed every frame; others round-robin within a small per-frame budget.
   * Stale lines remain geometrically correct because they stay positioned at
   * their build-time anchor.
   */
  private updateOrbitLines() {
    const now = this.date.getTime()
    const selectedDyn = this.selectedDynamicId ? this.dynamicBodies.get(this.selectedDynamicId) : undefined
    if (selectedDyn && selectedDyn.orbit.visible && selectedDyn.orbitLine.builtAt !== now) selectedDyn.orbitLine.build(this.date)
    const lines = this.orbits
    for (const line of lines) {
      if (selectedDyn || line.userData.bodyId !== this.selected || !line.visible) continue
      const orbit = line.userData.orbitLine as OrbitLine
      if (orbit.builtAt !== now) orbit.build(this.date)
    }
    for (const entry of this.dynamicBodies.values()) {
      if (entry !== selectedDyn && entry.orbit.visible && entry.orbitLine.builtAt !== now) entry.orbitLine.build(this.date)
    }
    let budget = 10
    for (let n = 0; n < lines.length && budget > 0; n++) {
      const line = lines[(this.orbitRebuildCursor + n) % lines.length]
      const orbit = line.userData.orbitLine as OrbitLine
      if (!line.visible || orbit.builtAt === now) continue
      orbit.build(this.date)
      budget--
    }
    this.orbitRebuildCursor = (this.orbitRebuildCursor + 7) % Math.max(1, lines.length)
  }

  setPlayback(daysPerSecond: number) {
    this.playbackRate = daysPerSecond
  }

  private applyOrbitVisibility() {
    for (const orbit of this.orbits) {
      const group = orbit.userData.orbitGroup as keyof OrbitFilter | undefined
      const selectedOrbit = !this.selectedDynamicId && orbit.userData.bodyId === this.selected
      orbit.visible = this.showOrbits && (selectedOrbit || !group || this.orbitFilter[group])
    }
    for (const [id, entry] of this.dynamicBodies) {
      const isSelected = id === this.selectedDynamicId
      entry.orbit.visible = this.showOrbits && (isSelected || entry.pinned)
      const mat = entry.orbit.material as THREE.LineBasicMaterial
      mat.opacity = isSelected ? 0.58 : 0.28
    }
  }

  setDate(date: Date) {
    this.date = date
    const dyn = this.selectedDynamicId ? this.dynamicBodies.get(this.selectedDynamicId) : undefined
    if (this.selectedProbe) {
      const p = probeScenePosition(this.selectedProbe, date)
      if (p) this.origin.set(p.x, p.y, p.z)
      else this.origin.copy(vector(this.selectedProbe.centerBody, date))
    } else if (this.selectedSatellite) {
      const p = satelliteScenePosition(this.selectedSatellite, date)
      if (p) this.origin.set(p.x, p.y, p.z)
      else this.origin.copy(vector('earth', date))
    } else if (dyn) {
      const p = catalogBodyPosition(dyn.body, date)
      this.origin.set(p.x, p.y, p.z)
    } else {
      this.origin.copy(vector(this.selected, date))
    }
    this.updateBodyOrientations()
    for (const entry of this.dynamicBodies.values()) this.orientDynamicBody(entry)
  }
  setOrbits(visible: boolean) {
    this.showOrbits = visible
    this.applyOrbitVisibility()
    this.satelliteLayer.setShowOrbits(visible)
    this.probeLayer.setShowOrbits(visible)
  }
  setSatelliteCatalog(index: EarthSatelliteCatalogIndex) { this.satelliteLayer.setCatalog(index) }
  setSatellitesVisible(visible: boolean) { this.satelliteLayer.setEnabled(visible) }
  setSatelliteCategoryFilter(patch: Partial<SatelliteCategoryFilter>) { this.satelliteLayer.setCategoryFilter(patch) }
  setEarthSatellitePinned(sat: EarthSatellite, pinned: boolean) { this.satelliteLayer.setPinned(sat, pinned, this.date) }
  setProbeCatalog(index: SpaceProbeCatalogIndex) { this.probeLayer.setCatalog(index) }
  setProbesVisible(visible: boolean) { this.probeLayer.setEnabled(visible) }
  setSpaceProbePinned(probe: SpaceProbe, pinned: boolean) { this.probeLayer.setPinned(probe, pinned, this.date) }
  setSurfaceMissionCatalog(index: SurfaceMissionCatalogIndex) { this.surfaceMissionLayer.setCatalog(index) }
  setSurfaceMissionsVisible(visible: boolean) { this.surfaceMissionLayer.setEnabled(visible) }
  setLaunchCatalog(index: LaunchCatalogIndex) { this.launchSiteLayer.setCatalog(index) }
  setLaunchSitesVisible(visible: boolean) { this.launchSiteLayer.setEnabled(visible) }
  focusLaunchSite(site: LaunchSite) {
    this.launchSiteLayer.selectSite(site)
    this.surfaceLocation('earth', site.lat, site.lon, 25_000)
  }
  focusSurfaceMission(mission: SurfaceMission) {
    this.surfaceMissionLayer.selectMission(mission)
    const bodyKm = bodyInfo[mission.body].radiusKm
    const altitude = bodyKm < 50
      ? Math.max(400, bodyKm * 1500)
      : mission.body === 'titan' || mission.body === 'venus'
        ? 80_000
        : mission.track && mission.track.length > 2
          ? 28_000
          : 35_000
    this.surfaceLocation(mission.body, mission.lat, mission.lon, altitude)
  }
  focusSpaceProbe(probe: SpaceProbe) {
    this.pilotAltitude = null
    this.selectedDynamicId = null
    this.selectedSatellite = null
    this.satelliteLayer.selectSatellite(null, this.date)
    this.pruneUnpinnedDynamicBodies()
    this.selectedProbe = probe
    this.selected = probe.centerBody
    this.probeLayer.selectProbe(probe, this.date)
    const p = probeScenePosition(probe, this.date)
    if (p) this.origin.set(p.x, p.y, p.z)
    else this.origin.copy(vector(probe.centerBody, this.date))
    const r = this.probeLayer.getFocusedRadiusAu()
    this.recenterControls(r)
    this.applyOrbitVisibility()
    const towardSun = vector('sun', this.date).sub(this.origin).normalize()
    const current = this.camera.position.clone().sub(this.controls.target).normalize()
    const tangent = current.addScaledVector(towardSun, -current.dot(towardSun))
    if (tangent.lengthSq() < 1e-6) tangent.set(0, 1, 0)
    this.focusDirection = tangent.normalize().multiplyScalar(Math.sqrt(1 - .35 * .35)).addScaledVector(towardSun, .35)
    this.focusDistance = r * 5.2
  }
  focusEarthSatellite(sat: EarthSatellite) {
    this.pilotAltitude = null
    this.selectedDynamicId = null
    this.selectedProbe = null
    this.probeLayer.selectProbe(null, this.date)
    this.pruneUnpinnedDynamicBodies()
    this.selectedSatellite = sat
    this.selected = 'earth'
    this.satelliteLayer.selectSatellite(sat, this.date)
    const p = satelliteScenePosition(sat, this.date)
    if (p) this.origin.set(p.x, p.y, p.z)
    else this.origin.copy(vector('earth', this.date))
    const r = this.satelliteLayer.getFocusedRadiusAu()
    this.recenterControls(r)
    this.applyOrbitVisibility()
    const towardSun = vector('sun', this.date).sub(this.origin).normalize()
    const current = this.camera.position.clone().sub(this.controls.target).normalize()
    const tangent = current.addScaledVector(towardSun, -current.dot(towardSun))
    if (tangent.lengthSq() < 1e-6) tangent.set(0, 1, 0)
    this.focusDirection = tangent.normalize().multiplyScalar(Math.sqrt(1 - .35 * .35)).addScaledVector(towardSun, .35)
    this.focusDistance = r * 5.2
  }
  setOrbitFilter(patch: Partial<OrbitFilter>) {
    this.orbitFilter = { ...this.orbitFilter, ...patch }
    this.applyOrbitVisibility()
  }
  private touchSolidSurface(id: SolidSurfaceBody) {
    const idx = this.recentSolidSurfaces.indexOf(id)
    if (idx >= 0) this.recentSolidSurfaces.splice(idx, 1)
    this.recentSolidSurfaces.unshift(id)
    while (this.recentSolidSurfaces.length > MAX_RESIDENT_SOLID_SURFACES) {
      const victim = this.recentSolidSurfaces.pop()!
      if (victim !== this.selected) this.planetSurfaces.get(victim)?.evict()
    }
  }
  private touchSmallBody(id: BodyId) {
    const renderer = this.smallBodies.get(id)
    if (!renderer) return
    renderer.ensureLoaded()
    const idx = this.recentSmallBodies.indexOf(id)
    if (idx >= 0) this.recentSmallBodies.splice(idx, 1)
    this.recentSmallBodies.unshift(id)
    while (this.recentSmallBodies.length > MAX_RESIDENT_SMALL_BODIES) {
      const victim = this.recentSmallBodies.pop()!
      if (victim !== this.selected && parentOf(victim) !== this.selected) this.smallBodies.get(victim)?.evict()
    }
  }
  setTerrain(enabled: boolean, body?: BodyId) { this.terrain.forEach((layer, id) => { if (!body || id === body) layer.setEnabled(enabled) }); this.regional.forEach((layer, id) => { if (!body || id === body) layer.setEnabled(enabled) }) }
  setTerrainExaggeration(value: number, body?: BodyId) { this.terrain.forEach((layer, id) => { if (!body || id === body) layer.setExaggeration(value) }); this.regional.forEach((layer, id) => { if (!body || id === body) layer.setExaggeration(value) }) }
  setTerrainHillshade(enabled: boolean) { this.terrainHillshade.value = enabled ? 1 : 0 }
  setBelts(visible: boolean) { this.beltDust.setEnabled(visible) }
  setAtmosphereVisible(body: AtmosphereBody, visible: boolean) {
    this.renderPipeline.atmospheres[body].enabled = visible
    if (body === 'venus') this.venusHillshade.value = visible ? 0 : 1
    if (body === 'titan') this.titanHillshade.value = visible ? 0 : 1
  }

  private isBodyNearbyCamera(id: BodyId): boolean {
    const mesh = this.bodies.get(id)
    if (!mesh) return false
    const dist = this.camera.position.distanceTo(mesh.position)
    return dist < radiusAu(id) * 180
  }

  private surfaceSelected(id: BodyId) {
    const nearbySpacecraft = Boolean(this.selectedProbe || this.selectedSatellite) && this.isBodyNearbyCamera(id)
    if (id !== this.selected && !nearbySpacecraft) return false
    // Hidden terrain does not need to stream behind an opaque cloud or haze deck.
    if (id === 'venus') {
      return !this.renderPipeline.atmospheres.venus.enabled
        || this.camera.position.distanceTo(this.bodies.get('venus')!.position) * 149_597_870_700 - bodyInfo.venus.radiusKm * 1000 < 100000
    }
    if (id === 'titan') {
      return !this.renderPipeline.atmospheres.titan.enabled
        || this.camera.position.distanceTo(this.bodies.get('titan')!.position) * 149_597_870_700 - bodyInfo.titan.radiusKm * 1000 < 280000
    }
    return true
  }
  private terrainShadows = true
  private bodyTerrainShadows = new Map<BodyId, boolean>()
  setTerrainShadows(enabled: boolean, body?: BodyId) { if (body) this.bodyTerrainShadows.set(body, enabled); else this.terrainShadows = enabled }
  setEarthFeaturesEnabled(enabled: boolean) { this.earthSurface?.setFeaturesEnabled(enabled) }
  setHighResHillshade(enabled: boolean) { this.planetSurfaces.forEach(surface => { surface.hillshade.enabled.value = enabled ? 1 : 0 }) }
  setSurfaceDetail(enabled: boolean) { this.earthSurface.state.detail.value = enabled ? 1 : 0; this.planetSurfaces.forEach(surface => { surface.state.detail.value = enabled ? 1 : 0 }) }
  pilot(id: string, altitude?: number) {
    const location = pilotLocations.find(p => p.id === id)
    if (!location) return
    this.surfaceLocation(location.body, location.lat, location.lon, altitude ?? location.altitude)
  }
  surfaceLocation(body: BodyId, lat: number, lon: number, altitude = 12000) {
    if (![lat, lon, altitude].every(Number.isFinite) || lat < -90 || lat > 90 || altitude < 100) return
    this.focus(body)
    this.focusDistance = null; this.focusDirection = null
    const direction = geoDirection(lat, lon).applyQuaternion(this.bodies.get(body)!.quaternion)
    const boundary = isGiantBody(body) ? giantBoundaryRadius(giantPlanetProfiles[body], geoDirection(lat, lon), 0) : radiusAu(body)
    this.camera.position.copy(direction).multiplyScalar(boundary + Math.max(isGiantBody(body) ? 20000 : 100, altitude) / 149_597_870_700)
    this.pilotAltitude = { direction: geoDirection(lat, lon), altitude, until: performance.now() + 15000 }
    this.camera.up.set(0, 1, 0).applyQuaternion(this.bodies.get(body)!.quaternion)
    this.camera.lookAt(0, 0, 0)
    this.rebaseControls()
  }
  pilotImageSample() {
    this.renderFrame()
    const gl = this.renderer.getContext(), pixels = new Uint8Array(32 * 32 * 4)
    gl.readPixels(Math.floor(gl.drawingBufferWidth / 2)-16, Math.floor(gl.drawingBufferHeight / 2)-16, 32, 32, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
    return Array.from(pixels)
  }
  pilotMetrics() {
    // Final-frame diagnostics include HDR allocation and compatibility fallback.
    return { renderPipeline: this.renderPipeline.metrics(), surfaces: { ...Object.fromEntries([...this.planetSurfaces].map(([id, surface]) => [id, surface.metrics()])), earth: this.earthSurface.metrics() }, residentSolidSurfaces: this.recentSolidSurfaces.filter(id => this.planetSurfaces.get(id)?.resident), hillshade: Object.fromEntries([...this.planetSurfaces].map(([id, surface]) => [id, surface.hillshade.metrics()])), selected: this.selected, elevationDecoder: 'libwebp-wasm', sunElevationDegrees: THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(this.camera.position.clone().normalize().dot(this.sunLight.position.clone().sub(this.bodies.get(this.selected)!.position).normalize()), -1, 1))), altitudeMeters: this.lastAltitudeMeters, classificationReady: this.earthSurface.vectors.metrics().ready, lunarSourceError: '', global: Object.fromEntries([...this.terrain].map(([id, layer]) => [id, layer.metrics()])), regional: Object.fromEntries([...this.regional].map(([id, layer]) => [id, layer.metrics()])),
      renderer: { calls: this.renderer.info.render.calls, triangles: this.renderer.info.render.triangles, textures: this.renderer.info.memory.textures, geometries: this.renderer.info.memory.geometries, programs: this.renderer.info.programs?.length ?? 0 } }
  }

  private pruneUnpinnedDynamicBodies(keepId?: string) {
    for (const [id, entry] of [...this.dynamicBodies]) {
      if (id !== keepId && !entry.pinned) this.removeCatalogBody(id)
    }
  }

  private orientDynamicBody(entry: DynamicSmallBodyEntry) {
    const tilt = 23.43928 * DEG
    const toScene = (v: THREE.Vector3) => new THREE.Vector3(
      v.x,
      -Math.sin(tilt) * v.y + Math.cos(tilt) * v.z,
      -Math.cos(tilt) * v.y - Math.sin(tilt) * v.z,
    )
    const d = julianDate(this.date) - 2451545
    const ra = entry.spin.ra * DEG
    const dec = entry.spin.dec * DEG
    const w = ((entry.spin.w0 + entry.spin.rateDegPerDay * d) % 360) * DEG
    const poleEq = new THREE.Vector3(Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec))
    const meridianEq = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 0, 1), poleEq).normalize().applyAxisAngle(poleEq, w)
    const prime = toScene(meridianEq).normalize()
    const pole = toScene(poleEq).normalize()
    const eastBasis = new THREE.Vector3().crossVectors(prime, pole).normalize()
    entry.mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(prime, pole, eastBasis))
  }

  /** Dynamically spawn (or reuse) a search-on-demand catalog asteroid, draw its
   * heliocentric orbit, build its deterministic 3D mesh off-thread, and focus it. */
  focusCatalogBody(body: CatalogSmallBody) {
    this.pilotAltitude = null
    this.selectedSatellite = null
    this.satelliteLayer.selectSatellite(null, this.date)
    this.selectedProbe = null
    this.probeLayer.selectProbe(null, this.date)
    this.pruneUnpinnedDynamicBodies(body.id)
    let entry = this.dynamicBodies.get(body.id)
    const baseRadiusAu = body.radiusKm / AU_KM
    if (!entry) {
      const placeholder = new THREE.Mesh(
        new THREE.SphereGeometry(baseRadiusAu, 32, 24),
        new THREE.MeshStandardMaterial({ color: body.color, roughness: 0.94, metalness: 0 }),
      )
      placeholder.userData.dynamicId = body.id
      this.scene.add(placeholder)

      const satelliteOrbit = body.parentId ? body.satelliteOrbit : undefined
      const sampler: OrbitSampler = satelliteOrbit
        ? { point: (date, offset) => keplerianSatelliteOffset(satelliteOrbit, date, offset), range: () => ({ closed: true, lo: -Math.PI, hi: Math.PI }), samples: 192 }
        : { point: (date, offset) => heliocentricKeplerianPosition(body.elements, date, offset), range: () => ({ closed: true, lo: -Math.PI, hi: Math.PI }), samples: 256 }
      const orbitLine = new OrbitLine(sampler, new THREE.LineBasicMaterial({
        color: body.isMinorMoon ? '#9cd0e6' : '#6fd3d8',
        transparent: true,
        opacity: 0.58,
        depthWrite: false,
      }), true)
      orbitLine.build(this.date)
      const orbit = orbitLine.line
      this.scene.add(orbit)

      entry = {
        body,
        mesh: placeholder,
        childMesh: null,
        bvh: null,
        orbit,
        orbitLine,
        pinned: false,
        maxRadiusAu: baseRadiusAu * 1.45,
        archetype: previewArchetype(body),
        spin: catalogSpinState(body),
      }
      this.dynamicBodies.set(body.id, entry)
      this.orientDynamicBody(entry)

      const targetEntry = entry
      buildProceduralAsteroidMesh(body).then(built => {
        if (this.disposed || this.dynamicBodies.get(body.id) !== targetEntry) {
          built.geometry.dispose()
          return
        }
        if (!this.dynamicRegolithTex) this.dynamicRegolithTex = acquireRegolithTexture()
        const mat = new THREE.MeshStandardMaterial({
          color: body.color,
          vertexColors: true,
          roughness: 0.94,
          metalness: 0,
        })
        configureSmallBodyMaterial(mat, this.dynamicRegolithTex, 0.78, body.visibilityLift)
        const child = new THREE.Mesh(built.geometry, mat)
        child.scale.setScalar(baseRadiusAu)
        child.castShadow = true
        child.receiveShadow = true
        child.userData.dynamicId = body.id
        targetEntry.bvh = new MeshBvh(built.geometry)
        targetEntry.maxRadiusAu = baseRadiusAu * built.maxRadiusUnits
        targetEntry.archetype = built.archetype
        ;(targetEntry.mesh.material as THREE.Material).visible = false
        targetEntry.mesh.add(child)
        targetEntry.childMesh = child
      })
    }

    this.selectedDynamicId = body.id
    this.recenterControls(entry.maxRadiusAu)
    this.applyOrbitVisibility()
    const pos = catalogBodyPosition(body, this.date)
    const targetVec = new THREE.Vector3(pos.x, pos.y, pos.z)
    this.origin.copy(targetVec)
    const towardSun = vector('sun', this.date).sub(targetVec).normalize()
    const current = this.camera.position.clone().sub(this.controls.target).normalize()
    const tangent = current.addScaledVector(towardSun, -current.dot(towardSun))
    if (tangent.lengthSq() < 1e-6) tangent.set(0, 1, 0)
    this.focusDirection = tangent.normalize().multiplyScalar(Math.sqrt(1 - .3 * .3)).addScaledVector(towardSun, .3)
    this.focusDistance = entry.maxRadiusAu * 5.2
  }

  setCatalogBodyPinned(id: string, pinned: boolean) {
    const entry = this.dynamicBodies.get(id)
    if (!entry) return
    entry.pinned = pinned
    if (!pinned && this.selectedDynamicId !== id) this.removeCatalogBody(id)
    else this.applyOrbitVisibility()
  }

  removeCatalogBody(id: string) {
    const entry = this.dynamicBodies.get(id)
    if (!entry) return
    this.dynamicBodies.delete(id)
    if (this.selectedDynamicId === id) this.selectedDynamicId = null
    this.scene.remove(entry.mesh)
    this.scene.remove(entry.orbit)
    entry.mesh.geometry.dispose()
    ;(entry.mesh.material as THREE.Material).dispose()
    if (entry.childMesh) {
      entry.childMesh.geometry.dispose()
      ;(entry.childMesh.material as THREE.Material).dispose()
    }
    entry.orbitLine.dispose()
    ;(entry.orbit.material as THREE.Material).dispose()
  }

  focus(id: BodyId) {
    this.pilotAltitude = null
    this.selectedDynamicId = null
    this.selectedSatellite = null
    this.satelliteLayer.selectSatellite(null, this.date)
    this.selectedProbe = null
    this.probeLayer.selectProbe(null, this.date)
    this.surfaceMissionLayer.selectMission(null)
    this.launchSiteLayer.selectSite(null)
    this.pruneUnpinnedDynamicBodies()
    const focusRadius = isGiantBody(id)
      ? (giantPlanetProfiles[id].equatorialKm + 20) / AU_KM
      : (isKuiperDwarf(id) ? kuiperDwarfMaxRadiusAu(id) : null)
        ?? this.smallBodies.get(id)?.maxRadiusAu
        ?? radiusAu(id)
    this.recenterControls(focusRadius)
    this.selected = id
    this.applyOrbitVisibility()
    this.origin.copy(vector(id, this.date))
    this.focusDirection = null
    if (id === 'earth' || (!!satelliteParents[id] && id !== 'moon') || isGiantBody(id) || bodyRegistry[id].category === 'dwarf-planet' || bodyRegistry[id].category === 'asteroid' || bodyRegistry[id].category === 'comet') {
      // Show the illuminated hemisphere and terminator on initial focus.
      const towardSun = vector('sun', this.date).sub(vector(id, this.date)).normalize()
      const current = this.camera.position.clone().sub(this.controls.target).normalize()
      const tangent = current.addScaledVector(towardSun, -current.dot(towardSun))
      if (tangent.lengthSq() < 1e-6) tangent.set(0, 1, 0)
      this.focusDirection = tangent.normalize().multiplyScalar(Math.sqrt(1 - .3 * .3)).addScaledVector(towardSun, .3)
    }
    const r = (isKuiperDwarf(id) ? kuiperDwarfMaxRadiusAu(id) : null) ?? this.smallBodies.get(id)?.maxRadiusAu ?? radiusAu(id)
    this.focusDistance = id === 'sun' ? .05 : this.smallBodies.has(id) ? r * 5.2 : satelliteParents[id] ? r * 7 : r * 9
  }

  overview() {
    this.selectedDynamicId = null
    this.selectedSatellite = null
    this.satelliteLayer.selectSatellite(null, this.date)
    this.selectedProbe = null
    this.probeLayer.selectProbe(null, this.date)
    this.surfaceMissionLayer.selectMission(null)
    this.launchSiteLayer.selectSite(null)
    this.pruneUnpinnedDynamicBodies()
    this.recenterControls(radiusAu('sun'))
    this.selected = 'sun'
    this.applyOrbitVisibility()
    this.origin.set(0, 0, 0)
    this.focusDistance = 20
    this.focusDirection = null
  }

  private recenterControls(radius: number) {
    this.camera.up.set(0, 1, 0)
    this.camera.position.sub(this.controls.target)
    this.controls.target.set(0, 0, 0)
    const pad = surfaceClearanceFor(radius)
    this.controls.minDistance = radius + pad
    // Switching from a small moon close-up to a larger body must start outside
    // that body without the collision correction translating the focus target.
    const clearance = radius + pad
    if (this.camera.position.length() < clearance) {
      if (this.camera.position.lengthSq() === 0) this.camera.position.set(0, 0, 1)
      this.camera.position.setLength(clearance)
    }
    this.camera.lookAt(this.controls.target)
    this.rebaseControls()
  }

  private rebaseControls() {
    const target = this.controls.target, minDistance = this.controls.minDistance
    this.controls.dispose()
    this.controls = createCameraOrbit(this.camera, this.renderer.domElement, target, minDistance, this.onControlStart, this.hitGround, this.groundRadius)
  }

  private tick = (timestamp = performance.now()) => {
    if (this.contextLost || this.disposed) return
    this.frame = requestAnimationFrame(this.tick)
    const deltaSeconds = this.previousFrameTime === null ? 1 / 60 : Math.min(.1, Math.max(0, (timestamp - this.previousFrameTime) / 1000))
    this.previousFrameTime = timestamp
    if (this.playbackRate) {
      // Advance simulated time per rendered frame so motion is as smooth as the display.
      let next = this.date.getTime() + deltaSeconds * this.playbackRate * DAY_MS
      const hitEnd = this.playbackRate > 0 && next >= ExplorerScene.PLAYBACK_END
      const hitStart = this.playbackRate < 0 && next <= ExplorerScene.PLAYBACK_START
      const ended = hitEnd || hitStart
      if (hitEnd) { next = ExplorerScene.PLAYBACK_END; this.playbackRate = 0 }
      else if (hitStart) { next = ExplorerScene.PLAYBACK_START; this.playbackRate = 0 }
      this.setDate(new Date(next))
      this.onDateChange?.(this.date, ended)
    }
    const selectedDyn = this.selectedDynamicId ? this.dynamicBodies.get(this.selectedDynamicId) : undefined
    const selectedSat = this.selectedSatellite
    const selectedPrb = this.selectedProbe
    const target = selectedPrb
      ? (() => { const p = probeScenePosition(selectedPrb, this.date); return p ? new THREE.Vector3(p.x, p.y, p.z) : vector(selectedPrb.centerBody, this.date) })()
      : selectedSat
        ? (() => { const p = satelliteScenePosition(selectedSat, this.date); return p ? new THREE.Vector3(p.x, p.y, p.z) : vector('earth', this.date) })()
        : selectedDyn
          ? (() => { const p = catalogBodyPosition(selectedDyn.body, this.date); return new THREE.Vector3(p.x, p.y, p.z) })()
          : vector(this.selected, this.date)
    this.origin.copy(target)
    for (const id of bodyOrder) {
      const mesh = this.bodies.get(id)!
      mesh.position.copy(vector(id, this.date)).sub(this.origin)
    }
    for (const entry of this.dynamicBodies.values()) {
      const p = catalogBodyPosition(entry.body, this.date)
      entry.mesh.position.set(p.x, p.y, p.z).sub(this.origin)
    }
    const earthWorldPos = vector('earth', this.date)
    this.satelliteLayer.update(this.date, earthWorldPos, this.origin, this.camera)
    this.probeLayer.update(this.date, this.origin)
    this.updateOrbitLines()
    for (const entry of this.dynamicBodies.values()) {
      entry.orbitLine.place(entry.body.parentId && entry.body.satelliteOrbit ? vector(entry.body.parentId, this.date) : null, this.origin)
    }
    for (const [id, lightState] of this.planetaryLights) {
      updatePlanetaryLighting(id, lightState, this.bodies)
    }
    for (const orbit of this.orbits) {
      (orbit.userData.orbitLine as OrbitLine).place(orbit.userData.parent ? vector(orbit.userData.parent, this.date) : null, this.origin)
    }
    const sunPos = this.bodies.get('sun')!.position
    this.sunLight.position.copy(sunPos)
    for (const [id, comet] of this.cometActivities) {
      if (!this.orbitFilter.smallBodies && (selectedDyn || this.selected !== id)) {
        comet.group.visible = false
        continue
      }
      const v = heliocentricVelocityAt(id, this.date)
      comet.update(this.bodies.get(id)!.position, sunPos, new THREE.Vector3(v.x, v.y, v.z), this.camera)
    }
    const plumeTimeSec = timestamp / 1000
    for (const plume of this.moonPlumes.values()) {
      plume.update(sunPos, this.camera, plumeTimeSec)
    }
    for (const aurora of this.aurorae.values()) {
      aurora.update(sunPos, this.camera, plumeTimeSec)
    }
    this.beltDust.update(
      this.date,
      this.origin,
      this.camera.position.length(),
      !selectedDyn && this.selected === 'sun',
      this.renderer.getPixelRatio(),
    )
    if (this.focusDistance !== null) {
      const offset = this.camera.position.clone().sub(this.controls.target)
      const distance = offset.length()
      const blend = 1 - Math.pow(.935, deltaSeconds * 60)
      const next = Math.exp(THREE.MathUtils.lerp(Math.log(Math.max(distance, 1e-13)), Math.log(this.focusDistance), blend))
      if (this.focusDirection) offset.normalize().lerp(this.focusDirection, 1 - Math.pow(.955, deltaSeconds * 60)).normalize()
      this.camera.position.copy(this.controls.target).add(offset.setLength(next))
      this.camera.lookAt(this.controls.target)
      if (Math.abs(Math.log(next / this.focusDistance)) < .003 && (!this.focusDirection || offset.angleTo(this.focusDirection) < .003)) {
        this.focusDistance = null
        this.focusDirection = null
      }
    }
    this.controls.target.set(0, 0, 0)
    const focusedSatObj = selectedSat ? this.satelliteLayer.getFocusedObject() : null
    const focusedPrbObj = selectedPrb ? this.probeLayer.getFocusedObject() : null
    const selectedBody = focusedPrbObj ?? focusedSatObj ?? (selectedDyn ? selectedDyn.mesh : this.bodies.get(this.selected)!)
    const selectedNominalRadius = selectedPrb
      ? this.probeLayer.getFocusedRadiusAu()
      : selectedSat
        ? this.satelliteLayer.getFocusedRadiusAu()
        : selectedDyn
          ? selectedDyn.body.radiusKm / AU_KM
          : (this.giantRadius(this.selected, this.camera.position) ?? radiusAu(this.selected))
    this.controls.setBody({ id: selectedPrb ? selectedPrb.id : selectedSat ? selectedSat.id : selectedDyn ? selectedDyn.body.id : this.selected, center: selectedBody.position,
      rotation: selectedBody.quaternion, radius: selectedNominalRadius,
      clearance: surfaceClearanceFor(selectedNominalRadius),
      ellipsoid: !selectedPrb && !selectedSat && !selectedDyn && isGiantBody(this.selected) ? new THREE.Vector3(giantPlanetProfiles[this.selected].equatorialKm,
        giantPlanetProfiles[this.selected].polarKm, giantPlanetProfiles[this.selected].equatorialKm).divideScalar(AU_KM) : undefined }, this.focusDistance === null)
    if (!selectedDyn && this.smallBodies.has(this.selected)) this.touchSmallBody(this.selected)
    for (const [id, sb] of this.smallBodies) {
      if (!selectedDyn && id === this.selected) continue
      const mesh = this.bodies.get(id)!
      if (mesh.position.distanceTo(this.camera.position) < sb.maxRadiusAu * 60) this.touchSmallBody(id)
    }
    const now = performance.now(), viewportHeight = this.container.clientHeight * this.renderer.getPixelRatio()
    for (const [id, layer] of this.terrain) {
      layer.update(this.camera, viewportHeight, now, !selectedDyn && this.surfaceSelected(id))
    }
    for (const [id, layer] of this.regional) layer.update(this.camera, viewportHeight, now, !selectedDyn && this.selected === id)
    this.surfaceMissionLayer.update(this.camera, this.selected, now)
    if (this.pilotAltitude) {
      if (now > this.pilotAltitude.until) this.pilotAltitude = null
      else {
        const normal = this.pilotAltitude.direction.clone().applyQuaternion(selectedBody.quaternion)
        const ray = new THREE.Ray(normal.clone().multiplyScalar(radiusAu(this.selected) * 2), normal.clone().negate())
        const ground = this.hitGround(ray)
        if (ground) this.camera.position.copy(normal).multiplyScalar(ground.length() + this.pilotAltitude.altitude / 149_597_870_700)
      }
    }
    this.controls.update(deltaSeconds)
    // Sample after smoothed zoom has moved the camera: its footprint may
    // already be over different terrain in this frame.
    const collisionSurfaces = bodyOrder.map(id => {
      const center = this.bodies.get(id)!.position
      const baseRadius = radiusAu(id)
      const sb = this.smallBodies.get(id)
      const checkRadius = sb ? sb.maxRadiusAu : baseRadius
      const clearance = id === 'earth' ? EARTH_SURFACE_CLEARANCE : surfaceClearanceFor(baseRadius)
      // Distant bodies never need per-frame terrain surface sampling or raycasts.
      if ((selectedDyn || id !== this.selected) && center.distanceToSquared(this.camera.position) > (checkRadius * 5) ** 2) {
        return { center, radius: checkRadius, clearance }
      }
      const radius = this.giantRadius(id, this.camera.position)
        ?? this.kuiperDwarfRadius(id, this.camera.position)
        ?? sb?.cameraSurfaceRadius(this.camera.position)
        ?? this.regional.get(id as 'earth' | 'moon')?.cameraSurfaceRadius(this.camera.position)
        ?? this.terrain.get(id as TerrainBody)?.cameraSurfaceRadius(this.camera.position)
        ?? baseRadius
      return { center, radius, clearance }
    })
    let selectedSurface = collisionSurfaces[bodyOrder.indexOf(this.selected)]
    for (const entry of this.dynamicBodies.values()) {
      const baseR = entry.body.radiusKm / AU_KM
      const radius = entry.childMesh && (entry === selectedDyn || entry.mesh.position.distanceToSquared(this.camera.position) <= (entry.maxRadiusAu * 5) ** 2)
        ? radialSmallBodyRadius(entry.childMesh, entry.mesh.position, this.camera.position, entry.maxRadiusAu, baseR, entry.bvh ?? undefined)
        : entry.maxRadiusAu
      const surf = { center: entry.mesh.position, radius, clearance: surfaceClearanceFor(baseR) }
      collisionSurfaces.push(surf)
      if (entry === selectedDyn) selectedSurface = surf
    }
    if (selectedSat && focusedSatObj) {
      const satR = this.satelliteLayer.getFocusedRadiusAu()
      const surf = { center: focusedSatObj.position, radius: satR, clearance: surfaceClearanceFor(satR) }
      collisionSurfaces.push(surf)
      selectedSurface = surf
    }
    if (selectedPrb && focusedPrbObj) {
      const prbR = this.probeLayer.getFocusedRadiusAu()
      const surf = { center: focusedPrbObj.position, radius: prbR, clearance: surfaceClearanceFor(prbR) }
      collisionSurfaces.push(surf)
      selectedSurface = surf
    }
    this.controls.minDistance = selectedSurface.radius + (selectedSurface.clearance ?? SURFACE_CLEARANCE)
    const constrainNear = constrainCamera(
      this.camera.position,
      this.controls.target,
      // Orbit motion follows an arc; its straight chord can cut through the
      // selected globe even though the camera stays outside the surface.
      null,
      collisionSurfaces,
    )
    // A collision with another body must not move the selected body's pivot.
    this.controls.target.set(0, 0, 0)
    this.lastAltitudeMeters = (this.camera.position.distanceTo(selectedBody.position) - selectedSurface.radius) * 149_597_870_700
    this.ringParticles?.update(this.camera, sunPos, this.bodies, plumeTimeSec)
    const ringNear = this.ringParticles?.recommendedNearAu ?? null
    let near = constrainNear
    if (selectedSat || selectedPrb) {
      // Focused spacecraft renders in its own tight-frustum foreground pass.
      // Keep main-camera near tight enough to show the trajectory line right at
      // the spacecraft, while clamping to >= 0.5% of nearest planet distance so
      // nearby planets & atmospheric raymarching keep crisp 24-bit depth.
      let celestialAltitude = Infinity
      for (let i = 0; i < collisionSurfaces.length - 1; i++) {
        const s = collisionSurfaces[i]
        celestialAltitude = Math.min(celestialAltitude, this.camera.position.distanceTo(s.center) - s.radius)
      }
      const distToCraft = this.camera.position.distanceTo(selectedBody.position)
      const craftNear = Math.max(1e-10, Math.min(0.01, distToCraft * 0.1))
      const planetSafeNear = celestialAltitude < 0.05 ? Math.max(1e-10, celestialAltitude * 0.0005) : 1e-10
      near = Math.max(planetSafeNear, Math.min(craftNear, Math.max(1e-10, celestialAltitude * 0.1)))
    }
    if (ringNear !== null) near = Math.min(near, ringNear)
    const camDist = this.camera.position.length()
    const far = camDist > 5 ? Math.max(400, camDist * 4 + 1400) : 250
    if (Math.abs(near - this.camera.near) > this.camera.near * .01 || Math.abs(far - this.camera.far) > this.camera.far * .01) {
      this.camera.near = near
      this.camera.far = far
      this.camera.updateProjectionMatrix()
    }
    this.sky.syncCamera(this.camera)
    const earthActive = this.selected === 'earth' || (Boolean(selectedPrb || selectedSat) && this.isBodyNearbyCamera('earth'))
    this.earthSurface.update(this.camera, viewportHeight, now, earthActive)
    this.regional.get('earth')?.updateShadeCamera(this.camera)
    this.regional.get('moon')?.updateShadeCamera(this.camera)
    this.planetSurfaces.forEach((surface, id) => {
      const active = this.surfaceSelected(id)
      if (active) this.touchSolidSurface(id)
      surface.update(this.camera, viewportHeight, now, active)
    })
    const closeTerrain = !selectedDyn && (this.selected === 'moon' ? !!this.terrain.get('moon')?.active
      : !!this.regional.get(this.selected as 'earth' | 'moon')?.metrics().ready)
    const terrainShadowWeight = closeTerrain && (this.bodyTerrainShadows.get(this.selected) ?? this.terrainShadows) ? 1 - THREE.MathUtils.smoothstep(this.lastAltitudeMeters, 30000, 50000) : 0
    const focusedSmallBody = selectedDyn
      ? (selectedDyn.childMesh ? { center: selectedDyn.mesh.position, maxRadiusAu: selectedDyn.maxRadiusAu } : null)
      : (() => {
          const sb = this.smallBodies.get(this.selected)
          return sb ? { center: selectedBody.position, maxRadiusAu: sb.maxRadiusAu } : null
        })()
    const smallBodyShadowWeight = focusedSmallBody
      ? 1 - THREE.MathUtils.smoothstep(
          this.camera.position.distanceTo(focusedSmallBody.center),
          focusedSmallBody.maxRadiusAu * 12,
          focusedSmallBody.maxRadiusAu * 20,
        )
      : 0
    const shadowWeight = Math.max(terrainShadowWeight, smallBodyShadowWeight)
    this.terrainSun.castShadow = shadowWeight > 0
    this.terrainSun.intensity = 3 * shadowWeight
    this.sunLight.intensity = 3 * (1 - shadowWeight)
    if (smallBodyShadowWeight > 0 && focusedSmallBody) {
      const sunlight = this.sunLight.position.clone().sub(focusedSmallBody.center).normalize()
      fitSmallBodyShadow(this.terrainSun, focusedSmallBody.center, focusedSmallBody.maxRadiusAu, sunlight)
    } else if (terrainShadowWeight > 0) {
      const inward = selectedBody.position.clone().sub(this.camera.position).normalize()
      const ground = this.hitGround(new THREE.Ray(this.camera.position.clone(), inward))
        ?? this.camera.position.clone().addScaledVector(inward, Math.max(100, this.lastAltitudeMeters) / 149_597_870_700)
      const sunlight = this.sunLight.position.clone().sub(selectedBody.position).normalize()
      let maxReach: number | undefined
      if (this.selected === 'earth' && this.lastAltitudeMeters < 12000) {
        // Quantize Earth close-up shadow reach to discrete steps with hysteresis
        // so moving the camera does not continuously rescale shadow texels and flicker walls.
        const desired = Math.max(2000, this.lastAltitudeMeters * 3.5)
        if (desired > this.earthShadowReach * 1.25 || desired < this.earthShadowReach * 0.55) {
          this.earthShadowReach = desired <= 2500 ? 2500 : desired <= 5000 ? 5000 : desired <= 10000 ? 10000 : 20000
        }
        maxReach = this.earthShadowReach
      }
      fitTerrainShadow(this.terrainSun, this.camera, ground, sunlight, this.lastAltitudeMeters,
        selectedBody.position, radiusAu(this.selected), maxReach)
    }
    this.renderFrame()
    if (now - this.lastPilotMetricsAt >= 250) {
      this.lastPilotMetricsAt = now
      const regionalStatus = [...this.regional].map(([id, layer]) => [id, layer.metrics()] as const)
      const metricsKey = JSON.stringify(regionalStatus)
      if (metricsKey !== this.pilotMetricsKey) {
        this.pilotMetricsKey = metricsKey
        regionalStatus.forEach(([id, metrics]) => this.onPilotStatus?.(id, metrics))
      }
    }
    const width = this.container.clientWidth, height = this.container.clientHeight
    const declutterInputs: DeclutterInput[] = []
    const markerMeta = new Map<string, Partial<ScreenMarker>>()
    const bodyProjected = new Map<BodyId, { x: number; y: number }>()
    const tanHalfFov = Math.tan(this.camera.fov * DEG / 2)

    // Collect prominent foreground globes that can visually occlude markers behind them.
    const occluders: OccludingSphere[] = []
    for (const id of bodyOrder) {
      const mesh = this.bodies.get(id)!
      const distance = this.camera.position.distanceTo(mesh.position)
      const r = radiusAu(id)
      const projectedRadius = r * height / (2 * tanHalfFov * Math.max(distance, 1e-12))
      if (projectedRadius >= 3) {
        occluders.push({
          id,
          x: mesh.position.x,
          y: mesh.position.y,
          z: mesh.position.z,
          radius: r * 0.995,
        })
      }
    }

    for (const id of bodyOrder) {
      const mesh = this.bodies.get(id)!
      const projected = mesh.position.clone().project(this.camera)
      const distance = this.camera.position.distanceTo(mesh.position)
      const projectedRadius = radiusAu(id) * height / (2 * tanHalfFov * Math.max(distance, 1e-12))
      // Once the selected globe is visible, its center label must not intercept
      // drags intended to rotate it. Tiny overview bodies keep their labels.
      const closeSelected = !selectedDyn && id === this.selected && projectedRadius > 12
      const cat = bodyRegistry[id].category
      const isDwarf = cat === 'dwarf-planet'
      const isSmallBody = cat === 'asteroid' || cat === 'comet'
      const bodyVisible = isDwarf
        ? ((!selectedDyn && id === this.selected) || this.orbitFilter.dwarfPlanets)
        : isSmallBody
          ? ((!selectedDyn && id === this.selected) || this.orbitFilter.smallBodies)
          : true
      const x = (projected.x * .5 + .5) * width
      const y = (-projected.y * .5 + .5) * height
      bodyProjected.set(id, { x, y })
      let visible = bodyVisible && !closeSelected && projected.z > -1 && projected.z < 1 && projected.x > -1.2 && projected.x < 1.2 && projected.y > -1.2 && projected.y < 1.2
      if (visible && bodyRegistry[id].parentId) {
        const parent = parentOf(id)
        const parentPos = bodyProjected.get(parent)
        const separation = parentPos ? Math.hypot(x - parentPos.x, y - parentPos.y) : Infinity
        const parentDist = this.camera.position.distanceTo(this.bodies.get(parent)!.position)
        visible &&= (!selectedDyn && this.selected === id) || (parentDist < (parent === 'earth' ? .08 : .025) && separation >= 22)
      }
      if (visible && occluders.length > 0 && isPointOccluded(this.camera.position, mesh.position, occluders, id)) {
        visible = false
      }
      declutterInputs.push({
        id,
        x,
        y,
        visible,
        label: bodyRegistry[id].name,
        kind: bodyMarkerKind(id),
        priority: bodyMarkerPriority(id),
        selected: !selectedDyn && !selectedSat && !selectedPrb && this.selected === id,
        projectedRadiusPx: projectedRadius,
      })
    }
    for (const [id, entry] of this.dynamicBodies) {
      const projected = entry.mesh.position.clone().project(this.camera)
      const distance = this.camera.position.distanceTo(entry.mesh.position)
      const projectedRadius = entry.maxRadiusAu * height / (2 * tanHalfFov * Math.max(distance, 1e-12))
      const closeSelected = id === this.selectedDynamicId && projectedRadius > 12
      let visible = !closeSelected && projected.z > -1 && projected.z < 1 && projected.x > -1.2 && projected.x < 1.2 && projected.y > -1.2 && projected.y < 1.2
      if (visible && occluders.length > 0 && isPointOccluded(this.camera.position, entry.mesh.position, occluders)) {
        visible = false
      }
      declutterInputs.push({
        id,
        x: (projected.x * .5 + .5) * width,
        y: (-projected.y * .5 + .5) * height,
        visible,
        label: entry.body.label,
        kind: 'small-body',
        priority: 390,
        selected: id === this.selectedDynamicId,
        pinned: entry.pinned,
        projectedRadiusPx: projectedRadius,
      })
      markerMeta.set(id, { label: entry.body.label, color: entry.body.color, isCatalog: true })
    }
    const satMarkers = this.satelliteLayer.projectMarkers(this.date, earthWorldPos, this.origin, this.camera, width, height)
    for (const sm of satMarkers) {
      const isFocusedSat = selectedSat?.id === sm.id
      const satDist = focusedSatObj ? this.camera.position.distanceTo(focusedSatObj.position) : Infinity
      const satProjectedRadius = this.satelliteLayer.getFocusedRadiusAu() * height / (2 * tanHalfFov * Math.max(satDist, 1e-12))
      const closeSat = isFocusedSat && satProjectedRadius > 55
      let visible = sm.visible && !closeSat
      if (visible && occluders.length > 0 && isPointOccluded(this.camera.position, { x: sm.wx, y: sm.wy, z: sm.wz }, occluders)) {
        visible = false
      }
      declutterInputs.push({
        id: sm.id,
        x: sm.x,
        y: sm.y,
        visible,
        label: sm.label,
        kind: 'satellite',
        priority: 500,
        selected: sm.selected,
        pinned: sm.pinned,
      })
      markerMeta.set(sm.id, { label: sm.label, color: sm.color, isSatellite: true })
    }
    const prbMarkers = this.probeLayer.projectMarkers(this.date, this.origin, this.camera, width, height)
    for (const pm of prbMarkers) {
      let visible = pm.visible
      if (visible && occluders.length > 0 && isPointOccluded(this.camera.position, { x: pm.wx, y: pm.wy, z: pm.wz }, occluders)) {
        visible = false
      }
      declutterInputs.push({
        id: pm.id,
        x: pm.x,
        y: pm.y,
        visible,
        label: pm.label,
        kind: 'probe',
        priority: 520,
        selected: pm.selected,
        pinned: pm.pinned,
      })
      markerMeta.set(pm.id, { label: pm.label, color: pm.color, isProbe: true })
    }
    const siteMarkers = this.surfaceMissionLayer.projectMarkers(this.camera, this.selected, width, height)
    for (const sm of siteMarkers) {
      declutterInputs.push({
        id: sm.id,
        x: sm.x,
        y: sm.y,
        visible: sm.visible,
        label: sm.label,
        kind: 'surface-mission',
        priority: sm.active ? 470 : 445,
        selected: sm.selected,
      })
      markerMeta.set(sm.id, { label: sm.label, color: sm.color, isSurfaceMission: true })
    }
    const launchMarkers = this.launchSiteLayer.projectMarkers(this.camera, this.selected, width, height)
    for (const lm of launchMarkers) {
      declutterInputs.push({
        id: lm.id,
        x: lm.x,
        y: lm.y,
        visible: lm.visible,
        label: lm.label,
        kind: 'launch-site',
        priority: 460 + Math.min(lm.upcomingCount, 30),
        selected: lm.selected,
      })
      markerMeta.set(lm.id, { label: lm.label, color: lm.color, isLaunchSite: true })
    }

    const decluttered = this.markerDeclutterer.declutter(declutterInputs, width, height)
    const markers: ScreenMarker[] = decluttered.map(d => ({
      ...markerMeta.get(d.id),
      id: d.id,
      x: d.x,
      y: d.y,
      visible: d.visible,
      showPoint: d.showPoint,
      showLabel: d.showLabel,
      placement: d.placement,
    }))
    this.onMarkers(markers)
  }

  private renderFrame() {
    this.sky.syncCamera(this.camera)
    this.renderPipeline.render(this.scene, this.camera, atmosphereBodyOrder.filter(id => this.bodies.has(id)).map(id => ({
      id, date: this.date, body: this.bodies.get(id)!, sun: this.bodies.get('sun')!.position, solarColor: this.sunLight.color,
      stars: this.sky,
    })), this.date, this.bodies)
    this.satelliteLayer.renderForeground(
      this.renderer,
      this.camera,
      this.bodies.get('sun')!.position,
      this.bodies.get('earth')!.position,
    )
    this.probeLayer.renderForeground(
      this.renderer,
      this.camera,
      this.bodies.get('sun')!.position,
    )
  }

  private resize() {
    const width = this.container.clientWidth, height = this.container.clientHeight
    const pixelRatio = Math.min(window.devicePixelRatio, 2)
    this.renderer.setPixelRatio(pixelRatio)
    this.sky.setPixelRatio(pixelRatio)
    this.renderer.setSize(width, height)
    this.renderPipeline.resize()
    this.camera.aspect = width / Math.max(height, 1)
    this.camera.updateProjectionMatrix()
  }

  dispose() {
    this.disposed = true
    for (const id of [...this.dynamicBodies.keys()]) this.removeCatalogBody(id)
    if (this.dynamicRegolithTex) {
      releaseRegolithTexture()
      this.dynamicRegolithTex = null
    }
    this.planetSurfaces.forEach(surface => surface.dispose())
    this.smallBodies.forEach(sb => sb.dispose())
    this.cometActivities.forEach(comet => { this.scene.remove(comet.group); comet.dispose() })
    this.moonPlumes.forEach(plume => plume.dispose())
    this.aurorae.forEach(aurora => aurora.dispose())
    this.beltDust.dispose()
    this.ringParticles?.dispose()
    this.satelliteLayer.dispose()
    this.probeLayer.dispose()
    this.surfaceMissionLayer.dispose()
    this.earthSurface.dispose()
    cancelAnimationFrame(this.frame)
    this.resizeObserver.disconnect()
    this.controls.dispose()
    this.regional.forEach((layer, id) => { if (id !== 'earth') layer.dispose() })
    this.surfaces.forEach(s => {
      s.classification.value?.dispose()
      s.detailMap.value?.dispose()
      s.mediumDetailMap.value?.dispose()
    })
    this.terrain.forEach((layer, id) => { if (!isSolidSurfaceBody(id)) layer.dispose() })
    // Atmosphere-owned proxy meshes detach before generic scene disposal.
    this.renderPipeline.dispose()
    this.sky.dispose()
    this.scene.traverse(object => {
      if (object instanceof THREE.Mesh || object instanceof THREE.Line || object instanceof THREE.Points || object instanceof THREE.Sprite) {
        object.geometry?.dispose()
        if (object instanceof THREE.Mesh) object.customDepthMaterial?.dispose()
        const materials = Array.isArray(object.material) ? object.material : [object.material]
        materials.forEach(material => {
          if ('map' in material && material.map instanceof THREE.Texture) material.map.dispose()
          material.dispose()
        })
      }
    })
    this.terrainSun.shadow.dispose()
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost)
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored)
    this.renderer.domElement.removeEventListener('pointerdown', this.handlePointerDown)
    this.renderer.domElement.removeEventListener('pointerup', this.handlePointerUp)
    this.renderer.domElement.removeEventListener('pointermove', this.handlePointerMove)
    this.renderer.domElement.removeEventListener('pointerleave', this.handlePointerLeave)
    this.renderer.dispose()
    this.renderer.domElement.remove()
  }
}
