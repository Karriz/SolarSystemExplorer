import * as THREE from 'three'
import { AU_KM, giantBodies, giantPlanetProfiles, type GiantBody } from './giantPlanetProfiles.ts'
import { giantRingOpticalDepthKm } from './GiantPlanetRenderer.ts'
import type { BodyId } from './ephemeris.ts'

const PARTICLE_COUNT = 1600
const TIER0_COUNT = 800

type RingParticleStyle = {
  ringId: number
  /** Base linear sRGB colors of ring ice/gravel chunks. */
  colorA: readonly [number, number, number]
  colorB: readonly [number, number, number]
  /** Specular frost glint strength (higher for Saturn's water-ice chunks, low for dusty rings). */
  specStrength: number
  /** Typical ring slab half-thickness (km). Saturn's real main rings are ~0.015–0.05 km thick. */
  halfThicknessKm: number
  /** Horizontal toroidal wrap cell width (km) right inside the ring plane (Tier 0). */
  baseCellKm: number
  /** Minimum optical depth required to spawn particles. */
  minTau: number
  /** Optical depth at which particle field reaches full density. */
  fullTau: number
  /** Physical ring radial span [inner, outer] in km. */
  ringInnerKm: number
  ringOuterKm: number
  /** Radial camera activation envelope (km) — wider than the ring itself so approaching the edge works. */
  minCamKm: number
  maxCamKm: number
  /** Maximum vertical distance from ring plane (km) where particles remain visible. */
  activateAltKm: number
}

export const RING_PARTICLE_STYLES: Record<GiantBody, RingParticleStyle> = {
  saturn: {
    ringId: 0,
    colorA: [1.0, 0.94, 0.82],
    colorB: [0.46, 0.40, 0.31],
    specStrength: 0.72,
    halfThicknessKm: 0.045,
    baseCellKm: 0.45,
    minTau: 0.02,
    fullTau: 0.45,
    ringInnerKm: 74658,
    ringOuterKm: 136780,
    minCamKm: 56000,
    maxCamKm: 195000,
    activateAltKm: 18000,
  },
  uranus: {
    ringId: 1,
    colorA: [0.50, 0.54, 0.62],
    colorB: [0.20, 0.23, 0.28],
    specStrength: 0.22,
    halfThicknessKm: 0.09,
    baseCellKm: 0.65,
    minTau: 0.006,
    fullTau: 0.18,
    ringInnerKm: 37500,
    ringOuterKm: 51800,
    minCamKm: 30000,
    maxCamKm: 68000,
    activateAltKm: 6000,
  },
  neptune: {
    ringId: 2,
    colorA: [0.52, 0.58, 0.66],
    colorB: [0.22, 0.26, 0.33],
    specStrength: 0.22,
    halfThicknessKm: 0.14,
    baseCellKm: 0.85,
    minTau: 0.005,
    fullTau: 0.06,
    ringInnerKm: 40500,
    ringOuterKm: 63800,
    minCamKm: 34000,
    maxCamKm: 80000,
    activateAltKm: 7000,
  },
  jupiter: {
    ringId: 3,
    colorA: [0.68, 0.55, 0.44],
    colorB: [0.30, 0.24, 0.18],
    specStrength: 0.12,
    halfThicknessKm: 0.35,
    baseCellKm: 1.4,
    minTau: 0.003,
    fullTau: 0.028,
    ringInnerKm: 92000,
    ringOuterKm: 226000,
    minCamKm: 80000,
    maxCamKm: 250000,
    activateAltKm: 14000,
  },
}

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6D2B79F5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Build a single static BufferGeometry containing PARTICLE_COUNT unique jagged
 * angular gravel/boulder chunks (12-triangle irregular polyhedra) so the entire
 * ring field renders in 1 standard drawArrays call with zero InstancedMesh or
 * attribute-divisor driver quirks, and every chunk has its own unique silhouette. */
