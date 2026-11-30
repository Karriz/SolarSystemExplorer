import * as THREE from 'three'
import { CubeTerrainLayer } from './CubeTerrainLayer.ts'
import type { TerrainStatus } from './GlobeTerrainLayer.ts'
import { GlobalHillshadeLayer } from './GlobalHillshadeLayer.ts'
import { PlanetColorTexture, disposeColorTexture } from './PlanetColorTexture.ts'
import { configurePlanetSurfaceMaterial, type PlanetShade } from './planetSurfaceMaterial.ts'
import { configureCubeColorMaterial } from './cubeColorMaterial.ts'
import { configureTerrainHillshade, type HillshadeState } from './terrainHillshade.ts'
import type { SurfaceState } from './surfaceMaterial.ts'
import { planetRenderProfiles, type SolidSurfaceProfile, type SolidSurfaceBody } from './planetRenderProfiles.ts'
import { loadSurfaceDetail } from './surfaceAssets.ts'
import { configureAtmosphericLighting } from './atmosphericLighting.ts'
import type { AtmosphericLighting } from './AtmosphereRenderer.ts'
import { atmosphereProfiles } from './atmosphereProfiles.ts'
import { configureLiquidSurfaceMaterial, liquidMaterialState, loadLiquidMask, type LiquidMaterialState } from './liquidSurfaceMaterial.ts'
import { configureIoVolcanoMaterial, ioVolcanoState, type IoVolcanoState } from './ioVolcanoMaterial.ts'
import { configurePlanetaryLighting, type PlanetaryLightingState } from './planetaryLighting.ts'

export type SurfaceColorMode = 'loading' | 'compact' | 'original' | 'unavailable'
export type SurfaceColorStatus = { mode: SurfaceColorMode; message: string }

/** One solid body's material, measured terrain, color and hillshade lifecycle.
 * Geographic scientific releases remain independent of cube rendering meshes. */
export class PlanetSurfaceRenderer {
  readonly terrain: CubeTerrainLayer
  readonly hillshade: GlobalHillshadeLayer
  readonly color: PlanetColorTexture
  private readonly shade: PlanetShade
  private readonly material: THREE.MeshStandardMaterial
  private readonly liquid?: LiquidMaterialState
  private readonly ioVolcano?: IoVolcanoState
  private readonly planetaryLighting?: PlanetaryLightingState
  private disposed = false
  private started = false
  private generation = 0
  private colorMode: SurfaceColorMode = 'loading'
  private readonly createFallbackTexture?: () => THREE.Texture

  readonly id: SolidSurfaceBody
  readonly state: SurfaceState
  private readonly body: THREE.Mesh
  private readonly renderer: THREE.WebGLRenderer
  private readonly hillshadeEnabled: HillshadeState
  private readonly onColorStatus: (body: SolidSurfaceBody, status: SurfaceColorStatus) => void

