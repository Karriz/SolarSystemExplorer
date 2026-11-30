import type { BodyId } from '../ephemeris.ts'

export type SurfaceMissionKind = 'rover' | 'lander' | 'crewed' | 'helicopter' | 'sample' | 'impact'

export type SurfaceMission = {
  id: string
  name: string
  body: BodyId
  kind: SurfaceMissionKind
  status: 'active' | 'historical'
  agency: string
  landedDate: string
  siteName: string
  lat: number
  lon: number
  landingLat?: number
  landingLon?: number
  distanceKm?: number
  latestSol?: number
  color: string
  modelId: string
  spanMeters: number
  description: string
  source: string
  /** Optional body-fixed traverse path as [latDeg, lonDeg] pairs. */
  track?: [number, number][]
}

export type RawSurfaceMissionPayload = {
  schema: number
  source: string
  generatedAt: string
  missions: SurfaceMission[]
}

export const SURFACE_MISSION_KIND_LABEL: Record<SurfaceMissionKind, string> = {
  rover: 'ROVER',
  lander: 'LANDER',
  crewed: 'CREWED LANDING',
  helicopter: 'ROTORCRAFT',
  sample: 'SAMPLE SITE',
  impact: 'IMPACT SITE',
}

export class SurfaceMissionCatalogIndex {
  readonly missions: SurfaceMission[]
  readonly byId = new Map<string, SurfaceMission>()
  readonly byBody = new Map<BodyId, SurfaceMission[]>()
  readonly generatedAt: string
  readonly source: string
  private readonly searchKeys: string[]

  constructor(payload: RawSurfaceMissionPayload) {
    this.missions = payload.missions
    this.generatedAt = payload.generatedAt
    this.source = payload.source
    this.searchKeys = []
    for (const m of this.missions) {
      this.byId.set(m.id, m)
      const list = this.byBody.get(m.body) ?? []
      list.push(m)
      this.byBody.set(m.body, list)
      this.searchKeys.push(`${m.name.toLowerCase()} ${m.siteName.toLowerCase()} ${m.agency.toLowerCase()} ${m.body}`)
    }
  }

  get size(): number { return this.missions.length }

  forBody(body: BodyId): SurfaceMission[] {
    return this.byBody.get(body) ?? []
  }

  search(query: string, limit = 8): SurfaceMission[] {
    const q = query.trim().toLowerCase()
    if (!q) return []
    const exact: SurfaceMission[] = []
    const prefix: SurfaceMission[] = []
    const substr: SurfaceMission[] = []
    for (let i = 0; i < this.missions.length; i++) {
      const m = this.missions[i]
      const lower = m.name.toLowerCase()
      if (lower === q) exact.push(m)
      else if (lower.startsWith(q)) prefix.push(m)
      else if (this.searchKeys[i].includes(q)) substr.push(m)
    }
    return [...exact, ...prefix, ...substr].slice(0, limit)
  }
}

async function decodeGzipJson(response: Response): Promise<RawSurfaceMissionPayload> {
  const buffer = await response.arrayBuffer()
  const bytes = new Uint8Array(buffer)
  if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
    const text = await new Response(stream).text()
    return JSON.parse(text) as RawSurfaceMissionPayload
  }
  const text = new TextDecoder().decode(bytes)
  return JSON.parse(text) as RawSurfaceMissionPayload
}

let surfaceCatalogPromise: Promise<SurfaceMissionCatalogIndex> | null = null

export function loadSurfaceMissionCatalog(
  baseUrl = import.meta.env.BASE_URL,
): Promise<SurfaceMissionCatalogIndex> {
  if (!surfaceCatalogPromise) {
    surfaceCatalogPromise = (async () => {
      const response = await fetch(`${baseUrl}catalog/surface-missions.json.gz`)
      if (!response.ok) throw new Error(`Surface missions catalog unavailable (${response.status})`)
      const payload = await decodeGzipJson(response)
      return new SurfaceMissionCatalogIndex(payload)
    })().catch(err => {
      surfaceCatalogPromise = null
      throw err
    })
  }
  return surfaceCatalogPromise
}
