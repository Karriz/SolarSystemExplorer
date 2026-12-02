import * as THREE from 'three'
import { tileKey } from './terrainPilot.ts'
import type { TileAddress, TileBounds } from './surfaceTiles.ts'
import type { EarthVectorSource } from './EarthVectorSource.ts'
import type { EarthMaterialState } from './earthSurfaceMaterial.ts'
import type { AtmosphericLighting } from './AtmosphereRenderer.ts'
import { configureAtmosphericLighting } from './atmosphericLighting.ts'
import { configurePlanetaryLighting, type PlanetaryLightingState } from './planetaryLighting.ts'
import { configureTerrainShadowFade } from './terrainShadows.ts'
import {
  EARTH_RADIUS_METERS,
  TREE_STRIDE,
  type EarthFeatureBuildInput,
  type EarthFeatureTileData,
} from './earthFeatureGeometry.ts'

export type VisibleEarthTile = {
  address: TileAddress
  bounds: TileBounds
  origin: THREE.Vector3
  heights: Float32Array
  heightSize: number
  surfaceVersion: string
  exaggeration: number
}

export type EarthFeatureMetrics = {
  enabled: boolean
  visibleTiles: number
  cachedTiles: number
  roads: number
  buildings: number
  measuredBuildings: number
  inferredBuildings: number
  trees: number
  triangles: number
  memoryBytes: number
  budget: number
  builds: number
  buildMs: number
}

type FeatureEntry = {
  key: string
  address: TileAddress
  bounds: TileBounds
  surfaceVersion: string
  exaggeration: number
  group?: THREE.Group
  roofGrid?: Float32Array
  roofGridSize?: number
  maxHeight: number
  roads: number
  buildings: number
  measuredBuildings: number
  inferredBuildings: number
  trees: number
  triangles: number
  bytes: number
  building: boolean
  stale: boolean
  used: number
  visible: boolean
}

const FEATURE_ENTER_ALTITUDE_METERS = 12_500
const FEATURE_EXIT_ALTITUDE_METERS = 14_500
const TREE_SHADOW_DISTANCE_METERS = 1_400
const FEATURE_BUDGET_BYTES = 32 * 1024 * 1024

/** Merge multiple vertex-colored BufferGeometries (all non-indexed) into one lightweight tree archetype. */
function mergeTreeParts(parts: { geom: THREE.BufferGeometry; color: [number, number, number]; offsetY: number; offsetX?: number; offsetZ?: number }[]): THREE.BufferGeometry {
  const pos: number[] = [], norm: number[] = [], col: number[] = []
  for (const part of parts) {
    const g = part.geom.index ? part.geom.toNonIndexed() : part.geom
    const p = g.getAttribute('position'), n = g.getAttribute('normal')
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i) + (part.offsetX ?? 0)
      const y = p.getY(i) + part.offsetY
      const z = p.getZ(i) + (part.offsetZ ?? 0)
      pos.push(x, y, z)
      norm.push(n.getX(i), n.getY(i), n.getZ(i))
      // Baked vertical canopy AO (brighter sunlit crown, deeper shaded base)
      const shade = 0.68 + Math.min(1, Math.max(0, y)) * 0.38
      col.push(part.color[0] * shade, part.color[1] * shade, part.color[2] * shade)
    }
    if (g !== part.geom) g.dispose()
    part.geom.dispose()
  }
  const out = new THREE.BufferGeometry()
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  out.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3))
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  return out
}

/** Build 4 ultra-lightweight biome tree geometries (unit height = 1, unit radius = 1, +Y up). */
function createTreeArchetypes(): [THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry] {
  const trunkColor: [number, number, number] = [0.16, 0.11, 0.07]
  // 0: Boreal / Alpine Conifer (trunk + 2 stacked tapered 4-sided tiers, ~16 tris)
  const conifer = mergeTreeParts([
    { geom: new THREE.CylinderGeometry(0.11, 0.21, 0.24, 4, 1, true), color: trunkColor, offsetY: 0.12, offsetZ: 0 },
    { geom: new THREE.ConeGeometry(1.0, 0.56, 4, 1, false), color: [0.042, 0.10, 0.045], offsetY: 0.46, offsetZ: 0 },
    { geom: new THREE.ConeGeometry(0.66, 0.48, 4, 1, false), color: [0.052, 0.122, 0.052], offsetY: 0.76, offsetZ: 0 },
  ])
  // 1: Temperate Broadleaf (trunk + organic faceted crown, ~20 tris)
  const broadleaf = mergeTreeParts([
    { geom: new THREE.CylinderGeometry(0.13, 0.23, 0.42, 4, 1, true), color: trunkColor, offsetY: 0.21, offsetZ: 0 },
    { geom: new THREE.OctahedronGeometry(0.84, 1), color: [0.068, 0.148, 0.046], offsetY: 0.68, offsetZ: 0 },
  ])
  // 2: Tropical Canopy (tall trunk + wide umbrella crown, ~18 tris)
  const tropical = mergeTreeParts([
    { geom: new THREE.CylinderGeometry(0.10, 0.19, 0.62, 4, 1, true), color: trunkColor, offsetY: 0.31, offsetZ: 0 },
    { geom: new THREE.ConeGeometry(1.0, 0.36, 5, 1, false), color: [0.05, 0.145, 0.042], offsetY: 0.82, offsetZ: 0 },
  ])
  // 3: Arid / Mediterranean Scrub (compact shrub form, ~14 tris)
  const scrub = mergeTreeParts([
    { geom: new THREE.CylinderGeometry(0.14, 0.21, 0.24, 4, 1, true), color: trunkColor, offsetY: 0.12, offsetZ: 0 },
    { geom: new THREE.DodecahedronGeometry(0.86, 0), color: [0.11, 0.14, 0.065], offsetY: 0.55, offsetZ: 0 },
  ])
  return [conifer, broadleaf, tropical, scrub]
}

/** Attach atmospheric + planetary lighting to shared feature materials (including
 * InstancedMesh) without requiring per-tile moonOrigin / moonMetersPerUnit uniforms.
 * Also applies hemisphere sky-vs-ground bounce modulation so vertical walls and
 * shaded facets read with crisp 3D depth instead of flat isotropic ambient fill. */
