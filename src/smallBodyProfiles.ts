import type { BodyId } from './bodyRegistry.ts'

export type SmallBodyMeshProfile = {
  id: BodyId
  /** Compact binary glTF filename under public/models/. */
  modelFile: string
  /** Mean volumetric radius (km) corresponding to 1.0 local mesh unit. */
  referenceRadiusKm: number
  /** Outer bounding vertex radius in local mesh units (for conservative fallback clearance). */
  maxRadiusUnits: number
  /** Physical visible reflectance color (sRGB hex) calibrated to geometric albedo / spectral class. */
  baseColor: string
  /** Optional equirectangular/UV albedo map under public/textures/ (e.g. Phobos SRC mosaic). */
  albedoTexture?: string
  /** Measured geometric albedo p_V. */
  albedo: number
  /** Optional documented visibility lift (0..1) for very dark carbonaceous/TNO surfaces (p_V < 0.09). */
  visibilityLift?: number
  /** Triplanar regolith/boulder shading detail strength (0..1). */
  detailStrength: number
  /** True when the shape comes from resolved spacecraft imaging/altimetry vs radar/AO. */
  observationClass: 'spacecraft' | 'ao-radar'
  /** Attribution metadata for the info card. */
  shapeSource: { url: string; label: string; credit: string }
  shapeDescription: string
}

