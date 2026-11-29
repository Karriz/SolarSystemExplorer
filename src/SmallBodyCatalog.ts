import * as THREE from 'three'
import {
  heliocentricKeplerianPosition,
  keplerianSatelliteOffset,
  positionAt,
  type BodyId,
  type HeliocentricElements,
  type KeplerianSatelliteOrbit,
  type Vec3,
} from './ephemeris.ts'
import {
  generateProceduralAsteroidGeometry,
  selectAsteroidArchetype,
  type AsteroidArchetype,
  type ProceduralAsteroidMeshData,
  type ProceduralAsteroidParams,
} from './proceduralAsteroid.ts'

const AU_KM = 149_597_870.7

export type CatalogSmallBody = {
  spkid: number
  id: string
  label: string
  cls: string
  kindLabel: string
  elements: HeliocentricElements
  /** Present for planetocentric minor moons from the JPL SSD satellite catalog. */
  parentId?: BodyId
  satelliteOrbit?: KeplerianSatelliteOrbit
  periodDays?: number
  provisional?: boolean
  isMinorMoon?: boolean
  radiusKm: number
  albedo: number
  rotPerHr: number
  color: string
  specLabel: string
  observedDiameter: boolean
  observedAlbedo: boolean
  observedSpectrum: boolean
  visibilityLift: number
}

/** Counts of non-curated JPL SSD minor moons per parent body (matches public/catalog/minor-moons.json.gz). */
export const MINOR_MOON_COUNTS: Partial<Record<BodyId, number>> = {
  jupiter: 109,
  saturn: 281,
  uranus: 24,
  neptune: 14,
  pluto: 4,
}

type RawCatalogTuple = [
  number, string, string,
  number, number, number, number, number, number, number,
  number, number, number, string, string, number,
]

type RawCatalogPayload = {
  schema: number
  source: string
  url: string
  rows: RawCatalogTuple[]
}

const CLASS_LABELS: Record<string, string> = {
  TNO: 'TRANS-NEPTUNIAN OBJECT',
  SDO: 'SCATTERED-DISC OBJECT',
  CEN: 'CENTAUR',
  TJN: 'JUPITER TROJAN',
  APO: 'APOLLO NEAR-EARTH ASTEROID',
  ATE: 'ATEN NEAR-EARTH ASTEROID',
  AMO: 'AMOR NEAR-EARTH ASTEROID',
  IEO: 'ATIRA NEAR-EARTH ASTEROID',
  MCA: 'MARS-CROSSING ASTEROID',
  IMB: 'INNER MAIN-BELT ASTEROID',
  MBA: 'MAIN-BELT ASTEROID',
  OMB: 'OUTER MAIN-BELT ASTEROID',
  AST: 'ASTEROID',
}

export function classKindLabel(cls: string): string {
  return CLASS_LABELS[cls] ?? 'MINOR PLANET'
}

export function archetypeLabel(archetype: AsteroidArchetype): string {
  switch (archetype) {
    case 'dwarf-spheroid': return 'Hydrostatic spheroid'
    case 'irregular-large': return 'Large irregular asteroid'
    case 'spinning-top': return 'Spinning-top rubble pile'
    case 'contact-binary': return 'Bilobed contact binary'
    case 'monolith': return 'Elongated rocky monolith'
    case 'fragment': return 'Angular rocky fragment'
  }
}

export function parseCatalogRow(row: RawCatalogTuple): CatalogSmallBody {
  const [spkid, label, cls, a, e, i, om, w, ma, epoch, radiusKm, albedo, rotPerHr, color, specLabel, flags] = row
  return {
    spkid,
    id: `sb:${spkid}`,
    label,
    cls,
    kindLabel: classKindLabel(cls),
    elements: { a, e, i, om, w, ma, epochJd: epoch },
    radiusKm,
    albedo,
    rotPerHr,
    color,
    specLabel,
    observedDiameter: (flags & 1) !== 0,
    observedAlbedo: (flags & 2) !== 0,
    observedSpectrum: (flags & 4) !== 0,
    visibilityLift: albedo < 0.09 ? 0.22 : 0,
  }
}

