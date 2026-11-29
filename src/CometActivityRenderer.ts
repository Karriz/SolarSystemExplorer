import * as THREE from 'three'
import type { BodyId } from './bodyRegistry.ts'

export type CometProfile = {
  id: BodyId
  /** True when the body develops a coma and tails inside its sublimation radius. */
  active: boolean
  /** Heliocentric distance (AU) where outgassing begins (H2O ~ 4.2 AU, CO ~ 8.5 AU). */
  sublimationRadiusAu: number
  /** Visual activity scaling factor (0.6..1.8). */
  activityScale: number
  /** Representative perihelion passage UTC ISO date for quick timeline jump. */
  perihelionIso: string
  /** True for hyperbolic interstellar visitors (e > 1). */
  interstellar?: boolean
}

export const cometProfiles: Partial<Record<BodyId, CometProfile>> = {
  halley:    { id: 'halley',    active: true,  sublimationRadiusAu: 4.8, activityScale: 1.65, perihelionIso: '1986-02-09T12:00:00Z' },
  encke:     { id: 'encke',     active: true,  sublimationRadiusAu: 3.6, activityScale: 0.95, perihelionIso: '2027-02-09T12:00:00Z' },
  churyumov: { id: 'churyumov', active: true,  sublimationRadiusAu: 4.0, activityScale: 1.05, perihelionIso: '2028-04-06T12:00:00Z' },
  tempel1:   { id: 'tempel1',   active: true,  sublimationRadiusAu: 4.0, activityScale: 0.90, perihelionIso: '2027-10-08T12:00:00Z' },
  hartley2:  { id: 'hartley2',  active: true,  sublimationRadiusAu: 3.8, activityScale: 1.00, perihelionIso: '2023-10-12T12:00:00Z' },
  wild2:     { id: 'wild2',     active: true,  sublimationRadiusAu: 4.0, activityScale: 0.90, perihelionIso: '2022-12-15T12:00:00Z' },
  borrelly:  { id: 'borrelly',  active: true,  sublimationRadiusAu: 4.0, activityScale: 0.95, perihelionIso: '2022-02-01T12:00:00Z' },
  sw1:       { id: 'sw1',       active: true,  sublimationRadiusAu: 9.5, activityScale: 0.72, perihelionIso: '2019-04-15T12:00:00Z' },
  oumuamua:  { id: 'oumuamua',  active: false, sublimationRadiusAu: 0.0, activityScale: 0.00, perihelionIso: '2017-09-09T12:00:00Z', interstellar: true },
  borisov:   { id: 'borisov',   active: true,  sublimationRadiusAu: 5.5, activityScale: 1.15, perihelionIso: '2019-12-08T12:00:00Z', interstellar: true },
  atlas3i:   { id: 'atlas3i',   active: true,  sublimationRadiusAu: 8.0, activityScale: 1.25, perihelionIso: '2025-10-29T12:00:00Z', interstellar: true },
}

export function cometProfile(id: BodyId): CometProfile | undefined {
  return cometProfiles[id]
}

export function isActiveComet(id: BodyId): boolean {
  return Boolean(cometProfiles[id]?.active)
}

