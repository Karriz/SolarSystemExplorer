import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { configurePlanetaryLighting, type PlanetaryLightingState } from './planetaryLighting.ts'
import type { SmallBodyMeshProfile } from './smallBodyProfiles.ts'

const AU_KM = 149_597_870.7
const _dir = new THREE.Vector3()
const _origin = new THREE.Vector3()
const _invMat = new THREE.Matrix4()
const _localOrigin = new THREE.Vector3()
const _localDir = new THREE.Vector3()
const _hitPoint = new THREE.Vector3()

const BVH_LEAF_TRIS = 16

/** Compact flat-array AABB Bounding Volume Hierarchy for fast (<0.05 ms)
 * raycasting against high-resolution irregular 3D small-body meshes. */
export class MeshBvh {
  private readonly pos: ArrayLike<number>
  private readonly idx: Uint32Array
  private readonly triOrder: Uint32Array
  // Per node: 6 floats (minX,minY,minZ,maxX,maxY,maxZ)
  private readonly bounds: Float32Array
  // Per node: if count > 0, leaf [start = left, count]; else internal [left, right]
  private readonly left: Int32Array
  private readonly right: Int32Array
  private readonly count: Int32Array
  private nodeCount = 0

  constructor(geometry: THREE.BufferGeometry) {
    const posAttr = geometry.getAttribute('position')
    this.pos = posAttr.array as ArrayLike<number>
    const indexAttr = geometry.getIndex()
    const triCount = indexAttr ? Math.floor(indexAttr.count / 3) : Math.floor(posAttr.count / 3)
    this.idx = new Uint32Array(triCount * 3)
    if (indexAttr) {
      for (let i = 0; i < triCount * 3; i++) this.idx[i] = indexAttr.getX(i)
    } else {
      for (let i = 0; i < triCount * 3; i++) this.idx[i] = i
    }
    this.triOrder = new Uint32Array(triCount)
    const centroids = new Float32Array(triCount * 3)
    for (let t = 0; t < triCount; t++) {
      this.triOrder[t] = t
      const i0 = this.idx[t * 3] * 3
      const i1 = this.idx[t * 3 + 1] * 3
      const i2 = this.idx[t * 3 + 2] * 3
      centroids[t * 3] = (this.pos[i0] + this.pos[i1] + this.pos[i2]) / 3
      centroids[t * 3 + 1] = (this.pos[i0 + 1] + this.pos[i1 + 1] + this.pos[i2 + 1]) / 3
      centroids[t * 3 + 2] = (this.pos[i0 + 2] + this.pos[i1 + 2] + this.pos[i2 + 2]) / 3
    }
    const maxNodes = Math.max(1, triCount * 2)
    this.bounds = new Float32Array(maxNodes * 6)
    this.left = new Int32Array(maxNodes)
    this.right = new Int32Array(maxNodes)
    this.count = new Int32Array(maxNodes)
    if (triCount > 0) this.buildNode(0, triCount, centroids)
  }

  private computeBounds(node: number, start: number, end: number) {
    let minX = Infinity, minY = Infinity, minZ = Infinity
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity
    const pos = this.pos, idx = this.idx, order = this.triOrder
    for (let i = start; i < end; i++) {
      const base = order[i] * 3
      for (let c = 0; c < 3; c++) {
        const vi = idx[base + c] * 3
        const x = pos[vi], y = pos[vi + 1], z = pos[vi + 2]
        if (x < minX) minX = x
        if (y < minY) minY = y
        if (z < minZ) minZ = z
        if (x > maxX) maxX = x
        if (y > maxY) maxY = y
        if (z > maxZ) maxZ = z
      }
    }
    const b = node * 6
    this.bounds[b] = minX; this.bounds[b + 1] = minY; this.bounds[b + 2] = minZ
    this.bounds[b + 3] = maxX; this.bounds[b + 4] = maxY; this.bounds[b + 5] = maxZ
  }

