import assert from 'node:assert/strict'
import { test } from 'node:test'
import * as THREE from 'three'
import { AU_KM } from '../src/giantPlanetProfiles.ts'
import { GiantPlanetRenderer } from '../src/GiantPlanetRenderer.ts'
import { auroraBodies, AuroraRenderer, auroraProfiles, isAuroraBody } from '../src/AuroraRenderer.ts'
import { fitSmallBodyShadow } from '../src/terrainShadows.ts'
import { BeltDustRenderer } from '../src/BeltDustRenderer.ts'
import { RING_PARTICLE_STYLES, RingParticlesRenderer } from '../src/RingParticlesRenderer.ts'

test('giant planets include signature atmospheric storm and polar structures in their shaders', () => {
  const checks = {
    jupiter: ['grsCollar', 'baFill', 'junoSlate', 'festoon'],
    saturn: ['hexR', 'hexJet', 'spEye'],
    uranus: ['hoodTint', 'collar'],
    neptune: ['vGDS', 'vComp', 'vD2', 'collarS'],
  }
  for (const [id, tokens] of Object.entries(checks)) {
    const body = new THREE.Mesh(new THREE.SphereGeometry(1), new THREE.MeshBasicMaterial())
    const giant = new GiantPlanetRenderer(id, body)
    const frag = giant.proxy.material.fragmentShader
    for (const token of tokens) {
      assert.ok(frag.includes(token), `Expected ${id} cloud shader to include ${token}`)
    }
    giant.dispose()
    body.geometry.dispose()
    body.material.dispose()
  }
})

test('AuroraRenderer builds volumetric magnetic-pole aurorae on Earth, Jupiter, and Saturn with distance culling', () => {
  assert.deepEqual([...auroraBodies], ['earth', 'jupiter', 'saturn'])
  assert.equal(isAuroraBody('earth'), true)
  assert.equal(isAuroraBody('jupiter'), true)
  assert.equal(isAuroraBody('saturn'), true)
  assert.equal(isAuroraBody('mars'), false)

  for (const id of auroraBodies) {
    const p = auroraProfiles[id]
    const rAu = p.equatorialKm / AU_KM
    const body = new THREE.Mesh(new THREE.SphereGeometry(rAu), new THREE.MeshBasicMaterial())
    const aurora = new AuroraRenderer(id, body)
    assert.ok(!aurora.mesh.material.fragmentShader.includes('sampler2D'), `${id} aurora must not allocate extra samplers`)

    const cam = new THREE.PerspectiveCamera(48, 1, rAu * 0.01, 100)
    const sun = new THREE.Vector3(5, 0, 0)

    cam.position.set(0, 0, rAu * 5)
    aurora.update(sun, cam, 10.0)
    assert.equal(aurora.active, true)
    assert.equal(aurora.mesh.material.side, THREE.FrontSide)
    assert.equal(aurora.mesh.material.depthTest, true)

    cam.position.set(rAu * 1.005, 0, 0)
    aurora.update(sun, cam, 10.5)
    assert.equal(aurora.active, true)
    assert.equal(aurora.mesh.material.side, THREE.BackSide)

    cam.position.set(0, 0, rAu * 120)
    aurora.update(sun, cam, 11.0)
    assert.equal(aurora.active, false)

    aurora.dispose()
    assert.equal(aurora.mesh.parent, null)
    body.geometry.dispose()
    body.material.dispose()
  }
})

test('fitSmallBodyShadow scales tight orthographic frustums cleanly from 75 m asteroids to 256 km bodies', () => {
  const light = new THREE.DirectionalLight(0xffffff, 3)
  const center = new THREE.Vector3(0, 0, 0)
  const sun = new THREE.Vector3(1, 0.3, -0.4).normalize()
  for (const radiusKm of [0.075, 0.25, 1.65, 11.1, 136.0, 256.0]) {
    const rAu = radiusKm / AU_KM
    const res = fitSmallBodyShadow(light, center, rAu, sun)
    assert.ok(res.half > rAu && res.half < rAu * 1.5)
    assert.ok(res.near > 0 && res.far > res.near + rAu * 2)
    assert.ok(light.shadow.normalBias > 0 && light.shadow.normalBias < rAu * 0.05)
    assert.ok(Math.abs(light.position.length() - rAu * 1.55) < rAu * 1e-5)
  }
})

test('BeltDustRenderer builds Main Belt, live Jupiter Trojans, and Kuiper Belt and fades during close planetary visits', () => {
  const belts = new BeltDustRenderer()
  assert.equal(belts.stats.totalCount, belts.stats.mainBeltCount + belts.stats.trojanCount + belts.stats.kuiperCount)
  assert.ok(belts.stats.totalCount >= 10000)

  const posAttr = belts.points.geometry.getAttribute('position')
  const metaAttr = belts.points.geometry.getAttribute('aMeta')
  let mainMin = Infinity, mainMax = 0, kuiperMin = Infinity, kuiperMax = 0
  for (let i = 0; i < posAttr.count; i++) {
    const r = posAttr.getX(i)
    const pop = metaAttr.getY(i)
    if (pop === 0) { mainMin = Math.min(mainMin, r); mainMax = Math.max(mainMax, r) }
    if (pop === 2) { kuiperMin = Math.min(kuiperMin, r); kuiperMax = Math.max(kuiperMax, r) }
  }
  assert.ok(mainMin >= 2.0 && mainMax <= 3.5, `Main belt bounds [${mainMin}, ${mainMax}] AU out of range`)
  assert.ok(kuiperMin >= 30.0 && kuiperMax <= 50.0, `Kuiper belt bounds [${kuiperMin}, ${kuiperMax}] AU out of range`)

  const date = new Date('2026-11-15T12:00:00Z')
  // Visible in Solar System overview
  belts.update(date, new THREE.Vector3(), 12.0, true, 1)
  assert.equal(belts.points.visible, true)

  // Automatically hidden when zoomed close to a planet
  belts.update(date, new THREE.Vector3(1, 0, 0), 0.02, false, 1)
  assert.equal(belts.points.visible, false)

  // Respects user toggle
  belts.setEnabled(false)
  belts.update(date, new THREE.Vector3(), 12.0, true, 1)
  assert.equal(belts.points.visible, false)

  belts.dispose()
})

