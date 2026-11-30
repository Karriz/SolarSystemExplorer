import * as THREE from 'three'
import { AU_KM, giantPlanetProfiles } from './giantPlanetProfiles.ts'
import type { BodyId } from './ephemeris.ts'
import { latLonEastToUnit } from './ioVolcanoMaterial.ts'

export const auroraBodies = ['earth', 'jupiter', 'saturn'] as const
export type AuroraBody = typeof auroraBodies[number]
export const isAuroraBody = (id: BodyId): id is AuroraBody => (auroraBodies as readonly string[]).includes(id)

export type AuroraProfile = {
  id: AuroraBody
  equatorialKm: number
  polarKm: number
  baseAltKm: number
  topAltKm: number
  /** Geomagnetic north pole (planetocentric latDeg, lonEastDeg). */
  magPoleLatDeg: number
  magPoleLonEastDeg: number
  /** Main auroral oval magnetic latitude (deg). */
  ovalLatDeg: number
  /** Main oval half-width (deg). */
  ovalWidthDeg: number
  /** Lower-border linear RGB emission color. */
  lowColor: readonly [number, number, number]
  /** Upper-curtain linear RGB emission color. */
  highColor: readonly [number, number, number]
  /** Overall intensity scalar. */
  intensity: number
  /** Daylight residual visibility (0 on Earth, faint permanent glow on Jupiter/Saturn). */
  dayResidual: number
}

export const auroraProfiles: Record<AuroraBody, AuroraProfile> = {
  earth: {
    id: 'earth',
    equatorialKm: 6371,
    polarKm: 6371,
    baseAltKm: 105,
    topAltKm: 360,
    magPoleLatDeg: 80.7,
    magPoleLonEastDeg: -72.7,
    ovalLatDeg: 67.8,
    ovalWidthDeg: 3.6,
    lowColor: [0.12, 0.94, 0.44],   // 557.7 nm atomic oxygen emerald-green
    highColor: [0.76, 0.16, 0.38],  // 630.0 nm atomic oxygen crimson-violet
    intensity: 0.5,
    dayResidual: 0.0,
  },
  jupiter: {
    id: 'jupiter',
    equatorialKm: giantPlanetProfiles.jupiter.equatorialKm,
    polarKm: giantPlanetProfiles.jupiter.polarKm,
    baseAltKm: 320,
    topAltKm: 1650,
    magPoleLatDeg: 80.4,
    magPoleLonEastDeg: 160.0,
    ovalLatDeg: 74.0,
    ovalWidthDeg: 3.2,
    lowColor: [0.22, 0.56, 1.00],   // Electric blue-cyan H2/H3+ auroral curtain
    highColor: [0.58, 0.28, 1.00],  // Violet upper auroral tips
    intensity: 0.48,
    dayResidual: 0.06,
  },
  saturn: {
    id: 'saturn',
    equatorialKm: giantPlanetProfiles.saturn.equatorialKm,
    polarKm: giantPlanetProfiles.saturn.polarKm,
    baseAltKm: 550,
    topAltKm: 1950,
    magPoleLatDeg: 89.8,
    magPoleLonEastDeg: 0.0,
    ovalLatDeg: 76.2,
    ovalWidthDeg: 2.8,
    lowColor: [0.36, 0.44, 1.00],   // Soft blue-violet polar ring around hexagon
    highColor: [0.84, 0.28, 0.72],  // Pink-magenta upper H2 glow
    intensity: 0.42,
    dayResidual: 0.04,
  },
}

const rgb = (c: readonly [number, number, number]) => `vec3(${c[0].toFixed(4)}, ${c[1].toFixed(4)}, ${c[2].toFixed(4)})`

/** Volumetric ray-marched polar aurora curtains attached in body-local space
 * to Earth, Jupiter, and Saturn. Uses zero texture samplers, handles oblate
 * giant geometry accurately, and culls cleanly when distant. */
