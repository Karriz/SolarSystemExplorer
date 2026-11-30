import * as THREE from 'three'
import { bodyOrder, parentOf, radiusAu, type BodyId } from './ephemeris'
import { bodyRegistry } from './bodyRegistry'
import type { CatalogSmallBody } from './SmallBodyCatalog'
import type { EarthSatellite } from './spacecraft/earthSatellites'
import type { SatelliteLayer } from './spacecraft/SatelliteLayer'
import type { SpaceProbe } from './spacecraft/spaceProbes'
import type { ProbeLayer } from './spacecraft/ProbeLayer'
import type { SurfaceMissionLayer } from './spacecraft/SurfaceMissionLayer'
import type { LaunchSiteLayer } from './spacecraft/LaunchSiteLayer'
import {
  isPointOccluded,
  MarkerDeclutterer,
  type DeclutterInput,
  type LabelPlacement,
  type MarkerKind,
  type OccludingSphere,
} from './markerDeclutter'

const DEG = Math.PI / 180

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
  isGroundStation?: boolean
  isFeature?: boolean
}

export type OrbitFilter = {
  planets: boolean
  dwarfPlanets: boolean
  moons: boolean
  smallBodies: boolean
}

export type DynamicMarkerSource = {
  body: CatalogSmallBody
  mesh: THREE.Mesh
  pinned: boolean
  maxRadiusAu: number
}

export type ExtraMarkerLayer = {
  projectMarkers: (
    camera: THREE.PerspectiveCamera,
    selectedBody: BodyId,
    width: number,
    height: number,
  ) => Array<{
    id: string
    x: number
    y: number
    visible: boolean
    label: string
    color: string
    selected: boolean
    priority: number
    kind: MarkerKind
    meta: Partial<ScreenMarker>
  }>
}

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

export type MarkerProjectionParams = {
  camera: THREE.PerspectiveCamera
  width: number
  height: number
  date: Date
  origin: THREE.Vector3
  earthWorldPos: THREE.Vector3
  selected: BodyId
  selectedDynamicId: string | null
  selectedSatellite: EarthSatellite | null
  selectedProbe: SpaceProbe | null
  orbitFilter: OrbitFilter
  bodies: Map<BodyId, THREE.Mesh>
  dynamicBodies: Map<string, DynamicMarkerSource>
  satelliteLayer: SatelliteLayer
  probeLayer: ProbeLayer
  surfaceMissionLayer: SurfaceMissionLayer
  launchSiteLayer: LaunchSiteLayer
  extraLayers?: ExtraMarkerLayer[]
}

/**
 * Projects all 3D scene entities (bodies, catalog objects, satellites, probes,
 * surface missions, launch sites, and optional surface layers) into screen-space
 * markers with foreground-globe occlusion culling and collision-free decluttering.
 */
export class MarkerProjectionController {
  private readonly declutterer = new MarkerDeclutterer()

  project(params: MarkerProjectionParams): ScreenMarker[] {
    const {
      camera,
      width,
      height,
      date,
      origin,
      earthWorldPos,
      selected,
      selectedDynamicId,
      selectedSatellite,
      selectedProbe,
      orbitFilter,
      bodies,
      dynamicBodies,
      satelliteLayer,
      probeLayer,
      surfaceMissionLayer,
      launchSiteLayer,
      extraLayers,
    } = params

    const selectedDyn = selectedDynamicId ? dynamicBodies.get(selectedDynamicId) : undefined
    const focusedSatObj = selectedSatellite ? satelliteLayer.getFocusedObject() : null
    const declutterInputs: DeclutterInput[] = []
    const markerMeta = new Map<string, Partial<ScreenMarker>>()
    const bodyProjected = new Map<BodyId, { x: number; y: number }>()
    const tanHalfFov = Math.tan(camera.fov * DEG / 2)

    // Collect prominent foreground globes that can visually occlude markers behind them.
    const occluders: OccludingSphere[] = []
    for (const id of bodyOrder) {
      const mesh = bodies.get(id)!
      const distance = camera.position.distanceTo(mesh.position)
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
      const mesh = bodies.get(id)!
      const projected = mesh.position.clone().project(camera)
      const distance = camera.position.distanceTo(mesh.position)
      const projectedRadius = radiusAu(id) * height / (2 * tanHalfFov * Math.max(distance, 1e-12))
      // Once the selected globe is visible, its center label must not intercept
      // drags intended to rotate it. Tiny overview bodies keep their labels.
      const closeSelected = !selectedDyn && id === selected && projectedRadius > 12
      const cat = bodyRegistry[id].category
      const isDwarf = cat === 'dwarf-planet'
      const isSmallBody = cat === 'asteroid' || cat === 'comet'
      const bodyVisible = isDwarf
        ? ((!selectedDyn && id === selected) || orbitFilter.dwarfPlanets)
        : isSmallBody
          ? ((!selectedDyn && id === selected) || orbitFilter.smallBodies)
          : true
      const x = (projected.x * 0.5 + 0.5) * width
      const y = (-projected.y * 0.5 + 0.5) * height
      bodyProjected.set(id, { x, y })
      let visible = bodyVisible && !closeSelected && projected.z > -1 && projected.z < 1 && projected.x > -1.2 && projected.x < 1.2 && projected.y > -1.2 && projected.y < 1.2
      if (visible && bodyRegistry[id].parentId) {
        const parent = parentOf(id)
        const parentPos = bodyProjected.get(parent)
        const separation = parentPos ? Math.hypot(x - parentPos.x, y - parentPos.y) : Infinity
        const parentDist = camera.position.distanceTo(bodies.get(parent)!.position)
        visible &&= (!selectedDyn && selected === id) || (parentDist < (parent === 'earth' ? 0.08 : 0.025) && separation >= 22)
      }
      if (visible && occluders.length > 0 && isPointOccluded(camera.position, mesh.position, occluders, id)) {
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
        selected: !selectedDyn && !selectedSatellite && !selectedProbe && selected === id,
        projectedRadiusPx: projectedRadius,
      })
    }

