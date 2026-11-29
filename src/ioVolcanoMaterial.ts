import * as THREE from 'three'

export type IoHotspot = {
  name: string
  /** Planetocentric latitude (deg north). */
  latDeg: number
  /** Planetocentric longitude (deg east, = 360 - lon_W). */
  lonEastDeg: number
  /** Approximate caldera/lava-lake angular radius (deg). */
  radiusDeg: number
  /** Relative thermal radiance weight (0..1.4). */
  intensity: number
  /** Persistent observed volcanic umbrella plume height (km), if active. */
  plumeHeightKm?: number
  /** Plume canopy radius (km), if active. */
  plumeRadiusKm?: number
}

/** Real observed Io volcanic hotspots & persistent plumes from Voyager, Galileo,
 * New Horizons, and Juno JIRAM observations (IAU east-positive coordinates). */
export const IO_HOTSPOTS: readonly IoHotspot[] = [
  { name: 'Loki Patera', latDeg: 13.0, lonEastDeg: 51.2, radiusDeg: 3.4, intensity: 1.35 },
  { name: 'Pele', latDeg: -18.7, lonEastDeg: 104.7, radiusDeg: 1.4, intensity: 1.30, plumeHeightKm: 290, plumeRadiusKm: 440 },
  { name: 'Tvashtar Paterae', latDeg: 62.8, lonEastDeg: 236.5, radiusDeg: 2.3, intensity: 1.25, plumeHeightKm: 320, plumeRadiusKm: 430 },
  { name: 'Prometheus', latDeg: -1.5, lonEastDeg: 206.1, radiusDeg: 1.4, intensity: 1.00, plumeHeightKm: 95, plumeRadiusKm: 165 },
  { name: 'Pillan Patera', latDeg: -12.3, lonEastDeg: 116.7, radiusDeg: 1.5, intensity: 0.95, plumeHeightKm: 115, plumeRadiusKm: 185 },
  { name: 'Amirani', latDeg: 24.5, lonEastDeg: 245.3, radiusDeg: 1.6, intensity: 0.90, plumeHeightKm: 90, plumeRadiusKm: 155 },
  { name: 'Marduk Fluctus', latDeg: -29.3, lonEastDeg: 150.2, radiusDeg: 1.3, intensity: 0.90, plumeHeightKm: 105, plumeRadiusKm: 170 },
  { name: 'Zamama', latDeg: 18.4, lonEastDeg: 187.4, radiusDeg: 1.2, intensity: 0.80 },
  { name: 'Chaac Patera', latDeg: 11.9, lonEastDeg: 202.6, radiusDeg: 1.6, intensity: 0.85 },
  { name: 'Janus Patera', latDeg: -4.6, lonEastDeg: 321.0, radiusDeg: 1.3, intensity: 0.90 },
  { name: 'Kanehekili Fluctus', latDeg: -18.2, lonEastDeg: 326.4, radiusDeg: 1.4, intensity: 0.95 },
  { name: 'Culann Patera', latDeg: -20.2, lonEastDeg: 199.8, radiusDeg: 1.3, intensity: 0.80 },
  { name: 'Maui Patera', latDeg: 16.6, lonEastDeg: 235.8, radiusDeg: 1.2, intensity: 0.75 },
  { name: 'Babbar Patera', latDeg: -39.8, lonEastDeg: 88.0, radiusDeg: 1.4, intensity: 0.80 },
  { name: 'Kurdalogon Patera', latDeg: -49.6, lonEastDeg: 142.0, radiusDeg: 1.3, intensity: 0.80 },
  { name: 'Daedalus Patera', latDeg: 19.5, lonEastDeg: 85.7, radiusDeg: 1.3, intensity: 0.80 },
  { name: 'Gish Bar Patera', latDeg: 16.2, lonEastDeg: 269.7, radiusDeg: 1.7, intensity: 0.90 },
  { name: 'Ra Patera', latDeg: -8.7, lonEastDeg: 35.3, radiusDeg: 1.1, intensity: 0.75 },
]

