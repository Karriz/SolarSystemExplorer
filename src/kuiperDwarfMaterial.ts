import * as THREE from 'three'
import { appearanceNoise } from './appearanceNoise.ts'
import type { BodyId } from './ephemeris.ts'

export type KuiperDwarfId =
  | 'eris'
  | 'haumea'
  | 'makemake'
  | 'gonggong'
  | 'quaoar'
  | 'orcus'
  | 'sedna'

export type KuiperDwarfRingSpec = {
  innerRadiusKm: number
  outerRadiusKm: number
  color: string
  opacity: number
}

export type KuiperDwarfProfile = {
  id: KuiperDwarfId
  /** Base crust / mid-tone albedo color (sRGB hex). */
  baseColor: string
  /** Dark basins / irradiated tholin crust (sRGB hex). */
  darkColor: string
  /** Bright frost / fresh water-ice ejecta (sRGB hex). */
  brightColor: string
  /** Deterministic 3D noise seed offset. */
  seed: number
  /** Crater density & strength (0..1). */
  craterStrength: number
  /** Polar / frost cap blend (0..1). */
  frostStrength: number
  /** Surface roughness (0.5..1.0). */
  roughness: number
  /** Optional dark regional spot (e.g. Haumea's dark reddish impact spot). */
  spot?: { dir: readonly [number, number, number]; radius: number; color: string }
  /** Optional triaxial semi-axes in km [eqX, polarY, eqZ] (e.g. Haumea). */
  axesKm?: readonly [number, number, number]
  /** Optional narrow ring system (Haumea, Quaoar). */
  ring?: KuiperDwarfRingSpec
  /** Concise note for the collapsible Sources & notes section. */
  surfaceNote: string
}

export const kuiperDwarfProfiles: Record<KuiperDwarfId, KuiperDwarfProfile> = {
  eris: {
    id: 'eris',
    baseColor: '#d7dce0',
    darkColor: '#aeb8c2',
    brightColor: '#f1f5f8',
    seed: 13.7,
    craterStrength: 0.35,
    frostStrength: 0.55,
    roughness: 0.78,
    surfaceNote: 'Procedural nitrogen/methane frost and sparse icy craters (unresolved by spacecraft).',
  },
  haumea: {
    id: 'haumea',
    baseColor: '#d4d9de',
    darkColor: '#adb5bd',
    brightColor: '#eef2f6',
    seed: 29.3,
    craterStrength: 0.25,
    frostStrength: 0.35,
    roughness: 0.74,
    spot: { dir: [0.76, 0.28, 0.58], radius: 0.52, color: '#7f4b3c' },
    // Measured occultation triaxial semi-axes: ~1161 × 852 km equatorial, ~513 km polar
    axesKm: [1161, 513, 852],
    ring: { innerRadiusKm: 2252, outerRadiusKm: 2322, color: '#cfd7df', opacity: 0.34 },
    surfaceNote: 'Procedural crystalline water-ice surface, dark red spot, triaxial shape, and 2,287 km ring.',
  },
  makemake: {
    id: 'makemake',
    baseColor: '#cca082',
    darkColor: '#915c43',
    brightColor: '#e7d5c3',
    seed: 47.1,
    craterStrength: 0.42,
    frostStrength: 0.38,
    roughness: 0.82,
    surfaceNote: 'Procedural reddish methane/ethane frost and tholin plains (unresolved by spacecraft).',
  },
  gonggong: {
    id: 'gonggong',
    baseColor: '#9e5342',
    darkColor: '#632f25',
    brightColor: '#c99f8c',
    seed: 64.8,
    craterStrength: 0.48,
    frostStrength: 0.16,
    roughness: 0.88,
    surfaceNote: 'Procedural red tholin crust and icy impact ejecta (unresolved by spacecraft).',
  },
  quaoar: {
    id: 'quaoar',
    baseColor: '#9c7363',
    darkColor: '#66483d',
    brightColor: '#cfc0b5',
    seed: 81.4,
    craterStrength: 0.44,
    frostStrength: 0.24,
    roughness: 0.86,
    ring: { innerRadiusKm: 4030, outerRadiusKm: 4170, color: '#c7b8ae', opacity: 0.26 },
    surfaceNote: 'Procedural red icy crust, crystalline water-ice patches, and outer 4,100 km ring.',
  },
  orcus: {
    id: 'orcus',
    baseColor: '#a2aab1',
    darkColor: '#687078',
    brightColor: '#dce2e7',
    seed: 96.2,
    craterStrength: 0.52,
    frostStrength: 0.36,
    roughness: 0.84,
    surfaceNote: 'Procedural water-ice crust and bright impact rays (unresolved by spacecraft).',
  },
  sedna: {
    id: 'sedna',
    baseColor: '#aa503d',
    darkColor: '#692d22',
    brightColor: '#cd8c76',
    seed: 112.9,
    craterStrength: 0.4,
    frostStrength: 0.14,
    roughness: 0.9,
    surfaceNote: 'Procedural heavily irradiated crimson tholin crust (unresolved by spacecraft).',
  },
}

