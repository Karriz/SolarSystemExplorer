import * as THREE from 'three'
import { radiusAu, type BodyId } from './ephemeris.ts'
import { geoDirection } from './terrainPilot.ts'
import type { ExtraMarkerLayer } from './MarkerProjectionController.ts'
import {
  PLANETARY_FEATURES,
  featuresForBody,
  surfaceFeatureColor,
  type SurfaceFeature,
} from './planetaryNomenclature.ts'

export type BodyRadiusSampler = (body: BodyId, localDir: THREE.Vector3) => number

const _dir = new THREE.Vector3()
const _worldNormal = new THREE.Vector3()
const _worldPos = new THREE.Vector3()
const _toCam = new THREE.Vector3()

/**
 * Projects clickable IAU planetary nomenclature landmarks (craters, basins,
 * mountains, canyons, seas, volcanoes) onto the visible hemisphere of the
 * focused planet or moon, revealing finer tiers as the camera approaches.
 */
export class PlanetaryNomenclatureLayer implements ExtraMarkerLayer {
  private readonly bodies: Map<BodyId, THREE.Mesh>
  private readonly sampleRadius: BodyRadiusSampler
  private enabled = false
  private selectedId: string | null = null

  constructor(bodies: Map<BodyId, THREE.Mesh>, sampleRadius: BodyRadiusSampler) {
    this.bodies = bodies
    this.sampleRadius = sampleRadius
  }

  setEnabled(enabled: boolean) {
    this.enabled = enabled
  }

  isEnabled(): boolean { return this.enabled }

  selectFeature(feature: SurfaceFeature | null) {
    this.selectedId = feature?.id ?? null
  }

  projectMarkers(
    camera: THREE.PerspectiveCamera,
    selectedBody: BodyId,
    width: number,
    height: number,
  ) {
    const out: ReturnType<ExtraMarkerLayer['projectMarkers']> = []

    // Collect features to consider: focused body's features when enabled, plus any selected feature.
    const candidates: SurfaceFeature[] = []
    if (this.enabled) {
      for (const f of featuresForBody(selectedBody)) candidates.push(f)
    }
    if (this.selectedId && !candidates.some(f => f.id === this.selectedId)) {
      const sel = PLANETARY_FEATURES.find(f => f.id === this.selectedId)
      if (sel) candidates.push(sel)
    }
    if (candidates.length === 0) return out

    for (const feature of candidates) {
      const mesh = this.bodies.get(feature.body)
      if (!mesh) continue
      const isSelected = feature.id === this.selectedId
      const bodyR = radiusAu(feature.body)
      const camDist = camera.position.distanceTo(mesh.position)
      const distRadii = camDist / Math.max(bodyR, 1e-12)

      // Progressive zoom-tier gating so orbital views stay clean and close-ups reveal details.
      const maxRadii = feature.tier === 1 ? 18 : feature.tier === 2 ? 6.5 : 3.2
      const color = surfaceFeatureColor(feature)
      const priority = (feature.tier === 1 ? 430 : feature.tier === 2 ? 415 : 400) + Math.min(20, Math.round(Math.log10(Math.max(10, feature.diameterKm)) * 5))

      if (!isSelected && distRadii > maxRadii) {
        out.push({
          id: feature.id,
          x: 0,
          y: 0,
          visible: false,
          label: feature.name,
          color,
          selected: isSelected,
          priority,
          kind: 'surface-feature',
          meta: { isFeature: true },
        })
        continue
      }

      _dir.copy(geoDirection(feature.lat, feature.lon))
      const r = this.sampleRadius(feature.body, _dir)
      _worldNormal.copy(_dir).applyQuaternion(mesh.quaternion).normalize()
      _worldPos.copy(_worldNormal).multiplyScalar(r).add(mesh.position)

      // Backface hemisphere culling
      _toCam.copy(camera.position).sub(_worldPos).normalize()
      if (_worldNormal.dot(_toCam) < 0.04) {
        out.push({
          id: feature.id,
          x: 0,
          y: 0,
          visible: false,
          label: feature.name,
          color,
          selected: isSelected,
          priority,
          kind: 'surface-feature',
          meta: { isFeature: true },
        })
        continue
      }

      _worldPos.project(camera)
      const visible = _worldPos.z > -1 && _worldPos.z < 1 && Math.abs(_worldPos.x) <= 1.05 && Math.abs(_worldPos.y) <= 1.05
      out.push({
        id: feature.id,
        x: (_worldPos.x * 0.5 + 0.5) * width,
        y: (-_worldPos.y * 0.5 + 0.5) * height,
        visible,
        label: feature.name,
        color,
        selected: isSelected,
        priority,
        kind: 'surface-feature',
        meta: { isFeature: true },
      })
    }

    return out
  }
}
