import * as THREE from 'three'
import { AU_KM } from './giantPlanetProfiles.ts'
import { bodyInfo, type BodyId } from './ephemeris.ts'
import { IO_HOTSPOTS, latLonEastToUnit } from './ioVolcanoMaterial.ts'

export const plumeBodies = ['io', 'enceladus', 'triton'] as const
export type PlumeBody = typeof plumeBodies[number]
export const isPlumeBody = (id: BodyId): id is PlumeBody => (plumeBodies as readonly string[]).includes(id)

export type PlumeSite = {
  name: string
  latDeg: number
  lonEastDeg: number
  heightKm: number
  radiusKm: number
  /** Azimuthal wind drift direction (deg east of north) for sheared plumes like Triton. */
  windAzimuthDeg?: number
  /** Horizontal downwind streak length (km) for Triton nitrogen geysers. */
  streakKm?: number
  /** Relative density weight (0.5..1.4). */
  strength: number
}

/** Observed persistent Enceladus south-polar Tiger Stripe cryovolcanic jets
 * (Alexandria, Cairo, Baghdad, Damascus Sulci; Cassini ISS/UVIS/INMS). */
export const ENCELADUS_JETS: readonly PlumeSite[] = [
  { name: 'Baghdad Sulcus I', latDeg: -82.0, lonEastDeg: 28.0, heightKm: 320, radiusKm: 58, strength: 1.25 },
  { name: 'Baghdad Sulcus II', latDeg: -77.5, lonEastDeg: 35.0, heightKm: 260, radiusKm: 48, strength: 1.05 },
  { name: 'Damascus Sulcus I', latDeg: -80.5, lonEastDeg: 68.0, heightKm: 310, radiusKm: 56, strength: 1.20 },
  { name: 'Damascus Sulcus II', latDeg: -75.0, lonEastDeg: 82.0, heightKm: 240, radiusKm: 46, strength: 0.95 },
  { name: 'Cairo Sulcus I', latDeg: -81.5, lonEastDeg: 328.0, heightKm: 280, radiusKm: 54, strength: 1.10 },
  { name: 'Cairo Sulcus II', latDeg: -76.5, lonEastDeg: 318.0, heightKm: 220, radiusKm: 44, strength: 0.90 },
  { name: 'Alexandria Sulcus', latDeg: -74.5, lonEastDeg: 285.0, heightKm: 230, radiusKm: 48, strength: 0.85 },
  { name: 'South Polar Curtain', latDeg: -87.0, lonEastDeg: 15.0, heightKm: 360, radiusKm: 140, strength: 0.65 },
]

/** Observed Voyager 2 south-polar nitrogen geyser plumes on Triton (vertical
 * ~8–10 km stem bending sharply into high-altitude downwind streaks). */
export const TRITON_GEYSERS: readonly PlumeSite[] = [
  { name: 'Mahilani Plume', latDeg: -50.5, lonEastDeg: 359.0, heightKm: 10.5, radiusKm: 7.5, windAzimuthDeg: 255, streakKm: 115, strength: 1.15 },
  { name: 'Hili Plume', latDeg: -57.0, lonEastDeg: 39.0, heightKm: 9.5, radiusKm: 7.0, windAzimuthDeg: 260, streakKm: 105, strength: 1.10 },
  { name: 'Southern Cap Vent A', latDeg: -53.5, lonEastDeg: 18.0, heightKm: 9.0, radiusKm: 6.5, windAzimuthDeg: 252, streakKm: 95, strength: 0.85 },
  { name: 'Southern Cap Vent B', latDeg: -61.5, lonEastDeg: 335.0, heightKm: 8.5, radiusKm: 6.5, windAzimuthDeg: 265, streakKm: 90, strength: 0.80 },
  { name: 'Southern Cap Vent C', latDeg: -59.0, lonEastDeg: 72.0, heightKm: 9.0, radiusKm: 6.5, windAzimuthDeg: 258, streakKm: 95, strength: 0.80 },
]