export type CometActivityMetrics = {
  /** Normalized activity strength in [0, 1]. */
  strength: number
  /** Visual coma radius in AU. */
  comaRadiusAu: number
  /** Ion tail length in AU. */
  ionTailLengthAu: number
  /** Dust tail length in AU. */
  dustTailLengthAu: number
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

/** Pure solar-distance coma and tail extent model. */
export function computeCometActivity(heliocentricAu: number, profile: CometProfile): CometActivityMetrics {
  if (!profile.active || heliocentricAu <= 0 || heliocentricAu >= profile.sublimationRadiusAu) {
    return { strength: 0, comaRadiusAu: 0, ionTailLengthAu: 0, dustTailLengthAu: 0 }
  }
  const onset = 1 - smoothstep(profile.sublimationRadiusAu * 0.55, profile.sublimationRadiusAu, heliocentricAu)
  const rEff = Math.max(0.28, heliocentricAu)
  const flux = Math.pow(1.4 / rEff, 1.35) * profile.activityScale
  const strength = onset * (1 - Math.exp(-flux * 0.72))
  const comaRadiusAu = (0.0022 + 0.0115 * strength) * Math.sqrt(profile.activityScale)
  const ionTailLengthAu = (0.025 + 0.24 * strength) * profile.activityScale
  const dustTailLengthAu = (0.018 + 0.16 * strength) * profile.activityScale
  return { strength, comaRadiusAu, ionTailLengthAu, dustTailLengthAu }
}

const COMA_VERT = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`

const COMA_FRAG = `
uniform float uStrength;
uniform vec3 uColor;
varying vec2 vUv;
void main() {
  vec2 d = vUv * 2.0 - 1.0;
  float r = length(d);
  if (r > 1.0) discard;
  float core = exp(-r * r * 14.0);
  float halo = exp(-r * 3.1) * (1.0 - smoothstep(0.62, 1.0, r));
  float alpha = (core * 0.65 + halo * 0.42) * uStrength;
  vec3 col = mix(uColor, vec3(0.95, 0.98, 1.0), core * 0.65);
  gl_FragColor = vec4(col * alpha, alpha);
}`

const TAIL_VERT = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`

const TAIL_FRAG = `
uniform float uStrength;
uniform vec3 uColor;
uniform float uStreamer;
varying vec2 vUv;
void main() {
  // vUv.x: 0 = nucleus, 1 = tail tip; vUv.y: 0..1 across width (0.5 = centerline)
  float across = abs(vUv.y * 2.0 - 1.0);
  float crossProfile = exp(-across * across * 4.5) * (1.0 - smoothstep(0.65, 1.0, across));
  float headFade = smoothstep(0.0, 0.055, vUv.x);
  float tailFade = pow(max(0.0, 1.0 - vUv.x), 1.65);
  float streamer = 1.0 + uStreamer * 0.22 * sin(across * 16.0 + vUv.x * 4.0) * (1.0 - vUv.x);
  float alpha = crossProfile * headFade * tailFade * streamer * uStrength;
  gl_FragColor = vec4(uColor * alpha, alpha);
}`

const TAIL_SEGMENTS = 24

/** Build a crossed dual-plane volumetric ribbon geometry along +X (0..1) so the
 * tail never vanishes edge-on from any orbital viewing angle. */
function createCrossedRibbonGeometry(segments = TAIL_SEGMENTS): THREE.BufferGeometry {
  const planes = 2
  const vertsPerPlane = (segments + 1) * 2
  const positions = new Float32Array(planes * vertsPerPlane * 3)
  const uvs = new Float32Array(planes * vertsPerPlane * 2)
  const indices: number[] = []
  for (let p = 0; p < planes; p++) {
    const vBase = p * vertsPerPlane
    for (let i = 0; i <= segments; i++) {
      const u = i / segments
      const idx = (vBase + i * 2) * 2
      uvs[idx] = u; uvs[idx + 1] = 0
      uvs[idx + 2] = u; uvs[idx + 3] = 1
      if (i < segments) {
        const a = vBase + i * 2
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
      }
    }
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2))
  geo.setIndex(indices)
  return geo
}

const _antiSun = new THREE.Vector3()
const _trail = new THREE.Vector3()
const _side1 = new THREE.Vector3()
const _side2 = new THREE.Vector3()
const _pt = new THREE.Vector3()
const _tangent = new THREE.Vector3()
const _upRef = new THREE.Vector3(0, 1, 0)
const _altRef = new THREE.Vector3(1, 0, 0)

function updateCurvedRibbon(
  geo: THREE.BufferGeometry,
  dirStart: THREE.Vector3,
  dirBend: THREE.Vector3,
  lengthAu: number,
  widthHeadAu: number,
  widthTipAu: number,
  bendAmount: number,
) {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute
  const arr = pos.array as Float32Array
  const vertsPerPlane = (TAIL_SEGMENTS + 1) * 2
  for (let i = 0; i <= TAIL_SEGMENTS; i++) {
    const t = i / TAIL_SEGMENTS
    // Smooth curve starting along dirStart (anti-solar) and sweeping toward dirBend (-velocity)
    const bend = bendAmount * t * t
    _pt.copy(dirStart).multiplyScalar(t * lengthAu).addScaledVector(dirBend, bend * lengthAu)
    _tangent.copy(dirStart).addScaledVector(dirBend, 2 * bendAmount * t).normalize()
    const ref = Math.abs(_tangent.dot(_upRef)) > 0.92 ? _altRef : _upRef
    _side1.crossVectors(_tangent, ref).normalize()
    _side2.crossVectors(_tangent, _side1).normalize()
    const halfW = (widthHeadAu + (widthTipAu - widthHeadAu) * Math.pow(t, 0.85)) * 0.5

    // Plane 0 (side1) & Plane 1 (side2)
    for (let p = 0; p < 2; p++) {
      const s = p === 0 ? _side1 : _side2
      const base = (p * vertsPerPlane + i * 2) * 3
      arr[base]     = _pt.x - s.x * halfW
      arr[base + 1] = _pt.y - s.y * halfW
      arr[base + 2] = _pt.z - s.z * halfW
      arr[base + 3] = _pt.x + s.x * halfW
      arr[base + 4] = _pt.y + s.y * halfW
      arr[base + 5] = _pt.z + s.z * halfW
    }
  }
  pos.needsUpdate = true
  geo.computeBoundingSphere()
}

/** Renders solar-distance coma + straight blue ion tail + curved warm dust tail
 * for one active comet. Fades coma cleanly on close nucleus approach. */
