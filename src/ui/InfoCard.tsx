import type { CSSProperties, ReactNode } from 'react'
import { ArrowLeft, ChevronRight, Focus, Pin, Radio, RotateCcw, X } from 'lucide-react'
import { atmosphereProfiles, isAtmosphereBody } from '../atmosphereProfiles'
import { bodyRegistry } from '../bodyRegistry'
import { cometProfile } from '../CometActivityRenderer'
import { earthRenderProfile } from '../EarthSurfaceRenderer'
import { bodyInfo, parentOf, type BodyId } from '../ephemeris'
import { giantPlanetProfiles, isGiantBody } from '../giantPlanetProfiles'
import { isKuiperDwarf, kuiperDwarfProfiles } from '../kuiperDwarfMaterial'
import type { TerrainStatus } from '../GlobeTerrainLayer'
import { isSolidSurfaceBody, planetRenderProfiles } from '../planetRenderProfiles'
import type { SurfaceColorStatus } from '../PlanetSurfaceRenderer'
import type { RegionalMetrics } from '../RegionalTerrainLayer'
import { archetypeLabel, previewArchetype, type CatalogSmallBody } from '../SmallBodyCatalog'
import {
  SATELLITE_CATEGORY_META,
  SATELLITE_EPOCH_VALID_DAYS,
  propagateSatellite,
  type EarthSatellite,
} from '../spacecraft/earthSatellites'
import { computeSatelliteFootprint } from '../spacecraft/SatelliteLayer'
import {
  PROBE_CATEGORY_META,
  evaluateProbe,
  jdToDate,
  type SpaceProbe,
} from '../spacecraft/spaceProbes'
import {
  SURFACE_MISSION_KIND_LABEL,
  type SurfaceMission,
} from '../spacecraft/surfaceMissions'
import {
  formatLaunchCountdown,
  launchSiteColor,
  type LaunchSite,
  type UpcomingLaunch,
} from '../spacecraft/launchSites'
import {
  GROUND_STATION_NETWORK_META,
  groundStationColor,
  type GroundStation,
} from '../spacecraft/groundStations'
import {
  SURFACE_FEATURE_KIND_META,
  surfaceFeatureColor,
  type SurfaceFeature,
} from '../planetaryNomenclature'
import { smallBodyProfile } from '../smallBodyProfiles'
import { surfaceTileSources, type TileBody } from '../surfaceTiles'
import { isTerrainBody } from '../terrain'
import { pilotLocations } from '../terrainPilot'
import { textureSources } from '../textureSources'
import { compactCatalogDistance, compactDistance, radiusLabel } from './format'

export type TerrainSettings = { enabled: boolean; exaggeration: number; shadows: boolean }

function formatLatLon(lat: number, lon: number): string {
  const ns = lat >= 0 ? 'N' : 'S'
  const ew = lon >= 0 ? 'E' : 'W'
  return `${Math.abs(lat).toFixed(1)}° ${ns}, ${Math.abs(lon).toFixed(1)}° ${ew}`
}

function formatLightTime(sec: number): string {
  if (sec < 60) return `${sec.toFixed(1)} s`
  if (sec < 3600) return `${(sec / 60).toFixed(1)} min`
  const hrs = Math.floor(sec / 3600)
  const mins = Math.round((sec % 3600) / 60)
  return `${hrs}h ${mins}m`
}

function StatRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="info-stat">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  )
}

function SourcesDisclosure({ children }: { children: ReactNode }) {
  return (
    <details className="sources-disclosure">
      <summary>
        <ChevronRight size={13} className="disclosure-chevron" />
        <span>Sources &amp; notes</span>
      </summary>
      <div className="sources-body">{children}</div>
    </details>
  )
}

function InfoCardShell({
  title,
  subtitle,
  color,
  iconClass,
  onClose,
  children,
  actions,
  sources,
}: {
  title: string
  subtitle: string
  color: string
  iconClass?: string
  onClose: () => void
  children: ReactNode
  actions: ReactNode
  sources?: ReactNode
}) {
  return (
    <section className="info-card">
      <div className="info-header">
        <span className={`info-planet ${iconClass ?? ''}`} style={{ '--body-color': color } as CSSProperties} />
        <div className="info-header-text">
          <h2>{title}</h2>
          <span className="info-subtitle">{subtitle}</span>
        </div>
        <button type="button" className="icon-button" aria-label="Close details" onClick={onClose}>
          <X size={16} />
        </button>
      </div>

      <div className="info-body">{children}</div>

      <div className="info-actions">{actions}</div>

      {sources && <SourcesDisclosure>{sources}</SourcesDisclosure>}
    </section>
  )
}