export function isKuiperDwarf(id: BodyId): id is KuiperDwarfId {
  return id in kuiperDwarfProfiles
}

const AU_KM = 149_597_870.7

/** Compute exact ellipsoid surface radius in AU along a local unit direction. */
export function kuiperDwarfSurfaceRadiusAu(id: KuiperDwarfId, localDir: THREE.Vector3): number | null {
  const axes = kuiperDwarfProfiles[id].axesKm
  if (!axes) return null
  const len = localDir.length()
  if (len <= 0) return Math.max(axes[0], axes[1], axes[2]) / AU_KM
  const dx = localDir.x / len
  const dy = localDir.y / len
  const dz = localDir.z / len
  const rKm = 1 / Math.hypot(dx / axes[0], dy / axes[1], dz / axes[2])
  return rKm / AU_KM
}

/** Max bounding radius in AU (equals longest semi-axis for triaxial bodies). */
export function kuiperDwarfMaxRadiusAu(id: KuiperDwarfId): number | null {
  const axes = kuiperDwarfProfiles[id].axesKm
  if (!axes) return null
  return Math.max(axes[0], axes[1], axes[2]) / AU_KM
}

/** Deform a unit/sphere BufferGeometry into the body's triaxial ellipsoid in AU. */
export function applyKuiperEllipsoid(geometry: THREE.BufferGeometry, axesKm: readonly [number, number, number]): void {
  const pos = geometry.getAttribute('position')
  const norm = geometry.getAttribute('normal')
  const d = new THREE.Vector3()
  for (let i = 0; i < pos.count; i++) {
    d.fromBufferAttribute(pos, i).normalize()
    const rKm = 1 / Math.hypot(d.x / axesKm[0], d.y / axesKm[1], d.z / axesKm[2])
    const rAu = rKm / AU_KM
    pos.setXYZ(i, d.x * rAu, d.y * rAu, d.z * rAu)
    d.set(d.x / (axesKm[0] * axesKm[0]), d.y / (axesKm[1] * axesKm[1]), d.z / (axesKm[2] * axesKm[2])).normalize()
    norm.setXYZ(i, d.x, d.y, d.z)
  }
  pos.needsUpdate = true
  norm.needsUpdate = true
  geometry.computeBoundingSphere()
  geometry.computeBoundingBox()
}

