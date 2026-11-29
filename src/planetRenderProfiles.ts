import type { BodyId } from './ephemeris'
import { MARS_DETAIL_PROFILE, MOON_DETAIL_PROFILE, MERCURY_DETAIL_PROFILE, VENUS_DETAIL_PROFILE, MIMAS_DETAIL_PROFILE, ENCELADUS_DETAIL_PROFILE, TETHYS_DETAIL_PROFILE, DIONE_DETAIL_PROFILE, RHEA_DETAIL_PROFILE, TITAN_DETAIL_PROFILE, IAPETUS_DETAIL_PROFILE, MIRANDA_DETAIL_PROFILE, ARIEL_DETAIL_PROFILE, UMBRIEL_DETAIL_PROFILE, TITANIA_DETAIL_PROFILE, OBERON_DETAIL_PROFILE, TRITON_DETAIL_PROFILE, CERES_DETAIL_PROFILE, VESTA_DETAIL_PROFILE, PLUTO_DETAIL_PROFILE, CHARON_DETAIL_PROFILE, IO_DETAIL_PROFILE, EUROPA_DETAIL_PROFILE, GANYMEDE_DETAIL_PROFILE, CALLISTO_DETAIL_PROFILE, type SurfaceDetailProfile } from './planetSurfaceMaterial.ts'
import type { LiquidSurfaceProfile } from './liquidSurfaceMaterial.ts'

export type SolidSurfaceProfile = {
  id: BodyId
  detail: SurfaceDetailProfile
  /** Preserve the accepted Mars color sampler while sharing material ownership. */
  cubeColorSampling: boolean
  originalColorWidth: number
  compactColorWidth?: number
  fallbackColor?: { file: string; message: string }
  noDataColor?: readonly [number, number, number]
  generatedDetail: boolean
  colorDescription: string
  colorSource: { url: string; label: string; credit: string }
  /** Reference figure in body-local X, north Y, west Z order. */
  referenceAxesMeters?: readonly [number, number, number]
  terrainDescription?: string
  liquid?: LiquidSurfaceProfile
}