test('RingParticlesRenderer activates inside planetary rings, respects Cassini gap and planet shadow, and uses zero samplers', () => {
  const rp = new RingParticlesRenderer()
  assert.ok(rp.count >= 900)
  assert.ok(!rp.mesh.material.fragmentShader.includes('sampler2D'), 'Ring particles must not allocate extra samplers')
  // Guard against GLSL reserved keywords like `active`, `input`, `output`, `filter`
  for (const kw of ['active', 'input', 'output', 'filter', 'common', 'partition', 'half', 'fixed']) {
    const re = new RegExp(`\\b(float|int|bool|vec[234])\\s+${kw}\\b`)
    assert.ok(!re.test(rp.mesh.material.vertexShader), `Vertex shader must not use GLSL reserved keyword "${kw}"`)
    assert.ok(!re.test(rp.mesh.material.fragmentShader), `Fragment shader must not use GLSL reserved keyword "${kw}"`)
  }

  const saturn = new THREE.Mesh(new THREE.SphereGeometry(60268 / AU_KM), new THREE.MeshBasicMaterial())
  const uranus = new THREE.Mesh(new THREE.SphereGeometry(25559 / AU_KM), new THREE.MeshBasicMaterial())
  const neptune = new THREE.Mesh(new THREE.SphereGeometry(24764 / AU_KM), new THREE.MeshBasicMaterial())
  const jupiter = new THREE.Mesh(new THREE.SphereGeometry(71492 / AU_KM), new THREE.MeshBasicMaterial())
  saturn.position.set(0, 0, 0)
  uranus.position.set(10, 0, 0)
  neptune.position.set(20, 0, 0)
  jupiter.position.set(-5, 0, 0)
  const bodies = new Map([
    ['saturn', saturn],
    ['uranus', uranus],
    ['neptune', neptune],
    ['jupiter', jupiter],
  ])

  const cam = new THREE.PerspectiveCamera(48, 1, 1e-6, 200)
  const sun = new THREE.Vector3(10, 0, 0)

  // Inside Saturn's dense B ring (sunlit side): active, tight recommendedNearAu
  cam.position.set(105000 / AU_KM, 0.01 / AU_KM, 0)
  cam.lookAt(saturn.position)
  rp.update(cam, sun, bodies, 12.5)
  assert.equal(rp.active, true)
  assert.equal(rp.currentPlanet, 'saturn')
  assert.ok(rp.recommendedNearAu !== null && rp.recommendedNearAu * AU_KM < 0.01)
  assert.ok(rp.mesh.material.uniforms.uLit.value > 0.9)

  // Grazing/skimming Saturn's outer ring from ~2,500 km altitude looking toward Saturn:
  // Tier 1 shifts forward across the visible ring sheet so boulders fill the view
  cam.position.set(142000 / AU_KM, 2500 / AU_KM, 0)
  cam.lookAt(saturn.position)
  rp.update(cam, sun, bodies, 12.8)
  assert.equal(rp.active, true)
  assert.equal(rp.currentPlanet, 'saturn')
  assert.ok(rp.mesh.material.uniforms.uShift1XZ.value.x < -5000, 'Tier 1 wrap window must shift forward toward Saturn')

  // Inside Saturn's planet shadow (night side of B ring): darkened
  cam.position.set(-105000 / AU_KM, 0.01 / AU_KM, 0)
  cam.lookAt(saturn.position)
  rp.update(cam, sun, bodies, 13.0)
  assert.equal(rp.active, true)
  assert.ok(rp.mesh.material.uniforms.uLit.value < 0.1)

  // Deep inside Saturn's Cassini Division at close range (empty 4,800 km gap): culled
  cam.position.set(119500 / AU_KM, 0.01 / AU_KM, 0)
  cam.lookAt(saturn.position)
  rp.update(cam, sun, bodies, 13.5)
  assert.equal(rp.active, false)
  assert.equal(rp.recommendedNearAu, null)

  // Far above Saturn's ring plane: culled (zero GPU cost)
  cam.position.set(105000 / AU_KM, (RING_PARTICLE_STYLES.saturn.activateAltKm + 500) / AU_KM, 0)
  cam.lookAt(saturn.position)
  rp.update(cam, sun, bodies, 14.0)
  assert.equal(rp.active, false)

  // Inside Uranus's epsilon ring: active
  cam.position.set(10 + 51149 / AU_KM, 2 / AU_KM, 0)
  cam.lookAt(uranus.position)
  rp.update(cam, sun, bodies, 14.5)
  assert.equal(rp.active, true)
  assert.equal(rp.currentPlanet, 'uranus')

  // Inside Neptune's Adams ring arc (theta ~ 0.56 rad): active
  const rNep = 62932 / AU_KM
  cam.position.set(20 + rNep * Math.cos(0.56), 2 / AU_KM, rNep * Math.sin(0.56))
  cam.lookAt(neptune.position)
  rp.update(cam, sun, bodies, 15.0)
  assert.equal(rp.active, true)
  assert.equal(rp.currentPlanet, 'neptune')

  rp.dispose()
  for (const m of bodies.values()) { m.geometry.dispose(); m.material.dispose() }
})
