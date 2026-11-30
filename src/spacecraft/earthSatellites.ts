import {
  degreesLat,
  degreesLong,
  eciToGeodetic,
  gstime,
  json2satrec,
  propagate,
  type OMMJsonObject,
  type SatRec,
} from 'satellite.js'
import { positionAt, type Vec3 } from '../ephemeris.ts'

export const AU_KM = 149_597_870.7
export const EARTH_MEAN_RADIUS_KM = 6371.0
const DEG = Math.PI / 180
const OBLIQUITY_RAD = 23.43928 * DEG
const COS_OBL = Math.cos(OBLIQUITY_RAD)
const SIN_OBL = Math.sin(OBLIQUITY_RAD)
const MU_EARTH_KM3_S2 = 398600.4418

/** SGP4 elements remain visually reliable within roughly ±14 days of their epoch. */
export const SATELLITE_EPOCH_VALID_DAYS = 14

export type SatelliteCategory =
  | 'station'
  | 'science'
  | 'weather'
  | 'earth-obs'
  | 'navigation'
  | 'geo'
  | 'notable'
  | 'starlink'
  | 'oneweb'
  | 'kuiper'
  | 'qianfan'
  | 'constellations'

export const CORE_SATELLITE_CATEGORIES: readonly SatelliteCategory[] = [
  'station',
  'science',
  'weather',
  'earth-obs',
  'navigation',
  'geo',
  'notable',
]

export const OPT_IN_SATELLITE_CATEGORIES: readonly SatelliteCategory[] = [
  'starlink',
  'oneweb',
  'kuiper',
  'qianfan',
  'constellations',
]

export const SATELLITE_CATEGORIES: readonly SatelliteCategory[] = [
  ...CORE_SATELLITE_CATEGORIES,
  ...OPT_IN_SATELLITE_CATEGORIES,
]

export const SATELLITE_CATEGORY_META: Record<
  SatelliteCategory,
  { label: string; shortLabel: string; color: string; defaultVisible: boolean; optIn?: boolean }
> = {
  station: { label: 'SPACE STATIONS', shortLabel: 'Stations', color: '#ffd166', defaultVisible: true },
  science: { label: 'SCIENCE & TELESCOPES', shortLabel: 'Science', color: '#7dd3fc', defaultVisible: true },
  weather: { label: 'WEATHER', shortLabel: 'Weather', color: '#6ee7b7', defaultVisible: true },
  'earth-obs': { label: 'EARTH OBSERVATION', shortLabel: 'Earth Obs', color: '#a5b4fc', defaultVisible: true },
  navigation: { label: 'NAVIGATION (GNSS)', shortLabel: 'GNSS', color: '#f9a8d4', defaultVisible: true },
  geo: { label: 'GEOSTATIONARY (GEO)', shortLabel: 'GEO', color: '#fda4af', defaultVisible: true },
  notable: { label: 'BRIGHT & NOTABLE LEO', shortLabel: 'Notable', color: '#cbd5e1', defaultVisible: true },
  starlink: { label: 'STARLINK CONSTELLATION', shortLabel: 'Starlink', color: '#93c5fd', defaultVisible: false, optIn: true },
  oneweb: { label: 'ONEWEB CONSTELLATION', shortLabel: 'OneWeb', color: '#5eead4', defaultVisible: false, optIn: true },
  kuiper: { label: 'PROJECT KUIPER', shortLabel: 'Kuiper', color: '#fdba74', defaultVisible: false, optIn: true },
  qianfan: { label: 'QIANFAN (G60)', shortLabel: 'Qianfan', color: '#c4b5fd', defaultVisible: false, optIn: true },
  constellations: { label: 'IRIDIUM · PLANET · SPIRE · OTHER', shortLabel: 'Other Comms', color: '#86efac', defaultVisible: false, optIn: true },
}

