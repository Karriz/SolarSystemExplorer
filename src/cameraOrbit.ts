import * as THREE from 'three'
import { rayEllipsoidInterval } from './atmosphereMath.ts'
import { SURFACE_CLEARANCE, surfaceClearanceFor } from './cameraSafety.ts'

export type CameraBody = { id: string; center: THREE.Vector3; rotation: THREE.Quaternion; radius: number; ellipsoid?: THREE.Vector3; clearance?: number }
const ZOOM_RESPONSE_SECONDS = .14

/** Body-centered orbital navigation blending into ground-anchored controls. */
export class BodyCameraControls {
  readonly target: THREE.Vector3
  minDistance: number
  maxDistance = 1500
  enabled = true
  close = false
  private camera: THREE.PerspectiveCamera
  private element: HTMLElement
  private onStart: () => void
  private hitGround?: (ray: THREE.Ray) => THREE.Vector3 | null
  private body: CameraBody
  private surfaceWeight = 0
  private attachAllowed = true
  private pointers = new Map<number, THREE.Vector2>()
  private drag: { id: number; button: number; point: THREE.Vector2; grab: THREE.Vector3 | null } | null = null
  private gesture: { point: THREE.Vector2; distance: number } | null = null
  private previousTouchAction: string
  private previousCursor: string
  private zoomTarget: number | null = null
  private zoomPoint: THREE.Vector2 | undefined
  private zoomDirection = 0
  private groundRadius?: (position: THREE.Vector3) => number | undefined

  constructor(camera: THREE.PerspectiveCamera, element: HTMLElement, target: THREE.Vector3, minDistance: number, onStart: () => void, hitGround?: (ray: THREE.Ray) => THREE.Vector3 | null, groundRadius?: (position: THREE.Vector3) => number | undefined) {
    this.camera = camera
    this.element = element
    this.target = target
    this.minDistance = minDistance
    this.onStart = onStart
    this.hitGround = hitGround
    this.groundRadius = groundRadius
    this.body = { id: '', center: target.clone(), rotation: new THREE.Quaternion(), radius: Math.max(Number.EPSILON, minDistance - SURFACE_CLEARANCE) }
    this.previousTouchAction = element.style.touchAction
    this.previousCursor = element.style.cursor
    element.style.touchAction = 'none'
    element.addEventListener('pointerdown', this.pointerDown)
    element.addEventListener('pointermove', this.pointerMove)
    element.addEventListener('pointerup', this.pointerUp)
    element.addEventListener('pointercancel', this.pointerUp)
    element.addEventListener('lostpointercapture', this.pointerUp)
    element.addEventListener('wheel', this.wheel, { passive: false })
    element.addEventListener('contextmenu', this.contextMenu)
    this.update()
  }

  setBody(body: CameraBody, allowAttachment = true) {
    const sameBody = this.body.id === body.id
    const wasClose = this.close
    this.attachAllowed = allowAttachment && body.id !== 'sun'
    this.target.copy(body.center)
    this.refreshClose(body.radius)
    if (sameBody && this.surfaceWeight > 0) {
      const rotation = new THREE.Quaternion().slerp(body.rotation.clone().multiply(this.body.rotation.clone().invert()), this.surfaceWeight)
      this.transform(rotation, this.body.center, body.center)
    }
    this.body = { ...body, center: body.center.clone(), rotation: body.rotation.clone() }
    this.refreshNavigation()
    if (!sameBody) { this.cancelDrag(); this.zoomTarget = null }
    if (wasClose !== this.close && this.drag?.button === 0) this.drag.grab = this.hit(this.drag.point)
    if (!this.drag) this.element.style.cursor = this.close ? 'grab' : this.previousCursor
  }

  private refreshClose(radius: number) {
    const altitude = this.camera.position.distanceTo(this.target) / radius - 1
    if (!this.attachAllowed) this.close = false
    else if (!this.close && altitude <= .5) this.close = true
    else if (this.close && altitude >= .8) this.close = false
  }

  private clearance() {
    return this.body.clearance ?? surfaceClearanceFor(this.body.radius)
  }

