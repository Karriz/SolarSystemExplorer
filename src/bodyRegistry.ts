export type BodyId =
  | 'sun'
  | 'mercury'
  | 'venus'
  | 'earth'
  | 'moon'
  | 'mars'
  | 'jupiter'
  | 'io'
  | 'europa'
  | 'ganymede'
  | 'callisto'
  | 'saturn'
  | 'mimas'
  | 'enceladus'
  | 'tethys'
  | 'dione'
  | 'rhea'
  | 'titan'
  | 'iapetus'
  | 'uranus'
  | 'neptune'

export type BodyCategory = 'star' | 'planet' | 'dwarf-planet' | 'moon' | 'asteroid' | 'comet'

export type TerrainContract = {
  radius: number
  scale: number
  frame: string
  allow129?: boolean
  maxZoom?: number
  maxIndexPageBytes?: number
}

export type BodyDescriptor = {
  id: BodyId
  name: string
  kind: string
  category: BodyCategory
  radiusKm: number
  color: string
  description: string
  parentId?: BodyId
  prominent?: boolean
  terrain?: TerrainContract
  /** Optional documented visibility lift (0..1) for ultra-dark worlds (p_V < 0.08). */
  visibilityLift?: number
}

export const bodyDescriptors: readonly BodyDescriptor[] = [
  {
    id: 'sun', name: 'Sun', kind: 'STAR', category: 'star',
    radiusKm: 695700, color: '#ffc96b', prominent: true,
    description: 'The star at the center of our Solar System.',
  },
  {
    id: 'mercury', name: 'Mercury', kind: 'TERRESTRIAL PLANET', category: 'planet',
    radiusKm: 2439.7, color: '#b4aaa0', prominent: true,
    description: 'A small, cratered world closest to the Sun.',
    terrain: { radius: 2439400, scale: 0.5, frame: 'MESSENGER MDIS body-fixed' },
  },
  {
    id: 'venus', name: 'Venus', kind: 'TERRESTRIAL PLANET', category: 'planet',
    radiusKm: 6051.8, color: '#e2bb83', prominent: true,
    description: 'A rocky planet wrapped in dense clouds.',
    terrain: { radius: 6051000, scale: 1, frame: 'Magellan body-fixed' },
  },
  {
    id: 'earth', name: 'Earth', kind: 'TERRESTRIAL PLANET', category: 'planet',
    radiusKm: 6371, color: '#5b9dda', prominent: true,
    description: 'Our home world, with oceans and life.',
  },
  {
    id: 'moon', name: 'Moon', kind: 'NATURAL SATELLITE', category: 'moon', parentId: 'earth',
    radiusKm: 1737.4, color: '#bdbbb6', prominent: true,
    description: 'Earth’s natural satellite and the first world humans visited.',
    terrain: { radius: 1737400, scale: 0.5, frame: 'MEAN EARTH/POLAR AXIS OF DE421', allow129: true },
  },
  {
    id: 'mars', name: 'Mars', kind: 'TERRESTRIAL PLANET', category: 'planet',
    radiusKm: 3389.5, color: '#dc8063', prominent: true,
    description: 'The red planet, home to giant volcanoes and ancient riverbeds.',
    terrain: { radius: 3389500, scale: 1, frame: 'IAU2000', allow129: true, maxZoom: 9, maxIndexPageBytes: 1024000 },
  },
  {
    id: 'jupiter', name: 'Jupiter', kind: 'GAS GIANT', category: 'planet',
    radiusKm: 69911, color: '#d5a886', prominent: true,
    description: 'The largest planet in the Solar System.',
  },
  {
    id: 'io', name: 'Io', kind: 'NATURAL SATELLITE', category: 'moon', parentId: 'jupiter',
    radiusKm: 1821.6, color: '#d9c28f', prominent: true,
    description: 'Jupiter’s volcanic moon, with sulfur-rich plains, dark lava flows and isolated mountains.',
    terrain: { radius: 1821600, scale: 1, frame: 'IAU_IO / White 2014', allow129: true },
  },
  {
    id: 'europa', name: 'Europa', kind: 'NATURAL SATELLITE', category: 'moon', parentId: 'jupiter',
    radiusKm: 1560.8, color: '#d4d0bb', prominent: true,
    description: 'Jupiter’s icy moon, crossed by long ridges and bands above a hidden ocean.',
    terrain: { radius: 1560800, scale: 1, frame: 'IAU_EUROPA / USGS controlled 2021', allow129: true },
  },
  {
    id: 'ganymede', name: 'Ganymede', kind: 'NATURAL SATELLITE', category: 'moon', parentId: 'jupiter',
    radiusKm: 2631.2, color: '#a89f93', prominent: true,
    description: 'Jupiter’s largest moon, with ancient dark cratered regions and bright grooved terrain.',
    terrain: { radius: 2631200, scale: 1, frame: 'IAU_GANYMEDE / SIM 3237 constrained', allow129: true },
  },
  {
    id: 'callisto', name: 'Callisto', kind: 'NATURAL SATELLITE', category: 'moon', parentId: 'jupiter',
    radiusKm: 2410.3, color: '#837568', prominent: true,
    description: 'Jupiter’s outermost Galilean moon, an ancient dark icy world scarred by dense craters and multi-ring basins.',
    terrain: { radius: 2410300, scale: 1, frame: 'IAU_CALLISTO / Nomenclature constrained', allow129: true },
  },
  {
    id: 'saturn', name: 'Saturn', kind: 'GAS GIANT', category: 'planet',
    radiusKm: 58232, color: '#dec99d', prominent: true,
    description: 'A gas giant known for its broad ring system.',
  },
  {
    id: 'mimas', name: 'Mimas', kind: 'NATURAL SATELLITE', category: 'moon', parentId: 'saturn',
    radiusKm: 198.2, color: '#cfd3d7', prominent: true,
    description: 'Saturn’s innermost classical icy moon, scarred by the giant Herschel impact basin.',
    terrain: { radius: 198200, scale: 1, frame: 'IAU_MIMAS / Nomenclature constrained', allow129: true },
  },
  {
    id: 'enceladus', name: 'Enceladus', kind: 'NATURAL SATELLITE', category: 'moon', parentId: 'saturn',
    radiusKm: 252.1, color: '#e5e9eb', prominent: true,
    description: 'Saturn’s bright icy moon, with fractured terrain and an active south polar region.',
    terrain: { radius: 252100, scale: 1, frame: 'IAU_ENCELADUS / Schenk 2024', allow129: true },
  },
  {
    id: 'tethys', name: 'Tethys', kind: 'NATURAL SATELLITE', category: 'moon', parentId: 'saturn',
    radiusKm: 531.1, color: '#dce0e4', prominent: true,
    description: 'A bright mid-sized icy moon split by Ithaca Chasma and marked by the relaxed Odysseus basin.',
    terrain: { radius: 531100, scale: 1, frame: 'IAU_TETHYS / Nomenclature constrained', allow129: true },
  },
  {
    id: 'dione', name: 'Dione', kind: 'NATURAL SATELLITE', category: 'moon', parentId: 'saturn',
    radiusKm: 561.4, color: '#c8c5be', prominent: true,
    description: 'A dense icy moon with bright trailing-hemisphere tectonic ice cliffs and chasmata.',
    terrain: { radius: 561400, scale: 1, frame: 'IAU_DIONE / Nomenclature constrained', allow129: true },
  },
  {
    id: 'rhea', name: 'Rhea', kind: 'NATURAL SATELLITE', category: 'moon', parentId: 'saturn',
    radiusKm: 763.8, color: '#c4c2bd', prominent: true,
    description: 'Saturn’s second-largest moon, an ancient heavily cratered icy world with bright rayed impacts.',
    terrain: { radius: 763800, scale: 1, frame: 'IAU_RHEA / Nomenclature constrained', allow129: true },
  },
  {
    id: 'titan', name: 'Titan', kind: 'NATURAL SATELLITE', category: 'moon', parentId: 'saturn',
    radiusKm: 2575, color: '#d6a256', prominent: true,
    description: 'Saturn’s largest moon, shrouded in dense nitrogen-methane haze above hydrocarbon seas and icy highlands.',
    terrain: { radius: 2575000, scale: 1, frame: 'IAU_TITAN / Corlies 2017', allow129: true },
  },
  {
    id: 'iapetus', name: 'Iapetus', kind: 'NATURAL SATELLITE', category: 'moon', parentId: 'saturn',
    radiusKm: 734.5, color: '#9c8b7a', prominent: true,
    description: 'Saturn’s two-tone outer moon, with a dark carbonaceous leading hemisphere, bright icy trailing terrain, and a towering equatorial ridge.',
    terrain: { radius: 734500, scale: 2, frame: 'IAU_IAPETUS / Nomenclature constrained', allow129: true },
    visibilityLift: 0.24,
  },
  {
    id: 'uranus', name: 'Uranus', kind: 'ICE GIANT', category: 'planet',
    radiusKm: 25362, color: '#a7d8df', prominent: true,
    description: 'An ice giant with an extreme axial tilt.',
  },
  {
    id: 'neptune', name: 'Neptune', kind: 'ICE GIANT', category: 'planet',
    radiusKm: 24622, color: '#7095d7', prominent: true,
    description: 'A distant ice giant with fast-moving winds.',
  },
] as const

