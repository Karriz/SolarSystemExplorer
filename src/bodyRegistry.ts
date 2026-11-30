export type BodyId =
  | 'sun'
  | 'mercury'
  | 'venus'
  | 'earth'
  | 'moon'
  | 'mars'
  | 'phobos'
  | 'deimos'
  | 'jupiter'
  | 'amalthea'
  | 'thebe'
  | 'io'
  | 'europa'
  | 'ganymede'
  | 'callisto'
  | 'saturn'
  | 'janus'
  | 'epimetheus'
  | 'mimas'
  | 'enceladus'
  | 'tethys'
  | 'dione'
  | 'rhea'
  | 'titan'
  | 'hyperion'
  | 'iapetus'
  | 'phoebe'
  | 'uranus'
  | 'miranda'
  | 'ariel'
  | 'umbriel'
  | 'titania'
  | 'oberon'
  | 'neptune'
  | 'proteus'
  | 'triton'
  | 'ceres'
  | 'vesta'
  | 'pallas'
  | 'juno'
  | 'hygiea'
  | 'psyche'
  | 'lutetia'
  | 'kleopatra'
  | 'eros'
  | 'steins'
  | 'itokawa'
  | 'didymos'
  | 'dimorphos'
  | 'apophis'
  | 'bennu'
  | 'ryugu'
  | 'arrokoth'
  | 'pluto'
  | 'charon'
  | 'eris'
  | 'haumea'
  | 'makemake'
  | 'gonggong'
  | 'quaoar'
  | 'orcus'
  | 'sedna'
  | 'halley'
  | 'encke'
  | 'churyumov'
  | 'tempel1'
  | 'hartley2'
  | 'wild2'
  | 'borrelly'
  | 'sw1'
  | 'oumuamua'
  | 'borisov'
  | 'atlas3i'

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
    id: 'phobos', name: 'Phobos', kind: 'NATURAL SATELLITE', category: 'moon', parentId: 'mars',
    radiusKm: 11.11, color: '#8f8277', prominent: true,
    description: 'Mars’s larger, closer moon — a dark grooved irregular body dominated by Stickney crater, orbiting faster than Mars rotates.',
    visibilityLift: 0.20,
  },
  {
    id: 'deimos', name: 'Deimos', kind: 'NATURAL SATELLITE', category: 'moon', parentId: 'mars',
    radiusKm: 6.22, color: '#998e82', prominent: true,
    description: 'Mars’s small, smooth outer moon blanketed in fine dusty regolith.',
    visibilityLift: 0.20,
  },
  {
    id: 'jupiter', name: 'Jupiter', kind: 'GAS GIANT', category: 'planet',
    radiusKm: 69911, color: '#d5a886', prominent: true,
    description: 'The largest planet in the Solar System.',
  },
  {
    id: 'amalthea', name: 'Amalthea', kind: 'NATURAL SATELLITE', category: 'moon', parentId: 'jupiter',
    radiusKm: 83.5, color: '#a8644f', prominent: true,
    description: 'Jupiter’s largest inner irregular moon — a heavily cratered rusty-red potato orbiting inside Io, tinted by sulfur swept from Io’s volcanoes.',
    visibilityLift: 0.16,
  },
  {
    id: 'thebe', name: 'Thebe', kind: 'NATURAL SATELLITE', category: 'moon', parentId: 'jupiter',
    radiusKm: 45.5, color: '#8f7264', prominent: true,
    description: 'Jupiter’s fourth-closest moon, an irregular inner satellite scarred by the 40 km crater Zethus and feeding the Thebe gossamer ring.',
    visibilityLift: 0.22,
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
    id: 'janus', name: 'Janus', kind: 'NATURAL SATELLITE', category: 'moon', parentId: 'saturn',
    radiusKm: 88.98, color: '#c7c5c0', prominent: true,
    description: 'Saturn’s larger co-orbital ring-edge moon, swapping orbital tracks with Epimetheus every four years in a 1:1 horseshoe resonance.',
  },
  {
    id: 'epimetheus', name: 'Epimetheus', kind: 'NATURAL SATELLITE', category: 'moon', parentId: 'saturn',
    radiusKm: 58.59, color: '#c2c0bb', prominent: true,
    description: 'Saturn’s smaller co-orbital icy potato moon, trading orbits with Janus every four years just outside the F ring.',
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
    id: 'hyperion', name: 'Hyperion', kind: 'NATURAL SATELLITE', category: 'moon', parentId: 'saturn',
    radiusKm: 136.25, color: '#b7ab9a', prominent: true,
    description: 'Saturn’s chaotically tumbling sponge-like moon, riddled with deep sharp-rimmed craters in a 4:3 orbital resonance with Titan.',
  },
  {
    id: 'iapetus', name: 'Iapetus', kind: 'NATURAL SATELLITE', category: 'moon', parentId: 'saturn',
    radiusKm: 734.5, color: '#9c8b7a', prominent: true,
    description: 'Saturn’s two-tone outer moon, with a dark carbonaceous leading hemisphere, bright icy trailing terrain, and a towering equatorial ridge.',
    terrain: { radius: 734500, scale: 2, frame: 'IAU_IAPETUS / Nomenclature constrained', allow129: true },
    visibilityLift: 0.24,
  },
  {
    id: 'phoebe', name: 'Phoebe', kind: 'NATURAL SATELLITE', category: 'moon', parentId: 'saturn',
    radiusKm: 106.56, color: '#78787b', prominent: true,
    description: 'Saturn’s largest outer retrograde moon — a dark, heavily cratered captured Kuiper Belt object whose dust ring darkens Iapetus.',
    visibilityLift: 0.22,
  },
  {
    id: 'uranus', name: 'Uranus', kind: 'ICE GIANT', category: 'planet',
    radiusKm: 25362, color: '#a7d8df', prominent: true,
    description: 'An ice giant with an extreme axial tilt.',
  },
  {
    id: 'miranda', name: 'Miranda', kind: 'NATURAL SATELLITE', category: 'moon', parentId: 'uranus',
    radiusKm: 235.8, color: '#b7b5b1', prominent: true,
    description: 'Uranus’s innermost major moon, a patchwork icy world fractured by concentric coronae and the towering Verona Rupes cliff.',
    terrain: { radius: 235800, scale: 1, frame: 'IAU_MIRANDA / Nomenclature constrained', allow129: true, maxZoom: 4 },
  },
  {
    id: 'ariel', name: 'Ariel', kind: 'NATURAL SATELLITE', category: 'moon', parentId: 'uranus',
    radiusKm: 578.9, color: '#cccdce', prominent: true,
    description: 'The brightest major moon of Uranus, crossed by broad tectonic canyons and smooth cryovolcanic plains.',
    terrain: { radius: 578900, scale: 1, frame: 'IAU_ARIEL / Nomenclature constrained', allow129: true, maxZoom: 4 },
  },
  {
    id: 'umbriel', name: 'Umbriel', kind: 'NATURAL SATELLITE', category: 'moon', parentId: 'uranus',
    radiusKm: 584.7, color: '#83878e', prominent: true,
    description: 'Uranus’s darkest major moon, an ancient heavily cratered icy world punctuated by the bright floor of Wunda crater.',
    terrain: { radius: 584700, scale: 1, frame: 'IAU_UMBRIEL / Nomenclature constrained', allow129: true, maxZoom: 4 },
    visibilityLift: 0.14,
  },
  {
    id: 'titania', name: 'Titania', kind: 'NATURAL SATELLITE', category: 'moon', parentId: 'uranus',
    radiusKm: 788.9, color: '#b4afa8', prominent: true,
    description: 'The largest moon of Uranus, cut by the 1,500 km Messina Chasmata rift system and ancient impact basins like Gertrude.',
    terrain: { radius: 788900, scale: 1, frame: 'IAU_TITANIA / Nomenclature constrained', allow129: true, maxZoom: 4 },
  },
  {
    id: 'oberon', name: 'Oberon', kind: 'NATURAL SATELLITE', category: 'moon', parentId: 'uranus',
    radiusKm: 761.4, color: '#a59a90', prominent: true,
    description: 'Uranus’s outermost major moon, a heavily cratered reddish-gray icy world with dark-floored basins and Mommur Chasma.',
    terrain: { radius: 761400, scale: 1, frame: 'IAU_OBERON / Nomenclature constrained', allow129: true, maxZoom: 4 },
  },
  {
    id: 'neptune', name: 'Neptune', kind: 'ICE GIANT', category: 'planet',
    radiusKm: 24622, color: '#7095d7', prominent: true,
    description: 'A distant ice giant with fast-moving winds.',
  },
  {
    id: 'proteus', name: 'Proteus', kind: 'NATURAL SATELLITE', category: 'moon', parentId: 'neptune',
    radiusKm: 210.0, color: '#767474', prominent: true,
    description: 'Neptune’s second-largest moon and one of the largest non-spherical bodies in the Solar System — a dark boxy world dominated by Pharos crater.',
    visibilityLift: 0.18,
  },
  {
    id: 'triton', name: 'Triton', kind: 'NATURAL SATELLITE', category: 'moon', parentId: 'neptune',
    radiusKm: 1352.6, color: '#d7cabd', prominent: true,
    description: 'Neptune’s large retrograde captured Kuiper Belt moon, with cantaloupe terrain, nitrogen-ice geyser streaks, and a tenuous blue haze.',
    terrain: { radius: 1352600, scale: 1, frame: 'IAU_TRITON / Nomenclature constrained', allow129: true },
  },
  {
    id: 'ceres', name: 'Ceres', kind: 'DWARF PLANET', category: 'dwarf-planet',
    radiusKm: 470, color: '#8f8e8b', prominent: true,
    description: 'The largest world in the main asteroid belt, a dark ice-rock dwarf planet marked by Occator’s bright carbonate salt deposits.',
    terrain: { radius: 470000, scale: 1, frame: 'IAU_CERES / Dawn HAMO', allow129: true },
    visibilityLift: 0.16,
  },
  {
    id: 'vesta', name: 'Vesta', kind: 'PROTOPLANET', category: 'asteroid',
    radiusKm: 262.7, color: '#b4afa4', prominent: true,
    description: 'The second-most massive asteroid-belt body, a differentiated rocky protoplanet shaped by the colossal Rheasilvia south-polar basin.',
    terrain: { radius: 262700, scale: 2, frame: 'IAU_VESTA / Dawn HAMO', allow129: true },
  },
  {
    id: 'pallas', name: '2 Pallas', kind: 'MAIN-BELT ASTEROID', category: 'asteroid',
    radiusKm: 256.2, color: '#8f96a2',
    description: 'The third-largest asteroid, a heavily cratered bluish B-type world on a steeply inclined 34.9° orbit.',
  },
  {
    id: 'hygiea', name: '10 Hygiea', kind: 'MAIN-BELT ASTEROID', category: 'asteroid',
    radiusKm: 216.7, color: '#787572',
    description: 'The fourth-largest asteroid, a dark nearly spherical carbonaceous world imaged by VLT/SPHERE.',
    visibilityLift: 0.18,
  },
  {
    id: 'juno', name: '3 Juno', kind: 'MAIN-BELT ASTEROID', category: 'asteroid',
    radiusKm: 123.7, color: '#b8a994',
    description: 'One of the largest stony S-type main-belt asteroids, shaped by ancient impacts.',
  },
  {
    id: 'psyche', name: '16 Psyche', kind: 'METALLIC ASTEROID', category: 'asteroid',
    radiusKm: 111.5, color: '#a5a19f',
    description: 'A dense metal-rich M-type asteroid and target of NASA’s Psyche orbiter mission.',
  },
  {
    id: 'kleopatra', name: '216 Kleopatra', kind: 'METALLIC ASTEROID', category: 'asteroid',
    radiusKm: 62.0, color: '#a29b97',
    description: 'A rapidly spinning dog-bone-shaped metallic triple asteroid resolved by radar and VLT/SPHERE.',
  },
  {
    id: 'lutetia', name: '21 Lutetia', kind: 'MAIN-BELT ASTEROID', category: 'asteroid',
    radiusKm: 49.2, color: '#9e9b93',
    description: 'A dense, heavily cratered ancient planetesimal visited by ESA’s Rosetta spacecraft in 2010.',
  },
  {
    id: 'eros', name: '433 Eros', kind: 'NEAR-EARTH ASTEROID', category: 'asteroid',
    radiusKm: 8.43, color: '#b1a28e',
    description: 'An elongated peanut-shaped S-type near-Earth asteroid orbited and landed on by NEAR Shoemaker.',
  },
  {
    id: 'steins', name: '2867 Šteins', kind: 'MAIN-BELT ASTEROID', category: 'asteroid',
    radiusKm: 2.63, color: '#c4bcb0',
    description: 'A bright E-type diamond-shaped asteroid crowned by Diamond crater, visited by ESA’s Rosetta.',
  },
  {
    id: 'ryugu', name: '162173 Ryugu', kind: 'NEAR-EARTH ASTEROID', category: 'asteroid',
    radiusKm: 0.448, color: '#6d6b69',
    description: 'A dark diamond-shaped carbonaceous rubble pile sampled by JAXA’s Hayabusa2 mission.',
    visibilityLift: 0.26,
  },
  {
    id: 'didymos', name: '65803 Didymos', kind: 'BINARY ASTEROID', category: 'asteroid',
    radiusKm: 0.365, color: '#a59e93',
    description: 'A fast-spinning stony near-Earth asteroid orbited by moonlet Dimorphos — target of NASA’s DART mission.',
  },
  {
    id: 'dimorphos', name: 'Dimorphos', kind: 'ASTEROID MOON', category: 'moon', parentId: 'didymos',
    radiusKm: 0.075, color: '#9c968b',
    description: 'Didymos’s boulder-covered moonlet, whose orbit was intentionally altered by NASA’s DART kinetic impactor in 2022.',
  },
  {
    id: 'bennu', name: '101955 Bennu', kind: 'NEAR-EARTH ASTEROID', category: 'asteroid',
    radiusKm: 0.245, color: '#6b6f75',
    description: 'An ultra-dark carbonaceous rubble-pile spinning top mapped by laser altimetry and sampled by OSIRIS-REx.',
    visibilityLift: 0.26,
  },
  {
    id: 'apophis', name: '99942 Apophis', kind: 'NEAR-EARTH ASTEROID', category: 'asteroid',
    radiusKm: 0.168, color: '#aa9d89',
    description: 'A bilobed S-type near-Earth asteroid set to pass within 32,000 km of Earth on April 13, 2029.',
  },
  {
    id: 'itokawa', name: '25143 Itokawa', kind: 'NEAR-EARTH ASTEROID', category: 'asteroid',
    radiusKm: 0.162, color: '#b5a793',
    description: 'A bilobed S-type rubble-pile asteroid sampled by JAXA’s Hayabusa mission in 2005.',
  },
  {
    id: 'arrokoth', name: '486958 Arrokoth', kind: 'KUIPER BELT OBJECT', category: 'asteroid',
    radiusKm: 9.95, color: '#b56a54',
    description: 'A pristine rusty-red Kuiper Belt contact binary explored by New Horizons at 43 AU from the Sun.',
    visibilityLift: 0.22,
  },
  {
    id: 'pluto', name: 'Pluto', kind: 'DWARF PLANET', category: 'dwarf-planet',
    radiusKm: 1188.3, color: '#c8b29b', prominent: true,
    description: 'A Kuiper Belt dwarf planet with nitrogen-ice glaciers in Sputnik Planitia, dark reddish tholin plains, and a tenuous blue haze.',
    terrain: { radius: 1188300, scale: 1, frame: 'IAU_PLUTO / New Horizons 2017', allow129: true },
  },
  {
    id: 'charon', name: 'Charon', kind: 'NATURAL SATELLITE', category: 'moon', parentId: 'pluto',
    radiusKm: 606, color: '#a8a29e', prominent: true,
    description: 'Pluto’s mutually tidally locked binary companion, scarred by deep tectonic canyons and the dark reddish Mordor Macula polar cap.',
    terrain: { radius: 606000, scale: 1, frame: 'IAU_CHARON / New Horizons 2017', allow129: true },
  },
  {
    id: 'eris', name: 'Eris', kind: 'DWARF PLANET', category: 'dwarf-planet',
    radiusKm: 1163, color: '#d8dde2', prominent: true,
    description: 'A massive scattered-disc dwarf planet coated in bright nitrogen and methane ice, orbiting out to 98 AU.',
  },
  {
    id: 'haumea', name: 'Haumea', kind: 'DWARF PLANET', category: 'dwarf-planet',
    radiusKm: 780, color: '#cfd4d8', prominent: true,
    description: 'A fast-spinning, elongated Kuiper Belt dwarf planet with a crystalline water-ice surface and ring system.',
  },
  {
    id: 'makemake', name: 'Makemake', kind: 'DWARF PLANET', category: 'dwarf-planet',
    radiusKm: 715, color: '#c99c80', prominent: true,
    description: 'A bright reddish Kuiper Belt dwarf planet covered in frozen methane and ethane.',
  },
  {
    id: 'gonggong', name: 'Gonggong', kind: 'DWARF PLANET', category: 'dwarf-planet',
    radiusKm: 615, color: '#a85e4c', prominent: true,
    description: 'A deep-red scattered-disc dwarf planet in a 3:10 resonance with Neptune, reaching 101 AU at aphelion.',
  },
  {
    id: 'quaoar', name: 'Quaoar', kind: 'DWARF PLANET', category: 'dwarf-planet',
    radiusKm: 545, color: '#a87b69', prominent: true,
    description: 'A classical Kuiper Belt dwarf planet with crystalline water ice, methane traces, and wide outer rings.',
  },
  {
    id: 'orcus', name: 'Orcus', kind: 'DWARF PLANET', category: 'dwarf-planet',
    radiusKm: 455, color: '#9aa2a8', prominent: true,
    description: 'A water-ice plutino in a 2:3 resonance with Neptune, orbiting nearly opposite Pluto.',
  },
  {
    id: 'sedna', name: 'Sedna', kind: 'DWARF PLANET', category: 'dwarf-planet',
    radiusKm: 498, color: '#b45946', prominent: true,
    description: 'A reddish detached trans-Neptunian dwarf planet on an extreme orbit stretching from 76 AU to over 930 AU.',
  },
  {
    id: 'halley', name: '1P/Halley', kind: 'HALLEY-TYPE COMET', category: 'comet',
    radiusKm: 5.5, color: '#7db7d8',
    description: 'The most famous periodic comet, following a retrograde 75.3-year elliptical orbit (e = 0.968) with its last perihelion in February 1986.',
    visibilityLift: 0.26,
  },
  {
    id: 'churyumov', name: '67P/Churyumov–Gerasimenko', kind: 'JUPITER-FAMILY COMET', category: 'comet',
    radiusKm: 1.64, color: '#7f99ad',
    description: 'A dark bilobed contact-binary comet orbited and landed on by ESA’s Rosetta and Philae mission.',
    visibilityLift: 0.28,
  },
  {
    id: 'encke', name: '2P/Encke', kind: 'ENCKE-TYPE COMET', category: 'comet',
    radiusKm: 2.4, color: '#8ab8cf',
    description: 'The shortest-period classical comet (3.30 years), diving inside Mercury’s orbit at 0.34 AU.',
    visibilityLift: 0.26,
  },
  {
    id: 'tempel1', name: '9P/Tempel 1', kind: 'JUPITER-FAMILY COMET', category: 'comet',
    radiusKm: 2.83, color: '#8c969f',
    description: 'A dark icy comet nucleus studied up close by NASA’s Deep Impact and Stardust-NExT missions.',
    visibilityLift: 0.26,
  },
  {
    id: 'hartley2', name: '103P/Hartley 2', kind: 'JUPITER-FAMILY COMET', category: 'comet',
    radiusKm: 0.58, color: '#84a9bf',
    description: 'A hyperactive bilobed peanut-shaped comet imaged up close by NASA’s EPOXI mission in 2010.',
    visibilityLift: 0.26,
  },
  {
    id: 'wild2', name: '81P/Wild 2', kind: 'JUPITER-FAMILY COMET', category: 'comet',
    radiusKm: 1.90, color: '#8d969d',
    description: 'A rugged, pit-scarred comet nucleus sampled by NASA’s Stardust comet-dust return mission.',
    visibilityLift: 0.26,
  },
  {
    id: 'borrelly', name: '19P/Borrelly', kind: 'JUPITER-FAMILY COMET', category: 'comet',
    radiusKm: 2.4, color: '#838b91',
    description: 'An elongated, ultra-dark bowling-pin comet nucleus visited by NASA’s Deep Space 1 in 2001.',
    visibilityLift: 0.28,
  },
  {
    id: 'sw1', name: '29P/Schwassmann–Wachmann 1', kind: 'ACTIVE CENTAUR COMET', category: 'comet',
    radiusKm: 32.0, color: '#89a7ba',
    description: 'A giant, cryovolcanically active Centaur comet orbiting just beyond Jupiter at ~6 AU with frequent CO-driven outbursts.',
    visibilityLift: 0.24,
  },
  {
    id: 'oumuamua', name: '1I/’Oumuamua', kind: 'INTERSTELLAR OBJECT', category: 'comet',
    radiusKm: 0.115, color: '#b57b68',
    description: 'The first confirmed interstellar visitor (e = 1.20), a highly elongated reddish tumbling body that swept past the Sun in September 2017 with no detected coma.',
    visibilityLift: 0.22,
  },
  {
    id: 'borisov', name: '2I/Borisov', kind: 'INTERSTELLAR COMET', category: 'comet',
    radiusKm: 0.45, color: '#88c5e8',
    description: 'The first confirmed active interstellar comet (e = 3.36), rich in carbon monoxide and passing perihelion at 2.01 AU in December 2019.',
    visibilityLift: 0.26,
  },
  {
    id: 'atlas3i', name: '3I/ATLAS (C/2025 N1)', kind: 'INTERSTELLAR COMET', category: 'comet',
    radiusKm: 0.90, color: '#78d2f0',
    description: 'The third confirmed interstellar visitor (e = 6.12, retrograde i = 175.2°), swinging past perihelion at 1.35 AU in October 2025 and outbound through the Solar System.',
    visibilityLift: 0.26,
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
