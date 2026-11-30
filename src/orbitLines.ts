import * as THREE from 'three'

type Vec3 = { x: number; y: number; z: number }

/**
 * Orbit-parameter offsets for a line that must pass exactly through its body.
 *
 * A uniformly sampled 240-gon of a 1 AU orbit sags ~13,000 km between vertices,
 * so close up the body visibly sits off its own orbit. Offsets are uniform over
 * the orbit far from the body, then refine geometrically towards offset 0 (the
 * body itself) so the chord error near the body shrinks with distance from it.
 */
export function denseOrbitOffsets(lo: number, hi: number, samples: number, closed: boolean, minStep = 1e-8, ratio = 1.6): number[] {
  const step = (hi - lo) / samples
  if (!(step > 0)) return [0]
  const offsets: number[] = [0]
  // Uniform grid anchored on offset 0 so the coarse and fine parts join cleanly.
  for (let k = 2; -k * step >= lo - 1e-12; k++) offsets.push(-k * step)
  for (let k = 2; k * step <= hi + 1e-12; k++) offsets.push(k * step)
  for (let d = minStep; d < step * 1.5; d *= ratio) offsets.push(d, -d)
  if (!closed) {
    if (offsets.every(o => Math.abs(o - lo) > step * 0.25)) offsets.push(lo)
    if (offsets.every(o => Math.abs(o - hi) > step * 0.25)) offsets.push(hi)
  }
  offsets.sort((a, b) => a - b)
  // A closed loop must not repeat the point at +-pi (LineLoop closes itself).
  if (closed && offsets.length > 1 && offsets[offsets.length - 1] - offsets[0] > (hi - lo) - step * 0.5) offsets.pop()
  return offsets.filter(o => o >= lo - 1e-12 && o <= hi + 1e-12)
}

export type OrbitSampler = {
  /** Point at the given parameter offset from the body's position at `date`, in the orbit's frame. */
  point: (date: Date, offset: number) => Vec3
  /** Offset range to draw at `date`. */
  range: (date: Date) => { closed: boolean; lo: number; hi: number }
  samples: number
}

/**
 * An orbit polyline stored relative to its body's position at build time.
 *
 * Vertices near the body are tiny numbers, so float32 keeps them precise even
 * when the orbit is tens of AU across, and placing the line at
 * (frame origin + anchor - scene origin) in double precision lands the
 * offset-0 vertex exactly on the body.
 */
export class OrbitLine {
  readonly line: THREE.Line
  readonly anchor = new THREE.Vector3()
  builtAt = Number.NaN
  private readonly sampler: OrbitSampler
  private offsets: number[] = []
  private offsetsKey = ''

  constructor(sampler: OrbitSampler, material: THREE.LineBasicMaterial, closed: boolean) {
    this.sampler = sampler
    const geometry = new THREE.BufferGeometry()
    this.line = closed ? new THREE.LineLoop(geometry, material) : new THREE.Line(geometry, material)
  }

  build(date: Date) {
    const range = this.sampler.range(date)
    const key = `${range.closed}:${range.lo.toFixed(6)}:${range.hi.toFixed(6)}`
    if (key !== this.offsetsKey) {
      this.offsets = denseOrbitOffsets(range.lo, range.hi, this.sampler.samples, range.closed)
      this.offsetsKey = key
    }
    const anchor = this.sampler.point(date, 0)
    this.anchor.set(anchor.x, anchor.y, anchor.z)
    const geometry = this.line.geometry
    let attribute = geometry.getAttribute('position') as THREE.BufferAttribute | undefined
    if (!attribute || attribute.count !== this.offsets.length) {
      attribute = new THREE.BufferAttribute(new Float32Array(this.offsets.length * 3), 3)
      attribute.setUsage(THREE.DynamicDrawUsage)
      geometry.setAttribute('position', attribute)
    }
    const array = attribute.array as Float32Array
    let radiusSq = 0
    for (let i = 0; i < this.offsets.length; i++) {
      const offset = this.offsets[i]
      const p = offset === 0 ? anchor : this.sampler.point(date, offset)
      const x = p.x - anchor.x, y = p.y - anchor.y, z = p.z - anchor.z
      array[i * 3] = x
      array[i * 3 + 1] = y
      array[i * 3 + 2] = z
      radiusSq = Math.max(radiusSq, x * x + y * y + z * z)
    }
    attribute.needsUpdate = true
    // Conservative bounds around the anchor; avoids an extra pass per rebuild.
    if (!geometry.boundingSphere) geometry.boundingSphere = new THREE.Sphere()
    geometry.boundingSphere.center.set(0, 0, 0)
    geometry.boundingSphere.radius = Math.sqrt(radiusSq)
    this.builtAt = date.getTime()
  }

