import type { CSSProperties } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import type { BodyDescriptor } from '../bodyRegistry'
import { moonsOf } from '../bodyRegistry'
import type { BodyId } from '../ephemeris'
import { MINOR_MOON_COUNTS, type CatalogSmallBody, type MinorMoonCatalogIndex } from '../SmallBodyCatalog'
import { radiusLabel } from './format'

export type BodyGroupProps = {
  descriptor: BodyDescriptor
  selected: BodyId
  selectedCatalog: CatalogSmallBody | null
  collapsed: boolean
  showAllMoons: boolean
  minorMoonIndex: MinorMoonCatalogIndex | null
  minorMoonState: 'idle' | 'loading' | 'ready' | 'error'
  onChoose: (id: BodyId) => void
  onChooseCatalog: (body: CatalogSmallBody) => void
  onToggleMoons: (id: BodyId) => void
  onToggleShowAllMoons: (id: BodyId) => void
}

export function BodyGroup({
  descriptor,
  selected,
  selectedCatalog,
  collapsed,
  showAllMoons,
  minorMoonIndex,
  minorMoonState,
  onChoose,
  onChooseCatalog,
  onToggleMoons,
  onToggleShowAllMoons,
}: BodyGroupProps) {
  const id = descriptor.id
  const moons = moonsOf(id)
  const minorCount = MINOR_MOON_COUNTS[id] ?? 0
  const minorList = showAllMoons && minorMoonIndex ? minorMoonIndex.byParent(id) : []
  const isSelected = !selectedCatalog && selected === id

  return (
    <div className="body-group">
      <div className="body-row-wrap">
        <button className={`body-row ${isSelected ? 'active' : ''}`} onClick={() => onChoose(id)}>
          <span className={`body-icon icon-${id}`} style={{ '--body-color': descriptor.color } as CSSProperties} />
          <span>{descriptor.name}<small>{id === 'sun' ? 'STAR' : descriptor.kind}</small></span>
          {isSelected && <span className="row-active-mark" />}
        </button>
        {moons.length > 0 && (
          <button
            className="moon-toggle"
            aria-expanded={!collapsed}
            aria-label={`${collapsed ? 'Show' : 'Hide'} ${descriptor.name} moons (${moons.length})`}
            title={`${collapsed ? 'Show' : 'Hide'} ${moons.length} moon${moons.length === 1 ? '' : 's'}`}
            onClick={() => onToggleMoons(id)}
          >
            <span>{moons.length}</span>
            {collapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
          </button>
        )}
      </div>
      {!collapsed && moons.map(moon => {
        const moonSelected = !selectedCatalog && selected === moon.id
        return (
          <button key={moon.id} className={`body-row ${moonSelected ? 'active' : ''} moon-row`} onClick={() => onChoose(moon.id)}>
            <span className={`body-icon icon-${moon.id}`} style={{ '--body-color': moon.color } as CSSProperties} />
            <span>{moon.name}<small>{descriptor.name.toUpperCase()}’S MOON</small></span>
            {moonSelected && <span className="row-active-mark" />}
          </button>
        )
      })}
      {!collapsed && minorCount > 0 && (
        <>
          <button
            className="moon-show-all"
            aria-expanded={showAllMoons}
            onClick={() => onToggleShowAllMoons(id)}
          >
            {showAllMoons ? `Hide ${minorCount} minor moons` : `Show all (+${minorCount} moons)`}
          </button>
          {showAllMoons && minorMoonState === 'loading' && <div className="moon-show-all-note">Loading JPL satellite catalog…</div>}
          {showAllMoons && minorList.map(moon => (
            <button
              key={moon.id}
              className={`body-row ${selectedCatalog?.id === moon.id ? 'active' : ''} moon-row minor-moon-row`}
              onClick={() => onChooseCatalog(moon)}
            >
              <span className="body-icon minor-moon-icon" style={{ '--body-color': moon.color } as CSSProperties} />
              <span>{moon.label}<small>{radiusLabel(moon.radiusKm)} · {moon.provisional ? 'PROVISIONAL' : 'MINOR MOON'}</small></span>
              {selectedCatalog?.id === moon.id && <span className="row-active-mark" />}
            </button>
          ))}
        </>
      )}
    </div>
  )
}