export function latLonEastToUnit(latDeg: number, lonEastDeg: number): [number, number, number] {
  const lat = (latDeg * Math.PI) / 180
  const lon = (lonEastDeg * Math.PI) / 180
  const c = Math.cos(lat)
  return [c * Math.cos(lon), Math.sin(lat), -c * Math.sin(lon)]
}

export type IoVolcanoState = {
  ioLavaTime: { value: number }
  ioSunDir: { value: THREE.Vector3 }
}

export function ioVolcanoState(): IoVolcanoState {
  return {
    ioLavaTime: { value: 0 },
    ioSunDir: { value: new THREE.Vector3(1, 0, 0) },
  }
}

function hotspotGlslArray(): string {
  const entries = IO_HOTSPOTS.map(h => {
    const [x, y, z] = latLonEastToUnit(h.latDeg, h.lonEastDeg)
    const rad = (h.radiusDeg * Math.PI) / 180
    return `vec4(${x.toFixed(6)}, ${y.toFixed(6)}, ${z.toFixed(6)}, ${rad.toFixed(6)})`
  }).join(',\n    ')
  const weights = IO_HOTSPOTS.map(h => h.intensity.toFixed(3)).join(', ')
  return `
const int IO_HOTSPOT_COUNT = ${IO_HOTSPOTS.length};
const vec4 IO_HOTSPOT_POS[${IO_HOTSPOTS.length}] = vec4[${IO_HOTSPOTS.length}](
    ${entries}
);
const float IO_HOTSPOT_WT[${IO_HOTSPOTS.length}] = float[${IO_HOTSPOTS.length}](${weights});`
}

/** Inject physically restrained night-side incandescent lava fissures & pinpoint
 * vents onto Io's globe and cube terrain materials. Cooled basalt crust stays
 * dark while fine multi-octave glowing cracks and tiny eruptive fissures emerge
 * across twilight and night, tightly gated to the dark caldera floors in the
 * USGS Galileo mosaic. Zero extra texture samplers. */
