// Truncated ELP-2000/82 lunar ephemeris (Jean Meeus, Astronomical Algorithms,
// 2nd ed., Chapter 47, Tables 47.A & 47.B) transformed to the scene's J2000
// ecliptic frame (+X vernal equinox, +Y ecliptic north, -Z lambda 90 deg).
// Accuracy: ~10" in longitude, ~4" in latitude, ~10 km in distance (1800–2050).

const DEG = Math.PI / 180
const AU_KM = 149_597_870.7

// Table 47.A: [D, M, Mp, F, sigmaL (1e-6 deg), sigmaR (1e-3 km)]
const TERMS_LR: ReadonlyArray<readonly [number, number, number, number, number, number]> = [
  [0, 0, 1, 0, 6288774, -20905355],
  [2, 0, -1, 0, 1274027, -3699111],
  [2, 0, 0, 0, 658314, -2955968],
  [0, 0, 2, 0, 213618, -569925],
  [0, 1, 0, 0, -185116, 48888],
  [0, 0, 0, 2, -114332, -3149],
  [2, 0, -2, 0, 58793, 246158],
  [2, -1, -1, 0, 57066, -152138],
  [2, 0, 1, 0, 53322, -170733],
  [2, -1, 0, 0, 45758, -204586],
  [0, 1, -1, 0, -40923, -129620],
  [1, 0, 0, 0, -34720, 108743],
  [0, 1, 1, 0, -30383, 104755],
  [2, 0, 0, -2, 15327, 10321],
  [0, 0, 1, 2, -12528, 0],
  [0, 0, 1, -2, 10980, 79661],
  [4, 0, -1, 0, 10675, -34782],
  [0, 0, 3, 0, 10034, -23210],
  [4, 0, -2, 0, 8548, -21636],
  [2, 1, -1, 0, -7888, 24208],
  [2, 1, 0, 0, -6766, 30824],
  [1, 0, -1, 0, -5163, -8379],
  [1, 1, 0, 0, 4987, -16675],
  [2, -1, 1, 0, 4036, -12831],
  [2, 0, 2, 0, 3994, -10445],
  [4, 0, 0, 0, 3861, -11650],
  [2, 0, -3, 0, 3665, 14403],
  [0, 1, -2, 0, -2689, -7003],
  [2, 0, -1, 2, -2602, 0],
  [2, -1, -2, 0, 2390, 10056],
  [1, 0, 1, 0, -2348, 6322],
  [2, -2, 0, 0, 2236, -9884],
  [0, 1, 2, 0, -2120, 5751],
  [0, 2, 0, 0, -2069, 0],
  [2, -2, -1, 0, 2048, -4950],
  [2, 0, 1, -2, -1773, 4130],
  [2, 0, 0, 2, -1595, 0],
  [4, -1, -1, 0, 1215, -3958],
  [0, 0, 2, 2, -1110, 0],
  [3, 0, -1, 0, -892, 3258],
  [2, 1, 1, 0, -810, 2616],
  [4, -1, -2, 0, 759, -1897],
  [0, 2, -1, 0, -713, -2117],
  [2, 2, -1, 0, -700, 2354],
  [2, 1, -2, 0, 691, 0],
  [2, -1, 0, -2, 596, 0],
  [4, 0, 1, 0, 549, -1423],
  [0, 0, 4, 0, 537, -1117],
  [4, -1, 0, 0, 520, -1571],
  [1, 0, -2, 0, -487, -1739],
  [2, 1, 0, -2, -399, 0],
  [0, 0, 2, -2, -381, -4421],
  [1, 1, 1, 0, 351, 0],
  [3, 0, -2, 0, -340, 0],
  [4, 0, -3, 0, 330, 0],
  [2, -1, 2, 0, 327, 0],
  [0, 2, 1, 0, -323, 1165],
  [1, 1, -1, 0, 299, 0],
  [2, 0, 3, 0, 294, 0],
  [2, 0, -1, -2, 0, 8752],
]

