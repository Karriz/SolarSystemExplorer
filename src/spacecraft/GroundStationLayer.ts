import * as THREE from 'three'
import { radiusAu, type BodyId } from '../ephemeris.ts'
import { geoDirection } from '../terrainPilot.ts'
import type { ExtraMarkerLayer } from '../MarkerProjectionController.ts'
import {
  GROUND_STATIONS,
  groundStationColor,
  type GroundStation,
} from './groundStations.ts'

export type EarthRadiusSampler = (localDir: THREE.Vector3) => number

const _dir = new THREE.Vector3()
const _worldNormal = new THREE.Vector3()
const _worldPos = new THREE.Vector3()
const _toCam = new THREE.Vector3()

/**
 * Projects clickable major space-communications ground station pins (DSN,
 * ESTRACK, NASA NSN, KSAT, JAXA/ISRO/CNSA) on the visible hemisphere of Earth.
 */
export class GroundStationLayer implements ExtraMarkerLayer {
  private readonly earthMesh: THREE.Mesh
  private readonly sampleEarthRadius: EarthRadiusSampler
  private enabled = false
  private selectedId: string | null = null

  constructor(earthMesh: THREE.Mesh, sampleEarthRadius: EarthRadiusSampler) {
    this.earthMesh = earthMesh
    this.sampleEarthRadius = sampleEarthRadius
  }

  setEnabled(enabled: boolean) {
    this.enabled = enabled
  }

  isEnabled(): boolean { return this.enabled }

  selectStation(station: GroundStation | null) {
    this.selectedId = station?.id ?? null
  }

  projectMarkers(
    camera: THREE.PerspectiveCamera,
    selectedBody: BodyId,
    width: number,
    height: number,
  ) {
    const out: ReturnType<ExtraMarkerLayer['projectMarkers']> = []
    const earthR = radiusAu('earth')
    const camDist = camera.position.distanceTo(this.earthMesh.position)
    const nearEarth = camDist < earthR * 22

    for (const station of GROUND_STATIONS) {
      const isSelected = station.id === this.selectedId
      const shouldShow = (this.enabled && (selectedBody === 'earth' || nearEarth)) || isSelected
      if (!shouldShow) continue

      const color = groundStationColor(station)
      const priority = station.network === 'dsn' ? 472 : station.network === 'estrack' ? 464 : 456

      if (!isSelected && camDist > earthR * 24) {
        out.push({
          id: station.id,
          x: 0,
          y: 0,
          visible: false,
          label: station.name,
          color,
          selected: isSelected,
          priority,
          kind: 'ground-station',
          meta: { isGroundStation: true },
        })
        continue
      }

      _dir.copy(geoDirection(station.lat, station.lon))
      const r = this.sampleEarthRadius(_dir)
      _worldNormal.copy(_dir).applyQuaternion(this.earthMesh.quaternion).normalize()
      _worldPos.copy(_worldNormal).multiplyScalar(r).add(this.earthMesh.position)

      // Backface hemisphere culling
      _toCam.copy(camera.position).sub(_worldPos).normalize()
      if (_worldNormal.dot(_toCam) < 0.02) {
        out.push({
          id: station.id,
          x: 0,
          y: 0,
          visible: false,
          label: station.name,
          color,
          selected: isSelected,
          priority,
          kind: 'ground-station',
          meta: { isGroundStation: true },
        })
        continue
      }

      _worldPos.project(camera)
      const visible = _worldPos.z > -1 && _worldPos.z < 1 && Math.abs(_worldPos.x) <= 1.05 && Math.abs(_worldPos.y) <= 1.05
      out.push({
        id: station.id,
        x: (_worldPos.x * 0.5 + 0.5) * width,
        y: (-_worldPos.y * 0.5 + 0.5) * height,
        visible,
        label: station.name,
        color,
        selected: isSelected,
        priority,
        kind: 'ground-station',
        meta: { isGroundStation: true },
      })
    }
    return out
  }
}