  update(deltaSeconds = 1 / 60) {
    if (!this.enabled) this.zoomTarget = null
    const clearance = this.clearance()
    if (this.zoomTarget !== null) {
      const ground = this.surfaceRadius(this.camera.position)
      const height = Math.max(clearance, this.camera.position.distanceTo(this.target) - ground)
      this.zoomTarget = THREE.MathUtils.clamp(this.zoomTarget, clearance, Math.max(clearance, this.maxDistance - ground))
      const remaining = Math.log(this.zoomTarget / height)
      const next = Math.abs(remaining) < 1e-5 ? this.zoomTarget
        : height * Math.exp(remaining * -Math.expm1(-Math.max(0, deltaSeconds) / ZOOM_RESPONSE_SECONDS))
      this.zoom(next / height, this.zoomPoint)
      if (Math.abs(remaining) < 1e-5) this.zoomTarget = null
    }
    const offset = this.camera.position.clone().sub(this.target)
    const distance = offset.length()
    if (distance === 0) offset.set(0, 0, 1)
    const minimum = this.groundRadius ? this.surfaceRadius(this.camera.position) + clearance : this.minDistance
    this.camera.position.copy(this.target).add(offset.setLength(THREE.MathUtils.clamp(distance, minimum, this.maxDistance)))
    this.refreshClose(this.body.radius)
    this.refreshNavigation()
    this.camera.updateMatrixWorld()
  }

  private surfaceRadius(position: THREE.Vector3) {
    return this.groundRadius?.(position) ?? this.minDistance - this.clearance()
  }

  private height() {
    return Math.max(this.clearance(), this.camera.position.distanceTo(this.target) - this.surfaceRadius(this.camera.position))
  }

  // Sample terrain at the new footprint. For a right drag, move along the
  // existing sightline so the pivot remains fixed at screen center.
  private keepHeight(height: number, pivot?: THREE.Vector3) {
    if (!this.groundRadius || this.surfaceWeight === 0) return
    const clearance = this.clearance()
    const direction = pivot && this.camera.position.clone().sub(pivot).normalize()
    for (let i = 0; i < 6; i++) {
      const distance = this.surfaceRadius(this.camera.position) + height
      if (Math.abs(this.camera.position.distanceTo(this.target) - distance) < clearance * 1e-5) break
      if (pivot && direction) this.camera.position.copy(pivot).addScaledVector(direction, this.groundRange(pivot, direction, distance))
      else this.camera.position.sub(this.target).setLength(distance).add(this.target)
    }
    this.camera.updateMatrixWorld()
  }

  private bodyUp() {
    const north = new THREE.Vector3(0, 1, 0).applyQuaternion(this.body.rotation)
    // Retrograde worlds (Pluto, Charon, Uranus) have IAU north pointing below
    // the ecliptic plane; keep orbital compass aligned with the ecliptic-northern pole.
    return north.y < -1e-4 ? north.negate() : north
  }

