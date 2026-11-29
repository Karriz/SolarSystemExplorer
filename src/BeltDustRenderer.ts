import * as THREE from 'three'
import { julianDate, positionAt } from './ephemeris.ts'

export type BeltPopulationStats = {
  mainBeltCount: number
  trojanCount: number
  kuiperCount: number
  totalCount: number
}

const MAIN_COUNT = 5200
const TROJAN_COUNT = 1200
const KUIPER_COUNT = 4600
const TOTAL_COUNT = MAIN_COUNT + TROJAN_COUNT + KUIPER_COUNT

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6D2B79F5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function gaussian(rand: () => number): number {
  const u1 = Math.max(1e-7, rand())
  const u2 = rand()
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2)
}

/** Sample Main Belt semimajor axis (AU) with realistic Kirkwood gap dips at 3:1 (2.50), 5:2 (2.82), 7:3 (2.96). */
function sampleMainBeltA(rand: () => number): number {
  for (let tries = 0; tries < 12; tries++) {
    const a = 2.12 + rand() * 1.22
    const edge = Math.sin(((a - 2.12) / 1.22) * Math.PI)
    const gap31 = 1 - 0.85 * Math.exp(-(((a - 2.50) / 0.032) ** 2))
    const gap52 = 1 - 0.80 * Math.exp(-(((a - 2.824) / 0.028) ** 2))
    const gap73 = 1 - 0.65 * Math.exp(-(((a - 2.957) / 0.022) ** 2))
    if (rand() < (0.35 + 0.65 * edge) * gap31 * gap52 * gap73) return a
  }
  return 2.68
}

/** Subtle GPU point-cloud renderer for the Main Asteroid Belt, Jupiter L4/L5
 * Trojan clouds (synchronized to Jupiter's live orbital angle), and Kuiper Belt.
 * Automatically fades out when zoomed close to any world. */
export class BeltDustRenderer {
  readonly points: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>
  readonly stats: BeltPopulationStats = {
    mainBeltCount: MAIN_COUNT,
    trojanCount: TROJAN_COUNT,
    kuiperCount: KUIPER_COUNT,
    totalCount: TOTAL_COUNT,
  }
  private enabled = true
  private disposed = false
  private readonly uniforms = {
    uDaysFromJ2000: { value: 0 },
    uJupiterAngle: { value: 0 },
    uOpacity: { value: 0.42 },
    uPixelRatio: { value: 1 },
  }

