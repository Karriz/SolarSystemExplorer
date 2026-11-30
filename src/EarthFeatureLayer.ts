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
 * InstancedMesh) without requiring per-tile moonOrigin / moonMetersPerUnit uniforms. */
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
    }
  }
  mat.customProgramCacheKey = () => `${prevKey}/earth-feat-lit-v3`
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
    shader.vertexShader = `attribute float aKind; varying float vRoadKind; varying vec2 vRoadUv;\n${shader.vertexShader}`
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vRoadKind = aKind;
      vRoadUv = uv;`)
    shader.fragmentShader = `uniform vec3 earthSunDir; varying float vRoadKind; varying vec2 vRoadUv;\n${shader.fragmentShader}`
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      float edgeDist = min(vRoadUv.x, 1.0 - vRoadUv.x);
      float roadFwX = max(fwidth(vRoadUv.x), 0.004);
      float roadFwY = max(fwidth(vRoadUv.y), 0.02);
      float detailVis = 1.0 - smoothstep(0.18, 0.55, roadFwX);
      vec3 roadCol = vec3(0.078, 0.080, 0.084);
      if (vRoadKind > 2.5 && vRoadKind < 3.5) {
        // Railway ballast + anti-aliased sleepers & steel rails
        float sleeperFade = 1.0 - smoothstep(0.25, 0.75, roadFwY * 1.35);
        float sleeper = mix(0.5, smoothstep(0.35, 0.55, abs(fract(vRoadUv.y * 1.35) - 0.5)), sleeperFade);
        roadCol = mix(vec3(0.11, 0.095, 0.08), vec3(0.15, 0.145, 0.14), sleeper);
        float rail = (smoothstep(0.06 + roadFwX, 0.02, abs(vRoadUv.x - 0.34))
          + smoothstep(0.06 + roadFwX, 0.02, abs(vRoadUv.x - 0.66))) * detailVis;
        roadCol = mix(roadCol, vec3(0.38, 0.40, 0.42), clamp(rail, 0.0, 1.0));
      } else {
        roadCol *= mix(0.76, 1.0, smoothstep(0.0, max(0.11, roadFwX), edgeDist));
        // Anti-aliased dashed centerline on highways, primary & secondary roads
        if (vRoadKind < 1.5 || vRoadKind > 3.5) {
          float centerMask = smoothstep(0.032 + roadFwX, 0.012, abs(vRoadUv.x - 0.5)) * detailVis;
          float dashPhase = fract(vRoadUv.y * 0.08);
          float dashFw = roadFwY * 0.08;
          float dash = mix(0.5, smoothstep(0.45 - dashFw, 0.45 + dashFw, dashPhase), 1.0 - smoothstep(0.2, 0.6, dashFw));
          roadCol = mix(roadCol, vec3(0.54, 0.52, 0.46), centerMask * dash * 0.8);
        }
        if (vRoadKind < 0.5 || vRoadKind > 3.5) {
          float stripe = smoothstep(0.028 + roadFwX, 0.01, abs(edgeDist - 0.09)) * detailVis;
          roadCol = mix(roadCol, vec3(0.50, 0.50, 0.48), stripe * 0.65);
        }
        if (vRoadKind > 3.5) roadCol = mix(roadCol, vec3(0.24, 0.24, 0.23), 0.32);
      }
      diffuseColor.rgb = roadCol;`)
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      ${atmosphericLighting ? `
      float roadNight = smoothstep(0.06, -0.14, dot(normalize(vAtmospherePointKm), normalize(earthSunDir)));
      if (roadNight > 0.001 && vRoadKind < 2.5) {
        float lampFw = fwidth(vRoadUv.y * 0.16);
        float lamp = mix(0.35, pow(max(0.0, cos(vRoadUv.y * 0.16)), 6.0), 1.0 - smoothstep(0.4, 1.2, lampFw));
        totalEmissiveRadiance += vec3(0.42, 0.28, 0.12) * lamp * roadNight * (vRoadKind < 1.5 ? 0.42 : 0.20);
      }` : ''}`)
  }
  mat.customProgramCacheKey = () => 'earth-roads-v2'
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
    shader.vertexShader = `attribute vec4 aBuildStyle; varying vec4 vBuildStyle; varying vec2 vBuildUv;\n${shader.vertexShader}`
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vBuildStyle = aBuildStyle;
      vBuildUv = uv;`)
    shader.fragmentShader = `uniform vec3 earthSunDir; varying vec4 vBuildStyle; varying vec2 vBuildUv;\n${shader.fragmentShader}`
    shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      float isWall = vBuildStyle.x;
      float glassRatio = vBuildStyle.y;
      float bSeed = vBuildStyle.z;
      float winMask = 0.0;
      float winLit = 0.0;
      if (isWall > 0.5) {
        // Screen-space anti-aliased procedural facade: fades smoothly to analytical
        // mean coverage when windows shrink below ~2.5 screen pixels (zero moire/flicker).
        vec2 gridUv = vec2(vBuildUv.x / 2.4, vBuildUv.y / 3.2);
        vec2 fw = max(fwidth(gridUv), vec2(0.002));
        float detailFade = 1.0 - smoothstep(0.22, 0.55, max(fw.x, fw.y));
        vec2 cell = floor(gridUv);
        vec2 f = fract(gridUv);
        float inX = smoothstep(0.18 - fw.x, 0.18 + fw.x, f.x) * (1.0 - smoothstep(0.82 - fw.x, 0.82 + fw.x, f.x));
        float inY = smoothstep(0.26 - fw.y, 0.26 + fw.y, f.y) * (1.0 - smoothstep(0.80 - fw.y, 0.80 + fw.y, f.y));
        float abovePlinth = smoothstep(0.75, 0.95, gridUv.y);
        float pane = mix(0.34, inX * inY, detailFade) * abovePlinth;
        winMask = pane * glassRatio;
        vec3 glassCol = mix(vec3(0.06, 0.09, 0.13), vec3(0.12, 0.16, 0.21), bSeed);
        diffuseColor.rgb = mix(diffuseColor.rgb, glassCol, winMask * 0.82);
        // Subtle ground-contact AO
        diffuseColor.rgb *= mix(0.78, 1.0, smoothstep(0.0, 5.0, vBuildUv.y));
        float cellHash = fract(sin(dot(cell + bSeed * 97.0, vec2(127.1, 311.7))) * 43758.5453);
        winLit = mix(0.11, inX * inY * step(0.68, cellHash), detailFade) * abovePlinth;
      } else {
        // Smooth, flicker-free rooftop tonal variation
        diffuseColor.rgb *= 0.93 + 0.12 * sin(bSeed * 19.3 + vBuildUv.x * 0.04) * cos(bSeed * 11.7 + vBuildUv.y * 0.04);
      }`)
    shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = mix(roughnessFactor, 0.24, winMask);`)
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      ${atmosphericLighting ? `
      if (winLit > 0.005) {
        // Radial Earth surface normal ensures night windows only glow after sunset, never on daytime shadow walls.
        float nightDot = dot(normalize(vAtmospherePointKm), normalize(earthSunDir));
        float bNight = smoothstep(0.05, -0.15, nightDot);
        vec3 warmGlow = mix(vec3(0.85, 0.62, 0.30), vec3(0.72, 0.78, 0.88), fract(vBuildStyle.z * 13.7));
        totalEmissiveRadiance += warmGlow * (winLit * bNight * 0.58);
      }` : ''}`)
  }
  mat.customProgramCacheKey = () => 'earth-buildings-v2'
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
        float sway = sin(earthTime * 1.35 + instanceMatrix[3][0] * 9000.0 + instanceMatrix[3][2] * 9000.0) * 0.035 * max(0.0, position.y - 0.25);
        transformed.x += sway;
      #endif`)
  }
  mat.customProgramCacheKey = () => 'earth-trees-v2'
  patchFeatureLighting(mat, 'earth-trees', atmosphericLighting, planetaryLighting, false)
  return mat
}

