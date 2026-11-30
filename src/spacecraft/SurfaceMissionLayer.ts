import * as THREE from 'three'
import { radiusAu, type BodyId } from '../ephemeris.ts'
import { geoDirection } from '../terrainPilot.ts'
import { AU_KM } from './earthSatellites.ts'
import { disposeObject3D, loadSpacecraftGlb } from './SpacecraftModelLoader.ts'
import type { SurfaceMission, SurfaceMissionCatalogIndex } from './surfaceMissions.ts'

export type SurfaceRadiusSampler = (body: BodyId, bodyLocalDir: THREE.Vector3) => number

type TrackObject = {
  mission: SurfaceMission
  line: THREE.Line
  material: THREE.LineBasicMaterial
  lastDrapedMs: number
}

const _dir = new THREE.Vector3()
const _worldPos = new THREE.Vector3()
const _toCam = new THREE.Vector3()
const _worldNormal = new THREE.Vector3()
const _up = new THREE.Vector3(0, 1, 0)
const _quat = new THREE.Quaternion()

/**
 * Renders planetary landing sites, terrain-draped rover traverse polylines,
 * and optional lazy-loaded close-up lander/rover 3D GLB models anchored to
 * each host body's rotating body-fixed frame.
 */
export class SurfaceMissionLayer {
  private readonly bodies: Map<BodyId, THREE.Mesh>
  private readonly sampleRadius: SurfaceRadiusSampler
  private index: SurfaceMissionCatalogIndex | null = null
  private enabled = false
  private selectedId: string | null = null

  private readonly tracks = new Map<string, TrackObject>()
  private selectedModel: { id: string; body: BodyId; group: THREE.Group } | null = null
  private modelToken = 0

  constructor(bodies: Map<BodyId, THREE.Mesh>, sampleRadius: SurfaceRadiusSampler) {
    this.bodies = bodies
    this.sampleRadius = sampleRadius
  }

  setCatalog(index: SurfaceMissionCatalogIndex) {
    if (this.index === index) return
    this.clearTracks()
    this.index = index
    for (const mission of index.missions) {
      if (!mission.track || mission.track.length < 2) continue
      const host = this.bodies.get(mission.body)
      if (!host) continue
      const material = new THREE.LineBasicMaterial({
        color: mission.color,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      })
      const line = new THREE.Line(new THREE.BufferGeometry(), material)
      line.frustumCulled = false
      line.visible = false
      host.add(line)
      const entry: TrackObject = { mission, line, material, lastDrapedMs: 0 }
      this.drapeTrack(entry, 0)
      this.tracks.set(mission.id, entry)
    }
  }

  getCatalog(): SurfaceMissionCatalogIndex | null { return this.index }

  setEnabled(enabled: boolean) {
    this.enabled = enabled
  }

  isEnabled(): boolean { return this.enabled }

  selectMission(mission: SurfaceMission | null) {
    const nextId = mission?.id ?? null
    if (nextId === this.selectedId) return
    this.selectedId = nextId
    this.clearSelectedModel()
    if (!mission || !mission.modelId) return
    const host = this.bodies.get(mission.body)
    if (!host) return

    const token = ++this.modelToken
    // Scale slightly larger than true meter span when viewing from km altitude
    // (capped at 45 m visual footprint so it's findable on 200 m MOLA/LOLA terrain)
    const displaySpan = Math.max(mission.spanMeters, 18)
    loadSpacecraftGlb(mission.modelId, displaySpan).then(glb => {
      if (!glb || token !== this.modelToken || this.selectedId !== mission.id) {
        if (glb) disposeObject3D(glb)
        return
      }
      const group = new THREE.Group()
      group.name = `surface-model:${mission.id}`
      group.add(glb)
      host.add(group)
      this.selectedModel = { id: mission.id, body: mission.body, group }
      this.placeSelectedModel(mission)
    })
  }

  private placeSelectedModel(mission: SurfaceMission) {
    if (!this.selectedModel || this.selectedModel.id !== mission.id) return
    const dir = geoDirection(mission.lat, mission.lon)
    const r = this.sampleRadius(mission.body, dir)
    const liftAu = (Math.max(6, mission.spanMeters * 0.5) / 1000) / AU_KM
    this.selectedModel.group.position.copy(dir).multiplyScalar(r + liftAu)
    _quat.setFromUnitVectors(_up, dir)
    this.selectedModel.group.quaternion.copy(_quat)
  }

