import { julianDate, type BodyId } from './ephemeris.ts'

// JPL NAIF pck00011.tpc (IAU 2015 recommendations, except Earth/Moon).
// RA and Dec are the rotation pole in J2000 equatorial coordinates; W is
// the eastward prime-meridian angle. T is centuries, d is days from J2000.
// https://naif.jpl.nasa.gov/pub/naif/generic_kernels/pck/pck00011.tpc
const models: Partial<Record<BodyId, { ra: [number, number]; dec: [number, number]; w: [number, number] }>> = {
  sun: { ra: [286.13, 0], dec: [63.87, 0], w: [84.176, 14.18440] },
  mercury: { ra: [281.0103, -.0328], dec: [61.4155, -.0049], w: [329.5988, 6.1385108] },
  venus: { ra: [272.76, 0], dec: [67.16, 0], w: [160.20, -1.4813688] },
  moon: { ra: [269.9949, .0031], dec: [66.5392, .0130], w: [38.3213, 13.17635815] },
  mars: { ra: [317.269202, -.10927547], dec: [54.432516, -.05827105], w: [176.049863, 350.891982443297] },
  phobos: { ra: [317.68, -.108], dec: [52.90, -.061], w: [35.06, 1128.8445850] },
  deimos: { ra: [316.65, -.108], dec: [53.52, -.061], w: [79.41, 285.1618970] },
  jupiter: { ra: [268.056595, -.006499], dec: [64.495303, .002413], w: [284.95, 870.536] },
  amalthea: { ra: [268.05, -.009], dec: [64.49, .003], w: [231.67, 722.6314560] },
  thebe: { ra: [268.05, -.009], dec: [64.49, .003], w: [8.56, 533.700] },
  europa: { ra: [268.08, -.009], dec: [64.51, .003], w: [36.022, 101.3747235] },
  ganymede: { ra: [268.20, -.009], dec: [64.57, .003], w: [44.064, 50.3176081] },
  callisto: { ra: [268.72, -.009], dec: [64.83, .003], w: [259.51, 21.5710715] },
  io: { ra: [268.05, -.009], dec: [64.50, .003], w: [200.39, 203.4889538] },
  saturn: { ra: [40.589, -.036], dec: [83.537, -.004], w: [38.90, 810.7939024] },
  janus: { ra: [40.58, -.036], dec: [83.52, -.004], w: [58.83, 518.2359876] },
  epimetheus: { ra: [40.58, -.036], dec: [83.52, -.004], w: [293.87, 518.4907239] },
  mimas: { ra: [40.66, -.036], dec: [83.52, -.004], w: [333.46, 381.9945550] },
  enceladus: { ra: [40.66, -.036], dec: [83.52, -.004], w: [6.32, 262.7318996] },
  tethys: { ra: [40.66, -.036], dec: [83.52, -.004], w: [8.95, 190.6979085] },
  dione: { ra: [40.66, -.036], dec: [83.52, -.004], w: [357.6, 131.5349316] },
  rhea: { ra: [40.38, -.036], dec: [83.55, -.004], w: [235.16, 79.6900478] },
  titan: { ra: [39.4827, 0], dec: [83.4279, 0], w: [186.5855, 22.5769768] },
  hyperion: { ra: [40.589, -.036], dec: [83.537, -.004], w: [120.0, 27.69] }, // Chaotic rotator (~13 d illustrative mean rate)
  iapetus: { ra: [318.16, -3.949], dec: [75.03, -1.143], w: [355.2, 4.5379572] },
  phoebe: { ra: [356.90, 0], dec: [77.80, 0], w: [178.58, 931.639] },
  uranus: { ra: [257.311, 0], dec: [-15.175, 0], w: [203.81, -501.1600928] },
  miranda: { ra: [257.43, 0], dec: [-15.08, 0], w: [30.70, -254.6906892] },
  ariel: { ra: [257.43, 0], dec: [-15.10, 0], w: [156.22, -142.8356681] },
  umbriel: { ra: [257.43, 0], dec: [-15.10, 0], w: [108.05, -86.8688923] },
  titania: { ra: [257.43, 0], dec: [-15.10, 0], w: [77.74, -41.3514316] },
  oberon: { ra: [257.43, 0], dec: [-15.10, 0], w: [6.77, -26.7394932] },
  neptune: { ra: [299.36, 0], dec: [43.46, 0], w: [249.978, 541.1397757] },
  proteus: { ra: [299.27, 0], dec: [42.91, 0], w: [93.38, 320.7654228] },
  triton: { ra: [299.36, 0], dec: [41.17, 0], w: [296.53, -61.2572637] },
  ceres: { ra: [291.418, 0], dec: [66.764, 0], w: [170.650, 952.1532] },
  vesta: { ra: [309.031, 0], dec: [42.235, 0], w: [285.39, 1617.3329428] },
  pallas: { ra: [44.0, 0], dec: [1.0, 0], w: [41.7, 1105.818241] },
  juno: { ra: [109.0, 0], dec: [43.0, 0], w: [290.3, 1198.413766] },
  hygiea: { ra: [319.0, 0], dec: [-46.0, 0], w: [116.5, 624.928069] },
  psyche: { ra: [37.0, 0], dec: [4.0, 0], w: [267.8, 2059.129427] },
  kleopatra: { ra: [69.0, 0], dec: [42.0, 0], w: [42.2, 1604.372807] },
  lutetia: { ra: [51.8, 0], dec: [10.8, 0], w: [94.0, 1057.7515] },
  eros: { ra: [11.35, 0], dec: [17.22, 0], w: [326.07, 1639.38864745] },
  steins: { ra: [91.0, 0], dec: [-62.0, 0], w: [93.94, 1428.852332] },
  itokawa: { ra: [90.53, 0], dec: [-66.30, 0], w: [0.0, 712.143] },
  bennu: { ra: [85.41, 0], dec: [-60.35, 0], w: [172.0, 2011.124] },
  ryugu: { ra: [96.40, 0], dec: [-66.40, 0], w: [211.6, 1132.022] },
  didymos: { ra: [310.0, 0], dec: [-84.0, 0], w: [0.0, 3823.0] },
  dimorphos: { ra: [310.0, 0], dec: [-84.0, 0], w: [42.0, 360 / (11.372 / 24)] },
  apophis: { ra: [247.0, 0], dec: [-59.0, 0], w: [0.0, 282.7] },
  arrokoth: { ra: [310.0, 0], dec: [-25.0, 0], w: [0.0, 542.7] },
  pluto: { ra: [132.993, 0], dec: [-6.163, 0], w: [302.695, 56.3625225] },
  charon: { ra: [132.993, 0], dec: [-6.163, 0], w: [122.695, 56.3625225] },
  eris: { ra: [200.0, 0], dec: [40.0, 0], w: [0.0, 360 / (25.9 / 24)] },
  haumea: { ra: [282.6, 0], dec: [-13.0, 0], w: [0.0, 360 / (3.915 / 24)] },
  makemake: { ra: [275.0, 0], dec: [35.0, 0], w: [0.0, 360 / (22.827 / 24)] },
  gonggong: { ra: [260.0, 0], dec: [28.0, 0], w: [0.0, 360 / (22.4 / 24)] },
  quaoar: { ra: [270.0, 0], dec: [60.0, 0], w: [0.0, 360 / (8.84 / 24)] },
  orcus: { ra: [250.0, 0], dec: [45.0, 0], w: [0.0, 360 / (13.188 / 24)] },
  sedna: { ra: [265.0, 0], dec: [55.0, 0], w: [0.0, 360 / (10.273 / 24)] },
  churyumov: { ra: [69.54, 0], dec: [64.11, 0], w: [0.0, 360 / (12.404 / 24)] },
  tempel1: { ra: [294.0, 0], dec: [73.0, 0], w: [0.0, 360 / (40.7 / 24)] },
  hartley2: { ra: [128.0, 0], dec: [15.0, 0], w: [0.0, 360 / (18.34 / 24)] },
  wild2: { ra: [110.0, 0], dec: [-13.0, 0], w: [0.0, 360 / (13.5 / 24)] },
  borrelly: { ra: [218.0, 0], dec: [-5.0, 0], w: [0.0, 360 / (29.0 / 24)] },
  halley: { ra: [322.0, 0], dec: [-54.0, 0], w: [0.0, 360 / (52.8 / 24)] },
  encke: { ra: [205.0, 0], dec: [2.0, 0], w: [0.0, 360 / (11.08 / 24)] },
  sw1: { ra: [145.0, 0], dec: [40.0, 0], w: [0.0, 360 / (140.0 / 24)] },
  oumuamua: { ra: [279.0, 0], dec: [33.0, 0], w: [0.0, 360 / (8.1 / 24)] },
  borisov: { ra: [205.0, 0], dec: [-52.0, 0], w: [0.0, 360 / (10.6 / 24)] },
  atlas3i: { ra: [115.0, 0], dec: [-22.0, 0], w: [0.0, 360 / (16.2 / 24)] },
}