export type RawSatelliteTuple = [
  number,           // 0: noradId
  string,           // 1: name
  string,           // 2: intlDes
  SatelliteCategory,// 3: category
  string,           // 4: epochIso
  number,           // 5: meanMotion (rev/day)
  number,           // 6: eccentricity
  number,           // 7: inclination (deg)
  number,           // 8: raOfAscNode (deg)
  number,           // 9: argOfPericenter (deg)
  number,           // 10: meanAnomaly (deg)
  number,           // 11: bstar
  number,           // 12: meanMotionDot
  number,           // 13: meanMotionDdot
  number,           // 14: revAtEpoch
  number,           // 15: ephemerisType
  number,           // 16: elementSetNo
  string,           // 17: classification
  string,           // 18: modelId ('' if none)
  number,           // 19: spanMeters (0 if generic)
]

export type RawSatelliteCatalogPayload = {
  schema: number
  source: string
  url: string
  groups: string[]
  generatedAt: string
  epochMinIso: string
  epochMaxIso: string
  epochMedianIso: string
  counts: Record<SatelliteCategory, number>
  rows: RawSatelliteTuple[]
}

export type EarthSatellite = {
  id: string
  noradId: number
  name: string
  intlDes: string
  category: SatelliteCategory
  color: string
  epochIso: string
  epochMs: number
  meanMotionRevPerDay: number
  periodMinutes: number
  eccentricity: number
  inclinationDeg: number
  semiMajorAxisKm: number
  apogeeKm: number
  perigeeKm: number
  orbitRegime: 'LEO' | 'MEO' | 'GEO' | 'HEO'
  modelId: string
  spanMeters: number
  satrec: SatRec
}

export type SatelliteState = {
  /** Earth-centered offset in scene J2000 ecliptic AU. */
  offsetAu: Vec3
  /** Earth-centered inertial (TEME) position in km. */
  eciKm: Vec3
  /** Earth-centered inertial velocity in km/s. */
  velocityKmS: Vec3
  /** Speed relative to Earth center (km/s). */
  speedKmS: number
  /** Approximate altitude above mean Earth sphere (km). */
  altitudeKm: number
  /** Sub-satellite latitude (deg) and longitude (deg). */
  latitudeDeg: number
  longitudeDeg: number
  /** Absolute time difference from element epoch (days). */
  epochAgeDays: number
  /** True when within the recommended SGP4 accuracy window (±14 days). */
  inValidityWindow: boolean
}

/**
 * Convert an Earth-centered inertial (TEME/equatorial) vector in km to
 * SolarSystemExplorer's scene J2000 ecliptic offset in AU.
 * Uses the exact same obliquity transform as ephemeris.ts / orientation.ts.
 */
export function eciKmToSceneOffsetAu(eciKm: Vec3): Vec3 {
  const eqX = eciKm.x / AU_KM
  const eqY = eciKm.y / AU_KM
  const eqZ = eciKm.z / AU_KM
  return {
    x: eqX,
    y: -SIN_OBL * eqY + COS_OBL * eqZ,
    z: -COS_OBL * eqY - SIN_OBL * eqZ,
  }
}

export function classifyOrbitRegime(
  periodMinutes: number,
  eccentricity: number,
  perigeeKm: number,
  apogeeKm: number,
): 'LEO' | 'MEO' | 'GEO' | 'HEO' {
  if (eccentricity >= 0.25) return 'HEO'
  if (Math.abs(periodMinutes - 1436.07) < 45 && eccentricity < 0.05) return 'GEO'
  if (apogeeKm <= 2000) return 'LEO'
  if (perigeeKm > 2000 && apogeeKm < 35000) return 'MEO'
  return apogeeKm >= 35000 ? 'GEO' : 'MEO'
}

function parseUtcIsoMs(iso: string): number {
  const s = iso.trim()
  const normalized = s.endsWith('Z') || /[+-]\d\d:\d\d$/.test(s) ? s : `${s}Z`
  return Date.parse(normalized)
}

