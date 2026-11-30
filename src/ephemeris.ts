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
 * asteroids, periodic comets (0 <= e < 1), and hyperbolic interstellar objects (e > 1). */
export type HeliocentricElements = {
  /** Semimajor axis (AU; negative for hyperbolic orbits, or computed from q/(1-e)). */
  a: number
  /** Eccentricity (0 <= e < 1 elliptical, e > 1 hyperbolic). */
  e: number
  /** Inclination to J2000 ecliptic (deg). */
  i: number
  /** Longitude of ascending node (deg). */
  om: number
  /** Argument of perihelion (deg). */
  w: number
  /** Mean anomaly at epoch (deg; optional when tpJd is given). */
  ma: number
  /** Epoch Julian Date (defaults to J2000 = 2451545.0). */
  epochJd?: number
  /** Perihelion distance (AU; optional for elliptical, recommended for hyperbolic). */
  q?: number
  /** Time of perihelion passage (Julian Date TDB; used directly when provided). */
  tpJd?: number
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
const GAUSS_K_RAD_PER_DAY = 0.01720209895 // sqrt(GM_sun) in rad/day at 1 AU
const GAUSS_K_DEG_PER_DAY = GAUSS_K_RAD_PER_DAY / DEG

export const satellitePeriods: Partial<Record<BodyId, number>> = {
  moon: 27.321661,
  phobos: 360 / 1128.8445850,
  deimos: 360 / 285.1618970,
  io: 360 / 203.4889538,
  amalthea: 360 / 722.6314560,
  thebe: 360 / 533.700,
  europa: 360 / 101.3747235,
  ganymede: 360 / 50.3176081,
  callisto: 360 / 21.5710715,
  janus: 360 / 518.2359876,
  epimetheus: 360 / 518.4907239,
  mimas: 360 / 381.9945550,
  enceladus: 360 / 262.7318996,
  tethys: 360 / 190.6979085,
  dione: 360 / 131.5349316,
  rhea: 360 / 79.6900478,
  titan: 360 / 22.5769768,
  hyperion: 360 / 16.9199,
  iapetus: 360 / 4.5376693,
  phoebe: 360 / 0.65355945,
  miranda: 360 / 254.6906892,
  ariel: 360 / 142.8356681,
  umbriel: 360 / 86.8688923,
  titania: 360 / 41.3514316,
  oberon: 360 / 26.7394932,
  proteus: 360 / 320.7654228,
  triton: 360 / 61.2572637,
  dimorphos: 11.372 / 24,
  charon: 360 / 56.3625225,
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

/** Solve Kepler's hyperbolic equation e*sinh(H) - H = M_h for hyperbolic
 * trajectories (e > 1) using Halley's method. */
export function solveHyperbolicKepler(meanAnomalyRad: number, e: number): number {
  const mh = meanAnomalyRad
  let H = Math.abs(mh) < 5 * e
    ? Math.asinh(mh / e)
    : Math.sign(mh) * Math.log(2 * Math.abs(mh) / e + 1.8)
  for (let i = 0; i < 24; i++) {
    const sh = Math.sinh(H), ch = Math.cosh(H)
    const f = e * sh - H - mh
    const fp = e * ch - 1
    const fpp = e * sh
    const delta = f / (fp - 0.5 * f * fpp / fp)
    H -= delta
    if (Math.abs(delta) < 1e-12) break
  }
  return H
}

function perifocalToScene(xp: number, yp: number, incRad: number, nodeRad: number, omegaRad: number): Vec3 {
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

function eclipticToScene(a: number, e: number, incRad: number, nodeRad: number, omegaRad: number, E: number): Vec3 {
  const xp = a * (Math.cos(E) - e)
  const yp = a * Math.sqrt(Math.max(0, 1 - e * e)) * Math.sin(E)
  return perifocalToScene(xp, yp, incRad, nodeRad, omegaRad)
}

/** Evaluate heliocentric J2000 scene coordinates from osculating Keplerian elements
 * (supports both elliptical 0 <= e < 1 and hyperbolic e > 1 trajectories). */
export function heliocentricKeplerianPosition(el: HeliocentricElements, date: Date, eccentricOffsetRad = 0): Vec3 {
  const jd = julianDate(date)
  if (el.e > 1) {
    const absA = el.q !== undefined ? el.q / (el.e - 1) : Math.abs(el.a)
    const meanMotionRad = GAUSS_K_RAD_PER_DAY / (absA * Math.sqrt(absA))
    const mh = el.tpJd !== undefined
      ? meanMotionRad * (jd - el.tpJd)
      : el.ma * DEG + meanMotionRad * (jd - (el.epochJd ?? 2451545))
    const H = solveHyperbolicKepler(mh, el.e) + eccentricOffsetRad
    const xp = absA * (el.e - Math.cosh(H))
    const yp = absA * Math.sqrt(el.e * el.e - 1) * Math.sinh(H)
    return perifocalToScene(xp, yp, el.i * DEG, el.om * DEG, el.w * DEG)
  }
  const a = el.q !== undefined && el.a <= 0 ? el.q / (1 - el.e) : el.a
  const meanMotionDeg = GAUSS_K_DEG_PER_DAY / (a * Math.sqrt(a))
  const meanAnomaly = el.tpJd !== undefined
    ? ((meanMotionDeg * (jd - el.tpJd)) % 360) * DEG
    : ((el.ma + meanMotionDeg * (jd - (el.epochJd ?? 2451545))) % 360) * DEG
  const E = solveEllipticalKepler(meanAnomaly, el.e) + eccentricOffsetRad
  return eclipticToScene(a, el.e, el.i * DEG, el.om * DEG, el.w * DEG, E)
}

/** Evaluate a bounded open hyperbolic trajectory arc (in scene AU) sweeping
 * from inbound maxRadiusAu through perihelion to outbound maxRadiusAu. */
export function hyperbolicOrbitPath(el: HeliocentricElements, date: Date, samples = 240, maxRadiusAu = 50): Vec3[] {
  const absA = el.q !== undefined ? el.q / (el.e - 1) : Math.abs(el.a)
  const cur = heliocentricKeplerianPosition(el, date)
  const curR = Math.hypot(cur.x, cur.y, cur.z)
  const plotR = Math.min(95, Math.max(maxRadiusAu, curR * 1.12))
  const coshMax = Math.max(1.0001, (plotR / absA + 1) / el.e)
  const hMax = Math.acosh(coshMax)
  const inc = el.i * DEG, om = el.om * DEG, w = el.w * DEG
  const sFactor = Math.sqrt(el.e * el.e - 1)
  return Array.from({ length: samples }, (_, i) => {
    const H = -hMax + (2 * hMax * i) / (samples - 1)
    const xp = absA * (el.e - Math.cosh(H))
    const yp = absA * sFactor * Math.sinh(H)
    return perifocalToScene(xp, yp, inc, om, w)
  })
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

// Mean / osculating J2000 ecliptic Keplerian elements anchored to JPL Horizons.
const heliocentricElements: Partial<Record<BodyId, HeliocentricElements>> = {
  ceres: { a: 2.7673378, e: 0.0788201, i: 10.6478829, om: 80.9006480, w: 73.4012159, ma: 6.4423874 },
  vesta: { a: 2.3616466, e: 0.0891453, i: 7.1659611, om: 103.7744448, w: 149.9055600, ma: 340.8332060 },
  pluto: { a: 39.4777182, e: 0.2491800, i: 17.1440117, om: 110.3120124, w: 113.7346828, ma: 14.8739836 },
  eris: { a: 67.93, e: 0.4382, i: 43.93, om: 36.0, w: 150.79, ma: 211.77, epochJd: 2461200.5 },
  haumea: { a: 43.06, e: 0.1944, i: 28.21, om: 121.79, w: 240.69, ma: 223.21, epochJd: 2461200.5 },
  makemake: { a: 45.57, e: 0.1589, i: 29.03, om: 79.29, w: 297.09, ma: 169.94, epochJd: 2461200.5 },
  gonggong: { a: 66.87, e: 0.5043, i: 30.9, om: 336.84, w: 206.62, ma: 111.66, epochJd: 2461200.5 },
  quaoar: { a: 43.16, e: 0.0352, i: 7.99, om: 188.92, w: 163.21, ma: 292.85, epochJd: 2461200.5 },
  orcus: { a: 39.38, e: 0.2205, i: 20.56, om: 268.41, w: 73.57, ma: 189.1, epochJd: 2461200.5 },
  sedna: { a: 543.7, e: 0.8599, i: 11.93, om: 144.51, w: 311.1, ma: 358.6, epochJd: 2461200.5 },
  eros: { a: 1.4582779, e: 0.2228472, i: 10.8286135, om: 304.2678260, w: 178.9262236, ma: 151.7763782, epochJd: 2461360.0 },
  itokawa: { a: 1.3241457, e: 0.2801043, i: 1.6209377, om: 69.0749878, w: 162.8293918, ma: 273.8425868, epochJd: 2461360.0 },
  bennu: { a: 1.1259208, e: 0.2036708, i: 6.0329897, om: 1.9657976, w: 66.4021297, ma: 204.0465008, epochJd: 2461360.0 },
  ryugu: { a: 1.1909135, e: 0.1910385, i: 5.8664199, om: 251.2889986, w: 211.6094239, ma: 183.3048700, epochJd: 2461360.0 },
  didymos: { a: 1.6427403, e: 0.3830972, i: 3.4137718, om: 72.9847658, w: 319.5770760, ma: 335.5283285, epochJd: 2461360.0 },
  lutetia: { a: 2.4345812, e: 0.1647827, i: 3.0643478, om: 80.8380294, w: 249.8554529, ma: 340.1796739, epochJd: 2461360.0 },
  steins: { a: 2.3632726, e: 0.1468337, i: 9.9245076, om: 55.2936612, w: 251.4207918, ma: 318.6953248, epochJd: 2461360.0 },
  arrokoth: { a: 44.0554191, e: 0.0352105, i: 2.4512942, om: 159.0228729, w: 188.2322189, ma: 312.0967334, epochJd: 2461360.0 },
  apophis: { a: 0.9223300, e: 0.1911795, i: 3.3410903, om: 203.8922988, w: 126.6839684, ma: 352.7996971, epochJd: 2461360.0 },
  pallas: { a: 2.7692520, e: 0.2307214, i: 34.9344858, om: 172.8875819, w: 310.9976679, ma: 288.3304074, epochJd: 2461360.0 },
  juno: { a: 2.6709150, e: 0.2556398, i: 12.9872757, om: 169.8090980, w: 247.9011514, ma: 298.7349411, epochJd: 2461360.0 },
  hygiea: { a: 3.1501973, e: 0.1058608, i: 3.8245412, om: 283.0819880, w: 312.6341313, ma: 279.8690021, epochJd: 2461360.0 },
  psyche: { a: 2.9259334, e: 0.1356191, i: 3.1017393, om: 149.9554727, w: 230.1118506, ma: 111.0392252, epochJd: 2461360.0 },
  kleopatra: { a: 2.7953702, e: 0.2501018, i: 13.1150308, om: 215.3044275, w: 179.7652008, ma: 293.4968672, epochJd: 2461360.0 },
  churyumov: { a: 3.4622495, e: 0.6409081, i: 7.040295, om: 50.135574, w: 12.798250, ma: 8.859927, epochJd: 2457305.5, q: 1.2432656, tpJd: 2457247.58866 },
  tempel1: { a: 3.1460931, e: 0.5096960, i: 10.473459, om: 68.753115, w: 179.197925, ma: 337.467965, epochJd: 2457475.5, q: 1.5425422, tpJd: 2457603.07151 },
  hartley2: { a: 3.4756525, e: 0.6935979, i: 13.599468, om: 219.742174, w: 181.321844, ma: 251.782173, epochJd: 2457152.5, q: 1.0649474, tpJd: 2457863.95798 },
  wild2: { a: 3.4497456, e: 0.5373989, i: 3.237004, om: 136.110221, w: 41.725231, ma: 187.596681, epochJd: 2458808.5, q: 1.5958561, tpJd: 2459929.28458 },
  borrelly: { a: 3.6069613, e: 0.6379052, i: 29.317423, om: 74.298103, w: 351.863257, ma: 313.129553, epochJd: 2459286.5, q: 1.3060621, tpJd: 2459612.26713 },
  halley: { a: 17.9286350, e: 0.9679360, i: 162.190530, om: 59.098947, w: 112.241431, ma: 274.382337, epochJd: 2439875.5, q: 0.5748638, tpJd: 2446469.97362 },
  encke: { a: 2.2182625, e: 0.8470390, i: 11.341323, om: 334.013413, w: 187.281534, ma: 130.204103, epochJd: 2460676.5, q: 0.3393076, tpJd: 2460240.04445 },
  sw1: { a: 6.0459766, e: 0.0447981, i: 9.364771, om: 312.390917, w: 50.662700, ma: 84.635081, epochJd: 2459866.5, q: 5.7751280, tpJd: 2458589.92591 },
  oumuamua: { a: -1.2723450, e: 1.2011338, i: 122.741706, om: 24.596910, w: 241.810536, ma: 51.157620, epochJd: 2458080.5, q: 0.2559116, tpJd: 2458006.00732 },
  borisov: { a: -0.8514923, e: 3.3564758, i: 44.052642, om: 308.147729, w: 209.123686, ma: 34.429470, epochJd: 2458853.5, q: 2.0065209, tpJd: 2458826.05285 },
  atlas3i: { a: -0.2638835, e: 6.1234674, i: 175.240312, om: 323.025178, w: 128.796943, ma: 2636.109242, epochJd: 2461340.5, q: 1.3519986, tpJd: 2460977.94180 },
}

function planetPosition(id: BodyId, date: Date, eccentricOffsetRad = 0): Vec3 {
  const helio = heliocentricElements[id]
  if (helio) return heliocentricKeplerianPosition(helio, date, eccentricOffsetRad)
  const entry = elements[id]
  const t = (julianDate(date) - 2451545) / 36525
  const [a, e, inclination, longitude, perihelion, node] = entry.base.map((v, i) => v + entry.rate[i] * t)
  const meanAnomaly = ((longitude - perihelion) % 360) * DEG
  const E = solveEllipticalKepler(meanAnomaly, e) + eccentricOffsetRad
  return eclipticToScene(a, e, inclination * DEG, node * DEG, (perihelion - node) * DEG, E)
}

export function isHyperbolicBody(id: BodyId): boolean {
  const helio = heliocentricElements[id]
  return Boolean(helio && helio.e > 1)
}

/** Instantaneous heliocentric velocity vector in scene coordinates (AU/day). */
export function heliocentricVelocityAt(id: BodyId, date: Date): Vec3 {
  const dtMs = 15 * 60 * 1000 // ±15 min central difference
  const p0 = positionAt(id, new Date(date.getTime() - dtMs))
  const p1 = positionAt(id, new Date(date.getTime() + dtMs))
  const dtDays = (2 * dtMs) / 86_400_000
  return { x: (p1.x - p0.x) / dtDays, y: (p1.y - p0.y) / dtDays, z: (p1.z - p0.z) / dtDays }
}

// Trace one orbit using uniform eccentric-anomaly steps so eccentric perihelia stay smooth,
// or an open bounded hyperbolic arc for interstellar visitors (e > 1).
export function orbitPathAt(id: BodyId, date: Date, samples = 240): Vec3[] {
  const helio = heliocentricElements[id]
  if (helio && helio.e > 1) return hyperbolicOrbitPath(helio, date, samples)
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

/** Heliocentric orbit point displaced along the orbit by an eccentric (or
 * hyperbolic) anomaly offset from the body's position at `date`. Offset 0 is
 * exactly the body's current heliocentric position. */
export function heliocentricOrbitPoint(id: BodyId, date: Date, anomalyOffsetRad: number): Vec3 {
  return planetPosition(id, date, anomalyOffsetRad)
}

/** Anomaly-offset range spanned by a heliocentric orbit line, relative to the
 * body's current anomaly. Closed ellipses span one revolution; hyperbolic
 * visitors span the same bounded arc as hyperbolicOrbitPath. */
export function heliocentricOrbitRange(id: BodyId, date: Date, maxRadiusAu = 50): { closed: boolean; lo: number; hi: number } {
  const el = heliocentricElements[id]
  if (!el || el.e <= 1) return { closed: true, lo: -Math.PI, hi: Math.PI }
  const absA = el.q !== undefined ? el.q / (el.e - 1) : Math.abs(el.a)
  const cur = heliocentricKeplerianPosition(el, date)
  const curR = Math.hypot(cur.x, cur.y, cur.z)
  const plotR = Math.min(95, Math.max(maxRadiusAu, curR * 1.12))
  const hMax = Math.acosh(Math.max(1.0001, (plotR / absA + 1) / el.e))
  const meanMotionRad = GAUSS_K_RAD_PER_DAY / (absA * Math.sqrt(absA))
  const jd = julianDate(date)
  const mh = el.tpJd !== undefined ? meanMotionRad * (jd - el.tpJd) : el.ma * DEG + meanMotionRad * (jd - (el.epochJd ?? 2451545))
  const h = solveHyperbolicKepler(mh, el.e)
  return { closed: false, lo: Math.min(0, -hMax - h), hi: Math.max(0, hMax - h) }
}

/** Parent-relative scene offset (AU) of a built-in satellite. */
export function satelliteOffsetAt(id: BodyId, date: Date): Vec3 {
  if (id === 'moon') return moonOffset(date)
  if (Object.hasOwn(keplerianSatelliteOrbits, id)) return keplerianSatelliteOffset(keplerianSatelliteOrbits[id as keyof typeof keplerianSatelliteOrbits], date)
  if (Object.hasOwn(meanSatelliteOrbits, id)) return meanSatelliteOffset(id as keyof typeof meanSatelliteOrbits, date)
  const p = positionAt(id, date), q = positionAt(parentOf(id), date)
  return { x: p.x - q.x, y: p.y - q.y, z: p.z - q.z }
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

export function charonOffset(date: Date): Vec3 {
  return meanSatelliteOffset('charon', date)
}

export function mirandaOffset(date: Date): Vec3 {
  return keplerianSatelliteOffset(keplerianSatelliteOrbits.miranda, date)
}

export function arielOffset(date: Date): Vec3 {
  return meanSatelliteOffset('ariel', date)
}

export function umbrielOffset(date: Date): Vec3 {
  return meanSatelliteOffset('umbriel', date)
}

export function titaniaOffset(date: Date): Vec3 {
  return meanSatelliteOffset('titania', date)
}

export function oberonOffset(date: Date): Vec3 {
  return meanSatelliteOffset('oberon', date)
}

export function tritonOffset(date: Date): Vec3 {
  return keplerianSatelliteOffset(keplerianSatelliteOrbits.triton, date)
}

export function phobosOffset(date: Date): Vec3 {
  return meanSatelliteOffset('phobos', date)
}

export function deimosOffset(date: Date): Vec3 {
  return meanSatelliteOffset('deimos', date)
}

export function dimorphosOffset(date: Date): Vec3 {
  return meanSatelliteOffset('dimorphos', date)
}

type MeanSatelliteOrbit = {
  radiusKm: number
  phase: number
  rate: number
  ra: readonly [number, number]
  dec: readonly [number, number]
  libration?: { ampDeg: number; phaseDeg: number; rateDegPerCentury: number }
}

const meanSatelliteOrbits: Record<'ariel' | 'callisto' | 'charon' | 'deimos' | 'dimorphos' | 'dione' | 'enceladus' | 'europa' | 'ganymede' | 'io' | 'mimas' | 'oberon' | 'phobos' | 'rhea' | 'tethys' | 'titan' | 'titania' | 'umbriel', MeanSatelliteOrbit> = {
  ariel: { radiusKm: 190936.5, phase: 156.88567315, rate: -142.835661127, ra: [257.311, 0], dec: [-15.175, 0] },
  callisto: { radiusKm: 1882700, phase: -98.7920553538917, rate: 21.5710715, ra: [268.72, -.009], dec: [64.83, .003] },
  charon: { radiusKm: 19595.76, phase: 124.13049293493259, rate: 56.3625225, ra: [132.993, 0], dec: [-6.163, 0] },
  deimos: { radiusKm: 23449.94, phase: 78.56674145, rate: 285.161883620, ra: [317.68143, -0.1061], dec: [52.88650, -0.0609] },
  dimorphos: { radiusKm: 1.189, phase: 42.0, rate: 360 / (11.372 / 24), ra: [310.0, 0], dec: [-84.0, 0] },
  dione: { radiusKm: 377415, phase: -3.32137783180227, rate: 131.5349316, ra: [40.66, -.036], dec: [83.52, -.004] },
  enceladus: { radiusKm: 238037, phase: 2.4017741738546037, rate: 262.7318996, ra: [40.66, -.036], dec: [83.52, -.004] },
  europa: { radiusKm: 671100, phase: 34.15058196604563, rate: 101.3747235, ra: [268.08, -.009], dec: [64.51, .003] },
  ganymede: { radiusKm: 1070400, phase: 41.49951523423481, rate: 50.3176081, ra: [268.20, -.009], dec: [64.57, .003] },
  io: { radiusKm: 421700, phase: -160.28193631371676, rate: 203.4889538, ra: [268.05, -.009], dec: [64.50, .003] },
  mimas: { radiusKm: 185539, phase: -21.09813120090303, rate: 381.9945550, ra: [40.66, -.036], dec: [83.52, -.004], libration: { ampDeg: -44.85, phaseDeg: 316.45, rateDegPerCentury: 506.2 } },
  oberon: { radiusKm: 583776.8, phase: 7.49751282, rate: -26.739479313, ra: [257.311, 0], dec: [-15.175, 0] },
  phobos: { radiusKm: 9394.14, phase: 39.91388797, rate: 1128.844555464, ra: [317.68143, -0.1061], dec: [52.88650, -0.0609] },
  rhea: { radiusKm: 527068, phase: -127.66382929224043, rate: 79.6900478, ra: [40.38, -.036], dec: [83.55, -.004] },
  tethys: { radiusKm: 294672, phase: 8.50071590405000, rate: 190.6979085, ra: [40.66, -.036], dec: [83.52, -.004], libration: { ampDeg: 2.23, phaseDeg: 316.45, rateDegPerCentury: 506.2 } },
  titan: { radiusKm: 1221870, phase: -170.44067935680155, rate: 22.5769768, ra: [39.4827, 0], dec: [83.4279, 0] },
  titania: { radiusKm: 436303.1, phase: 78.36495559, rate: -41.351413574, ra: [257.311, 0], dec: [-15.175, 0] },
  umbriel: { radiusKm: 265362.5, phase: 108.94204038, rate: -86.868862777, ra: [257.311, 0], dec: [-15.175, 0] },
}

const keplerianSatelliteOrbits: Record<
  'amalthea' | 'thebe' | 'janus' | 'epimetheus' | 'hyperion' | 'iapetus' | 'phoebe' | 'miranda' | 'proteus' | 'triton',
  KeplerianSatelliteOrbit
> = {
  // Inner Jovian moons fitted to JPL Horizons JUP365 across 1990–2040.
  amalthea: {
    aKm: 181019.82, e: 0.000000, incDeg: 0.2388,
    nodeDeg: 308.8890, nodeRateDegPerDay: -0.0137487,
    argPeriDeg: 289.0277, argPeriRateDegPerDay: 0.0372724,
    ma0Deg: 175.4563, rateDegPerDay: 722.60823019,
    ra: [268.100, 0], dec: [64.500, 0],
  },
  thebe: {
    aKm: 221987.26, e: 0.012050, incDeg: 0.9248,
    nodeDeg: 342.1703, nodeRateDegPerDay: 0.0104042,
    argPeriDeg: 45.9548, argPeriRateDegPerDay: -0.0186564,
    ma0Deg: 160.7847, rateDegPerDay: 533.70851828,
    ra: [268.100, 0], dec: [64.500, 0],
  },
  // Co-orbital Saturnian ring-edge moons anchored to JPL Horizons SAT441 around 2026
  // (Janus and Epimetheus swap inner/outer horseshoe tracks every ~4 years).
  janus: {
    aKm: 151069.85, e: 0.008086, incDeg: 0.0810,
    nodeDeg: 282.6294, nodeRateDegPerDay: -0.0186592,
    argPeriDeg: 0.1984, argPeriRateDegPerDay: 0.0412708,
    ma0Deg: 261.3999, rateDegPerDay: 518.18943169,
    epochJd: 2461360.0,
    ra: [40.589, -0.036], dec: [83.537, -0.004],
  },
  epimetheus: {
    aKm: 151169.34, e: 0.004802, incDeg: 0.0113,
    nodeDeg: 9.0742, nodeRateDegPerDay: 0.0245106,
    argPeriDeg: 22.1414, argPeriRateDegPerDay: 0.0189004,
    ma0Deg: 226.2956, rateDegPerDay: 518.41687343,
    epochJd: 2461360.0,
    ra: [40.589, -0.036], dec: [83.537, -0.004],
  },
  // 4:3 resonant eccentric orbit with retrograde apsidal precession fitted to SAT441 (1990–2040).
  hyperion: {
    aKm: 1490518.45, e: 0.132180, incDeg: 0.0000,
    nodeDeg: 55.2937, nodeRateDegPerDay: 0.0054532,
    argPeriDeg: 187.2811, argPeriRateDegPerDay: -0.0575661,
    ma0Deg: 50.1577, rateDegPerDay: 16.97134786,
    ra: [40.589, -0.036], dec: [83.537, -0.004],
  },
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
  // Distant retrograde eccentric orbit around Saturn fitted to SAT441 (1990–2040, < 3.2% of a).
  phoebe: {
    aKm: 12948548.43, e: 0.167623, incDeg: 175.1556,
    nodeDeg: 240.8924, nodeRateDegPerDay: 0.0013748,
    argPeriDeg: 339.6672, argPeriRateDegPerDay: 0.0020017,
    ma0Deg: 56.0159, rateDegPerDay: 0.65355945,
    ra: [276.000, 0], dec: [67.500, 0],
  },
  // 4.4 deg inclined orbit around Uranus's equator (i ~ 175.6 deg around IAU north pole) with
  // secular nodal precession anchored to JPL Horizons URA111 across 1900–2049 (< 2,000 km envelope).
  miranda: {
    aKm: 129854.3,
    e: 0.0013,
    incDeg: 175.6382,
    nodeDeg: 260.1726,
    nodeRateDegPerDay: 0.05525796,
    argPeriDeg: 0,
    ma0Deg: 48.150289,
    rateDegPerDay: 254.74592882,
    ra: [257.311, 0],
    dec: [-15.175, 0],
  },
  // Inner equatorial Neptunian moon fitted to NEP098 across 1990–2040 (< 120 km envelope!).
  proteus: {
    aKm: 117646.78, e: 0.000489, incDeg: 1.0488,
    nodeDeg: 358.6611, nodeRateDegPerDay: 0.0012833,
    argPeriDeg: 18.5137, argPeriRateDegPerDay: 0.0757633,
    ma0Deg: 256.9363, rateDegPerDay: 320.68858791,
    ra: [299.360, 0], dec: [43.460, 0],
  },
  // 156.8 deg retrograde inclined orbit around Neptune's equator with ~685-year nodal precession
  // anchored to JPL Horizons NEP097 across 1900–2049 (< 100 km envelope on a 354,759 km orbit).
  triton: {
    aKm: 354738.4,
    e: 0.000016,
    incDeg: 156.8248,
    nodeDeg: 177.8114,
    nodeRateDegPerDay: 0.00143947,
    argPeriDeg: 0,
    ma0Deg: 58.548565,
    rateDegPerDay: 61.25869950,
    ra: [299.36, 0],
    dec: [43.46, 0],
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