/** Build a lightweight equatorial ring mesh (for Haumea & Quaoar). */
export function createKuiperDwarfRing(ring: KuiperDwarfRingSpec): THREE.Mesh {
  const innerAu = ring.innerRadiusKm / AU_KM
  const outerAu = ring.outerRadiusKm / AU_KM
  const geo = new THREE.RingGeometry(innerAu, outerAu, 128, 1)
  geo.rotateX(-Math.PI / 2)

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(ring.color) },
      uOpacity: { value: ring.opacity },
      uInner: { value: innerAu },
      uOuter: { value: outerAu },
    },
    vertexShader: /* glsl */ `
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uInner;
      uniform float uOuter;
      varying vec3 vLocalPos;
      void main() {
        float r = length(vLocalPos.xz);
        float t = clamp((r - uInner) / max(uOuter - uInner, 1e-12), 0.0, 1.0);
        float profile = sin(t * 3.14159265);
        float band = 0.75 + 0.25 * sin(t * 18.84955);
        float alpha = uOpacity * pow(profile, 0.65) * band;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  })

  const mesh = new THREE.Mesh(geo, mat)
  mesh.renderOrder = 2
  return mesh
}

/** Create a MeshStandardMaterial enhanced with seamless 3D procedural surface
 * geology (domain-warped tholin/frost terrains, sparse 3D Voronoi craters,
 * optional dark spot, and scale-invariant tangent-space micro-relief). */
export function createKuiperDwarfMaterial(id: KuiperDwarfId): THREE.MeshStandardMaterial {
  const profile = kuiperDwarfProfiles[id]
  const baseColor = new THREE.Color(profile.baseColor)
  const darkColor = new THREE.Color(profile.darkColor)
  const brightColor = new THREE.Color(profile.brightColor)
  const spotDir = profile.spot
    ? new THREE.Vector3(...profile.spot.dir).normalize()
    : new THREE.Vector3(0, 1, 0)
  const spotColor = profile.spot ? new THREE.Color(profile.spot.color) : new THREE.Color(0, 0, 0)

  const material = new THREE.MeshStandardMaterial({
    color: '#ffffff',
    roughness: profile.roughness,
    metalness: 0.0,
  })

  material.customProgramCacheKey = () => 'kuiper-dwarf-v1'
  material.onBeforeCompile = shader => {
    shader.uniforms.kdBaseColor = { value: baseColor }
    shader.uniforms.kdDarkColor = { value: darkColor }
    shader.uniforms.kdBrightColor = { value: brightColor }
    shader.uniforms.kdSpotColor = { value: spotColor }
    shader.uniforms.kdSpotDir = { value: spotDir }
    shader.uniforms.kdSpotRadius = { value: profile.spot ? profile.spot.radius : 0.0 }
    shader.uniforms.kdSeed = { value: profile.seed }
    shader.uniforms.kdCraterStrength = { value: profile.craterStrength }
    shader.uniforms.kdFrostStrength = { value: profile.frostStrength }

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vKdDir;
        varying vec3 vKdAxisX;
        varying vec3 vKdAxisY;
        varying vec3 vKdAxisZ;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vKdDir = normalize(position);
        vKdAxisX = normalize(normalMatrix * vec3(1.0, 0.0, 0.0));
        vKdAxisY = normalize(normalMatrix * vec3(0.0, 1.0, 0.0));
        vKdAxisZ = normalize(normalMatrix * vec3(0.0, 0.0, 1.0));`,
      )

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vKdDir;
        varying vec3 vKdAxisX;
        varying vec3 vKdAxisY;
        varying vec3 vKdAxisZ;
        uniform vec3 kdBaseColor;
        uniform vec3 kdDarkColor;
        uniform vec3 kdBrightColor;
        uniform vec3 kdSpotColor;
        uniform vec3 kdSpotDir;
        uniform float kdSpotRadius;
        uniform float kdSeed;
        uniform float kdCraterStrength;
        uniform float kdFrostStrength;
        ${appearanceNoise}

        vec3 kdHash33(vec3 p) {
          p = fract(p * vec3(0.1031, 0.1030, 0.0973));
          p += dot(p, p.yxz + 33.33);
          return fract((p.xxy + p.yxx) * p.zyx);
        }

        // Sparse 3D Voronoi crater layer: only ~28% of cells contain a crater.
        // Returns (heightDelta, ejectaMask).
        vec2 kdCraterLayer(vec3 p, float scale, float seed, float density) {
          vec3 q = p * scale + vec3(seed * 1.37, seed * 0.71, seed * 2.13);
          vec3 cell = floor(q);
          vec3 frac = fract(q);
          float hSum = 0.0;
          float eSum = 0.0;
          for (int x = -1; x <= 1; x++) {
            for (int y = -1; y <= 1; y++) {
              for (int z = -1; z <= 1; z++) {
                vec3 neighbor = vec3(float(x), float(y), float(z));
                vec3 rnd = kdHash33(cell + neighbor);
                if (rnd.x > density) continue;
                vec3 diff = neighbor + (0.2 + 0.6 * rnd) - frac;
                float d = length(diff);
                float radius = 0.18 + 0.24 * rnd.y;
                if (d > radius * 1.65) continue;
                float rNorm = d / radius;
                // Soft bowl + subtle rim
                float bowl = (smoothstep(0.0, 0.92, rNorm) - 1.0) * 0.55;
                float rim = exp(-pow((rNorm - 0.96) / 0.22, 2.0)) * 0.24;
                float h = (bowl + rim) * smoothstep(1.55, 0.95, rNorm);
                float ejecta = exp(-pow((rNorm - 1.08) / 0.38, 2.0)) * step(0.45, rnd.z);
                hSum += h;
                eSum = max(eSum, ejecta);
              }
            }
          }
          return vec2(clamp(hSum, -0.7, 0.4), eSum);
        }

        float kdFbmRaw(vec3 p) {
          float res = 0.0, w = 0.5;
          for (int i = 0; i < 4; i++) {
            res += w * (noise3(p) - 0.5);
            p = p * 2.03 + vec3(11.7, 3.1, 7.8);
            w *= 0.5;
          }
          return res;
        }

        float kdReliefHeight(vec3 p, vec3 seedVec, float plainMask, float c1Vis, float c2Vis) {
          float macro = kdFbmRaw(p * 2.6 + seedVec);
          float mid = kdFbmRaw(p * 8.0 - seedVec * 0.5);
          vec2 c1 = kdCraterLayer(p, 4.2, kdSeed, 0.26) * c1Vis;
          vec2 c2 = kdCraterLayer(p, 11.5, kdSeed + 19.4, 0.22) * c2Vis;
          float craterH = (c1.x * 0.8 + c2.x * 0.35) * kdCraterStrength * plainMask;
          return macro * 0.28 + mid * 0.12 + craterH * 0.45;
        }`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        vec3 kdP = normalize(vKdDir);
        vec3 kdSeedVec = vec3(kdSeed * 1.7, kdSeed * 2.3, kdSeed * 0.9);
        vec3 kdWarp = vec3(
          filteredFbm(kdP * 2.0 + kdSeedVec),
          filteredFbm(kdP * 2.0 + kdSeedVec + vec3(5.2, 1.3, 8.7)),
          filteredFbm(kdP * 2.0 + kdSeedVec + vec3(2.8, 9.1, 3.4))
        );
        float kdMacro = filteredFbm(kdP * 2.4 + kdWarp * 0.8 + kdSeedVec);
        float kdMid = filteredFbm(kdP * 7.2 + kdWarp * 0.35 - kdSeedVec * 0.5);
        float kdFine = filteredFbm(kdP * 20.0 + kdSeedVec * 1.9);

        // Smooth cryo-resurfaced plains have fewer craters than older dark highlands
        float kdPlainMask = smoothstep(0.12, -0.22, kdMacro) * 0.65 + 0.35;

        float kdFoot = max(length(dFdx(kdP)), length(dFdy(kdP)));
        float kdC1Vis = 1.0 - smoothstep(0.05, 0.16, kdFoot);
        float kdC2Vis = 1.0 - smoothstep(0.015, 0.05, kdFoot);
        vec2 kdC1 = kdCraterLayer(kdP, 4.2, kdSeed, 0.26) * kdC1Vis;
        vec2 kdC2 = kdCraterLayer(kdP, 11.5, kdSeed + 19.4, 0.22) * kdC2Vis;
        float kdCraterH = (kdC1.x * 0.8 + kdC2.x * 0.35) * kdCraterStrength * kdPlainMask;
        float kdEjecta = clamp((kdC1.y * 0.6 + kdC2.y * 0.35) * kdCraterStrength * kdPlainMask, 0.0, 1.0);

        float kdTerrain = clamp(0.5 + kdMacro * 0.9 + kdMid * 0.32 + kdFine * 0.1, 0.0, 1.0);
        vec3 kdCol = mix(kdDarkColor, kdBaseColor, smoothstep(0.18, 0.62, kdTerrain));
        kdCol = mix(kdCol, kdBrightColor, smoothstep(0.62, 0.92, kdTerrain) * 0.62);

        // Latitude frost / bright polar plains
        float kdLatFrost = smoothstep(0.45, 0.95, abs(kdP.y) + kdMacro * 0.22) * kdFrostStrength;
        kdCol = mix(kdCol, kdBrightColor, kdLatFrost * 0.48);

        // Subtle icy crater ejecta & floor shading
        kdCol = mix(kdCol, kdBrightColor, kdEjecta * 0.32);
        kdCol *= 1.0 + clamp(kdCraterH * 0.18, -0.14, 0.1);

        // Optional dark regional spot (e.g. Haumea)
        if (kdSpotRadius > 0.001) {
          float spotAng = acos(clamp(dot(kdP, normalize(kdSpotDir)), -1.0, 1.0));
          float spotMask = 1.0 - smoothstep(kdSpotRadius * 0.45, kdSpotRadius, spotAng + kdMid * 0.18);
          kdCol = mix(kdCol, kdSpotColor, spotMask * 0.72);
        }

        diffuseColor.rgb *= kdCol;`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        {
          // Scale-invariant tangent-space normal perturbation in unit-sphere space
          float kdBumpFade = 1.0 - smoothstep(0.06, 0.2, kdFoot);
          if (kdBumpFade > 0.001) {
            vec3 kdUpF = abs(kdP.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
            vec3 kdObjT = normalize(cross(kdUpF, kdP));
            vec3 kdObjB = cross(kdP, kdObjT);
            float kdEps = clamp(kdFoot * 0.9, 0.0015, 0.015);
            float h0 = kdReliefHeight(kdP, kdSeedVec, kdPlainMask, kdC1Vis, kdC2Vis);
            float hT = kdReliefHeight(normalize(kdP + kdObjT * kdEps), kdSeedVec, kdPlainMask, kdC1Vis, kdC2Vis);
            float hB = kdReliefHeight(normalize(kdP + kdObjB * kdEps), kdSeedVec, kdPlainMask, kdC1Vis, kdC2Vis);
            float dT = clamp((hT - h0) / kdEps, -3.0, 3.0);
            float dB = clamp((hB - h0) / kdEps, -3.0, 3.0);
            float kdBumpScale = 0.045 * kdBumpFade;
            vec3 kdObjGrad = kdObjT * dT + kdObjB * dB;
            vec3 kdPerturb = normalize(vKdAxisX) * kdObjGrad.x + normalize(vKdAxisY) * kdObjGrad.y + normalize(vKdAxisZ) * kdObjGrad.z;
            normal = normalize(normal - kdBumpScale * kdPerturb);
          }
        }`,
      )
  }

  return material
}