const sin = (degrees: number) => Math.sin(degrees * Math.PI / 180)
const cos = (degrees: number) => Math.cos(degrees * Math.PI / 180)

export function orientationAt(id: BodyId, date: Date): { ra: number; dec: number; w: number } | null {
  const jd = julianDate(date)
  const d = jd - 2451545
  const t = d / 36525

  if (id === 'earth') {
    // USNO approximate Greenwich mean sidereal time. UTC substitutes for UT1.
    // https://aa.usno.navy.mil/faq/GAST
    const jd0 = Math.floor(jd - .5) + .5
    const hours = (jd - jd0) * 24
    const gmstHours = 6.697375 + .065709824279 * (jd0 - 2451545)
      + 1.0027379 * hours + .0000258 * t * t
    return { ra: 0, dec: 90, w: ((gmstHours * 15) % 360 + 360) % 360 }
  }

  const model = models[id]!
  let ra = model.ra[0] + model.ra[1] * t
  let dec = model.dec[0] + model.dec[1] * t
  let w = model.w[0] + model.w[1] * d

  if (id === 'mercury') {
    const phases = [174.7910857, 349.5821714, 164.3732571, 339.1643429, 153.9554286]
    const rates = [4.092335, 8.184670, 12.277005, 16.369340, 20.461675]
    const terms = [.01067257, -.00112309, -.00011040, -.00002539, -.00000571]
    for (let i = 0; i < phases.length; i++) w += terms[i] * sin(phases[i] + rates[i] * d)
  } else if (id === 'io') {
    const j3 = 283.90 + 4850.7 * t, j4 = 355.80 + 1191.3 * t
    ra += .094 * sin(j3) + .024 * sin(j4)
    dec += .040 * cos(j3) + .011 * cos(j4)
    w -= .085 * sin(j3) + .022 * sin(j4)
  } else if (id === 'europa') {
    const phases = [355.80 + 1191.3*t, 119.90 + 262.1*t, 229.80 + 64.3*t, 352.25 + 2382.6*t]
    const raTerms = [1.086, .060, .015, .009], decTerms = [.468, .026, .007, .002], wTerms = [-.980, -.054, -.014, -.008]
    for (let i=0; i<phases.length; i++) {
      ra += raTerms[i]*sin(phases[i]); dec += decTerms[i]*cos(phases[i]); w += wTerms[i]*sin(phases[i])
    }
  } else if (id === 'ganymede') {
    const phases = [355.80 + 1191.3*t, 119.90 + 262.1*t, 229.80 + 64.3*t]
    const raTerms = [-.037, .431, .091], decTerms = [-.016, .186, .039], wTerms = [.033, -.389, -.082]
    for (let i=0; i<phases.length; i++) {
      ra += raTerms[i]*sin(phases[i]); dec += decTerms[i]*cos(phases[i]); w += wTerms[i]*sin(phases[i])
    }
  } else if (id === 'callisto') {
    const phases = [119.90 + 262.1*t, 229.80 + 64.3*t, 113.35 + 6070.0*t]
    const raTerms = [-.068, .590, .010], decTerms = [-.029, .254, -.004], wTerms = [.061, -.533, -.009]
    for (let i=0; i<phases.length; i++) {
      ra += raTerms[i]*sin(phases[i]); dec += decTerms[i]*cos(phases[i]); w += wTerms[i]*sin(phases[i])
    }
  } else if (id === 'moon') {
    // Mean Earth/polar-axis lunar model, including NAIF's periodic terms.
    const phases = [125.045, 250.089, 260.008, 176.625, 357.529, 311.589, 134.963, 276.617, 34.226, 15.134, 119.743, 239.961, 25.053]
    const rates = [-1935.5364525, -3871.072905, 475263.3328725, 487269.629985, 35999.0509575, 964468.49931, 477198.869325, 12006.300765, 63863.5132425, -5806.6093575, 131.84064, 6003.1503825, 473327.79642]
    const raTerms = [-3.8787, -.1204, .0700, -.0172, 0, .0072, 0, 0, 0, -.0052, 0, 0, .0043]
    const decTerms = [1.5419, .0239, -.0278, .0068, 0, -.0029, .0009, 0, 0, .0008, 0, 0, -.0009]
    const wTerms = [3.5610, .1208, -.0642, .0158, .0252, -.0066, -.0047, -.0046, .0028, .0052, .0040, .0019, -.0044]
    for (let i = 0; i < phases.length; i++) {
      const phase = phases[i] + rates[i] * t
      ra += raTerms[i] * sin(phase)
      dec += decTerms[i] * cos(phase)
      w += wTerms[i] * sin(phase)
    }
    w -= 1.4e-12 * d * d
  } else if (id === 'mars') {
    // Largest pole/precession terms from the NAIF Mars model.
    ra += .419057 * sin(79.398797 + .5042615 * t)
    dec += 1.591274 * cos(166.325722 + .5042615 * t)
    w += .584542 * sin(95.391654 + .5042615 * t)
  } else if (id === 'mimas') {
    const s3 = 177.40 - 36505.5 * t
    const s5 = 316.45 + 506.2 * t
    ra += 13.56 * sin(s3)
    dec -= 1.53 * cos(s3)
    w -= 13.48 * sin(s3) + 44.85 * sin(s5)
  } else if (id === 'tethys') {
    const s4 = 300.00 - 7225.9 * t
    const s5 = 316.45 + 506.2 * t
    ra += 9.66 * sin(s4)
    dec -= 1.09 * cos(s4)
    w += -9.60 * sin(s4) + 2.23 * sin(s5)
  } else if (id === 'rhea') {
    const s6 = 345.20 - 1016.3 * t
    ra += 3.10 * sin(s6)
    dec -= 0.35 * cos(s6)
    w -= 3.08 * sin(s6)
  } else if (id === 'neptune') {
    const n = 357.85 + 52.316 * t
    ra += .70 * sin(n)
    dec -= .51 * cos(n)
    w -= .48 * sin(n)
  }
  return { ra, dec, w: ((w % 360) + 360) % 360 }
}