export function configureIoVolcanoMaterial(material: THREE.Material, state: IoVolcanoState): void {
  const previous = material.onBeforeCompile
  const previousKey = material.customProgramCacheKey()
  material.onBeforeCompile = (shader, renderer) => {
    previous.call(material, shader, renderer)
    if (!shader.fragmentShader.includes('#include <lights_physical_fragment>')) return
    Object.assign(shader.uniforms, state)
    shader.fragmentShader = `uniform float ioLavaTime; uniform vec3 ioSunDir;
${hotspotGlslArray()}
float ioHash3(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}
float ioNoise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(ioHash3(i), ioHash3(i + vec3(1,0,0)), f.x),
        mix(ioHash3(i + vec3(0,1,0)), ioHash3(i + vec3(1,1,0)), f.x), f.y),
    mix(mix(ioHash3(i + vec3(0,0,1)), ioHash3(i + vec3(1,0,1)), f.x),
        mix(ioHash3(i + vec3(0,1,1)), ioHash3(i + vec3(1,1,1)), f.x), f.y),
    f.z);
}
float ioCrustFissure(vec3 p, float t) {
  // Multi-scale domain-warped ridge noise -> thin incandescent cracks between dark cooled basalt plates
  vec3 q = p * 220.0;
  vec3 warp = vec3(
    ioNoise3(q * 0.45 + vec3(0.0, t * 0.03, 1.7)),
    ioNoise3(q * 0.45 + vec3(5.2, -t * 0.02, 3.1)),
    ioNoise3(q * 0.45 + vec3(2.8, 4.4, t * 0.025))
  ) * 1.4;
  float n1 = ioNoise3(q + warp);
  float n2 = ioNoise3(q * 2.7 - warp * 0.8 + vec3(t * 0.04));
  float n3 = ioNoise3(q * 6.5 + warp * 0.5);
  float ridge1 = 1.0 - abs(n1 * 2.0 - 1.0);
  float ridge2 = 1.0 - abs(n2 * 2.0 - 1.0);
  float ridge3 = 1.0 - abs(n3 * 2.0 - 1.0);
  // Crisp narrow incandescent cracks; most of the basalt crust stays dark & cooled
  float majorCrack = pow(clamp(ridge1, 0.0, 1.0), 11.0);
  float minorCrack = pow(clamp(ridge2, 0.0, 1.0), 14.0) * 0.65;
  float fineCrack = pow(clamp(ridge3, 0.0, 1.0), 16.0) * 0.35;
  return majorCrack + minorCrack + fineCrack;
}
vec3 ioVolcanicEmission(vec3 p, vec3 albedoLinear) {
  float ndotl = dot(p, normalize(ioSunDir));
  // Real Io lava is overpowered in full daylight and emerges cleanly across dusk & eclipse/night
  float night = smoothstep(0.06, -0.14, ndotl);
  if (night <= 0.001) return vec3(0.0);
  float luma = dot(albedoLinear, vec3(0.2126, 0.7152, 0.0722));
  // Strictly gate lava lakes to dark basaltic caldera floors in the USGS Galileo mosaic
  float darkFloor = pow(smoothstep(0.27, 0.05, luma), 1.5);
  float heat = 0.0;
  float pinpoints = 0.0;
  float fissure = -1.0;
  for (int i = 0; i < IO_HOTSPOT_COUNT; i++) {
    vec4 hs = IO_HOTSPOT_POS[i];
    float dist = length(p - hs.xyz);
    float r = hs.w;
    if (dist < r * 1.25) {
      if (fissure < 0.0) fissure = ioCrustFissure(p, ioLavaTime);
      float u = dist / r;
      // Irregular noise-modulated boundary so hotspots never read as circular dots
      float edgeWarp = (ioNoise3(p * 110.0 + float(i) * 3.1) - 0.5) * 0.35;
      float inside = 1.0 - smoothstep(0.55, 1.05, u + edgeWarp);
      // Tiny jewel-like incandescent eruptive fissure at vent core (~5-12 km)
      float ventCore = exp(-u * u * 72.0) * (0.45 + 0.55 * darkFloor);
      // Cooled basalt crust glows only along sharp cracks & sparse active magma patches
      float lakeMask = inside * darkFloor;
      float activePatch = smoothstep(0.58, 0.85, ioNoise3(p * 140.0 + vec3(float(i) * 2.3, ioLavaTime * 0.015, 0.0)));
      float lakeGlow = lakeMask * (fissure * 1.15 + activePatch * 0.16);
      // Loki Patera's shoreline overturning front hugs the dark margin of its horseshoe caldera
      float lokiMargin = (i == 0) ? exp(-pow((u + edgeWarp * 0.5 - 0.68) / 0.14, 2.0)) * darkFloor * (0.35 + 0.85 * fissure) : 0.0;
      float pulse = 0.94 + 0.06 * sin(ioLavaTime * 0.9 + float(i) * 2.7);
      float wt = IO_HOTSPOT_WT[i] * pulse;
      heat += wt * (lakeGlow + lokiMargin * 0.75);
      pinpoints += wt * ventCore;
    }
  }
  float total = (heat + pinpoints * 1.15) * night;
  if (total <= 0.002) return vec3(0.0);
  // Physically grounded blackbody ramp: deep cherry-red crust -> molten orange -> tiny incandescent yellow-white core
  vec3 deepRed = vec3(0.52, 0.035, 0.002);
  vec3 moltenOrange = vec3(0.95, 0.25, 0.014);
  vec3 hotCore = vec3(1.00, 0.78, 0.32);
  vec3 col = mix(deepRed, moltenOrange, smoothstep(0.04, 0.48, total));
  col = mix(col, hotCore, smoothstep(0.55, 1.35, pinpoints * night + total * 0.35));
  return col * min(total * 0.95, 1.45);
}
${shader.fragmentShader}`
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_physical_fragment>',
      `totalEmissiveRadiance += ioVolcanicEmission(normalize(vMoonDir), diffuseColor.rgb);
      #include <lights_physical_fragment>`,
    )
  }
  material.customProgramCacheKey = () => `${previousKey}/io-volcanoes-v2`
}