export function patchFeatureLighting(
  mat: THREE.MeshStandardMaterial,
  tag: string,
  atmosphericLighting?: AtmosphericLighting,
  planetaryLighting?: PlanetaryLightingState,
  shadowFade = false,
) {
  if (atmosphericLighting) configureAtmosphericLighting(mat, atmosphericLighting)
  if (planetaryLighting) configurePlanetaryLighting(mat, planetaryLighting, tag)
  if (shadowFade) configureTerrainShadowFade(mat)
  if (!atmosphericLighting && !planetaryLighting) return
  const prev = mat.onBeforeCompile
  const prevKey = mat.customProgramCacheKey()
  mat.onBeforeCompile = (shader, renderer) => {
    prev.call(mat, shader, renderer)
    if (atmosphericLighting) {
      shader.vertexShader = `uniform vec3 atmCameraKm; uniform mat3 atmViewToBody;\n${shader.vertexShader}`
      shader.vertexShader = shader.vertexShader
        .replace('vAtmospherePointKm=(position+moonOrigin)*moonMetersPerUnit*0.001;', '')
        .replace('vPlanetaryPointKm = position * 149597870.7;', '')
        .replace('vPlanetaryPointKm = (position + moonOrigin) * moonMetersPerUnit * 0.001;', '')
        .replace('#include <project_vertex>', `#include <project_vertex>
          vec3 featPointKm = atmCameraKm + atmViewToBody * (mvPosition.xyz * 149597870.7);
          vAtmospherePointKm = featPointKm;
          ${planetaryLighting ? 'vPlanetaryPointKm = featPointKm;' : ''}`)
      // Modulate isotropic sky irradiance by local hemisphere orientation:
      // roofs see full sky, vertical walls see ~58% sky + warm sunlit ground bounce,
      // undersides stay deeper in ambient shadow.
      shader.fragmentShader = shader.fragmentShader.replace(
        'vec3 irradiance = mix(getAmbientLightIrradiance(ambientLightColor),atmSkyIrradiance(atmSurfacePoint),atmEnabled);',
        `vec3 featSkyIrr = atmSkyIrradiance(atmSurfacePoint);
        vec3 featSurfUnit = normalize(atmSurfacePoint);
        vec3 featNormBody = normalize(atmViewToBody * geometryNormal);
        float featUpDot = clamp(dot(featNormBody, featSurfUnit), -1.0, 1.0);
        float featSkyVis = mix(0.28, 1.0, featUpDot * 0.5 + 0.5);
        float featSunElev = max(0.0, dot(featSurfUnit, atmSunDirection));
        // Subtle directional fill between adjacent shaded N/E/S/W walls for crisp 3D corners.
        float featDirContrast = mix(0.91, 1.09, clamp(dot(featNormBody, normalize(vec3(0.45, 0.25, 0.85))) * 0.5 + 0.5, 0.0, 1.0));
        vec3 featGroundBounce = vec3(1.12, 1.00, 0.85) * (0.20 * (1.0 - abs(featUpDot)) * smoothstep(0.0, 0.35, featSunElev));
        vec3 featHemiIrr = featSkyIrr * (featSkyVis * featDirContrast + featGroundBounce);
        vec3 irradiance = mix(getAmbientLightIrradiance(ambientLightColor), featHemiIrr, atmEnabled);`,
      )
    }
  }
  mat.customProgramCacheKey = () => `${prevKey}/earth-feat-lit-v4`
}