  constructor(id: SolidSurfaceBody, body: THREE.Mesh,
    state: SurfaceState, renderer: THREE.WebGLRenderer,
    terrainUrl: string, hillshadeEnabled: HillshadeState,
    onTerrainStatus: (status: TerrainStatus) => void,
    onColorStatus: (body: SolidSurfaceBody, status: SurfaceColorStatus) => void,
    atmosphericLighting?: AtmosphericLighting,
    planetaryLighting?: PlanetaryLightingState,
    createFallbackTexture?: () => THREE.Texture) {
    this.id = id
    this.body = body
    this.state = state
    this.renderer = renderer
    this.hillshadeEnabled = hillshadeEnabled
    this.onColorStatus = onColorStatus
    this.createFallbackTexture = createFallbackTexture
    const profile: SolidSurfaceProfile = planetRenderProfiles[id]
    this.material = body.material as THREE.MeshStandardMaterial
    state.colorSharpen.value = 0
    state.detail.value = profile.generatedDetail ? 1 : 0
    this.color = new PlanetColorTexture(id)
    this.hillshade = new GlobalHillshadeLayer(id)
    this.shade = configurePlanetSurfaceMaterial(this.material, state, 149_597_870_700,
      true, undefined, undefined, profile.detail)
    if (profile.cubeColorSampling) configureCubeColorMaterial(this.material)
    configureTerrainHillshade(this.material, hillshadeEnabled, this.hillshade, { cubeMesh: false, radiusMeters: profile.detail.radiusMeters })
    if (profile.liquid) {
      this.liquid = liquidMaterialState()
      configureLiquidSurfaceMaterial(this.material, this.liquid, profile.liquid)
    }
    this.planetaryLighting = planetaryLighting
    if (id === 'io') {
      this.ioVolcano = ioVolcanoState()
      configureIoVolcanoMaterial(this.material, this.ioVolcano)
    }
    const air = id === 'mars' || id === 'venus' || id === 'titan' ? atmosphereProfiles[id] : undefined
    if (air && atmosphericLighting) configureAtmosphericLighting(this.material, atmosphericLighting, true, air)
    if (planetaryLighting) configurePlanetaryLighting(this.material, planetaryLighting, id)
    body.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking })
    configurePlanetSurfaceMaterial(body.customDepthMaterial, state, 149_597_870_700,
      true, undefined, this.shade.camera, profile.detail)
    this.terrain = new CubeTerrainLayer(body, onTerrainStatus, terrainUrl, state,
      hillshadeEnabled, id, this.hillshade, profile, air && atmosphericLighting ? { state: atmosphericLighting, profile: air } : undefined, this.liquid, planetaryLighting, this.ioVolcano)
  }

  private async loadColor(gen: number) {
    const profile: SolidSurfaceProfile = planetRenderProfiles[this.id]
    const modes: readonly ('compact' | 'original')[] = profile.fallbackColor || this.id === 'moon' || this.id === 'mars' || this.id === 'mercury'
      ? ['compact', 'original'] : ['compact']
    for (const mode of modes) {
      try {
        const texture = await this.color.load(mode)
        if (!texture || this.disposed || this.generation !== gen) {
          if (texture) disposeColorTexture(texture)
          return
        }
        const previous = this.material.map
        this.material.map = texture
        this.material.emissiveMap = texture
        this.material.needsUpdate = true
        this.state.colorSharpen.value = mode === 'original' ? 1 : 0
        this.color.replace(texture)
        previous?.dispose()
        this.colorMode = mode
        const profile: SolidSurfaceProfile = planetRenderProfiles[this.id]
        this.onColorStatus(this.id, { mode, message: mode === 'compact' ? '' : (profile.fallbackColor?.message ?? 'Default color unavailable · showing original image') })
        return
      } catch {
        if (this.disposed || this.generation !== gen) return
      }
    }
    this.colorMode = 'unavailable'
    this.onColorStatus(this.id, { mode: 'unavailable', message: 'Color unavailable · showing placeholder surface' })
  }

  private loadDetail(gen: number) {
    if (!planetRenderProfiles[this.id].generatedDetail) return
    loadSurfaceDetail(this.id, this.state, this.renderer, () => this.disposed || this.generation !== gen)
  }

  get resident() { return this.started }

  /** Release 4K color, detail, liquid and hillshade base textures when evicted
   * by the scene-wide VRAM LRU cache; revisiting reloads seamlessly. */
  evict() {
    if (!this.started || this.disposed) return
    this.generation++
    this.started = false
    this.colorMode = 'loading'
    this.color.cancel()
    const hadLoadedColor = this.material.map === this.color.texture
    if (hadLoadedColor) {
      const fallback = this.createFallbackTexture?.() ?? null
      this.material.map = fallback
      this.material.emissiveMap = fallback
      this.material.needsUpdate = true
    }
    this.color.replace(undefined)
    for (const layer of [
      { map: this.state.detailMap, ready: this.state.detailMapReady },
      { map: this.state.mediumDetailMap, ready: this.state.mediumDetailReady },
    ]) {
      layer.map.value?.dispose()
      layer.map.value = null
      layer.ready.value = 0
    }
    if (this.liquid) {
      this.liquid.mask.value?.dispose()
      this.liquid.mask.value = null
      this.liquid.ready.value = 0
    }
    this.hillshade.releaseBase()
  }

  update(camera: THREE.PerspectiveCamera, viewportHeight: number, now: number, selected: boolean) {
    if (this.disposed) return
    if (selected && !this.started) {
      this.started = true
      const gen = ++this.generation
      this.onColorStatus(this.id, { mode: 'loading', message: 'Loading surface color…' })
      void this.loadColor(gen)
      this.loadDetail(gen)
      if (this.liquid) loadLiquidMask(this.id, this.liquid, this.renderer, () => this.disposed || this.generation !== gen)
    }
    if (this.liquid) this.liquid.time.value = now / 1000
    if (this.ioVolcano) {
      this.ioVolcano.ioLavaTime.value = (now / 1000) % 3600
      if (this.planetaryLighting) this.ioVolcano.ioSunDir.value.copy(this.planetaryLighting.plSunDir.value)
    }
    this.body.updateWorldMatrix(true, false)
    this.shade.camera.value.copy(this.body.worldToLocal(camera.position.clone()))
    this.terrain.updateShadeCamera(camera)
    this.hillshade.update(camera, this.body, viewportHeight, now,
      selected && this.hillshadeEnabled.value > 0)
  }

  metrics() { return { color: this.colorMode, resident: this.started, hillshade: this.hillshade.metrics() } }

  dispose() {
    this.disposed = true
    this.terrain.dispose()
    this.hillshade.dispose()
    // Scene traversal owns material disposal; this owner releases its assets.
    if (this.material.map === this.color.texture) {
      this.material.map = null
      this.material.emissiveMap = null
    }
    this.color.dispose()
    for (const layer of [
      { map: this.state.detailMap, ready: this.state.detailMapReady },
      { map: this.state.mediumDetailMap, ready: this.state.mediumDetailReady },
    ]) {
      layer.map.value?.dispose()
      layer.map.value = null
      layer.ready.value = 0
    }
    if (this.liquid) {
      this.liquid.mask.value?.dispose()
      this.liquid.mask.value = null
      this.liquid.ready.value = 0
    }
  }
}
