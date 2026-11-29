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
  jupiter: { ra: [268.056595, -.006499], dec: [64.495303, .002413], w: [284.95, 870.536] },
  europa: { ra: [268.08, -.009], dec: [64.51, .003], w: [36.022, 101.3747235] },
  ganymede: { ra: [268.20, -.009], dec: [64.57, .003], w: [44.064, 50.3176081] },
  callisto: { ra: [268.72, -.009], dec: [64.83, .003], w: [259.51, 21.5710715] },
  io: { ra: [268.05, -.009], dec: [64.50, .003], w: [200.39, 203.4889538] },
  saturn: { ra: [40.589, -.036], dec: [83.537, -.004], w: [38.90, 810.7939024] },
  mimas: { ra: [40.66, -.036], dec: [83.52, -.004], w: [333.46, 381.9945550] },
  enceladus: { ra: [40.66, -.036], dec: [83.52, -.004], w: [6.32, 262.7318996] },
  tethys: { ra: [40.66, -.036], dec: [83.52, -.004], w: [8.95, 190.6979085] },
  dione: { ra: [40.66, -.036], dec: [83.52, -.004], w: [357.6, 131.5349316] },
  rhea: { ra: [40.38, -.036], dec: [83.55, -.004], w: [235.16, 79.6900478] },
  titan: { ra: [39.4827, 0], dec: [83.4279, 0], w: [186.5855, 22.5769768] },
  iapetus: { ra: [318.16, -3.949], dec: [75.03, -1.143], w: [355.2, 4.5379572] },
  uranus: { ra: [257.311, 0], dec: [-15.175, 0], w: [203.81, -501.1600928] },
  neptune: { ra: [299.36, 0], dec: [43.46, 0], w: [249.978, 541.1397757] },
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