export function parseSatelliteRow(row: RawSatelliteTuple): EarthSatellite {
  const [
    noradId,
    name,
    intlDes,
    category,
    epochIso,
    meanMotion,
    eccentricity,
    inclinationDeg,
    raOfAscNode,
    argOfPericenter,
    meanAnomaly,
    bstar,
    meanMotionDot,
    meanMotionDdot,
    revAtEpoch,
    ephemerisType,
    elementSetNo,
    classification,
    modelId,
    spanMeters,
  ] = row

  const omm: OMMJsonObject = {
    OBJECT_NAME: name,
    OBJECT_ID: intlDes,
    EPOCH: epochIso,
    MEAN_MOTION: meanMotion,
    ECCENTRICITY: eccentricity,
    INCLINATION: inclinationDeg,
    RA_OF_ASC_NODE: raOfAscNode,
    ARG_OF_PERICENTER: argOfPericenter,
    MEAN_ANOMALY: meanAnomaly,
    EPHEMERIS_TYPE: ephemerisType === 0 ? 0 : undefined,
    CLASSIFICATION_TYPE: (classification || 'U') as OMMJsonObject['CLASSIFICATION_TYPE'],
    NORAD_CAT_ID: noradId,
    ELEMENT_SET_NO: elementSetNo,
    REV_AT_EPOCH: revAtEpoch,
    BSTAR: bstar,
    MEAN_MOTION_DOT: meanMotionDot,
    MEAN_MOTION_DDOT: meanMotionDdot,
  }

  const satrec = json2satrec(omm)
  const periodMinutes = 1440 / meanMotion
  const nRadPerSec = (meanMotion * 2 * Math.PI) / 86400
  const semiMajorAxisKm = Math.cbrt(MU_EARTH_KM3_S2 / (nRadPerSec * nRadPerSec))
  const apogeeKm = Math.max(0, semiMajorAxisKm * (1 + eccentricity) - EARTH_MEAN_RADIUS_KM)
  const perigeeKm = Math.max(0, semiMajorAxisKm * (1 - eccentricity) - EARTH_MEAN_RADIUS_KM)

  return {
    id: `sat:${noradId}`,
    noradId,
    name,
    intlDes,
    category,
    color: SATELLITE_CATEGORY_META[category]?.color ?? '#cbd5e1',
    epochIso,
    epochMs: parseUtcIsoMs(epochIso),
    meanMotionRevPerDay: meanMotion,
    periodMinutes,
    eccentricity,
    inclinationDeg,
    semiMajorAxisKm,
    apogeeKm,
    perigeeKm,
    orbitRegime: classifyOrbitRegime(periodMinutes, eccentricity, perigeeKm, apogeeKm),
    modelId: modelId || '',
    spanMeters: spanMeters > 0 ? spanMeters : 12,
    satrec,
  }
}

/** Propagate an Earth satellite to `date` using SGP4/SDP4. */
export function propagateSatellite(sat: EarthSatellite, date: Date): SatelliteState | null {
  const pv = propagate(sat.satrec, date)
  if (!pv || !pv.position || !pv.velocity) return null
  const pos = pv.position
  const vel = pv.velocity
  if (
    !Number.isFinite(pos.x) || !Number.isFinite(pos.y) || !Number.isFinite(pos.z) ||
    !Number.isFinite(vel.x) || !Number.isFinite(vel.y) || !Number.isFinite(vel.z)
  ) {
    return null
  }

  const rKm = Math.hypot(pos.x, pos.y, pos.z)
  if (rKm < EARTH_MEAN_RADIUS_KM * 0.9 || rKm > 1_000_000) return null

  const speedKmS = Math.hypot(vel.x, vel.y, vel.z)
  const gmst = gstime(date)
  const gd = eciToGeodetic(pos, gmst)
  const epochAgeDays = Math.abs(date.getTime() - sat.epochMs) / 86_400_000

  return {
    offsetAu: eciKmToSceneOffsetAu(pos),
    eciKm: { x: pos.x, y: pos.y, z: pos.z },
    velocityKmS: { x: vel.x, y: vel.y, z: vel.z },
    speedKmS,
    altitudeKm: gd.height,
    latitudeDeg: degreesLat(gd.latitude),
    longitudeDeg: degreesLong(gd.longitude),
    epochAgeDays,
    inValidityWindow: epochAgeDays <= SATELLITE_EPOCH_VALID_DAYS,
  }
}