export class SmallBodyCatalogIndex {
  readonly rows: RawCatalogTuple[]
  private readonly lowerLabels: string[]
  private readonly nameOnly: string[]

  constructor(rows: RawCatalogTuple[]) {
    this.rows = rows
    this.lowerLabels = new Array(rows.length)
    this.nameOnly = new Array(rows.length)
    for (let i = 0; i < rows.length; i++) {
      const lower = rows[i][1].toLowerCase()
      this.lowerLabels[i] = lower
      const sp = lower.indexOf(' ')
      this.nameOnly[i] = sp >= 0 ? lower.slice(sp + 1) : lower
    }
  }

  get size(): number { return this.rows.length }

  search(query: string, limit = 14): CatalogSmallBody[] {
    const q = query.trim().toLowerCase()
    if (!q) return []
    const exact: number[] = []
    const prefix: number[] = []
    const substr: number[] = []
    for (let i = 0; i < this.rows.length; i++) {
      const full = this.lowerLabels[i]
      const name = this.nameOnly[i]
      if (full === q || name === q) {
        exact.push(i)
        if (exact.length >= limit) break
      } else if (name.startsWith(q) || full.startsWith(q)) {
        if (prefix.length < limit) prefix.push(i)
      } else if (full.includes(q)) {
        if (substr.length < limit) substr.push(i)
      }
    }
    const indices = [...exact, ...prefix, ...substr].slice(0, limit)
    return indices.map(idx => parseCatalogRow(this.rows[idx]))
  }
}

let catalogPromise: Promise<SmallBodyCatalogIndex> | null = null

async function decodeGzipJson(response: Response): Promise<RawCatalogPayload> {
  const bytes = new Uint8Array(await response.arrayBuffer())
  // Check gzip magic header 0x1f 0x8b (some servers transparently decompress .gz)
  if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b && typeof DecompressionStream !== 'undefined') {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
    return JSON.parse(await new Response(stream).text()) as RawCatalogPayload
  }
  return JSON.parse(new TextDecoder().decode(bytes)) as RawCatalogPayload
}

/** Lazily load and index the ~30,800-object JPL SBDB small-body catalog once on first search. */
export function loadSmallBodyCatalog(baseUrl = import.meta.env.BASE_URL): Promise<SmallBodyCatalogIndex> {
  if (!catalogPromise) {
    catalogPromise = (async () => {
      const response = await fetch(`${baseUrl}catalog/small-bodies.json.gz`)
      if (!response.ok) throw new Error(`Small-body catalog unavailable (${response.status})`)
      const payload = await decodeGzipJson(response)
      return new SmallBodyCatalogIndex(payload.rows)
    })().catch(err => {
      catalogPromise = null
      throw err
    })
  }
  return catalogPromise
}

type RawMinorMoonTuple = [
  number, string, BodyId, string,
  number, number, number, number, number, number, number, number, number, number,
  number, number, number, string, string, number,
]

type RawMinorMoonPayload = {
  schema: number
  source: string
  url: string
  countsByParent: Partial<Record<BodyId, number>>
  rows: RawMinorMoonTuple[]
}

export function parseMinorMoonRow(row: RawMinorMoonTuple): CatalogSmallBody {
  const [
    naifId, label, parentId, kindLabel,
    aKm, e, incDeg, nodeDeg, argPeriDeg, ma0Deg, periodDays, epochJd, raDeg, decDeg,
    radiusKm, albedo, rotPerHr, color, specLabel, flags,
  ] = row
  return {
    spkid: naifId,
    id: `moon:${naifId}`,
    label,
    cls: 'SAT',
    kindLabel,
    parentId,
    periodDays,
    provisional: (flags & 4) !== 0,
    isMinorMoon: true,
    satelliteOrbit: {
      aKm,
      e,
      incDeg,
      nodeDeg,
      argPeriDeg,
      ma0Deg,
      rateDegPerDay: 360 / periodDays,
      epochJd,
      ra: [raDeg, 0],
      dec: [decDeg, 0],
    },
    elements: { a: aKm / AU_KM, e, i: incDeg, om: nodeDeg, w: argPeriDeg, ma: ma0Deg, epochJd },
    radiusKm,
    albedo,
    rotPerHr,
    color,
    specLabel,
    observedDiameter: (flags & 1) !== 0,
    observedAlbedo: (flags & 2) !== 0,
    observedSpectrum: false,
    visibilityLift: albedo < 0.09 ? 0.22 : 0,
  }
}