// Table 47.B: [D, M, Mp, F, sigmaB (1e-6 deg)]
const TERMS_B: ReadonlyArray<readonly [number, number, number, number, number]> = [
  [0, 0, 0, 1, 5128122],
  [0, 0, 1, 1, 280602],
  [0, 0, 1, -1, 277693],
  [2, 0, 0, -1, 173237],
  [2, 0, -1, 1, 55413],
  [2, 0, -1, -1, 46271],
  [2, 0, 0, 1, 32573],
  [0, 0, 2, 1, 17198],
  [2, 0, 1, -1, 9266],
  [0, 0, 2, -1, 8822],
  [2, -1, 0, -1, 8216],
  [2, 0, -2, -1, 4324],
  [2, 0, 1, 1, 4200],
  [2, 1, 0, -1, -3359],
  [2, -1, -1, 1, 2463],
  [2, -1, 0, 1, 2211],
  [2, -1, -1, -1, 2065],
  [0, 1, -1, -1, -1870],
  [4, 0, -1, -1, 1828],
  [0, 1, 0, 1, -1794],
  [0, 0, 0, 3, -1749],
  [0, 1, -1, 1, -1565],
  [1, 0, 0, 1, -1491],
  [0, 1, 1, 1, -1475],
  [0, 1, 1, -1, -1410],
  [0, 1, 0, -1, -1344],
  [1, 0, 0, -1, -1335],
  [0, 0, 3, 1, 1107],
  [4, 0, 0, -1, 1021],
  [4, 0, -1, 1, 833],
  [0, 0, 1, -3, 777],
  [4, 0, -2, 1, 671],
  [2, 0, 0, -3, 607],
  [2, 0, 2, -1, 596],
  [2, -1, 1, -1, 491],
  [2, 0, -2, 1, -451],
  [0, 0, 3, -1, 439],
  [2, 0, 2, 1, 422],
  [2, 0, -3, -1, 421],
  [2, 1, -1, 1, -366],
  [2, 1, 0, 1, -351],
  [4, 0, 0, 1, 331],
  [2, -1, 1, 1, 315],
  [2, -2, 0, -1, 302],
  [0, 0, 1, 3, -283],
  [2, 1, 1, -1, -229],
  [1, 1, 0, -1, 223],
  [1, 1, 0, 1, 223],
  [0, 1, -2, -1, -220],
  [2, 1, -1, -1, -220],
  [1, 0, 1, 1, -185],
  [2, -1, -2, -1, 181],
  [0, 1, 2, 1, -177],
  [4, 0, -2, -1, 176],
  [4, -1, -1, -1, 166],
  [1, 0, 1, -1, -164],
  [4, 0, 1, -1, 132],
  [1, 0, -1, -1, -119],
  [4, -1, 0, -1, 115],
  [2, -2, 0, 1, 107],
]

export type LunarEclipticOfDate = {
  /** Geocentric ecliptic longitude of date (degrees, [0, 360)). */
  lonDeg: number
  /** Geocentric ecliptic latitude of date (degrees). */
  latDeg: number
  /** Geocentric Earth-Moon distance (km). */
  distKm: number
}

function normDeg(deg: number): number {
  const m = deg % 360
  return m < 0 ? m + 360 : m
}

/**
 * Evaluate the Moon's geocentric ecliptic coordinates of date (longitude,
 * latitude in degrees; distance in km) at a given Julian Date TDB/UTC.
 */