/** Fast Earth-centered scene offset (AU) for bulk cloud updates without geodetic conversion. */
export function satelliteOffsetAu(sat: EarthSatellite, date: Date): Vec3 | null {
  const pv = propagate(sat.satrec, date)
  if (!pv || !pv.position) return null
  const { x, y, z } = pv.position
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return null
  return eciKmToSceneOffsetAu(pv.position)
}

/** Full heliocentric scene position (AU) for a satellite at `date`. */
export function satelliteScenePosition(sat: EarthSatellite, date: Date): Vec3 | null {
  const offset = satelliteOffsetAu(sat, date)
  if (!offset) return null
  const earth = positionAt('earth', date)
  return {
    x: earth.x + offset.x,
    y: earth.y + offset.y,
    z: earth.z + offset.z,
  }
}

export class EarthSatelliteCatalogIndex {
  readonly satellites: EarthSatellite[]
  readonly byId = new Map<string, EarthSatellite>()
  readonly byCategory = new Map<SatelliteCategory, EarthSatellite[]>()
  readonly generatedAt: string
  readonly epochMedianIso: string
  readonly epochMedianMs: number
  readonly source: string
  readonly url: string
  private readonly searchKeys: string[]

  constructor(payload: RawSatelliteCatalogPayload) {
    this.generatedAt = payload.generatedAt
    this.epochMedianIso = payload.epochMedianIso
    this.epochMedianMs = parseUtcIsoMs(payload.epochMedianIso)
    this.source = payload.source
    this.url = payload.url
    this.satellites = []
    this.searchKeys = []

    for (const cat of SATELLITE_CATEGORIES) this.byCategory.set(cat, [])

    for (const row of payload.rows) {
      try {
        const sat = parseSatelliteRow(row)
        this.satellites.push(sat)
        this.byId.set(sat.id, sat)
        this.byCategory.get(sat.category)?.push(sat)
        this.searchKeys.push(`${sat.name.toLowerCase()} ${sat.noradId} ${sat.intlDes.toLowerCase()}`)
      } catch {
        // Skip malformed OMM row defensively
      }
    }
  }

  get size(): number { return this.satellites.length }

  constellationsLoaded = false

  /** Merge additional opt-in constellation rows into this index (deduplicated by id). */
  mergePayload(payload: RawSatelliteCatalogPayload): number {
    let added = 0
    for (const row of payload.rows) {
      const id = `sat:${row[0]}`
      if (this.byId.has(id)) continue
      try {
        const sat = parseSatelliteRow(row)
        this.satellites.push(sat)
        this.byId.set(sat.id, sat)
        this.byCategory.get(sat.category)?.push(sat)
        this.searchKeys.push(`${sat.name.toLowerCase()} ${sat.noradId} ${sat.intlDes.toLowerCase()}`)
        added++
      } catch {
        // Skip malformed OMM row
      }
    }
    this.constellationsLoaded = true
    return added
  }

  isDateNearEpoch(date: Date): boolean {
    return Math.abs(date.getTime() - this.epochMedianMs) / 86_400_000 <= SATELLITE_EPOCH_VALID_DAYS
  }

  epochAgeDays(date: Date): number {
    return Math.abs(date.getTime() - this.epochMedianMs) / 86_400_000
  }