  private drapeTrack(entry: TrackObject, nowMs: number, camAltMeters = 20_000) {
    const { mission, line } = entry
    const rawPts = mission.track
    if (!rawPts || rawPts.length < 2) return
    const bodyR = radiusAu(mission.body)
    const bodyKm = bodyR * AU_KM
    // Subdivide long segments (~250 m max step) so tracks hug hills and craters
    // instead of bridging across valleys in mid-air.
    const maxStepDeg = bodyKm > 50 ? (0.25 / bodyKm) * (180 / Math.PI) : 2.0
    const pts: [number, number][] = [rawPts[0]]
    for (let i = 1; i < rawPts.length; i++) {
      const [lat0, lon0] = rawPts[i - 1]
      const [lat1, lon1] = rawPts[i]
      let dLon = lon1 - lon0
      if (dLon > 180) dLon -= 360
      if (dLon < -180) dLon += 360
      const dLat = lat1 - lat0
      const degDist = Math.hypot(dLat, dLon * Math.cos(((lat0 + lat1) * 0.5 * Math.PI) / 180))
      const steps = Math.max(1, Math.min(40, Math.ceil(degDist / Math.max(1e-4, maxStepDeg))))
      for (let s = 1; s <= steps; s++) {
        const t = s / steps
        pts.push([lat0 + dLat * t, lon0 + dLon * t])
      }
    }

    // Adaptive lift: tiny (~1.5 m) up close so tracks sit right on the ground,
    // scaling up gently (~25 m) from high orbit to avoid depth z-fighting.
    const liftMeters = bodyKm < 50
      ? Math.max(0.5, Math.min(4, camAltMeters * 0.003))
      : Math.max(1.5, Math.min(25, camAltMeters * 0.002))
    const liftAu = (liftMeters / 1000) / AU_KM
    const arr = new Float32Array(pts.length * 3)
    for (let i = 0; i < pts.length; i++) {
      const [lat, lon] = pts[i]
      _dir.copy(geoDirection(lat, lon))
      const r = this.sampleRadius(mission.body, _dir) + liftAu
      arr[i * 3] = _dir.x * r
      arr[i * 3 + 1] = _dir.y * r
      arr[i * 3 + 2] = _dir.z * r
    }
    line.geometry.setAttribute('position', new THREE.BufferAttribute(arr, 3))
    entry.lastDrapedMs = nowMs
  }

  update(camera: THREE.PerspectiveCamera, selectedBody: BodyId, nowMs: number) {
    if (!this.index) return
    for (const [id, entry] of this.tracks) {
      const isSelected = id === this.selectedId
      const host = this.bodies.get(entry.mission.body)
      if (!host) {
        entry.line.visible = false
        continue
      }
      const bodyR = radiusAu(entry.mission.body)
      const dist = camera.position.distanceTo(host.position)
      const nearHost = dist < bodyR * 18
      const visible = (this.enabled || isSelected) && (entry.mission.body === selectedBody || nearHost)
      entry.line.visible = visible
      if (!visible) continue
      entry.material.opacity = isSelected ? 0.95 : 0.68
      const camAltMeters = Math.max(100, (dist - bodyR) * AU_KM * 1000)
      // Periodically re-drape visible tracks as finer terrain tiles stream in or altitude changes
      if (nowMs - entry.lastDrapedMs > 300) {
        this.drapeTrack(entry, nowMs, camAltMeters)
      }
    }

    if (this.selectedModel) {
      const mission = this.index.byId.get(this.selectedModel.id)
      if (mission) this.placeSelectedModel(mission)
    }
  }

  projectMarkers(
    camera: THREE.PerspectiveCamera,
    selectedBody: BodyId,
    width: number,
    height: number,
  ): Array<{ id: string; x: number; y: number; visible: boolean; label: string; color: string; selected: boolean; active: boolean }> {
    const out: Array<{ id: string; x: number; y: number; visible: boolean; label: string; color: string; selected: boolean; active: boolean }> = []
    if (!this.index) return out

    for (const mission of this.index.missions) {
      const isSelected = mission.id === this.selectedId
      const isActive = mission.status === 'active'
      const host = this.bodies.get(mission.body)
      if (!host) continue
      const bodyR = radiusAu(mission.body)
      const camDist = camera.position.distanceTo(host.position)
      const nearBody = camDist < bodyR * 18
      const shouldShow = (this.enabled && (mission.body === selectedBody || nearBody)) || isSelected
      if (!shouldShow) continue

      // Only show markers once the body itself is reasonably visible on screen
      if (!isSelected && camDist > bodyR * 24) {
        out.push({ id: mission.id, x: 0, y: 0, visible: false, label: mission.name, color: mission.color, selected: isSelected, active: isActive })
        continue
      }

      _dir.copy(geoDirection(mission.lat, mission.lon))
      const r = this.sampleRadius(mission.body, _dir)
      _worldNormal.copy(_dir).applyQuaternion(host.quaternion).normalize()
      _worldPos.copy(_worldNormal).multiplyScalar(r).add(host.position)

      // Backface hemisphere culling so far-side landing sites don't float through the planet
      _toCam.copy(camera.position).sub(_worldPos).normalize()
      if (_worldNormal.dot(_toCam) < 0.02) {
        out.push({ id: mission.id, x: 0, y: 0, visible: false, label: mission.name, color: mission.color, selected: isSelected, active: isActive })
        continue
      }

      _worldPos.project(camera)
      const visible = _worldPos.z > -1 && _worldPos.z < 1 && Math.abs(_worldPos.x) <= 1.05 && Math.abs(_worldPos.y) <= 1.05
      out.push({
        id: mission.id,
        x: (_worldPos.x * 0.5 + 0.5) * width,
        y: (-_worldPos.y * 0.5 + 0.5) * height,
        visible,
        label: mission.name,
        color: mission.color,
        selected: isSelected,
        active: isActive,
      })
    }
    return out
  }

  private clearSelectedModel() {
    this.modelToken++
    if (this.selectedModel) {
      this.selectedModel.group.parent?.remove(this.selectedModel.group)
      disposeObject3D(this.selectedModel.group)
      this.selectedModel = null
    }
  }

  private clearTracks() {
    for (const entry of this.tracks.values()) {
      entry.line.parent?.remove(entry.line)
      entry.line.geometry.dispose()
      entry.material.dispose()
    }
    this.tracks.clear()
  }

  dispose() {
    this.clearSelectedModel()
    this.clearTracks()
  }
}
