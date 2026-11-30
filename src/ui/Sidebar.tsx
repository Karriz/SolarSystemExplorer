import { useMemo, type CSSProperties } from 'react'
import { ChevronDown, ChevronRight, Search, X } from 'lucide-react'
import { bodiesByCategory } from '../bodyRegistry'
import { bodyInfo, bodyOrder, type BodyId } from '../ephemeris'
import type { CatalogSmallBody, MinorMoonCatalogIndex, SmallBodyCatalogIndex } from '../SmallBodyCatalog'
import { BodyGroup } from './BodyGroup'
import { radiusLabel } from './format'

export type SidebarProps = {
  open: boolean
  selected: BodyId
  selectedCatalog: CatalogSmallBody | null
  pinnedCatalog: CatalogSmallBody[]
  query: string
  searchOpen: boolean
  catalogIndex: SmallBodyCatalogIndex | null
  catalogState: 'idle' | 'loading' | 'ready' | 'error'
  minorMoonIndex: MinorMoonCatalogIndex | null
  minorMoonState: 'idle' | 'loading' | 'ready' | 'error'
  collapsedParents: Partial<Record<BodyId, boolean>>
  collapsedGroups: Record<string, boolean>
  showAllMoons: Partial<Record<BodyId, boolean>>
  onClose: () => void
  onQueryChange: (q: string) => void
  onSearchOpenChange: (open: boolean) => void
  onEnsureCatalogLoaded: () => void
  onChoose: (id: BodyId) => void
  onChooseCatalog: (body: CatalogSmallBody) => void
  onTogglePinCatalog: (body: CatalogSmallBody) => void
  onToggleParentMoons: (id: BodyId) => void
  onToggleGroup: (key: string) => void
  onToggleShowAllMoons: (id: BodyId) => void
}

