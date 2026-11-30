import { julianDate, positionAt, type BodyId, type Vec3 } from '../ephemeris.ts'

export const AU_KM = 149_597_870.7
const SPEED_OF_LIGHT_KM_S = 299_792.458

export type ProbeCategory =
  | 'interstellar'
  | 'outer'
  | 'solar'
  | 'observatory'
  | 'planetary'
  | 'small-body'

export const PROBE_CATEGORIES: readonly ProbeCategory[] = [
  'interstellar',
  'outer',
  'solar',
  'observatory',
  'planetary',
  'small-body',
]

export const PROBE_CATEGORY_META: Record<ProbeCategory, { label: string; shortLabel: string }> = {
  interstellar: { label: 'INTERSTELLAR', shortLabel: 'Interstellar' },
  outer: { label: 'OUTER SOLAR SYSTEM', shortLabel: 'Outer' },
  solar: { label: 'SOLAR & HELIOPHYSICS', shortLabel: 'Solar' },
  observatory: { label: 'LAGRANGE OBSERVATORIES', shortLabel: 'L1 / L2' },
  planetary: { label: 'PLANETARY MISSIONS', shortLabel: 'Planetary' },
  'small-body': { label: 'ASTEROID & SMALL-BODY', shortLabel: 'Small-Body' },
}

/** [jd, x, y, z, vx, vy, vz] in scene AU and AU/day relative to centerBody. */
export type ProbeStateSample = [number, number, number, number, number, number, number]

export type SpaceProbe = {
  id: string
  spkid: number
  name: string
  agency: string
  category: ProbeCategory
  centerBody: BodyId
  launchDate: string
  description: string
  color: string
  modelId: string
  spanMeters: number
  startJd: number
  endJd: number
  samples: ProbeStateSample[]
}

export type RawProbeCatalogPayload = {
  schema: number
  source: string
  url: string
  generatedAt: string
  probes: SpaceProbe[]
}

export type ProbeEvaluation = {
  /** Offset from probe.centerBody in scene AU. */
  offsetAu: Vec3
  /** Velocity relative to probe.centerBody in scene AU/day. */
  velocityAuPerDay: Vec3
  /** Speed relative to probe.centerBody in km/s. */
  speedKmS: number
  /** Full heliocentric scene position in AU. */
  heliocentricAu: Vec3
  /** Distance from Sun (AU). */
  sunDistanceAu: number
  /** Distance from Earth (AU). */
  earthDistanceAu: number
  /** One-way light time from Earth (seconds). */
  oneWayLightSec: number
  /** Distance from centerBody (km, useful for Earth L1/L2, Jupiter, Mars orbiters). */
  centerDistanceKm: number
  /** True when `date` falls within the baked Horizons ephemeris window. */
  inSpan: boolean
}

/**
 * Evaluate a probe's position and velocity relative to `probe.centerBody` at `jd`
 * using C1 cubic Hermite interpolation over Horizons state vectors.
 * Returns null if `jd` is outside `[probe.startJd, probe.endJd]`.
 */
export function interpolateProbeOffset(
  probe: SpaceProbe,
  jd: number,
): { offsetAu: Vec3; velocityAuPerDay: Vec3 } | null {
  const samples = probe.samples
  const n = samples.length
  if (n < 2 || jd < probe.startJd - 1e-6 || jd > probe.endJd + 1e-6) return null

  // Clamp tiny floating-point edge tolerances
  if (jd <= samples[0][0]) {
    const s = samples[0]
    return { offsetAu: { x: s[1], y: s[2], z: s[3] }, velocityAuPerDay: { x: s[4], y: s[5], z: s[6] } }
  }
  if (jd >= samples[n - 1][0]) {
    const s = samples[n - 1]
    return { offsetAu: { x: s[1], y: s[2], z: s[3] }, velocityAuPerDay: { x: s[4], y: s[5], z: s[6] } }
  }

  // Binary search for bracketing interval [lo, lo + 1]
  let lo = 0
  let hi = n - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (samples[mid][0] <= jd) lo = mid
    else hi = mid
  }

  const s0 = samples[lo]
  const s1 = samples[lo + 1]
  const dt = s1[0] - s0[0]
  if (!(dt > 0)) {
    return { offsetAu: { x: s0[1], y: s0[2], z: s0[3] }, velocityAuPerDay: { x: s0[4], y: s0[5], z: s0[6] } }
  }

  const u = (jd - s0[0]) / dt
  const u2 = u * u
  const u3 = u2 * u

  // Cubic Hermite basis functions
  const h00 = 2 * u3 - 3 * u2 + 1
  const h10 = (u3 - 2 * u2 + u) * dt
  const h01 = -2 * u3 + 3 * u2
  const h11 = (u3 - u2) * dt

  // Derivatives wrt jd (divided by dt)
  const dh00 = (6 * u2 - 6 * u) / dt
  const dh10 = 3 * u2 - 4 * u + 1
  const dh01 = (-6 * u2 + 6 * u) / dt
  const dh11 = 3 * u2 - 2 * u

  return {
    offsetAu: {
      x: h00 * s0[1] + h10 * s0[4] + h01 * s1[1] + h11 * s1[4],
      y: h00 * s0[2] + h10 * s0[5] + h01 * s1[2] + h11 * s1[5],
      z: h00 * s0[3] + h10 * s0[6] + h01 * s1[3] + h11 * s1[6],
    },
    velocityAuPerDay: {
      x: dh00 * s0[1] + dh10 * s0[4] + dh01 * s1[1] + dh11 * s1[4],
      y: dh00 * s0[2] + dh10 * s0[5] + dh01 * s1[2] + dh11 * s1[5],
      z: dh00 * s0[3] + dh10 * s0[6] + dh01 * s1[3] + dh11 * s1[6],
    },
  }
}

