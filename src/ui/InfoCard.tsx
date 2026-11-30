import type { CSSProperties } from 'react'
import { ArrowLeft, Focus, Pin, X } from 'lucide-react'
import { atmosphereProfiles, isAtmosphereBody } from '../atmosphereProfiles'
import { bodyRegistry } from '../bodyRegistry'
import { cometProfile } from '../CometActivityRenderer'
import { earthRenderProfile } from '../EarthSurfaceRenderer'
import { bodyInfo, parentOf, type BodyId } from '../ephemeris'
import { giantPlanetProfiles, isGiantBody } from '../giantPlanetProfiles'
import type { TerrainStatus } from '../GlobeTerrainLayer'
import { isSolidSurfaceBody, planetRenderProfiles } from '../planetRenderProfiles'
import type { SurfaceColorStatus } from '../PlanetSurfaceRenderer'
import type { RegionalMetrics } from '../RegionalTerrainLayer'
import { archetypeLabel, previewArchetype, type CatalogSmallBody } from '../SmallBodyCatalog'
import { smallBodyProfile } from '../smallBodyProfiles'
import { surfaceTileSources, type TileBody } from '../surfaceTiles'
import { isTerrainBody } from '../terrain'
import { pilotLocations } from '../terrainPilot'
import { textureSources } from '../textureSources'
import { catalogDistanceLabel, distanceLabel, radiusLabel } from './format'