  /** Position the line given its frame origin (Sun or parent body) and the scene's floating origin. */
  place(frameOrigin: THREE.Vector3 | null, sceneOrigin: THREE.Vector3) {
    const position = this.line.position.copy(this.anchor)
    if (frameOrigin) position.add(frameOrigin)
    position.sub(sceneOrigin)
  }

  dispose() {
    this.line.geometry.dispose()
  }
}

export type OrbitScope = {
  /** Primary body currently being viewed (or center body of focused satellite/probe). */
  focusBody: string
  /** Optional parent planet when viewing a moon from mid-range (parent moon system). */
  systemBody: string | null
  /** True when zoomed far enough out to view the wider Solar System. */
  farZoom: boolean
  /** True when focused on a non-body object (probe, satellite, or catalog small body). */
  focusedCraftOrCatalog: boolean
}

/**
 * Determine which orbital tracks should be visible based on what the camera is
 * currently viewing and how far away it is zoomed.
 *
 * - Close to a planet/moon/craft: show only tracks around the viewed body.
 * - Mid-zoom around a moon: also show its parent planet's moon system.
 * - Zoomed very far away (interplanetary scale, or Solar System overview): show all orbits.
 */
export function computeOrbitScope(params: {
  selectedBody: string
  selectedParent: string | null
  selectedBodyRadiusAu: number
  camDistAu: number
  focusedCraftOrCatalog: boolean
  craftCenterBody?: string | null
}): OrbitScope {
  const {
    selectedBody,
    selectedParent,
    selectedBodyRadiusAu,
    camDistAu,
    focusedCraftOrCatalog,
    craftCenterBody,
  } = params

  const focusBody = focusedCraftOrCatalog && craftCenterBody ? craftCenterBody : selectedBody

  // Solar System overview on the Sun: show full system except when zoomed into the corona.
  if (!focusedCraftOrCatalog && focusBody === 'sun') {
    return {
      focusBody: 'sun',
      systemBody: null,
      farZoom: camDistAu >= 0.04,
      focusedCraftOrCatalog: false,
    }
  }

  // Far-zoom threshold: interplanetary scale well outside the body's local system.
  const farThresholdAu = Math.max(0.35, selectedBodyRadiusAu * 1200)
  const farZoom = camDistAu >= farThresholdAu

  // When viewing a moon and pulling back past ~15 moon radii, reveal the parent planet's system.
  const systemBody =
    !focusedCraftOrCatalog && selectedParent && camDistAu >= selectedBodyRadiusAu * 15
      ? selectedParent
      : null

  return {
    focusBody,
    systemBody,
    farZoom,
    focusedCraftOrCatalog,
  }
}

/** Whether a built-in body/moon orbit belongs in the active camera scope. */
export function isOrbitInScope(
  orbitBodyId: string,
  orbitParentId: string | undefined,
  scope: OrbitScope,
): boolean {
  if (scope.farZoom) return true
  if (scope.focusedCraftOrCatalog) {
    // When focused on a heliocentric probe/asteroid up close, hide unrelated planet tracks.
    if (scope.focusBody === 'sun') return false
    // When focused on an Earth satellite or Mars/Jupiter orbiter, show only its host system.
    return orbitBodyId === scope.focusBody || orbitParentId === scope.focusBody
  }
  if (orbitBodyId === scope.focusBody || orbitParentId === scope.focusBody) return true
  if (scope.systemBody && (orbitBodyId === scope.systemBody || orbitParentId === scope.systemBody)) return true
  return false
}

/** Whether a deep-space probe's trajectory belongs in the active camera scope. */
export function isProbeInOrbitScope(
  probeCenterBody: string,
  isSelected: boolean,
  isPinned: boolean,
  scope: OrbitScope,
): boolean {
  if (isSelected) return true
  if (scope.farZoom) return true
  if (scope.focusedCraftOrCatalog && scope.focusBody === 'sun') {
    return isPinned
  }
  if (probeCenterBody === scope.focusBody) return true
  if (scope.systemBody && probeCenterBody === scope.systemBody) return true
  return false
}
