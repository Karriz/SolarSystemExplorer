import * as THREE from 'three'
import type { SolidSurfaceBody } from './planetRenderProfiles.ts'

const CORE = 256, PAGE = 260, SLOTS = 128, NEUTRAL = 127
const hillshadeCatalogCache = new WeakMap<typeof fetch, Map<string, Promise<Record<string, string>>>>()

async function fetchHillshadeCatalog(root: string): Promise<Record<string, string>> {
  const fetcher = globalThis.fetch
  let byRoot = hillshadeCatalogCache.get(fetcher)
  if (!byRoot) {
    byRoot = new Map()
    hillshadeCatalogCache.set(fetcher, byRoot)
  }
  const cached = byRoot.get(root)
  if (cached) return cached
  const promise = (async () => {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort('timeout'), 15000)
    try {
      const response = await fetcher(root + 'catalog.json', { signal: controller.signal })
      if (!response.ok) throw Error('Missing hillshade catalog')
      const catalog = await response.json()
      if (catalog.schema !== 1 || !catalog.bodies || typeof catalog.bodies !== 'object') throw Error('Invalid hillshade catalog')
      return catalog.bodies as Record<string, string>
    } finally {
      clearTimeout(timeout)
    }
  })()
  byRoot.set(root, promise)
  promise.catch(() => { if (byRoot.get(root) === promise) byRoot.delete(root) })
  return promise
}
type Manifest = {
  schema: number
  body: string
  version: string
  tileSize: number
  gutter: number
  channels?: number
  encoding?: string
  neutral?: number
  range?: number[]
  levels: { width: number; height: number }[]
  tiles: Record<string, { bytes: number; sha256: string }>
  baseSha256: string
}
type Node = { key: string; z: number; x: number; y: number; box: THREE.Box3; sphere: THREE.Sphere }
type Resident = { slot: number; at: number; used: number }