function buildRingRockFieldGeometry(): THREE.BufferGeometry {
  const template = new THREE.OctahedronGeometry(1, 0)
  const tplPos = template.getAttribute('position')
  const vertsPerRock = tplPos.count // 24 vertices (8 flat triangular facets)
  const totalVerts = PARTICLE_COUNT * vertsPerRock

  const positions = new Float32Array(totalVerts * 3)
  const normals = new Float32Array(totalVerts * 3)
  const seedPos = new Float32Array(totalVerts * 4)
  const props = new Float32Array(totalVerts * 4)

  const rand = mulberry32(0x71a6b04d)
  const p0 = new THREE.Vector3(), p1 = new THREE.Vector3(), p2 = new THREE.Vector3()
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), fn = new THREE.Vector3()

  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const tier = i < TIER0_COUNT ? 0 : 1
    const localIdx = tier === 0 ? i : i - TIER0_COUNT
    const tierCount = tier === 0 ? TIER0_COUNT : PARTICLE_COUNT - TIER0_COUNT

    const su = rand()
    const sv = rand()
    const sw = (rand() + rand() + rand()) / 1.5 - 1.0
    // Power-law size distribution with plenty of clearly readable medium/large angular chunks
    const sizeRand = Math.pow(rand(), 1.85)
    const shadeRand = rand()
    const densityThreshold = localIdx / tierCount
    const spinPhase = rand() * Math.PI * 2

    // Unique per-chunk angular boulder deformation (6 cardinal vertex radii + aspect)
    const sx = 0.72 + rand() * 0.56
    const sy = 0.58 + rand() * 0.44
    const sz = 0.74 + rand() * 0.56
    const phA = rand() * Math.PI * 2
    const phB = rand() * Math.PI * 2

    const baseV = i * vertsPerRock
    for (let f = 0; f < vertsPerRock; f += 3) {
      for (let k = 0; k < 3; k++) {
        const vi = f + k
        const tx = tplPos.getX(vi), ty = tplPos.getY(vi), tz = tplPos.getZ(vi)
        const jitter = 0.78 + 0.30 * Math.sin(tx * 4.1 + ty * 3.3 + phA) * Math.cos(tz * 3.9 - tx * 2.7 + phB)
        const target = k === 0 ? p0 : k === 1 ? p1 : p2
        target.set(tx * sx * jitter, ty * sy * jitter, tz * sz * jitter)
      }
      e1.subVectors(p1, p0)
      e2.subVectors(p2, p0)
      fn.crossVectors(e1, e2).normalize()

      const pts = [p0, p1, p2]
      for (let k = 0; k < 3; k++) {
        const out = baseV + f + k
        const pt = pts[k]
        positions[out * 3] = pt.x
        positions[out * 3 + 1] = pt.y
        positions[out * 3 + 2] = pt.z
        normals[out * 3] = fn.x
        normals[out * 3 + 1] = fn.y
        normals[out * 3 + 2] = fn.z
        seedPos[out * 4] = su
        seedPos[out * 4 + 1] = sv
        seedPos[out * 4 + 2] = sw
        seedPos[out * 4 + 3] = tier
        props[out * 4] = sizeRand
        props[out * 4 + 1] = shadeRand
        props[out * 4 + 2] = densityThreshold
        props[out * 4 + 3] = spinPhase
      }
    }
  }

  template.dispose()
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
  geo.setAttribute('aSeedPos', new THREE.BufferAttribute(seedPos, 4))
  geo.setAttribute('aProps', new THREE.BufferAttribute(props, 4))
  return geo
}

/** Check whether a point in body-local km sits in the planet's ellipsoidal shadow. */
function planetLitFactor(localKm: THREE.Vector3, sunLocal: THREE.Vector3, eqKm: number, polKm: number): number {
  const ox = localKm.x / eqKm, oy = localKm.y / polKm, oz = localKm.z / eqKm
  const dx = sunLocal.x / eqKm, dy = sunLocal.y / polKm, dz = sunLocal.z / eqKm
  const a = dx * dx + dy * dy + dz * dz
  const b = ox * dx + oy * dy + oz * dz
  const c = ox * ox + oy * oy + oz * oz - 1
  const disc = b * b - a * c
  if (disc < 0) return 1
  const t2 = (-b + Math.sqrt(disc)) / a
  return t2 > 0 ? 0.04 : 1.0
}