  featured(): EarthSatellite[] {
    // Stations + flagship science spacecraft (ISS, Hubble, Tiangong, etc.)
    const stations = this.byCategory.get('station') ?? []
    const flagshipIds = new Set([25544, 20580, 48274, 25867, 33053, 25994, 27424, 39084, 49260])
    const result: EarthSatellite[] = []
    const seen = new Set<number>()
    for (const id of [25544, 20580, 48274]) {
      const sat = this.byId.get(`sat:${id}`)
      if (sat) { result.push(sat); seen.add(id) }
    }
    for (const sat of stations) {
      if (!seen.has(sat.noradId)) { result.push(sat); seen.add(sat.noradId) }
    }
    for (const sat of this.satellites) {
      if (flagshipIds.has(sat.noradId) && !seen.has(sat.noradId)) {
        result.push(sat)
        seen.add(sat.noradId)
      }
    }
    return result
  }

  search(query: string, limit = 10): EarthSatellite[] {
    const q = query.trim().toLowerCase()
    if (!q) return []
    const exact: EarthSatellite[] = []
    const prefix: EarthSatellite[] = []
    const substr: EarthSatellite[] = []
    for (let i = 0; i < this.satellites.length; i++) {
      const sat = this.satellites[i]
      const nameLower = sat.name.toLowerCase()
      const noradStr = String(sat.noradId)
      if (nameLower === q || noradStr === q) {
        exact.push(sat)
        if (exact.length >= limit) break
      } else if (nameLower.startsWith(q) || noradStr.startsWith(q)) {
        if (prefix.length < limit) prefix.push(sat)
      } else if (this.searchKeys[i].includes(q)) {
        if (substr.length < limit) substr.push(sat)
      }
    }
    return [...exact, ...prefix, ...substr].slice(0, limit)
  }
}

async function decodeGzipJson(response: Response): Promise<RawSatelliteCatalogPayload> {
  const buffer = await response.arrayBuffer()
  const bytes = new Uint8Array(buffer)
  if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
    const text = await new Response(stream).text()
    return JSON.parse(text) as RawSatelliteCatalogPayload
  }
  const text = new TextDecoder().decode(bytes)
  return JSON.parse(text) as RawSatelliteCatalogPayload
}

let catalogPromise: Promise<EarthSatelliteCatalogIndex> | null = null
let constellationsPromise: Promise<RawSatelliteCatalogPayload> | null = null

/** Lazily load and index the baked active Earth satellite catalog. */
export function loadEarthSatelliteCatalog(
  baseUrl = import.meta.env.BASE_URL,
): Promise<EarthSatelliteCatalogIndex> {
  if (!catalogPromise) {
    catalogPromise = (async () => {
      const response = await fetch(`${baseUrl}catalog/satellites.json.gz`)
      if (!response.ok) throw new Error(`Earth satellite catalog unavailable (${response.status})`)
      const payload = await decodeGzipJson(response)
      return new EarthSatelliteCatalogIndex(payload)
    })().catch(err => {
      catalogPromise = null
      throw err
    })
  }
  return catalogPromise
}

/** Lazily load opt-in mega-constellations (Starlink, OneWeb, Kuiper, Qianfan, Iridium, etc.) and merge into the index. */
export async function loadConstellationSatellites(
  index: EarthSatelliteCatalogIndex,
  baseUrl = import.meta.env.BASE_URL,
): Promise<number> {
  if (index.constellationsLoaded) return 0
  if (!constellationsPromise) {
    constellationsPromise = (async () => {
      const response = await fetch(`${baseUrl}catalog/satellites-constellations.json.gz`)
      if (!response.ok) throw new Error(`Constellation satellite catalog unavailable (${response.status})`)
      return decodeGzipJson(response)
    })().catch(err => {
      constellationsPromise = null
      throw err
    })
  }
  const payload = await constellationsPromise
  return index.mergePayload(payload)
}