  private buildNode(start: number, end: number, centroids: Float32Array): number {
    const node = this.nodeCount++
    this.computeBounds(node, start, end)
    const n = end - start
    if (n <= BVH_LEAF_TRIS) {
      this.left[node] = start
      this.count[node] = n
      return node
    }
    const b = node * 6
    const ex = this.bounds[b + 3] - this.bounds[b]
    const ey = this.bounds[b + 4] - this.bounds[b + 1]
    const ez = this.bounds[b + 5] - this.bounds[b + 2]
    const axis = ex >= ey && ex >= ez ? 0 : ey >= ez ? 1 : 2
    const midVal = 0.5 * (this.bounds[b + axis] + this.bounds[b + 3 + axis])

    // Partition in-place around midpoint along longest axis
    let i = start, j = end - 1
    const order = this.triOrder
    while (i <= j) {
      if (centroids[order[i] * 3 + axis] < midVal) {
        i++
      } else {
        const tmp = order[i]; order[i] = order[j]; order[j] = tmp
        j--
      }
    }
    const split = (i === start || i === end) ? (start + end) >> 1 : i
    this.count[node] = 0
    this.left[node] = this.buildNode(start, split, centroids)
    this.right[node] = this.buildNode(split, end, centroids)
    return node
  }

  /** Intersect a ray in mesh-local space. Returns closest t in [0, maxT] or -1. */
  raycastLocal(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxT = Infinity): number {
    if (this.nodeCount === 0) return -1
    const invX = dx !== 0 ? 1 / dx : (dx >= 0 ? 1e30 : -1e30)
    const invY = dy !== 0 ? 1 / dy : (dy >= 0 ? 1e30 : -1e30)
    const invZ = dz !== 0 ? 1 / dz : (dz >= 0 ? 1e30 : -1e30)
    const bounds = this.bounds, left = this.left, right = this.right, count = this.count
    const pos = this.pos, idx = this.idx, order = this.triOrder

    const boxHit = (node: number, limit: number): number => {
      const b = node * 6
      let t1 = (bounds[b] - ox) * invX, t2 = (bounds[b + 3] - ox) * invX
      let tmin = t1 < t2 ? t1 : t2, tmax = t1 > t2 ? t1 : t2
      t1 = (bounds[b + 1] - oy) * invY; t2 = (bounds[b + 4] - oy) * invY
      const tymin = t1 < t2 ? t1 : t2, tymax = t1 > t2 ? t1 : t2
      if (tmin > tymax || tymin > tmax) return Infinity
      if (tymin > tmin) tmin = tymin
      if (tymax < tmax) tmax = tymax
      t1 = (bounds[b + 2] - oz) * invZ; t2 = (bounds[b + 5] - oz) * invZ
      const tzmin = t1 < t2 ? t1 : t2, tzmax = t1 > t2 ? t1 : t2
      if (tmin > tzmax || tzmin > tmax) return Infinity
      if (tzmin > tmin) tmin = tzmin
      if (tzmax < tmax) tmax = tzmax
      if (tmax < 0 || tmin > limit) return Infinity
      return tmin < 0 ? 0 : tmin
    }

    let bestT = maxT
    if (boxHit(0, bestT) === Infinity) return -1

    const stack = new Int32Array(64)
    let sp = 0
    stack[sp++] = 0

    while (sp > 0) {
      const node = stack[--sp]
      const n = count[node]
      if (n > 0) {
        const start = left[node]
        const end = start + n
        for (let i = start; i < end; i++) {
          const base = order[i] * 3
          const i0 = idx[base] * 3, i1 = idx[base + 1] * 3, i2 = idx[base + 2] * 3
          const ax = pos[i0], ay = pos[i0 + 1], az = pos[i0 + 2]
          const e1x = pos[i1] - ax, e1y = pos[i1 + 1] - ay, e1z = pos[i1 + 2] - az
          const e2x = pos[i2] - ax, e2y = pos[i2 + 1] - ay, e2z = pos[i2 + 2] - az
          // Möller–Trumbore front-face intersection (matches THREE.FrontSide)
          const px = dy * e2z - dz * e2y
          const py = dz * e2x - dx * e2z
          const pz = dx * e2y - dy * e2x
          const det = e1x * px + e1y * py + e1z * pz
          if (det < 1e-12) continue
          const invDet = 1 / det
          const tx = ox - ax, ty = oy - ay, tz = oz - az
          const u = (tx * px + ty * py + tz * pz) * invDet
          if (u < 0 || u > 1) continue
          const qx = ty * e1z - tz * e1y
          const qy = tz * e1x - tx * e1z
          const qz = tx * e1y - ty * e1x
          const v = (dx * qx + dy * qy + dz * qz) * invDet
          if (v < 0 || u + v > 1) continue
          const t = (e2x * qx + e2y * qy + e2z * qz) * invDet
          if (t >= 0 && t < bestT) bestT = t
        }
      } else {
        const lc = left[node], rc = right[node]
        const lt = boxHit(lc, bestT)
        const rt = boxHit(rc, bestT)
        if (lt <= rt) {
          if (rt < bestT) stack[sp++] = rc
          if (lt < bestT) stack[sp++] = lc
        } else {
          if (lt < bestT) stack[sp++] = lc
          if (rt < bestT) stack[sp++] = rc
        }
      }
    }
    return bestT < maxT ? bestT : -1
  }
}

