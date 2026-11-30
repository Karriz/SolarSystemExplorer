import * as THREE from 'three'
import { julianDate, positionAt, type BodyId } from '../ephemeris.ts'
import { isProbeInOrbitScope, type OrbitScope } from '../orbitLines.ts'
import {
  AU_KM,
  interpolateProbeOffset,
  type SpaceProbe,
  type SpaceProbeCatalogIndex,
} from './spaceProbes.ts'
import {
  buildProceduralSpacecraft,
  disposeObject3D,
  loadSpacecraftGlb,
} from './SpacecraftModelLoader.ts'

type ProbeTrackEntry = {
  probe: SpaceProbe
  pastLine: THREE.Line
  futureLine: THREE.Line
  pastMat: THREE.LineBasicMaterial
  futureMat: THREE.LineBasicMaterial
  anchor: THREE.Vector3
  builtJd: number
  pinned: boolean
}

const _tmpVec = new THREE.Vector3()
const _vel = new THREE.Vector3()
const _up = new THREE.Vector3()
const _right = new THREE.Vector3()
const _basis = new THREE.Matrix4()

/**
 * Compute a right-handed unit quaternion whose +Z axis aligns with `velocity`
 * and whose +Y axis stays as close to ecliptic north (+Y) as possible.
 * Returns false if `velocity` is near zero.
 */
export function orientQuaternionAlongVelocity(
  velocity: { x: number; y: number; z: number },
  target: THREE.Quaternion,
): boolean {
  _vel.set(velocity.x, velocity.y, velocity.z)
  if (_vel.lengthSq() <= 1e-18) return false
  _vel.normalize()
  _up.set(0, 1, 0)
  _right.crossVectors(_up, _vel)
  if (_right.lengthSq() < 1e-6) {
    _up.set(1, 0, 0)
    _right.crossVectors(_up, _vel)
  }
  _right.normalize()
  _up.crossVectors(_vel, _right).normalize()
  _basis.makeBasis(_right, _up, _vel)
  target.setFromRotationMatrix(_basis).normalize()
  return true
}

/**
 * Renders active deep-space probes from baked JPL Horizons Hermite trajectories:
 * - Past (solid) and predicted future (dimmed) trajectory polylines anchored to
 *   each probe's center body (Sun, Earth, Mars, or Jupiter) in double precision
 * - Close-up 3D spacecraft model (procedural fallback + lazy-loaded NASA GLB)
 *   rendered in an isolated tight-frustum foreground pass so planets/Sun retain
 *   full 24-bit depth precision
 * - Screen-space clickable markers for visible/selected/pinned probes
 */
export class ProbeLayer {
  private readonly scene: THREE.Scene
  private index: SpaceProbeCatalogIndex | null = null
  private enabled = false
  private showOrbits = true

  private readonly tracks = new Map<string, ProbeTrackEntry>()
  private selectedId: string | null = null

  private readonly foregroundScene = new THREE.Scene()
  private readonly foregroundCamera = new THREE.PerspectiveCamera(48, 1, 1e-12, 1e-6)
  private readonly foregroundSun = new THREE.DirectionalLight('#fff0d0', 2.8)
  private focusedGroup: THREE.Group | null = null
  private focusedProbeId: string | null = null
  private focusedRadiusAu = (12 / 1000) / AU_KM
  private glbLoadToken = 0

  constructor(scene: THREE.Scene) {
    this.scene = scene
    this.foregroundScene.add(new THREE.AmbientLight('#c5d8f0', 0.28))
    this.foregroundScene.add(new THREE.HemisphereLight('#d8e8ff', '#2a3a52', 0.4))
    this.foregroundScene.add(this.foregroundSun)
  }

  setCatalog(index: SpaceProbeCatalogIndex) {
    this.index = index
  }

  getCatalog(): SpaceProbeCatalogIndex | null { return this.index }

  setEnabled(enabled: boolean) {
    this.enabled = enabled
    this.syncVisibility()
  }

  isEnabled(): boolean { return this.enabled }

