import type { BodyId } from './ephemeris.ts'

export type SurfaceFeatureKind =
  | 'crater'
  | 'basin'
  | 'mountain'
  | 'canyon'
  | 'plain'
  | 'sea'
  | 'volcano'
  | 'tectonic'
  | 'albedo'

export type SurfaceFeature = {
  id: string
  body: BodyId
  name: string
  kind: SurfaceFeatureKind
  /** Planetocentric latitude in degrees (-90 to +90). */
  lat: number
  /** East longitude in degrees (-180 to +180). */
  lon: number
  /** Approximate feature diameter or span in km. */
  diameterKm: number
  /** Visibility tier: 1 = global landmark, 2 = regional, 3 = close-up detail. */
  tier: 1 | 2 | 3
  description: string
}

export const SURFACE_FEATURE_KIND_META: Record<
  SurfaceFeatureKind,
  { label: string; color: string }
> = {
  crater: { label: 'Crater', color: '#e2e8f0' },
  basin: { label: 'Impact basin', color: '#cbd5e1' },
  mountain: { label: 'Mountain / Mons', color: '#fcd34d' },
  canyon: { label: 'Canyon / Chasma', color: '#fb923c' },
  plain: { label: 'Plain / Planitia', color: '#94a3b8' },
  sea: { label: 'Mare / Sea', color: '#60a5fa' },
  volcano: { label: 'Volcano / Patera', color: '#f87171' },
  tectonic: { label: 'Scarp / Sulcus / Ridge', color: '#c084fc' },
  albedo: { label: 'Region / Macula', color: '#a3e635' },
}

export function surfaceFeatureColor(feature: SurfaceFeature): string {
  return SURFACE_FEATURE_KIND_META[feature.kind].color
}

