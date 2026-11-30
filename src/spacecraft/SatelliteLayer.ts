import * as THREE from 'three'
import { OrbitLine, type OrbitSampler } from '../orbitLines.ts'
import {
  AU_KM,
  EARTH_MEAN_RADIUS_KM,
  SATELLITE_CATEGORIES,
  SATELLITE_CATEGORY_META,
  eciKmToSceneOffsetAu,
  propagateSatellite,
  satelliteOffsetAu,
  type EarthSatellite,
  type EarthSatelliteCatalogIndex,
  type SatelliteCategory,
} from './earthSatellites.ts'
import {
  buildProceduralSpacecraft,
  disposeObject3D,
  loadSpacecraftGlb,
} from './SpacecraftModelLoader.ts'

export type SatelliteCategoryFilter = Record<SatelliteCategory, boolean>

export type SatelliteFootprint = {
  /** Earth central half-angle of the visibility footprint (radians). */
  centralAngleRad: number
  /** Great-circle ground radius on Earth's surface (km). */
  groundRadiusKm: number
  /** Cone base radius in AU (radius of the horizon circle on Earth). */
  rimRadiusAu: number
  /** Distance from Earth center to the horizon circle plane (AU). */
  rimCenterDistAu: number
  /** Axial cone height from satellite apex to horizon circle plane (AU). */
  coneHeightAu: number
}

/**
 * Compute the spherical horizon visibility footprint of an Earth satellite
 * at `altitudeKm` above Earth's mean radius for a given minimum ground elevation
 * angle (defaults to 0 deg geometric horizon).
 */
export function computeSatelliteFootprint(
  altitudeKm: number,
  minElevationDeg = 0,
): SatelliteFootprint | null {
  if (!Number.isFinite(altitudeKm) || altitudeKm <= 1) return null
  const rEarth = EARTH_MEAN_RADIUS_KM
  const rSat = rEarth + altitudeKm
  const elev = Math.max(0, Math.min(89, minElevationDeg)) * (Math.PI / 180)
  const ratio = (rEarth * Math.cos(elev)) / rSat
  if (ratio >= 1) return null
  const centralAngleRad = Math.max(0, Math.acos(ratio) - elev)
  const groundRadiusKm = rEarth * centralAngleRad
  // Lift the rim slightly (+0.2%) above mean radius so it clears Earth terrain without z-fighting.
  const rRimSphere = (rEarth * 1.002) / AU_KM
  const rimRadiusAu = rRimSphere * Math.sin(centralAngleRad)
  const rimCenterDistAu = rRimSphere * Math.cos(centralAngleRad)
  const coneHeightAu = Math.max(1e-10, rSat / AU_KM - rimCenterDistAu)
  return {
    centralAngleRad,
    groundRadiusKm,
    rimRadiusAu,
    rimCenterDistAu,
    coneHeightAu,
  }
}

export function defaultSatelliteCategoryFilter(): SatelliteCategoryFilter {
  const filter = {} as SatelliteCategoryFilter
  for (const cat of SATELLITE_CATEGORIES) {
    filter[cat] = SATELLITE_CATEGORY_META[cat].defaultVisible
  }
  return filter
}

type ActiveOrbitEntry = {
  sat: EarthSatellite
  orbitLine: OrbitLine
  material: THREE.LineBasicMaterial
  pinned: boolean
}

const _tmpVec = new THREE.Vector3()
const _nadir = new THREE.Vector3()
const _vel = new THREE.Vector3()
const _right = new THREE.Vector3()
const _basis = new THREE.Matrix4()
const _coneUp = new THREE.Vector3(0, -1, 0)
const _coneQuat = new THREE.Quaternion()