export const IO_PLUMES: readonly PlumeSite[] = IO_HOTSPOTS
  .filter(h => (h.plumeHeightKm ?? 0) > 0)
  .map(h => ({
    name: h.name,
    latDeg: h.latDeg,
    lonEastDeg: h.lonEastDeg,
    heightKm: h.plumeHeightKm!,
    radiusKm: h.plumeRadiusKm!,
    strength: h.intensity,
  }))

export function plumeSitesFor(id: PlumeBody): readonly PlumeSite[] {
  if (id === 'io') return IO_PLUMES
  if (id === 'enceladus') return ENCELADUS_JETS
  return TRITON_GEYSERS
}

const PLUME_NOISE_GLSL = /* glsl */`
float plHash(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}
float plNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(plHash(i), plHash(i + vec3(1,0,0)), f.x),
        mix(plHash(i + vec3(0,1,0)), plHash(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(plHash(i + vec3(0,0,1)), plHash(i + vec3(1,0,1)), f.x),
        mix(plHash(i + vec3(0,1,1)), plHash(i + vec3(1,1,1)), f.x), f.y),
    f.z);
}
float plFbm(vec3 p) {
  return 0.58 * plNoise(p) + 0.28 * plNoise(p * 2.13 + vec3(3.1, 1.7, 2.4)) + 0.14 * plNoise(p * 4.37 - vec3(1.3, 4.2, 0.9));
}
vec2 plRayBox(vec3 ro, vec3 rd, vec3 bmin, vec3 bmax) {
  vec3 safeRd = mix(rd, vec3(1e-7), lessThan(abs(rd), vec3(1e-7)));
  vec3 inv = 1.0 / safeRd;
  vec3 t0 = (bmin - ro) * inv;
  vec3 t1 = (bmax - ro) * inv;
  vec3 tmin = min(t0, t1);
  vec3 tmax = max(t0, t1);
  float nearT = max(max(tmin.x, tmin.y), tmin.z);
  float farT = min(min(tmax.x, tmax.y), tmax.z);
  return vec2(nearT, farT);
}
`

/** True 3D volumetric ray-marched persistent plume renderer for Io, Enceladus,
 * and Triton. Each plume is ray-marched inside a tight BackSide bounding volume
 * in local vent coordinates, eliminating hollow-shell / mushroom-cap artifacts
 * and yielding soft, wispy ballistic sprays from every viewing angle. */
export class MoonPlumeRenderer {
  readonly id: PlumeBody
  readonly group = new THREE.Group()
  private readonly body: THREE.Mesh
  private readonly radiusAu: number
  private readonly entries: { mesh: THREE.Mesh; mat: THREE.ShaderMaterial }[] = []
  private readonly geometries: THREE.BufferGeometry[] = []
  private readonly bodyPos = new THREE.Vector3()
  private readonly inverseBody = new THREE.Quaternion()
  private readonly sunBody = new THREE.Vector3()
  private readonly camBody = new THREE.Vector3()
  private readonly inverseMesh = new THREE.Quaternion()
  private readonly camLocal = new THREE.Vector3()
  private readonly sunLocal = new THREE.Vector3()
  private disposed = false