/** Curated observed irregular 3D shape models (spacecraft, VLT/SPHERE AO, and radar). */
export const smallBodyProfiles: Partial<Record<BodyId, SmallBodyMeshProfile>> = {
  phobos: {
    id: 'phobos', modelFile: 'phobos.glb', referenceRadiusKm: 11.108, maxRadiusUnits: 1.253,
    baseColor: '#8f8277', albedoTexture: 'phobos-albedo.webp', albedo: 0.071, visibilityLift: 0.20,
    detailStrength: 0.65, observationClass: 'spacecraft',
    shapeSource: { url: 'https://naif.jpl.nasa.gov/pub/naif/MEX/kernels/dsk/', label: 'Mars Express HRSC/DLR stereo shape & SRC mosaic', credit: 'ESA / DLR / FU Berlin / USGS · Mars Express' },
    shapeDescription: 'Observed Mars Express DLR stereo shape model (26.1 × 23.4 × 19.5 km) mapped with the Mars Express SRC 16 ppd global monochrome mosaic calibrated to Phobos’s dark dusty-brown reflectance. Fine meter-scale regolith shading is procedural.',
  },
  deimos: {
    id: 'deimos', modelFile: 'deimos.glb', referenceRadiusKm: 6.2245, maxRadiusUnits: 1.387,
    baseColor: '#6f665d', albedo: 0.068, visibilityLift: 0.20,
    detailStrength: 0.60, observationClass: 'spacecraft',
    shapeSource: { url: 'https://naif.jpl.nasa.gov/pub/naif/MEX/kernels/dsk/', label: 'Viking / Mars Express Thomas shape model', credit: 'NASA / ESA / NAIF · Viking & Mars Express' },
    shapeDescription: 'Observed Thomas global shape model (15.8 × 12.7 × 11.0 km, smoothly subdivided) with dusty carbonaceous-gray reflectance. Fine regolith shading is procedural.',
  },
  amalthea: {
    id: 'amalthea', modelFile: 'amalthea.glb', referenceRadiusKm: 83.5, maxRadiusUnits: 1.758,
    baseColor: '#9e5440', albedo: 0.09, visibilityLift: 0.16,
    detailStrength: 0.72, observationClass: 'spacecraft',
    shapeSource: { url: 'https://pds-smallbodies.astro.umd.edu/', label: 'Galileo / Voyager Stooke PDS shape model', credit: 'NASA / JPL / P. Stooke · PDS Small Bodies Node' },
    shapeDescription: 'Observed Galileo & Voyager global shape model (268 × 160 × 140 km) calibrated to Amalthea’s dark rusty-red sulfur-dusted reflectance (p_V ≈ 0.09) with curvature cavity shading. Fine regolith detail is procedural.',
  },
  thebe: {
    id: 'thebe', modelFile: 'thebe.glb', referenceRadiusKm: 45.5, maxRadiusUnits: 1.240,
    baseColor: '#866659', albedo: 0.047, visibilityLift: 0.22,
    detailStrength: 0.68, observationClass: 'spacecraft',
    shapeSource: { url: 'https://pds-smallbodies.astro.umd.edu/', label: 'Galileo Stooke PDS V2.0 shape model', credit: 'NASA / JPL / P. Stooke · PDS Small Bodies Node' },
    shapeDescription: 'Observed Galileo global shape model (105 × 94 × 79 km, smoothly subdivided) calibrated to Thebe’s dark reddish-gray reflectance (p_V ≈ 0.047) with gentle visibility lift. Fine surface detail is procedural.',
  },
  janus: {
    id: 'janus', modelFile: 'janus.glb', referenceRadiusKm: 88.9819, maxRadiusUnits: 1.201,
    baseColor: '#c7c5c0', albedo: 0.71,
    detailStrength: 0.66, observationClass: 'spacecraft',
    shapeSource: { url: 'https://doi.org/10.26033/ewy3-jy61', label: 'Cassini ISS Thomas et al. Saturn Small Moon Shape Model', credit: 'NASA / JPL / SSI / P. Thomas · Cassini PDS' },
    shapeDescription: 'Observed Cassini ISS global 26.8k-facet shape model (207 × 190 × 153 km) with bright water-ice reflectance (p_V ≈ 0.71) and curvature cavity shading. Fine icy-regolith detail is procedural.',
  },
  epimetheus: {
    id: 'epimetheus', modelFile: 'epimetheus.glb', referenceRadiusKm: 58.587, maxRadiusUnits: 1.287,
    baseColor: '#c2c0bb', albedo: 0.73,
    detailStrength: 0.66, observationClass: 'spacecraft',
    shapeSource: { url: 'https://doi.org/10.26033/ewy3-jy61', label: 'Cassini ISS Thomas et al. Saturn Small Moon Shape Model', credit: 'NASA / JPL / SSI / P. Thomas · Cassini PDS' },
    shapeDescription: 'Observed Cassini ISS global 27.8k-facet shape model (146 × 113 × 108 km) with bright water-ice reflectance (p_V ≈ 0.73) and cavity shading. Fine icy-regolith detail is procedural.',
  },
  hyperion: {
    id: 'hyperion', modelFile: 'hyperion.glb', referenceRadiusKm: 136.2528, maxRadiusUnits: 1.355,
    baseColor: '#b5a998', albedo: 0.30,
    detailStrength: 0.86, observationClass: 'spacecraft',
    shapeSource: { url: 'https://doi.org/10.26033/ewy3-jy61', label: 'Cassini ISS Thomas et al. Saturn Small Moon Shape Model', credit: 'NASA / JPL / SSI / P. Thomas · Cassini PDS' },
    shapeDescription: 'Observed Cassini ISS 29.3k-facet global shape model (341 × 267 × 253 km) with porous dusty-ice reflectance (p_V ≈ 0.30) and enhanced cavity shading in its deep sponge-like craters. Rotation is illustrative (Hyperion tumbles chaotically).',
  },
  phoebe: {
    id: 'phoebe', modelFile: 'phoebe.glb', referenceRadiusKm: 106.5638, maxRadiusUnits: 1.146,
    baseColor: '#8d8f93', albedoTexture: 'phoebe-albedo.webp', albedo: 0.081, visibilityLift: 0.22,
    detailStrength: 0.70, observationClass: 'spacecraft',
    shapeSource: { url: 'https://pds-rings.seti.org/holdings/volumes/COISS_3xxx/COISS_3001/', label: 'Cassini ISS Gaskell shape model & COISS_3001 global mosaic', credit: 'NASA / JPL / SSI / R. Gaskell / T. Roatsch · Cassini PDS' },
    shapeDescription: 'Observed Cassini ISS 49k-facet global shape model (228 × 226 × 209 km) mapped with the Cassini ISS COISS_3001 8 ppd global mosaic calibrated to Phoebe’s dark charcoal-ice surface (p_V ≈ 0.081) with bright icy crater walls and gentle visibility lift.',
  },
  proteus: {
    id: 'proteus', modelFile: 'proteus.glb', referenceRadiusKm: 210.0, maxRadiusUnits: 1.152,
    baseColor: '#6f6d6c', albedo: 0.096, visibilityLift: 0.18,
    detailStrength: 0.72, observationClass: 'spacecraft',
    shapeSource: { url: 'https://pds-smallbodies.astro.umd.edu/', label: 'Voyager 2 Stooke PDS V2.0 shape model', credit: 'NASA / JPL / P. Stooke · Voyager 2 PDS' },
    shapeDescription: 'Observed Voyager 2 30.2k-facet global shape model (455 × 427 × 415 km) capturing Proteus’s faceted boxy silhouette and Pharos crater, with dark neutral carbonaceous-ice reflectance (p_V ≈ 0.096) and gentle visibility lift.',
  },
  eros: {
    id: 'eros', modelFile: 'eros.glb', referenceRadiusKm: 8.4266, maxRadiusUnits: 2.092,
    baseColor: '#a69682', albedo: 0.25,
    detailStrength: 0.72, observationClass: 'spacecraft',
    shapeSource: { url: 'https://naif.jpl.nasa.gov/pub/naif/generic_kernels/dsk/asteroids/eros/', label: 'NEAR Shoemaker MSI/NLR 64q shape model', credit: 'NASA / JHUAPL / NAIF · NEAR Shoemaker' },
    shapeDescription: 'Observed NEAR Shoemaker global 49k-facet shape model (32.7 × 16.9 × 12.0 km) with S-type stony visible reflectance (p_V ≈ 0.25) and curvature ambient occlusion. Fine regolith shading is procedural.',
  },
  itokawa: {
    id: 'itokawa', modelFile: 'itokawa.glb', referenceRadiusKm: 0.1619, maxRadiusUnits: 1.927,
    baseColor: '#afa18d', albedo: 0.27,
    detailStrength: 0.80, observationClass: 'spacecraft',
    shapeSource: { url: 'https://data.darts.isas.jaxa.jp/pub/pds3/hay-a-amica-5-itokawashape-v1.0/', label: 'Hayabusa AMICA Gaskell 64q shape model', credit: 'JAXA / DARTS / R. Gaskell · Hayabusa' },
    shapeDescription: 'Observed Hayabusa Gaskell 49k-facet rubble-pile shape model (560 × 310 × 240 m) with S-type stony reflectance (p_V ≈ 0.27) and cavity shading. Fine boulder/regolith shading is procedural.',
  },
  bennu: {
    id: 'bennu', modelFile: 'bennu.glb', referenceRadiusKm: 0.2446, maxRadiusUnits: 1.183,
    baseColor: '#484c52', albedo: 0.044, visibilityLift: 0.26,
    detailStrength: 0.85, observationClass: 'spacecraft',
    shapeSource: { url: 'https://naif.jpl.nasa.gov/pub/naif/ORX/kernels/dsk/', label: 'OSIRIS-REx OLA laser-altimetry v21 shape model', credit: 'NASA / Univ. of Arizona / CSA / NAIF · OSIRIS-REx' },
    shapeDescription: 'Observed OSIRIS-REx OLA 49k-facet laser-altimetry shape model (570 × 540 × 500 m) with ultra-dark B-type carbonaceous reflectance (p_V ≈ 0.044) and gentle visibility lift. Fine boulder shading is procedural.',
  },
  ryugu: {
    id: 'ryugu', modelFile: 'ryugu.glb', referenceRadiusKm: 0.4482, maxRadiusUnits: 1.172,
    baseColor: '#494745', albedo: 0.045, visibilityLift: 0.26,
    detailStrength: 0.85, observationClass: 'spacecraft',
    shapeSource: { url: 'https://data.darts.isas.jaxa.jp/pub/hayabusa2/paper/Watanabe_2019/', label: 'Hayabusa2 ONC-T SfM 49k shape model', credit: 'JAXA / Univ. of Tokyo / DARTS · Hayabusa2' },
    shapeDescription: 'Observed Hayabusa2 49k-facet Structure-from-Motion shape model (1.02 × 1.02 × 0.96 km) with dark Cg-type carbonaceous reflectance (p_V ≈ 0.045) and gentle visibility lift. Fine boulder shading is procedural.',
  },
  didymos: {
    id: 'didymos', modelFile: 'didymos.glb', referenceRadiusKm: 0.3648, maxRadiusUnits: 1.231,
    baseColor: '#999287', albedo: 0.15,
    detailStrength: 0.78, observationClass: 'spacecraft',
    shapeSource: { url: 'https://pds-smallbodies.astro.umd.edu/holdings/pds4-dart_shapemodel:data_derived_didymos_model_v003-v1.0/', label: 'DART DRACO/LICIACube SPC v003 shape model', credit: 'NASA / JHUAPL / ASI / UMD PDS SBN · DART' },
    shapeDescription: 'Observed DART mission 49k-facet SPC shape model (820 × 800 × 600 m) with S-type stony reflectance (p_V ≈ 0.15). Fine regolith shading is procedural.',
  },
  dimorphos: {
    id: 'dimorphos', modelFile: 'dimorphos.glb', referenceRadiusKm: 0.0749, maxRadiusUnits: 1.236,
    baseColor: '#918b81', albedo: 0.15,
    detailStrength: 0.85, observationClass: 'spacecraft',
    shapeSource: { url: 'https://pds-smallbodies.astro.umd.edu/holdings/pds4-dart_shapemodel:data_derived_dimorphos_model_v004-v1.0/', label: 'DART DRACO pre-impact SPC v004 shape model', credit: 'NASA / JHUAPL / UMD PDS SBN · DART' },
    shapeDescription: 'Observed DART pre-impact 49k-facet SPC shape model (180 × 170 × 110 m) orbiting Didymos on its post-impact 11.37 h mutual orbit. Fine boulder shading is procedural.',
  },
  lutetia: {
    id: 'lutetia', modelFile: 'lutetia.glb', referenceRadiusKm: 49.1961, maxRadiusUnits: 1.314,
    baseColor: '#928f87', albedo: 0.19,
    detailStrength: 0.70, observationClass: 'spacecraft',
    shapeSource: { url: 'https://pds-smallbodies.astro.umd.edu/holdings/ro-a-osinac_osiwac-5-lutetia-shape-v1.0/', label: 'Rosetta OSIRIS 48k shape model', credit: 'ESA / MPS / LAM / UMD PDS SBN · Rosetta' },
    shapeDescription: 'Observed Rosetta OSIRIS 48k-facet shape model (112 × 121 × 85 km) with neutral M/C-type visible reflectance (p_V ≈ 0.19). Fine regolith shading is procedural.',
  },
  steins: {
    id: 'steins', modelFile: 'steins.glb', referenceRadiusKm: 2.6309, maxRadiusUnits: 1.377,
    baseColor: '#bfb7ab', albedo: 0.40,
    detailStrength: 0.65, observationClass: 'spacecraft',
    shapeSource: { url: 'https://pds-smallbodies.astro.umd.edu/holdings/ro-a-osinac_osiwac-5-steins-shape-v1.0/', label: 'Rosetta OSIRIS shape model', credit: 'ESA / MPS / LAM / UMD PDS SBN · Rosetta' },
    shapeDescription: 'Observed Rosetta OSIRIS 20k-facet shape model (6.8 × 5.6 × 4.2 km) with bright E-type enstatite visible reflectance (p_V ≈ 0.40). Fine regolith shading is procedural.',
  },
  arrokoth: {
    id: 'arrokoth', modelFile: 'arrokoth.glb', referenceRadiusKm: 9.948, maxRadiusUnits: 1.959,
    baseColor: '#8d4838', albedo: 0.06, visibilityLift: 0.22,
    detailStrength: 0.60, observationClass: 'spacecraft',
    shapeSource: { url: 'https://pds-smallbodies.astro.umd.edu/holdings/pds4-nh_derived:arrokoth_shapemodel_porter2024-v1.0/', label: 'New Horizons Porter et al. (2024) shape model', credit: 'NASA / JHUAPL / SwRI / UMD PDS SBN · New Horizons' },
    shapeDescription: 'Observed New Horizons 41k-facet contact-binary shape model (34.6 × 19.8 × 13.8 km) with ultra-red Kuiper Belt tholin reflectance (p_V ≈ 0.06) and gentle visibility lift. Fine surface shading is procedural.',
  },
  apophis: {
    id: 'apophis', modelFile: 'apophis.glb', referenceRadiusKm: 0.1677, maxRadiusUnits: 1.312,
    baseColor: '#a69884', albedo: 0.30,
    detailStrength: 0.78, observationClass: 'ao-radar',
    shapeSource: { url: 'https://naif.jpl.nasa.gov/pub/naif/ORX/kernels/dsk/', label: 'Brozović et al. Goldstone/Arecibo radar shape model', credit: 'NASA / JPL-Caltech / NAIF · OSIRIS-APEX' },
    shapeDescription: 'Radar-derived bilobed shape model (410 × 350 × 320 m, smoothly subdivided) with Sq-type stony visible reflectance (p_V ≈ 0.30). Surface micro-detail is procedural.',
  },
  pallas: {
    id: 'pallas', modelFile: 'pallas.glb', referenceRadiusKm: 256.1512, maxRadiusUnits: 1.127,
    baseColor: '#838b98', albedo: 0.155,
    detailStrength: 0.72, observationClass: 'ao-radar',
    shapeSource: { url: 'https://astro.troja.mff.cuni.cz/projects/damit/asteroid_models/view/4395', label: 'VLT/SPHERE Marsset et al. (2020) AO shape model', credit: 'ESO / VLT-SPHERE / DAMIT' },
    shapeDescription: 'Adaptive-optics VLT/SPHERE shape model (559 × 522 × 432 km, smoothly subdivided) with bluish B-type visible reflectance (p_V ≈ 0.155). Surface crater/regolith micro-detail is procedural.',
  },
  juno: {
    id: 'juno', modelFile: 'juno.glb', referenceRadiusKm: 123.6642, maxRadiusUnits: 1.248,
    baseColor: '#ab9c86', albedo: 0.214,
    detailStrength: 0.72, observationClass: 'ao-radar',
    shapeSource: { url: 'https://astro.troja.mff.cuni.cz/projects/damit/asteroid_models/view/786', label: 'Viikinkoski et al. nonconvex AO/lightcurve shape model', credit: 'DAMIT / Adaptive Optics' },
    shapeDescription: 'Nonconvex adaptive-optics and occultation shape model (271 × 266 × 218 km, smoothly subdivided) with S-type stony visible reflectance (p_V ≈ 0.214). Surface micro-detail is procedural.',
  },
  hygiea: {
    id: 'hygiea', modelFile: 'hygiea.glb', referenceRadiusKm: 216.6778, maxRadiusUnits: 1.059,
    baseColor: '#5c5a57', albedo: 0.072, visibilityLift: 0.18,
    detailStrength: 0.68, observationClass: 'ao-radar',
    shapeSource: { url: 'https://astro.troja.mff.cuni.cz/projects/damit/asteroid_models/view/4392', label: 'VLT/SPHERE Vernazza et al. (2020) AO shape model', credit: 'ESO / VLT-SPHERE / DAMIT' },
    shapeDescription: 'Adaptive-optics VLT/SPHERE shape model (427 × 452 × 426 km, smoothly subdivided) with dark C-type carbonaceous reflectance (p_V ≈ 0.072) and gentle visibility lift. Surface micro-detail is procedural.',
  },
  psyche: {
    id: 'psyche', modelFile: 'psyche.glb', referenceRadiusKm: 111.513, maxRadiusUnits: 1.304,
    baseColor: '#969291', albedo: 0.16,
    detailStrength: 0.72, observationClass: 'ao-radar',
    shapeSource: { url: 'https://astro.troja.mff.cuni.cz/projects/damit/asteroid_models/view/1806', label: 'VLT/SPHERE Viikinkoski et al. (2018) AO shape model', credit: 'ESO / VLT-SPHERE / DAMIT' },
    shapeDescription: 'Adaptive-optics VLT/SPHERE shape model (286 × 242 × 166 km, smoothly subdivided) with M-type metallic-silicate visible reflectance (p_V ≈ 0.16). Surface micro-detail is procedural.',
  },
  kleopatra: {
    id: 'kleopatra', modelFile: 'kleopatra.glb', referenceRadiusKm: 61.9669, maxRadiusUnits: 2.264,
    baseColor: '#958f8b', albedo: 0.14,
    detailStrength: 0.75, observationClass: 'ao-radar',
    shapeSource: { url: 'https://astro.troja.mff.cuni.cz/projects/damit/asteroid_models/view/1826', label: 'VLT/SPHERE Marchis et al. (2021) dog-bone shape model', credit: 'ESO / VLT-SPHERE / DAMIT' },
    shapeDescription: 'Adaptive-optics VLT/SPHERE dog-bone shape model (267 × 99 × 77 km, smoothly subdivided) with M-type metallic reflectance (p_V ≈ 0.14). Surface micro-detail is procedural.',
  },
  churyumov: {
    id: 'churyumov', modelFile: 'churyumov.glb', referenceRadiusKm: 1.6427, maxRadiusUnits: 1.606,
    baseColor: '#484644', albedo: 0.06, visibilityLift: 0.28,
    detailStrength: 0.85, observationClass: 'spacecraft',
    shapeSource: { url: 'https://naif.jpl.nasa.gov/pub/naif/ROSETTA/kernels/dsk/', label: 'Rosetta OSIRIS SHAP4S/LAM bilobed shape model', credit: 'ESA / Rosetta / OSIRIS / LAM / NAIF' },
    shapeDescription: 'Observed Rosetta OSIRIS 24k-facet bilobed nucleus model (5.0 × 3.7 × 3.0 km) with ultra-dark organic-dust reflectance (p_V ≈ 0.06) and gentle visibility lift. Fine surface shading is procedural.',
  },
  tempel1: {
    id: 'tempel1', modelFile: 'tempel1.glb', referenceRadiusKm: 2.8326, maxRadiusUnits: 1.403,
    baseColor: '#4a4847', albedo: 0.04, visibilityLift: 0.26,
    detailStrength: 0.80, observationClass: 'spacecraft',
    shapeSource: { url: 'https://pds-smallbodies.astro.umd.edu/holdings/dif-c-hriv_its_mri-5-tempel1-shape-v2.0/', label: 'Deep Impact / Stardust-NExT shape model', credit: 'NASA / JPL / UMD PDS SBN · Deep Impact & Stardust-NExT' },
    shapeDescription: 'Observed Deep Impact & Stardust-NExT 32k-facet nucleus model (6.8 × 5.7 × 5.0 km) with dark comet-crust reflectance (p_V ≈ 0.04) and gentle visibility lift. Fine surface shading is procedural.',
  },
  hartley2: {
    id: 'hartley2', modelFile: 'hartley2.glb', referenceRadiusKm: 0.5782, maxRadiusUnits: 2.182,
    baseColor: '#4c4a49', albedo: 0.045, visibilityLift: 0.26,
    detailStrength: 0.82, observationClass: 'spacecraft',
    shapeSource: { url: 'https://pds-smallbodies.astro.umd.edu/holdings/dif-c-hriv_mri-5-hartley2-shape-v1.0/', label: 'EPOXI bilobed shape model', credit: 'NASA / JPL / UMD PDS SBN · EPOXI' },
    shapeDescription: 'Observed EPOXI 32k-facet bilobed peanut nucleus model (2.34 × 0.94 × 0.80 km) with dark comet-crust reflectance (p_V ≈ 0.045) and gentle visibility lift. Fine surface shading is procedural.',
  },
  wild2: {
    id: 'wild2', modelFile: 'wild2.glb', referenceRadiusKm: 1.9016, maxRadiusUnits: 1.451,
    baseColor: '#4c4a48', albedo: 0.059, visibilityLift: 0.26,
    detailStrength: 0.82, observationClass: 'spacecraft',
    shapeSource: { url: 'https://pds-smallbodies.astro.umd.edu/holdings/sdu-c-navcam-5-wild2-shape-model-v2.1/', label: 'Stardust NAVCAM shape model', credit: 'NASA / JPL / UMD PDS SBN · Stardust' },
    shapeDescription: 'Observed Stardust 17.5k-facet nucleus model (5.4 × 4.3 × 2.7 km) with dark organic-dust reflectance (p_V ≈ 0.059) and gentle visibility lift. Fine surface shading is procedural.',
  },
  borrelly: {
    id: 'borrelly', modelFile: 'borrelly.glb', referenceRadiusKm: 2.4, maxRadiusUnits: 2.523,
    baseColor: '#444241', albedo: 0.03, visibilityLift: 0.28,
    detailStrength: 0.82, observationClass: 'ao-radar',
    shapeSource: { url: 'https://ssd.jpl.nasa.gov/tools/sbdb_lookup.html#/?sstr=19P', label: 'Deep Space 1-constrained illustrative bowling-pin nucleus', credit: 'NASA / JPL SBDB orbit · illustrative procedural nucleus' },
    shapeDescription: 'Observed JPL SBDB orbit with an illustrative elongated dark bilobed nucleus matching Deep Space 1 dimensions (~8 × 4 km, p_V ≈ 0.03).',
  },
  halley: {
    id: 'halley', modelFile: 'halley.glb', referenceRadiusKm: 5.5, maxRadiusUnits: 1.897,
    baseColor: '#454342', albedo: 0.04, visibilityLift: 0.26,
    detailStrength: 0.82, observationClass: 'ao-radar',
    shapeSource: { url: 'https://ssd.jpl.nasa.gov/tools/sbdb_lookup.html#/?sstr=1P', label: 'Giotto/Vega-constrained illustrative bilobed nucleus', credit: 'NASA / JPL SBDB orbit · illustrative procedural nucleus' },
    shapeDescription: 'Observed JPL SBDB orbit (e = 0.968) with an illustrative dark bilobed nucleus matching Giotto/Vega dimensions (~15 × 8 × 8 km, p_V ≈ 0.04).',
  },
  encke: {
    id: 'encke', modelFile: 'encke.glb', referenceRadiusKm: 2.4, maxRadiusUnits: 1.382,
    baseColor: '#4a4847', albedo: 0.047, visibilityLift: 0.26,
    detailStrength: 0.80, observationClass: 'ao-radar',
    shapeSource: { url: 'https://ssd.jpl.nasa.gov/tools/sbdb_lookup.html#/?sstr=2P', label: 'Illustrative irregular comet nucleus', credit: 'NASA / JPL SBDB orbit · illustrative procedural nucleus' },
    shapeDescription: 'Observed JPL SBDB 3.3-year orbit with an illustrative dark irregular comet nucleus (~4.8 km diameter, p_V ≈ 0.047).',
  },
  sw1: {
    id: 'sw1', modelFile: 'sw1.glb', referenceRadiusKm: 32.0, maxRadiusUnits: 1.207,
    baseColor: '#565250', albedo: 0.046, visibilityLift: 0.24,
    detailStrength: 0.72, observationClass: 'ao-radar',
    shapeSource: { url: 'https://ssd.jpl.nasa.gov/tools/sbdb_lookup.html#/?sstr=29P', label: 'Illustrative giant Centaur comet nucleus', credit: 'NASA / JPL SBDB orbit · illustrative procedural nucleus' },
    shapeDescription: 'Observed JPL SBDB orbit (~6 AU) with an illustrative dark irregular icy Centaur nucleus (~64 km diameter, p_V ≈ 0.046).',
  },
  oumuamua: {
    id: 'oumuamua', modelFile: 'oumuamua.glb', referenceRadiusKm: 0.115, maxRadiusUnits: 3.014,
    baseColor: '#8d5747', albedo: 0.10, visibilityLift: 0.22,
    detailStrength: 0.76, observationClass: 'ao-radar',
    shapeSource: { url: 'https://ssd.jpl.nasa.gov/tools/sbdb_lookup.html#/?sstr=1I', label: 'Hyperbolic interstellar trajectory · illustrative elongated shape', credit: 'NASA / JPL SBDB orbit · illustrative procedural shape' },
    shapeDescription: 'Observed hyperbolic interstellar trajectory (e = 1.201, q = 0.256 AU) with an illustrative ~6:1 elongated reddish tumbling body consistent with 2017 lightcurve photometry. Observed inactive (no coma or tail).',
  },
  borisov: {
    id: 'borisov', modelFile: 'borisov.glb', referenceRadiusKm: 0.45, maxRadiusUnits: 1.779,
    baseColor: '#534f4c', albedo: 0.05, visibilityLift: 0.26,
    detailStrength: 0.80, observationClass: 'ao-radar',
    shapeSource: { url: 'https://ssd.jpl.nasa.gov/tools/sbdb_lookup.html#/?sstr=2I', label: 'Hyperbolic interstellar comet · illustrative nucleus', credit: 'NASA / JPL SBDB orbit · illustrative procedural nucleus' },
    shapeDescription: 'Observed hyperbolic interstellar trajectory (e = 3.356, q = 2.007 AU) with an illustrative dark icy comet nucleus (~0.9 km diameter).',
  },
  atlas3i: {
    id: 'atlas3i', modelFile: 'atlas3i.glb', referenceRadiusKm: 0.898, maxRadiusUnits: 1.713,
    baseColor: '#524e4d', albedo: 0.05, visibilityLift: 0.26,
    detailStrength: 0.80, observationClass: 'ao-radar',
    shapeSource: { url: 'https://ssd.jpl.nasa.gov/tools/sbdb_lookup.html#/?sstr=3I', label: 'Hyperbolic interstellar comet · illustrative nucleus', credit: 'NASA / JPL SBDB orbit · illustrative procedural nucleus' },
    shapeDescription: 'Observed hyperbolic interstellar trajectory (e = 6.123, retrograde i = 175.2°, Oct 2025 perihelion at 1.35 AU) with an illustrative dark icy comet nucleus.',
  },
}

export function isSmallBodyMesh(id: BodyId): boolean {
  return Object.hasOwn(smallBodyProfiles, id)
}

export function smallBodyProfile(id: BodyId): SmallBodyMeshProfile | undefined {
  return smallBodyProfiles[id]
}