  setShowOrbits(show: boolean) {
    this.showOrbits = show
    this.syncVisibility()
  }

  getFocusedRadiusAu(): number { return this.focusedRadiusAu }

  getFocusedObject(): THREE.Group | null { return this.focusedGroup }

  selectProbe(probe: SpaceProbe | null, date: Date) {
    const nextId = probe?.id ?? null
    if (nextId !== this.selectedId) {
      if (this.selectedId) {
        const prev = this.tracks.get(this.selectedId)
        if (prev && !prev.pinned) this.removeTrack(this.selectedId)
      }
      this.selectedId = nextId
    }

    if (!probe) {
      this.clearFocusedMesh()
      this.syncVisibility()
      return
    }

    this.ensureTrack(probe, false, date)
    this.ensureFocusedMesh(probe)
    this.syncVisibility()
  }

  setPinned(probe: SpaceProbe, pinned: boolean, date: Date) {
    const existing = this.tracks.get(probe.id)
    if (pinned) {
      if (existing) existing.pinned = true
      else this.ensureTrack(probe, true, date)
    } else if (existing) {
      existing.pinned = false
      if (this.selectedId !== probe.id) this.removeTrack(probe.id)
    }
    this.syncVisibility()
  }

  private ensureTrack(probe: SpaceProbe, pinned: boolean, date: Date): ProbeTrackEntry {
    let entry = this.tracks.get(probe.id)
    if (entry) {
      entry.pinned = entry.pinned || pinned
      return entry
    }
    const pastMat = new THREE.LineBasicMaterial({
      color: probe.color,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    })
    const futureMat = new THREE.LineBasicMaterial({
      color: probe.color,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    })
    const pastLine = new THREE.Line(new THREE.BufferGeometry(), pastMat)
    const futureLine = new THREE.Line(new THREE.BufferGeometry(), futureMat)
    pastLine.frustumCulled = false
    futureLine.frustumCulled = false
    this.scene.add(pastLine, futureLine)

    entry = {
      probe,
      pastLine,
      futureLine,
      pastMat,
      futureMat,
      anchor: new THREE.Vector3(),
      builtJd: Number.NaN,
      pinned,
    }
    this.buildTrackGeometry(entry, julianDate(date))
    this.tracks.set(probe.id, entry)
    return entry
  }