export function lunarEclipticOfDate(jd: number): LunarEclipticOfDate {
  const T = (jd - 2451545.0) / 36525.0
  const T2 = T * T
  const T3 = T2 * T
  const T4 = T3 * T

  // Mean longitude of the Moon (Lp), mean elongation (D),
  // Sun's mean anomaly (M), Moon's mean anomaly (Mp),
  // Moon's argument of latitude (F).
  const Lp = normDeg(218.3164477 + 481267.88123421 * T - 0.0015786 * T2 + T3 / 538841 - T4 / 65194000)
  const D = normDeg(297.8501921 + 445267.1114034 * T - 0.0018819 * T2 + T3 / 545868 - T4 / 113065000)
  const M = normDeg(357.5291092 + 35999.0502909 * T - 0.0001536 * T2 + T3 / 24490000)
  const Mp = normDeg(134.9633964 + 477198.8675055 * T + 0.0087414 * T2 + T3 / 69699 - T4 / 14712000)
  const F = normDeg(93.2720950 + 483202.0175233 * T - 0.0036539 * T2 - T3 / 3526000 + T4 / 863310000)

  // Additional additive planetary & flattening arguments.
  const A1 = normDeg(119.75 + 131.849 * T)
  const A2 = normDeg(53.09 + 479264.290 * T)
  const A3 = normDeg(313.45 + 481266.484 * T)

  // Eccentricity factor of Earth's orbit around the Sun.
  const E = 1 - 0.002516 * T - 0.0000074 * T2
  const E2 = E * E

  let sigmaL = 0
  let sigmaR = 0
  for (let i = 0; i < TERMS_LR.length; i++) {
    const [d, m, mp, f, cl, cr] = TERMS_LR[i]
    const arg = (d * D + m * M + mp * Mp + f * F) * DEG
    const absM = Math.abs(m)
    const eFactor = absM === 0 ? 1 : absM === 1 ? E : E2
    if (cl !== 0) sigmaL += cl * eFactor * Math.sin(arg)
    if (cr !== 0) sigmaR += cr * eFactor * Math.cos(arg)
  }

  // Additive longitude terms (Venus, Jupiter, Earth flattening).
  sigmaL +=
    3958 * Math.sin(A1 * DEG) +
    1962 * Math.sin((Lp - F) * DEG) +
    318 * Math.sin(A2 * DEG)

  let sigmaB = 0
  for (let i = 0; i < TERMS_B.length; i++) {
    const [d, m, mp, f, cb] = TERMS_B[i]
    const arg = (d * D + m * M + mp * Mp + f * F) * DEG
    const absM = Math.abs(m)
    const eFactor = absM === 0 ? 1 : absM === 1 ? E : E2
    sigmaB += cb * eFactor * Math.sin(arg)
  }

  // Additive latitude terms.
  sigmaB +=
    -2235 * Math.sin(Lp * DEG) +
    382 * Math.sin(A3 * DEG) +
    175 * Math.sin((A1 - F) * DEG) +
    175 * Math.sin((A1 + F) * DEG) +
    127 * Math.sin((Lp - Mp) * DEG) -
    115 * Math.sin((Lp + Mp) * DEG)

  const lonDeg = normDeg(Lp + sigmaL * 1e-6)
  const latDeg = sigmaB * 1e-6
  const distKm = 385000.56 + sigmaR * 1e-3

  return { lonDeg, latDeg, distKm }
}

/**
 * Compute the Moon's geocentric offset in AU in the scene's right-handed
 * J2000 ecliptic frame (+X vernal equinox, +Y ecliptic north, -Z lambda 90 deg).
 */
export function lunarOffsetJ2000Au(jd: number): { x: number; y: number; z: number } {
  const { lonDeg, latDeg, distKm } = lunarEclipticOfDate(jd)
  const T = (jd - 2451545.0) / 36525.0
  const T2 = T * T
  const T3 = T2 * T

  // Precess from mean ecliptic of date back to J2000 ecliptic (Meeus Ch. 21, p. 136).
  // Angles in degrees: Pi (longitude of ascending node of ecliptic of date on J2000),
  // pi (inclination of ecliptic of date to J2000), pA (general precession in longitude).
  const Pi = 174.876383889 - (869.8089 * T - 0.03536 * T2) / 3600
  const pi = (47.0029 * T - 0.03302 * T2 + 0.00006 * T3) / 3600
  const pA = (5029.0966 * T + 1.11113 * T2 - 0.000006 * T3) / 3600

  const lon = lonDeg * DEG
  const lat = latDeg * DEG
  const piRad = pi * DEG
  const dLon = (Pi + pA) * DEG - lon

  const cosB = Math.cos(lat)
  const sinB = Math.sin(lat)
  const cosPi = Math.cos(piRad)
  const sinPi = Math.sin(piRad)

  // Inverse of Meeus eq. (21.7): date -> J2000 (negate pi).
  const sinB0 = sinB * cosPi + cosB * sinPi * Math.sin(dLon)
  const y0 = cosB * Math.sin(dLon) * cosPi - sinB * sinPi
  const x0 = cosB * Math.cos(dLon)
  const lon0 = Pi * DEG - Math.atan2(y0, x0)
  const cosB0 = Math.sqrt(Math.max(0, 1 - sinB0 * sinB0))

  const r = distKm / AU_KM
  return {
    x: r * cosB0 * Math.cos(lon0),
    y: r * sinB0,
    z: -r * cosB0 * Math.sin(lon0),
  }
}
