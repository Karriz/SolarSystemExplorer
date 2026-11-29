// JPL approximate planetary elements, valid 1800–2050. Units: AU and degrees.
// Source: https://ssd.jpl.nasa.gov/planets/approx_pos.html
import {
  bodyInfo,
  bodyOrder,
  parentOf,
  planetOrder,
  satelliteOrder,
  satelliteParents,
  type BodyId,
} from './bodyRegistry.ts'

export { bodyInfo, bodyOrder, parentOf, planetOrder, satelliteOrder, satelliteParents }
export type { BodyId }
export type Vec3 = { x: number; y: number; z: number }
type Elements = { base: number[]; rate: number[] }

/** Osculating J2000 ecliptic Keplerian elements (AU and degrees) for dwarf planets,
 * asteroids and periodic comets. */
export type HeliocentricElements = {
  /** Semimajor axis (AU). */
  a: number
  /** Eccentricity (0 <= e < 1). */
  e: number
  /** Inclination to J2000 ecliptic (deg). */
  i: number
  /** Longitude of ascending node (deg). */
  om: number
  /** Argument of perihelion (deg). */
  w: number
  /** Mean anomaly at epoch (deg). */
  ma: number
  /** Epoch Julian Date (defaults to J2000 = 2451545.0). */
  epochJd?: number
}

/** General parent-relative inclined/eccentric Keplerian satellite orbit referenced
 * to a Laplace or equatorial pole (RA, Dec in J2000 equatorial degrees). */
export type KeplerianSatelliteOrbit = {
  /** Semimajor axis (km). */
  aKm: number
  /** Eccentricity (0 <= e < 1). */
  e: number
  /** Inclination to the reference plane (deg; > 90 for retrograde). */
  incDeg: number
  /** Longitude of ascending node on the reference plane (deg), with optional rate (deg/day). */
  nodeDeg: number
  nodeRateDegPerDay?: number
  /** Argument of periapsis (deg), with optional rate (deg/day). */
  argPeriDeg: number
  argPeriRateDegPerDay?: number
  /** Mean anomaly at epoch (deg). */
  ma0Deg: number
  /** Mean motion (deg/day). */
  rateDegPerDay: number
  /** Reference plane pole in J2000 equatorial coordinates [baseDeg, degPerCentury]. */
  ra: readonly [number, number]
  dec: readonly [number, number]
  /** Epoch Julian Date (defaults to J2000 = 2451545.0). */
  epochJd?: number
}

const DEG = Math.PI / 180
const AU_KM = 149_597_870.7
const GAUSS_K_DEG_PER_DAY = 0.9856076686 // sqrt(GM_sun) in deg/day at 1 AU

export const satellitePeriods: Partial<Record<BodyId, number>> = {
  moon: 27.321661,
  io: 360 / 203.4889538,
  europa: 360 / 101.3747235,
  ganymede: 360 / 50.3176081,
  callisto: 360 / 21.5710715,
  mimas: 360 / 381.9945550,
  enceladus: 360 / 262.7318996,
  tethys: 360 / 190.6979085,
  dione: 360 / 131.5349316,
  rhea: 360 / 79.6900478,
  titan: 360 / 22.5769768,
  iapetus: 360 / 4.5376693,
}

// Columns: semimajor axis, eccentricity, inclination, mean longitude,
// longitude of perihelion, longitude of ascending node.
const elements: Record<string, Elements> = {
  mercury: { base: [0.38709927, 0.20563593, 7.00497902, 252.25032350, 77.45779628, 48.33076593], rate: [0.00000037, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081] },
  venus: { base: [0.72333566, 0.00677672, 3.39467605, 181.97909950, 131.60246718, 76.67984255], rate: [0.00000390, -0.00004107, -0.00078890, 58517.81538729, 0.00268329, -0.27769418] },
  earth: { base: [1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0], rate: [0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0] },
  mars: { base: [1.52371034, 0.09339410, 1.84969142, -4.55343205, -23.94362959, 49.55953891], rate: [0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343] },
  jupiter: { base: [5.20288700, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909], rate: [-0.00011607, -0.00013253, -0.00183714, 3034.74612775, 0.21252668, 0.20469106] },
  saturn: { base: [9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448], rate: [-0.00125060, -0.00050991, 0.00193609, 1222.49362201, -0.41897216, -0.28867794] },
  uranus: { base: [19.18916464, 0.04725744, 0.77263783, 313.23810451, 170.95427630, 74.01692503], rate: [-0.00196176, -0.00004397, -0.00242939, 428.48202785, 0.40805281, 0.04240589] },
  neptune: { base: [30.06992276, 0.00859048, 1.77004347, -55.12002969, 44.96476227, 131.78422574], rate: [0.00026291, 0.00005105, 0.00035372, 218.45945325, -0.32241464, -0.00508664] },
}