function createRoadMaterial(
  earthState: EarthMaterialState,
  atmosphericLighting?: AtmosphericLighting,
  planetaryLighting?: PlanetaryLightingState,
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.84,
    metalness: 0.03,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
  })
  mat.onBeforeCompile = shader => {
    shader.uniforms.earthSunDir = earthState.sunDir ?? { value: new THREE.Vector3(1, 0, 0) }
    shader.vertexShader = `attribute float aKind; varying float vRoadKind; varying vec2 vRoadUv; varying float vRoadDistM;\n${shader.vertexShader}`
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vRoadKind = aKind;
      vRoadUv = uv;`)
    shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      vRoadDistM = length(mvPosition.xyz) * 149597870700.0;`)
    shader.fragmentShader = `uniform vec3 earthSunDir; varying float vRoadKind; varying vec2 vRoadUv; varying float vRoadDistM;\n${shader.fragmentShader}`
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      float edgeDist = min(vRoadUv.x, 1.0 - vRoadUv.x);
      float roadFwX = max(fwidth(vRoadUv.x), 0.004);
      float roadFwY = max(fwidth(vRoadUv.y), 0.02);
      float detailVis = 1.0 - smoothstep(0.16, 0.52, roadFwX);
      float roadRough = 0.84;
      float roadMetal = 0.03;
      // Match rasterized mask road base albedo (~0.085..0.092) for seamless mid-range handoff.
      vec3 roadCol = vec3(0.085, 0.088, 0.092);
      // Anti-aliased subtle asphalt grain visible only up close.
      float grainVis = (1.0 - smoothstep(0.15, 0.55, roadFwY * 0.45)) * (1.0 - smoothstep(180.0, 900.0, vRoadDistM));
      float grain = sin(vRoadUv.x * 37.0 + vRoadUv.y * 0.7) * cos(vRoadUv.y * 1.15 - vRoadUv.x * 19.0) * 0.012 * grainVis;

      if (vRoadKind > 5.5) {
        // Kind 6: 3D bridge concrete side girder / parapet
        float vGrad = smoothstep(0.0, 0.5, vRoadUv.x);
        roadCol = mix(vec3(0.16, 0.165, 0.17), vec3(0.30, 0.305, 0.30), vGrad);
        roadRough = 0.90;
      } else if ((vRoadKind > 2.5 && vRoadKind < 3.5) || (vRoadKind > 4.5 && vRoadKind < 5.5)) {
        // Kind 3 (ground rail) & Kind 5 (rail bridge): gravel ballast + sleepers + metallic steel rails
        bool isRailBridge = vRoadKind > 4.5;
        float sleeperFade = 1.0 - smoothstep(0.25, 0.75, roadFwY * 1.45);
        float sleeper = mix(0.5, smoothstep(0.34, 0.54, abs(fract(vRoadUv.y * 1.45) - 0.5)), sleeperFade);
        vec3 ballastCol = isRailBridge ? vec3(0.22, 0.22, 0.22) : vec3(0.125, 0.11, 0.095);
        roadCol = mix(ballastCol, vec3(0.17, 0.16, 0.15), sleeper);
        float rail = (smoothstep(0.055 + roadFwX, 0.018, abs(vRoadUv.x - 0.34))
          + smoothstep(0.055 + roadFwX, 0.018, abs(vRoadUv.x - 0.66))) * detailVis;
        float railMask = clamp(rail, 0.0, 1.0);
        roadCol = mix(roadCol, vec3(0.42, 0.44, 0.47), railMask);
        roadRough = mix(0.92, 0.32, railMask);
        roadMetal = mix(0.02, 0.55, railMask);
      } else {
        bool isBridgeDeck = vRoadKind > 3.5 && vRoadKind < 4.5;
        bool isMotorway = vRoadKind < 0.5;
        bool isArterial = vRoadKind >= 0.5 && vRoadKind < 1.5;
        bool isLocal = vRoadKind >= 1.5 && vRoadKind < 2.5;
        if (isLocal) {
          // Slightly warmer urban pavement with concrete curb shoulder.
          roadCol = vec3(0.105, 0.106, 0.108) + grain;
          float curb = (1.0 - smoothstep(0.03, max(0.09, roadFwX), edgeDist)) * detailVis;
          roadCol = mix(roadCol, vec3(0.24, 0.238, 0.23), curb * 0.65);
          roadRough = 0.87;
        } else {
          // Dark asphalt with subtle tire-track wear along carriageway lanes.
          float wear = (exp(-pow((vRoadUv.x - 0.30) * 8.0, 2.0)) + exp(-pow((vRoadUv.x - 0.70) * 8.0, 2.0))) * 0.016 * detailVis;
          roadCol = (isMotorway ? vec3(0.074, 0.077, 0.082) : vec3(0.084, 0.087, 0.092)) + grain + wear;
          roadCol *= mix(0.78, 1.0, smoothstep(0.0, max(0.10, roadFwX), edgeDist));
          roadRough = mix(0.84, 0.74, wear * 20.0);
          // Anti-aliased dashed centerline on motorways, arterials, and road bridges
          float centerMask = smoothstep(0.028 + roadFwX, 0.010, abs(vRoadUv.x - 0.5)) * detailVis;
          float dashPhase = fract(vRoadUv.y * 0.085);
          float dashFw = roadFwY * 0.085;
          float dash = mix(0.45, smoothstep(0.46 - dashFw, 0.46 + dashFw, dashPhase), 1.0 - smoothstep(0.2, 0.6, dashFw));
          vec3 centerLineCol = isMotorway ? vec3(0.62, 0.60, 0.52) : vec3(0.56, 0.55, 0.52);
          roadCol = mix(roadCol, centerLineCol, centerMask * dash * 0.82);
          if (isMotorway || isBridgeDeck) {
            float edgeStripe = smoothstep(0.025 + roadFwX, 0.009, abs(edgeDist - 0.085)) * detailVis;
            roadCol = mix(roadCol, vec3(0.54, 0.54, 0.52), edgeStripe * 0.68);
          }
          if (isBridgeDeck) {
            // Concrete bridge deck blend + bright concrete parapet edge strips.
            roadCol = mix(roadCol, vec3(0.24, 0.245, 0.24), 0.28);
            float parapet = (1.0 - smoothstep(0.02, max(0.055, roadFwX), edgeDist)) * detailVis;
            roadCol = mix(roadCol, vec3(0.36, 0.365, 0.36), parapet * 0.85);
          }
        }
      }
      diffuseColor.rgb = roadCol;`)
    shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = roadRough;`)
    shader.fragmentShader = shader.fragmentShader.replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
      metalnessFactor = roadMetal;`)
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      ${atmosphericLighting ? `
      float roadNight = smoothstep(0.07, -0.14, dot(normalize(vAtmospherePointKm), normalize(earthSunDir)));
      bool hasLamps = (vRoadKind < 2.5) || (vRoadKind > 3.5 && vRoadKind < 4.5);
      if (roadNight > 0.001 && hasLamps) {
        float lampFreq = vRoadKind < 0.5 ? 0.12 : 0.17;
        float lampFw = fwidth(vRoadUv.y * lampFreq);
        float lampAlong = mix(0.32, pow(max(0.0, cos(vRoadUv.y * lampFreq)), 5.0), 1.0 - smoothstep(0.35, 1.15, lampFw));
        // Concentrate warm streetlight pools along outer shoulders/medians.
        float shoulderPool = 0.55 + 0.45 * smoothstep(0.05, 0.45, abs(vRoadUv.x - 0.5) * 2.0);
        vec3 lampTint = vRoadKind < 0.5 ? vec3(0.50, 0.36, 0.18) : vec3(0.45, 0.30, 0.14);
        float lampGain = vRoadKind < 1.5 || (vRoadKind > 3.5 && vRoadKind < 4.5) ? 0.48 : 0.22;
        totalEmissiveRadiance += lampTint * (lampAlong * shoulderPool * roadNight * lampGain);
      }` : ''}`)
  }
  mat.customProgramCacheKey = () => 'earth-roads-v3'
  patchFeatureLighting(mat, 'earth-roads', atmosphericLighting, planetaryLighting, true)
  return mat
}