export const bodyRegistry = Object.fromEntries(
  bodyDescriptors.map(descriptor => [descriptor.id, descriptor]),
) as Record<BodyId, BodyDescriptor>

export const bodyOrder: BodyId[] = bodyDescriptors.map(descriptor => descriptor.id)

export const bodyInfo = Object.fromEntries(
  bodyDescriptors.map(d => [d.id, { name: d.name, kind: d.kind, radiusKm: d.radiusKm, color: d.color, description: d.description }]),
) as Record<BodyId, { name: string; kind: string; radiusKm: number; color: string; description: string }>

export const satelliteParents: Partial<Record<BodyId, BodyId>> = Object.fromEntries(
  bodyDescriptors.filter(d => d.parentId).map(d => [d.id, d.parentId!]),
)

export const satelliteOrder: BodyId[] = bodyDescriptors.filter(d => d.parentId).map(d => d.id)
export const parentOf = (id: BodyId): BodyId => satelliteParents[id] ?? 'sun'
export const planetOrder: BodyId[] = bodyDescriptors.filter(d => d.category === 'planet' || d.category === 'dwarf-planet').map(d => d.id)
export const bodiesByCategory = (category: BodyCategory): BodyDescriptor[] => bodyDescriptors.filter(d => d.category === category)
export const moonsOf = (parentId: BodyId): BodyDescriptor[] => bodyDescriptors.filter(d => d.parentId === parentId)