const bvhCache = new WeakMap<THREE.BufferGeometry, MeshBvh>()
function getOrBuildBvh(geometry: THREE.BufferGeometry): MeshBvh {
  let bvh = bvhCache.get(geometry)
  if (!bvh) {
    bvh = new MeshBvh(geometry)
    bvhCache.set(geometry, bvh)
  }
  return bvh
}

/** Create one shared tileable regolith/boulder normal+albedo+roughness DataTexture
 * (256x256 RGBA) reused across all irregular small bodies for meter-scale shading detail. */
let sharedRegolithTexture: THREE.DataTexture | null = null
let sharedRegolithRefCount = 0

export function acquireRegolithTexture(): THREE.DataTexture {
  sharedRegolithRefCount++
  if (sharedRegolithTexture) return sharedRegolithTexture
  const size = 256
  const height = new Float32Array(size * size)
  // Deterministic multi-octave periodic regolith & micro-boulder field
  let seed = 0x51a7f319
  const rand = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296 }
  const grid = new Float32Array(size * size)
  for (let i = 0; i < grid.length; i++) grid[i] = rand() * 2 - 1
  const samplePeriodic = (x: number, y: number, scale: number) => {
    const sx = ((x * scale) % size + size) % size
    const sy = ((y * scale) % size + size) % size
    const x0 = Math.floor(sx), y0 = Math.floor(sy)
    const x1 = (x0 + 1) % size, y1 = (y0 + 1) % size
    const fx = sx - x0, fy = sy - y0
    const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy)
    const a = grid[y0 * size + x0] * (1 - ux) + grid[y0 * size + x1] * ux
    const b = grid[y1 * size + x0] * (1 - ux) + grid[y1 * size + x1] * ux
    return a * (1 - uy) + b * uy
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      height[y * size + x] =
        samplePeriodic(x, y, 0.0625) * 0.50 +
        samplePeriodic(x, y, 0.125) * 0.28 +
        samplePeriodic(x, y, 0.25) * 0.14 +
        samplePeriodic(x, y, 0.5) * 0.08
    }
  }
  // Stamp small rocky pits and boulder bumps
  for (let i = 0; i < 65; i++) {
    const cx = rand() * size, cy = rand() * size
    const rad = 2.5 + rand() * 7.5
    const sign = rand() > 0.45 ? -0.55 : 0.42
    const rInt = Math.ceil(rad * 1.8)
    for (let dy = -rInt; dy <= rInt; dy++) {
      for (let dx = -rInt; dx <= rInt; dx++) {
        const u = Math.hypot(dx, dy) / rad
        if (u > 1.7) continue
        const px = ((Math.round(cx) + dx) % size + size) % size
        const py = ((Math.round(cy) + dy) % size + size) % size
        height[py * size + px] += sign * Math.exp(-(u * u) * 2.1)
      }
    }
  }
  const data = new Uint8Array(size * size * 4)
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size, yp = (y + 1) % size
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size, xp = (x + 1) % size
      const h = height[y * size + x]
      const sx = (height[y * size + xp] - height[y * size + xm]) * 1.65
      const sy = (height[yp * size + x] - height[ym * size + x]) * 1.65
      const inv = 1 / Math.hypot(sx, sy, 1)
      const idx = (y * size + x) * 4
      data[idx] = Math.round(Math.min(255, Math.max(0, (0.5 - sx * inv * 0.5) * 255)))
      data[idx + 1] = Math.round(Math.min(255, Math.max(0, (0.5 - sy * inv * 0.5) * 255)))
      data[idx + 2] = Math.round(Math.min(255, Math.max(0, (0.5 + h * 0.22) * 255)))
      data[idx + 3] = Math.round(Math.min(255, Math.max(0, (0.93 + h * 0.04) * 255)))
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat)
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.generateMipmaps = true
  tex.minFilter = THREE.LinearMipmapLinearFilter
  tex.magFilter = THREE.LinearFilter
  tex.needsUpdate = true
  sharedRegolithTexture = tex
  return tex
}