/** Sample ring optical depth across the camera's active wrap reach so empty gaps
 * (e.g. deep inside Cassini Division at close range) cull completely, while
 * approaching a ring edge or skimming over the rings activates cleanly. */
function maxRingTauInReach(id: GiantBody, camKm: THREE.Vector3, forwardXZ: THREE.Vector2, reachKm: number): number {
  const r0 = Math.hypot(camKm.x, camKm.z)
  const theta0 = Math.atan2(camKm.z, camKm.x)
  let best = giantRingOpticalDepthKm(id, r0, theta0)
  if (reachKm <= 1) return best
  const steps = 8
  for (let i = 1; i <= steps; i++) {
    const f = (i / steps) * reachKm
    const sx = camKm.x + forwardXZ.x * f
    const sz = camKm.z + forwardXZ.y * f
    const t = giantRingOpticalDepthKm(id, Math.hypot(sx, sz), Math.atan2(sz, sx))
    if (t > best) best = t
  }
  return best
}

/** Single-draw-call two-tier GPU ring boulder/gravel field that activates
 * whenever the camera approaches, skims, or clips into Jupiter's, Saturn's,
 * Uranus's, or Neptune's ring planes.
 * - Tier 0 wraps tightly around the camera for dense 3D close-up boulders.
 * - Tier 1 shifts forward along the camera's horizontal ring-plane view so
 *   grazing/skimming views across the rings toward the planet fill the entire
 *   visible ring sheet with sparkling sunlit gravel and per-boulder shadows.
 * Uses float64 camera-relative toroidal wrapping for zero float32 jitter at 10–30 AU. */
export class RingParticlesRenderer {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>
  readonly count = PARTICLE_COUNT
  private readonly inverse = new THREE.Quaternion()
  private readonly planetPos = new THREE.Vector3()
  private readonly camLocalKm = new THREE.Vector3()
  private readonly camForward = new THREE.Vector3()
  private readonly forwardXZ = new THREE.Vector2(1, 0)
  private readonly sunLocal = new THREE.Vector3()
  private readonly uniforms = {
    uCellPhase0Km: { value: new THREE.Vector3() },
    uCellPhase1Km: { value: new THREE.Vector3() },
    uShift1XZ: { value: new THREE.Vector2() },
    uCamLocalKm: { value: new THREE.Vector3() },
    uCell0Km: { value: 0.45 },
    uCell1Km: { value: 3.0 },
    uHalfThickKm: { value: 0.045 },
    uPlaneBias0Km: { value: 0 },
    uPlaneBias1Km: { value: 0 },
    uNearFadeKm: { value: 0.002 },
    uSize0Km: { value: new THREE.Vector2(0.0008, 0.0055) },
    uSize1Km: { value: new THREE.Vector2(0.0025, 0.016) },
    uRingId: { value: 0 },
    uTauRange: { value: new THREE.Vector2(0.02, 0.45) },
    uPlanetAxesKm: { value: new THREE.Vector2(60268, 54364) },
    uOpacity: { value: 0 },
    uSunLocal: { value: new THREE.Vector3(1, 0, 0) },
    uLit: { value: 1 },
    uSpecStrength: { value: 0.72 },
    uColorA: { value: new THREE.Color(1.0, 0.94, 0.82) },
    uColorB: { value: new THREE.Color(0.46, 0.40, 0.31) },
    uTime: { value: 0 },
  }
  private activePlanet: GiantBody | null = null
  private nearAu: number | null = null
  private disposed = false