export type TerrainSettings = { enabled: boolean; exaggeration: number; shadows: boolean }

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
  const positionText = catalogDistanceLabel(body, date)
  const arch = archetypeLabel(previewArchetype(body))

  return (
    <section className="info-card">
      <div className="info-top">
        <span className="eyebrow">{isMoon ? 'JPL SATELLITE CATALOG' : 'JPL SBDB CATALOG'}</span>
        <button className="icon-button" aria-label="Close information panel" onClick={onClose}><X size={17} /></button>
      </div>
      <div className="info-title">
        <span className="info-planet" style={{ '--body-color': body.color } as CSSProperties} />
        <div><h2>{body.label}</h2><span>{body.kindLabel}</span></div>
      </div>
      {isMoon
        ? <p>Dynamically loaded from NASA/JPL Solar System Dynamics orbiting {parentName} (a = {Math.round(body.satelliteOrbit!.aKm).toLocaleString()} km, e = {body.satelliteOrbit!.e.toFixed(3)}, i = {body.satelliteOrbit!.incDeg.toFixed(1)}°, P = {(body.periodDays ?? 0) < 10 ? (body.periodDays ?? 0).toFixed(2) : Math.round(body.periodDays ?? 0).toLocaleString()} d).</p>
        : <p>Dynamically loaded from the NASA/JPL Small-Body Database with observed Keplerian orbit (a = {body.elements.a.toFixed(3)} AU, e = {body.elements.e.toFixed(3)}, i = {body.elements.i.toFixed(1)}°).</p>}
      <div className="info-stat"><span>{body.observedDiameter ? 'MEAN RADIUS' : 'EST. RADIUS'}</span><strong>{radiusLabel(body.radiusKm)}</strong></div>
      <div className="info-stat"><span>POSITION</span><strong>{positionText}</strong></div>
      {body.rotPerHr > 0 && <div className="info-stat"><span>{isMoon ? 'EST. ROTATION' : 'ROTATION PERIOD'}</span><strong>{body.rotPerHr < 100 ? `${body.rotPerHr.toFixed(2)} h` : `${(body.rotPerHr / 24).toFixed(1)} d`}</strong></div>}
      {isMoon
        ? <div className="surface-source">Orbit &amp; data: <a href="https://ssd.jpl.nasa.gov/sats/elem/" target="_blank" rel="noreferrer">NASA/JPL SSD Satellite #{body.spkid}</a></div>
        : <div className="surface-source">Orbit &amp; data: <a href={`https://ssd.jpl.nasa.gov/tools/sbdb_lookup.html#/?sstr=${body.spkid}`} target="_blank" rel="noreferrer">NASA/JPL SBDB #{body.spkid}</a></div>}
      <div className="surface-source">Color: {body.specLabel} ({body.observedSpectrum ? 'observed taxonomy' : 'dynamical-group estimate'}; {body.observedAlbedo ? `measured p_V = ${body.albedo.toFixed(3)}` : `assumed p_V ≈ ${body.albedo.toFixed(2)}`}).</div>
      <div className="surface-source">Shape: procedural 3D {arch.toLowerCase()} deterministically seeded from NAIF/SPK ID and size · observed JPL orbit.</div>
      {body.visibilityLift > 0 && <div className="surface-source">Visibility: gentle documented brightness lift applied for dark surface (p_V ≈ {body.albedo.toFixed(3)}).</div>}
      <div className="info-actions">
        <button onClick={() => onFocus(body)}><Focus size={16} /> Focus view</button>
        <button className="quiet" onClick={() => onTogglePin(body)}><Pin size={15} /> {isPinned ? 'Unpin' : 'Pin'}</button>
        {isMoon && body.parentId && <button className="quiet" onClick={() => onChooseParent(body.parentId!)}><ArrowLeft size={15} /> {parentName}</button>}
      </div>
    </section>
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
  onTerrainExaggeration,
}: BodyInfoCardProps) {
  const selectedInfo = bodyInfo[selected]
  const surfaceProfile = isSolidSurfaceBody(selected) ? planetRenderProfiles[selected] : undefined
  const terrainDescription = surfaceProfile && 'terrainDescription' in surfaceProfile ? surfaceProfile.terrainDescription : undefined
  const { enabled: terrainEnabled, exaggeration: terrainExaggeration, shadows: terrainShadows } = terrainSettings
  const sb = smallBodyProfile(selected)
  const cp = sb ? cometProfile(selected) : undefined

  return (
    <section className="info-card">
      <div className="info-top">
        <span className="eyebrow">CURRENTLY EXPLORING</span>
        <button className="icon-button" aria-label="Close information panel" onClick={onClose}><X size={17} /></button>
      </div>
      <div className="info-title">
        <span className={`info-planet icon-${selected}`} style={{ '--body-color': selectedInfo.color } as CSSProperties} />
        <div><h2>{selectedInfo.name}</h2><span>{selectedInfo.kind}</span></div>
      </div>
      <p>{selectedInfo.description}</p>
      <div className="info-stat"><span>MEAN RADIUS</span><strong>{radiusLabel(selectedInfo.radiusKm)}</strong></div>
      <div className="info-stat"><span>POSITION</span><strong>{distanceLabel(selected, date)}</strong></div>

      {selected === 'venus' && (
        <div className="terrain-controls">
          <div className="terrain-options">
            <button aria-pressed={venusSurfaceView} onClick={onToggleVenusSurface}>
              {venusSurfaceView ? 'Show atmosphere and clouds' : 'Reveal surface'}
            </button>
          </div>
          <div className="surface-source">{venusSurfaceView ? 'Scientific surface view · atmosphere and clouds hidden' : 'Visible-light model · the cloud deck obscures the surface'}</div>
        </div>
      )}
      {selected === 'titan' && (
        <div className="terrain-controls">
          <div className="terrain-options">
            <button aria-pressed={titanSurfaceView} onClick={onToggleTitanSurface}>
              {titanSurfaceView ? 'Show atmosphere and haze' : 'Reveal surface'}
            </button>
          </div>
          <div className="surface-source">{titanSurfaceView ? 'Scientific surface view · layered haze hidden' : 'Visible-light model · dense tholin haze obscures the surface'}</div>
        </div>
      )}

      {isGiantBody(selected) && (
        <div className="surface-source">
          Atmosphere &amp; rings: modeled clouds, haze, and {selected === 'saturn' ? 'C/B/A ring system' : selected === 'jupiter' ? 'halo, main, and gossamer dust rings' : selected === 'uranus' ? 'classical narrow dark rings (ζ through ε)' : 'Galle, Le Verrier, Lassell, Arago, and Adams ring arcs'} · illustrative motion<br />
          <a href={giantPlanetProfiles[selected].source} target="_blank" rel="noreferrer">NASA reference shape</a> · 1 bar level
        </div>
      )}
      {selected === 'io' && <div className="surface-source">Volcanism: modeled night-side lava lakes at 18 Galileo/Juno hotspots (Loki, Pele, Tvashtar, Prometheus, etc.) and 6 persistent umbrella plumes · illustrative glow &amp; motion</div>}
      {selected === 'enceladus' && <div className="surface-source">Cryovolcanism: modeled persistent south-polar Tiger Stripe water-ice plumes (Alexandria, Cairo, Baghdad, Damascus Sulci) · illustrative motion</div>}
      {selected === 'triton' && <div className="surface-source">Cryovolcanism: modeled Voyager 2 south-polar nitrogen geysers (Mahilani, Hili, and southern cap vents) sheared into downwind trails · illustrative motion</div>}
      {selected === 'sun' && <div className="surface-source">Modeled <a href="https://science.nasa.gov/sun/facts/" target="_blank" rel="noreferrer">visible-light photosphere</a> and sunspots · corona and photographic glare enhanced for visibility</div>}
      {selected !== 'sun' && <div className="surface-source">Rotation: <a href={selected === 'earth' ? 'https://aa.usno.navy.mil/faq/GAST' : 'https://naif.jpl.nasa.gov/pub/naif/generic_kernels/pck/pck00011.tpc'} target="_blank" rel="noreferrer">{selected === 'earth' ? 'USNO sidereal time' : 'JPL NAIF planetary constants'}</a> · approximate</div>}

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
          {(!surfaceColorStatus || surfaceColorStatus.mode === 'compact' || ('fallbackColor' in surfaceProfile && surfaceColorStatus.mode === 'original')) && <div className="surface-source">{surfaceProfile.colorDescription}</div>}
          {(bodyRegistry[selected].visibilityLift ?? 0) > 0 && <div className="surface-source">Visibility: gentle documented brightness lift applied for low-albedo surface detail.</div>}
          {surfaceColorStatus?.message && <div role="status" className="surface-source">{surfaceColorStatus.message}</div>}
        </>
      )}
      {sb && (
        <>
          <div className="surface-source">Shape: <a href={sb.shapeSource.url} target="_blank" rel="noreferrer">{sb.shapeSource.label}</a> · {sb.shapeSource.credit}</div>
          <div className="surface-source">{sb.shapeDescription}</div>
          {cp && <div className="surface-source">{cp.active ? 'Activity: Modeled solar-distance coma and tails · illustrative geometry' : 'Activity: Observed inactive interstellar body · no coma or tail'}</div>}
          {(sb.visibilityLift ?? 0) > 0 && <div className="surface-source">Visibility: gentle documented brightness lift applied for low-albedo surface (p_V ≈ {sb.albedo.toFixed(3)}).</div>}
          {cp && (
            <div className="terrain-controls">
              <div className="terrain-options">
                <button onClick={() => onJumpToPerihelion(cp.perihelionIso)}>Jump to perihelion ({cp.perihelionIso.slice(0, 10)})</button>
              </div>
            </div>
          )}
        </>
      )}
      {selected !== 'earth' && !surfaceProfile && selected in surfaceTileSources && (
        <div className="surface-source">Detail: <a href={surfaceTileSources[selected as TileBody].page} target="_blank" rel="noreferrer">{surfaceTileSources[selected as TileBody].label}</a> · {surfaceTileSources[selected as TileBody].credit}</div>
      )}
      {isAtmosphereBody(selected) && (
        <div className="surface-source">
          Atmosphere: <a href={atmosphereProfiles[selected].source} target="_blank" rel="noreferrer">{selected === 'earth' ? 'Modeled air and global clouds' : selected === 'mars' ? 'Modeled dust haze' : selected === 'titan' ? 'Modeled nitrogen air and layered haze' : selected === 'pluto' || selected === 'triton' ? 'Modeled tenuous nitrogen and blue haze' : 'Modeled dense air and clouds'}</a> · {selected === 'venus' || selected === 'titan' ? 'generated structure · illustrative motion' : selected === 'earth' ? 'fixed Blue Marble cloud mosaic' : 'fixed conditions'}
        </div>
      )}

      {selected === 'earth' && (
        <div className="terrain-controls">
          <div className="surface-source">Explore measured terrain</div>
          <div role="status" className="surface-source">{!terrainEnabled ? 'Terrain off' : regionalStatus?.ready ? 'Measured terrain' : regionalStatus?.failed ? 'Regional detail unavailable · showing fallback' : regionalStatus?.requests ? 'Loading regional relief…' : 'Terrain loads as you explore'}</div>
          <div className="terrain-options pilot-places">
            {pilotLocations.filter(p => p.body === selected).map(p => <button key={p.id} onClick={() => onPilot(p.id)}>{p.name}</button>)}
          </div>
          <div className="surface-source">Color: <a href={earthRenderProfile.colorSource.url} target="_blank" rel="noreferrer">NASA compact base composite</a> · {regionalStatus?.surface?.color === 'original' ? 'original fallback' : regionalStatus?.surface?.color === 'unavailable' ? 'unavailable · placeholder' : regionalStatus?.surface?.color === 'compact' ? 'loaded' : 'loading'}</div>
          <div className="surface-source">Materials &amp; water: <a href="https://openfreemap.org/" target="_blank" rel="noreferrer">OpenFreeMap</a> · <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">© OpenMapTiles</a> · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a></div>
          <div role="status" className="surface-source">{regionalStatus?.surface?.vectors.ready ? 'Mapped local surfaces' : regionalStatus?.surface?.vectors.failed ? 'Local mapping unavailable · global fallback' : regionalStatus?.surface?.vectors.requests ? 'Loading mapped surfaces…' : 'Local mapping loads nearby'} · generated ground detail</div>
          <div className="surface-source">Global ocean outline: <a href="https://www.naturalearthdata.com/" target="_blank" rel="noreferrer">Natural Earth</a> · Clouds &amp; city lights: <a href="https://commons.wikimedia.org/wiki/File:Solarsystemscope_texture_8k_earth_clouds.jpg" target="_blank" rel="noreferrer">NASA Blue/Black Marble / Solar System Scope</a> (CC BY 4.0)</div>
          {regionalStatus?.surface?.water === 'unavailable' && <div role="status" className="surface-source">Global water mask unavailable · showing base composite</div>}
          <div className="surface-source">Elevation: <a href="https://mapterhorn.com/attribution/" target="_blank" rel="noreferrer">© Mapterhorn</a> · streamed terrain</div>
        </div>
      )}

      {(isTerrainBody(selected) || selected === 'earth') && (
        <div className="terrain-controls">
          {!surfaceProfile && (
            <div className="terrain-options">
              <button aria-pressed={terrainEnabled} onClick={onToggleTerrain}>Terrain {terrainEnabled ? 'on' : 'off'}</button>
              {selected === 'earth' && <button aria-pressed={terrainShadows} disabled={!terrainEnabled} onClick={onToggleTerrainShadows}>Shadows {terrainShadows ? 'on' : 'off'}</button>}
              <label>
                Relief{' '}
                <select aria-label="Terrain relief" value={terrainExaggeration} disabled={!terrainEnabled} onChange={e => onTerrainExaggeration(Number(e.target.value))}>
                  <option value={1}>True scale</option>
                  <option value={4}>4× exaggerated</option>
                </select>
              </label>
            </div>
          )}
          {selected !== 'earth' && !regionalStatus?.ready && (
            <div role="status" className="surface-source">
              {terrainStatus.state === 'ready'
                ? (terrainStatus.failedTiles ? 'Terrain on · some detail unavailable' : terrainDescription ?? `Measured relief · ${terrainStatus.source && terrainStatus.source.resolution < 1000 ? `${Math.round(terrainStatus.source.resolution)} m` : `${((terrainStatus.source?.resolution ?? 0) / 1000).toFixed(1)} km`} source grid`)
                : terrainStatus.state === 'unavailable' ? 'Terrain unavailable · showing imagery'
                : terrainStatus.state === 'off' ? 'Terrain off · showing imagery'
                : terrainStatus.failedTiles ? 'Terrain unavailable · retrying' : 'Loading terrain…'}
            </div>
          )}
          {terrainStatus.source && !regionalStatus?.ready && (
            <div className="surface-source">
              Elevation: <a href={terrainStatus.source.url} target="_blank" rel="noreferrer">{terrainStatus.source.credit}</a>
              {terrainStatus.source.licenseUrl && <> · <a href={terrainStatus.source.licenseUrl} target="_blank" rel="noreferrer">License</a></>}
            </div>
          )}
          {terrainStatus.source?.gaps && <div className="surface-source">Elevation gaps use the reference sphere without measured relief.</div>}
          {terrainStatus.source?.approximate && <div className="surface-source">Heights above the Martian areoid, shown on a mean-radius sphere.</div>}
        </div>
      )}

      <div className="info-actions">
        <button onClick={() => onFocus(selected)}><Focus size={16} /> Focus view</button>
        {selected !== 'sun' && <button className="quiet" onClick={() => onChoose(parentOf(selected))}><ArrowLeft size={16} /> {bodyInfo[parentOf(selected)].name}</button>}
      </div>
    </section>
  )
}