/** Evaluate full heliocentric position, speed, distances, and light-time for a probe at `date`. */
export function evaluateProbe(probe: SpaceProbe, date: Date): ProbeEvaluation | null {
  const jd = julianDate(date)
  const interp = interpolateProbeOffset(probe, jd)
  if (!interp) return null

  const centerPos = probe.centerBody === 'sun' ? { x: 0, y: 0, z: 0 } : positionAt(probe.centerBody, date)
  const heliocentricAu = {
    x: centerPos.x + interp.offsetAu.x,
    y: centerPos.y + interp.offsetAu.y,
    z: centerPos.z + interp.offsetAu.z,
  }
  const earth = positionAt('earth', date)
  const sunDistanceAu = Math.hypot(heliocentricAu.x, heliocentricAu.y, heliocentricAu.z)
  const earthDistanceAu = Math.hypot(
    heliocentricAu.x - earth.x,
    heliocentricAu.y - earth.y,
    heliocentricAu.z - earth.z,
  )
  const centerDistanceKm = Math.hypot(interp.offsetAu.x, interp.offsetAu.y, interp.offsetAu.z) * AU_KM
  const speedKmS = (Math.hypot(interp.velocityAuPerDay.x, interp.velocityAuPerDay.y, interp.velocityAuPerDay.z) * AU_KM) / 86400
  const oneWayLightSec = (earthDistanceAu * AU_KM) / SPEED_OF_LIGHT_KM_S

  return {
    offsetAu: interp.offsetAu,
    velocityAuPerDay: interp.velocityAuPerDay,
    speedKmS,
    heliocentricAu,
    sunDistanceAu,
    earthDistanceAu,
    oneWayLightSec,
    centerDistanceKm,
    inSpan: true,
  }
}

/** Convenience helper: heliocentric scene position (AU) for a probe at `date`, or null outside span. */
export function probeScenePosition(probe: SpaceProbe, date: Date): Vec3 | null {
  const jd = julianDate(date)
  const interp = interpolateProbeOffset(probe, jd)
  if (!interp) return null
  if (probe.centerBody === 'sun') return interp.offsetAu
  const center = positionAt(probe.centerBody, date)
  return {
    x: center.x + interp.offsetAu.x,
    y: center.y + interp.offsetAu.y,
    z: center.z + interp.offsetAu.z,
  }
}

export function jdToDate(jd: number): Date {
  return new Date((jd - 2440587.5) * 86_400_000)
}

export class SpaceProbeCatalogIndex {
  readonly probes: SpaceProbe[]
  readonly byId = new Map<string, SpaceProbe>()
  readonly generatedAt: string
  readonly source: string
  readonly url: string
  private readonly searchKeys: string[]

  constructor(payload: RawProbeCatalogPayload) {
    this.probes = payload.probes
    this.generatedAt = payload.generatedAt
    this.source = payload.source
    this.url = payload.url
    this.searchKeys = []
    for (const p of this.probes) {
      this.byId.set(p.id, p)
      this.searchKeys.push(`${p.name.toLowerCase()} ${p.agency.toLowerCase()} ${p.spkid} ${p.category}`)
    }
  }

  get size(): number { return this.probes.length }

  search(query: string, limit = 8): SpaceProbe[] {
    const q = query.trim().toLowerCase()
    if (!q) return []
    const exact: SpaceProbe[] = []
    const prefix: SpaceProbe[] = []
    const substr: SpaceProbe[] = []
    for (let i = 0; i < this.probes.length; i++) {
      const p = this.probes[i]
      const lower = p.name.toLowerCase()
      if (lower === q || String(p.spkid) === q) {
        exact.push(p)
      } else if (lower.startsWith(q)) {
        prefix.push(p)
      } else if (this.searchKeys[i].includes(q)) {
        substr.push(p)
      }
    }
    return [...exact, ...prefix, ...substr].slice(0, limit)
  }
}

async function decodeGzipJson(response: Response): Promise<RawProbeCatalogPayload> {
  const buffer = await response.arrayBuffer()
  const bytes = new Uint8Array(buffer)
  if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
    const text = await new Response(stream).text()
    return JSON.parse(text) as RawProbeCatalogPayload
  }
  const text = new TextDecoder().decode(bytes)
  return JSON.parse(text) as RawProbeCatalogPayload
}

let probeCatalogPromise: Promise<SpaceProbeCatalogIndex> | null = null

export function loadSpaceProbeCatalog(
  baseUrl = import.meta.env.BASE_URL,
): Promise<SpaceProbeCatalogIndex> {
  if (!probeCatalogPromise) {
    probeCatalogPromise = (async () => {
      const response = await fetch(`${baseUrl}catalog/probes.json.gz`)
      if (!response.ok) throw new Error(`Space probe catalog unavailable (${response.status})`)
      const payload = await decodeGzipJson(response)
      return new SpaceProbeCatalogIndex(payload)
    })().catch(err => {
      probeCatalogPromise = null
      throw err
    })
  }
  return probeCatalogPromise
}