    for (const [id, entry] of dynamicBodies) {
      const projected = entry.mesh.position.clone().project(camera)
      const distance = camera.position.distanceTo(entry.mesh.position)
      const projectedRadius = entry.maxRadiusAu * height / (2 * tanHalfFov * Math.max(distance, 1e-12))
      const closeSelected = id === selectedDynamicId && projectedRadius > 12
      let visible = !closeSelected && projected.z > -1 && projected.z < 1 && projected.x > -1.2 && projected.x < 1.2 && projected.y > -1.2 && projected.y < 1.2
      if (visible && occluders.length > 0 && isPointOccluded(camera.position, entry.mesh.position, occluders)) {
        visible = false
      }
      declutterInputs.push({
        id,
        x: (projected.x * 0.5 + 0.5) * width,
        y: (-projected.y * 0.5 + 0.5) * height,
        visible,
        label: entry.body.label,
        kind: 'small-body',
        priority: 390,
        selected: id === selectedDynamicId,
        pinned: entry.pinned,
        projectedRadiusPx: projectedRadius,
      })
      markerMeta.set(id, { label: entry.body.label, color: entry.body.color, isCatalog: true })
    }

    const satMarkers = satelliteLayer.projectMarkers(date, earthWorldPos, origin, camera, width, height)
    for (const sm of satMarkers) {
      const isFocusedSat = selectedSatellite?.id === sm.id
      const satDist = focusedSatObj ? camera.position.distanceTo(focusedSatObj.position) : Infinity
      const satProjectedRadius = satelliteLayer.getFocusedRadiusAu() * height / (2 * tanHalfFov * Math.max(satDist, 1e-12))
      const closeSat = isFocusedSat && satProjectedRadius > 55
      let visible = sm.visible && !closeSat
      if (visible && occluders.length > 0 && isPointOccluded(camera.position, { x: sm.wx, y: sm.wy, z: sm.wz }, occluders)) {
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

    const prbMarkers = probeLayer.projectMarkers(date, origin, camera, width, height)
    for (const pm of prbMarkers) {
      let visible = pm.visible
      if (visible && occluders.length > 0 && isPointOccluded(camera.position, { x: pm.wx, y: pm.wy, z: pm.wz }, occluders)) {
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

    const siteMarkers = surfaceMissionLayer.projectMarkers(camera, selected, width, height)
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

    const launchMarkers = launchSiteLayer.projectMarkers(camera, selected, width, height)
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

    if (extraLayers) {
      for (const layer of extraLayers) {
        for (const em of layer.projectMarkers(camera, selected, width, height)) {
          declutterInputs.push({
            id: em.id,
            x: em.x,
            y: em.y,
            visible: em.visible,
            label: em.label,
            kind: em.kind,
            priority: em.priority,
            selected: em.selected,
          })
          markerMeta.set(em.id, { label: em.label, color: em.color, ...em.meta })
        }
      }
    }

    const decluttered = this.declutterer.declutter(declutterInputs, width, height)
    return decluttered.map(d => ({
      ...markerMeta.get(d.id),
      id: d.id,
      x: d.x,
      y: d.y,
      visible: d.visible,
      showPoint: d.showPoint,
      showLabel: d.showLabel,
      placement: d.placement,
    }))
  }
}