export type CatalogInfoCardProps = {
  body: CatalogSmallBody
  date: Date
  isPinned: boolean
  onClose: () => void
  onFocus: (body: CatalogSmallBody) => void
  onTogglePin: (body: CatalogSmallBody) => void
  onChooseParent: (id: BodyId) => void
}

export function CatalogInfoCard({
  body,
  date,
  isPinned,
  onClose,
  onFocus,
  onTogglePin,
  onChooseParent,
}: CatalogInfoCardProps) {
  const isMoon = Boolean(body.isMinorMoon && body.parentId && body.satelliteOrbit)
  const parentName = isMoon ? bodyInfo[body.parentId!].name : ''
  const dist = compactCatalogDistance(body, date)
  const arch = archetypeLabel(previewArchetype(body))

  return (
    <InfoCardShell
      title={body.label}
      subtitle={isMoon ? `${parentName} moon` : body.kindLabel}
      color={body.color}
      onClose={onClose}
      actions={
        <>
          <button type="button" onClick={() => onFocus(body)}><Focus size={14} /> Focus</button>
          <button type="button" className="quiet" onClick={() => onTogglePin(body)}><Pin size={14} /> {isPinned ? 'Pinned' : 'Pin'}</button>
          {isMoon && body.parentId && (
            <button type="button" className="quiet" onClick={() => onChooseParent(body.parentId!)}><ArrowLeft size={14} /> {parentName}</button>
          )}
        </>
      }
      sources={
        <>
          {isMoon
            ? <div className="surface-source">Orbit: <a href="https://ssd.jpl.nasa.gov/sats/elem/" target="_blank" rel="noreferrer">JPL SSD Satellite #{body.spkid}</a></div>
            : <div className="surface-source">Orbit: <a href={`https://ssd.jpl.nasa.gov/tools/sbdb_lookup.html#/?sstr=${body.spkid}`} target="_blank" rel="noreferrer">JPL SBDB #{body.spkid}</a></div>}
          <div className="surface-source">Taxonomy: {body.specLabel} ({body.observedAlbedo ? `p_V = ${body.albedo.toFixed(3)}` : `p_V ≈ ${body.albedo.toFixed(2)}`})</div>
          <div className="surface-source">Shape: procedural {arch.toLowerCase()} seeded from SPK ID</div>
          {body.visibilityLift > 0 && <div className="surface-source">Brightness lift applied for dark surface.</div>}
        </>
      }
    >
      <div className="info-stats">
        <StatRow label={body.observedDiameter ? 'Radius' : 'Est. radius'} value={radiusLabel(body.radiusKm)} />
        <StatRow label={dist.label} value={dist.value} />
        {isMoon ? (
          <>
            <StatRow label="Semi-major axis" value={`${Math.round(body.satelliteOrbit!.aKm).toLocaleString()} km`} />
            <StatRow label="Eccentricity" value={body.satelliteOrbit!.e.toFixed(3)} />
            <StatRow label="Inclination" value={`${body.satelliteOrbit!.incDeg.toFixed(1)}°`} />
            {body.periodDays !== undefined && (
              <StatRow label="Period" value={`${body.periodDays < 10 ? body.periodDays.toFixed(2) : Math.round(body.periodDays).toLocaleString()} d`} />
            )}
          </>
        ) : (
          <>
            <StatRow label="Semi-major axis" value={`${body.elements.a.toFixed(3)} AU`} />
            <StatRow label="Eccentricity" value={body.elements.e.toFixed(3)} />
            <StatRow label="Inclination" value={`${body.elements.i.toFixed(1)}°`} />
          </>
        )}
        {body.rotPerHr > 0 && (
          <StatRow
            label={isMoon ? 'Est. rotation' : 'Rotation'}
            value={body.rotPerHr < 100 ? `${body.rotPerHr.toFixed(2)} h` : `${(body.rotPerHr / 24).toFixed(1)} d`}
          />
        )}
      </div>
    </InfoCardShell>
  )
}

export type SatelliteInfoCardProps = {
  satellite: EarthSatellite
  date: Date
  isPinned: boolean
  showVisibilityCone: boolean
  onClose: () => void
  onFocus: (sat: EarthSatellite) => void
  onTogglePin: (sat: EarthSatellite) => void
  onToggleVisibilityCone: () => void
  onChooseEarth: () => void
  onResetNow: () => void
}

export function SatelliteInfoCard({
  satellite,
  date,
  isPinned,
  showVisibilityCone,
  onClose,
  onFocus,
  onTogglePin,
  onToggleVisibilityCone,
  onChooseEarth,
  onResetNow,
}: SatelliteInfoCardProps) {
  const state = propagateSatellite(satellite, date)
  const footprint = state ? computeSatelliteFootprint(state.altitudeKm) : null
  const catMeta = SATELLITE_CATEGORY_META[satellite.category]
  const epochDate = satellite.epochIso.slice(0, 16).replace('T', ' ') + ' UTC'
  const outOfRange = state ? !state.inValidityWindow : true

  return (
    <InfoCardShell
      title={satellite.name}
      subtitle={`${satellite.orbitRegime} · ${catMeta.label} · NORAD ${satellite.noradId}`}
      color={satellite.color}
      onClose={onClose}
      actions={
        <>
          <button type="button" onClick={() => onFocus(satellite)}><Focus size={14} /> Focus</button>
          <button type="button" className={showVisibilityCone ? '' : 'quiet'} onClick={onToggleVisibilityCone}><Radio size={14} /> {showVisibilityCone ? 'Cone on' : 'Cone'}</button>
          <button type="button" className="quiet" onClick={() => onTogglePin(satellite)}><Pin size={14} /> {isPinned ? 'Pinned' : 'Pin'}</button>
          <button type="button" className="quiet" onClick={onChooseEarth}><ArrowLeft size={14} /> Earth</button>
          {outOfRange && <button type="button" className="quiet" onClick={onResetNow}><RotateCcw size={13} /> Now</button>}
        </>
      }
      sources={
        <>
          <div className="surface-source">
            Elements: <a href="https://celestrak.org/NORAD/elements/" target="_blank" rel="noreferrer">CelesTrak GP</a> · epoch {epochDate}
            {state ? ` (${state.epochAgeDays < 1 ? `${(state.epochAgeDays * 24).toFixed(1)} h` : `${state.epochAgeDays.toFixed(1)} d`} offset)` : ''}
          </div>
          {satellite.intlDes && <div className="surface-source">COSPAR ID: {satellite.intlDes}</div>}
          {satellite.modelId && (
            <div className="surface-source">
              3D model: <a href="https://github.com/nasa/NASA-3D-Resources" target="_blank" rel="noreferrer">NASA 3D Resources</a> (~{satellite.spanMeters} m span)
            </div>
          )}
        </>
      }
    >
      {outOfRange && (
        <div className="info-notice">
          SGP4 accuracy degrades beyond ±{SATELLITE_EPOCH_VALID_DAYS} days from epoch.
        </div>
      )}
      <div className="info-stats">
        {state && (
          <>
            <StatRow label="Altitude" value={`${Math.round(state.altitudeKm).toLocaleString()} km`} />
            <StatRow label="Speed" value={`${state.speedKmS.toFixed(2)} km/s`} />
            <StatRow label="Ground track" value={formatLatLon(state.latitudeDeg, state.longitudeDeg)} />
            {footprint && (
              <StatRow label="Horizon radius" value={`${Math.round(footprint.groundRadiusKm).toLocaleString()} km`} />
            )}
          </>
        )}
        <StatRow label="Perigee × Apogee" value={`${Math.round(satellite.perigeeKm).toLocaleString()} × ${Math.round(satellite.apogeeKm).toLocaleString()} km`} />
        <StatRow label="Inclination" value={`${satellite.inclinationDeg.toFixed(2)}°`} />
        <StatRow
          label="Period"
          value={satellite.periodMinutes < 180 ? `${satellite.periodMinutes.toFixed(1)} min` : `${(satellite.periodMinutes / 60).toFixed(2)} h`}
        />
      </div>
    </InfoCardShell>
  )
}

export type ProbeInfoCardProps = {
  probe: SpaceProbe
  date: Date
  isPinned: boolean
  onClose: () => void
  onFocus: (probe: SpaceProbe) => void
  onTogglePin: (probe: SpaceProbe) => void
  onChooseBody: (id: BodyId) => void
  onJumpDate: (date: Date) => void
}

export function ProbeInfoCard({
  probe,
  date,
  isPinned,
  onClose,
  onFocus,
  onTogglePin,
  onChooseBody,
  onJumpDate,
}: ProbeInfoCardProps) {
  const evalState = evaluateProbe(probe, date)
  const catMeta = PROBE_CATEGORY_META[probe.category]
  const spanStart = jdToDate(probe.startJd).toISOString().slice(0, 10)
  const spanEnd = jdToDate(probe.endJd).toISOString().slice(0, 10)
  const centerLabel = bodyInfo[probe.centerBody].name

  return (
    <InfoCardShell
      title={probe.name}
      subtitle={`${catMeta.shortLabel} · ${probe.agency} · ${probe.launchDate.slice(0, 4)}`}
      color={probe.color}
      onClose={onClose}
      actions={
        <>
          <button type="button" onClick={() => onFocus(probe)}><Focus size={14} /> Focus</button>
          <button type="button" className="quiet" onClick={() => onTogglePin(probe)}><Pin size={14} /> {isPinned ? 'Pinned' : 'Pin'}</button>
          {probe.centerBody !== 'sun' && (
            <button type="button" className="quiet" onClick={() => onChooseBody(probe.centerBody)}><ArrowLeft size={14} /> {centerLabel}</button>
          )}
          {!evalState && (
            <button
              type="button"
              className="quiet"
              onClick={() => onJumpDate(jdToDate(Math.min(probe.endJd, Math.max(probe.startJd, Date.now() / 86_400_000 + 2440587.5))))}
            >
              <RotateCcw size={13} /> In-span
            </button>
          )}
        </>
      }
      sources={
        <>
          <div className="surface-source">
            Trajectory: <a href="https://ssd.jpl.nasa.gov/horizons/" target="_blank" rel="noreferrer">JPL Horizons</a> (NAIF {probe.spkid}, {spanStart} – {spanEnd})
          </div>
          {probe.modelId && (
            <div className="surface-source">
              3D model: <a href="https://github.com/nasa/NASA-3D-Resources" target="_blank" rel="noreferrer">NASA 3D Resources</a> (~{probe.spanMeters} m span)
            </div>
          )}
        </>
      }
    >
      <p className="info-desc">{probe.description}</p>
      {evalState ? (
        <div className="info-stats">
          <StatRow label="From Sun" value={`${evalState.sunDistanceAu.toFixed(3)} AU`} />
          <StatRow
            label="From Earth"
            value={evalState.earthDistanceAu < 0.05 ? `${Math.round(evalState.earthDistanceAu * 149_597_870.7).toLocaleString()} km` : `${evalState.earthDistanceAu.toFixed(3)} AU`}
          />
          <StatRow label="Light time" value={formatLightTime(evalState.oneWayLightSec)} />
          <StatRow
            label={probe.centerBody === 'sun' ? 'Speed' : `Speed (rel. ${centerLabel})`}
            value={`${evalState.speedKmS.toFixed(2)} km/s`}
          />
          {probe.centerBody !== 'sun' && (
            <StatRow label={`From ${centerLabel}`} value={`${Math.round(evalState.centerDistanceKm).toLocaleString()} km`} />
          )}
        </div>
      ) : (
        <div className="info-notice">Outside ephemeris span ({spanStart} – {spanEnd}).</div>
      )}
    </InfoCardShell>
  )
}

export type SurfaceMissionInfoCardProps = {
  mission: SurfaceMission
  onClose: () => void
  onFocus: (mission: SurfaceMission) => void
  onChooseBody: (id: BodyId) => void
  onJumpDate: (date: Date) => void
}

export function SurfaceMissionInfoCard({
  mission,
  onClose,
  onFocus,
  onChooseBody,
  onJumpDate,
}: SurfaceMissionInfoCardProps) {
  const bodyName = bodyInfo[mission.body].name
  const kindLabel = SURFACE_MISSION_KIND_LABEL[mission.kind]

  return (
    <InfoCardShell
      title={mission.name}
      subtitle={`${bodyName} ${kindLabel.toLowerCase()} · ${mission.agency}`}
      color={mission.color}
      onClose={onClose}
      actions={
        <>
          <button type="button" onClick={() => onFocus(mission)}><Focus size={14} /> Focus</button>
          <button type="button" className="quiet" onClick={() => onChooseBody(mission.body)}><ArrowLeft size={14} /> {bodyName}</button>
          <button type="button" className="quiet" onClick={() => onJumpDate(new Date(`${mission.landedDate}T12:00:00Z`))}><RotateCcw size={13} /> Landing day</button>
        </>
      }
      sources={
        <>
          <div className="surface-source">Coordinates &amp; track: {mission.source}</div>
          {mission.modelId && (
            <div className="surface-source">
              3D model: <a href="https://github.com/nasa/NASA-3D-Resources" target="_blank" rel="noreferrer">NASA 3D Resources</a>
            </div>
          )}
        </>
      }
    >
      <p className="info-desc">{mission.description}</p>
      <div className="info-stats">
        <StatRow label="Site" value={mission.siteName} />
        <StatRow label="Landed" value={mission.landedDate} />
        <StatRow label="Coordinates" value={formatLatLon(mission.lat, mission.lon)} />
        {mission.distanceKm !== undefined && mission.distanceKm > 0 && (
          <StatRow label="Traverse" value={`${mission.distanceKm.toFixed(2)} km`} />
        )}
        {mission.latestSol !== undefined && mission.latestSol > 0 && (
          <StatRow label="Latest sol" value={`Sol ${mission.latestSol.toLocaleString()}`} />
        )}
      </div>
    </InfoCardShell>
  )
}

export type LaunchSiteInfoCardProps = {
  site: LaunchSite
  launches: UpcomingLaunch[]
  generatedAt: string
  onClose: () => void
  onFocus: (site: LaunchSite) => void
  onChooseEarth: () => void
}

export function LaunchSiteInfoCard({
  site,
  launches,
  generatedAt,
  onClose,
  onFocus,
  onChooseEarth,
}: LaunchSiteInfoCardProps) {
  const color = launchSiteColor(site)
  const snapshotDate = generatedAt ? generatedAt.slice(0, 16).replace('T', ' ') + ' UTC' : ''
  const statusTag = site.orbitalClass === 'suborbital'
    ? 'Suborbital'
    : site.orbitalClass === 'inactive' || !site.active
      ? 'Inactive'
      : 'Orbital spaceport'

  return (
    <InfoCardShell
      title={site.name}
      subtitle={`${statusTag} · ${site.country}`}
      color={color}
      onClose={onClose}
      actions={
        <>
          <button type="button" onClick={() => onFocus(site)}><Focus size={14} /> Focus</button>
          <button type="button" className="quiet" onClick={onChooseEarth}><ArrowLeft size={14} /> Earth</button>
        </>
      }
      sources={
        <div className="surface-source">
          Schedule: <a href="https://thespacedevs.com/llapi" target="_blank" rel="noreferrer">Launch Library 2</a>
          {snapshotDate ? ` (${snapshotDate})` : ''}
        </div>
      }
    >
      <div className="info-stats">
        <StatRow label="Coordinates" value={formatLatLon(site.lat, site.lon)} />
        <StatRow label="Total launches" value={site.totalLaunches.toLocaleString()} />
        {site.pads.length > 0 && (
          <StatRow label="Pads" value={site.pads.slice(0, 3).join(', ')} />
        )}
      </div>
      {launches.length > 0 && (
        <div className="launch-timetable">
          <div className="info-section-label">Upcoming</div>
          {launches.slice(0, 5).map(l => (
            <div key={l.id} className="launch-row">
              <div className="launch-row-top">
                <strong>{l.name}</strong>
                <span className="launch-badge">{formatLaunchCountdown(l.net)}</span>
              </div>
              <small>
                {l.net ? l.net.slice(0, 16).replace('T', ' ') + ' UTC' : 'TBD'} · {l.status}{l.orbit ? ` · ${l.orbit}` : ''}
              </small>
            </div>
          ))}
        </div>
      )}
    </InfoCardShell>
  )
}

export type GroundStationInfoCardProps = {
  station: GroundStation
  onClose: () => void
  onFocus: (station: GroundStation) => void
  onChooseEarth: () => void
}

export function GroundStationInfoCard({
  station,
  onClose,
  onFocus,
  onChooseEarth,
}: GroundStationInfoCardProps) {
  const netMeta = GROUND_STATION_NETWORK_META[station.network]
  return (
    <InfoCardShell
      title={station.name}
      subtitle={`${netMeta.label} · ${station.country}`}
      color={groundStationColor(station)}
      onClose={onClose}
      actions={
        <>
          <button type="button" onClick={() => onFocus(station)}><Focus size={14} /> Focus</button>
          <button type="button" className="quiet" onClick={onChooseEarth}><ArrowLeft size={14} /> Earth</button>
        </>
      }
      sources={
        <div className="surface-source">
          Operator: {station.agency} · {station.notes}
        </div>
      }
    >
      <div className="info-stats">
        <StatRow label="Role" value={station.role} />
        <StatRow label="Coordinates" value={formatLatLon(station.lat, station.lon)} />
        <StatRow label="Elevation" value={`${station.elevationM.toLocaleString()} m`} />
        <StatRow label="Antennas" value={station.antennas.join(', ')} />
        <StatRow label="Bands" value={station.bands} />
      </div>
    </InfoCardShell>
  )
}

export type SurfaceFeatureInfoCardProps = {
  feature: SurfaceFeature
  onClose: () => void
  onFocus: (feature: SurfaceFeature) => void
  onChooseBody: (id: BodyId) => void
}

export function SurfaceFeatureInfoCard({
  feature,
  onClose,
  onFocus,
  onChooseBody,
}: SurfaceFeatureInfoCardProps) {
  const kindMeta = SURFACE_FEATURE_KIND_META[feature.kind]
  const bodyName = bodyInfo[feature.body]?.name ?? feature.body
  return (
    <InfoCardShell
      title={feature.name}
      subtitle={`${kindMeta.label} · ${bodyName}`}
      color={surfaceFeatureColor(feature)}
      onClose={onClose}
      actions={
        <>
          <button type="button" onClick={() => onFocus(feature)}><Focus size={14} /> Focus</button>
          <button type="button" className="quiet" onClick={() => onChooseBody(feature.body)}><ArrowLeft size={14} /> {bodyName}</button>
        </>
      }
      sources={
        <div className="surface-source">
          Nomenclature: <a href="https://planetarynames.wr.usgs.gov/" target="_blank" rel="noreferrer">IAU / USGS Gazetteer of Planetary Nomenclature</a>
        </div>
      }
    >
      <p className="info-description">{feature.description}</p>
      <div className="info-stats">
        <StatRow label="Coordinates" value={formatLatLon(feature.lat, feature.lon)} />
        <StatRow label="Extent" value={`${feature.diameterKm.toLocaleString()} km`} />
        <StatRow label="Body" value={bodyName} />
      </div>
    </InfoCardShell>
  )
}

export type BodyInfoCardProps = {
  selected: BodyId
  date: Date
  venusSurfaceView: boolean
  titanSurfaceView: boolean
  regionalStatus?: RegionalMetrics
  surfaceColorStatus?: SurfaceColorStatus
  terrainStatus: TerrainStatus
  terrainSettings: TerrainSettings
  onClose: () => void
  onFocus: (id: BodyId) => void
  onChoose: (id: BodyId) => void
  onToggleVenusSurface: () => void
  onToggleTitanSurface: () => void
  onJumpToPerihelion: (iso: string) => void
  onPilot: (id: string) => void
  onToggleTerrain: () => void
  onToggleTerrainShadows: () => void
  earthFeatures?: boolean
  onToggleEarthFeatures?: () => void
  onTerrainExaggeration: (value: number) => void
}

export function BodyInfoCard({
  selected,
  date,
  venusSurfaceView,
  titanSurfaceView,
  regionalStatus,
  surfaceColorStatus,
  terrainStatus,
  terrainSettings,
  onClose,
  onFocus,
  onChoose,
  onToggleVenusSurface,
  onToggleTitanSurface,
  onJumpToPerihelion,
  onPilot,
  onToggleTerrain,
  onToggleTerrainShadows,
  earthFeatures = true,
  onToggleEarthFeatures,
  onTerrainExaggeration,
}: BodyInfoCardProps) {
  const selectedInfo = bodyInfo[selected]
  const surfaceProfile = isSolidSurfaceBody(selected) ? planetRenderProfiles[selected] : undefined
  const terrainDescription = surfaceProfile && 'terrainDescription' in surfaceProfile ? surfaceProfile.terrainDescription : undefined
  const { enabled: terrainEnabled, exaggeration: terrainExaggeration, shadows: terrainShadows } = terrainSettings
  const sb = smallBodyProfile(selected)
  const cp = sb ? cometProfile(selected) : undefined
  const dist = compactDistance(selected, date)
  const earthPilotPlaces = selected === 'earth' ? pilotLocations.filter(p => p.body === 'earth') : []

  const sourcesContent = (
    <>
      {isGiantBody(selected) && (
        <div className="surface-source">
          Atmosphere &amp; rings: modeled clouds and rings · <a href={giantPlanetProfiles[selected].source} target="_blank" rel="noreferrer">NASA reference</a>
        </div>
      )}
      {isKuiperDwarf(selected) && (
        <div className="surface-source">
          Surface: {kuiperDwarfProfiles[selected].surfaceNote}
        </div>
      )}
      {selected === 'io' && <div className="surface-source">Volcanism: 18 Galileo/Juno hotspots and 6 umbrella plumes (illustrative)</div>}
      {selected === 'enceladus' && <div className="surface-source">Cryovolcanism: south-polar Tiger Stripe plumes (illustrative)</div>}
      {selected === 'triton' && <div className="surface-source">Cryovolcanism: Voyager 2 south-polar nitrogen geysers (illustrative)</div>}
      {selected === 'sun' && <div className="surface-source">Photosphere: <a href="https://science.nasa.gov/sun/facts/" target="_blank" rel="noreferrer">NASA reference</a> · glare enhanced</div>}
      {selected !== 'sun' && (
        <div className="surface-source">
          Rotation: <a href={selected === 'earth' ? 'https://aa.usno.navy.mil/faq/GAST' : 'https://naif.jpl.nasa.gov/pub/naif/generic_kernels/pck/pck00011.tpc'} target="_blank" rel="noreferrer">{selected === 'earth' ? 'USNO sidereal time' : 'JPL NAIF constants'}</a>
        </div>
      )}
      {textureSources[selected] && !surfaceProfile && (
        <div className="surface-source">Surface: <a href={textureSources[selected]!.page} target="_blank" rel="noreferrer">{textureSources[selected]!.label}</a> · {textureSources[selected]!.credit}</div>
      )}
      {surfaceProfile && (
        <>
          {surfaceColorStatus?.mode !== 'unavailable' && (
            <div className="surface-source">
              Color: <a href={surfaceColorStatus?.mode === 'original' && !('fallbackColor' in surfaceProfile) ? textureSources[selected]!.page : surfaceProfile.colorSource.url} target="_blank" rel="noreferrer">{surfaceColorStatus?.mode === 'original' && !('fallbackColor' in surfaceProfile) ? textureSources[selected]!.label : surfaceProfile.colorSource.label}</a> · {surfaceColorStatus?.mode === 'original' && !('fallbackColor' in surfaceProfile) ? textureSources[selected]!.credit : surfaceProfile.colorSource.credit}
            </div>
          )}
          {(!surfaceColorStatus || surfaceColorStatus.mode === 'compact' || ('fallbackColor' in surfaceProfile && surfaceColorStatus.mode === 'original')) && (
            <div className="surface-source">{surfaceProfile.colorDescription}</div>
          )}
          {(bodyRegistry[selected].visibilityLift ?? 0) > 0 && <div className="surface-source">Brightness lift applied for low-albedo surface.</div>}
          {surfaceColorStatus?.message && <div role="status" className="surface-source">{surfaceColorStatus.message}</div>}
        </>
      )}
      {sb && (
        <>
          <div className="surface-source">Shape: <a href={sb.shapeSource.url} target="_blank" rel="noreferrer">{sb.shapeSource.label}</a> · {sb.shapeSource.credit}</div>
          <div className="surface-source">{sb.shapeDescription}</div>
          {cp && <div className="surface-source">{cp.active ? 'Coma and tails modeled by solar distance.' : 'Inactive interstellar body.'}</div>}
          {(sb.visibilityLift ?? 0) > 0 && <div className="surface-source">Brightness lift applied (p_V ≈ {sb.albedo.toFixed(3)}).</div>}
        </>
      )}
      {selected !== 'earth' && !surfaceProfile && selected in surfaceTileSources && (
        <div className="surface-source">Detail: <a href={surfaceTileSources[selected as TileBody].page} target="_blank" rel="noreferrer">{surfaceTileSources[selected as TileBody].label}</a> · {surfaceTileSources[selected as TileBody].credit}</div>
      )}
      {isAtmosphereBody(selected) && (
        <div className="surface-source">
          Atmosphere: <a href={atmosphereProfiles[selected].source} target="_blank" rel="noreferrer">modeled scattering &amp; clouds</a>
        </div>
      )}
      {selected === 'earth' && (
        <>
          <div className="surface-source">Color: <a href={earthRenderProfile.colorSource.url} target="_blank" rel="noreferrer">NASA Blue/Black Marble</a></div>
          <div className="surface-source">Vectors: <a href="https://openfreemap.org/" target="_blank" rel="noreferrer">OpenFreeMap</a> · <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">OpenMapTiles</a> · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OSM</a></div>
          <div className="surface-source">Elevation: <a href="https://mapterhorn.com/attribution/" target="_blank" rel="noreferrer">Mapterhorn</a> · Ocean: <a href="https://www.naturalearthdata.com/" target="_blank" rel="noreferrer">Natural Earth</a></div>
          {regionalStatus?.surface?.features && earthFeatures && regionalStatus.surface.features.visibleTiles > 0 && (
            <div className="surface-source">
              3D tiles: {regionalStatus.surface.features.buildings.toLocaleString()} buildings · {regionalStatus.surface.features.roads.toLocaleString()} roads · {regionalStatus.surface.features.trees.toLocaleString()} trees
            </div>
          )}
        </>
      )}
      {(isTerrainBody(selected) || selected === 'earth') && selected !== 'earth' && !regionalStatus?.ready && (
        <div role="status" className="surface-source">
          {terrainStatus.state === 'ready'
            ? (terrainStatus.failedTiles ? 'Terrain on (partial)' : terrainDescription ?? `Measured relief (${terrainStatus.source && terrainStatus.source.resolution < 1000 ? `${Math.round(terrainStatus.source.resolution)} m` : `${((terrainStatus.source?.resolution ?? 0) / 1000).toFixed(1)} km`})`)
            : terrainStatus.state === 'unavailable' ? 'Terrain unavailable'
            : terrainStatus.state === 'off' ? 'Terrain off'
            : 'Loading terrain…'}
        </div>
      )}
      {terrainStatus.source && !regionalStatus?.ready && (
        <div className="surface-source">
          Elevation: <a href={terrainStatus.source.url} target="_blank" rel="noreferrer">{terrainStatus.source.credit}</a>
          {terrainStatus.source.licenseUrl && <> · <a href={terrainStatus.source.licenseUrl} target="_blank" rel="noreferrer">License</a></>}
        </div>
      )}
    </>
  )

  return (
    <InfoCardShell
      title={selectedInfo.name}
      subtitle={selectedInfo.kind}
      color={selectedInfo.color}
      iconClass={`icon-${selected}`}
      onClose={onClose}
      actions={
        <>
          <button type="button" onClick={() => onFocus(selected)}><Focus size={14} /> Focus</button>
          {selected !== 'sun' && (
            <button type="button" className="quiet" onClick={() => onChoose(parentOf(selected))}>
              <ArrowLeft size={14} /> {bodyInfo[parentOf(selected)].name}
            </button>
          )}
          {cp && (
            <button type="button" className="quiet" onClick={() => onJumpToPerihelion(cp.perihelionIso)}>
              <RotateCcw size={13} /> Perihelion
            </button>
          )}
        </>
      }
      sources={sourcesContent}
    >
      <p className="info-desc">{selectedInfo.description}</p>
      <div className="info-stats">
        <StatRow label="Radius" value={radiusLabel(selectedInfo.radiusKm)} />
        <StatRow label={dist.label} value={dist.value} />
      </div>

      {selected === 'venus' && (
        <div className="info-controls">
          <button type="button" className={`toggle-pill ${venusSurfaceView ? 'is-on' : ''}`} aria-pressed={venusSurfaceView} onClick={onToggleVenusSurface}>
            {venusSurfaceView ? 'Show clouds' : 'Hide clouds (radar surface)'}
          </button>
        </div>
      )}

      {selected === 'titan' && (
        <div className="info-controls">
          <button type="button" className={`toggle-pill ${titanSurfaceView ? 'is-on' : ''}`} aria-pressed={titanSurfaceView} onClick={onToggleTitanSurface}>
            {titanSurfaceView ? 'Show haze' : 'Hide haze (surface)'}
          </button>
        </div>
      )}

      {(isTerrainBody(selected) || selected === 'earth') && !surfaceProfile && (
        <div className="info-controls">
          <div className="info-section-label">Surface</div>
          <div className="terrain-options">
            <button type="button" className={`toggle-pill ${terrainEnabled ? 'is-on' : ''}`} aria-pressed={terrainEnabled} onClick={onToggleTerrain}>
              Terrain
            </button>
            {selected === 'earth' && (
              <button type="button" className={`toggle-pill ${terrainShadows ? 'is-on' : ''}`} aria-pressed={terrainShadows} disabled={!terrainEnabled} onClick={onToggleTerrainShadows}>
                Shadows
              </button>
            )}
            {selected === 'earth' && onToggleEarthFeatures && (
              <button type="button" className={`toggle-pill ${earthFeatures ? 'is-on' : ''}`} aria-pressed={earthFeatures} disabled={!terrainEnabled} onClick={onToggleEarthFeatures}>
                3D features
              </button>
            )}
            <label className="relief-select">
              <span>Relief</span>
              <select aria-label="Terrain relief" value={terrainExaggeration} disabled={!terrainEnabled} onChange={e => onTerrainExaggeration(Number(e.target.value))}>
                <option value={1}>1×</option>
                <option value={4}>4×</option>
              </select>
            </label>
          </div>
          {earthPilotPlaces.length > 0 && (
            <div className="pilot-places">
              {earthPilotPlaces.map(p => (
                <button key={p.id} type="button" className="place-chip" onClick={() => onPilot(p.id)}>
                  {p.name}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </InfoCardShell>
  )
}