export class AuroraRenderer {
  readonly id: AuroraBody
  readonly profile: AuroraProfile
  readonly mesh: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>
  private readonly body: THREE.Mesh
  private readonly radiusAu: number
  private readonly bodyPos = new THREE.Vector3()
  private readonly inverse = new THREE.Quaternion()
  private readonly uniforms = {
    uEye: { value: new THREE.Vector3() },
    uSun: { value: new THREE.Vector3(1, 0, 0) },
    uTime: { value: 0 },
    uFade: { value: 1 },
  }
  private disposed = false

  constructor(id: AuroraBody, body: THREE.Mesh) {
    this.id = id
    this.profile = auroraProfiles[id]
    this.body = body
    const p = this.profile
    this.radiusAu = p.equatorialKm / AU_KM
    const polarRatio = p.polarKm / p.equatorialKm
    const topScale = 1 + (p.topAltKm * 1.15) / p.equatorialKm

    const [mx, my, mz] = latLonEastToUnit(p.magPoleLatDeg, p.magPoleLonEastDeg)
    const magPole = new THREE.Vector3(mx, my, mz).normalize()
    const ref = Math.abs(magPole.x) < 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1)
    const magX = new THREE.Vector3().crossVectors(ref, magPole).normalize()
    const magZ = new THREE.Vector3().crossVectors(magPole, magX).normalize()

    const geo = new THREE.SphereGeometry(this.radiusAu * topScale, 64, 48)
    geo.scale(1, polarRatio, 1)

    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.FrontSide,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */`
        varying vec3 vBodyPoint;
        void main() {
          vBodyPoint = position / ${this.radiusAu.toExponential(10)};
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */`
        uniform vec3 uEye;
        uniform vec3 uSun;
        uniform float uTime;
        uniform float uFade;
        varying vec3 vBodyPoint;

        const float R_KM = ${p.equatorialKm.toFixed(2)};
        const float POLAR = ${polarRatio.toFixed(8)};
        const float BASE_ALT = ${p.baseAltKm.toFixed(2)};
        const float TOP_ALT = ${p.topAltKm.toFixed(2)};
        const float OVAL_LAT = ${((p.ovalLatDeg * Math.PI) / 180).toFixed(6)};
        const float OVAL_W = ${((p.ovalWidthDeg * Math.PI) / 180).toFixed(6)};
        const vec3 MAG_POLE = vec3(${magPole.x.toFixed(6)}, ${magPole.y.toFixed(6)}, ${magPole.z.toFixed(6)});
        const vec3 MAG_X = vec3(${magX.x.toFixed(6)}, ${magX.y.toFixed(6)}, ${magX.z.toFixed(6)});
        const vec3 MAG_Z = vec3(${magZ.x.toFixed(6)}, ${magZ.y.toFixed(6)}, ${magZ.z.toFixed(6)});
        const vec3 LOW_COL = ${rgb(p.lowColor)};
        const vec3 HIGH_COL = ${rgb(p.highColor)};
        const float INTENSITY = ${p.intensity.toFixed(4)};
        const float DAY_RESIDUAL = ${p.dayResidual.toFixed(4)};

        vec2 rayEllipsoid(vec3 o, vec3 d, float scale) {
          vec3 axes = vec3(1.0, POLAR, 1.0) * scale;
          vec3 ro = o / axes;
          vec3 rd = d / axes;
          float a = dot(rd, rd);
          float b = dot(ro, rd);
          float c = dot(ro, ro) - 1.0;
          float disc = b * b - a * c;
          if (disc < 0.0) return vec2(1e20, -1e20);
          float s = sqrt(disc);
          return vec2((-b - s) / a, (-b + s) / a);
        }