export const planetRenderProfiles = {
  titan: {
    id: 'titan', generatedDetail: true, originalColorWidth: 4096,
    detail: TITAN_DETAIL_PROFILE, cubeColorSampling: true,
    liquid: { color: [0.018, 0.023, 0.030], roughness: 0.14, waveStrength: 0.014 },
    fallbackColor: { file: 'titan-color-reference.png', message: 'Compact color unavailable · showing inferred Titan ground reference' },
    colorSource: { url: 'https://astrogeology.usgs.gov/search/map/titan_cassini_iss_global_mosaic_4005m', label: 'Cassini ISS 938 nm geography with inferred neutral-light ground color', credit: 'NASA / JPL-Caltech / SSI / USGS; inferred ground albedo' },
    colorDescription: 'Ground beneath the haze: inferred neutral-light icy highlands, dark organic dunes and dark hydrocarbon seas from Cassini ISS 938 nm geography, not measured global visible RGB. Orange illumination is modeled separately in the atmosphere. Corlies et al. (2017) radar measurements support 8.67% of terrain; gaps use interpolation and conservative reconstructed landforms.',
    terrainDescription: 'Corlies (2017) measured tracks (8.67%) and interpolated/reconstructed global terrain',
  },
  callisto: {
    id: 'callisto', generatedDetail: true, originalColorWidth: 4096,
    detail: CALLISTO_DETAIL_PROFILE, cubeColorSampling: true,
    fallbackColor: { file: 'callisto-color-reference.png', message: 'Compact color unavailable · showing reconstructed Callisto reference' },
    colorSource: { url: 'https://astrogeology.usgs.gov/search/map/callisto_galileo_voyager_global_mosaic_1km', label: 'Voyager/Galileo-informed visible color reconstruction', credit: 'NASA / USGS; reconstructed visible RGB' },
    colorDescription: 'Voyager/Galileo monochrome geography with Galileo PIA03456-anchored brownish-gray non-ice lag and bright icy impact scars. Global terrain is reconstructed from IAU/USGS named basins, craters and catenae without a global measured DEM. Fine surface detail is generated.',
    terrainDescription: 'IAU/USGS nomenclature-constrained global terrain · no measured global DEM',
  },
  ganymede: {
    id: 'ganymede', generatedDetail: true, originalColorWidth: 4096,
    detail: GANYMEDE_DETAIL_PROFILE, cubeColorSampling: true,
    fallbackColor: { file: 'ganymede-color-reference.png', message: 'Compact color unavailable · showing reconstructed Ganymede reference' },
    colorSource: { url: 'https://astrogeology.usgs.gov/search/map/ganymede_voyager_galileo_ssi_color_global_mosaic_1_4km', label: 'Voyager/Galileo-informed visible color reconstruction', credit: 'NASA / USGS; reconstructed visible RGB' },
    colorDescription: 'Voyager/Galileo monochrome geography and visible green/violet cues with Galileo-anchored visible color; polar chroma is inferred. Global terrain is geologically constrained by USGS SIM 3237 without a global measured DEM. Fine surface detail is generated.',
    terrainDescription: 'SIM 3237 geologically constrained global terrain · no measured global DEM',
  },
  europa: {
    id: 'europa', generatedDetail: true, originalColorWidth: 4096,
    detail: EUROPA_DETAIL_PROFILE, cubeColorSampling: true,
    referenceAxesMeters: [1562600, 1559500, 1560300],
    fallbackColor: { file: 'europa-color-reference.png', message: 'Compact color unavailable · showing reconstructed Europa reference' },
    colorSource: { url: 'https://doi.org/10.3133/sim3513', label: 'Voyager/Galileo-informed visible ice reconstruction', credit: 'NASA / USGS; inferred visible color' },
    colorDescription: 'Observed image geography with inferred visible ice and non-ice colors. Five regional stereo sites retain local relief; the global surface and ridge heights are reconstructed. Fine ice detail is generated.',
    terrainDescription: 'Regional stereo relief and reconstructed global ice terrain',
  },
  io: {
    id: 'io', generatedDetail: true, originalColorWidth: 4096,
    detail: IO_DETAIL_PROFILE, cubeColorSampling: true,
    referenceAxesMeters: [1829700, 1815800, 1819200],
    fallbackColor: { file: 'io-color-reference.png', message: 'Compact color unavailable · showing reconstructed Io reference' },
    colorSource: { url: 'https://astrogeology.usgs.gov/search/map/io_galileo_ssi_global_color_merge_mosaic_1km', label: 'Galileo-informed visible color reconstruction', credit: 'NASA / JPL / USGS; reconstructed visible RGB' },
    colorDescription: 'Visible-color approximation from Galileo bands; polar colors are inferred. Stereo terrain is completed with reconstructed volcanic plains. Nearby rock detail is illustrative.',
    terrainDescription: 'Stereo relief and reconstructed gaps · 1 km source grid',
  },
  mimas: {
    id: 'mimas', generatedDetail: true, originalColorWidth: 4096,
    detail: MIMAS_DETAIL_PROFILE, cubeColorSampling: true,
    referenceAxesMeters: [207800, 190600, 196700],
    fallbackColor: { file: 'mimas-color-reference.png', message: 'Compact color unavailable · showing reconstructed Mimas ice reference' },
    colorSource: { url: 'https://science.nasa.gov/photojournal/color-maps-of-mimas-2014/', label: 'Cassini-informed visible ice reconstruction', credit: 'NASA / JPL-Caltech / SSI / DLR / USGS; reconstructed visible color' },
    colorDescription: 'Cassini DLR monochrome geography with restrained PIA18437-informed visible ice color, not calibrated global RGB. Terrain restores the NAIF triaxial figure and IAU/USGS named features (including Herschel) without a public global numeric DEM. Fine ice detail is generated.',
    terrainDescription: 'NAIF triaxial figure & IAU/USGS nomenclature-constrained terrain · no public global DEM',
  },
  enceladus: {
    id: 'enceladus', generatedDetail: true, originalColorWidth: 4096,
    detail: ENCELADUS_DETAIL_PROFILE, cubeColorSampling: true,
    referenceAxesMeters: [256200, 248600, 251400],
    fallbackColor: { file: 'enceladus-color-reference.png', message: 'Compact color unavailable · showing reconstructed ice reference' },
    colorSource: { url: 'https://science.nasa.gov/photojournal/color-maps-of-enceladus-2014/', label: 'Cassini-informed visible ice reconstruction', credit: 'NASA / JPL-Caltech / SSI / LPI; reconstructed visible color' },
    colorDescription: 'Cassini geography with inferred subtle visible ice color, not calibrated global RGB. Measured Schenk/McKinnon relief includes the reference ellipsoid; missing coverage is reconstructed. Fine ice detail is generated.',
  },
  tethys: {
    id: 'tethys', generatedDetail: true, originalColorWidth: 4096,
    detail: TETHYS_DETAIL_PROFILE, cubeColorSampling: true,
    referenceAxesMeters: [538400, 526300, 528300],
    fallbackColor: { file: 'tethys-color-reference.png', message: 'Compact color unavailable · showing reconstructed Tethys ice reference' },
    colorSource: { url: 'https://science.nasa.gov/photojournal/color-maps-of-tethys-2014/', label: 'Cassini-informed visible ice reconstruction', credit: 'NASA / JPL-Caltech / SSI / USGS; reconstructed visible color' },
    colorDescription: 'Cassini monochrome geography with restrained PIA18439-informed visible ice color, not calibrated global RGB. Terrain restores the NAIF triaxial figure and IAU/USGS named features (Odysseus, Ithaca Chasma) without a public global numeric DEM. Fine ice detail is generated.',
    terrainDescription: 'NAIF triaxial figure & IAU/USGS nomenclature-constrained terrain · no public global DEM',
  },
  dione: {
    id: 'dione', generatedDetail: true, originalColorWidth: 4096,
    detail: DIONE_DETAIL_PROFILE, cubeColorSampling: true,
    referenceAxesMeters: [563400, 559600, 561300],
    fallbackColor: { file: 'dione-color-reference.png', message: 'Compact color unavailable · showing reconstructed Dione reference' },
    colorSource: { url: 'https://science.nasa.gov/photojournal/color-maps-of-dione-2014/', label: 'Cassini-informed visible ice reconstruction', credit: 'NASA / JPL-Caltech / SSI / USGS; reconstructed visible color' },
    colorDescription: 'Cassini/Voyager monochrome geography with restrained PIA18434-informed visible reflectance, not calibrated global RGB. Terrain restores the NAIF triaxial figure and IAU/USGS named chasmata, fossae and craters without a public global numeric DEM. Fine ice detail is generated.',
    terrainDescription: 'NAIF triaxial figure & IAU/USGS nomenclature-constrained terrain · no public global DEM',
  },
  rhea: {
    id: 'rhea', generatedDetail: true, originalColorWidth: 4096,
    detail: RHEA_DETAIL_PROFILE, cubeColorSampling: true,
    referenceAxesMeters: [765000, 762400, 763100],
    fallbackColor: { file: 'rhea-color-reference.png', message: 'Compact color unavailable · showing reconstructed Rhea reference' },
    colorSource: { url: 'https://science.nasa.gov/photojournal/color-maps-of-rhea-2014/', label: 'Cassini-informed visible ice reconstruction', credit: 'NASA / JPL-Caltech / SSI / USGS; reconstructed visible color' },
    colorDescription: 'Cassini/Voyager monochrome geography with restrained PIA18438-informed visible reflectance, not calibrated global RGB. Terrain restores the NAIF triaxial figure and IAU/USGS named craters, basins and chasmata without a public global numeric DEM. Fine ice detail is generated.',
    terrainDescription: 'NAIF triaxial figure & IAU/USGS nomenclature-constrained terrain · no public global DEM',
  },
  iapetus: {
    id: 'iapetus', generatedDetail: true, originalColorWidth: 4096,
    detail: IAPETUS_DETAIL_PROFILE, cubeColorSampling: true,
    referenceAxesMeters: [745700, 712100, 745700],
    fallbackColor: { file: 'iapetus-color-reference.png', message: 'Compact color unavailable · showing reconstructed Iapetus reference' },
    colorSource: { url: 'https://science.nasa.gov/photojournal/color-maps-of-iapetus-2014/', label: 'Cassini-informed two-tone reflectance reconstruction', credit: 'NASA / JPL-Caltech / SSI / USGS; reconstructed visible color' },
    colorDescription: 'Cassini/Voyager monochrome detail combined with PIA18436 global albedo dichotomy (dark carbonaceous Cassini Regio vs. bright icy Roncevaux/Saragossa Terra), not calibrated global RGB. Gentle visibility lift keeps dark-side landforms legible. Terrain restores the NAIF oblate figure, equatorial ridge and named basins without a public global numeric DEM.',
    terrainDescription: 'NAIF oblate figure, equatorial ridge & IAU/USGS nomenclature-constrained terrain · no public global DEM',
  },
  moon: {
    id: 'moon', generatedDetail: true, originalColorWidth: 8192, detail: MOON_DETAIL_PROFILE, cubeColorSampling: false,
    colorSource: { url: 'https://svs.gsfc.nasa.gov/4720/', label: 'CGI Moon Kit color map', credit: 'NASA SVS / LRO' },
    colorDescription: 'Continuous NASA LROC-derived color; polar gaps use lower-resolution albedo.',
  },
  mercury: {
    id: 'mercury', generatedDetail: true, originalColorWidth: 2048,
    detail: MERCURY_DETAIL_PROFILE,
    cubeColorSampling: true,
    colorSource: { url: 'https://pds.nasa.gov/ds-view/pds/viewDataset.jsp?dsid=MESS-H-MDIS-5-RDR-MDR-V1.0', label: 'MESSENGER MDIS visible reflectance', credit: 'NASA / JHUAPL / Carnegie / ACT' },
    colorDescription: 'Approximate visible color from measured 630/560/480 nm reflectance; polar gaps are neutral gray; south-polar fill uses coarser images.',
  },
  venus: {
    id: 'venus', generatedDetail: true, originalColorWidth: 4096,
    detail: VENUS_DETAIL_PROFILE, cubeColorSampling: true,
    noDataColor: [0.0953074666, 0.0908417112, 0.0843762115],
    fallbackColor: { file: 'venus-color-reference.png', message: 'Compact color unavailable · showing inferred basalt reference' },
    colorSource: { url: 'https://ntrs.nasa.gov/citations/19870039592', label: 'Venera-informed basalt color model', credit: 'Pieters et al. (1986) / NASA NTRS; illustrative material' },
    colorDescription: 'Ground beneath the clouds: inferred basalt, not measured global visible color. Relief is measured Magellan topography; nearby rock detail is generated. Atmospheric illumination is modeled separately.',
  },
  mars: {
    id: 'mars', generatedDetail: true, originalColorWidth: 1440, detail: MARS_DETAIL_PROFILE, cubeColorSampling: true,
    colorSource: { url: 'https://astrogeology.usgs.gov/search/map/mars_year_24_28_moc_wa_red_and_blue_2023', label: 'MGS MOC-WA red/blue reflectance', credit: 'USGS / NASA / SwRI · Robbins (2023)' },
    colorDescription: 'MOC-WA seasonal mean: measured red/blue reflectance, estimated green.',
  },
  ceres: {
    id: 'ceres', generatedDetail: true, originalColorWidth: 4096,
    detail: CERES_DETAIL_PROFILE, cubeColorSampling: true,
    referenceAxesMeters: [487300, 446000, 487300],
    fallbackColor: { file: 'ceres-color-reference.png', message: 'Compact color unavailable · showing Dawn Ceres reference' },
    colorSource: { url: 'https://astrogeology.usgs.gov/search/map/ceres_dawn_fc_dlr_global_20ppd_oct2015', label: 'Dawn FC global clear-filter visible reflectance', credit: 'NASA / JPL-Caltech / UCLA / MPS / DLR / IDA · Dawn' },
    colorDescription: 'Dawn Framing Camera global reflectance calibrated to Ceres’s dark carbonaceous surface (~0.09) and Occator’s bright carbonate salt faculae, with gentle visibility lift. Elevation is 100% measured Dawn HAMO 60 ppd stereo DTM including oblate figure. Fine surface detail is generated.',
    terrainDescription: 'Measured Dawn HAMO global stereo DTM (100% coverage · 140 m source grid)',
  },
  vesta: {
    id: 'vesta', generatedDetail: true, originalColorWidth: 4096,
    detail: VESTA_DETAIL_PROFILE, cubeColorSampling: true,
    referenceAxesMeters: [289000, 229000, 280000],
    fallbackColor: { file: 'vesta-color-reference.png', message: 'Compact color unavailable · showing Dawn Vesta reference' },
    colorSource: { url: 'https://astrogeology.usgs.gov/search/map/vesta_dawn_fc_hamo_mosaic_global_74ppd', label: 'Dawn FC HAMO global basaltic reflectance', credit: 'NASA / JPL-Caltech / UCLA / MPS / DLR / IDA · Dawn' },
    colorDescription: 'Dawn Framing Camera 74 ppd global mosaic calibrated to Vesta’s basaltic visible reflectance. Elevation is 100% measured Dawn HAMO 48 ppd stereo DTM including Vesta’s full triaxial shape and the 505 km Rheasilvia south-polar basin. Fine surface detail is generated.',
    terrainDescription: 'Measured Dawn HAMO global stereo DTM (100% coverage · 100 m source grid)',
  },
  pluto: {
    id: 'pluto', generatedDetail: true, originalColorWidth: 4096,
    detail: PLUTO_DETAIL_PROFILE, cubeColorSampling: true,
    fallbackColor: { file: 'pluto-color-reference.png', message: 'Compact color unavailable · showing New Horizons Pluto reference' },
    colorSource: { url: 'https://science.nasa.gov/photojournal/pluto-color-map/', label: 'New Horizons MVIC global color & 300 m mosaic', credit: 'NASA / JHUAPL / SwRI / USGS · New Horizons' },
    colorDescription: 'New Horizons MVIC PIA11707 global visible color fused with the 300 m LORRI/MVIC mosaic across the observed 68% of Pluto; southern-winter polar darkness uses smooth extrapolated frost fill. Measured stereo DEM covers ~46% (encounter hemisphere); unobserved far-side/polar terrain is smoothly completed. Fine detail is generated.',
    terrainDescription: 'New Horizons 300 m stereo DEM (~46% measured) & smoothly completed unobserved gaps',
  },
  charon: {
    id: 'charon', generatedDetail: true, originalColorWidth: 4096,
    detail: CHARON_DETAIL_PROFILE, cubeColorSampling: true,
    fallbackColor: { file: 'charon-color-reference.png', message: 'Compact color unavailable · showing New Horizons Charon reference' },
    colorSource: { url: 'https://astrogeology.usgs.gov/search/map/charon_new_horizons_global_mosaic_300m', label: 'New Horizons 300 m mosaic with MVIC-informed polar tholin color', credit: 'NASA / JHUAPL / SwRI / USGS · New Horizons' },
    colorDescription: 'New Horizons 300 m LORRI mosaic with cool-gray water ice and reconstructed reddish-brown Mordor Macula north polar tholin cap across the observed 66%; southern-winter darkness uses smooth neutral fill. Measured stereo DEM covers ~46% (encounter hemisphere); unobserved gaps are smoothly completed. Fine detail is generated.',
    terrainDescription: 'New Horizons 300 m stereo DEM (~46% measured) & smoothly completed unobserved gaps',
  },
  miranda: {
    id: 'miranda', generatedDetail: true, originalColorWidth: 2048, compactColorWidth: 2048,
    detail: MIRANDA_DETAIL_PROFILE, cubeColorSampling: true,
    referenceAxesMeters: [240400, 232900, 234200],
    fallbackColor: { file: 'miranda-color-reference.png', message: 'Compact color unavailable · showing Voyager 2 Miranda reference' },
    colorSource: { url: 'https://photojournal.jpl.nasa.gov/catalog/PIA00044', label: 'Voyager 2 southern-hemisphere mosaic with extrapolated north', credit: 'NASA / JPL-Caltech / USGS · Voyager 2' },
    colorDescription: 'Voyager 2 imaged ~41% of Miranda (southern hemisphere during the 1986 solstice); the unobserved northern hemisphere is smoothly extrapolated from border reflectance. Elevation restores NAIF triaxial axes and IAU named coronae and Verona Rupes (no public global DEM). Fine detail is generated.',
    terrainDescription: 'NAIF triaxial figure & IAU Verona Rupes / coronae-constrained relief (no public global DEM)',
  },
  ariel: {
    id: 'ariel', generatedDetail: true, originalColorWidth: 2048, compactColorWidth: 2048,
    detail: ARIEL_DETAIL_PROFILE, cubeColorSampling: true,
    referenceAxesMeters: [581100, 577700, 577900],
    fallbackColor: { file: 'ariel-color-reference.png', message: 'Compact color unavailable · showing Voyager 2 Ariel reference' },
    colorSource: { url: 'https://photojournal.jpl.nasa.gov/catalog/PIA00041', label: 'Voyager 2 southern-hemisphere mosaic with extrapolated north', credit: 'NASA / JPL-Caltech / USGS · Voyager 2' },
    colorDescription: 'Voyager 2 imaged ~38% of Ariel (southern hemisphere during the 1986 solstice); the unobserved northern hemisphere is smoothly extrapolated from border reflectance. Elevation restores NAIF triaxial axes and IAU named chasmata and craters (no public global DEM). Fine detail is generated.',
    terrainDescription: 'NAIF triaxial figure & IAU chasmata-constrained relief (no public global DEM)',
  },
  umbriel: {
    id: 'umbriel', generatedDetail: true, originalColorWidth: 2048, compactColorWidth: 2048,
    detail: UMBRIEL_DETAIL_PROFILE, cubeColorSampling: true,
    fallbackColor: { file: 'umbriel-color-reference.png', message: 'Compact color unavailable · showing Voyager 2 Umbriel reference' },
    colorSource: { url: 'https://photojournal.jpl.nasa.gov/catalog/PIA00040', label: 'Voyager 2 southern-hemisphere mosaic with extrapolated north', credit: 'NASA / JPL-Caltech / USGS · Voyager 2' },
    colorDescription: 'Voyager 2 imaged ~40% of Umbriel (southern hemisphere), preserving Wunda’s bright floor ring against dark slate-gray terrain with gentle visibility lift; the unobserved northern hemisphere is smoothly extrapolated. Elevation stamps IAU named craters plus seeded cratered plains (no public global DEM).',
    terrainDescription: 'IAU crater-constrained relief & seeded ancient plains (no public global DEM)',
  },
  titania: {
    id: 'titania', generatedDetail: true, originalColorWidth: 2048, compactColorWidth: 2048,
    detail: TITANIA_DETAIL_PROFILE, cubeColorSampling: true,
    fallbackColor: { file: 'titania-color-reference.png', message: 'Compact color unavailable · showing Voyager 2 Titania reference' },
    colorSource: { url: 'https://photojournal.jpl.nasa.gov/catalog/PIA00039', label: 'Voyager 2 southern-hemisphere mosaic with extrapolated north', credit: 'NASA / JPL-Caltech / USGS · Voyager 2' },
    colorDescription: 'Voyager 2 imaged ~37% of Titania (southern hemisphere during the 1986 solstice); the unobserved northern hemisphere is smoothly extrapolated. Elevation stamps IAU Messina Chasmata, Rousillon Rupes, and named basins like Gertrude (no public global DEM). Fine detail is generated.',
    terrainDescription: 'IAU Messina Chasmata & basin-constrained relief (no public global DEM)',
  },
  oberon: {
    id: 'oberon', generatedDetail: true, originalColorWidth: 2048, compactColorWidth: 2048,
    detail: OBERON_DETAIL_PROFILE, cubeColorSampling: true,
    fallbackColor: { file: 'oberon-color-reference.png', message: 'Compact color unavailable · showing Voyager 2 Oberon reference' },
    colorSource: { url: 'https://photojournal.jpl.nasa.gov/catalog/PIA00034', label: 'Voyager 2 southern-hemisphere mosaic with extrapolated north', credit: 'NASA / JPL-Caltech / USGS · Voyager 2' },
    colorDescription: 'Voyager 2 imaged ~38% of Oberon (southern hemisphere), preserving dark-floored basins like Hamlet and subtle reddish-gray icy tint; the unobserved northern hemisphere is smoothly extrapolated. Elevation stamps IAU Mommur Chasma and named craters (no public global DEM). Fine detail is generated.',
    terrainDescription: 'IAU Mommur Chasma & crater-constrained relief (no public global DEM)',
  },
  triton: {
    id: 'triton', generatedDetail: true, originalColorWidth: 4096,
    detail: TRITON_DETAIL_PROFILE, cubeColorSampling: true,
    fallbackColor: { file: 'triton-color-reference.png', message: 'Compact color unavailable · showing Voyager 2 Triton reference' },
    colorSource: { url: 'https://astrogeology.usgs.gov/search/map/triton_voyager2_global_color_mosaic_600m', label: 'Voyager 2 600 m color mosaic with extrapolated north', credit: 'NASA / JPL-Caltech / USGS · Voyager 2' },
    colorDescription: 'USGS Voyager 2 600 m color mosaic (~61% observed across southern cap and encounter latitudes) with restrained visible-reflectance balance from Voyager’s orange/green/violet filters; unobserved northern winter latitudes are smoothly extrapolated. Elevation models low-relief cantaloupe terrain and IAU named landforms (no public global DEM).',
    terrainDescription: 'IAU nomenclature & cantaloupe-terrain constrained relief (no public global DEM)',
  },
} as const satisfies Partial<Record<BodyId, SolidSurfaceProfile>>

export type SolidSurfaceBody = keyof typeof planetRenderProfiles
export const solidSurfaceBodies = Object.keys(planetRenderProfiles) as SolidSurfaceBody[]
export function isSolidSurfaceBody(id: BodyId): id is SolidSurfaceBody {
  return Object.hasOwn(planetRenderProfiles, id)
}