const _up = new THREE.Vector3(0, 1, 0)
const _normal = new THREE.Vector3()
const _quat = new THREE.Quaternion()
const _yawQuat = new THREE.Quaternion()
const _pos = new THREE.Vector3()
const _scale = new THREE.Vector3()
const _mat = new THREE.Matrix4()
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

  update(visibleTiles: VisibleEarthTile[], altitudeMeters: number, now: number, selected: boolean) {
    if (this.disposed) return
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
    this.pinned.clear()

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

    // Parent-child continuity: never leave a tile bare while waiting for finer children
    // or a coarser parent to finish building in the worker.
    const visibleEntries = new Set<FeatureEntry>()
    const waitingParents = new Set<FeatureEntry>()
    for (const tile of eligible) {
      const entry = this.entries.get(tileKey(tile.address))!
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
    // keep any already-cached z13/z14 features inside its footprint visible so
    // buildings and trees never blink out when rotating or tilting the camera.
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
      // Prefer z13 summary if z14 is incomplete, otherwise show finest cached entries without overlap
      const z13s = inside.filter(e => e.address.z === 13)
      for (const e of z13s.length ? z13s : inside) visibleEntries.add(e)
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

    // 3. Biome-Aware Instanced Vegetation
    for (let b = 0; b < 4; b++) {
      const arr = data.trees.biomes[b]
      const count = Math.floor(arr.length / TREE_STRIDE)
      if (count === 0) continue
      const geom = this.treeGeometries[b]
      const inst = new THREE.InstancedMesh(geom, this.treeMaterial, count)
      inst.userData.isTrees = true
      inst.castShadow = false
      inst.receiveShadow = false
      for (let i = 0; i < count; i++) {
        const o = i * TREE_STRIDE
        _pos.set(arr[o], arr[o + 1], arr[o + 2])
        _normal.set(arr[o + 3], arr[o + 4], arr[o + 5]).normalize()
        const hScale = arr[o + 6] / EARTH_RADIUS_METERS
        const rScale = arr[o + 7] / EARTH_RADIUS_METERS
        const yaw = arr[o + 8]
        const tint = arr[o + 9]
        _quat.setFromUnitVectors(_up, _normal)
        _yawQuat.setFromAxisAngle(_up, yaw)
        _quat.multiply(_yawQuat)
        _scale.set(rScale, hScale, rScale)
        _mat.compose(_pos, _quat, _scale)
        inst.setMatrixAt(i, _mat)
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
    entry.visible = this.wanted.has(entry.key)
    tileGroup.visible = entry.visible
    this.bytes += bytes
    this.group.add(tileGroup)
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