export function releaseRegolithTexture() {
  sharedRegolithRefCount = Math.max(0, sharedRegolithRefCount - 1)
  if (sharedRegolithRefCount === 0 && sharedRegolithTexture) {
    sharedRegolithTexture.dispose()
    sharedRegolithTexture = null
  }
}

/** Fast BVH-accelerated raycast against an irregular 3D small-body mesh in world space.
 * Evaluates in unit-normalized local space for full Float32 precision even at 75 m scales. */
export function raycastSmallBodyMesh(mesh: THREE.Mesh, ray: THREE.Ray, bvh?: MeshBvh): THREE.Vector3 | null {
  mesh.updateMatrixWorld(true)
  _invMat.copy(mesh.matrixWorld).invert()
  _localOrigin.copy(ray.origin).applyMatrix4(_invMat)
  _localDir.copy(ray.direction).transformDirection(_invMat)
  const tree = bvh ?? getOrBuildBvh(mesh.geometry)
  const t = tree.raycastLocal(_localOrigin.x, _localOrigin.y, _localOrigin.z, _localDir.x, _localDir.y, _localDir.z)
  if (t < 0) return null
  _hitPoint.copy(_localOrigin).addScaledVector(_localDir, t).applyMatrix4(mesh.matrixWorld)
  return _hitPoint.clone()
}

/** Sample the exact surface radial distance (in AU) directly beneath cameraPos
 * on a non-convex irregular small-body mesh using BVH-accelerated raycasting. */
export function radialSmallBodyRadius(
  mesh: THREE.Mesh,
  bodyCenter: THREE.Vector3,
  cameraPos: THREE.Vector3,
  maxRadiusAu: number,
  fallbackRadiusAu: number,
  bvh?: MeshBvh,
): number {
  _dir.copy(cameraPos).sub(bodyCenter)
  const dist = _dir.length()
  if (dist < 1e-15) return maxRadiusAu
  _dir.divideScalar(dist)
  const probeDist = Math.max(dist, maxRadiusAu * 2.5)
  _origin.copy(bodyCenter).addScaledVector(_dir, probeDist)
  mesh.updateMatrixWorld(true)
  _invMat.copy(mesh.matrixWorld).invert()
  _localOrigin.copy(_origin).applyMatrix4(_invMat)
  _localDir.copy(_dir).negate().transformDirection(_invMat)
  const tree = bvh ?? getOrBuildBvh(mesh.geometry)
  const t = tree.raycastLocal(_localOrigin.x, _localOrigin.y, _localOrigin.z, _localDir.x, _localDir.y, _localDir.z)
  if (t < 0) return fallbackRadiusAu
  _hitPoint.copy(_localOrigin).addScaledVector(_localDir, t).applyMatrix4(mesh.matrixWorld)
  return _hitPoint.distanceTo(bodyCenter)
}

/** Configure triplanar regolith micro-detail + documented dark-body visibilityLift
 * on an irregular small-body material. Shares one compiled shader program across
 * all small bodies via uniforms. */