        void main() {
          vec3 rd = normalize(vBodyPoint - uEye);
          float outerScale = 1.0 + TOP_ALT / R_KM;
          vec2 outer = rayEllipsoid(uEye, rd, outerScale);
          if (outer.y <= max(0.0, outer.x)) discard;

          vec2 globe = rayEllipsoid(uEye, rd, 1.0002);
          float tStart = max(0.0, outer.x);
          float tEnd = outer.y;
          if (globe.x > 0.0 && globe.y >= globe.x) tEnd = min(tEnd, globe.x);
          if (tEnd <= tStart) discard;

          // Quick polar-band rejection along chord midpoint & endpoints to skip equatorial pixels cheaply
          vec3 qMid = normalize((uEye + rd * ((tStart + tEnd) * 0.5)) / vec3(1.0, POLAR, 1.0));
          vec3 qA = normalize((uEye + rd * tStart) / vec3(1.0, POLAR, 1.0));
          vec3 qB = normalize((uEye + rd * tEnd) / vec3(1.0, POLAR, 1.0));
          float maxMagSin = max(abs(dot(qMid, MAG_POLE)), max(abs(dot(qA, MAG_POLE)), abs(dot(qB, MAG_POLE))));
          if (maxMagSin < 0.72) discard;

          const int STEPS = 14;
          float dt = (tEnd - tStart) / float(STEPS);
          float jitter = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);

          vec3 accum = vec3(0.0);
          for (int i = 0; i < STEPS; i++) {
            float t = tStart + (float(i) + jitter) * dt;
            vec3 q = uEye + rd * t;
            vec3 ell = q / vec3(1.0, POLAR, 1.0);
            float rad = length(ell);
            float altKm = (rad - 1.0) * R_KM;
            if (altKm < BASE_ALT * 0.75 || altKm > TOP_ALT) continue;

            vec3 n = ell / rad;
            float magLat = asin(clamp(dot(n, MAG_POLE), -1.0, 1.0));
            float absLat = abs(magLat);
            float lon = atan(dot(n, MAG_Z), dot(n, MAG_X));

            // Undulating folded auroral ribbon in magnetic latitude
            float drift = uTime * 0.14;
            float fold = 0.022 * sin(lon * 3.0 + drift) + 0.014 * cos(lon * 5.0 - drift * 1.3)
                       + 0.009 * sin(lon * 9.0 + drift * 0.7);
            float dLat = (absLat - (OVAL_LAT + fold)) / OVAL_W;
            float oval = exp(-dLat * dLat * 2.2);
            // Secondary subtle inner arc / Jupiter Io-footprint wisp
            float dLat2 = (absLat - (OVAL_LAT - OVAL_W * 1.15 - fold * 0.7)) / (OVAL_W * 0.75);
            float subArc = 0.35 * exp(-dLat2 * dLat2 * 2.8) * (0.5 + 0.5 * sin(lon * 2.0 - drift * 0.8));

            float band = oval + subArc;
            if (band < 0.01) continue;

            // Vertical field-aligned curtain striations & sharp bottom border
            float h = clamp((altKm - BASE_ALT) / (TOP_ALT - BASE_ALT), 0.0, 1.0);
            float vProfile = smoothstep(0.0, 0.14, h) * exp(-h * 2.6);
            float rays = 0.55 + 0.45 * pow(0.5 + 0.5 * sin(lon * 26.0 + 3.2 * sin(lon * 5.0 + drift) + drift * 2.1), 1.8);
            float patchMod = 0.45 + 0.55 * (0.5 + 0.5 * sin(lon * 2.0 + 1.4 * cos(lon * 3.0 - drift * 0.6)));

            // Night-side emergence (full dusk/night on Earth; permanent faint glow on Jupiter/Saturn)
            // Curtains only emerge once the sun is below the local horizon at emission height.
            float night = smoothstep(0.02, -0.16, dot(n, uSun));
            float vis = mix(DAY_RESIDUAL, 1.0, night);

            vec3 col = mix(LOW_COL, HIGH_COL, smoothstep(0.18, 0.78, h));
            float stepScale = (dt * R_KM) / (TOP_ALT - BASE_ALT);
            // Boost top-down nadir viewing gently so polar ovals read clearly from above without blowing out the limb
            float nadirBoost = 1.0 + 0.85 * abs(dot(rd, n));
            accum += col * (band * vProfile * rays * patchMod * vis * INTENSITY * stepScale * nadirBoost * 1.95);
          }