  private refreshNavigation() {
    // Altitude in body radii keeps the same feel on planets and tiny moons.
    // Full surface control below 20%; orbital control above 80%.
    const altitude = this.camera.position.distanceTo(this.target) / this.body.radius - 1
    const weight = this.attachAllowed ? 1 - THREE.MathUtils.smootherstep(altitude, .2, .8) : 0
    if (weight < this.surfaceWeight) {
      const restore = 1 - weight / this.surfaceWeight
      const north = this.bodyUp()
      const orbital = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(this.camera.position, this.target, north))
      this.camera.quaternion.slerp(orbital, restore).normalize()
      this.camera.up.set(0, 1, 0).applyQuaternion(this.camera.quaternion)
    }
    if (weight !== this.surfaceWeight && this.drag?.button === 0) this.drag.grab = this.hit(this.drag.point)
    this.surfaceWeight = weight
  }

  getPolarAngle() { return new THREE.Spherical().setFromVector3(this.camera.position.clone().sub(this.target)).phi }
  getAzimuthalAngle() { return new THREE.Spherical().setFromVector3(this.camera.position.clone().sub(this.target)).theta }

  hit(point: THREE.Vector2): THREE.Vector3 | null {
    const ray = this.screenRay(point)
    if (this.body.ellipsoid) {
      const inverse = this.body.rotation.clone().invert()
      const interval = rayEllipsoidInterval(ray.origin.clone().sub(this.body.center).applyQuaternion(inverse),
        ray.direction.clone().applyQuaternion(inverse), this.body.ellipsoid)
      if (!interval || interval[1] < 0) return null
      return ray.at(interval[0] >= 0 ? interval[0] : interval[1], new THREE.Vector3())
    }
    return this.hitGround?.(ray) ?? ray.intersectSphere(new THREE.Sphere(this.target, this.body.radius), new THREE.Vector3())
  }

  private screenRay(point: THREE.Vector2) {
    const rect = this.element.getBoundingClientRect()
    const ndc = new THREE.Vector2((point.x - rect.left) / rect.width * 2 - 1, 1 - (point.y - rect.top) / rect.height * 2)
    this.camera.updateMatrixWorld()
    const ray = new THREE.Raycaster()
    ray.setFromCamera(ndc, this.camera)
    return ray.ray
  }

  private hitAnchorSphere(point: THREE.Vector2, anchor: THREE.Vector3) {
    return this.screenRay(point).intersectSphere(new THREE.Sphere(this.target, anchor.distanceTo(this.target)), new THREE.Vector3())
  }

  private viewCenter() {
    const rect = this.element.getBoundingClientRect()
    return new THREE.Vector2(rect.left + rect.width / 2, rect.top + rect.height / 2)
  }

  private transform(rotation: THREE.Quaternion, oldCenter = this.target, newCenter = this.target) {
    const oldOrigin = oldCenter.clone(), newOrigin = newCenter.clone()
    this.camera.position.sub(oldOrigin).applyQuaternion(rotation).add(newOrigin)
    this.camera.quaternion.premultiply(rotation).normalize()
    this.camera.up.applyQuaternion(rotation).normalize()
    this.drag?.grab?.sub(oldOrigin).applyQuaternion(rotation).add(newOrigin)
    this.camera.updateMatrixWorld()
  }

  private orbitRotation(dx: number, dy: number) {
    const scale = 2 * Math.PI / Math.max(1, this.element.clientHeight)
    // Orbit around the camera's own screen-up and screen-right axes so dragging
    // always matches screen directions regardless of axial tilt, retrograde poles,
    // or inclined orbits (e.g. Pluto, Charon, Uranus, Iapetus).
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion)
    const yaw = new THREE.Quaternion().setFromAxisAngle(up, -dx * scale)
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion).applyQuaternion(yaw)
    const pitch = new THREE.Quaternion().setFromAxisAngle(right, -dy * scale)
    return pitch.multiply(yaw)
  }

  private look(dx: number, dy: number, anchor: THREE.Vector3) {
    const height = this.height()
    const vertical = anchor.clone().sub(this.target).normalize()
    const offset = this.camera.position.clone().sub(anchor)
    const angle = Math.acos(THREE.MathUtils.clamp(offset.clone().normalize().dot(vertical), -1, 1))
    const next = THREE.MathUtils.clamp(angle - dy * .004 * this.surfaceWeight, 0, 85 * Math.PI / 180)
    const yaw = new THREE.Quaternion().setFromAxisAngle(vertical, -dx * .004 * this.surfaceWeight)
    const right = angle > 1e-6 ? vertical.clone().cross(offset).normalize().applyQuaternion(yaw)
      : new THREE.Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion).applyQuaternion(yaw)
    const pitch = new THREE.Quaternion().setFromAxisAngle(right, next - angle)
    const distance = this.camera.position.distanceTo(this.target)
    this.transform(pitch.multiply(yaw), anchor, anchor)
    // Keep altitude while tilting around the ground anchor. Lengthening the
    // sightline prevents a low camera from dipping through the safety floor.
    const direction = this.camera.position.clone().sub(anchor).normalize()
    this.camera.position.copy(anchor).addScaledVector(direction, this.groundRange(anchor, direction, distance))
    this.keepHeight(height, anchor)
    if (next > 1e-6) {
      this.camera.up.copy(vertical)
      this.camera.lookAt(anchor)
      this.camera.up.set(0, 1, 0).applyQuaternion(this.camera.quaternion)
    }
    this.camera.updateMatrixWorld()
  }

  private groundRange(anchor: THREE.Vector3, direction: THREE.Vector3, distance: number) {
    const radial = anchor.clone().sub(this.target)
    const b = radial.dot(direction)
    const c = Math.max(0, distance * distance - radial.lengthSq())
    const root = Math.sqrt(b * b + c)
    return b >= 0 ? c / Math.max(root + b, Number.MIN_VALUE) : root - b
  }

  private zoom(factor: number, point?: THREE.Vector2) {
    const fixedPivot = this.drag?.button === 2 && this.surfaceWeight === 1 ? this.drag.grab?.clone() : null
    if (fixedPivot) point = this.viewCenter()
    const offset = this.camera.position.clone().sub(this.target)
    const radius = this.body.radius
    const oldDistance = offset.length()
    const surfaceRadius = this.surfaceRadius(this.camera.position)
    const clearance = this.clearance()
    const distance = THREE.MathUtils.clamp(surfaceRadius + (oldDistance - surfaceRadius) * factor, surfaceRadius + clearance, this.maxDistance)
    // Blend in as the globe grows to fill the vertical field of view.
    const angularRadius = Math.asin(Math.min(1, radius / oldDistance))
    const weight = fixedPivot ? 1 : this.attachAllowed ? THREE.MathUtils.smootherstep(angularRadius / THREE.MathUtils.degToRad(this.camera.fov / 2), .75, 1) : 0
    const anchor = fixedPivot ?? (point && weight > 0 ? this.hit(point) : null)
    const radialPosition = this.target.clone().add(offset.setLength(distance))
    if (fixedPivot) {
      const direction = this.camera.position.clone().sub(fixedPivot).normalize()
      this.camera.position.copy(fixedPivot).addScaledVector(direction, this.groundRange(fixedPivot, direction, distance))
      this.camera.position.sub(this.target).setLength(distance).add(this.target)
    } else this.camera.position.copy(radialPosition)
    // At every altitude, change radius before rotating the whole frame to
    // follow the cursor. Translating along the cursor ray during approach
    // introduces a surface-relative tilt before ground controls take over.
    this.refreshClose(radius)
    this.refreshNavigation()
    this.camera.updateMatrixWorld()
    // Rotating position, orientation and up together retains both the pointed
    // location and the camera's direction relative to the local surface.
    const surfaceZoom = !fixedPivot
    // Use the acquired anchor's elevation while solving the rotation. A ray
    // into newly visible terrain can hit a different hill; steering toward
    // that hit repeatedly can send a grazing view away from its anchor.
    const after = anchor && point ? surfaceZoom ? this.hitAnchorSphere(point, anchor) : this.hit(point) : null
    if (anchor && after) {
      const correction = new THREE.Quaternion().setFromUnitVectors(after.sub(this.target).normalize(), anchor.clone().sub(this.target).normalize())
      this.transform(new THREE.Quaternion().slerp(correction, weight))
    }
    const height = Math.max(clearance, distance - surfaceRadius)
    this.keepHeight(height, fixedPivot ?? undefined)
    if (anchor && point && weight === 1 && !fixedPivot && this.groundRadius) {
      this.reconcileGrab(height, anchor, point, surfaceZoom)
    }
    if (this.drag) this.drag.grab = fixedPivot ?? this.hit(this.drag.button === 0 ? this.drag.point : this.viewCenter())
  }

  private reconcileGrab(height: number, anchor: THREE.Vector3, point: THREE.Vector2, anchorSphere = false) {
    for (let i = 0; i < 6; i++) {
      const hit = anchorSphere ? this.hitAnchorSphere(point, anchor) : this.hit(point)
      if (!hit) break
      const correction = new THREE.Quaternion().setFromUnitVectors(hit.sub(this.target).normalize(), anchor.clone().sub(this.target).normalize())
      this.transform(correction)
      this.keepHeight(height)
      if (correction.angleTo(new THREE.Quaternion()) < 1e-9) break
    }
  }

  private leftDrag(from: THREE.Vector2, to: THREE.Vector2, grab: THREE.Vector3 | null) {
    const height = this.height()
    const groundAnchor = grab?.clone()
    const rotation = this.orbitRotation(to.x - from.x, to.y - from.y)
    if (this.surfaceWeight > 0) {
      const hit = this.hit(to)
      // In the blend band use incremental hits so the unused part of a grab
      // does not accumulate and cause a jump on the next pointer movement.
      const anchor = this.surfaceWeight === 1 ? grab : this.hit(from)
      const surface = anchor && hit
        ? new THREE.Quaternion().setFromUnitVectors(hit.sub(this.target).normalize(), anchor.clone().sub(this.target).normalize())
        : new THREE.Quaternion()
      rotation.slerp(surface, this.surfaceWeight)
    }
    const saved = this.drag?.grab?.clone()
    this.transform(rotation)
    this.keepHeight(height)
    // Terrain-height changes alter the projected grab. Reconcile the ground
    // anchor and clearance together, rather than allowing a later safety push.
    if (groundAnchor && this.surfaceWeight === 1 && this.groundRadius) this.reconcileGrab(height, groundAnchor, to)
    if (saved) this.drag!.grab!.copy(saved)
    if (this.drag && this.surfaceWeight < 1) this.drag.grab = this.hit(to)
  }

  private lookInPlace(dx: number, dy: number) {
    const vertical = this.camera.position.clone().sub(this.target).normalize()
    const nadir = vertical.clone().negate()
    const forward = this.camera.getWorldDirection(new THREE.Vector3())
    const angle = Math.acos(THREE.MathUtils.clamp(forward.dot(nadir), -1, 1))
    const maxAngle = Math.max(angle, 85 * Math.PI / 180)
    const next = THREE.MathUtils.clamp(angle - dy * .004 * this.surfaceWeight, 0, maxAngle)
    const yaw = new THREE.Quaternion().setFromAxisAngle(vertical, -dx * .004 * this.surfaceWeight)
    const right = forward.clone().cross(vertical)
    if (right.lengthSq() < 1e-10) right.set(1, 0, 0).applyQuaternion(this.camera.quaternion)
    right.normalize().applyQuaternion(yaw)
    const pitch = new THREE.Quaternion().setFromAxisAngle(right, next - angle)
    const rotation = pitch.multiply(yaw)
    this.camera.quaternion.premultiply(rotation).normalize()
    if (next > 1e-6 && next < Math.PI - 1e-6) {
      const lookPoint = this.camera.position.clone().add(this.camera.getWorldDirection(new THREE.Vector3()))
      this.camera.up.copy(vertical)
      this.camera.lookAt(lookPoint)
    }
    this.camera.up.set(0, 1, 0).applyQuaternion(this.camera.quaternion)
    this.camera.updateMatrixWorld()
  }

  private rightDrag(dx: number, dy: number) {
    const anchor = this.drag?.grab
    const weight = this.surfaceWeight
    if (anchor) {
      this.transform(new THREE.Quaternion().slerp(this.orbitRotation(dx, dy), 1 - weight))
      if (weight > 0) this.look(dx, dy, anchor)
      return
    }
    if (weight > 0) {
      // When tilted to the horizon and zooming out, screen center can lift into
      // sky above the limb. Keep tilt/turn responsive around the local vertical
      // and reacquire a ground pivot as soon as the view tilts back down.
      this.transform(new THREE.Quaternion().slerp(this.orbitRotation(dx, dy), 1 - weight))
      this.lookInPlace(dx, dy)
      const hit = this.hit(this.viewCenter())
      if (hit && this.drag) this.drag.grab = hit
      return
    }
    this.transform(this.orbitRotation(dx, dy))
  }

  private touchGesture() {
    if (this.pointers.size !== 2) return null
    const [a, b] = [...this.pointers.values()]
    return { point: a.clone().add(b).multiplyScalar(.5), distance: a.distanceTo(b) }
  }

  private pointerDown = (event: PointerEvent) => {
    if (!this.enabled || (event.button !== 0 && event.button !== 2)) return
    event.preventDefault()
    if (this.drag && event.pointerType !== 'touch') return
    if (this.pointers.size >= 2) return
    this.onStart()
    this.zoomTarget = null
    const point = new THREE.Vector2(event.clientX, event.clientY)
    this.pointers.set(event.pointerId, point)
    this.element.setPointerCapture(event.pointerId)
    this.drag = { id: event.pointerId, button: event.button, point, grab: this.hit(event.button === 0 ? point : this.viewCenter()) }
    this.gesture = this.touchGesture()
    this.element.style.cursor = event.button === 0 ? 'grabbing' : 'move'
  }

  private pointerMove = (event: PointerEvent) => {
    if (!this.enabled || !this.pointers.has(event.pointerId)) return
    event.preventDefault()
    const point = new THREE.Vector2(event.clientX, event.clientY)
    this.pointers.set(event.pointerId, point)
    const gesture = this.touchGesture()
    if (gesture && this.gesture) {
      this.leftDrag(this.gesture.point, gesture.point, this.hit(this.gesture.point))
      if (gesture.distance > 0) this.zoom(this.gesture.distance / gesture.distance, gesture.point)
      this.gesture = gesture
    } else if (this.drag?.id === event.pointerId) {
      if (this.drag.button === 0) this.leftDrag(this.drag.point, point, this.drag.grab)
      else this.rightDrag(point.x - this.drag.point.x, point.y - this.drag.point.y)
      this.drag.point = point
    }
  }

  private pointerUp = (event: PointerEvent) => {
    if (!this.pointers.has(event.pointerId)) return
    event.preventDefault()
    this.pointers.delete(event.pointerId)
    if (this.element.hasPointerCapture(event.pointerId)) this.element.releasePointerCapture(event.pointerId)
    this.gesture = null
    const remaining = this.pointers.entries().next().value
    this.drag = remaining ? { id: remaining[0], button: 0, point: remaining[1], grab: this.hit(remaining[1]) } : null
    this.element.style.cursor = this.drag ? 'grabbing' : this.close ? 'grab' : this.previousCursor
  }

  private wheel = (event: WheelEvent) => {
    if (!this.enabled) return
    event.preventDefault()
    this.onStart()
    const pixels = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? this.element.clientHeight : 1)
    if (pixels === 0) return
    const direction = Math.sign(pixels)
    if (this.zoomTarget !== null && direction !== this.zoomDirection) this.zoomTarget = null
    this.zoomDirection = direction
    const currentHeight = this.zoomTarget ?? this.height()
    const radiusRatio = currentHeight / Math.max(this.body.radius, 1e-13)
    // Keep exact calibrated surface precision near a body, accelerate across
    // the empty-space gap around tiny spacecraft/small bodies, then taper back
    // down at interplanetary (AU) scales so framing trajectories stays controllable.
    const farDecades = Math.max(0, Math.log10(Math.max(1, radiusRatio / 4)))
    const rawBoost = 1 + Math.min(9.5, farDecades * 2.4)
    const auTaper = THREE.MathUtils.smoothstep(currentHeight, 0.02, 0.4)
    const boost = THREE.MathUtils.lerp(rawBoost, Math.min(rawBoost, 1.8), auTaper)
    const rate = 0.00064 * boost
    const maxStep = 0.7 * Math.min(3.5, boost)
    const factor = Math.exp(THREE.MathUtils.clamp(pixels * rate, -maxStep, maxStep))
    const clearance = this.clearance()
    this.zoomTarget = THREE.MathUtils.clamp(currentHeight * factor,
      clearance, Math.max(clearance, this.maxDistance - this.surfaceRadius(this.camera.position)))
    const point = new THREE.Vector2(event.clientX, event.clientY)
    // A wheel step starting over sky stays radial while it animates, even
    // if the expanding globe subsequently reaches the pointer.
    this.zoomPoint = this.hit(point) ? point : undefined
  }
  private contextMenu = (event: Event) => event.preventDefault()

  private cancelDrag() {
    this.drag = null
    this.gesture = null
    const ids = [...this.pointers.keys()]
    this.pointers.clear()
    for (const id of ids) if (this.element.hasPointerCapture(id)) this.element.releasePointerCapture(id)
  }

  dispose() {
    this.zoomTarget = null
    this.cancelDrag()
    this.element.style.cursor = this.previousCursor
    this.element.style.touchAction = this.previousTouchAction
    this.element.removeEventListener('pointerdown', this.pointerDown)
    this.element.removeEventListener('pointermove', this.pointerMove)
    this.element.removeEventListener('pointerup', this.pointerUp)
    this.element.removeEventListener('pointercancel', this.pointerUp)
    this.element.removeEventListener('lostpointercapture', this.pointerUp)
    this.element.removeEventListener('wheel', this.wheel)
    this.element.removeEventListener('contextmenu', this.contextMenu)
  }
}

export function createCameraOrbit(camera: THREE.PerspectiveCamera, element: HTMLElement, target: THREE.Vector3, minDistance: number, onStart: () => void, hitGround?: (ray: THREE.Ray) => THREE.Vector3 | null, groundRadius?: (position: THREE.Vector3) => number | undefined) {
  return new BodyCameraControls(camera, element, target, minDistance, onStart, hitGround, groundRadius)
}