  constructor() {
    const geo = buildRingRockFieldGeometry()

    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: true,
      depthTest: true,
      vertexShader: /* glsl */`
        attribute vec4 aSeedPos;
        attribute vec4 aProps;
        uniform vec3 uCellPhase0Km;
        uniform vec3 uCellPhase1Km;
        uniform vec2 uShift1XZ;
        uniform vec3 uCamLocalKm;
        uniform float uCell0Km;
        uniform float uCell1Km;
        uniform float uHalfThickKm;
        uniform float uPlaneBias0Km;
        uniform float uPlaneBias1Km;
        uniform float uNearFadeKm;
        uniform vec2 uSize0Km;
        uniform vec2 uSize1Km;
        uniform float uRingId;
        uniform vec2 uTauRange;
        uniform vec2 uPlanetAxesKm;
        uniform vec3 uSunLocal;
        uniform float uTime;
        varying vec3 vNormalLocal;
        varying vec3 vViewDirLocal;
        varying float vShade;
        varying float vFade;
        varying float vLit;

        mat3 rotY(float a) { float c=cos(a), s=sin(a); return mat3(c,0.0,s, 0.0,1.0,0.0, -s,0.0,c); }
        mat3 rotX(float a) { float c=cos(a), s=sin(a); return mat3(1.0,0.0,0.0, 0.0,c,-s, 0.0,s,c); }

        float ringTauKm(float km, float theta) {
          if (uRingId < 0.5) {
            // Saturn: C, B, Cassini Division, A + Encke Gap
            if (km < 74658.0 || km > 136780.0) return 0.0;
            if (km < 91975.0) return 0.14;
            if (km < 117507.0) return 1.5;
            if (km < 122340.0) return 0.0;
            if (abs(km - 133590.0) < 160.0) return 0.05;
            return 0.65;
          }
          if (uRingId < 1.5) {
            // Uranus: Zeta + main narrow dark rings including eccentric Epsilon
            if (km < 37500.0 || km > 51800.0) return 0.0;
            float tau = (km >= 37850.0 && km <= 41350.0) ? 0.014 : 0.0;
            float epsHalf = 28.0 + 38.0 * (0.5 + 0.5 * cos(theta));
            float dEps = abs(km - 51149.0) / epsHalf;
            if (dEps < 2.6) tau += 0.52 * exp(-dEps * dEps);
            float dEta = abs(km - 47176.0) / 140.0;
            if (dEta < 2.6) tau += 0.14 * exp(-dEta * dEta);
            float dGam = abs(km - 47627.0) / 110.0;
            if (dGam < 2.6) tau += 0.22 * exp(-dGam * dGam);
            float dDel = abs(km - 48300.0) / 110.0;
            if (dDel < 2.6) tau += 0.20 * exp(-dDel * dDel);
            float dAlp = abs(km - 44718.0) / 110.0;
            if (dAlp < 2.6) tau += 0.16 * exp(-dAlp * dAlp);
            float dBet = abs(km - 45661.0) / 110.0;
            if (dBet < 2.6) tau += 0.15 * exp(-dBet * dBet);
            float dSix = abs(km - 42200.0) / 480.0;
            if (dSix < 2.2) tau += 0.09 * exp(-dSix * dSix);
            return tau;
          }
          if (uRingId < 2.5) {
            // Neptune: Galle, Le Verrier, Lassell, Arago, Adams + bright arcs
            if (km < 40500.0 || km > 63800.0) return 0.0;
            float tau = (km >= 40900.0 && km <= 42900.0) ? 0.016 : 0.0;
            if (km >= 53200.0 && km <= 57200.0) tau += 0.012;
            float dLev = abs(km - 53200.0) / 160.0;
            if (dLev < 2.5) tau += 0.055 * exp(-dLev * dLev);
            float dAra = abs(km - 57200.0) / 130.0;
            if (dAra < 2.5) tau += 0.032 * exp(-dAra * dAra);
            float dAdm = abs(km - 62932.0) / 180.0;
            if (dAdm < 2.6) {
              float dArc = atan(sin(theta - 0.56), cos(theta - 0.56));
              float arcBoost = 1.0 + 2.8 * exp(-(dArc / 0.22) * (dArc / 0.22));
              tau += 0.045 * arcBoost * exp(-dAdm * dAdm);
            }
            return tau;
          }
          // Jupiter: Halo, Main, Amalthea & Thebe gossamer rings
          if (km < 92000.0 || km > 226000.0) return 0.0;
          float tau = 0.0;
          if (km <= 122500.0) tau += 0.010 * sin(((km - 92000.0) / 30500.0) * 3.14159265);
          else if (km <= 129000.0) tau += 0.032;
          else if (km <= 181400.0) tau += 0.011 * (1.0 - (km - 129000.0) / 52400.0 * 0.65);
          else tau += 0.0045 * (1.0 - (km - 181400.0) / 44600.0 * 0.8);
          return tau;
        }

        float boulderLit(vec3 bodyKm) {
          vec3 o = vec3(bodyKm.x / uPlanetAxesKm.x, bodyKm.y / uPlanetAxesKm.y, bodyKm.z / uPlanetAxesKm.x);
          vec3 d = vec3(uSunLocal.x / uPlanetAxesKm.x, uSunLocal.y / uPlanetAxesKm.y, uSunLocal.z / uPlanetAxesKm.x);
          float a = dot(d, d);
          float b = dot(o, d);
          float c = dot(o, o) - 1.0;
          float disc = b * b - a * c;
          if (disc < 0.0) return 1.0;
          float t2 = (-b + sqrt(disc)) / a;
          return t2 > 0.0 ? 0.04 : 1.0;
        }

        void main() {
          bool isTier1 = aSeedPos.w > 0.5;
          float cellKm = isTier1 ? uCell1Km : uCell0Km;
          vec3 phaseKm = isTier1 ? uCellPhase1Km : uCellPhase0Km;
          vec2 shiftXZ = isTier1 ? uShift1XZ : vec2(0.0);
          float planeBiasKm = isTier1 ? uPlaneBias1Km : uPlaneBias0Km;
          vec2 sizeRange = isTier1 ? uSize1Km : uSize0Km;

          // Toroidal wrap in float32 relative to float64-wrapped phaseKm -> zero jitter!
          vec2 localWrapXZ = (fract(aSeedPos.xy - phaseKm.xz / cellKm + 0.5) - 0.5) * cellKm;
          vec2 centerXZ = localWrapXZ + shiftXZ;
          float yKm = aSeedPos.z * uHalfThickKm + planeBiasKm - phaseKm.y;
          vec3 centerKm = vec3(centerXZ.x, yKm, centerXZ.y);

          // Per-boulder radial ring-band & gap masking (carves Cassini Division, Encke Gap, sharp edges!)
          vec3 bodyKm = uCamLocalKm + centerKm;
          float boulderRKm = length(bodyKm.xz);
          float boulderTheta = atan(bodyKm.z, bodyKm.x);
          float tau = ringTauKm(boulderRKm, boulderTheta);
          float density = tau < uTauRange.x ? 0.0 : clamp((tau - uTauRange.x) / max(0.001, uTauRange.y - uTauRange.x), 0.32, 1.0);
          float alive = step(aProps.z, density);

          // Smooth radial fade at wrap-cell edges + lens near-fade so chunks never pop in/out
          float distFrac = length(localWrapXZ) / (cellKm * 0.48);
          float camDistKm = length(centerKm);
          float nearFade = smoothstep(uNearFadeKm * 1.4, uNearFadeKm * 4.5, camDistKm);
          float edgeFade = (1.0 - smoothstep(0.62, 0.98, distFrac)) * nearFade * alive;

          float sizeKm = mix(sizeRange.x, sizeRange.y, aProps.x) * (0.72 + 0.28 * edgeFade);
          float spin = aProps.w + uTime * (0.22 + 0.52 * (1.0 - aProps.x));
          mat3 rot = rotY(spin) * rotX(aProps.w * 0.7 + spin * 0.4);
          vec3 pKm = centerKm + (rot * position) * (sizeKm * step(0.01, edgeFade));

          vNormalLocal = normalize(rot * normal);
          // Mesh sits at camera.position, so -pKm points directly toward the camera in body-local space!
          vViewDirLocal = normalize(-pKm + vec3(0.0, 1e-6, 0.0));
          vShade = aProps.y;
          vFade = edgeFade;
          vLit = boulderLit(bodyKm);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(pKm / ${AU_KM.toFixed(1)}, 1.0);
        }
      `,
      fragmentShader: /* glsl */`
        uniform vec3 uSunLocal;
        uniform float uOpacity;
        uniform float uSpecStrength;
        uniform vec3 uColorA;
        uniform vec3 uColorB;
        varying vec3 vNormalLocal;
        varying vec3 vViewDirLocal;
        varying float vShade;
        varying float vFade;
        varying float vLit;

        void main() {
          float alpha = vFade * uOpacity;
          if (alpha < 0.02) discard;
          vec3 n = normalize(vNormalLocal);
          vec3 v = normalize(vViewDirLocal);
          float ndotl = max(0.0, dot(n, uSunLocal));
          vec3 h = normalize(uSunLocal + v);
          float glint = pow(max(0.0, dot(n, h)), 14.0) * uSpecStrength * vLit;
          // Crisp high-contrast direct sunlight + dark shadowed undersides so chunks pop cleanly off the ring sheet
          float light = ndotl * vLit * 1.95 + 0.035 * (0.35 + 0.65 * vLit);
          vec3 albedo = mix(uColorB, uColorA, vShade);
          vec3 col = albedo * light + vec3(1.0, 0.97, 0.90) * glint;
          gl_FragColor = vec4(col, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    })

    this.mesh = new THREE.Mesh(geo, mat)
    this.mesh.name = 'planetary-ring-particles'
    this.mesh.visible = false
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 2
    this.mesh.raycast = () => {}
  }

  get active(): boolean { return this.mesh.visible }
  get currentPlanet(): GiantBody | null { return this.activePlanet }
  /** Suggested camera near-plane (in AU) while inside/near rings so close boulders are never near-clipped. */
  get recommendedNearAu(): number | null { return this.nearAu }

  update(camera: THREE.Camera, sunWorld: THREE.Vector3, bodies: Map<BodyId, THREE.Mesh>, timeSec: number) {
    if (this.disposed) return
    camera.updateMatrixWorld()
    camera.getWorldDirection(this.camForward)

    let bestPlanet: GiantBody | null = null
    let bestScore = Infinity
    let bestCamKm: THREE.Vector3 | null = null
    let bestMesh: THREE.Mesh | null = null
    let bestForwardXZ = new THREE.Vector2(1, 0)
    let bestEdgeGapKm = 0

    for (const id of giantBodies) {
      const bodyMesh = bodies.get(id)
      if (!bodyMesh || !bodyMesh.visible) continue
      const style = RING_PARTICLE_STYLES[id]
      bodyMesh.updateWorldMatrix(true, false)
      bodyMesh.getWorldPosition(this.planetPos)
      const distKm = camera.position.distanceTo(this.planetPos) * AU_KM
      if (distKm > style.maxCamKm + style.activateAltKm * 2) continue

      bodyMesh.getWorldQuaternion(this.inverse).invert()
      this.camLocalKm.copy(camera.position).sub(this.planetPos).applyQuaternion(this.inverse).multiplyScalar(AU_KM)
      const altKm = Math.abs(this.camLocalKm.y)
      if (altKm > style.activateAltKm) continue

      const rKm = Math.hypot(this.camLocalKm.x, this.camLocalKm.z)
      if (rKm < style.minCamKm || rKm > style.maxCamKm) continue

      // Compute camera's horizontal forward direction in the planet's equatorial plane
      const fwdLocal = this.camForward.clone().applyQuaternion(this.inverse)
      const fwdLen = Math.hypot(fwdLocal.x, fwdLocal.z)
      if (fwdLen > 1e-4) this.forwardXZ.set(fwdLocal.x / fwdLen, fwdLocal.z / fwdLen)
      else this.forwardXZ.set(-this.camLocalKm.x / Math.max(1, rKm), -this.camLocalKm.z / Math.max(1, rKm))

      // When approaching from just outside the outer ring edge (or inside the inner edge),
      // expand Tier 1 reach to bridge onto the visible ring band ahead!
      const edgeGapKm = rKm > style.ringOuterKm ? (rKm - style.ringOuterKm)
        : rKm < style.ringInnerKm ? (style.ringInnerKm - rKm)
        : 0
      const cell1Km = Math.max(style.baseCellKm * 6.0, altKm * 15.0, edgeGapKm * 2.6)
      const maxReachKm = cell1Km * 0.88
      const peakTau = maxRingTauInReach(id, this.camLocalKm, this.forwardXZ, maxReachKm)
      if (peakTau < style.minTau) continue

      if (altKm < bestScore) {
        bestScore = altKm
        bestPlanet = id
        bestCamKm = this.camLocalKm.clone()
        bestMesh = bodyMesh
        bestForwardXZ.copy(this.forwardXZ)
        bestEdgeGapKm = edgeGapKm
      }
    }

    if (!bestPlanet || !bestCamKm || !bestMesh) {
      this.activePlanet = null
      this.nearAu = null
      this.mesh.visible = false
      return
    }

    this.activePlanet = bestPlanet
    const style = RING_PARTICLE_STYLES[bestPlanet]
    const profile = giantPlanetProfiles[bestPlanet]
    const altKm = Math.abs(bestCamKm.y)

    // Tier 0 wraps tightly around the camera; Tier 1 spans forward across the visible ring sheet
    // so horizontal/grazing views toward the planet (where bottom of screen hits y=0 at 2.25*altKm)
    // are filled edge-to-edge with sparkling sunlit gravel!
    const cell0Km = style.baseCellKm + altKm * 5.2
    const cell1Km = Math.max(style.baseCellKm * 6.0, altKm * 15.0, bestEdgeGapKm * 2.6)
    const shift1Km = cell1Km * 0.40
    const shift1X = bestForwardXZ.x * shift1Km
    const shift1Z = bestForwardXZ.y * shift1Km

    // Smooth angular-consistent boulder sizing across 4+ orders of magnitude of altitude:
    // ~0.7–5 m physical ice boulders when clipped inside the ring, scaling cleanly to clearly
    // visible angular gravel chunks when skimming hundreds to thousands of km above the ring plane.
    const highAltBlend = THREE.MathUtils.smoothstep(altKm, 1.0, 250.0)
    const size0Min = cell0Km * THREE.MathUtils.lerp(0.0018, 0.00085, highAltBlend)
    const size0Max = cell0Km * THREE.MathUtils.lerp(0.0110, 0.0056, highAltBlend)
    const size1Min = cell1Km * 0.00070
    const size1Max = cell1Km * 0.0044

    // Anchor mesh directly at the camera's world position in float64, oriented to the planet's equatorial frame!
    bestMesh.getWorldPosition(this.planetPos)
    this.mesh.position.copy(camera.position)
    bestMesh.getWorldQuaternion(this.mesh.quaternion)

    // Subtle Keplerian tangential drift in the ring plane
    const driftSpeedKmS = 0.018 * Math.min(cell0Km / style.baseCellKm, 24)
    const rKm = Math.max(1, Math.hypot(bestCamKm.x, bestCamKm.z))
    const tanX = -bestCamKm.z / rKm
    const tanZ = bestCamKm.x / rKm
    const driftKm = (timeSec % 3600) * driftSpeedKmS

    // Bias slab onto camera-facing side of y=0 when hovering above/below to eliminate z-fighting
    // against Saturn's analytical y=0 depth plane, while staying 3D symmetric inside the ring.
    const biasBlend = THREE.MathUtils.smoothstep(altKm, style.halfThicknessKm * 0.4, style.halfThicknessKm * 4.5)
    const signY = bestCamKm.y >= 0 ? 1 : -1
    const planeBias0Km = signY * biasBlend * (style.halfThicknessKm + size0Max * 1.15)
    const planeBias1Km = signY * biasBlend * (style.halfThicknessKm + size1Max * 1.15)

    // Keep camera near-plane comfortably tighter than nearby boulders so nothing gets near-clipped.
    const nearKm = Math.max(0.0012, Math.min(cell0Km * 0.0025, Math.max(altKm * 0.02, 0.0012)))

    // Float64 modular wrap phases for both tiers -> exact sub-millimeter precision at any AU distance!
    const px0 = (((bestCamKm.x - tanX * driftKm) % cell0Km) + cell0Km) % cell0Km
    const pz0 = (((bestCamKm.z - tanZ * driftKm) % cell0Km) + cell0Km) % cell0Km
    const px1 = ((((bestCamKm.x + shift1X) - tanX * driftKm) % cell1Km) + cell1Km) % cell1Km
    const pz1 = ((((bestCamKm.z + shift1Z) - tanZ * driftKm) % cell1Km) + cell1Km) % cell1Km

    this.uniforms.uCellPhase0Km.value.set(px0, bestCamKm.y, pz0)
    this.uniforms.uCellPhase1Km.value.set(px1, bestCamKm.y, pz1)
    this.uniforms.uShift1XZ.value.set(shift1X, shift1Z)
    this.uniforms.uCamLocalKm.value.copy(bestCamKm)
    this.uniforms.uCell0Km.value = cell0Km
    this.uniforms.uCell1Km.value = cell1Km
    this.uniforms.uHalfThickKm.value = style.halfThicknessKm
    this.uniforms.uPlaneBias0Km.value = planeBias0Km
    this.uniforms.uPlaneBias1Km.value = planeBias1Km
    this.uniforms.uNearFadeKm.value = nearKm
    this.uniforms.uSize0Km.value.set(size0Min, size0Max)
    this.uniforms.uSize1Km.value.set(size1Min, size1Max)
    this.uniforms.uRingId.value = style.ringId
    this.uniforms.uTauRange.value.set(style.minTau, style.fullTau)
    this.uniforms.uPlanetAxesKm.value.set(profile.equatorialKm, profile.polarKm)

    const altFade = 1 - THREE.MathUtils.smoothstep(altKm, style.activateAltKm * 0.40, style.activateAltKm)
    const edgeFadeOut = bestEdgeGapKm > 0
      ? 1 - THREE.MathUtils.smoothstep(bestEdgeGapKm, 25000, Math.max(26000, style.maxCamKm - style.ringOuterKm))
      : 1
    const opacity = altFade * edgeFadeOut
    this.uniforms.uOpacity.value = opacity

    bestMesh.getWorldQuaternion(this.inverse).invert()
    this.sunLocal.copy(sunWorld).sub(this.planetPos).normalize().applyQuaternion(this.inverse)
    this.uniforms.uSunLocal.value.copy(this.sunLocal)
    this.uniforms.uLit.value = planetLitFactor(bestCamKm, this.sunLocal, profile.equatorialKm, profile.polarKm)
    this.uniforms.uSpecStrength.value = style.specStrength
    this.uniforms.uColorA.value.setRGB(style.colorA[0], style.colorA[1], style.colorA[2])
    this.uniforms.uColorB.value.setRGB(style.colorB[0], style.colorB[1], style.colorB[2])
    this.uniforms.uTime.value = timeSec % 3600

    const visible = opacity > 0.01
    this.mesh.visible = visible
    this.nearAu = visible ? nearKm / AU_KM : null
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    this.activePlanet = null
    this.nearAu = null
    this.mesh.removeFromParent()
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}