function createBuildingMaterial(
  earthState: EarthMaterialState,
  atmosphericLighting?: AtmosphericLighting,
  planetaryLighting?: PlanetaryLightingState,
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.86,
    metalness: 0.05,
  })
  mat.onBeforeCompile = shader => {
    shader.uniforms.earthSunDir = earthState.sunDir ?? { value: new THREE.Vector3(1, 0, 0) }
    shader.vertexShader = `attribute vec4 aBuildStyle; varying vec4 vBuildStyle; varying vec2 vBuildUv; varying float vBuildDistM;\n${shader.vertexShader}`
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vBuildStyle = aBuildStyle;
      vBuildUv = uv;`)
    shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      vBuildDistM = length(mvPosition.xyz) * 149597870700.0;
      ${atmosphericLighting ? `
      // Smoothly emerge distant buildings from ground level over 13.5 km -> 8.5 km
      // so city skylines never pop in abruptly at tile boundaries; exact measured height inside 8.5 km.
      float bEmerge = 1.0 - smoothstep(8500.0, 13500.0, vBuildDistM);
      if (bEmerge < 0.999) {
        float liftM = aBuildStyle.x > 0.5 ? max(0.0, uv.y) : aBuildStyle.w;
        vec3 bPointKm = atmCameraKm + atmViewToBody * (mvPosition.xyz * 149597870.7);
        vec3 bUpView = normalize(normalize(bPointKm) * atmViewToBody);
        mvPosition.xyz -= bUpView * (liftM * (1.0 - bEmerge) / 149597870700.0);
        gl_Position = projectionMatrix * mvPosition;
      }` : ''}`)
    shader.fragmentShader = `uniform vec3 earthSunDir; varying vec4 vBuildStyle; varying vec2 vBuildUv; varying float vBuildDistM;\n${shader.fragmentShader}`
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      float isWall = vBuildStyle.x;
      float glassRatio = vBuildStyle.y;
      float bSeed = vBuildStyle.z;
      float bHeight = max(2.5, vBuildStyle.w);
      float winMask = 0.0;
      float winLit = 0.0;
      float roofRough = 0.88;
      if (isWall > 0.5) {
        // Height- & seed-driven architectural bays with full fwidth anti-aliasing (zero moire).
        bool isTower = bHeight > 32.0;
        float bayW = isTower ? mix(2.0, 2.8, fract(bSeed * 5.1)) : mix(2.2, 3.0, fract(bSeed * 3.7));
        float floorH = isTower ? 3.45 : (bHeight > 14.0 ? 3.25 : 3.05);
        vec2 gridUv = vec2(vBuildUv.x / bayW, max(0.0, vBuildUv.y) / floorH);
        vec2 fw = max(fwidth(gridUv), vec2(0.002));
        float detailFade = 1.0 - smoothstep(0.22, 0.55, max(fw.x, fw.y));
        vec2 cell = floor(gridUv);
        vec2 f = fract(gridUv);
        // Curtain-wall towers have wider horizontal glazing bands; masonry/residential have punched bays.
        float wxMin = isTower ? 0.09 : 0.20;
        float wxMax = isTower ? 0.91 : 0.80;
        float wyMin = isTower ? 0.22 : 0.28;
        float wyMax = isTower ? 0.88 : 0.78;
        float inX = smoothstep(wxMin - fw.x, wxMin + fw.x, f.x) * (1.0 - smoothstep(wxMax - fw.x, wxMax + fw.x, f.x));
        float inY = smoothstep(wyMin - fw.y, wyMin + fw.y, f.y) * (1.0 - smoothstep(wyMax - fw.y, wyMax + fw.y, f.y));
        float meanPane = (wxMax - wxMin) * (wyMax - wyMin);
        float topDist = bHeight - vBuildUv.y;
        float belowParapet = smoothstep(0.35, 0.95, topDist);
        float abovePlinth = smoothstep(2.8, 3.5, vBuildUv.y);
        float pane = mix(meanPane, inX * inY, detailFade) * abovePlinth * belowParapet;
        winMask = pane * glassRatio;

        // Horizontal floor spandrel & subtle parapet cornice trim.
        float spandrel = smoothstep(0.14 + fw.y, 0.04, abs(f.y - 0.12)) * detailFade * abovePlinth * belowParapet;
        float parapetBand = (1.0 - smoothstep(0.25, 0.85, topDist)) * (1.0 - smoothstep(0.18, 0.50, fw.y));
        float plinthZone = 1.0 - abovePlinth;
        // Ground-floor lobby / retail glass band on mid- and high-rise buildings.
        float lobbyGlass = (bHeight > 13.0 ? 1.0 : 0.25) * plinthZone
          * smoothstep(0.45, 0.9, vBuildUv.y) * (1.0 - smoothstep(2.4, 2.9, vBuildUv.y))
          * mix(0.5, smoothstep(0.12, 0.20, f.x) * (1.0 - smoothstep(0.80, 0.88, f.x)), detailFade);
        winMask = clamp(max(winMask, lobbyGlass * 0.78), 0.0, 1.0);

        vec3 glassCol = mix(vec3(0.055, 0.085, 0.125), vec3(0.105, 0.145, 0.195), bSeed);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.82, spandrel * 0.42);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.84 + vec3(0.025), plinthZone * 0.55);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.12 + vec3(0.02), parapetBand * 0.5);
        diffuseColor.rgb = mix(diffuseColor.rgb, glassCol, winMask * 0.84);
        // Crisp ground-contact ambient occlusion anchored right at sidewalk level (vBuildUv.y == 0).
        diffuseColor.rgb *= mix(0.74, 1.0, smoothstep(-0.3, 4.2, vBuildUv.y));

        // Correlated office floor bands on towers + varied residential room lights.
        float floorHash = fract(sin((cell.y + bSeed * 71.0) * 127.1) * 43758.5453);
        float cellHash = fract(sin(dot(cell + bSeed * 97.0, vec2(127.1, 311.7))) * 43758.5453);
        float litThresh = isTower ? mix(0.52, 0.82, floorHash) : 0.68;
        float upperLit = mix(0.12, inX * inY * step(litThresh, cellHash), detailFade) * abovePlinth * belowParapet;
        float lobbyLit = lobbyGlass * (0.45 + 0.35 * step(0.4, fract(bSeed * 19.3)));
        winLit = max(upperLit, lobbyLit);
      } else {
        // Rooftop detail: subtle gravel/membrane/slate variation + perimeter parapet shading.
        float edgeR = length(vBuildUv);
        float roofTex = 0.92 + 0.11 * sin(bSeed * 19.3 + vBuildUv.x * 0.11) * cos(bSeed * 11.7 + vBuildUv.y * 0.11);
        float mechPatch = smoothstep(0.65, 0.85, sin(vBuildUv.x * 0.25 + bSeed * 31.0) * cos(vBuildUv.y * 0.25 - bSeed * 17.0));
        diffuseColor.rgb *= roofTex;
        if (bHeight > 16.0) {
          // Commercial flat roof subtle mechanical penthouse & gravel contrast.
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.82 + vec3(0.03), mechPatch * 0.35 * smoothstep(2.0, 8.0, edgeR));
          roofRough = 0.91;
        } else {
          roofRough = 0.84;
        }
      }`)
    shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = isWall > 0.5 ? mix(roughnessFactor, 0.16, winMask) : roofRough;`)
    shader.fragmentShader = shader.fragmentShader.replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
      metalnessFactor = mix(metalnessFactor, 0.22, winMask);`)
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      ${atmosphericLighting ? `
      vec3 bSurfUnit = normalize(vAtmospherePointKm);
      vec3 bSunDir = normalize(earthSunDir);
      float nightDot = dot(bSurfUnit, bSunDir);
      if (winMask > 0.01 && atmEnabled > 0.0) {
        // Lightweight analytical sky & horizon reflection on architectural glass panes.
        vec3 bReflBody = normalize(atmViewToBody * reflect(-geometryViewDir, geometryNormal));
        float bReflUp = clamp(dot(bReflBody, bSurfUnit), -0.2, 1.0);
        float bNdotV = clamp(dot(geometryNormal, geometryViewDir), 0.0, 1.0);
        float bFresnel = 0.04 + 0.72 * pow(1.0 - bNdotV, 4.0);
        float bDay = smoothstep(-0.08, 0.20, nightDot);
        float bSunset = exp(-pow((nightDot - 0.04) * 6.5, 2.0));
        vec3 zenithCol = vec3(0.16, 0.36, 0.68);
        vec3 horizCol = mix(vec3(0.55, 0.68, 0.82), vec3(0.88, 0.44, 0.22), bSunset * 0.75);
        vec3 skyEnv = mix(horizCol, zenithCol, smoothstep(0.0, 0.65, max(0.0, bReflUp))) * (0.55 + 0.45 * bDay);
        vec3 groundEnv = vec3(0.11, 0.105, 0.095) * bDay;
        vec3 envRefl = mix(groundEnv, skyEnv, smoothstep(-0.15, 0.12, bReflUp)) * (0.35 + 0.65 * bDay);
        reflectedLight.indirectSpecular += envRefl * (winMask * bFresnel * atmEnabled * 0.85);
      }
      if (winLit > 0.005) {
        // Radial Earth surface normal ensures night windows only glow after sunset, never on daytime shadow walls.
        float bNight = smoothstep(0.07, -0.14, nightDot);
        vec3 warmGlow = mix(vec3(0.92, 0.66, 0.30), vec3(0.74, 0.82, 0.94), fract(vBuildStyle.z * 13.7));
        totalEmissiveRadiance += warmGlow * (winLit * bNight * 0.66);
      }` : ''}`)
  }
  mat.customProgramCacheKey = () => 'earth-buildings-v3'
  patchFeatureLighting(mat, 'earth-buildings', atmosphericLighting, planetaryLighting, true)
  return mat
}

