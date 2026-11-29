import * as THREE from 'three'
import { GiantPlanetRenderer } from './GiantPlanetRenderer.ts'
import { SolarRenderer } from './SolarRenderer.ts'
import type { GiantBody } from './giantPlanetProfiles.ts'
import type { BodyId } from './ephemeris.ts'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { applySkyVisibility, AtmosphereRenderer, type AtmosphereFrame } from './AtmosphereRenderer.ts'
import { atmosphereBodyOrder, atmosphereProfiles, phaseAsRgb, type AtmosphereBody } from './atmosphereProfiles.ts'
import { atmosphereDynamicSlotShader } from './atmosphereShader.ts'

const TARGET_BUDGET = 80 * 1024 * 1024

type DynamicSlotUniforms = {
  Enabled: { value: number }
  Transmittance: { value: THREE.DataTexture | null }
  Multiple: { value: THREE.DataTexture | null }
  TableSize: { value: THREE.Vector4 }
  SunDirection: { value: THREE.Vector3 }
  Solar: { value: THREE.Vector3 }
  CameraKm: { value: THREE.Vector3 }
  ViewToBody: { value: THREE.Matrix3 }
  InverseProjection: { value: THREE.Matrix4 }
  UnitsKm: { value: number }
  MultipleStrength: { value: number }
  CloudPhase: { value: number }
  CloudVariation: { value: number }
  Geom: { value: THREE.Vector4 }
  Scales: { value: THREE.Vector4 }
  Rayleigh: { value: THREE.Vector3 }
  Aerosol: { value: THREE.Vector3 }
  AerosolAbs: { value: THREE.Vector3 }
  AerosolG: { value: THREE.Vector3 }
  Ozone: { value: THREE.Vector3 }
  CloudGeom: { value: THREE.Vector4 }
  CloudOptics: { value: THREE.Vector4 }
  CloudAlbedo: { value: THREE.Vector3 }
}

function createDynamicSlotUniforms(): DynamicSlotUniforms {
  return {
    Enabled: { value: 0 },
    Transmittance: { value: null },
    Multiple: { value: null },
    TableSize: { value: new THREE.Vector4(256, 64, 48, 24) },
    SunDirection: { value: new THREE.Vector3(0, 1, 0) },
    Solar: { value: new THREE.Vector3(3, 3, 3) },
    CameraKm: { value: new THREE.Vector3() },
    ViewToBody: { value: new THREE.Matrix3() },
    InverseProjection: { value: new THREE.Matrix4() },
    UnitsKm: { value: 149_597_870.7 },
    MultipleStrength: { value: 1 },
    CloudPhase: { value: 0 },
    CloudVariation: { value: 1 },
    Geom: { value: new THREE.Vector4(1000, 100, 0.001, 0) },
    Scales: { value: new THREE.Vector4(10, 10, 25, 15) },
    Rayleigh: { value: new THREE.Vector3() },
    Aerosol: { value: new THREE.Vector3() },
    AerosolAbs: { value: new THREE.Vector3() },
    AerosolG: { value: new THREE.Vector3(0.7, 0.7, 0.7) },
    Ozone: { value: new THREE.Vector3() },
    CloudGeom: { value: new THREE.Vector4(0, 0, 1, 0) },
    CloudOptics: { value: new THREE.Vector4(0, 0, 0, 0) },
    CloudAlbedo: { value: new THREE.Vector3(1, 1, 1) },
  }
}