export function Sidebar({
  open,
  selected,
  selectedCatalog,
  pinnedCatalog,
  query,
  searchOpen,
  catalogIndex,
  catalogState,
  minorMoonIndex,
  minorMoonState,
  collapsedParents,
  collapsedGroups,
  showAllMoons,
  onClose,
  onQueryChange,
  onSearchOpenChange,
  onEnsureCatalogLoaded,
  onChoose,
  onChooseCatalog,
  onTogglePinCatalog,
  onToggleParentMoons,
  onToggleGroup,
  onToggleShowAllMoons,
}: SidebarProps) {
  const planetsAndSun = useMemo(() => [...bodiesByCategory('star'), ...bodiesByCategory('planet')], [])
  const smallBodyGroups = useMemo(() => [
    { key: 'dwarf-planets', label: 'DWARF PLANETS', items: bodiesByCategory('dwarf-planet') },
    { key: 'asteroids', label: 'ASTEROIDS', items: bodiesByCategory('asteroid') },
    { key: 'comets', label: 'COMETS', items: bodiesByCategory('comet') },
  ].filter(group => group.items.length > 0), [])

  const results = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return []
    return bodyOrder.filter(id => bodyInfo[id].name.toLowerCase().includes(q) || id.includes(q))
  }, [query])

  const minorMoonResults = useMemo(() => {
    if (!minorMoonIndex || !query.trim()) return []
    return minorMoonIndex.search(query, 8)
  }, [minorMoonIndex, query])

  const catalogResults = useMemo(() => {
    if (!catalogIndex || !query.trim()) return []
    return catalogIndex.search(query, 10)
  }, [catalogIndex, query])

  return (
    <aside className={`sidebar ${open ? 'open' : ''}`}>
      <div className="sidebar-heading">
        <span>EXPLORE</span>
        <button className="icon-button mobile-close" aria-label="Close explorer" onClick={onClose}><X size={18} /></button>
      </div>
      <div className="search-wrap">
        <Search size={18} />
        <input
          aria-label="Search celestial bodies"
          placeholder="Search planets, 450+ moons, 30k+ asteroids..."
          value={query}
          onFocus={() => { onSearchOpenChange(true); onEnsureCatalogLoaded() }}
          onChange={e => { onQueryChange(e.target.value); onSearchOpenChange(true); onEnsureCatalogLoaded() }}
          onKeyDown={e => {
            if (e.key === 'Enter') {
              if (results[0]) onChoose(results[0])
              else if (minorMoonResults[0]) onChooseCatalog(minorMoonResults[0])
              else if (catalogResults[0]) onChooseCatalog(catalogResults[0])
            }
            if (e.key === 'Escape') onSearchOpenChange(false)
          }}
        />
        {query && <button aria-label="Clear search" onClick={() => onQueryChange('')}><X size={15} /></button>}
      </div>
      {searchOpen && query && (
        <div className="search-results">
          {results.map(id => (
            <button key={id} onClick={() => onChoose(id)}>
              <span className="body-dot" style={{ background: bodyInfo[id].color }} />
              {bodyInfo[id].name}
              <small>{bodyInfo[id].kind}</small>
            </button>
          ))}
          {minorMoonResults.map(body => (
            <button key={body.id} onClick={() => onChooseCatalog(body)}>
              <span className="body-dot" style={{ background: body.color }} />
              {body.label}
              <small>{body.parentId ? `${bodyInfo[body.parentId].name.toUpperCase()} MOON` : 'MOON'} · {radiusLabel(body.radiusKm)}</small>
            </button>
          ))}
          {catalogResults.map(body => (
            <button key={body.id} onClick={() => onChooseCatalog(body)}>
              <span className="body-dot" style={{ background: body.color }} />
              {body.label}
              <small>{body.cls} · {radiusLabel(body.radiusKm)}</small>
            </button>
          ))}
          {(catalogState === 'loading' || minorMoonState === 'loading') && <div className="no-results">Loading JPL moons &amp; 30,800+ SBDB catalog…</div>}
          {!results.length && !minorMoonResults.length && !catalogResults.length && catalogState !== 'loading' && minorMoonState !== 'loading' && <div className="no-results">No matching body</div>}
        </div>
      )}
      <div className="nav-section-title">OUR SOLAR SYSTEM <span>{bodyOrder.length} OBJECTS</span></div>
      <div className="body-list">
        {planetsAndSun.map(descriptor => (
          <BodyGroup
            key={descriptor.id}
            descriptor={descriptor}
            selected={selected}
            selectedCatalog={selectedCatalog}
            collapsed={!!collapsedParents[descriptor.id]}
            showAllMoons={!!showAllMoons[descriptor.id]}
            minorMoonIndex={minorMoonIndex}
            minorMoonState={minorMoonState}
            onChoose={onChoose}
            onChooseCatalog={onChooseCatalog}
            onToggleMoons={onToggleParentMoons}
            onToggleShowAllMoons={onToggleShowAllMoons}
          />
        ))}
        {smallBodyGroups.map(group => {
          const collapsed = !!collapsedGroups[group.key]
          return (
            <div key={group.key} className="nav-category">
              <button className="nav-category-toggle" aria-expanded={!collapsed} onClick={() => onToggleGroup(group.key)}>
                <span>{group.label}</span>
                <span>{group.items.length} {collapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}</span>
              </button>
              {!collapsed && group.items.map(item => (
                <BodyGroup
                  key={item.id}
                  descriptor={item}
                  selected={selected}
                  selectedCatalog={selectedCatalog}
                  collapsed={!!collapsedParents[item.id]}
                  showAllMoons={!!showAllMoons[item.id]}
                  minorMoonIndex={minorMoonIndex}
                  minorMoonState={minorMoonState}
                  onChoose={onChoose}
                  onChooseCatalog={onChooseCatalog}
                  onToggleMoons={onToggleParentMoons}
                  onToggleShowAllMoons={onToggleShowAllMoons}
                />
              ))}
            </div>
          )
        })}
        {pinnedCatalog.length > 0 && (
          <div className="nav-category">
            <button className="nav-category-toggle" aria-expanded={!collapsedGroups.pinned} onClick={() => onToggleGroup('pinned')}>
              <span>PINNED CATALOG</span>
              <span>{pinnedCatalog.length} {collapsedGroups.pinned ? <ChevronRight size={12} /> : <ChevronDown size={12} />}</span>
            </button>
            {!collapsedGroups.pinned && pinnedCatalog.map(body => (
              <div key={body.id} className="body-group">
                <div className="body-row-wrap">
                  <button className={`body-row ${selectedCatalog?.id === body.id ? 'active' : ''}`} onClick={() => onChooseCatalog(body)}>
                    <span className="body-icon" style={{ '--body-color': body.color } as CSSProperties} />
                    <span>{body.label}<small>{body.kindLabel}</small></span>
                    {selectedCatalog?.id === body.id && <span className="row-active-mark" />}
                  </button>
                  <button className="moon-toggle" title={`Unpin ${body.label}`} aria-label={`Unpin ${body.label}`} onClick={() => onTogglePinCatalog(body)}><X size={12} /></button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="sidebar-bottom"><span className="tiny-orbit" /> <span>Left drag to orbit <b>·</b> Right drag to turn / tilt nearby <b>·</b> Scroll to zoom</span></div>
    </aside>
  )
}