  private buildTrackGeometry(entry: ProbeTrackEntry, currentJd: number) {
    const probe = entry.probe
    const clampedJd = Math.min(probe.endJd, Math.max(probe.startJd, currentJd))
    const current = interpolateProbeOffset(probe, clampedJd)
    if (!current) return
    const ax = current.offsetAu.x
    const ay = current.offsetAu.y
    const az = current.offsetAu.z
    entry.anchor.set(ax, ay, az)

    // For fast planetary orbiters (e.g. MRO ~112 min period), draw a clean window
    // around currentJd instead of hundreds of overlapping orbits.
    const totalSpanDays = probe.endJd - probe.startJd
    let minJd = probe.startJd
    let maxJd = probe.endJd
    if (probe.centerBody === 'moon') {
      minJd = Math.max(probe.startJd, clampedJd - 0.12)
      maxJd = Math.min(probe.endJd, clampedJd + 0.12)
    } else if (probe.centerBody === 'mars') {
      const span = probe.spkid === -62 ? 2.5 : probe.spkid === -41 ? 0.35 : 0.12
      minJd = Math.max(probe.startJd, clampedJd - span)
      maxJd = Math.min(probe.endJd, clampedJd + span)
    } else if (probe.centerBody === 'jupiter') {
      minJd = Math.max(probe.startJd, clampedJd - 55)
      maxJd = Math.min(probe.endJd, clampedJd + 55)
    } else if (probe.centerBody === 'earth') {
      minJd = Math.max(probe.startJd, clampedJd - 200)
      maxJd = Math.min(probe.endJd, clampedJd + 200)
    } else if (totalSpanDays > 3650 && probe.category === 'solar') {
      minJd = Math.max(probe.startJd, clampedJd - 365)
      maxJd = Math.min(probe.endJd, clampedJd + 365)
    }

    const pastPts: number[] = []
    const futurePts: number[] = []
    // Adaptive curvature-driven Hermite sampler: starts with a uniform coarse
    // grid + geometric refinement near clampedJd, then recursively subdivides
    // any segment whose tangent bends by > 2.5° (so perihelions, perijoves,
    // gravity assists, and L1/L2 halo turns render razor-smooth).
    const COS_MAX_TURN = Math.cos((2.5 * Math.PI) / 180)
    const sampleArc = (t0: number, t1: number, anchorAtEnd: boolean, out: number[]) => {
      if (t1 <= t0) return
      const span = t1 - t0
      const baseSteps = Math.max(48, Math.min(240, Math.round(span > 2 ? 180 : 96)))
      const times: number[] = []
      for (let i = 0; i <= baseSteps; i++) times.push(t0 + (span * i) / baseSteps)
      // Geometric refinement approaching clampedJd so close-up view has zero chord sag
      const baseStep = span / baseSteps
      for (let d = baseStep * 0.5; d > span * 1e-6; d *= 0.45) {
        times.push(anchorAtEnd ? t1 - d : t0 + d)
      }
      times.sort((a, b) => a - b)

      const maxVerts = 1200
      const emitSegment = (ta: number, tb: number, depth: number) => {
        const sa = interpolateProbeOffset(probe, ta)
        const sb = interpolateProbeOffset(probe, tb)
        if (!sa || !sb) return
        if (depth < 6 && out.length / 3 < maxVerts) {
          const va = sa.velocityAuPerDay
          const vb = sb.velocityAuPerDay
          const la = Math.hypot(va.x, va.y, va.z)
          const lb = Math.hypot(vb.x, vb.y, vb.z)
          if (la > 1e-12 && lb > 1e-12) {
            const cosAngle = (va.x * vb.x + va.y * vb.y + va.z * vb.z) / (la * lb)
            if (cosAngle < COS_MAX_TURN) {
              const tm = 0.5 * (ta + tb)
              emitSegment(ta, tm, depth + 1)
              emitSegment(tm, tb, depth + 1)
              return
            }
          }
        }
        out.push(sb.offsetAu.x - ax, sb.offsetAu.y - ay, sb.offsetAu.z - az)
      }

      const first = interpolateProbeOffset(probe, times[0])
      if (first) out.push(first.offsetAu.x - ax, first.offsetAu.y - ay, first.offsetAu.z - az)
      for (let i = 0; i < times.length - 1; i++) {
        if (times[i + 1] - times[i] <= 1e-9) continue
        emitSegment(times[i], times[i + 1], 0)
      }
    }

    sampleArc(minJd, clampedJd, true, pastPts)
    sampleArc(clampedJd, maxJd, false, futurePts)

    entry.pastLine.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pastPts, 3))
    entry.futureLine.geometry.setAttribute('position', new THREE.Float32BufferAttribute(futurePts, 3))
    entry.builtJd = currentJd
  }

  private removeTrack(id: string) {
    const entry = this.tracks.get(id)
    if (!entry) return
    this.tracks.delete(id)
    this.scene.remove(entry.pastLine, entry.futureLine)
    entry.pastLine.geometry.dispose()
    entry.futureLine.geometry.dispose()
    entry.pastMat.dispose()
    entry.futureMat.dispose()
  }

  private ensureFocusedMesh(probe: SpaceProbe) {
    if (this.focusedProbeId === probe.id && this.focusedGroup) return
    this.clearFocusedMesh()
    this.focusedProbeId = probe.id
    this.focusedRadiusAu = (Math.max(4, probe.spanMeters * 0.5) / 1000) / AU_KM

    const container = new THREE.Group()
    container.name = `probe:${probe.id}`
    container.add(buildProceduralSpacecraft(probe.spanMeters, probe.color))
    this.foregroundScene.add(container)
    this.focusedGroup = container

    if (probe.modelId) {
      const token = ++this.glbLoadToken
      loadSpacecraftGlb(probe.modelId, probe.spanMeters).then(glb => {
        if (!glb || token !== this.glbLoadToken || this.focusedProbeId !== probe.id || !this.focusedGroup) {
          if (glb) disposeObject3D(glb)
          return
        }
        for (const child of [...this.focusedGroup.children]) {
          this.focusedGroup.remove(child)
          disposeObject3D(child)
        }
        this.focusedGroup.add(glb)
      })
    }
  }

  private clearFocusedMesh() {
    this.glbLoadToken++
    if (this.focusedGroup) {
      this.foregroundScene.remove(this.focusedGroup)
      disposeObject3D(this.focusedGroup)
      this.focusedGroup = null
    }
    this.focusedProbeId = null
  }

  private syncVisibility() {
    for (const [id, entry] of this.tracks) {
      const isSelected = id === this.selectedId
      const visible = this.showOrbits && (isSelected || entry.pinned || this.enabled)
      entry.pastLine.visible = visible
      entry.futureLine.visible = visible
      entry.pastMat.opacity = isSelected ? 0.78 : entry.pinned ? 0.5 : 0.32
      entry.futureMat.opacity = isSelected ? 0.34 : entry.pinned ? 0.2 : 0.14
    }
  }

  private bodyWorldPosition(id: BodyId, date: Date): THREE.Vector3 {
    if (id === 'sun') return new THREE.Vector3(0, 0, 0)
    const p = positionAt(id, date)
    return new THREE.Vector3(p.x, p.y, p.z)
  }

  update(date: Date, sceneOrigin: THREE.Vector3, orbitScope?: OrbitScope) {
    if (!this.index) return
    const jd = julianDate(date)

    // Ensure tracks exist when the Probes layer is enabled
    if (this.enabled) {
      for (const probe of this.index.probes) {
        if (jd >= probe.startJd && jd <= probe.endJd && !this.tracks.has(probe.id)) {
          this.ensureTrack(probe, false, date)
        }
      }
      this.syncVisibility()
    } else {
      // Prune unpinned, unselected tracks when Probes layer is off
      for (const [id, entry] of [...this.tracks]) {
        if (id !== this.selectedId && !entry.pinned) this.removeTrack(id)
      }
    }

    for (const [id, entry] of this.tracks) {
      const probe = entry.probe
      const inSpan = jd >= probe.startJd && jd <= probe.endJd
      const isSelected = id === this.selectedId
      const inScope = orbitScope
        ? isProbeInOrbitScope(probe.centerBody, isSelected, entry.pinned, orbitScope)
        : true
      const visible = this.showOrbits && inSpan && inScope && (isSelected || entry.pinned || this.enabled)
      entry.pastLine.visible = visible
      entry.futureLine.visible = visible
      if (!visible) continue

      const rebuildDays = (probe.centerBody === 'mars' || probe.centerBody === 'moon') ? 0.004 : probe.centerBody === 'jupiter' ? 0.5 : 2.0
      if (!Number.isFinite(entry.builtJd) || Math.abs(jd - entry.builtJd) > rebuildDays) {
        this.buildTrackGeometry(entry, jd)
      }
      const centerWorld = this.bodyWorldPosition(probe.centerBody, date)
      entry.pastLine.position.copy(entry.anchor).add(centerWorld).sub(sceneOrigin)
      entry.futureLine.position.copy(entry.pastLine.position)
    }

    // Update focused 3D probe position & orientation (velocity-aligned)
    if (this.focusedGroup && this.focusedProbeId) {
      const probe = this.index.byId.get(this.focusedProbeId)
      const interp = probe ? interpolateProbeOffset(probe, jd) : null
      if (probe && interp) {
        this.focusedGroup.visible = true
        const centerWorld = this.bodyWorldPosition(probe.centerBody, date)
        this.focusedGroup.position.set(
          centerWorld.x + interp.offsetAu.x - sceneOrigin.x,
          centerWorld.y + interp.offsetAu.y - sceneOrigin.y,
          centerWorld.z + interp.offsetAu.z - sceneOrigin.z,
        )
        orientQuaternionAlongVelocity(interp.velocityAuPerDay, this.focusedGroup.quaternion)
      } else {
        this.focusedGroup.visible = false
      }
    }
  }

  renderForeground(
    renderer: THREE.WebGLRenderer,
    mainCamera: THREE.PerspectiveCamera,
    sunPos: THREE.Vector3,
  ) {
    if (!this.focusedGroup || !this.focusedGroup.visible) return
    const dist = mainCamera.position.distanceTo(this.focusedGroup.position)
    if (dist > this.focusedRadiusAu * 5000) return

    this.foregroundSun.position.copy(sunPos).sub(this.focusedGroup.position).normalize()
    this.foregroundCamera.fov = mainCamera.fov
    this.foregroundCamera.aspect = mainCamera.aspect
    this.foregroundCamera.near = Math.max(this.focusedRadiusAu * 0.02, dist * 0.01)
    this.foregroundCamera.far = Math.max(dist * 20, this.focusedRadiusAu * 500)
    this.foregroundCamera.position.copy(mainCamera.position)
    this.foregroundCamera.quaternion.copy(mainCamera.quaternion)
    this.foregroundCamera.updateProjectionMatrix()
    this.foregroundCamera.updateMatrixWorld()

    const prevAutoClear = renderer.autoClear
    renderer.autoClear = false
    renderer.clearDepth()
    renderer.render(this.foregroundScene, this.foregroundCamera)
    renderer.autoClear = prevAutoClear
  }

  projectMarkers(
    date: Date,
    sceneOrigin: THREE.Vector3,
    camera: THREE.PerspectiveCamera,
    width: number,
    height: number,
  ): Array<{ id: string; x: number; y: number; wx: number; wy: number; wz: number; visible: boolean; label: string; color: string; selected: boolean; pinned: boolean }> {
    const out: Array<{ id: string; x: number; y: number; wx: number; wy: number; wz: number; visible: boolean; label: string; color: string; selected: boolean; pinned: boolean }> = []
    if (!this.index) return out
    const jd = julianDate(date)

    for (const probe of this.index.probes) {
      const entry = this.tracks.get(probe.id)
      const isSelected = probe.id === this.selectedId
      const isPinned = Boolean(entry?.pinned)
      const showMarker = this.enabled || isSelected || isPinned
      if (!showMarker) continue

      const interp = interpolateProbeOffset(probe, jd)
      if (!interp) {
        out.push({ id: probe.id, x: 0, y: 0, wx: 0, wy: 0, wz: 0, visible: false, label: probe.name, color: probe.color, selected: isSelected, pinned: isPinned })
        continue
      }
      const centerWorld = this.bodyWorldPosition(probe.centerBody, date)
      const wx = centerWorld.x + interp.offsetAu.x - sceneOrigin.x
      const wy = centerWorld.y + interp.offsetAu.y - sceneOrigin.y
      const wz = centerWorld.z + interp.offsetAu.z - sceneOrigin.z
      _tmpVec.set(wx, wy, wz)
      const dist = camera.position.distanceTo(_tmpVec)
      const projectedRadius = (this.focusedRadiusAu * height) / (2 * Math.tan((camera.fov * Math.PI) / 360) * Math.max(dist, 1e-12))
      const closeSelected = isSelected && projectedRadius > 55
      _tmpVec.project(camera)
      const visible = !closeSelected && _tmpVec.z > -1 && _tmpVec.z < 1 && Math.abs(_tmpVec.x) <= 1.05 && Math.abs(_tmpVec.y) <= 1.05
      out.push({
        id: probe.id,
        x: (_tmpVec.x * 0.5 + 0.5) * width,
        y: (-_tmpVec.y * 0.5 + 0.5) * height,
        wx,
        wy,
        wz,
        visible,
        label: probe.name,
        color: probe.color,
        selected: isSelected,
        pinned: isPinned,
      })
    }
    return out
  }

  dispose() {
    this.clearFocusedMesh()
    for (const id of [...this.tracks.keys()]) this.removeTrack(id)
  }
}