          // Faint emission is washed out against sunlit ground/cloud tops behind it.
          if (globe.x > 0.0 && globe.y >= globe.x) {
            vec3 ground = normalize((uEye + rd * globe.x) / vec3(1.0, POLAR, 1.0));
            float litBackground = smoothstep(-0.10, 0.12, dot(ground, uSun));
            accum *= 1.0 - litBackground * (1.0 - DAY_RESIDUAL);
          }

          // Softly compress extreme tangential limb peaks while preserving crisp top-down curtains
          accum *= uFade;
          accum = accum / (vec3(1.0) + accum * 0.45);
          float lum = max(accum.r, max(accum.g, accum.b));
          if (lum < 0.002) discard;
          gl_FragColor = vec4(accum, clamp(lum, 0.0, 0.92));
        }
      `,
    })

    this.mesh = new THREE.Mesh(geo, mat)
    this.mesh.name = `${id}-aurora`
    this.mesh.renderOrder = 4
    this.mesh.frustumCulled = false
    this.mesh.raycast = () => {}
    body.add(this.mesh)
  }

  get active(): boolean { return this.mesh.visible }

  update(sunWorld: THREE.Vector3, camera: THREE.Camera, timeSec: number) {
    if (this.disposed) return
    this.body.getWorldPosition(this.bodyPos)
    const dist = camera.position.distanceTo(this.bodyPos)
    const visible = this.body.visible && dist < this.radiusAu * 45
    this.mesh.visible = visible
    if (!visible) return

    this.body.getWorldQuaternion(this.inverse).invert()
    this.uniforms.uEye.value.copy(camera.position).sub(this.bodyPos).applyQuaternion(this.inverse).divideScalar(this.radiusAu)
    this.uniforms.uSun.value.copy(sunWorld).sub(this.bodyPos).normalize().applyQuaternion(this.inverse)
    this.uniforms.uTime.value = timeSec % 3600
    // Dim curtains with distance: full strength up close, ~half from far orbit
    // where the whole oval collapses into a few saturated pixels.
    const distR = dist / this.radiusAu
    const far = THREE.MathUtils.smoothstep(distR, 2.5, 18)
    this.uniforms.uFade.value = 1 - 0.5 * far

    // Use FrontSide when outside the auroral shell so top-down polar views pass hardware
    // depth testing in front of the planet globe; switch to BackSide only when inside the shell.
    const p = this.profile
    const polarRatio = p.polarKm / p.equatorialKm
    const outerScale = 1 + (p.topAltKm * 1.15) / p.equatorialKm
    const e = this.uniforms.uEye.value
    const eyeRad = Math.hypot(e.x, e.y / polarRatio, e.z)
    const inside = eyeRad < outerScale * 1.01
    const wantSide = inside ? THREE.BackSide : THREE.FrontSide
    // Inside the shell the far-side back faces may lie behind the globe even though
    // emission sits in front of it, so depth testing is dropped and the shader's
    // analytic globe clip handles occlusion. That smooth ellipsoid can't represent
    // terrain (and misses entirely once the camera is below its clip radius), so
    // when the camera is beneath the auroral layer, where no ray can pass through
    // emission before hitting the ground, keep hardware depth testing so real
    // terrain/globe geometry occludes the curtains.
    const eyeAltKm = (eyeRad - 1) * p.equatorialKm
    const wantDepthTest = !inside || eyeAltKm < p.baseAltKm * 0.7
    const mat = this.mesh.material
    if (mat.side !== wantSide) mat.side = wantSide
    if (mat.depthTest !== wantDepthTest) mat.depthTest = wantDepthTest
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    this.mesh.removeFromParent()
    this.mesh.geometry.dispose()
    this.mesh.material.dispose()
  }
}