function createTreeMaterial(
  earthState: EarthMaterialState,
  atmosphericLighting?: AtmosphericLighting,
  planetaryLighting?: PlanetaryLightingState,
): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.94,
    metalness: 0.0,
  })
  mat.onBeforeCompile = shader => {
    shader.uniforms.earthTime = earthState.time
    shader.vertexShader = `uniform float earthTime;\n${shader.vertexShader}`
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      #ifdef USE_INSTANCING
        // Smooth distance-based canopy emergence prevents square tile cutoffs across hillsides.
        vec4 treeBaseMv = modelViewMatrix * (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0));
        float treeDistM = length(treeBaseMv.xyz) * 149597870700.0;
        float treeScale = 1.0 - smoothstep(3400.0, 7200.0, treeDistM);
        transformed *= treeScale;
        float sway = sin(earthTime * 1.35 + instanceMatrix[3][0] * 9000.0 + instanceMatrix[3][2] * 9000.0) * 0.035 * max(0.0, position.y - 0.25) * treeScale;
        transformed.x += sway;
      #endif`)
  }
  mat.customProgramCacheKey = () => 'earth-trees-v3'
  patchFeatureLighting(mat, 'earth-trees', atmosphericLighting, planetaryLighting, false)
  return mat
}

const _col = new THREE.Color()

/** Streams and renders 3D terrain-draped roads, extruded buildings, and biome-aware
 * instanced trees on visible Earth regional tiles, reusing EarthVectorSource's PBF cache. */
export class EarthFeatureLayer {
  readonly group = new THREE.Group()
  private entries = new Map<string, FeatureEntry>()
  private wanted = new Set<string>()
  private pinned = new Set<string>()
  private pendingQueue: { tile: VisibleEarthTile; entry: FeatureEntry }[] = []
  private worker?: Worker
  private pending = new Map<number, { resolve: (data: EarthFeatureTileData) => void; reject: (err: Error) => void }>()
  private nextId = 0
  private builds = 0
  private buildMs = 0
  private bytes = 0
  private enabled = true
  private activeAltitude = false
  private disposed = false
  private lastVisibleTiles: VisibleEarthTile[] = []
  private lastAltitudeMeters = Infinity
  private lastNow = 0
  readonly budget = FEATURE_BUDGET_BYTES

  private readonly vectors: EarthVectorSource
  private readonly roadMaterial: THREE.MeshStandardMaterial
  private readonly buildingMaterial: THREE.MeshStandardMaterial
  private readonly treeMaterial: THREE.MeshStandardMaterial
  private readonly treeGeometries: [THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry, THREE.BufferGeometry]

  constructor(
    parentGroup: THREE.Group,
    vectors: EarthVectorSource,
    earthState: EarthMaterialState,
    atmosphericLighting?: AtmosphericLighting,
    planetaryLighting?: PlanetaryLightingState,
  ) {
    this.vectors = vectors
    this.group.name = 'earth-3d-features'
    parentGroup.add(this.group)
    this.roadMaterial = createRoadMaterial(earthState, atmosphericLighting, planetaryLighting)
    this.buildingMaterial = createBuildingMaterial(earthState, atmosphericLighting, planetaryLighting)
    this.treeMaterial = createTreeMaterial(earthState, atmosphericLighting, planetaryLighting)
    this.treeGeometries = createTreeArchetypes()
  }

  setEnabled(enabled: boolean) {
    if (this.enabled === enabled) return
    this.enabled = enabled
    this.group.visible = enabled
    if (!enabled) this.clear()
  }

  isEnabled() { return this.enabled }

  private ancestorEntry(address: TileAddress): FeatureEntry | undefined {
    let z = address.z - 1, x = Math.floor(address.x / 2), y = Math.floor(address.y / 2)
    while (z >= 13) {
      const e = this.entries.get(`${z}/${x}/${y}`)
      if (e?.group) return e
      z--; x = Math.floor(x / 2); y = Math.floor(y / 2)
    }
    return undefined
  }

  private childEntries(address: TileAddress): FeatureEntry[] {
    const out: FeatureEntry[] = []
    for (let i = 0; i < 4; i++) {
      const e = this.entries.get(`${address.z + 1}/${address.x * 2 + (i % 2)}/${address.y * 2 + Math.floor(i / 2)}`)
      if (e?.group) out.push(e)
    }
    return out
  }