export function julianDate(date: Date): number { return date.getTime() / 86400000 + 2440587.5 }
export function radiusAu(id: BodyId): number { return bodyInfo[id].radiusKm / AU_KM }

/** Solve Kepler's equation E - e*sin(E) = M for elliptical orbits (0 <= e < 1)
 * using Halley's method with a reliable initial guess for high eccentricity. */
export function solveEllipticalKepler(meanAnomalyRad: number, e: number): number {
  const m = ((meanAnomalyRad + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI
  let E = e < 0.8 ? m + e * Math.sin(m) : Math.sign(m || 1) * Math.PI
  for (let i = 0; i < 20; i++) {
    const s = Math.sin(E), c = Math.cos(E)
    const f = E - e * s - m
    const fp = 1 - e * c
    const fpp = e * s
    const delta = f / (fp - 0.5 * f * fpp / fp)
    E -= delta
    if (Math.abs(delta) < 1e-12) break
  }
  return E
}

function eclipticToScene(a: number, e: number, incRad: number, nodeRad: number, omegaRad: number, E: number): Vec3 {
  const xp = a * (Math.cos(E) - e)
  const yp = a * Math.sqrt(Math.max(0, 1 - e * e)) * Math.sin(E)
  const co = Math.cos(omegaRad), so = Math.sin(omegaRad)
  const cn = Math.cos(nodeRad), sn = Math.sin(nodeRad)
  const ci = Math.cos(incRad), si = Math.sin(incRad)
  const x = (co * cn - so * sn * ci) * xp + (-so * cn - co * sn * ci) * yp
  // Scene axes are right-handed: +Y is ecliptic north, so conventional
  // ecliptic +Y maps to scene -Z.
  const z = -((co * sn + so * cn * ci) * xp + (-so * sn + co * cn * ci) * yp)
  const y = so * si * xp + co * si * yp
  return { x, y, z }
}

/** Evaluate heliocentric J2000 scene coordinates from osculating Keplerian elements. */
export function heliocentricKeplerianPosition(el: HeliocentricElements, date: Date, eccentricOffsetRad = 0): Vec3 {
  const epoch = el.epochJd ?? 2451545
  const days = julianDate(date) - epoch
  const meanMotionDeg = GAUSS_K_DEG_PER_DAY / (el.a * Math.sqrt(el.a))
  const meanAnomaly = ((el.ma + meanMotionDeg * days) % 360) * DEG
  const E = solveEllipticalKepler(meanAnomaly, el.e) + eccentricOffsetRad
  return eclipticToScene(el.a, el.e, el.i * DEG, el.om * DEG, el.w * DEG, E)
}

/** Evaluate parent-relative J2000 scene offset (AU) for a general inclined/eccentric
 * satellite orbit referenced to a Laplace/equatorial pole. */
export function keplerianSatelliteOffset(orbit: KeplerianSatelliteOrbit, date: Date, eccentricOffsetRad = 0): Vec3 {
  const jd = julianDate(date)
  const dEpoch = jd - (orbit.epochJd ?? 2451545)
  const t = (jd - 2451545) / 36525
  const ra = (orbit.ra[0] + orbit.ra[1] * t) * DEG
  const dec = (orbit.dec[0] + orbit.dec[1] * t) * DEG
  const meanAnomaly = ((orbit.ma0Deg + orbit.rateDegPerDay * dEpoch) % 360) * DEG
  const E = solveEllipticalKepler(meanAnomaly, orbit.e) + eccentricOffsetRad
  const aAu = orbit.aKm / AU_KM
  const xp = aAu * (Math.cos(E) - orbit.e)
  const yp = aAu * Math.sqrt(Math.max(0, 1 - orbit.e * orbit.e)) * Math.sin(E)
  const node = (orbit.nodeDeg + (orbit.nodeRateDegPerDay ?? 0) * dEpoch) * DEG
  const omega = (orbit.argPeriDeg + (orbit.argPeriRateDegPerDay ?? 0) * dEpoch) * DEG
  const inc = orbit.incDeg * DEG
  const co = Math.cos(omega), so = Math.sin(omega)
  const cn = Math.cos(node), sn = Math.sin(node)
  const ci = Math.cos(inc), si = Math.sin(inc)
  // Position in the reference plane basis (X = ascending node on J2000 equator, Z = pole, Y = Z × X).
  const px = (co * cn - so * sn * ci) * xp + (-so * cn - co * sn * ci) * yp
  const py = (co * sn + so * cn * ci) * xp + (-so * sn + co * cn * ci) * yp
  const pz = so * si * xp + co * si * yp
  const bx = { x: -Math.sin(ra), y: Math.cos(ra), z: 0 }
  const bz = { x: Math.cos(dec) * Math.cos(ra), y: Math.cos(dec) * Math.sin(ra), z: Math.sin(dec) }
  const by = { x: bz.y * bx.z - bz.z * bx.y, y: bz.z * bx.x - bz.x * bx.z, z: bz.x * bx.y - bz.y * bx.x }
  const eqX = px * bx.x + py * by.x + pz * bz.x
  const eqY = px * bx.y + py * by.y + pz * bz.y
  const eqZ = px * bx.z + py * by.z + pz * bz.z
  const tilt = 23.43928 * DEG
  return {
    x: eqX,
    y: -Math.sin(tilt) * eqY + Math.cos(tilt) * eqZ,
    z: -Math.cos(tilt) * eqY - Math.sin(tilt) * eqZ,
  }
}

function planetPosition(id: BodyId, date: Date, eccentricOffsetRad = 0): Vec3 {
  const entry = elements[id]
  const t = (julianDate(date) - 2451545) / 36525
  const [a, e, inclination, longitude, perihelion, node] = entry.base.map((v, i) => v + entry.rate[i] * t)
  const meanAnomaly = ((longitude - perihelion) % 360) * DEG
  const E = solveEllipticalKepler(meanAnomaly, e) + eccentricOffsetRad
  return eclipticToScene(a, e, inclination * DEG, node * DEG, (perihelion - node) * DEG, E)
}

// Trace one orbit using uniform eccentric-anomaly steps so eccentric perihelia stay smooth.
// The first point is exactly the body's current calculated position.
export function orbitPathAt(id: BodyId, date: Date, samples = 240): Vec3[] {
  return Array.from({ length: samples }, (_, i) => planetPosition(id, date, 2 * Math.PI * i / samples))
}

// The lunar model is a simple inclined circular orbit for this first visual prototype.
function moonOffset(date: Date): Vec3 {
  const days = julianDate(date) - 2451545
  const phase = (218.316 + 360 * days / 27.321661) * DEG
  const node = (125.08 - 0.052954 * days) * DEG
  const inc = 5.145 * DEG
  const r = 384400 / AU_KM
  return {
    x: r * (Math.cos(node) * Math.cos(phase) - Math.sin(node) * Math.sin(phase) * Math.cos(inc)),
    y: r * Math.sin(phase) * Math.sin(inc),
    z: -r * (Math.sin(node) * Math.cos(phase) + Math.cos(node) * Math.sin(phase) * Math.cos(inc)),
  }
}

export function positionAt(id: BodyId, date: Date): Vec3 {
  if (id === 'sun') return { x: 0, y: 0, z: 0 }
  if (id === 'moon') {
    const earth = planetPosition('earth', date)
    const offset = moonOffset(date)
    return { x: earth.x + offset.x, y: earth.y + offset.y, z: earth.z + offset.z }
  }
  if (Object.hasOwn(keplerianSatelliteOrbits, id)) {
    const parent = planetPosition(parentOf(id), date)
    const offset = keplerianSatelliteOffset(keplerianSatelliteOrbits[id as keyof typeof keplerianSatelliteOrbits], date)
    return { x: parent.x + offset.x, y: parent.y + offset.y, z: parent.z + offset.z }
  }
  if (Object.hasOwn(meanSatelliteOrbits, id)) {
    const parent = planetPosition(parentOf(id), date)
    const offset = meanSatelliteOffset(id as keyof typeof meanSatelliteOrbits, date)
    return { x: parent.x + offset.x, y: parent.y + offset.y, z: parent.z + offset.z }
  }
  return planetPosition(id, date)
}

/** Mean circular Saturn-relative orbit, independently phase-anchored to JPL
 * Horizons at J2000. Eccentricity, inclination and physical libration are
 * omitted except the 70.6-year Mimas-Tethys 2:1 resonance libration (NAIF S5).
 * This visual model is not an eclipse-prediction ephemeris. */
export function mimasOffset(date: Date): Vec3 {
  return meanSatelliteOffset('mimas', date)
}

export function enceladusOffset(date: Date): Vec3 {
  return meanSatelliteOffset('enceladus', date)
}

export function tethysOffset(date: Date): Vec3 {
  return meanSatelliteOffset('tethys', date)
}

export function dioneOffset(date: Date): Vec3 {
  return meanSatelliteOffset('dione', date)
}

export function rheaOffset(date: Date): Vec3 {
  return meanSatelliteOffset('rhea', date)
}

export function iapetusOffset(date: Date): Vec3 {
  return keplerianSatelliteOffset(keplerianSatelliteOrbits.iapetus, date)
}

export function ioOffset(date: Date): Vec3 {
  return meanSatelliteOffset('io', date)
}

export function europaOffset(date: Date): Vec3 {
  return meanSatelliteOffset('europa', date)
}

export function ganymedeOffset(date: Date): Vec3 {
  return meanSatelliteOffset('ganymede', date)
}

export function callistoOffset(date: Date): Vec3 {
  return meanSatelliteOffset('callisto', date)
}

export function titanOffset(date: Date): Vec3 {
  return meanSatelliteOffset('titan', date)
}

type MeanSatelliteOrbit = {
  radiusKm: number
  phase: number
  rate: number
  ra: readonly [number, number]
  dec: readonly [number, number]
  libration?: { ampDeg: number; phaseDeg: number; rateDegPerCentury: number }
}

const meanSatelliteOrbits: Record<'callisto' | 'dione' | 'enceladus' | 'europa' | 'ganymede' | 'io' | 'mimas' | 'rhea' | 'tethys' | 'titan', MeanSatelliteOrbit> = {
  callisto: { radiusKm: 1882700, phase: -98.7920553538917, rate: 21.5710715, ra: [268.72, -.009], dec: [64.83, .003] },
  dione: { radiusKm: 377415, phase: -3.32137783180227, rate: 131.5349316, ra: [40.66, -.036], dec: [83.52, -.004] },
  enceladus: { radiusKm: 238037, phase: 2.4017741738546037, rate: 262.7318996, ra: [40.66, -.036], dec: [83.52, -.004] },
  europa: { radiusKm: 671100, phase: 34.15058196604563, rate: 101.3747235, ra: [268.08, -.009], dec: [64.51, .003] },
  ganymede: { radiusKm: 1070400, phase: 41.49951523423481, rate: 50.3176081, ra: [268.20, -.009], dec: [64.57, .003] },
  io: { radiusKm: 421700, phase: -160.28193631371676, rate: 203.4889538, ra: [268.05, -.009], dec: [64.50, .003] },
  mimas: { radiusKm: 185539, phase: -21.09813120090303, rate: 381.9945550, ra: [40.66, -.036], dec: [83.52, -.004], libration: { ampDeg: -44.85, phaseDeg: 316.45, rateDegPerCentury: 506.2 } },
  rhea: { radiusKm: 527068, phase: -127.66382929224043, rate: 79.6900478, ra: [40.38, -.036], dec: [83.55, -.004] },
  tethys: { radiusKm: 294672, phase: 8.50071590405000, rate: 190.6979085, ra: [40.66, -.036], dec: [83.52, -.004], libration: { ampDeg: 2.23, phaseDeg: 316.45, rateDegPerCentury: 506.2 } },
  titan: { radiusKm: 1221870, phase: -170.44067935680155, rate: 22.5769768, ra: [39.4827, 0], dec: [83.4279, 0] },
}

const keplerianSatelliteOrbits: Record<'iapetus', KeplerianSatelliteOrbit> = {
  // Inclined eccentric orbit referenced to Saturn's equator with secular nodal/apsidal rates
  // anchored to JPL Horizons SAT441 across 1900–2049 (< 10,000 km envelope on a 3.56M km orbit).
  iapetus: {
    aKm: 3561092.9,
    e: 0.0286023,
    incDeg: 16.0232961,
    nodeDeg: 253.9434849,
    nodeRateDegPerDay: -0.0002765,
    argPeriDeg: 348.0142958,
    argPeriRateDegPerDay: 0.0005548,
    ma0Deg: 207.9345924,
    rateDegPerDay: 4.5376693,
    ra: [40.589, -0.036],
    dec: [83.537, -0.004],
  },
}

function meanSatelliteOffset(id: keyof typeof meanSatelliteOrbits, date: Date): Vec3 {
  const orbit = meanSatelliteOrbits[id]
  const d = julianDate(date) - 2451545, t = d / 36525
  const ra = (orbit.ra[0] + orbit.ra[1] * t) * DEG, dec = (orbit.dec[0] + orbit.dec[1] * t) * DEG
  const lib = orbit.libration ? orbit.libration.ampDeg * Math.sin((orbit.libration.phaseDeg + orbit.libration.rateDegPerCentury * t) * DEG) : 0
  const w = ((orbit.phase + orbit.rate * d + lib) % 360) * DEG
  const node = { x: -Math.sin(ra), y: Math.cos(ra), z: 0 }
  const pole = { x: Math.cos(dec) * Math.cos(ra), y: Math.cos(dec) * Math.sin(ra), z: Math.sin(dec) }
  // Rodrigues rotation of the equatorial ascending-node vector about the pole.
  const x = node.x * Math.cos(w) - pole.z * node.y * Math.sin(w)
  const y = node.y * Math.cos(w) + pole.z * node.x * Math.sin(w)
  const z = (pole.x * node.y - pole.y * node.x) * Math.sin(w)
  const tilt = 23.43928 * DEG, r = -orbit.radiusKm / AU_KM
  return { x: r * x, y: r * (-Math.sin(tilt) * y + Math.cos(tilt) * z), z: r * (-Math.cos(tilt) * y - Math.sin(tilt) * z) }
}