function createPointSpriteTexture(): THREE.CanvasTexture {
  const size = 64
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  const cx = size / 2
  const grad = ctx.createRadialGradient(cx, cx, 0, cx, cx, cx)
  grad.addColorStop(0, 'rgba(255,255,255,1)')
  grad.addColorStop(0.32, 'rgba(255,255,255,0.92)')
  grad.addColorStop(0.65, 'rgba(255,255,255,0.28)')
  grad.addColorStop(1, 'rgba(255,255,255,0)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, size, size)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  return tex
}

/**
 * Renders active Earth satellites around Earth:
 * - Bulk category-colored point cloud (1 draw call for 1,000+ satellites)
 * - Double-precision SGP4 OrbitLines for selected/pinned satellites
 * - Close-up 3D spacecraft model (procedural fallback + lazy-loaded NASA GLB)
 *   oriented in LVLH (nadir + velocity) frame when focused.
 */
export class SatelliteLayer {
  readonly group = new THREE.Group()
  private readonly scene: THREE.Scene
  private index: EarthSatelliteCatalogIndex | null = null
  private enabled = false
  private showOrbits = true
  private showVisibilityCone = false
  private categoryFilter: SatelliteCategoryFilter = defaultSatelliteCategoryFilter()

  private coneGroup: THREE.Group | null = null
  private coneMeshMat: THREE.MeshBasicMaterial | null = null
  private coneRimMat: THREE.LineBasicMaterial | null = null
  private coneNadirMat: THREE.LineBasicMaterial | null = null
  private coneNadirLine: THREE.Line | null = null

  private points: THREE.Points | null = null
  private pointsMaterial: THREE.PointsMaterial | null = null
  private spriteTexture: THREE.CanvasTexture | null = null
  private positions: Float32Array | null = null
  private lastCloudUpdateMs = Number.NaN
  private lastFilterKey = ''

  private readonly activeOrbits = new Map<string, ActiveOrbitEntry>()
  private selectedId: string | null = null
  private readonly foregroundScene = new THREE.Scene()
  private readonly foregroundCamera = new THREE.PerspectiveCamera(48, 1, 1e-12, 1e-6)
  private readonly foregroundSun = new THREE.DirectionalLight('#fff0d0', 2.8)
  private focusedGroup: THREE.Group | null = null
  private focusedSatId: string | null = null
  private focusedRadiusAu = (12 / 1000) / AU_KM
  private glbLoadToken = 0

  constructor(scene: THREE.Scene) {
    this.scene = scene
    this.group.name = 'earth-satellites'
    this.scene.add(this.group)
    this.foregroundScene.add(new THREE.AmbientLight('#c5d8f0', 0.25))
    this.foregroundScene.add(new THREE.HemisphereLight('#d8e8ff', '#3a689c', 0.55))
    this.foregroundScene.add(this.foregroundSun)
  }

  setCatalog(index: EarthSatelliteCatalogIndex) {
    if (this.index === index && this.positions && this.positions.length === index.size * 3) return
    this.disposePointCloud()
    this.index = index
    const count = index.size
    const positions = new Float32Array(count * 3)
    const colors = new Float32Array(count * 3)
    const c = new THREE.Color()
    for (let i = 0; i < count; i++) {
      c.set(index.satellites[i].color)
      colors[i * 3] = c.r
      colors[i * 3 + 1] = c.g
      colors[i * 3 + 2] = c.b
    }
    const geometry = new THREE.BufferGeometry()
    const posAttr = new THREE.BufferAttribute(positions, 3)
    posAttr.setUsage(THREE.DynamicDrawUsage)
    geometry.setAttribute('position', posAttr)
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    // Conservative bounding sphere around Earth (~GEO + margin = 60,000 km)
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 60_000 / AU_KM)

    this.spriteTexture = createPointSpriteTexture()
    this.pointsMaterial = new THREE.PointsMaterial({
      size: 6.5,
      sizeAttenuation: false,
      map: this.spriteTexture,
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.NormalBlending,
    })
    this.points = new THREE.Points(geometry, this.pointsMaterial)
    this.points.frustumCulled = false
    this.group.add(this.points)
    this.positions = positions
    this.lastCloudUpdateMs = Number.NaN
    this.lastFilterKey = ''
  }

  getCatalog(): EarthSatelliteCatalogIndex | null { return this.index }

  setEnabled(enabled: boolean) {
    this.enabled = enabled
    if (!enabled && this.points) this.points.visible = false
  }

  isEnabled(): boolean { return this.enabled }

  setShowOrbits(show: boolean) {
    this.showOrbits = show
    this.syncOrbitVisibility()
  }

  setShowVisibilityCone(show: boolean) {
    this.showVisibilityCone = show
    if (!show && this.coneGroup) this.coneGroup.visible = false
  }

  isShowVisibilityCone(): boolean { return this.showVisibilityCone }

  setCategoryFilter(patch: Partial<SatelliteCategoryFilter>) {
    this.categoryFilter = { ...this.categoryFilter, ...patch }
    this.lastFilterKey = ''
  }

  getCategoryFilter(): SatelliteCategoryFilter { return this.categoryFilter }

  getSelectedSatellite(): EarthSatellite | null {
    if (!this.selectedId || !this.index) return null
    return this.index.byId.get(this.selectedId) ?? null
  }

  getFocusedRadiusAu(): number { return this.focusedRadiusAu }

  getFocusedObject(): THREE.Group | null { return this.focusedGroup }

  /** Select and spawn a satellite's orbit line + close-up 3D mesh (procedural + lazy GLB). */
  selectSatellite(sat: EarthSatellite | null, date: Date): void {
    const nextId = sat?.id ?? null
    if (nextId !== this.selectedId) {
      // Remove previous unpinned orbit
      if (this.selectedId) {
        const prev = this.activeOrbits.get(this.selectedId)
        if (prev && !prev.pinned) this.removeOrbitEntry(this.selectedId)
      }
      this.selectedId = nextId
      this.lastFilterKey = ''
    }

    if (!sat) {
      this.clearFocusedMesh()
      this.syncOrbitVisibility()
      return
    }

    this.ensureOrbitEntry(sat, false, date)
    this.ensureFocusedMesh(sat)
    this.syncOrbitVisibility()
  }

  setPinned(sat: EarthSatellite, pinned: boolean, date: Date): void {
    const existing = this.activeOrbits.get(sat.id)
    if (pinned) {
      if (existing) {
        existing.pinned = true
      } else {
        this.ensureOrbitEntry(sat, true, date)
      }
    } else if (existing) {
      existing.pinned = false
      if (this.selectedId !== sat.id) {
        this.removeOrbitEntry(sat.id)
      }
    }
    this.syncOrbitVisibility()
  }

  private ensureOrbitEntry(sat: EarthSatellite, pinned: boolean, date: Date): ActiveOrbitEntry {
    let entry = this.activeOrbits.get(sat.id)
    if (entry) {
      entry.pinned = entry.pinned || pinned
      return entry
    }
    const periodMs = Math.max(60, Math.min(sat.periodMinutes, 2880)) * 60_000
    const sampler: OrbitSampler = {
      point: (d, offsetFrac) => {
        const t = new Date(d.getTime() + offsetFrac * periodMs)
        return satelliteOffsetAu(sat, t) ?? { x: 0, y: 0, z: 0 }
      },
      range: () => ({ closed: false, lo: -0.5, hi: 0.5 }),
      samples: 144,
    }
    const material = new THREE.LineBasicMaterial({
      color: sat.color,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    })
    const orbitLine = new OrbitLine(sampler, material, false)
    orbitLine.build(date)
    this.scene.add(orbitLine.line)
    entry = { sat, orbitLine, material, pinned }
    this.activeOrbits.set(sat.id, entry)
    return entry
  }

  private removeOrbitEntry(id: string) {
    const entry = this.activeOrbits.get(id)
    if (!entry) return
    this.activeOrbits.delete(id)
    this.scene.remove(entry.orbitLine.line)
    entry.orbitLine.dispose()
    entry.material.dispose()
  }

  private ensureFocusedMesh(sat: EarthSatellite) {
    if (this.focusedSatId === sat.id && this.focusedGroup) return
    this.clearFocusedMesh()
    this.focusedSatId = sat.id
    this.focusedRadiusAu = (Math.max(6, sat.spanMeters * 0.5) / 1000) / AU_KM

    const container = new THREE.Group()
    container.name = `spacecraft:${sat.id}`
    const procedural = buildProceduralSpacecraft(sat.spanMeters, sat.color)
    container.add(procedural)
    this.foregroundScene.add(container)
    this.focusedGroup = container

    if (sat.modelId) {
      const token = ++this.glbLoadToken
      loadSpacecraftGlb(sat.modelId, sat.spanMeters).then(glb => {
        if (!glb || token !== this.glbLoadToken || this.focusedSatId !== sat.id || !this.focusedGroup) {
          if (glb) disposeObject3D(glb)
          return
        }
        // Swap procedural placeholder for the real NASA GLB model
        for (const child of [...this.focusedGroup.children]) {
          this.focusedGroup.remove(child)
          disposeObject3D(child)
        }
        this.focusedGroup.add(glb)
      })
    }
  }

  private ensureConeGroup(): THREE.Group {
    if (this.coneGroup) return this.coneGroup
    const group = new THREE.Group()
    group.name = 'satellite-visibility-cone'

    // Unit open-ended cone: apex at y = 0, base circle of radius 1 at y = -1
    const coneGeo = new THREE.ConeGeometry(1, 1, 72, 1, true)
    coneGeo.translate(0, -0.5, 0)
    this.coneMeshMat = new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.13,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
    const coneMesh = new THREE.Mesh(coneGeo, this.coneMeshMat)
    coneMesh.renderOrder = 2
    group.add(coneMesh)

    // Horizon footprint ring at y = -1, radius = 1
    const segs = 96
    const rimPts: THREE.Vector3[] = []
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2
      rimPts.push(new THREE.Vector3(Math.cos(a), -1, Math.sin(a)))
    }
    const rimGeo = new THREE.BufferGeometry().setFromPoints(rimPts)
    this.coneRimMat = new THREE.LineBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    })
    const rimLoop = new THREE.LineLoop(rimGeo, this.coneRimMat)
    rimLoop.renderOrder = 3
    group.add(rimLoop)

    // Nadir ray from satellite apex (0,0,0) toward sub-satellite point (scaled in update)
    const nadirGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, -1, 0),
    ])
    this.coneNadirMat = new THREE.LineBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
    })
    this.coneNadirLine = new THREE.Line(nadirGeo, this.coneNadirMat)
    group.add(this.coneNadirLine)

    group.visible = false
    this.scene.add(group)
    this.coneGroup = group
    return group
  }

  private disposeConeGroup() {
    if (!this.coneGroup) return
    this.scene.remove(this.coneGroup)
    disposeObject3D(this.coneGroup)
    this.coneGroup = null
    this.coneMeshMat = null
    this.coneRimMat = null
    this.coneNadirMat = null
    this.coneNadirLine = null
  }

  private clearFocusedMesh() {
    this.glbLoadToken++
    if (this.focusedGroup) {
      this.foregroundScene.remove(this.focusedGroup)
      disposeObject3D(this.focusedGroup)
      this.focusedGroup = null
    }
    this.focusedSatId = null
  }

  private syncOrbitVisibility() {
    for (const [id, entry] of this.activeOrbits) {
      const isSelected = id === this.selectedId
      entry.orbitLine.line.visible = this.showOrbits && (isSelected || entry.pinned)
      entry.material.opacity = isSelected ? 0.78 : 0.36
    }
  }

  /**
   * Update satellite point cloud, active orbit lines, and focused spacecraft mesh.
   * Returns true if the catalog is within its SGP4 validity window at `date`.
   */
  update(
    date: Date,
    earthWorldPos: THREE.Vector3,
    sceneOrigin: THREE.Vector3,
    camera: THREE.PerspectiveCamera,
  ): boolean {
    if (!this.index) return false

    const inWindow = this.index.isDateNearEpoch(date)
    const earthRelPos = _tmpVec.copy(earthWorldPos).sub(sceneOrigin)
    const distToEarthAu = camera.position.distanceTo(earthRelPos)
    const showCloud = this.enabled && inWindow && distToEarthAu < 0.035 // ~5.2M km from Earth

    if (this.points && this.positions) {
      this.points.visible = showCloud
      this.points.position.copy(earthRelPos)
      if (showCloud) {
        const filterKey = `${this.selectedId ?? ''}:${SATELLITE_CATEGORIES.map(c => (this.categoryFilter[c] ? '1' : '0')).join('')}`
        const dtMs = Math.abs(date.getTime() - this.lastCloudUpdateMs)
        const minIntervalMs = this.categoryFilter.starlink ? 1500 : 500
        // Re-propagate cloud when time changes by >= minIntervalMs or filter/selection changes
        if (!Number.isFinite(this.lastCloudUpdateMs) || dtMs >= minIntervalMs || filterKey !== this.lastFilterKey) {
          const sats = this.index.satellites
          const pos = this.positions
          for (let i = 0; i < sats.length; i++) {
            const sat = sats[i]
            if (!this.categoryFilter[sat.category] || sat.id === this.selectedId) {
              pos[i * 3] = 1e9
              pos[i * 3 + 1] = 1e9
              pos[i * 3 + 2] = 1e9
              continue
            }
            const off = satelliteOffsetAu(sat, date)
            if (off) {
              pos[i * 3] = off.x
              pos[i * 3 + 1] = off.y
              pos[i * 3 + 2] = off.z
            } else {
              pos[i * 3] = 1e9
              pos[i * 3 + 1] = 1e9
              pos[i * 3 + 2] = 1e9
            }
          }
          const attr = this.points.geometry.getAttribute('position') as THREE.BufferAttribute
          attr.needsUpdate = true
          this.lastCloudUpdateMs = date.getTime()
          this.lastFilterKey = filterKey
        }
      }
    }

    // Update active (selected / pinned) orbit lines
    for (const [id, entry] of this.activeOrbits) {
      const isSelected = id === this.selectedId
      const visible = this.showOrbits && (isSelected || entry.pinned) && (inWindow || isSelected)
      entry.orbitLine.line.visible = visible
      if (!visible) continue
      const rebuildIntervalMs = Math.max(30_000, entry.sat.periodMinutes * 60_000 * 0.08)
      if (!Number.isFinite(entry.orbitLine.builtAt) || Math.abs(date.getTime() - entry.orbitLine.builtAt) > rebuildIntervalMs) {
        entry.orbitLine.build(date)
      }
      entry.orbitLine.place(earthWorldPos, sceneOrigin)
    }

    // Update focused 3D spacecraft position, LVLH orientation, and optional visibility cone
    let coneShown = false
    if (this.focusedGroup && this.focusedSatId) {
      const sat = this.index.byId.get(this.focusedSatId)
      const state = sat ? propagateSatellite(sat, date) : null
      if (state && sat) {
        this.focusedGroup.visible = true
        this.focusedGroup.position
          .set(
            earthWorldPos.x + state.offsetAu.x - sceneOrigin.x,
            earthWorldPos.y + state.offsetAu.y - sceneOrigin.y,
            earthWorldPos.z + state.offsetAu.z - sceneOrigin.z,
          )
        // Orient in LVLH frame: -Y toward Earth (nadir), +Z along velocity vector
        _nadir.set(-state.offsetAu.x, -state.offsetAu.y, -state.offsetAu.z).normalize()
        const velScene = eciKmToSceneOffsetAu(state.velocityKmS)
        _vel.set(velScene.x, velScene.y, velScene.z).normalize()
        _right.crossVectors(_vel, _nadir)
        if (_right.lengthSq() > 1e-10) {
          _right.normalize()
          _vel.crossVectors(_nadir, _right).normalize()
          _basis.makeBasis(_right, _nadir.clone().negate(), _vel)
          this.focusedGroup.quaternion.setFromRotationMatrix(_basis)
        }

        if (this.showVisibilityCone) {
          const fp = computeSatelliteFootprint(state.altitudeKm)
          if (fp) {
            const cone = this.ensureConeGroup()
            cone.position.copy(this.focusedGroup.position)
            _coneQuat.setFromUnitVectors(_coneUp, _nadir)
            cone.quaternion.copy(_coneQuat)
            cone.scale.set(fp.rimRadiusAu, fp.coneHeightAu, fp.rimRadiusAu)
            this.coneMeshMat?.color.set(sat.color)
            this.coneRimMat?.color.set(sat.color)
            this.coneNadirMat?.color.set(sat.color)
            if (this.coneNadirLine) {
              const altAu = state.altitudeKm / AU_KM
              this.coneNadirLine.scale.set(1, Math.min(1, altAu / fp.coneHeightAu), 1)
            }
            cone.visible = true
            coneShown = true
          }
        }
      } else {
        this.focusedGroup.visible = false
      }
    }
    if (!coneShown && this.coneGroup) {
      this.coneGroup.visible = false
    }

    return inWindow
  }

  /** Collect screen-space markers for active/pinned/selected satellites. */
  projectMarkers(
    date: Date,
    earthWorldPos: THREE.Vector3,
    sceneOrigin: THREE.Vector3,
    camera: THREE.PerspectiveCamera,
    width: number,
    height: number,
  ): Array<{ id: string; x: number; y: number; wx: number; wy: number; wz: number; visible: boolean; label: string; color: string; selected: boolean; pinned: boolean }> {
    const out: Array<{ id: string; x: number; y: number; wx: number; wy: number; wz: number; visible: boolean; label: string; color: string; selected: boolean; pinned: boolean }> = []
    if (!this.index) return out
    const inWindow = this.index.isDateNearEpoch(date)

    for (const [id, entry] of this.activeOrbits) {
      const isSelected = id === this.selectedId
      const isPinned = Boolean(entry.pinned)
      if (!inWindow && !isSelected) {
        out.push({ id, x: 0, y: 0, wx: 0, wy: 0, wz: 0, visible: false, label: entry.sat.name, color: entry.sat.color, selected: isSelected, pinned: isPinned })
        continue
      }
      const off = satelliteOffsetAu(entry.sat, date)
      if (!off) {
        out.push({ id, x: 0, y: 0, wx: 0, wy: 0, wz: 0, visible: false, label: entry.sat.name, color: entry.sat.color, selected: isSelected, pinned: isPinned })
        continue
      }
      const wx = earthWorldPos.x + off.x - sceneOrigin.x
      const wy = earthWorldPos.y + off.y - sceneOrigin.y
      const wz = earthWorldPos.z + off.z - sceneOrigin.z
      _tmpVec.set(wx, wy, wz).project(camera)
      const visible = _tmpVec.z > -1 && _tmpVec.z < 1 && Math.abs(_tmpVec.x) <= 1.05 && Math.abs(_tmpVec.y) <= 1.05
      out.push({
        id,
        x: (_tmpVec.x * 0.5 + 0.5) * width,
        y: (-_tmpVec.y * 0.5 + 0.5) * height,
        wx,
        wy,
        wz,
        visible,
        label: entry.sat.name,
        color: entry.sat.color,
        selected: isSelected,
        pinned: isPinned,
      })
    }
    return out
  }

  /**
   * Pick the nearest visible, unoccluded satellite dot within `hitRadiusPx` of
   * a viewport point `(localX, localY)` relative to the canvas top-left.
   */
  pickAtScreenPoint(
    localX: number,
    localY: number,
    width: number,
    height: number,
    earthWorldPos: THREE.Vector3,
    sceneOrigin: THREE.Vector3,
    camera: THREE.PerspectiveCamera,
    hitRadiusPx = 12,
  ): EarthSatellite | null {
    if (!this.index || !this.points || !this.points.visible || !this.positions) return null

    const ex = earthWorldPos.x - sceneOrigin.x
    const ey = earthWorldPos.y - sceneOrigin.y
    const ez = earthWorldPos.z - sceneOrigin.z
    const earthR = (EARTH_MEAN_RADIUS_KM * 0.985) / AU_KM
    const earthRSq = earthR * earthR
    const camX = camera.position.x
    const camY = camera.position.y
    const camZ = camera.position.z
    // Vector from camera to Earth center
    const ceX = ex - camX
    const ceY = ey - camY
    const ceZ = ez - camZ

    const sats = this.index.satellites
    const pos = this.positions
    const hitSqMax = hitRadiusPx * hitRadiusPx
    let bestSat: EarthSatellite | null = null
    let bestScore = Infinity

    for (let i = 0; i < sats.length; i++) {
      const sat = sats[i]
      if (!this.categoryFilter[sat.category]) continue
      const ox = pos[i * 3]
      const oy = pos[i * 3 + 1]
      const oz = pos[i * 3 + 2]
      if (ox > 1e8) continue

      const wx = ex + ox
      const wy = ey + oy
      const wz = ez + oz
      _tmpVec.set(wx, wy, wz).project(camera)
      if (_tmpVec.z <= -1 || _tmpVec.z >= 1) continue

      const sx = (_tmpVec.x * 0.5 + 0.5) * width
      const sy = (-_tmpVec.y * 0.5 + 0.5) * height
      const dx = sx - localX
      const dy = sy - localY
      const distSqPx = dx * dx + dy * dy
      if (distSqPx > hitSqMax) continue

      // Check if satellite is occluded behind Earth's globe from the camera
      const rx = wx - camX
      const ry = wy - camY
      const rz = wz - camZ
      const segLenSq = rx * rx + ry * ry + rz * rz
      if (segLenSq > 0) {
        const t = (ceX * rx + ceY * ry + ceZ * rz) / segLenSq
        if (t > 0 && t < 1) {
          const px = ceX - t * rx
          const py = ceY - t * ry
          const pz = ceZ - t * rz
          if (px * px + py * py + pz * pz < earthRSq) continue
        }
      }

      // Prefer closest in screen space, breaking ties by closer depth
      const score = distSqPx + _tmpVec.z * 0.5
      if (score < bestScore) {
        bestScore = score
        bestSat = sat
      }
    }
    return bestSat
  }

  /**
   * Render the focused close-up spacecraft in an isolated depth-cleared pass
   * with a tight near/far frustum so the main camera never has to pull its near
   * plane down to meter scale (which would crush Earth's 24-bit depth buffer).
   */
  renderForeground(
    renderer: THREE.WebGLRenderer,
    mainCamera: THREE.PerspectiveCamera,
    sunPos: THREE.Vector3,
    earthRelPos: THREE.Vector3,
  ) {
    if (!this.focusedGroup || !this.focusedGroup.visible) return
    const dist = mainCamera.position.distanceTo(this.focusedGroup.position)
    // Skip if spacecraft is too far to be visible (> 5,000x its radius)
    if (dist > this.focusedRadiusAu * 5000) return

    // Hide if occluded behind Earth's globe from the camera
    const ceX = earthRelPos.x - mainCamera.position.x
    const ceY = earthRelPos.y - mainCamera.position.y
    const ceZ = earthRelPos.z - mainCamera.position.z
    const rx = this.focusedGroup.position.x - mainCamera.position.x
    const ry = this.focusedGroup.position.y - mainCamera.position.y
    const rz = this.focusedGroup.position.z - mainCamera.position.z
    const segLenSq = rx * rx + ry * ry + rz * rz
    if (segLenSq > 0) {
      const t = (ceX * rx + ceY * ry + ceZ * rz) / segLenSq
      if (t > 0 && t < 1) {
        const px = ceX - t * rx
        const py = ceY - t * ry
        const pz = ceZ - t * rz
        const earthR = (EARTH_MEAN_RADIUS_KM * 0.995) / AU_KM
        if (px * px + py * py + pz * pz < earthR * earthR) return
      }
    }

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

  private disposePointCloud() {
    if (this.points) {
      this.group.remove(this.points)
      this.points.geometry.dispose()
      this.points = null
    }
    if (this.pointsMaterial) {
      this.pointsMaterial.dispose()
      this.pointsMaterial = null
    }
    if (this.spriteTexture) {
      this.spriteTexture.dispose()
      this.spriteTexture = null
    }
    this.positions = null
  }

  dispose() {
    this.clearFocusedMesh()
    this.disposeConeGroup()
    for (const id of [...this.activeOrbits.keys()]) this.removeOrbitEntry(id)
    this.disposePointCloud()
    this.scene.remove(this.group)
  }
}