  /** Recompute parent/child visibility atomically so newly attached child tiles
   * never overlap their visible parent while sibling quadrants are still building. */
  private syncVisibility(visibleTiles: VisibleEarthTile[], altitudeMeters: number, now: number) {
    this.pinned.clear()
    const eligible = visibleTiles.filter(t => t.address.z >= 13)
    const visibleEntries = new Set<FeatureEntry>()
    const waitingParents = new Set<FeatureEntry>()

    for (const tile of eligible) {
      const entry = this.entries.get(tileKey(tile.address))
      if (!entry) continue
      if (entry.group) {
        visibleEntries.add(entry)
      } else {
        const anc = this.ancestorEntry(tile.address)
        if (anc) {
          waitingParents.add(anc)
        } else {
          for (const child of this.childEntries(tile.address)) visibleEntries.add(child)
        }
      }
    }

    // If a nearby terrain tile temporarily coarsens to z12 during a horizon tilt,
    // keep cached z13/z14 features inside its footprint visible without overlap,
    // preferring the finest cached level per z13 quadrant so we don't regress z14 -> z13.
    for (const tile of visibleTiles) {
      if (tile.address.z !== 12) continue
      const inside: FeatureEntry[] = []
      for (const entry of this.entries.values()) {
        if (!entry.group || entry.address.z < 13) continue
        const scale = 2 ** (entry.address.z - tile.address.z)
        if (Math.floor(entry.address.x / scale) === tile.address.x && Math.floor(entry.address.y / scale) === tile.address.y) {
          inside.push(entry)
        }
      }
      if (!inside.length) continue
      const z14s = inside.filter(e => e.address.z === 14)
      const z13s = inside.filter(e => e.address.z === 13)
      // Group z14 tiles by their z13 parent: use z14 where all 4 siblings are cached, else z13.
      const coveredZ13 = new Set<string>()
      const z14ByParent = new Map<string, FeatureEntry[]>()
      for (const e of z14s) {
        const pk = `13/${Math.floor(e.address.x / 2)}/${Math.floor(e.address.y / 2)}`
        let arr = z14ByParent.get(pk)
        if (!arr) { arr = []; z14ByParent.set(pk, arr) }
        arr.push(e)
      }
      for (const [pk, arr] of z14ByParent) {
        if (arr.length === 4 || !this.entries.get(pk)?.group) {
          coveredZ13.add(pk)
          for (const e of arr) visibleEntries.add(e)
        }
      }
      for (const e of z13s) {
        if (!coveredZ13.has(e.key)) visibleEntries.add(e)
      }
    }

    // If any sibling under a parent is still building, keep the whole parent visible
    // and hide partial siblings so quadrants swap in cleanly together rather than piecemeal.
    for (const parent of waitingParents) {
      visibleEntries.add(parent)
      for (const e of [...visibleEntries]) {
        if (e !== parent && e.address.z > parent.address.z) {
          const scale = 2 ** (e.address.z - parent.address.z)
          if (Math.floor(e.address.x / scale) === parent.address.x && Math.floor(e.address.y / scale) === parent.address.y) {
            visibleEntries.delete(e)
          }
        }
      }
    }

    const treeCastShadow = altitudeMeters < TREE_SHADOW_DISTANCE_METERS
    for (const entry of this.entries.values()) {
      const show = visibleEntries.has(entry) && Boolean(entry.group)
      entry.visible = show
      if (show) {
        this.pinned.add(entry.key)
        entry.used = now
      }
      if (entry.group) {
        entry.group.visible = show
        if (show) {
          for (const child of entry.group.children) {
            if (child.userData.isTrees) child.castShadow = treeCastShadow
          }
        }
      }
    }
  }

  update(visibleTiles: VisibleEarthTile[], altitudeMeters: number, now: number, selected: boolean) {
    if (this.disposed) return
    this.lastVisibleTiles = visibleTiles
    this.lastAltitudeMeters = altitudeMeters
    this.lastNow = now
    // Hysteresis prevents abrupt popping when hovering near the altitude cutoff
    if (altitudeMeters < FEATURE_ENTER_ALTITUDE_METERS) this.activeAltitude = true
    else if (altitudeMeters > FEATURE_EXIT_ALTITUDE_METERS) this.activeAltitude = false

    if (!this.enabled || !selected || !this.activeAltitude || !visibleTiles.length) {
      this.wanted.clear()
      this.pinned.clear()
      this.pendingQueue = []
      for (const e of this.entries.values()) {
        e.visible = false
        if (e.group) e.group.visible = false
      }
      if (!selected) this.clear()
      return
    }
    this.group.visible = true
    this.wanted.clear()

    const eligible = visibleTiles.filter(t => t.address.z >= 13)
    const toBuild: { tile: VisibleEarthTile; entry: FeatureEntry }[] = []

    for (const tile of eligible) {
      const key = tileKey(tile.address)
      this.wanted.add(key)
      let entry = this.entries.get(key)
      if (!entry) {
        entry = {
          key, address: tile.address, bounds: tile.bounds, surfaceVersion: tile.surfaceVersion,
          exaggeration: tile.exaggeration, maxHeight: 0, roads: 0, buildings: 0,
          measuredBuildings: 0, inferredBuildings: 0, trees: 0, triangles: 0, bytes: 0,
          building: false, stale: false, used: now, visible: false,
        }
        this.entries.set(key, entry)
      }
      // Keep existing geometry visible while rebuilding updated terrain/exaggeration in background
      if (entry.surfaceVersion !== tile.surfaceVersion || entry.exaggeration !== tile.exaggeration) {
        entry.surfaceVersion = tile.surfaceVersion
        entry.exaggeration = tile.exaggeration
        entry.stale = true
      }
      entry.used = now
      if ((!entry.group || entry.stale) && !entry.building) {
        toBuild.push({ tile, entry })
      }
    }

    this.syncVisibility(visibleTiles, altitudeMeters, now)
    this.trim(0)
    toBuild.sort((a, b) => b.tile.address.z - a.tile.address.z)
    this.pendingQueue = toBuild
    this.pump()
  }

  private pump() {
    if (this.disposed || !this.enabled || this.builds > 0) return
    while (this.pendingQueue.length > 0) {
      const { tile, entry } = this.pendingQueue.shift()!
      if ((entry.group && !entry.stale) || entry.building || !this.wanted.has(entry.key)) continue
      const rawTiles = this.vectors.rawTiles(tile.address)
      if (!rawTiles || rawTiles.length === 0) continue
      this.startBuild(entry, tile, rawTiles)
      break
    }
  }

