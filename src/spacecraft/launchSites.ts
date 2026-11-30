export type LaunchOrbitalClass = 'orbital' | 'suborbital' | 'inactive'

export type LaunchSite = {
  id: string
  locationId: number
  name: string
  country: string
  countryCode: string
  lat: number
  lon: number
  totalLaunches: number
  active: boolean
  orbitalClass: LaunchOrbitalClass
  pads: string[]
  upcomingCount: number
}

/** Only active orbital spaceports appear by default on the Earth map view. */
export function isMapVisibleLaunchSite(site: LaunchSite): boolean {
  return site.active && site.orbitalClass === 'orbital'
}

export type UpcomingLaunch = {
  id: string
  name: string
  net: string
  windowStart: string
  windowEnd: string
  status: string
  statusName: string
  provider: string
  vehicle: string
  missionName: string
  missionType: string
  orbit: string
  description: string
  siteId: string
  siteName: string
  padName: string
  lat: number | null
  lon: number | null
  webcastLive: boolean
}

export type RawLaunchCatalogPayload = {
  schema: number
  source: string
  url: string
  generatedAt: string
  sites: LaunchSite[]
  launches: UpcomingLaunch[]
}

export function formatLaunchCountdown(netIso: string, nowMs = Date.now()): string {
  const targetMs = Date.parse(netIso)
  if (!Number.isFinite(targetMs)) return 'TBD'
  const diffSec = Math.round((targetMs - nowMs) / 1000)
  const sign = diffSec >= 0 ? 'T-' : 'T+'
  const abs = Math.abs(diffSec)
  const days = Math.floor(abs / 86400)
  const hours = Math.floor((abs % 86400) / 3600)
  const mins = Math.floor((abs % 3600) / 60)
  if (days > 0) return `${sign}${days}d ${hours}h`
  if (hours > 0) return `${sign}${hours}h ${mins}m`
  return `${sign}${mins}m`
}

export function launchSiteColor(site: LaunchSite): string {
  if (site.orbitalClass === 'suborbital') return '#f59e0b'
  if (site.orbitalClass === 'inactive' || !site.active) return '#64748b'
  return site.upcomingCount > 0 ? '#38bdf8' : '#94a3b8'
}

export class LaunchCatalogIndex {
  readonly sites: LaunchSite[]
  readonly launches: UpcomingLaunch[]
  readonly bySiteId = new Map<string, LaunchSite>()
  readonly launchesBySite = new Map<string, UpcomingLaunch[]>()
  readonly generatedAt: string
  readonly source: string
  readonly url: string
  private readonly siteSearchKeys: string[]

  constructor(payload: RawLaunchCatalogPayload) {
    this.sites = payload.sites
    this.launches = payload.launches
    this.generatedAt = payload.generatedAt
    this.source = payload.source
    this.url = payload.url
    this.siteSearchKeys = []

    for (const site of this.sites) {
      this.bySiteId.set(site.id, site)
      this.launchesBySite.set(site.id, [])
      this.siteSearchKeys.push(
        `${site.name.toLowerCase()} ${site.country.toLowerCase()} ${site.countryCode.toLowerCase()} ${site.pads.join(' ').toLowerCase()}`,
      )
    }
    for (const launch of this.launches) {
      if (launch.siteId && this.launchesBySite.has(launch.siteId)) {
        this.launchesBySite.get(launch.siteId)!.push(launch)
      }
    }
  }

  get siteCount(): number { return this.sites.length }
  get launchCount(): number { return this.launches.length }

  launchesForSite(siteId: string): UpcomingLaunch[] {
    return this.launchesBySite.get(siteId) ?? []
  }

  searchSites(query: string, limit = 8): LaunchSite[] {
    const q = query.trim().toLowerCase()
    if (!q) return []
    const exact: LaunchSite[] = []
    const prefix: LaunchSite[] = []
    const substr: LaunchSite[] = []
    for (let i = 0; i < this.sites.length; i++) {
      const site = this.sites[i]
      const lower = site.name.toLowerCase()
      if (lower === q) exact.push(site)
      else if (lower.startsWith(q)) prefix.push(site)
      else if (this.siteSearchKeys[i].includes(q)) substr.push(site)
    }
    return [...exact, ...prefix, ...substr].slice(0, limit)
  }
}

async function decodeGzipJson(response: Response): Promise<RawLaunchCatalogPayload> {
  const buffer = await response.arrayBuffer()
  const bytes = new Uint8Array(buffer)
  if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
    const text = await new Response(stream).text()
    return JSON.parse(text) as RawLaunchCatalogPayload
  }
  const text = new TextDecoder().decode(bytes)
  return JSON.parse(text) as RawLaunchCatalogPayload
}

let launchCatalogPromise: Promise<LaunchCatalogIndex> | null = null

export function loadLaunchCatalog(
  baseUrl = import.meta.env.BASE_URL,
): Promise<LaunchCatalogIndex> {
  if (!launchCatalogPromise) {
    launchCatalogPromise = (async () => {
      const response = await fetch(`${baseUrl}catalog/launches.json.gz`)
      if (!response.ok) throw new Error(`Launch catalog unavailable (${response.status})`)
      const payload = await decodeGzipJson(response)
      return new LaunchCatalogIndex(payload)
    })().catch(err => {
      launchCatalogPromise = null
      throw err
    })
  }
  return launchCatalogPromise
}