function syncDynamicSlot(slot: DynamicSlotUniforms, air: AtmosphereRenderer | undefined) {
  if (!air || air.lighting.atmEnabled.value <= 0) {
    slot.Enabled.value = 0
    return
  }
  const { profile, lighting, inverseProjection, unitsKm } = air.slotState()
  slot.Enabled.value = lighting.atmEnabled.value
  slot.Transmittance.value = lighting.atmTransmittance.value
  slot.Multiple.value = lighting.atmMultiple.value
  slot.TableSize.value.copy(lighting.atmTableSize.value)
  slot.SunDirection.value.copy(lighting.atmSunDirection.value)
  slot.Solar.value.copy(lighting.atmSolar.value)
  slot.CameraKm.value.copy(lighting.atmCameraKm.value)
  slot.ViewToBody.value.copy(lighting.atmViewToBody.value)
  slot.InverseProjection.value.copy(inverseProjection)
  slot.UnitsKm.value = unitsKm
  slot.MultipleStrength.value = lighting.atmMultipleStrength.value
  slot.CloudPhase.value = lighting.atmCloudPhase.value
  slot.CloudVariation.value = lighting.atmCloudVariation.value
  slot.Geom.value.set(profile.radiusKm, profile.heightKm, profile.sunAngularRadius, profile.model ? 1 : 0)
  slot.Scales.value.set(profile.rayleighScaleKm, profile.aerosolScaleKm, profile.ozoneCenterKm, profile.ozoneWidthKm)
  slot.Rayleigh.value.set(profile.rayleigh[0], profile.rayleigh[1], profile.rayleigh[2])
  slot.Aerosol.value.set(profile.aerosolScattering[0], profile.aerosolScattering[1], profile.aerosolScattering[2])
  slot.AerosolAbs.value.set(profile.aerosolAbsorption[0], profile.aerosolAbsorption[1], profile.aerosolAbsorption[2])
  const g = phaseAsRgb(profile.aerosolG)
  slot.AerosolG.value.set(g[0], g[1], g[2])
  slot.Ozone.value.set(profile.ozoneAbsorption[0], profile.ozoneAbsorption[1], profile.ozoneAbsorption[2])
  if (profile.clouds) {
    const c = profile.clouds
    slot.CloudGeom.value.set(c.baseKm, c.topKm, c.edgeKm, c.variation * 5)
    slot.CloudOptics.value.set(c.extinction, c.g, 1, 0)
    slot.CloudAlbedo.value.set(c.albedo[0], c.albedo[1], c.albedo[2])
  } else {
    slot.CloudOptics.value.set(0, 0, 0, 0)
  }
}

/** Linear scene color and sampleable depth, with clear air integrated before
 * the single display transform. Transparent objects retain scene ordering;
 * joint cloud/transparent-medium integration remains a later stage. */
export class AtmosphereRenderPipeline {
  readonly giants = new Map<GiantBody, GiantPlanetRenderer>()
  solar?: SolarRenderer
  private appearanceSun?: THREE.Mesh
  readonly atmosphere = new AtmosphereRenderer()
  readonly atmospheres: Record<AtmosphereBody, AtmosphereRenderer>
  private readonly dynamicSlots: [DynamicSlotUniforms, DynamicSlotUniforms] = [createDynamicSlotUniforms(), createDynamicSlotUniforms()]
  private readonly compositionOrder = { value: new THREE.Vector3(0, 1, 2) }
  private readonly renderer: THREE.WebGLRenderer
  private readonly output = new OutputPass()
  private readonly size = new THREE.Vector2()
  private readonly viewport = new THREE.Vector2()
  private target: THREE.WebGLRenderTarget | null = null
  private fallbackReason: string | null = null
  private disposed = false
  private frames = 0
  private readonly maxSamples: number

