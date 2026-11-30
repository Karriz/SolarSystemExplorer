import { bodyInfo, heliocentricKeplerianPosition, keplerianSatelliteOffset, parentOf, positionAt, satelliteParents, type BodyId } from '../ephemeris.ts'
import type { CatalogSmallBody } from '../SmallBodyCatalog.ts'

export const AU_KM = 149_597_870.7

export function distanceLabel(id: BodyId, date: Date): string {
  if (id === 'sun') return 'CENTER OF THE SOLAR SYSTEM'
  const p = positionAt(id, date)
  const parent = positionAt(parentOf(id), date)
  const d = satelliteParents[id]
    ? Math.hypot(p.x - parent.x, p.y - parent.y, p.z - parent.z) * AU_KM
    : Math.hypot(p.x, p.y, p.z)
  if (satelliteParents[id]) {
    const distStr = d < 100 ? d.toFixed(2) : Math.round(d).toLocaleString()
    return `${distStr} km FROM ${bodyInfo[parentOf(id)].name.toUpperCase()}`
  }
  return `${d.toFixed(3)} AU FROM SUN`
}

export function compactDistance(id: BodyId, date: Date): { label: string; value: string } {
  if (id === 'sun') return { label: 'Position', value: 'System center' }
  const p = positionAt(id, date)
  const parent = positionAt(parentOf(id), date)
  if (satelliteParents[id]) {
    const d = Math.hypot(p.x - parent.x, p.y - parent.y, p.z - parent.z) * AU_KM
    const distStr = d < 100 ? d.toFixed(2) : Math.round(d).toLocaleString()
    return { label: `From ${bodyInfo[parentOf(id)].name}`, value: `${distStr} km` }
  }
  const d = Math.hypot(p.x, p.y, p.z)
  return { label: 'From Sun', value: `${d.toFixed(3)} AU` }
}

export function catalogDistanceLabel(body: CatalogSmallBody, date: Date): string {
  if (body.isMinorMoon && body.parentId && body.satelliteOrbit) {
    const parentName = bodyInfo[body.parentId].name
    const off = keplerianSatelliteOffset(body.satelliteOrbit, date)
    const km = Math.hypot(off.x, off.y, off.z) * AU_KM
    return `${Math.round(km).toLocaleString()} km FROM ${parentName.toUpperCase()}`
  }
  const pos = heliocentricKeplerianPosition(body.elements, date)
  return `${Math.hypot(pos.x, pos.y, pos.z).toFixed(3)} AU FROM SUN`
}

export function compactCatalogDistance(body: CatalogSmallBody, date: Date): { label: string; value: string } {
  if (body.isMinorMoon && body.parentId && body.satelliteOrbit) {
    const parentName = bodyInfo[body.parentId].name
    const off = keplerianSatelliteOffset(body.satelliteOrbit, date)
    const km = Math.hypot(off.x, off.y, off.z) * AU_KM
    return { label: `From ${parentName}`, value: `${Math.round(km).toLocaleString()} km` }
  }
  const pos = heliocentricKeplerianPosition(body.elements, date)
  return { label: 'From Sun', value: `${Math.hypot(pos.x, pos.y, pos.z).toFixed(3)} AU` }
}

export function radiusLabel(radiusKm: number): string {
  if (radiusKm < 1) return `${Math.round(radiusKm * 1000).toLocaleString()} m`
  if (radiusKm < 20) return `${radiusKm.toFixed(1)} km`
  return `${Math.round(radiusKm).toLocaleString()} km`
}