  private startBuild(entry: FeatureEntry, tile: VisibleEarthTile, rawTiles: { address: TileAddress; buffer: ArrayBuffer }[]) {
    entry.building = true
    const buildVersion = entry.surfaceVersion
    const buildExag = entry.exaggeration
    this.builds++
    const tileCopies = rawTiles.map(t => ({ address: t.address, buffer: t.buffer.slice(0) }))
    const heightsCopy = tile.heights.slice(0)
    const input: EarthFeatureBuildInput = {
      tiles: tileCopies,
      targetAddress: tile.address,
      bounds: tile.bounds,
      heights: heightsCopy,
      heightSize: tile.heightSize,
      origin: [tile.origin.x, tile.origin.y, tile.origin.z],
      exaggeration: tile.exaggeration,
      includeTrees: tile.address.z >= 13,
    }
    this.runWorker(input)
      .then(data => {
        if (this.disposed || !this.enabled || !this.wanted.has(entry.key)) return
        this.attachTile(entry, tile, data, buildVersion, buildExag)
      })
      .catch(() => { /* Tile remains terrain + mask fallback if worker build fails. */ })
      .finally(() => {
        entry.building = false
        this.builds--
        this.pump()
      })
  }

  private disposeGroup(group: THREE.Group) {
    for (const child of group.children) {
      if (child instanceof THREE.Mesh && !child.userData.isTrees) child.geometry.dispose()
      if (child instanceof THREE.InstancedMesh) child.dispose()
    }
    group.removeFromParent()
  }