  constructor(renderer: THREE.WebGLRenderer, options: { forceDirect?: boolean } = {}) {
    this.renderer = renderer
    this.atmospheres = Object.fromEntries(
      atmosphereBodyOrder.map(id => [id, id === 'earth' ? this.atmosphere : new AtmosphereRenderer(atmosphereProfiles[id])]),
    ) as Record<AtmosphereBody, AtmosphereRenderer>
    const gl = renderer.getContext() as WebGL2RenderingContext
    this.maxSamples = 0
    if (options.forceDirect) this.fallbackReason = 'Direct rendering requested'
    else if (!renderer.extensions.has('EXT_color_buffer_float')) this.fallbackReason = 'HDR color attachments unavailable'
    else {
      // Intersect supported color/depth sample counts rather than assuming the
      // renderer-wide MAX_SAMPLES applies to RGBA16F. Some drivers support only
      // 4 samples, so allow that count when it fits the attachment budget.
      const color = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES) as Int32Array
      const depth = gl.getInternalformatParameter(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, gl.SAMPLES) as Int32Array
      this.maxSamples = Math.max(0, ...Array.from(color).filter(n => n <= 4 && depth.includes(n)))
    }
    this.output.renderToScreen = true
    // The canvas is transparent and expects premultiplied display RGB. Undo
    // scene alpha before the nonlinear display transform, then premultiply in
    // display space. This avoids dark fringes on stars, rings and the Sun glow.
    this.output.material.fragmentShader = this.output.material.fragmentShader
      .replace('gl_FragColor = texture2D( tDiffuse, vUv );', `
        gl_FragColor = texture2D( tDiffuse, vUv );
        gl_FragColor.a = clamp(gl_FragColor.a, 0.0, 1.0);
        gl_FragColor.rgb /= max(gl_FragColor.a, 1e-6);
      `)
      .replace(/}\s*$/, 'gl_FragColor.rgb *= gl_FragColor.a;\n}')
    // Earth retains its dedicated cloud-splitting compositor (which also defines
    // shared atmSceneDepth & atmGeometrySphere). All non-Earth atmospheres
    // (Mars, Venus, Titan, Pluto, Triton, …) share 2 uniform-driven dynamic slots
    // so OutputPass stays fixed at <= 11 texture units regardless of body count.
    const earthCompose = this.atmosphere.configureOutput(this.output.material)
    const slotPrefixes = ['atmSlot1_', 'atmSlot2_'] as const
    for (let s = 0; s < 2; s++) {
      const prefix = slotPrefixes[s]
      for (const [key, uniform] of Object.entries(this.dynamicSlots[s])) {
        this.output.material.uniforms[prefix + key] = uniform
      }
      this.output.material.fragmentShader = this.output.material.fragmentShader.replace(
        'void main() {',
        `${atmosphereDynamicSlotShader(prefix, 'atmSceneDepth')}\nvoid main() {`,
      )
    }
    this.output.material.uniforms.atmosphereOrder = this.compositionOrder
    this.output.material.fragmentShader = this.output.material.fragmentShader
      .replace('void main() {', `uniform vec3 atmosphereOrder;
        vec4 composeAtmospheres(vec2 uv, vec4 color) {
          for(int i=0;i<3;i++) {
            float slot=atmosphereOrder[i];
            if(slot<0.5) color=${earthCompose}(uv,color);
            else if(slot<1.5) color=atmSlot1_Composite(uv,color);
            else color=atmSlot2_Composite(uv,color);
          }
          return color;
        }
        void main() {`)
      .replace('gl_FragColor = texture2D( tDiffuse, vUv );', 'gl_FragColor = composeAtmospheres(vUv,texture2D(tDiffuse,vUv));')
  }

  attachGiant(id: GiantBody, body: THREE.Mesh) {
    this.giants.get(id)?.dispose()
    this.giants.set(id, new GiantPlanetRenderer(id, body))
  }
  attachSun(body: THREE.Mesh) {
    this.appearanceSun = body
    this.solar = new SolarRenderer(body)
    this.solar.configureOutput(this.output.material)
    this.output.material.needsUpdate = true
  }

  /** Drawing-buffer pixels, not CSS pixels. Resizing releases old attachments. */
  resize() {
    if (this.disposed || this.fallbackReason) return
    this.renderer.getDrawingBufferSize(this.size)
    const scale = Math.min(1, Math.sqrt(TARGET_BUDGET / (12 * Math.max(1, this.size.x * this.size.y))))
    const width = Math.max(1, Math.floor(this.size.x * scale)), height = Math.max(1, Math.floor(this.size.y * scale))
    const samples = width * height * 12 * (1 + this.maxSamples) <= TARGET_BUDGET ? this.maxSamples : 0
    if (this.target?.width === width && this.target.height === height && this.target.samples === samples) return
    this.target?.dispose()
    this.target = new THREE.WebGLRenderTarget(width, height, {
      type: THREE.HalfFloatType, format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
      colorSpace: THREE.LinearSRGBColorSpace, generateMipmaps: false,
      depthBuffer: true, stencilBuffer: false, samples,
      depthTexture: new THREE.DepthTexture(width, height, THREE.UnsignedIntType),
    })
    this.target.texture.name = 'Atmosphere scene linear HDR'
    this.target.depthTexture!.name = 'Atmosphere scene depth'
    const previous = this.renderer.getRenderTarget()
    try {
      this.renderer.setRenderTarget(this.target)
      const gl = this.renderer.getContext()
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
        this.target.dispose()
        this.target = null
        this.fallbackReason = 'HDR framebuffer incomplete'
      }
    } finally {
      this.renderer.setRenderTarget(previous)
    }
  }

  render(scene: THREE.Scene, camera: THREE.Camera, atmosphereFrame?: AtmosphereFrame | AtmosphereFrame[], date = new Date(), bodies?: Map<BodyId, THREE.Mesh>) {
    if (this.disposed) return
    this.resize()
    const frames = Array.isArray(atmosphereFrame) ? atmosphereFrame : atmosphereFrame ? [atmosphereFrame] : []
    if (this.appearanceSun) {
      this.giants.forEach(giant => giant.update(camera, date, this.appearanceSun!.position, bodies))
      this.solar?.update(camera, this.target?.depthTexture ?? null, this.renderer.getSize(this.viewport))
    }
    const ids = atmosphereBodyOrder
    const depthTex = this.target?.depthTexture ?? null
    // Always keep the shared scene depth uniform bound even when Earth is off-screen.
    this.output.material.uniforms.atmSceneDepth.value = depthTex
    for (const id of ids) {
      const frame = frames.find(frame => (frame.id ?? 'earth') === id)
      this.atmospheres[id].update(camera, depthTex, frame ? { ...frame, stars: undefined } : undefined)
    }
    // Bind the closest active non-Earth atmospheres into the two dynamic slots.
    const activeNonEarth = ids
      .filter(id => id !== 'earth' && this.atmospheres[id].lighting.atmEnabled.value > 0)
      .map(id => ({ id, distance: frames.find(f => f.id === id)?.body.position.distanceToSquared(camera.position) ?? Infinity }))
      .sort((a, b) => a.distance - b.distance)
      .slice(0, 2)
    syncDynamicSlot(this.dynamicSlots[0], activeNonEarth[0] ? this.atmospheres[activeNonEarth[0].id] : undefined)
    syncDynamicSlot(this.dynamicSlots[1], activeNonEarth[1] ? this.atmospheres[activeNonEarth[1].id] : undefined)
    const earthDist = frames.find(f => (f.id ?? 'earth') === 'earth')?.body.position.distanceToSquared(camera.position) ?? Infinity
    const slotOrder = [
      { index: 0, distance: earthDist },
      { index: 1, distance: activeNonEarth[0]?.distance ?? Infinity },
      { index: 2, distance: activeNonEarth[1]?.distance ?? Infinity },
    ].sort((a, b) => b.distance - a.distance)
    this.compositionOrder.value.set(slotOrder[0].index, slotOrder[1].index, slotOrder[2].index)
    const stars = frames.find(frame => frame.stars)?.stars
    applySkyVisibility(stars, Math.min(...ids.map(id => this.atmospheres[id].metrics().starVisibility)))
    const renderer = this.renderer, previous = renderer.getRenderTarget()
    const autoReset = renderer.info.autoReset
    try {
      if (autoReset) renderer.info.reset()
      renderer.info.autoReset = false
      if (this.target) {
        // Three.js disables material tone mapping and display conversion for
        // this linear render target. OutputPass applies both once on the canvas.
        renderer.setRenderTarget(this.target)
        renderer.render(scene, camera)
        this.output.render(renderer, this.target, this.target, 0, false)
      } else {
        renderer.setRenderTarget(null)
        renderer.render(scene, camera)
      }
      this.frames++
    } finally {
      renderer.info.autoReset = autoReset
      renderer.setRenderTarget(previous)
    }
  }

  metrics() {
    const target = this.target
    return {
      mode: target ? 'linear-hdr' : 'direct', fallbackReason: this.fallbackReason,
      width: target?.width ?? 0, height: target?.height ?? 0,
      samples: target?.samples ?? 0, frames: this.frames,
      // RGBA16F + depth24 (conservatively 4 bytes), resolved + MSAA.
      estimatedAttachmentBytes: target ? target.width * target.height * 12 * (1 + target.samples) : 0,
      atmosphereEnabled: Object.values(this.atmospheres).some(air => air.lighting.atmEnabled.value > 0)
        || [...this.giants.values()].some(giant => giant.metrics().active),
      giants: Object.fromEntries([...this.giants].map(([id, giant]) => [id, giant.metrics()])), solar: this.solar?.metrics(),
      atmosphere: this.atmosphere.metrics(),
      atmospheres: Object.fromEntries(Object.entries(this.atmospheres).map(([id, air]) => [id, air.metrics()])),
    }
  }

  dispose() {
    if (this.disposed) return
    this.disposed = true
    this.target?.dispose()
    this.target = null
    Object.values(this.atmospheres).forEach(air => air.dispose())
    this.giants.forEach(giant => giant.dispose())
    this.solar?.dispose()
    this.output.dispose()
  }
}