  constructor() {
    const rand = mulberry32(0x501a4be1)
    // Store orbital parameters per particle so the vertex shader animates Keplerian drift + live Jupiter Trojans cleanly:
    // position = (radiusAu, baseAngleRad, yOffsetAu)
    // aMeta    = (angularRateRadPerDay, populationFlag [0=main, 1=trojan, 2=kuiper], sizePx)
    const params = new Float32Array(TOTAL_COUNT * 3)
    const meta = new Float32Array(TOTAL_COUNT * 3)
    const colors = new Float32Array(TOTAL_COUNT * 3)
    const c = new THREE.Color()

    let idx = 0
    // 1. Main Asteroid Belt (2.12 - 3.34 AU with Kirkwood gaps)
    for (let i = 0; i < MAIN_COUNT; i++, idx++) {
      const a = sampleMainBeltA(rand)
      const angle = rand() * Math.PI * 2
      const incRad = gaussian(rand) * (7.8 * Math.PI / 180)
      const y = a * Math.sin(incRad) * Math.sin(rand() * Math.PI * 2)
      const rate = 0.01720209895 / (a * Math.sqrt(a))
      params[idx * 3] = a
      params[idx * 3 + 1] = angle
      params[idx * 3 + 2] = y
      meta[idx * 3] = rate
      meta[idx * 3 + 1] = 0
      meta[idx * 3 + 2] = 1.4 + rand() * 1.4
      // Warm stony-carbonaceous dust gradient (S-type inner -> C-type outer)
      const outerMix = THREE.MathUtils.clamp((a - 2.15) / 1.15, 0, 1)
      c.setRGB(
        0.58 - outerMix * 0.14 + (rand() - 0.5) * 0.06,
        0.54 - outerMix * 0.13 + (rand() - 0.5) * 0.05,
        0.48 - outerMix * 0.10 + (rand() - 0.5) * 0.05,
      )
      colors[idx * 3] = c.r
      colors[idx * 3 + 1] = c.g
      colors[idx * 3 + 2] = c.b
    }

    // 2. Jupiter L4 (+60 deg) & L5 (-60 deg) Trojan clouds
    for (let i = 0; i < TROJAN_COUNT; i++, idx++) {
      const sign = i < TROJAN_COUNT * 0.58 ? 1 : -1 // L4 is slightly more populous than L5
      const a = 5.203 + gaussian(rand) * 0.19
      // Relative angle to Jupiter centered at ±60 deg with curved tadpole elongation
      const dTheta = sign * (Math.PI / 3) + gaussian(rand) * (14.5 * Math.PI / 180)
      const incRad = gaussian(rand) * (11.0 * Math.PI / 180)
      const y = a * Math.sin(incRad) * Math.sin(rand() * Math.PI * 2)
      params[idx * 3] = a
      params[idx * 3 + 1] = dTheta
      params[idx * 3 + 2] = y
      meta[idx * 3] = 0
      meta[idx * 3 + 1] = 1
      meta[idx * 3 + 2] = 1.5 + rand() * 1.3
      c.setRGB(0.56 + (rand() - 0.5) * 0.06, 0.45 + (rand() - 0.5) * 0.05, 0.39 + (rand() - 0.5) * 0.05)
      colors[idx * 3] = c.r
      colors[idx * 3 + 1] = c.g
      colors[idx * 3 + 2] = c.b
    }

    // 3. Kuiper Belt (30.5 - 48.5 AU: Plutinos + Classical Belt)
    for (let i = 0; i < KUIPER_COUNT; i++, idx++) {
      const isPlutino = rand() < 0.16
      const a = isPlutino
        ? 39.4 + gaussian(rand) * 1.1
        : 31.0 + Math.pow(rand(), 0.72) * 17.5
      const angle = rand() * Math.PI * 2
      const incDeg = rand() < 0.55 ? 3.2 : 13.5 // Cold classical + Hot dynamically excited components
      const y = a * Math.sin(gaussian(rand) * (incDeg * Math.PI / 180)) * Math.sin(rand() * Math.PI * 2)
      const rate = 0.01720209895 / (a * Math.sqrt(a))
      params[idx * 3] = a
      params[idx * 3 + 1] = angle
      params[idx * 3 + 2] = y
      meta[idx * 3] = rate
      meta[idx * 3 + 1] = 2
      meta[idx * 3 + 2] = 1.5 + rand() * 1.5
      const redTno = rand() < 0.45
      c.setRGB(
        (redTno ? 0.55 : 0.46) + (rand() - 0.5) * 0.06,
        (redTno ? 0.44 : 0.50) + (rand() - 0.5) * 0.05,
        (redTno ? 0.43 : 0.58) + (rand() - 0.5) * 0.06,
      )
      colors[idx * 3] = c.r
      colors[idx * 3 + 1] = c.g
      colors[idx * 3 + 2] = c.b
    }

    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(params, 3))
    geometry.setAttribute('aMeta', new THREE.BufferAttribute(meta, 3))
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3))

    const material = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */`
        attribute vec3 aMeta;
        attribute vec3 color;
        uniform float uDaysFromJ2000;
        uniform float uJupiterAngle;
        uniform float uOpacity;
        uniform float uPixelRatio;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          float r = position.x;
          float baseAngle = position.y;
          float y = position.z;
          float pop = aMeta.y;
          float theta = pop > 0.5 && pop < 1.5
            ? (uJupiterAngle + baseAngle)
            : (baseAngle + aMeta.x * uDaysFromJ2000);
          // Scene convention: ecliptic +X = cos(theta), +Y = ecliptic north, -Z = sin(theta)
          vec3 helio = vec3(r * cos(theta), y, -r * sin(theta));
          vec4 mv = modelViewMatrix * vec4(helio, 1.0);
          float camDist = length(mv.xyz);
          // Softly fade individual dust points that come right next to the camera
          float nearFade = smoothstep(0.18, 1.2, camDist);
          float popBoost = pop > 1.5 ? 0.72 : (pop > 0.5 ? 0.92 : 0.85);
          vColor = color;
          vAlpha = uOpacity * nearFade * popBoost;
          gl_PointSize = clamp(aMeta.z * uPixelRatio, 1.0, 4.5);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */`
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec2 d = gl_PointCoord - vec2(0.5);
          float r2 = dot(d, d);
          if (r2 > 0.25) discard;
          float soft = exp(-r2 * 14.0);
          float a = soft * vAlpha;
          if (a < 0.002) discard;
          gl_FragColor = vec4(vColor * a, a);
        }
      `,
    })

    this.points = new THREE.Points(geometry, material)
    this.points.name = 'solar-system-belts'
    this.points.frustumCulled = false
    this.points.renderOrder = -1
    this.points.raycast = () => {}
  }

  setEnabled(enabled: boolean) {
    this.enabled = enabled
    this.points.visible = enabled && this.uniforms.uOpacity.value > 0.005
  }

  get isEnabled(): boolean { return this.enabled }

  update(date: Date, origin: THREE.Vector3, cameraDistanceAu: number, isSunSelected: boolean, pixelRatio: number) {
    if (this.disposed) return
    // Smoothly fade in for overview / wide interplanetary views; vanish cleanly during close planetary visits
    const viewFade = isSunSelected
      ? THREE.MathUtils.smoothstep(cameraDistanceAu, 0.25, 1.4)
      : THREE.MathUtils.smoothstep(cameraDistanceAu, 0.55, 2.6)
    const opacity = this.enabled ? 0.40 * viewFade : 0
    this.uniforms.uOpacity.value = opacity
    this.points.visible = opacity > 0.004
    if (!this.points.visible) return

    this.points.position.copy(origin).negate()
    this.uniforms.uDaysFromJ2000.value = julianDate(date) - 2451545
    const jup = positionAt('jupiter', date)
    this.uniforms.uJupiterAngle.value = Math.atan2(-jup.z, jup.x)
    this.uniforms.uPixelRatio.value = Math.min(pixelRatio, 2)
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    this.points.removeFromParent()
    this.points.geometry.dispose()
    this.points.material.dispose()
  }
}