export function configureSmallBodyMaterial(
  material: THREE.MeshStandardMaterial,
  regolithMap: THREE.Texture,
  detailStrength: number,
  visibilityLift: number,
  planetaryLighting?: PlanetaryLightingState,
  bodyId?: string,
) {
  const prevCompile = material.onBeforeCompile
  const prevKey = material.customProgramCacheKey()
  material.onBeforeCompile = (shader, renderer) => {
    prevCompile.call(material, shader, renderer)
    Object.assign(shader.uniforms, {
      sbRegolithMap: { value: regolithMap },
      sbDetailStrength: { value: detailStrength },
      sbVisibilityLift: { value: visibilityLift },
    })
    shader.vertexShader = `varying vec3 vSbLocalPos; varying vec3 vSbLocalNormal;\n${shader.vertexShader}`
    shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vSbLocalPos = position;
      vSbLocalNormal = normalize(objectNormal);`)
    shader.fragmentShader = `varying vec3 vSbLocalPos; varying vec3 vSbLocalNormal;
      uniform sampler2D sbRegolithMap; uniform float sbDetailStrength; uniform float sbVisibilityLift;
      vec4 sbSampleTriplanar(vec3 p, vec3 n, float scale) {
        vec3 w = pow(abs(n), vec3(4.0));
        w /= max(w.x + w.y + w.z, 1.0e-5);
        vec4 sx = texture2D(sbRegolithMap, p.yz * scale);
        vec4 sy = texture2D(sbRegolithMap, p.xz * scale);
        vec4 sz = texture2D(sbRegolithMap, p.xy * scale);
        return sx * w.x + sy * w.y + sz * w.z;
      }\n${shader.fragmentShader}`
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      vec4 sbFine = sbSampleTriplanar(vSbLocalPos, normalize(vSbLocalNormal), 6.5);
      vec4 sbMacro = sbSampleTriplanar(vSbLocalPos, normalize(vSbLocalNormal), 1.9);
      float sbAlbMod = 1.0 + ((sbFine.b - 0.5) * 0.32 + (sbMacro.b - 0.5) * 0.24) * sbDetailStrength;
      diffuseColor.rgb = clamp(diffuseColor.rgb * sbAlbMod, 0.0, 1.0);
      if (sbVisibilityLift > 0.001) {
        vec3 sbLifted = pow(max(diffuseColor.rgb, vec3(1.0e-4)), vec3(0.68)) * 1.42;
        diffuseColor.rgb = mix(diffuseColor.rgb, clamp(sbLifted, 0.0, 1.0), sbVisibilityLift);
      }`)
    shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = clamp(mix(roughnessFactor, sbFine.a, 0.65 * sbDetailStrength), 0.78, 0.99);`)
    shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      vec2 sbGrad = (sbFine.rg * 2.0 - 1.0) * 0.35 + (sbMacro.rg * 2.0 - 1.0) * 0.25;
      normal = normalize(normal + vec3(sbGrad.x, sbGrad.y, 0.0) * (0.45 * sbDetailStrength));`)
  }
  material.customProgramCacheKey = () => `${prevKey}|small-body-v1`
  if (planetaryLighting && bodyId) {
    configurePlanetaryLighting(material, planetaryLighting, bodyId)
  }
}

export type SmallBodyStatus = 'idle' | 'loading' | 'ready' | 'failed'

/** Lazy GLB loader, mesh host, and BVH-accelerated irregular raycaster for one small body. */
export class SmallBodyMeshRenderer {
  readonly profile: SmallBodyMeshProfile
  private readonly parentBody: THREE.Mesh
  private readonly planetaryLighting?: PlanetaryLightingState
  private readonly maxAnisotropy: number
  private readonly baseUrl: string
  private readonly regolithMap: THREE.DataTexture
  private childMesh: THREE.Mesh | null = null
  private bvh: MeshBvh | null = null
  private loadedAlbedoMap: THREE.Texture | null = null
  private status: SmallBodyStatus = 'idle'
  private disposed = false
  private generation = 0
  private static readonly loader = new GLTFLoader()
  private static readonly textureLoader = new THREE.TextureLoader()

  constructor(
    profile: SmallBodyMeshProfile,
    parentBody: THREE.Mesh,
    renderer: THREE.WebGLRenderer,
    planetaryLighting?: PlanetaryLightingState,
    baseUrl = import.meta.env.BASE_URL,
  ) {
    this.profile = profile
    this.parentBody = parentBody
    this.planetaryLighting = planetaryLighting
    this.maxAnisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
    this.baseUrl = baseUrl
    this.regolithMap = acquireRegolithTexture()
  }

  get resident(): boolean { return this.status === 'ready' || this.status === 'loading' }
  get state(): SmallBodyStatus { return this.status }

  /** Bounding radius in AU for conservative camera safety before GLB loads. */
  get maxRadiusAu(): number {
    return (this.profile.referenceRadiusKm * this.profile.maxRadiusUnits) / AU_KM
  }