export class GlobalHillshadeLayer {
  readonly enabled = { value: 1 }
  readonly ready = { value: 0 }
  readonly poolReady = { value: 0 }
  /** 1 = legacy R8 cartographic hillshade; 2 = RG8 tangent-space dynamic normal map. */
  readonly mode = { value: 0 }
  readonly base = { value: null as THREE.DataTexture | null }
  readonly pages = { value: null as THREE.DataArrayTexture | null }
  readonly table = { value: null as THREE.DataTexture | null }
  readonly levels = { value: Array.from({ length: 6 }, () => new THREE.Vector4()) }
  readonly range = { value: new THREE.Vector2(.55, 1.30) }
  private channels = 1
  private coarseOnly = false
  private nextMetadata = 0
  private manifest?: Manifest
  private nodes: Node[] = []
  private nodeByKey = new Map<string, Node>()
  private url = ''
  private metadata?: AbortController
  private pending = new Map<string, AbortController>()
  private residents = new Map<string, Resident>()
  private retries = new Map<string, number>()
  private wanted = new Set<string>()
  private protectedKeys = new Set<string>()
  private queue: Node[] = []
  private active = false
  private disposed = false
  private lastPlan = -Infinity
  private tableWidth = 0
  private tableData?: Uint8Array
  private pageData?: Uint8Array
  private failures = 0
  readonly bodyId: SolidSurfaceBody
  constructor(bodyId: SolidSurfaceBody) { this.bodyId = bodyId }
  private async read(url: string, signal: AbortSignal, length: number, sha: string) {
    const r = await fetch(url, { signal }); if (!r.ok || !r.body) throw Error('Relief data unavailable')
    const decoded = r.headers.get('Content-Encoding')?.split(',').some(v => v.trim().toLowerCase() === 'gzip')
    const reader = (decoded ? r.body : r.body.pipeThrough(new DecompressionStream('gzip'))).getReader()
    const bytes = new Uint8Array(length); let offset = 0
    try { for (;;) { const { done, value } = await reader.read(); if (done) break; if (offset + value.length > length) throw Error('Invalid relief page length'); bytes.set(value, offset); offset += value.length } } finally { await reader.cancel() }
    if (offset !== length) throw Error('Incomplete relief page')
    const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))].map(v => v.toString(16).padStart(2, '0')).join('')
    if (hash !== sha) throw Error('Relief checksum mismatch')
    return bytes
  }
  private async load() {
    if (this.metadata || this.manifest && !this.coarseOnly || this.disposed) return
    const request = this.metadata = new AbortController(), timeout = setTimeout(() => request.abort('timeout'), 30000)
    try {
      const env = (import.meta as { env?: Record<string, string | undefined> }).env
      const root = new URL(env?.VITE_HILLSHADE_BASE_URL || `${env?.BASE_URL ?? '/'}hillshade/`, location.href).href
      let url = '', m: Manifest, bundled = false
      try {
        const bodies = await fetchHillshadeCatalog(root)
        if (this.disposed || request.signal.aborted || this.metadata !== request) return
        if (typeof bodies[this.bodyId] !== 'string') throw Error('Invalid hillshade catalog')
        url = new URL(bodies[this.bodyId], root).href; if (!url.startsWith(root)) throw Error('Invalid hillshade release')
        const response = await fetch(url, { signal: request.signal }); if (!response.ok) throw Error('Missing hillshade manifest')
        m = await response.json()
      } catch (error) {
        if (request.signal.aborted) throw error
        if (this.ready.value) { this.nextMetadata = performance.now() + 30000; return }
        url = new URL(`${env?.BASE_URL ?? '/'}textures/${this.bodyId}-hillshade-base.json`, location.href).href
        const response = await fetch(url, { signal: request.signal }); if (!response.ok) throw error
        m = await response.json(); bundled = true
      }
      const isV2 = m.schema === 2 && m.channels === 2 && m.encoding === 'rg8-tangent-normal'
      const isV1 = m.schema === 1 && m.range?.[0] === .55 && m.range[1] === 1.3
      if ((!isV1 && !isV2) || m.body !== this.bodyId || m.tileSize !== CORE || m.gutter !== 2 || m.levels?.length !== 6) throw Error('Invalid relief manifest')
      const channels = isV2 ? 2 : 1
      let rows = 0, columns = 0
      for (let z = 0; z < 6; z++) {
        const l = m.levels[z]; if (!Number.isInteger(l.width) || !Number.isInteger(l.height) || l.width !== l.height * 2 || l.width > 32768 || l.width < 1 || z > 0 && l.width !== m.levels[z - 1].width * 2) throw Error('Invalid relief dimensions')
        this.levels.value[z].set(l.width, l.height, rows, 0); rows += Math.ceil(l.height / CORE); columns = Math.max(columns, Math.ceil(l.width / CORE))
      }
      const data = await this.read(new URL(bundled ? `${this.bodyId}-hillshade-base.bin.gz` : 'base.bin.gz', url).href, request.signal, m.levels[0].width * m.levels[0].height * channels, m.baseSha256)
      if (this.disposed || request.signal.aborted || this.metadata !== request) return
      const base = new THREE.DataTexture(data, m.levels[0].width, m.levels[0].height, channels === 2 ? THREE.RGFormat : THREE.RedFormat)
      base.wrapS = THREE.RepeatWrapping; base.unpackAlignment = 1; base.generateMipmaps = true; base.minFilter = THREE.LinearMipmapLinearFilter; base.magFilter = THREE.LinearFilter; base.needsUpdate = true
      const nodes: Node[] = []
      for (let z = 1; !bundled && z < 6; z++) {
        const l = m.levels[z]
        for (let y = 0; y < Math.ceil(l.height / CORE); y++) for (let x = 0; x < Math.ceil(l.width / CORE); x++) {
          const key = `${z}/${x}/${y}`; if (!m.tiles[key] || !/^[a-f0-9]{64}$/.test(m.tiles[key].sha256)) throw Error('Incomplete relief metadata')
          const box = new THREE.Box3()
          for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) {
            const lat = ((y * CORE + Math.min(CORE, l.height - y * CORE) * r / 4) / l.height - .5) * Math.PI
            const lon = ((x * CORE + Math.min(CORE, l.width - x * CORE) * c / 4) / l.width - .5) * Math.PI * 2
            const d = new THREE.Vector3(Math.cos(lat) * Math.cos(lon), Math.sin(lat), -Math.cos(lat) * Math.sin(lon))
            box.expandByPoint(d.clone().multiplyScalar(.985)); box.expandByPoint(d.multiplyScalar(1.015))
          }
          box.expandByScalar(1e-5); nodes.push({ key, z, x, y, box, sphere: box.getBoundingSphere(new THREE.Sphere()) })
        }
      }
      this.releaseFine()
      this.base.value?.dispose(); this.base.value = base; this.tableWidth = columns; this.tableData = new Uint8Array(columns * rows * 4)
      this.channels = channels; this.mode.value = isV2 ? 2 : 1
      this.url = url; this.manifest = m; this.coarseOnly = bundled; this.nextMetadata = performance.now() + 30000; this.nodes = nodes; this.nodeByKey = new Map(nodes.map(n => [n.key, n])); this.ready.value = 1; this.lastPlan = -Infinity
    } catch { if (!this.disposed) { this.failures++; this.nextMetadata = performance.now() + 30000 } }
    finally { clearTimeout(timeout); if (this.metadata === request) this.metadata = undefined }
  }
  private allocate() {
    if (this.pages.value || !this.manifest || !this.tableData) return
    this.pageData = new Uint8Array(PAGE * PAGE * this.channels * SLOTS)
    if (this.channels === 2) this.pageData.fill(NEUTRAL)
    const pages = new THREE.DataArrayTexture(this.pageData, PAGE, PAGE, SLOTS)
    pages.format = this.channels === 2 ? THREE.RGFormat : THREE.RedFormat
    pages.unpackAlignment = 1
    pages.minFilter = pages.magFilter = THREE.LinearFilter; pages.generateMipmaps = false; pages.needsUpdate = true; this.pages.value = pages
    const table = new THREE.DataTexture(this.tableData, this.tableWidth, this.tableData.length / (this.tableWidth * 4))
    table.minFilter = table.magFilter = THREE.NearestFilter; table.needsUpdate = true; this.table.value = table; this.poolReady.value = 1
  }
  update(camera: THREE.PerspectiveCamera, body: THREE.Mesh, viewportHeight: number, now: number, selected: boolean) {
    const active = selected && this.enabled.value > 0
    if (!active) { if (this.active) this.releaseFine(); this.active = false; return }
    this.active = true
    if (!this.manifest || this.coarseOnly) { if (now >= this.nextMetadata) void this.load(); return }
    this.allocate()
    if (now - this.lastPlan >= 180) {
      camera.updateMatrixWorld()
      body.updateWorldMatrix(true, false)
      const radius = (body.geometry as THREE.SphereGeometry).parameters.radius
      const local = body.worldToLocal(camera.position.clone()).divideScalar(radius)
      const bodyInv = body.getWorldQuaternion(new THREE.Quaternion()).invert()
      const viewDirLocal = camera.getWorldDirection(new THREE.Vector3()).applyQuaternion(bodyInv).normalize()
      const matrix = new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(body.matrixWorld).multiply(new THREE.Matrix4().makeScale(radius, radius, radius))
      const frustum = new THREE.Frustum().setFromProjectionMatrix(matrix), focal = viewportHeight / (2 * Math.tan(camera.fov * Math.PI / 360))
      const candidates: { node: Node; priority: number }[] = []
      const toTile = new THREE.Vector3()
      for (const node of this.nodes) {
        if (!frustum.intersectsBox(node.box) || local.dot(node.sphere.center) + local.length() * node.sphere.radius < .97) continue
        const dist = Math.max(.00003, node.box.distanceToPoint(local))
        const score = focal * Math.PI / this.manifest.levels[node.z].height / dist
        // Keep only the 1-2 active mip levels matching screen footprint (avoid
        // stuffing 3 overlapping levels into the pool), while keeping z=5 unbounded
        // above so close magnified tiles stay active.
        if (score < .5 || score > 2.2 && node.z !== 5) continue
        // Prioritize tiles closest to the camera and screen center across ALL levels
        // so distant limb tiles can never crowd out center features at z=3, z=4, or z=5.
        toTile.copy(node.sphere.center).sub(local).normalize()
        const centerBias = 1 - THREE.MathUtils.clamp(toTile.dot(viewDirLocal), -1, 1)
        const levelMismatch = node.z === 5 && score > 1 ? 0 : Math.abs(Math.log2(score))
        const priority = dist + centerBias * 2.0 + levelMismatch * 0.25
        candidates.push({ node, priority })
      }
      candidates.sort((a, b) => a.priority - b.priority || a.node.key.localeCompare(b.node.key))
      this.queue = candidates.slice(0, SLOTS).map(c => c.node); this.wanted = new Set(this.queue.map(n => n.key))
      this.protectedKeys = new Set(this.wanted)
      for (const node of this.queue) {
        if (this.residents.has(node.key)) continue
        // Retain resident coarser ancestors until this finer page finishes loading
        // so zooming never flashes back to the coarse level-0 base normal map.
        let z = node.z - 1, x = Math.floor(node.x / 2), y = Math.floor(node.y / 2)
        while (z >= 1) {
          const pKey = `${z}/${x}/${y}`
          const pr = this.residents.get(pKey)
          if (pr) { this.protectedKeys.add(pKey); pr.used = now; break }
          z--; x = Math.floor(x / 2); y = Math.floor(y / 2)
        }
      }
      for (const [key, controller] of this.pending) if (!this.wanted.has(key)) controller.abort()
      for (const key of this.wanted) { const r = this.residents.get(key); if (r) r.used = now }
      this.lastPlan = now
    }
    let changed = false
    for (const [key, r] of this.residents) {
      const node = this.nodeByKey.get(key); if (!node) continue
      const offset = ((this.levels.value[node.z].z + node.y) * this.tableWidth + node.x) * 4
      const fade = Math.min(255, Math.round((now - r.at) / 300 * 255))
      if (this.tableData![offset + 1] !== fade) { this.tableData![offset + 1] = fade; changed = true }
    }
    if (changed) this.table.value!.needsUpdate = true
    this.pump(now)
  }
  private pump(now: number) {
    if (!this.active || this.disposed || !this.manifest) return
    const pageBytes = PAGE * PAGE * this.channels
    for (const node of this.queue) {
      if (this.pending.size >= 6) break
      if (this.residents.has(node.key) || this.pending.has(node.key) || (this.retries.get(node.key) ?? 0) > now) continue
      const controller = new AbortController(); this.pending.set(node.key, controller)
      const timeout = setTimeout(() => controller.abort('timeout'), 20000)
      void this.read(new URL(`${node.key}.bin.gz`, this.url).href, controller.signal, pageBytes, this.manifest.tiles[node.key].sha256).then(data => {
        if (this.disposed || controller.signal.aborted || !this.active || !this.wanted.has(node.key)) return
        const used = new Set([...this.residents.values()].map(r => r.slot)); let slot = 0
        while (used.has(slot) && slot < SLOTS) slot++
        if (slot === SLOTS) {
          const victim = [...this.residents].filter(([key]) => !this.protectedKeys.has(key)).sort((a, b) => a[1].used - b[1].used)[0]
            ?? [...this.residents].filter(([key]) => !this.wanted.has(key)).sort((a, b) => a[1].used - b[1].used)[0]
          if (!victim) return
          slot = victim[1].slot; this.residents.delete(victim[0])
          const old = this.nodeByKey.get(victim[0])!
          this.tableData![((this.levels.value[old.z].z + old.y) * this.tableWidth + old.x) * 4] = 0
        }
        this.pageData!.set(data, slot * pageBytes); this.pages.value!.addLayerUpdate(slot); this.pages.value!.needsUpdate = true
        this.residents.set(node.key, { slot, at: performance.now(), used: performance.now() })
        const offset = ((this.levels.value[node.z].z + node.y) * this.tableWidth + node.x) * 4
        this.tableData![offset] = slot + 1; this.tableData![offset + 1] = 0; this.table.value!.needsUpdate = true
      }).catch(() => { if (!controller.signal.aborted || controller.signal.reason === 'timeout') { this.failures++; this.retries.set(node.key, performance.now() + 30000) } }).finally(() => {
        clearTimeout(timeout); if (this.pending.get(node.key) === controller) this.pending.delete(node.key)
      })
    }
  }
  private releaseFine() {
    for (const c of this.pending.values()) c.abort(); this.pending.clear(); this.residents.clear(); this.wanted.clear(); this.protectedKeys.clear(); this.queue = []
    this.pages.value?.dispose(); this.table.value?.dispose(); this.pages.value = null; this.table.value = null; this.pageData = undefined; this.tableData?.fill(0); this.poolReady.value = 0; this.lastPlan = -Infinity
  }
  selectionSignature() { return [...this.wanted].sort().join('|') }
  metrics() {
    return {
      ready: !!this.ready.value, coarseOnly: this.coarseOnly, active: this.active, mode: this.mode.value === 2 ? 'rg8-normal' : this.mode.value === 1 ? 'r8-hillshade' : 'idle',
      cached: this.residents.size, wanted: this.wanted.size, missingWanted: [...this.wanted].filter(k => !this.residents.has(k)).length,
      requests: this.pending.size, failed: this.failures, gpuPageBytes: this.pageData?.length ?? 0, cpuPageBytes: this.pageData?.length ?? 0,
      maxPages: SLOTS, version: this.manifest?.version,
    }
  }
  releaseBase() {
    this.metadata?.abort(); this.metadata = undefined
    this.releaseFine()
    this.base.value?.dispose(); this.base.value = null
    this.manifest = undefined; this.nodes = []; this.nodeByKey.clear(); this.coarseOnly = false
    this.ready.value = 0; this.mode.value = 0; this.nextMetadata = 0; this.active = false
  }
  dispose() { this.disposed = true; this.releaseBase() }
}