export class MinorMoonCatalogIndex {
  readonly rows: RawMinorMoonTuple[]
  private readonly lowerLabels: string[]
  private readonly compactLabels: string[]
  private readonly grouped = new Map<BodyId, CatalogSmallBody[]>()

  constructor(rows: RawMinorMoonTuple[]) {
    this.rows = rows
    this.lowerLabels = new Array(rows.length)
    this.compactLabels = new Array(rows.length)
    for (let i = 0; i < rows.length; i++) {
      const lower = rows[i][1].toLowerCase()
      this.lowerLabels[i] = lower
      this.compactLabels[i] = lower.replace(/[\s/_-]+/g, '')
    }
  }

  get size(): number { return this.rows.length }

  byParent(parentId: BodyId): CatalogSmallBody[] {
    let list = this.grouped.get(parentId)
    if (!list) {
      list = []
      for (let i = 0; i < this.rows.length; i++) {
        if (this.rows[i][2] === parentId) list.push(parseMinorMoonRow(this.rows[i]))
      }
      this.grouped.set(parentId, list)
    }
    return list
  }

  search(query: string, limit = 10): CatalogSmallBody[] {
    const q = query.trim().toLowerCase()
    if (!q) return []
    const qCompact = q.replace(/[\s/_-]+/g, '')
    const exact: number[] = []
    const prefix: number[] = []
    const substr: number[] = []
    for (let i = 0; i < this.rows.length; i++) {
      const full = this.lowerLabels[i]
      const compact = this.compactLabels[i]
      if (full === q || compact === qCompact) {
        exact.push(i)
        if (exact.length >= limit) break
      } else if (full.startsWith(q) || compact.startsWith(qCompact)) {
        if (prefix.length < limit) prefix.push(i)
      } else if (full.includes(q) || compact.includes(qCompact)) {
        if (substr.length < limit) substr.push(i)
      }
    }
    const indices = [...exact, ...prefix, ...substr].slice(0, limit)
    return indices.map(idx => parseMinorMoonRow(this.rows[idx]))
  }
}

let minorMoonCatalogPromise: Promise<MinorMoonCatalogIndex> | null = null

/** Lazily load and index the ~430-object JPL SSD minor planetary satellite catalog. */
export function loadMinorMoonCatalog(baseUrl = import.meta.env.BASE_URL): Promise<MinorMoonCatalogIndex> {
  if (!minorMoonCatalogPromise) {
    minorMoonCatalogPromise = (async () => {
      const response = await fetch(`${baseUrl}catalog/minor-moons.json.gz`)
      if (!response.ok) throw new Error(`Minor moon catalog unavailable (${response.status})`)
      const payload = (await decodeGzipJson(response)) as unknown as RawMinorMoonPayload
      return new MinorMoonCatalogIndex(payload.rows)
    })().catch(err => {
      minorMoonCatalogPromise = null
      throw err
    })
  }
  return minorMoonCatalogPromise
}

/** Evaluate scene heliocentric position (AU) for either an SBDB asteroid or a planetocentric minor moon. */
export function catalogBodyPosition(body: CatalogSmallBody, date: Date): Vec3 {
  if (body.parentId && body.satelliteOrbit) {
    const parent = positionAt(body.parentId, date)
    const offset = keplerianSatelliteOffset(body.satelliteOrbit, date)
    return { x: parent.x + offset.x, y: parent.y + offset.y, z: parent.z + offset.z }
  }
  return heliocentricKeplerianPosition(body.elements, date)
}

