import type { CSSProperties, MutableRefObject, RefObject } from 'react'
import { bodyInfo, bodyOrder, type BodyId } from '../ephemeris'
import { bodyRegistry } from '../bodyRegistry'
import type { CatalogSmallBody } from '../SmallBodyCatalog'
import type { EarthSatellite } from '../spacecraft/earthSatellites'
import type { SpaceProbe } from '../spacecraft/spaceProbes'
import type { SurfaceMission } from '../spacecraft/surfaceMissions'
import { launchSiteColor, type LaunchSite } from '../spacecraft/launchSites'

export type ExtraMarkerItem = {
  id: string
  label: string
  color: string
  className: string
  selected: boolean
  onSelect: () => void
}

export type MarkerLayerProps = {
  showLabels: boolean
  markerLayerRef: RefObject<HTMLDivElement | null>
  markerRefs: MutableRefObject<Record<string, HTMLButtonElement | null>>
  selected: BodyId
  hasNonBodySelection: boolean
  selectedCatalog: CatalogSmallBody | null
  selectedSatellite: EarthSatellite | null
  selectedProbe: SpaceProbe | null
  selectedSurfaceMission: SurfaceMission | null
  selectedLaunchSite: LaunchSite | null
  dynamicMarkersList: CatalogSmallBody[]
  satelliteMarkersList: EarthSatellite[]
  probeMarkersList: SpaceProbe[]
  surfaceMarkersList: SurfaceMission[]
  launchMarkersList: LaunchSite[]
  extraMarkers?: ExtraMarkerItem[]
  onChoose: (id: BodyId) => void
  onChooseCatalog: (body: CatalogSmallBody) => void
  onChooseSatellite: (sat: EarthSatellite) => void
  onChooseProbe: (probe: SpaceProbe) => void
  onChooseSurfaceMission: (mission: SurfaceMission) => void
  onChooseLaunchSite: (site: LaunchSite) => void
}

export function MarkerLayer({
  showLabels,
  markerLayerRef,
  markerRefs,
  selected,
  hasNonBodySelection,
  selectedCatalog,
  selectedSatellite,
  selectedProbe,
  selectedSurfaceMission,
  selectedLaunchSite,
  dynamicMarkersList,
  satelliteMarkersList,
  probeMarkersList,
  surfaceMarkersList,
  launchMarkersList,
  extraMarkers,
  onChoose,
  onChooseCatalog,
  onChooseSatellite,
  onChooseProbe,
  onChooseSurfaceMission,
  onChooseLaunchSite,
}: MarkerLayerProps) {
  return (
    <div className={`marker-layer ${showLabels ? '' : 'markers-hidden'}`} ref={markerLayerRef}>
      {bodyOrder.map(id => {
        const cat = bodyRegistry[id].category
        const tierClass =
          cat === 'star' || cat === 'planet'
            ? 'marker-tier-primary'
            : cat === 'dwarf-planet' || cat === 'moon'
              ? 'marker-tier-secondary'
              : 'marker-kind-small'
        return (
          <button
            key={id}
            type="button"
            ref={element => { markerRefs.current[id] = element }}
            className={`marker ${tierClass} ${!hasNonBodySelection && selected === id ? 'selected' : ''} marker-${id}`}
            onClick={() => onChoose(id)}
            aria-label={`Focus ${bodyInfo[id].name}`}
          >
            <span className="marker-point" style={{ '--body-color': bodyInfo[id].color } as CSSProperties} />
            <span className="marker-label">{bodyInfo[id].name}</span>
          </button>
        )
      })}
      {dynamicMarkersList.map(body => (
        <button
          key={body.id}
          type="button"
          ref={element => { markerRefs.current[body.id] = element }}
          className={`marker marker-kind-small ${selectedCatalog?.id === body.id ? 'selected' : ''}`}
          onClick={() => onChooseCatalog(body)}
          aria-label={`Focus ${body.label}`}
        >
          <span className="marker-point" style={{ '--body-color': body.color } as CSSProperties} />
          <span className="marker-label">{body.label}</span>
        </button>
      ))}
      {satelliteMarkersList.map(sat => (
        <button
          key={sat.id}
          type="button"
          ref={element => { markerRefs.current[sat.id] = element }}
          className={`marker marker-kind-craft ${selectedSatellite?.id === sat.id ? 'selected' : ''}`}
          onClick={() => onChooseSatellite(sat)}
          aria-label={`Focus ${sat.name}`}
        >
          <span className="marker-point" style={{ '--body-color': sat.color } as CSSProperties} />
          <span className="marker-label">{sat.name}</span>
        </button>
      ))}
      {probeMarkersList.map(probe => (
        <button
          key={probe.id}
          type="button"
          ref={element => { markerRefs.current[probe.id] = element }}
          className={`marker marker-kind-craft ${selectedProbe?.id === probe.id ? 'selected' : ''}`}
          onClick={() => onChooseProbe(probe)}
          aria-label={`Focus ${probe.name}`}
        >
          <span className="marker-point" style={{ '--body-color': probe.color } as CSSProperties} />
          <span className="marker-label">{probe.name}</span>
        </button>
      ))}
      {surfaceMarkersList.map(m => (
        <button
          key={m.id}
          type="button"
          ref={element => { markerRefs.current[m.id] = element }}
          className={`marker marker-kind-surface ${selectedSurfaceMission?.id === m.id ? 'selected' : ''}`}
          onClick={() => onChooseSurfaceMission(m)}
          aria-label={`Focus ${m.name}`}
        >
          <span className="marker-point" style={{ '--body-color': m.color } as CSSProperties} />
          <span className="marker-label">{m.name}</span>
        </button>
      ))}
      {launchMarkersList.map(site => (
        <button
          key={site.id}
          type="button"
          ref={element => { markerRefs.current[site.id] = element }}
          className={`marker marker-kind-launch ${selectedLaunchSite?.id === site.id ? 'selected' : ''}`}
          onClick={() => onChooseLaunchSite(site)}
          aria-label={`Focus ${site.name}`}
        >
          <span className="marker-point" style={{ '--body-color': launchSiteColor(site) } as CSSProperties} />
          <span className="marker-label">{site.upcomingCount > 0 ? `${site.name} (${site.upcomingCount})` : site.name}</span>
        </button>
      ))}
      {extraMarkers?.map(item => (
        <button
          key={item.id}
          type="button"
          ref={element => { markerRefs.current[item.id] = element }}
          className={`marker ${item.className} ${item.selected ? 'selected' : ''}`}
          onClick={item.onSelect}
          aria-label={`Focus ${item.label}`}
        >
          <span className="marker-point" style={{ '--body-color': item.color } as CSSProperties} />
          <span className="marker-label">{item.label}</span>
        </button>
      ))}
    </div>
  )
}
