import * as THREE from 'three'
import { radiusAu, type BodyId } from '../ephemeris.ts'
import { geoDirection } from '../terrainPilot.ts'
import { isMapVisibleLaunchSite, launchSiteColor, type LaunchCatalogIndex, type LaunchSite } from './launchSites.ts'

export type EarthRadiusSampler = (localDir: THREE.Vector3) => number

const _dir = new THREE.Vector3()
const _worldNormal = new THREE.Vector3()
const _worldPos = new THREE.Vector3()
const _toCam = new THREE.Vector3()

/**
 * Projects clickable Earth orbital launch site pins on the visible hemisphere
 * of Earth, snapped to Earth's radius (and live Mapterhorn terrain when loaded).
 */
export class LaunchSiteLayer {
  private readonly earthMesh: THREE.Mesh
  private readonly sampleEarthRadius: EarthRadiusSampler
  private index: LaunchCatalogIndex | null = null
  private enabled = false
  private selectedId: string | null = null

  constructor(earthMesh: THREE.Mesh, sampleEarthRadius: EarthRadiusSampler) {
    this.earthMesh = earthMesh
    this.sampleEarthRadius = sampleEarthRadius
  }

  setCatalog(index: LaunchCatalogIndex) {
    this.index = index
  }

  getCatalog(): LaunchCatalogIndex | null { return this.index }

  setEnabled(enabled: boolean) {
    this.enabled = enabled
  }

  isEnabled(): boolean { return this.enabled }

  selectSite(site: LaunchSite | null) {
    this.selectedId = site?.id ?? null
  }

  projectMarkers(
    camera: THREE.PerspectiveCamera,
    selectedBody: BodyId,
    width: number,
    height: number,
  ): Array<{ id: string; x: number; y: number; visible: boolean; label: string; color: string; selected: boolean; upcomingCount: number }> {
    const out: Array<{ id: string; x: number; y: number; visible: boolean; label: string; color: string; selected: boolean; upcomingCount: number }> = []
    if (!this.index) return out

    const earthR = radiusAu('earth')
    const camDist = camera.position.distanceTo(this.earthMesh.position)
    const nearEarth = camDist < earthR * 22

    for (const site of this.index.sites) {
      const isSelected = site.id === this.selectedId
      const mapEligible = isMapVisibleLaunchSite(site)
      const shouldShow = (this.enabled && mapEligible && (selectedBody === 'earth' || nearEarth)) || isSelected
      if (!shouldShow) continue

      if (!isSelected && camDist > earthR * 24) {
        out.push({ id: site.id, x: 0, y: 0, visible: false, label: site.name, color: launchSiteColor(site), selected: isSelected, upcomingCount: site.upcomingCount })
        continue
      }

      _dir.copy(geoDirection(site.lat, site.lon))
      const r = this.sampleEarthRadius(_dir)
      _worldNormal.copy(_dir).applyQuaternion(this.earthMesh.quaternion).normalize()
      _worldPos.copy(_worldNormal).multiplyScalar(r).add(this.earthMesh.position)

      // Backface hemisphere culling
      _toCam.copy(camera.position).sub(_worldPos).normalize()
      if (_worldNormal.dot(_toCam) < 0.02) {
        out.push({ id: site.id, x: 0, y: 0, visible: false, label: site.name, color: launchSiteColor(site), selected: isSelected, upcomingCount: site.upcomingCount })
        continue
      }

      _worldPos.project(camera)
      const visible = _worldPos.z > -1 && _worldPos.z < 1 && Math.abs(_worldPos.x) <= 1.05 && Math.abs(_worldPos.y) <= 1.05
      out.push({
        id: site.id,
        x: (_worldPos.x * 0.5 + 0.5) * width,
        y: (-_worldPos.y * 0.5 + 0.5) * height,
        visible,
        label: site.upcomingCount > 0 ? `${site.name} (${site.upcomingCount})` : site.name,
        color: launchSiteColor(site),
        selected: isSelected,
        upcomingCount: site.upcomingCount,
      })
    }
    return out
  }
}