export class CometActivityRenderer {
  readonly profile: CometProfile
  readonly group = new THREE.Group()
  private readonly comaMesh: THREE.Mesh
  private readonly comaMat: THREE.ShaderMaterial
  private readonly ionMesh: THREE.Mesh
  private readonly ionMat: THREE.ShaderMaterial
  private readonly dustMesh: THREE.Mesh
  private readonly dustMat: THREE.ShaderMaterial
  private readonly nucleusRadiusAu: number

  constructor(profile: CometProfile, nucleusRadiusAu: number) {
    this.profile = profile
    this.nucleusRadiusAu = nucleusRadiusAu
    this.group.visible = false

    this.comaMat = new THREE.ShaderMaterial({
      vertexShader: COMA_VERT,
      fragmentShader: COMA_FRAG,
      uniforms: {
        uStrength: { value: 0 },
        uColor: { value: new THREE.Color('#8cd3ff') },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    })
    this.comaMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.comaMat)
    this.comaMesh.renderOrder = 4

    this.ionMat = new THREE.ShaderMaterial({
      vertexShader: TAIL_VERT,
      fragmentShader: TAIL_FRAG,
      uniforms: {
        uStrength: { value: 0 },
        uColor: { value: new THREE.Color('#5cb8ff') },
        uStreamer: { value: 1.0 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    })
    this.ionMesh = new THREE.Mesh(createCrossedRibbonGeometry(), this.ionMat)
    this.ionMesh.renderOrder = 3

    this.dustMat = new THREE.ShaderMaterial({
      vertexShader: TAIL_VERT,
      fragmentShader: TAIL_FRAG,
      uniforms: {
        uStrength: { value: 0 },
        uColor: { value: new THREE.Color('#f3e3c3') },
        uStreamer: { value: 0.0 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    })
    this.dustMesh = new THREE.Mesh(createCrossedRibbonGeometry(), this.dustMat)
    this.dustMesh.renderOrder = 3

    this.group.add(this.dustMesh, this.ionMesh, this.comaMesh)
  }

  update(
    cometWorldPos: THREE.Vector3,
    sunWorldPos: THREE.Vector3,
    velocityAuPerDay: THREE.Vector3,
    camera: THREE.PerspectiveCamera,
  ) {
    _antiSun.copy(cometWorldPos).sub(sunWorldPos)
    const rHelio = _antiSun.length()
    const metrics = computeCometActivity(rHelio, this.profile)
    if (metrics.strength < 0.005 || rHelio < 1e-6) {
      this.group.visible = false
      return
    }
    this.group.visible = true
    this.group.position.copy(cometWorldPos)
    _antiSun.divideScalar(rHelio)

    // Close-up coma fade: smoothly step back when inspecting the 3D nucleus up close
    const camDist = camera.position.distanceTo(cometWorldPos)
    const closeRadii = camDist / Math.max(this.nucleusRadiusAu, 1e-11)
    const comaFade = 0.08 + 0.92 * smoothstep(10, 48, closeRadii)
    const tailFade = 0.14 + 0.86 * smoothstep(8, 35, closeRadii)

    // Keep coma visually legible both at Solar System scale and medium close-up
    const comaRadius = Math.max(this.nucleusRadiusAu * 18, Math.min(metrics.comaRadiusAu, camDist * 0.22))
    this.comaMesh.scale.setScalar(comaRadius)
    this.comaMesh.quaternion.copy(camera.quaternion)
    this.comaMat.uniforms.uStrength.value = metrics.strength * 0.62 * comaFade

    // Trailing orbital velocity direction (-v) orthogonalized softly against anti-solar axis
    _trail.copy(velocityAuPerDay)
    if (_trail.lengthSq() > 1e-12) {
      _trail.normalize().negate()
      // Keep component perpendicular to anti-solar so dust tail sweeps cleanly behind orbit
      _trail.addScaledVector(_antiSun, -_trail.dot(_antiSun))
      if (_trail.lengthSq() > 1e-6) _trail.normalize()
      else _trail.set(0, 0, 0)
    } else {
      _trail.set(0, 0, 0)
    }

    // Straight narrow blue ion tail strictly anti-solar
    this.ionMat.uniforms.uStrength.value = metrics.strength * 0.42 * tailFade
    updateCurvedRibbon(
      this.ionMesh.geometry,
      _antiSun,
      _trail,
      metrics.ionTailLengthAu,
      comaRadius * 0.42,
      metrics.ionTailLengthAu * 0.075,
      0.03,
    )

    // Wider curved pale-cream dust tail sweeping toward -velocity
    this.dustMat.uniforms.uStrength.value = metrics.strength * 0.34 * tailFade
    updateCurvedRibbon(
      this.dustMesh.geometry,
      _antiSun,
      _trail,
      metrics.dustTailLengthAu,
      comaRadius * 0.72,
      metrics.dustTailLengthAu * 0.22,
      0.34,
    )
  }

  dispose() {
    this.comaMesh.geometry.dispose()
    this.comaMat.dispose()
    this.ionMesh.geometry.dispose()
    this.ionMat.dispose()
    this.dustMesh.geometry.dispose()
    this.dustMat.dispose()
  }
}