  private attachTile(entry: FeatureEntry, tile: VisibleEarthTile, data: EarthFeatureTileData, buildVersion: string, buildExag: number) {
    this.buildMs += data.buildMs
    const tileGroup = new THREE.Group()
    tileGroup.position.copy(tile.origin)
    tileGroup.name = `earth-features/${entry.key}`

    let triangles = 0
    let bytes = 0
    const tileRadiusUnit = Math.max(
      (tile.bounds.east - tile.bounds.west) * Math.PI / 180,
      (tile.bounds.north - tile.bounds.south) * Math.PI / 180,
    ) * 0.85

    // 1. 3D Draped Roads
    if (data.roads.indices.length >= 3) {
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.BufferAttribute(data.roads.positions, 3))
      g.setAttribute('normal', new THREE.BufferAttribute(data.roads.normals, 3))
      g.setAttribute('uv', new THREE.BufferAttribute(data.roads.uvs, 2))
      g.setAttribute('aKind', new THREE.BufferAttribute(data.roads.kinds, 1))
      g.setIndex(new THREE.BufferAttribute(data.roads.indices, 1))
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), tileRadiusUnit)
      const mesh = new THREE.Mesh(g, this.roadMaterial)
      mesh.receiveShadow = true
      mesh.castShadow = false
      tileGroup.add(mesh)
      triangles += data.roads.indices.length / 3
      bytes += data.roads.positions.byteLength + data.roads.normals.byteLength + data.roads.uvs.byteLength + data.roads.kinds.byteLength + data.roads.indices.byteLength
    }

    // 2. 3D Building Extrusions
    if (data.buildings.indices.length >= 3) {
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.BufferAttribute(data.buildings.positions, 3))
      g.setAttribute('normal', new THREE.BufferAttribute(data.buildings.normals, 3))
      g.setAttribute('uv', new THREE.BufferAttribute(data.buildings.uvs, 2))
      g.setAttribute('color', new THREE.BufferAttribute(data.buildings.colors, 3))
      g.setAttribute('aBuildStyle', new THREE.BufferAttribute(data.buildings.styles, 4))
      g.setIndex(new THREE.BufferAttribute(data.buildings.indices, 1))
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), tileRadiusUnit)
      const mesh = new THREE.Mesh(g, this.buildingMaterial)
      mesh.castShadow = true
      mesh.receiveShadow = true
      tileGroup.add(mesh)
      triangles += data.buildings.indices.length / 3
      bytes += data.buildings.positions.byteLength + data.buildings.normals.byteLength + data.buildings.uvs.byteLength + data.buildings.colors.byteLength + data.buildings.styles.byteLength + data.buildings.indices.byteLength
    }

    // 3. Biome-Aware Instanced Vegetation (direct orthonormal basis matrix write: zero quaternion/Matrix4 churn)
    const invEarthRadius = 1 / EARTH_RADIUS_METERS
    for (let b = 0; b < 4; b++) {
      const arr = data.trees.biomes[b]
      const count = Math.floor(arr.length / TREE_STRIDE)
      if (count === 0) continue
      const geom = this.treeGeometries[b]
      const inst = new THREE.InstancedMesh(geom, this.treeMaterial, count)
      inst.userData.isTrees = true
      inst.castShadow = false
      inst.receiveShadow = false
      const matArr = inst.instanceMatrix.array as Float32Array
      for (let i = 0; i < count; i++) {
        const o = i * TREE_STRIDE
        const px = arr[o], py = arr[o + 1], pz = arr[o + 2]
        let uy = arr[o + 4], ux = arr[o + 3], uz = arr[o + 5]
        const uInv = 1 / (Math.hypot(ux, uy, uz) || 1)
        ux *= uInv; uy *= uInv; uz *= uInv
        const hScale = arr[o + 6] * invEarthRadius
        const rScale = arr[o + 7] * invEarthRadius
        const yaw = arr[o + 8]
        const tint = arr[o + 9]
        // Build orthonormal tangent frame (t1, u, t2) rotated by yaw in the tangent plane.
        let t1x: number, t1y: number, t1z: number
        if (Math.abs(uy) < 0.92) {
          const inv = 1 / (Math.hypot(uz, ux) || 1)
          t1x = uz * inv; t1y = 0; t1z = -ux * inv
        } else {
          const inv = 1 / (Math.hypot(uy, uz) || 1)
          t1x = 0; t1y = -uz * inv; t1z = uy * inv
        }
        const t2x = uy * t1z - uz * t1y
        const t2y = uz * t1x - ux * t1z
        const t2z = ux * t1y - uy * t1x
        const cy = Math.cos(yaw), sy = Math.sin(yaw)
        const rx = (t1x * cy + t2x * sy) * rScale
        const ry = (t1y * cy + t2y * sy) * rScale
        const rz = (t1z * cy + t2z * sy) * rScale
        const fx = (-t1x * sy + t2x * cy) * rScale
        const fy = (-t1y * sy + t2y * cy) * rScale
        const fz = (-t1z * sy + t2z * cy) * rScale
        const m = i * 16
        matArr[m] = rx; matArr[m + 1] = ry; matArr[m + 2] = rz; matArr[m + 3] = 0
        matArr[m + 4] = ux * hScale; matArr[m + 5] = uy * hScale; matArr[m + 6] = uz * hScale; matArr[m + 7] = 0
        matArr[m + 8] = fx; matArr[m + 9] = fy; matArr[m + 10] = fz; matArr[m + 11] = 0
        matArr[m + 12] = px; matArr[m + 13] = py; matArr[m + 14] = pz; matArr[m + 15] = 1
        _col.setRGB(tint, tint * 1.03, tint * 0.96)
        inst.setColorAt(i, _col)
      }
      inst.instanceMatrix.needsUpdate = true
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true
      // O(1) bounding sphere from tile extent instead of O(N) per-instance scan on main thread
      inst.boundingSphere = new THREE.Sphere(new THREE.Vector3(), tileRadiusUnit)
      tileGroup.add(inst)
      triangles += count * (geom.getAttribute('position').count / 3)
      bytes += count * (64 + 12)
    }

    // Atomic swap: dispose old group only after replacement is ready
    if (entry.group) {
      this.disposeGroup(entry.group)
      this.bytes -= entry.bytes
    }
    this.trim(bytes)
    entry.group = tileGroup
    entry.stale = entry.surfaceVersion !== buildVersion || entry.exaggeration !== buildExag
    entry.roofGrid = data.buildings.roofGrid
    entry.roofGridSize = data.buildings.roofGridSize
    entry.maxHeight = data.buildings.maxHeight
    entry.roads = data.roads.count
    entry.buildings = data.buildings.count
    entry.measuredBuildings = data.buildings.measuredCount
    entry.inferredBuildings = data.buildings.inferredCount
    entry.trees = data.trees.totalCount
    entry.triangles = Math.round(triangles)
    entry.bytes = bytes
    tileGroup.visible = false
    this.bytes += bytes
    this.group.add(tileGroup)
    // Re-evaluate parent/child swap atomically right away so partial sibling quadrants
    // never double-render over a visible parent waiting for the next 120 ms update tick.
    this.syncVisibility(this.lastVisibleTiles, this.lastAltitudeMeters, this.lastNow)
  }

  /** Sample local building roof height envelope (meters above terrain) for roof-aware camera clearance. */
  sampleRoofHeight(lat: number, lon: number): number {
    if (!this.enabled) return 0
    let maxRoof = 0
    for (const entry of this.entries.values()) {
      if (!entry.roofGrid || !entry.roofGridSize || entry.maxHeight <= 0) continue
      const b = entry.bounds
      if (lon < b.west || lon > b.east || lat < b.south || lat > b.north) continue
      const u = (lon - b.west) / (b.east - b.west)
      const v = (b.north - lat) / (b.north - b.south)
      const s = entry.roofGridSize
      const gx = Math.min(s - 1, Math.max(0, Math.floor(u * s)))
      const gy = Math.min(s - 1, Math.max(0, Math.floor(v * s)))
      const h = entry.roofGrid[gy * s + gx]
      if (h > maxRoof) maxRoof = h
    }
    return maxRoof
  }

  private runWorker(input: EarthFeatureBuildInput): Promise<EarthFeatureTileData> {
    if (!this.worker) {
      this.worker = new Worker(new URL('./earthFeatures.worker.ts', import.meta.url), { type: 'module' })
      this.worker.onmessage = event => {
        const p = this.pending.get(event.data.id)
        if (!p) return
        this.pending.delete(event.data.id)
        if (event.data.error) p.reject(Error(event.data.error))
        else p.resolve(event.data.result)
      }
      this.worker.onerror = () => {
        this.pending.forEach(p => p.reject(Error('Earth feature worker unavailable')))
        this.pending.clear()
        this.worker?.terminate()
        this.worker = undefined
      }
    }
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.worker!.postMessage({ id, input }, [...input.tiles.map(t => t.buffer), input.heights.buffer])
    })
  }

  private trim(reserve: number) {
    const unused = [...this.entries.values()]
      .filter(e => e.group && !this.wanted.has(e.key) && !this.pinned.has(e.key) && !e.building)
      .sort((a, b) => a.used - b.used)
    while (this.bytes + reserve > this.budget && unused.length) {
      this.release(unused.shift()!)
    }
  }

  private release(entry: FeatureEntry) {
    if (entry.group) {
      this.disposeGroup(entry.group)
      entry.group = undefined
    }
    this.bytes -= entry.bytes
    entry.bytes = 0
    this.entries.delete(entry.key)
  }

  metrics(): EarthFeatureMetrics {
    let visibleTiles = 0, cachedTiles = 0, roads = 0, buildings = 0, measuredBuildings = 0, inferredBuildings = 0, trees = 0, triangles = 0
    for (const e of this.entries.values()) {
      if (e.group) cachedTiles++
      if (e.visible && e.group) {
        visibleTiles++
        roads += e.roads
        buildings += e.buildings
        measuredBuildings += e.measuredBuildings
        inferredBuildings += e.inferredBuildings
        trees += e.trees
        triangles += e.triangles
      }
    }
    return {
      enabled: this.enabled,
      visibleTiles,
      cachedTiles,
      roads,
      buildings,
      measuredBuildings,
      inferredBuildings,
      trees,
      triangles,
      memoryBytes: this.bytes,
      budget: this.budget,
      builds: this.builds,
      buildMs: Math.round(this.buildMs),
    }
  }

  clear() {
    this.wanted.clear()
    this.pinned.clear()
    this.pendingQueue = []
    this.lastVisibleTiles = []
    this.activeAltitude = false
    this.worker?.terminate()
    this.worker = undefined
    this.pending.forEach(p => p.reject(Error('Earth feature work cancelled')))
    this.pending.clear()
    this.builds = 0
    for (const e of [...this.entries.values()]) this.release(e)
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    this.clear()
    this.roadMaterial.dispose()
    this.buildingMaterial.dispose()
    this.treeMaterial.dispose()
    for (const g of this.treeGeometries) g.dispose()
    this.group.removeFromParent()
  }
}