export const globalHillshadeDeclarations = `
uniform sampler2D hsGlobalBase; uniform highp sampler2DArray hsGlobalPages; uniform sampler2D hsGlobalTable;
uniform vec4 hsGlobalLevels[6]; uniform float hsGlobalReady; uniform float hsGlobalEnabled; uniform float hsGlobalPoolReady; uniform float hsGlobalMode;
float hsPageFade(ivec2 cell,int level){
  ivec2 count=ivec2(ceil(hsGlobalLevels[level].xy/256.0));
  if(cell.y<0||cell.y>=count.y)return 1.0;
  cell.x=(cell.x%count.x+count.x)%count.x;
  vec4 p=texelFetch(hsGlobalTable,ivec2(cell.x,cell.y+int(hsGlobalLevels[level].z)),0);
  return p.r>0.0?p.g:0.0;
}
vec2 hsGlobalSample(vec2 uv, int requested) {
  vec2 baseDx=dFdx(uv),baseDy=dFdy(uv);baseDx.x-=round(baseDx.x);baseDy.x-=round(baseDy.x);
  vec2 total=vec2(0.0); float remaining=1.0;
  if(hsGlobalPoolReady>0.5) for(int i=5;i>=1;i--){
    if(i>requested)continue;
    vec2 size=hsGlobalLevels[i].xy;
    vec2 pixel=uv*size; ivec2 cell=ivec2(min(floor(pixel/256.0),ceil(size/256.0)-1.0));
    vec4 page=texelFetch(hsGlobalTable,ivec2(cell.x,cell.y+int(hsGlobalLevels[i].z)),0);
    int slot=int(round(page.r*255.0))-1;
    if(slot>=0){
      vec2 within=pixel-vec2(cell)*256.0;
      vec2 extent=min(vec2(256.0),size-vec2(cell)*256.0);
      vec2 edge=min(within,extent-within);
      ivec2 side=ivec2(within.x<extent.x*0.5?-1:1,within.y<extent.y*0.5?-1:1);
      float alpha=page.g;
      if(edge.x<4.0)alpha=min(alpha,mix(hsPageFade(cell+ivec2(side.x,0),i),1.0,smoothstep(0.0,4.0,edge.x)));
      if(edge.y<4.0)alpha=min(alpha,mix(hsPageFade(cell+ivec2(0,side.y),i),1.0,smoothstep(0.0,4.0,edge.y)));
      if(edge.x<4.0&&edge.y<4.0)alpha=min(alpha,mix(hsPageFade(cell+side,i),1.0,smoothstep(0.0,4.0,max(edge.x,edge.y))));
      vec2 local=(within+2.0)/260.0;
      vec2 value=texture(hsGlobalPages,vec3(local,float(slot))).rg;
      total+=remaining*alpha*value;remaining*=1.0-alpha;
      if(remaining<0.001)break;
    }
  }
  return total+remaining*textureGrad(hsGlobalBase,uv,baseDx,baseDy).rg;
}
`