/** Curated IAU Gazetteer of Planetary Nomenclature landmarks across solid worlds. */
export const PLANETARY_FEATURES: readonly SurfaceFeature[] = [
  // ── Moon ────────────────────────────────────────────────────────────────────
  { id: 'feat:moon:tycho', body: 'moon', name: 'Tycho', kind: 'crater', lat: -43.31, lon: -11.36, diameterKm: 85, tier: 1, description: 'Prominent 108 Ma ray crater in the southern highlands with a 2 km central peak.' },
  { id: 'feat:moon:copernicus', body: 'moon', name: 'Copernicus', kind: 'crater', lat: 9.62, lon: -20.08, diameterKm: 93, tier: 1, description: 'Terraced Copernican-era impact crater ringed by bright ejecta rays.' },
  { id: 'feat:moon:mare-tranquillitatis', body: 'moon', name: 'Mare Tranquillitatis', kind: 'sea', lat: 8.5, lon: 31.4, diameterKm: 876, tier: 1, description: 'Basaltic lunar mare and landing region of Apollo 11.' },
  { id: 'feat:moon:oceanus-procellarum', body: 'moon', name: 'Oceanus Procellarum', kind: 'sea', lat: 18.4, lon: -57.4, diameterKm: 2592, tier: 1, description: 'Largest lunar basaltic plain, spanning over 2,500 km across the western nearside.' },
  { id: 'feat:moon:mare-imbrium', body: 'moon', name: 'Mare Imbrium', kind: 'sea', lat: 34.7, lon: -14.9, diameterKm: 1145, tier: 1, description: 'Vast lava-flooded impact basin bordered by Montes Apenninus and Montes Alpes.' },
  { id: 'feat:moon:mare-serenitatis', body: 'moon', name: 'Mare Serenitatis', kind: 'sea', lat: 27.3, lon: 18.4, diameterKm: 674, tier: 1, description: 'Circular nearside mare adjoining Mare Tranquillitatis.' },
  { id: 'feat:moon:mare-crisium', body: 'moon', name: 'Mare Crisium', kind: 'sea', lat: 17.0, lon: 59.1, diameterKm: 556, tier: 1, description: 'Isolated eastern basaltic basin clearly visible to the naked eye from Earth.' },
  { id: 'feat:moon:mare-orientale', body: 'moon', name: 'Mare Orientale', kind: 'basin', lat: -19.9, lon: -94.7, diameterKm: 930, tier: 1, description: 'Iconic multi-ring impact basin straddling the western limb.' },
  { id: 'feat:moon:spa-basin', body: 'moon', name: 'South Pole–Aitken Basin', kind: 'basin', lat: -53.0, lon: -169.0, diameterKm: 2500, tier: 1, description: 'Oldest and deepest impact basin on the Moon (~8 km deep), exposing lower crustal/mantle material.' },
  { id: 'feat:moon:clavius', body: 'moon', name: 'Clavius', kind: 'crater', lat: -58.6, lon: -14.7, diameterKm: 231, tier: 2, description: 'Ancient walled plain in the southern highlands containing an arc of smaller craters.' },
  { id: 'feat:moon:plato', body: 'moon', name: 'Plato', kind: 'crater', lat: 51.6, lon: -9.3, diameterKm: 101, tier: 2, description: 'Dark, lava-flooded crater on the northern rim of Mare Imbrium.' },
  { id: 'feat:moon:aristarchus', body: 'moon', name: 'Aristarchus', kind: 'crater', lat: 23.7, lon: -47.4, diameterKm: 40, tier: 2, description: 'Brightest large impact crater on the Moon, adjacent to Vallis Schröteri.' },
  { id: 'feat:moon:kepler', body: 'moon', name: 'Kepler', kind: 'crater', lat: 8.1, lon: -38.0, diameterKm: 31, tier: 2, description: 'Young ray crater in Oceanus Procellarum west of Copernicus.' },
  { id: 'feat:moon:apenninus', body: 'moon', name: 'Montes Apenninus', kind: 'mountain', lat: 19.9, lon: -0.0, diameterKm: 600, tier: 2, description: 'Rugged 5 km high mountain arc forming the southeast rim of Mare Imbrium.' },
  { id: 'feat:moon:shackleton', body: 'moon', name: 'Shackleton', kind: 'crater', lat: -89.67, lon: 129.8, diameterKm: 21, tier: 2, description: 'South-polar crater with permanently shadowed interior and near-constant sunlit rim peaks.' },
  { id: 'feat:moon:vallis-schroteri', body: 'moon', name: 'Vallis Schröteri', kind: 'canyon', lat: 26.2, lon: -50.8, diameterKm: 168, tier: 3, description: 'Largest sinuous volcanic rille on the Moon, cutting across the Aristarchus Plateau.' },
  { id: 'feat:moon:rupes-recta', body: 'moon', name: 'Rupes Recta', kind: 'tectonic', lat: -21.7, lon: -7.7, diameterKm: 110, tier: 3, description: 'Linear normal fault scarp in Mare Nubium, famous as the Straight Wall.' },
  { id: 'feat:moon:mons-huygens', body: 'moon', name: 'Mons Huygens', kind: 'mountain', lat: 19.9, lon: -2.9, diameterKm: 42, tier: 3, description: 'Tallest lunar mountain (~5.5 km above the adjacent mare floor) in Montes Apenninus.' },
  { id: 'feat:moon:tsiolkovskiy', body: 'moon', name: 'Tsiolkovskiy', kind: 'crater', lat: -20.4, lon: 129.0, diameterKm: 184, tier: 2, description: 'Prominent farside crater with a dark basaltic floor and bright central peak.' },

  // ── Mars ────────────────────────────────────────────────────────────────────
  { id: 'feat:mars:olympus-mons', body: 'mars', name: 'Olympus Mons', kind: 'volcano', lat: 18.65, lon: -133.8, diameterKm: 624, tier: 1, description: 'Largest volcano in the Solar System, rising ~21.9 km above the Martian datum.' },
  { id: 'feat:mars:valles-marineris', body: 'mars', name: 'Valles Marineris', kind: 'canyon', lat: -13.9, lon: -59.2, diameterKm: 3770, tier: 1, description: 'Tectonic canyon system over 4,000 km long and up to 7 km deep.' },
  { id: 'feat:mars:hellas', body: 'mars', name: 'Hellas Planitia', kind: 'basin', lat: -42.4, lon: 70.5, diameterKm: 2300, tier: 1, description: 'Giant southern impact basin containing the lowest elevations on Mars (~−7.2 km).' },
  { id: 'feat:mars:syrtis-major', body: 'mars', name: 'Syrtis Major', kind: 'plain', lat: 8.4, lon: 69.5, diameterKm: 1350, tier: 1, description: 'Dark basaltic low-relief shield volcano and classic telescopic albedo feature.' },
  { id: 'feat:mars:elysium-mons', body: 'mars', name: 'Elysium Mons', kind: 'volcano', lat: 25.0, lon: 147.2, diameterKm: 410, tier: 1, description: 'Major shield volcano rising ~12.6 km above the Elysium volcanic rise.' },
  { id: 'feat:mars:argyre', body: 'mars', name: 'Argyre Planitia', kind: 'basin', lat: -49.7, lon: -43.9, diameterKm: 893, tier: 1, description: 'Well-preserved southern impact basin ringed by rugged Charitum and Nereidum Montes.' },
  { id: 'feat:mars:planum-boreum', body: 'mars', name: 'Planum Boreum', kind: 'plain', lat: 87.3, lon: 15.0, diameterKm: 1100, tier: 1, description: 'North polar layered water-ice cap cut by spiral Chasma Boreale troughs.' },
  { id: 'feat:mars:planum-australe', body: 'mars', name: 'Planum Australe', kind: 'plain', lat: -83.9, lon: 160.0, diameterKm: 1450, tier: 1, description: 'South polar layered ice deposit capped by residual CO₂ ice.' },
  { id: 'feat:mars:ascraeus-mons', body: 'mars', name: 'Ascraeus Mons', kind: 'volcano', lat: 11.9, lon: -104.1, diameterKm: 456, tier: 2, description: 'Northernmost and tallest of the three Tharsis Montes (~18.2 km).' },
  { id: 'feat:mars:pavonis-mons', body: 'mars', name: 'Pavonis Mons', kind: 'volcano', lat: 1.5, lon: -112.9, diameterKm: 367, tier: 2, description: 'Central equatorial shield volcano of the Tharsis Montes chain.' },
  { id: 'feat:mars:arsia-mons', body: 'mars', name: 'Arsia Mons', kind: 'volcano', lat: -8.3, lon: -120.1, diameterKm: 470, tier: 2, description: 'Southernmost Tharsis volcano featuring a 110 km summit caldera.' },
  { id: 'feat:mars:alba-mons', body: 'mars', name: 'Alba Mons', kind: 'volcano', lat: 41.1, lon: -110.7, diameterKm: 1015, tier: 2, description: 'Broadest low-slope volcanic edifice on Mars, north of Tharsis.' },
  { id: 'feat:mars:gale', body: 'mars', name: 'Gale Crater', kind: 'crater', lat: -5.4, lon: 137.8, diameterKm: 154, tier: 2, description: 'Ancient lakebed crater with 5 km central layered mound Aeolis Mons (Mount Sharp); explored by Curiosity.' },
  { id: 'feat:mars:jezero', body: 'mars', name: 'Jezero Crater', kind: 'crater', lat: 18.4, lon: 77.6, diameterKm: 47.5, tier: 2, description: 'Paleolake crater preserving a braided river delta; landing site of Perseverance and Ingenuity.' },
  { id: 'feat:mars:utopia', body: 'mars', name: 'Utopia Planitia', kind: 'plain', lat: 46.7, lon: 117.5, diameterKm: 3560, tier: 2, description: 'Enormous northern lowland basin hosting Viking 2 and Zhurong.' },
  { id: 'feat:mars:chryse', body: 'mars', name: 'Chryse Planitia', kind: 'plain', lat: 28.4, lon: -39.7, diameterKm: 1542, tier: 2, description: 'Northern plain fed by giant outflow channels; site of Viking 1 and Pathfinder.' },
  { id: 'feat:mars:noctis-labyrinthus', body: 'mars', name: 'Noctis Labyrinthus', kind: 'canyon', lat: -6.4, lon: -101.2, diameterKm: 1190, tier: 3, description: 'Intersecting maze of deep graben canyons linking Tharsis to Valles Marineris.' },
  { id: 'feat:mars:candor-chasma', body: 'mars', name: 'Candor Chasma', kind: 'canyon', lat: -6.5, lon: -70.8, diameterKm: 811, tier: 3, description: 'Wide central trough of Valles Marineris containing layered sulfate deposits.' },
  { id: 'feat:mars:kasei-valles', body: 'mars', name: 'Kasei Valles', kind: 'canyon', lat: 24.6, lon: -65.0, diameterKm: 1580, tier: 3, description: 'One of the largest catastrophic outflow channel systems on Mars.' },

  // ── Mercury ─────────────────────────────────────────────────────────────────
  { id: 'feat:mercury:caloris', body: 'mercury', name: 'Caloris Planitia', kind: 'basin', lat: 31.5, lon: -170.2, diameterKm: 1550, tier: 1, description: 'Largest well-preserved impact basin on Mercury, flooded by smooth volcanic plains.' },
  { id: 'feat:mercury:rembrandt', body: 'mercury', name: 'Rembrandt', kind: 'basin', lat: -32.9, lon: 87.9, diameterKm: 716, tier: 1, description: 'Young southern peak-ring basin bisected by a 1,000 km lobate scarp.' },
  { id: 'feat:mercury:tolstoj', body: 'mercury', name: 'Tolstoj', kind: 'basin', lat: -16.2, lon: -164.6, diameterKm: 356, tier: 1, description: 'Ancient basin surrounded by low-reflectance material.' },
  { id: 'feat:mercury:beethoven', body: 'mercury', name: 'Beethoven', kind: 'basin', lat: -20.9, lon: -124.2, diameterKm: 630, tier: 1, description: 'Third-largest named impact basin on Mercury.' },
  { id: 'feat:mercury:rachmaninoff', body: 'mercury', name: 'Rachmaninoff', kind: 'basin', lat: 27.7, lon: 57.4, diameterKm: 306, tier: 2, description: 'Double-ring basin containing the lowest measured elevation on Mercury.' },
  { id: 'feat:mercury:kuiper', body: 'mercury', name: 'Kuiper', kind: 'crater', lat: -11.3, lon: -31.3, diameterKm: 62, tier: 2, description: 'Bright, young ray crater with the highest albedo on Mercury.' },
  { id: 'feat:mercury:discovery-rupes', body: 'mercury', name: 'Discovery Rupes', kind: 'tectonic', lat: -56.3, lon: -38.3, diameterKm: 650, tier: 2, description: '2 km tall thrust-fault scarp formed by Mercury’s global thermal contraction.' },
  { id: 'feat:mercury:enterprise-rupes', body: 'mercury', name: 'Enterprise Rupes', kind: 'tectonic', lat: -36.5, lon: 76.5, diameterKm: 820, tier: 2, description: 'Massive lobate scarp cutting directly across the Rembrandt basin.' },
  { id: 'feat:mercury:pantheon-fossae', body: 'mercury', name: 'Pantheon Fossae', kind: 'tectonic', lat: 30.2, lon: -162.8, diameterKm: 280, tier: 3, description: 'Radial system of extensional troughs ("The Spider") near the center of Caloris.' },

  // ── Venus ───────────────────────────────────────────────────────────────────
  { id: 'feat:venus:maxwell-montes', body: 'venus', name: 'Maxwell Montes', kind: 'mountain', lat: 65.2, lon: 3.3, diameterKm: 797, tier: 1, description: 'Highest mountain massif on Venus, rising ~11 km above mean planetary radius.' },
  { id: 'feat:venus:ishtar-terra', body: 'venus', name: 'Ishtar Terra', kind: 'plain', lat: 70.4, lon: 27.5, diameterKm: 5610, tier: 1, description: 'Northern highland continent containing Lakshmi Planum and Maxwell Montes.' },
  { id: 'feat:venus:aphrodite-terra', body: 'venus', name: 'Aphrodite Terra', kind: 'plain', lat: -5.8, lon: 104.8, diameterKm: 10000, tier: 1, description: 'Equatorial highland continent stretching nearly 10,000 km across Venus.' },
  { id: 'feat:venus:atla-regio', body: 'venus', name: 'Atla Regio', kind: 'volcano', lat: 9.2, lon: -159.9, diameterKm: 3200, tier: 1, description: 'Volcanic rise hosting Maat Mons and Ozza Mons, showing evidence of recent volcanism.' },
  { id: 'feat:venus:beta-regio', body: 'venus', name: 'Beta Regio', kind: 'volcano', lat: 25.3, lon: -77.2, diameterKm: 2869, tier: 1, description: 'Domed volcanic rise bisected by Devana Chasma rift.' },
  { id: 'feat:venus:maat-mons', body: 'venus', name: 'Maat Mons', kind: 'volcano', lat: 0.5, lon: -165.4, diameterKm: 395, tier: 2, description: 'Tallest volcano on Venus (~8 km), with Magellan radar evidence of active vent changes.' },
  { id: 'feat:venus:mead', body: 'venus', name: 'Mead Crater', kind: 'crater', lat: 12.5, lon: 57.2, diameterKm: 270, tier: 2, description: 'Largest impact crater on Venus, a multi-ring basin with a radar-bright floor.' },
  { id: 'feat:venus:diana-chasma', body: 'venus', name: 'Diana Chasma', kind: 'canyon', lat: -14.8, lon: 154.8, diameterKm: 938, tier: 2, description: 'Deep tectonic rift canyon containing the lowest point on Venus (~−2.9 km).' },

  // ── Galilean Moons ──────────────────────────────────────────────────────────
  { id: 'feat:io:loki-patera', body: 'io', name: 'Loki Patera', kind: 'volcano', lat: 13.0, lon: 51.2, diameterKm: 227, tier: 1, description: 'Most powerful persistent volcanic depression in the Solar System, a 200 km lava lake.' },
  { id: 'feat:io:pele', body: 'io', name: 'Pele', kind: 'volcano', lat: -18.7, lon: 104.7, diameterKm: 30, tier: 1, description: 'Active volcanic center surrounded by a 1,200 km red sulfur ring deposit.' },
  { id: 'feat:io:prometheus', body: 'io', name: 'Prometheus', kind: 'volcano', lat: -1.5, lon: -153.9, diameterKm: 28, tier: 1, description: 'Continuously erupting volcanic plume active since Voyager 1 in 1979.' },
  { id: 'feat:io:tvashtar', body: 'io', name: 'Tvashtar Paterae', kind: 'volcano', lat: 62.8, lon: -123.5, diameterKm: 306, tier: 1, description: 'Chain of northern volcanic calderas producing 330 km high umbrella plumes.' },
  { id: 'feat:io:boosaule', body: 'io', name: 'Boösaule Montes', kind: 'mountain', lat: -3.7, lon: 90.9, diameterKm: 546, tier: 2, description: 'Tallest non-volcanic tectonic mountain on Io (~17.5 km relief).' },

  { id: 'feat:europa:conamara', body: 'europa', name: 'Conamara Chaos', kind: 'tectonic', lat: 9.7, lon: 87.3, diameterKm: 144, tier: 1, description: 'Disrupted ice-raft chaos terrain suggesting subsurface liquid water upwelling.' },
  { id: 'feat:europa:pwyll', body: 'europa', name: 'Pwyll', kind: 'crater', lat: -25.2, lon: 88.6, diameterKm: 45, tier: 1, description: 'Young impact crater with bright water-ice rays extending over 1,000 km.' },
  { id: 'feat:europa:tyre', body: 'europa', name: 'Tyre', kind: 'basin', lat: 33.6, lon: -146.6, diameterKm: 149, tier: 1, description: 'Concentric multi-ring impact structure probing Europa’s thin icy shell.' },
  { id: 'feat:europa:thera', body: 'europa', name: 'Thera Macula', kind: 'albedo', lat: -46.7, lon: 178.8, diameterKm: 95, tier: 2, description: 'Reddish-brown chaos terrain overlying a likely shallow subsurface brine lake.' },

  { id: 'feat:ganymede:galileo-regio', body: 'ganymede', name: 'Galileo Regio', kind: 'albedo', lat: 47.0, lon: -129.6, diameterKm: 4439, tier: 1, description: 'Vast dark, heavily cratered ancient icy terrain scored by concentric furrows.' },
  { id: 'feat:ganymede:uruk-sulcus', body: 'ganymede', name: 'Uruk Sulcus', kind: 'tectonic', lat: 0.8, lon: -160.3, diameterKm: 2200, tier: 1, description: 'Bright grooved tectonic band separating Galileo and Marius Regiones.' },
  { id: 'feat:ganymede:gilgamesh', body: 'ganymede', name: 'Gilgamesh', kind: 'basin', lat: -62.8, lon: -125.0, diameterKm: 590, tier: 1, description: 'Large multi-ring impact basin in Ganymede’s southern hemisphere.' },
  { id: 'feat:ganymede:osiris', body: 'ganymede', name: 'Osiris', kind: 'crater', lat: -38.1, lon: -166.3, diameterKm: 107, tier: 2, description: 'Bright ray crater excavating clean water ice from beneath darker surface regolith.' },

  { id: 'feat:callisto:valhalla', body: 'callisto', name: 'Valhalla', kind: 'basin', lat: 14.7, lon: -56.0, diameterKm: 3800, tier: 1, description: 'Largest multi-ring impact basin in the Solar System, ringed by concentric fault scarps.' },
  { id: 'feat:callisto:asgard', body: 'callisto', name: 'Asgard', kind: 'basin', lat: 32.2, lon: -139.9, diameterKm: 1600, tier: 1, description: 'Second-largest multi-ring impact structure on Callisto.' },
  { id: 'feat:callisto:adlinda', body: 'callisto', name: 'Adlinda', kind: 'basin', lat: -48.5, lon: -35.6, diameterKm: 840, tier: 2, description: 'Southern multi-ring basin partially overprinted by younger bright crater Lofn.' },
  { id: 'feat:callisto:gipul', body: 'callisto', name: 'Gipul Catena', kind: 'crater', lat: 68.5, lon: -54.2, diameterKm: 641, tier: 2, description: 'Linear chain of impact craters carved by a tidally disrupted comet.' },

  // ── Saturnian Moons ─────────────────────────────────────────────────────────
  { id: 'feat:titan:kraken-mare', body: 'titan', name: 'Kraken Mare', kind: 'sea', lat: 68.0, lon: 50.0, diameterKm: 1170, tier: 1, description: 'Largest hydrocarbon sea on Titan (~400,000 km², deeper than 300 m in places).' },
  { id: 'feat:titan:ligeia-mare', body: 'titan', name: 'Ligeia Mare', kind: 'sea', lat: 79.0, lon: 112.0, diameterKm: 500, tier: 1, description: 'Second-largest methane-ethane sea near Titan’s north pole.' },
  { id: 'feat:titan:punga-mare', body: 'titan', name: 'Punga Mare', kind: 'sea', lat: 85.1, lon: 20.3, diameterKm: 380, tier: 1, description: 'Northernmost hydrocarbon sea close to Titan’s north pole.' },
  { id: 'feat:titan:xanadu', body: 'titan', name: 'Xanadu', kind: 'albedo', lat: -15.0, lon: -100.0, diameterKm: 3400, tier: 1, description: 'Continent-sized radar-bright highland region carved by dendritic hydrocarbon rivers.' },
  { id: 'feat:titan:shangri-la', body: 'titan', name: 'Shangri-La', kind: 'plain', lat: -10.0, lon: -165.0, diameterKm: 3000, tier: 1, description: 'Equatorial organic dune sea where the Huygens probe landed in 2005.' },
  { id: 'feat:titan:ontario-lacus', body: 'titan', name: 'Ontario Lacus', kind: 'sea', lat: -72.0, lon: 177.0, diameterKm: 235, tier: 2, description: 'Largest hydrocarbon lake in Titan’s southern hemisphere.' },
  { id: 'feat:titan:menrva', body: 'titan', name: 'Menrva', kind: 'crater', lat: 20.1, lon: -87.2, diameterKm: 425, tier: 2, description: 'Largest recognized impact basin on Titan.' },

  { id: 'feat:enceladus:damascus', body: 'enceladus', name: 'Damascus Sulcus', kind: 'tectonic', lat: -81.3, lon: 74.0, diameterKm: 125, tier: 1, description: 'Active south-polar Tiger Stripe fracture venting water-ice plumes into Saturn’s E ring.' },
  { id: 'feat:enceladus:baghdad', body: 'enceladus', name: 'Baghdad Sulcus', kind: 'tectonic', lat: -86.9, lon: 129.0, diameterKm: 175, tier: 1, description: 'Warmest and longest Tiger Stripe fissure crossing Enceladus’s south polar terrain.' },
  { id: 'feat:enceladus:samarkand', body: 'enceladus', name: 'Samarkand Sulci', kind: 'tectonic', lat: 30.5, lon: 33.2, diameterKm: 383, tier: 2, description: 'Prominent north-south tectonic groove belt in the trailing hemisphere.' },

  { id: 'feat:mimas:herschel', body: 'mimas', name: 'Herschel', kind: 'crater', lat: -1.4, lon: -111.8, diameterKm: 139, tier: 1, description: 'Giant crater spanning one-third of Mimas’s diameter, with a 6 km central peak.' },
  { id: 'feat:tethys:odysseus', body: 'tethys', name: 'Odysseus', kind: 'basin', lat: 32.8, lon: -128.9, diameterKm: 445, tier: 1, description: 'Enormous shallow impact basin covering ~40% of Tethys’s diameter.' },
  { id: 'feat:tethys:ithaca', body: 'tethys', name: 'Ithaca Chasma', kind: 'canyon', lat: -14.0, lon: -6.1, diameterKm: 1219, tier: 1, description: '100 km wide tectonic trough wrapping three-quarters of the way around Tethys.' },
  { id: 'feat:iapetus:cassini-regio', body: 'iapetus', name: 'Cassini Regio', kind: 'albedo', lat: -28.1, lon: -92.6, diameterKm: 3359, tier: 1, description: 'Coal-dark leading hemisphere coated by infalling Phoebe-ring dust and thermal lag.' },
  { id: 'feat:rhea:tirawa', body: 'rhea', name: 'Tirawa', kind: 'basin', lat: 34.2, lon: -151.7, diameterKm: 360, tier: 1, description: 'Largest well-defined impact basin on Rhea.' },
  { id: 'feat:dione:eurotas', body: 'dione', name: 'Eurotas Chasmata', kind: 'canyon', lat: 4.9, lon: 58.6, diameterKm: 1000, tier: 1, description: 'Bright ice-cliff tectonic fracture network ("wispy terrain") on Dione’s trailing side.' },

  // ── Dwarf Worlds & Outer Moons ──────────────────────────────────────────────
  { id: 'feat:ceres:occator', body: 'ceres', name: 'Occator', kind: 'crater', lat: 19.8, lon: -120.7, diameterKm: 92, tier: 1, description: 'Impact crater famous for its bright sodium-carbonate brine deposits (Cerealia Facula).' },
  { id: 'feat:ceres:ahuna-mons', body: 'ceres', name: 'Ahuna Mons', kind: 'volcano', lat: -10.5, lon: -43.8, diameterKm: 20, tier: 1, description: 'Solitary 4 km tall cryovolcanic dome extruded onto Ceres’s cratered surface.' },
  { id: 'feat:vesta:rheasilvia', body: 'vesta', name: 'Rheasilvia', kind: 'basin', lat: -71.9, lon: 86.3, diameterKm: 505, tier: 1, description: 'South-polar impact basin spanning 95% of Vesta’s diameter with a 22 km central peak.' },

  { id: 'feat:pluto:sputnik-planitia', body: 'pluto', name: 'Sputnik Planitia', kind: 'plain', lat: 25.0, lon: 175.0, diameterKm: 1492, tier: 1, description: 'Convecting nitrogen-ice glacier basin forming the bright left lobe of Tombaugh Regio.' },
  { id: 'feat:pluto:cthulhu', body: 'pluto', name: 'Cthulhu Macula', kind: 'albedo', lat: -5.0, lon: 90.0, diameterKm: 2990, tier: 1, description: 'Dark red tholin-coated equatorial band stretching 3,000 km west of Sputnik Planitia.' },
  { id: 'feat:pluto:tenzing', body: 'pluto', name: 'Tenzing Montes', kind: 'mountain', lat: -16.4, lon: 177.1, diameterKm: 280, tier: 2, description: 'Jagged water-ice mountain range rising up to 6 km along Sputnik Planitia’s southwest edge.' },
  { id: 'feat:pluto:wright-mons', body: 'pluto', name: 'Wright Mons', kind: 'volcano', lat: -21.4, lon: 173.4, diameterKm: 150, tier: 2, description: '4 km high candidate cryovolcano with a deep central depression.' },
  { id: 'feat:charon:mordor', body: 'charon', name: 'Mordor Macula', kind: 'albedo', lat: 75.0, lon: 0.0, diameterKm: 475, tier: 1, description: 'Reddish north-polar cap formed from methane escaped from Pluto and photolyzed into tholins.' },
  { id: 'feat:charon:serenity', body: 'charon', name: 'Serenity Chasma', kind: 'canyon', lat: 14.0, lon: 30.0, diameterKm: 600, tier: 1, description: 'Part of Charon’s global 1,000 km equatorial canyon belt, up to 7 km deep.' },

  { id: 'feat:miranda:verona-rupes', body: 'miranda', name: 'Verona Rupes', kind: 'tectonic', lat: -18.3, lon: -12.2, diameterKm: 116, tier: 1, description: 'Tallest known cliff in the Solar System (~20 km vertical drop).' },
  { id: 'feat:titania:messina', body: 'titania', name: 'Messina Chasmata', kind: 'canyon', lat: -33.3, lon: -25.0, diameterKm: 1492, tier: 1, description: 'Massive graben canyon system spanning nearly 1,500 km across Titania.' },
  { id: 'feat:triton:bubembe', body: 'triton', name: 'Bubembe Regio', kind: 'plain', lat: 18.0, lon: -25.0, diameterKm: 2000, tier: 1, description: 'Dimpled "cantaloupe terrain" unique to Triton, shaped by diapiric ice overturn.' },
  { id: 'feat:triton:leviathan', body: 'triton', name: 'Leviathan Patera', kind: 'volcano', lat: 17.0, lon: 28.5, diameterKm: 81, tier: 2, description: 'Large cryovolcanic caldera feeding smooth icy plains in Cipango Planum.' },
]

const FEATURES_BY_BODY = new Map<BodyId, SurfaceFeature[]>()
for (const f of PLANETARY_FEATURES) {
  let list = FEATURES_BY_BODY.get(f.body)
  if (!list) {
    list = []
    FEATURES_BY_BODY.set(f.body, list)
  }
  list.push(f)
}

export function featuresForBody(body: BodyId): readonly SurfaceFeature[] {
  return FEATURES_BY_BODY.get(body) ?? []
}

export function searchPlanetaryFeatures(query: string, limit = 8): SurfaceFeature[] {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const exact: SurfaceFeature[] = []
  const prefix: SurfaceFeature[] = []
  const substr: SurfaceFeature[] = []
  for (const f of PLANETARY_FEATURES) {
    const lower = f.name.toLowerCase()
    const hay = `${lower} ${f.body} ${SURFACE_FEATURE_KIND_META[f.kind].label.toLowerCase()}`
    if (lower === q) exact.push(f)
    else if (lower.startsWith(q)) prefix.push(f)
    else if (hay.includes(q)) substr.push(f)
  }
  return [...exact, ...prefix, ...substr].slice(0, limit)
}
