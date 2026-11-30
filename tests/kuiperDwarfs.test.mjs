import assert from 'node:assert/strict'
import test from 'node:test'
import * as THREE from 'three'
import {
  applyKuiperEllipsoid,
  createKuiperDwarfMaterial,
  createKuiperDwarfRing,
  isKuiperDwarf,
  kuiperDwarfMaxRadiusAu,
  kuiperDwarfProfiles,
  kuiperDwarfSurfaceRadiusAu,
} from '../src/kuiperDwarfMaterial.ts'

const ALL_KUIPER_DWARFS = ['eris', 'haumea', 'makemake', 'gonggong', 'quaoar', 'orcus', 'sedna']
const AU_KM = 149_597_870.7

test('all 7 Kuiper Belt dwarf planets share one shader cache key and have valid procedural materials', () => {
  for (const id of ALL_KUIPER_DWARFS) {
    assert.equal(isKuiperDwarf(id), true)
    const mat = createKuiperDwarfMaterial(id)
    assert.equal(mat.customProgramCacheKey(), 'kuiper-dwarf-v1')
    assert.ok(kuiperDwarfProfiles[id].surfaceNote.length > 0)
    mat.dispose()
  }
  assert.equal(isKuiperDwarf('pluto'), false)
  assert.equal(isKuiperDwarf('ceres'), false)
})

test('Haumea triaxial ellipsoid deformation and surface radius match its semi-axes', () => {
  const geo = new THREE.SphereGeometry(1, 16, 12)
  const axes = kuiperDwarfProfiles.haumea.axesKm
  applyKuiperEllipsoid(geo, axes)
  const rx = kuiperDwarfSurfaceRadiusAu('haumea', new THREE.Vector3(1, 0, 0))
  const ry = kuiperDwarfSurfaceRadiusAu('haumea', new THREE.Vector3(0, 1, 0))
  const rz = kuiperDwarfSurfaceRadiusAu('haumea', new THREE.Vector3(0, 0, 1))
  assert.ok(Math.abs(rx - axes[0] / AU_KM) < 1e-12)
  assert.ok(Math.abs(ry - axes[1] / AU_KM) < 1e-12)
  assert.ok(Math.abs(rz - axes[2] / AU_KM) < 1e-12)
  assert.equal(kuiperDwarfMaxRadiusAu('haumea'), Math.max(...axes) / AU_KM)
  assert.equal(kuiperDwarfMaxRadiusAu('eris'), null)
  geo.dispose()
})

test('Haumea and Quaoar build lightweight equatorial rings with valid radii', () => {
  for (const id of ['haumea', 'quaoar']) {
    const ringSpec = kuiperDwarfProfiles[id].ring
    assert.ok(ringSpec.outerRadiusKm > ringSpec.innerRadiusKm)
    const mesh = createKuiperDwarfRing(ringSpec)
    assert.ok(mesh.geometry.attributes.position.count > 0)
    mesh.geometry.dispose()
    mesh.material.dispose()
  }
})