  constructor(id: PlumeBody, body: THREE.Mesh) {
    this.id = id
    this.body = body
    this.radiusAu = bodyInfo[id].radiusKm / AU_KM
    this.group.name = `${id}-plumes`

    const sites = plumeSitesFor(id)
    for (let idx = 0; idx < sites.length; idx++) {
      const site = sites[idx]
      const [ux, uy, uz] = latLonEastToUnit(site.latDeg, site.lonEastDeg)
      const up = new THREE.Vector3(ux, uy, uz).normalize()

      const north = new THREE.Vector3(0, 1, 0)
      let east = new THREE.Vector3().crossVectors(north, up)
      if (east.lengthSq() < 1e-6) east.set(1, 0, 0)
      else east.normalize()
      const localNorth = new THREE.Vector3().crossVectors(up, east).normalize()
      const azRad = ((site.windAzimuthDeg ?? 90) * Math.PI) / 180
      const xAxis = localNorth.clone().multiplyScalar(Math.cos(azRad)).addScaledVector(east, Math.sin(azRad)).normalize()
      const zAxis = new THREE.Vector3().crossVectors(xAxis, up).normalize()

      const hAu = site.heightKm / AU_KM
      const rAu = site.radiusKm / AU_KM
      const streakAu = (site.streakKm ?? 95) / AU_KM

      // Bounding box in vent-local space (normalized to unit coordinates inside the shader)
      let bmin: THREE.Vector3
      let bmax: THREE.Vector3
      if (id === 'triton') {
        const rx = streakAu * 1.12
        const ry = hAu * 2.1
        const rz = rAu * 2.4
        bmin = new THREE.Vector3(-rAu * 1.2, 0, -rz)
        bmax = new THREE.Vector3(rx, ry, rz)
      } else {
        const rx = rAu * 1.15
        const ry = hAu * 1.15
        bmin = new THREE.Vector3(-rx, 0, -rx)
        bmax = new THREE.Vector3(rx, ry, rx)
      }

      const size = bmax.clone().sub(bmin)
      const center = bmin.clone().add(bmax).multiplyScalar(0.5)
      const geo = new THREE.BoxGeometry(size.x, size.y, size.z)
      geo.translate(center.x, center.y, center.z)
      this.geometries.push(geo)

      const mat = this.createVolumetricMaterial(site, idx, up, hAu, rAu, streakAu, bmin, bmax)
      const mesh = new THREE.Mesh(geo, mat)
      mesh.position.copy(up).multiplyScalar(this.radiusAu * 1.0002)
      mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xAxis, up, zAxis))
      mesh.renderOrder = 3
      mesh.frustumCulled = false
      mesh.raycast = () => {}
      this.group.add(mesh)
      this.entries.push({ mesh, mat })
    }

    body.add(this.group)
  }

  private createVolumetricMaterial(
    site: PlumeSite,
    seed: number,
    ventDir: THREE.Vector3,
    hAu: number,
    rAu: number,
    streakAu: number,
    bmin: THREE.Vector3,
    bmax: THREE.Vector3,
  ): THREE.ShaderMaterial {
    const isIo = this.id === 'io'
    const isEnceladus = this.id === 'enceladus'
    return new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uCamLocal: { value: new THREE.Vector3(0, 0, 1) },
        uSunLocal: { value: new THREE.Vector3(1, 0, 0) },
        uSunBody: { value: new THREE.Vector3(1, 0, 0) },
        uVentDir: { value: ventDir.clone() },
        uBmin: { value: bmin.clone() },
        uBmax: { value: bmax.clone() },
        uHeight: { value: hAu },
        uRadius: { value: rAu },
        uStreak: { value: streakAu },
        uStrength: { value: site.strength },
        uSeed: { value: seed * 3.17 },
      },
      transparent: true,
      depthWrite: false,
      depthTest: true,
      side: THREE.BackSide,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */`
        varying vec3 vLocalPos;
        void main() {
          vLocalPos = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */`
        uniform float uTime;
        uniform vec3 uCamLocal;
        uniform vec3 uSunLocal;
        uniform vec3 uSunBody;
        uniform vec3 uVentDir;
        uniform vec3 uBmin;
        uniform vec3 uBmax;
        uniform float uHeight;
        uniform float uRadius;
        uniform float uStreak;
        uniform float uStrength;
        uniform float uSeed;
        varying vec3 vLocalPos;
        ${PLUME_NOISE_GLSL}
        void main() {
          vec3 rd = normalize(vLocalPos - uCamLocal);
          vec2 hit = plRayBox(uCamLocal, rd, uBmin, uBmax);
          float tStart = max(0.0, hit.x);
          float tEnd = hit.y;
          if (tEnd <= tStart) discard;

          float ventSun = dot(normalize(uVentDir), normalize(uSunBody));
          float cosPhase = dot(rd, normalize(uSunLocal));

          const int STEPS = 14;
          float dt = (tEnd - tStart) / float(STEPS);
          // Subtle per-fragment jitter prevents slice banding inside the soft plume volume
          float jitter = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);

          vec3 accum = vec3(0.0);
          float optical = 0.0;

          for (int i = 0; i < STEPS; i++) {
            float t = tStart + (float(i) + jitter) * dt;
            vec3 q = uCamLocal + rd * t;
            ${isIo ? `
            // True parabolic ballistic fountain envelope (New Horizons Tvashtar / Galileo Pele):
            // particles spray upward & outward along smooth arcs with zero mushroom-cap overhang.
            float y = q.y / uHeight;
            float r = length(q.xz) / uRadius;
            if (y <= 0.0 || y >= 1.12 || r >= 1.12) continue;
            // Outer parabolic ballistic boundary: h_max(r) = 1 - r^2
            float env = 1.0 - r * r;
            if (env <= 0.0 || y > env + 0.14) continue;
            // Broad rising fountain fan + gentle diffuse ballistic canopy along the parabolic arch
            float coneW = 0.14 + 0.62 * pow(y, 0.72);
            float coreSpray = exp(-pow(r / coneW, 2.0)) * smoothstep(0.0, 0.08, y) * (1.0 - smoothstep(0.55, 1.02, y));
            float archShell = exp(-pow((y - env * 0.90) / 0.19, 2.0)) * smoothstep(0.08, 0.35, y) * (1.0 - smoothstep(0.65, 1.02, r));
            // Fine wispy upward-streaming ballistic filaments (3D FBM advected upward along y)
            float ang = atan(q.z, q.x);
            vec3 nCoord = vec3(q.x / uRadius * 3.4, y * 4.2 - uTime * 0.38, q.z / uRadius * 3.4) + vec3(uSeed);
            float wisp = 0.45 + 0.75 * plFbm(nCoord) * (0.7 + 0.3 * sin(ang * 5.0 + y * 4.0 + uSeed));
            float density = (coreSpray * 0.42 + archShell * 0.58) * wisp * smoothstep(0.0, 0.05, y);
            // High ballistic mist catches sunlight even past the terminator; forward scatter boosts limb glow
            float lit = smoothstep(-0.42, 0.12, ventSun + y * 0.32);
            float fwd = 0.65 + 1.35 * pow(max(0.0, cosPhase), 2.5);
            vec3 mistCol = vec3(0.70, 0.84, 1.00) * (0.28 * lit * fwd);
            // Very localized warm ember reflection right above the erupting caldera (< 8% height)
            float nightVent = smoothstep(0.10, -0.15, ventSun);
            vec3 ventTint = vec3(0.95, 0.32, 0.04) * exp(-y * 18.0) * exp(-r * r * 14.0) * (0.35 * nightVent);
            float dStep = density * (dt / uHeight) * uStrength * 0.55;
            accum += (mistCol + ventTint) * dStep;
            optical += dStep;` : isEnceladus ? `
            // Enceladus supersonic south-polar Tiger Stripe ice-grain jets: narrow wispy collimated sprays
            float y = q.y / uHeight;
            float r = length(q.xz) / uRadius;
            if (y <= 0.0 || y >= 1.08) continue;
            float coneW = 0.09 + 0.86 * pow(y, 0.88);
            if (r > coneW * 1.4) continue;
            float radial = exp(-pow(r / coneW, 2.0));
            float heightFade = smoothstep(0.0, 0.06, y) * pow(max(0.0, 1.0 - y), 1.55);
            vec3 nCoord = vec3(q.x / uRadius * 5.0, y * 5.5 - uTime * 0.75, q.z / uRadius * 5.0) + vec3(uSeed);
            float wisp = 0.52 + 0.68 * plFbm(nCoord);
            float density = radial * heightFade * wisp;
            float lit = smoothstep(-0.55, 0.08, ventSun + y * 0.55);
            float fwd = 0.85 + 2.5 * pow(max(0.0, cosPhase), 3.0);
            vec3 iceCol = vec3(0.82, 0.92, 1.00) * (0.30 * max(0.14, lit) * fwd);
            float dStep = density * (dt / uHeight) * uStrength * 0.72;
            accum += iceCol * dStep;
            optical += dStep;` : `
            // Triton solar-driven nitrogen geyser: delicate vertical wisp shearing into a faint wind-blown trail
            float x = q.x / uStreak;
            float y = q.y / uHeight;
            float z = q.z / uRadius;
            if (y <= 0.0 || y >= 2.0 || x < -0.25 || x > 1.05) continue;
            // Vertical stem near x ~ 0 (0 <= y <= 1.05)
            float rStem = length(vec2(q.x, q.z)) / (uRadius * (0.28 + 0.35 * clamp(y, 0.0, 1.0)));
            float stem = exp(-rStem * rStem) * smoothstep(0.0, 0.08, y) * (1.0 - smoothstep(0.85, 1.18, y));
            // Horizontal wind-sheared cloud deck around y ~ 1.0 for 0 <= x <= 1
            float trailW = 0.45 + 1.35 * max(0.0, x);
            float trailY = exp(-pow((y - 1.0 - 0.12 * clamp(x, 0.0, 1.0)) / (0.22 + 0.25 * max(0.0, x)), 2.0));
            float trailZ = exp(-pow(z / trailW, 2.0));
            float trail = trailY * trailZ * smoothstep(-0.02, 0.08, x) * pow(max(0.0, 1.0 - max(0.0, x)), 1.35);
            vec3 nCoord = vec3(x * 4.5 - uTime * 0.22, y * 3.0, z * 2.5) + vec3(uSeed);
            float wisp = 0.55 + 0.65 * plFbm(nCoord);
            float density = (stem * 0.85 + trail * 0.55) * wisp;
            float lit = smoothstep(-0.18, 0.18, ventSun);
            vec3 col = vec3(0.76, 0.82, 0.88) * (0.34 * max(0.10, lit));
            float dStep = density * (dt / max(uHeight, uRadius)) * uStrength * 0.22;
            accum += col * dStep;
            optical += dStep;`}
          }

          float alpha = clamp(1.0 - exp(-optical), 0.0, ${isIo ? '0.32' : isEnceladus ? '0.52' : '0.38'});
          if (alpha < 0.002) discard;
          gl_FragColor = vec4(accum * (alpha / max(optical, 1e-4)), alpha);
        }
      `,
    })
  }

  get active(): boolean { return this.group.visible }

  update(sunWorld: THREE.Vector3, camera: THREE.Camera, timeSec: number) {
    if (this.disposed) return
    this.body.getWorldPosition(this.bodyPos)
    const dist = camera.position.distanceTo(this.bodyPos)
    const visible = this.body.visible && dist < this.radiusAu * 65
    this.group.visible = visible
    if (!visible) return

    this.body.getWorldQuaternion(this.inverseBody).invert()
    this.sunBody.copy(sunWorld).sub(this.bodyPos).normalize().applyQuaternion(this.inverseBody)
    this.camBody.copy(camera.position).sub(this.bodyPos).applyQuaternion(this.inverseBody)
    const t = timeSec % 3600

    for (const { mesh, mat } of this.entries) {
      this.inverseMesh.copy(mesh.quaternion).invert()
      this.camLocal.copy(this.camBody).sub(mesh.position).applyQuaternion(this.inverseMesh)
      this.sunLocal.copy(this.sunBody).applyQuaternion(this.inverseMesh).normalize()
      mat.uniforms.uTime.value = t
      mat.uniforms.uCamLocal.value.copy(this.camLocal)
      mat.uniforms.uSunLocal.value.copy(this.sunLocal)
      mat.uniforms.uSunBody.value.copy(this.sunBody)
    }
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    this.group.removeFromParent()
    for (const g of this.geometries) g.dispose()
    for (const { mat } of this.entries) mat.dispose()
    this.geometries.length = 0
    this.entries.length = 0
  }
}