/** Evaluate a closed orbit path in either parent-relative AU (minor moons) or heliocentric AU (SBDB bodies). */
export function catalogBodyOrbitPoints(body: CatalogSmallBody, date: Date): { points: Vec3[]; parentId?: BodyId } {
  if (body.parentId && body.satelliteOrbit) {
    const samples = 160
    const points = Array.from({ length: samples }, (_, i) =>
      keplerianSatelliteOffset(body.satelliteOrbit!, date, (2 * Math.PI * i) / samples),
    )
    return { points, parentId: body.parentId }
  }
  const samples = 240
  const points = Array.from({ length: samples }, (_, i) =>
    heliocentricKeplerianPosition(body.elements, date, (2 * Math.PI * i) / samples),
  )
  return { points }
}

/** Deterministic spin pole & rate for catalog asteroids and minor moons. */
export function catalogSpinState(body: CatalogSmallBody): { ra: number; dec: number; w0: number; rateDegPerDay: number } {
  const s = body.spkid >>> 0
  if (body.isMinorMoon && body.satelliteOrbit) {
    const periodHr = body.rotPerHr > 0 ? body.rotPerHr : 12.0
    return {
      ra: body.satelliteOrbit.ra[0],
      dec: body.satelliteOrbit.dec[0],
      w0: ((s * 137) % 360),
      rateDegPerDay: 360 / (periodHr / 24),
    }
  }
  const ra = ((s * 2654435761) >>> 0) / 4294967296 * 360
  const dec = Math.asin((((s * 2246822519) >>> 0) / 4294967296) * 1.8 - 0.9) * (180 / Math.PI)
  const periodHr = body.rotPerHr > 0 ? body.rotPerHr : 6.0 + (((s * 3266489917) >>> 0) / 4294967296) * 14.0
  const rateDegPerDay = 360 / (periodHr / 24)
  return { ra, dec, w0: 0, rateDegPerDay }
}

let workerInstance: Worker | null = null
let workerReqId = 0
const workerPending = new Map<number, (mesh: ProceduralAsteroidMeshData) => void>()

function toBufferGeometry(data: ProceduralAsteroidMeshData): {
  geometry: THREE.BufferGeometry
  maxRadiusUnits: number
  archetype: AsteroidArchetype
} {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(data.positions, 3))
  geometry.setAttribute('normal', new THREE.BufferAttribute(data.normals, 3))
  geometry.setAttribute('color', new THREE.BufferAttribute(data.colors, 3))
  geometry.setIndex(new THREE.BufferAttribute(data.indices, 1))
  geometry.computeBoundingSphere()
  geometry.computeBoundingBox()
  return { geometry, maxRadiusUnits: data.maxRadiusUnits, archetype: data.archetype }
}

/** Build a deterministic 3D mesh for a catalog asteroid off the main thread in a Web Worker. */
export function buildProceduralAsteroidMesh(body: CatalogSmallBody): Promise<{
  geometry: THREE.BufferGeometry
  maxRadiusUnits: number
  archetype: AsteroidArchetype
}> {
  const params: ProceduralAsteroidParams = {
    spkid: body.spkid,
    radiusKm: body.radiusKm,
    rotPerHr: body.rotPerHr,
    cls: body.cls,
    subdivisions: 5,
  }
  if (typeof Worker === 'undefined') {
    return Promise.resolve(toBufferGeometry(generateProceduralAsteroidGeometry(params)))
  }
  if (!workerInstance) {
    workerInstance = new Worker(new URL('./proceduralAsteroid.worker.ts', import.meta.url), { type: 'module' })
    workerInstance.onmessage = (event: MessageEvent<{ requestId: number; mesh: ProceduralAsteroidMeshData }>) => {
      const resolve = workerPending.get(event.data.requestId)
      if (resolve) {
        workerPending.delete(event.data.requestId)
        resolve(event.data.mesh)
      }
    }
  }
  const requestId = ++workerReqId
  return new Promise(resolve => {
    workerPending.set(requestId, mesh => resolve(toBufferGeometry(mesh)))
    workerInstance!.postMessage({ requestId, params })
  })
}

export function previewArchetype(body: CatalogSmallBody): AsteroidArchetype {
  return selectAsteroidArchetype(body.spkid, body.radiusKm, body.rotPerHr, body.cls)
}