  /** Activate and lazily fetch the GLB when selected or approached. */
  ensureLoaded() {
    if (this.disposed || this.status === 'loading' || this.status === 'ready') return
    this.status = 'loading'
    const gen = ++this.generation
    const url = `${this.baseUrl}models/${this.profile.modelFile}`
    SmallBodyMeshRenderer.loader.load(
      url,
      gltf => {
        if (this.disposed || this.generation !== gen) {
          this.disposeGltf(gltf.scene)
          return
        }
        let geometry: THREE.BufferGeometry | null = null
        gltf.scene.traverse(obj => {
          if (!geometry && obj instanceof THREE.Mesh && obj.geometry) {
            geometry = obj.geometry.clone()
          }
        })
        this.disposeGltf(gltf.scene)
        if (!geometry) {
          this.status = 'failed'
          return
        }
        const geo: THREE.BufferGeometry = geometry
        if (!geo.getAttribute('normal')) geo.computeVertexNormals()
        geo.computeBoundingSphere()
        geo.computeBoundingBox()

        const hasVertexColors = Boolean(geo.getAttribute('color'))
        const material = new THREE.MeshStandardMaterial({
          color: this.profile.albedoTexture ? '#ffffff' : this.profile.baseColor,
          vertexColors: hasVertexColors,
          roughness: 0.94,
          metalness: 0,
        })
        configureSmallBodyMaterial(
          material,
          this.regolithMap,
          this.profile.detailStrength,
          this.profile.visibilityLift ?? 0,
          this.planetaryLighting,
          this.profile.id,
        )

        const mesh = new THREE.Mesh(geo, material)
        const scaleAu = this.profile.referenceRadiusKm / AU_KM
        mesh.scale.setScalar(scaleAu)
        mesh.castShadow = true
        mesh.receiveShadow = true
        mesh.userData.bodyId = this.profile.id

        // Build BVH once on load so all per-frame raycasts run in < 0.05 ms
        this.bvh = new MeshBvh(geo)

        // Hide placeholder sphere cleanly while keeping parentBody's transform intact
        const parentMat = this.parentBody.material as THREE.Material
        parentMat.visible = false
        this.parentBody.add(mesh)
        this.childMesh = mesh
        this.status = 'ready'

        if (this.profile.albedoTexture) {
          SmallBodyMeshRenderer.textureLoader.load(
            `${this.baseUrl}textures/${this.profile.albedoTexture}`,
            texture => {
              if (this.disposed || this.generation !== gen || this.childMesh !== mesh) {
                texture.dispose()
                return
              }
              texture.colorSpace = THREE.SRGBColorSpace
              texture.anisotropy = this.maxAnisotropy
              texture.wrapS = THREE.RepeatWrapping
              this.loadedAlbedoMap = texture
              material.map = texture
              material.needsUpdate = true
            },
          )
        }
      },
      undefined,
      () => {
        if (this.disposed || this.generation !== gen) return
        this.status = 'failed'
      },
    )
  }

  hitGround(ray: THREE.Ray): THREE.Vector3 | null {
    if (!this.childMesh) return null
    return raycastSmallBodyMesh(this.childMesh, ray, this.bvh ?? undefined)
  }

  cameraSurfaceRadius(cameraPos: THREE.Vector3): number {
    if (!this.childMesh) return this.maxRadiusAu
    return radialSmallBodyRadius(
      this.childMesh,
      this.parentBody.position,
      cameraPos,
      this.maxRadiusAu,
      this.profile.referenceRadiusKm / AU_KM,
      this.bvh ?? undefined,
    )
  }

  /** Evict resident GPU geometry/texture under LRU pressure; revisiting reloads seamlessly. */
  evict() {
    if (this.status === 'idle' || this.disposed) return
    this.generation++
    this.status = 'idle'
    this.bvh = null
    if (this.childMesh) {
      this.parentBody.remove(this.childMesh)
      this.childMesh.geometry.dispose()
      ;(this.childMesh.material as THREE.Material).dispose()
      this.childMesh = null
    }
    if (this.loadedAlbedoMap) {
      this.loadedAlbedoMap.dispose()
      this.loadedAlbedoMap = null
    }
    const parentMat = this.parentBody.material as THREE.Material
    parentMat.visible = true
  }

  dispose() {
    this.evict()
    this.disposed = true
    releaseRegolithTexture()
  }

  private disposeGltf(root: THREE.Object3D) {
    root.traverse(obj => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry?.dispose()
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
        mats.forEach(m => m?.dispose())
      }
    })
  }
}
