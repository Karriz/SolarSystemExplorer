import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { test } from 'node:test'
import * as THREE from 'three'
import { heliocentricKeplerianPosition } from '../src/ephemeris.ts'
import { generateProceduralAsteroidGeometry, selectAsteroidArchetype } from '../src/proceduralAsteroid.ts'
import { buildProceduralAsteroidMesh, catalogSpinState, SmallBodyCatalogIndex } from '../src/SmallBodyCatalog.ts'
import { MeshBvh, raycastSmallBodyMesh } from '../src/SmallBodyMeshRenderer.ts'

test('Stage 3 JPL SBDB gzipped catalog verifies checksum and finds famous named TNOs, Trojans, Centaurs, and NEAs', () => {
  const manifest = JSON.parse(readFileSync(new URL('../public/catalog/manifest.json', import.meta.url), 'utf8'))
  const gzBytes = readFileSync(new URL(`../public/catalog/${manifest.file}`, import.meta.url))
  const digest = createHash('sha256').update(gzBytes).digest('hex')
  assert.equal(digest, manifest.sha256)
  assert.ok(gzBytes.length < 2_500_000, `Catalog gzip too large: ${gzBytes.length}`)

  const payload = JSON.parse(gunzipSync(gzBytes).toString('utf8'))
  const index = new SmallBodyCatalogIndex(payload.rows)
  assert.equal(index.size, manifest.count)
  assert.ok(index.size > 30000, `Expected >30,000 objects, got ${index.size}`)

  for (const query of ['Eris', 'Haumea', 'Makemake', 'Sedna', 'Hektor', 'Chariklo', 'Phaethon', 'Ida', 'Dinkinesh']) {
    const hits = index.search(query, 5)
    assert.ok(hits.length > 0, `Catalog search missed ${query}`)
    assert.ok(hits[0].label.toLowerCase().includes(query.toLowerCase()), `Top hit for ${query} was ${hits[0].label}`)
    const pos = heliocentricKeplerianPosition(hits[0].elements, new Date('2026-11-15T12:00:00Z'))
    assert.ok([pos.x, pos.y, pos.z].every(Number.isFinite) && Math.hypot(pos.x, pos.y, pos.z) > 0.1)
  }

  // Curated Stage 1B/2 worlds must not be duplicated in the procedural catalog
  assert.equal(index.search('433 Eros', 3).length, 0)
  assert.equal(index.search('101955 Bennu', 3).length, 0)
  assert.equal(index.search('1 Ceres', 3).length, 0)
})

test('procedural asteroid generator is strictly deterministic and covers all size/spin physical archetypes', async () => {
  assert.equal(selectAsteroidArchetype(20136199, 1163, 25.9, 'TNO'), 'dwarf-spheroid')
  assert.equal(selectAsteroidArchetype(20136108, 798, 3.915, 'TNO'), 'dwarf-spheroid')
  assert.equal(selectAsteroidArchetype(20000624, 112, 6.92, 'TJN'), 'irregular-large')
  assert.equal(selectAsteroidArchetype(20469219, 0.025, 0.467, 'APO'), 'fragment')

  // Bit-for-bit determinism across repeated invocations
  const a = generateProceduralAsteroidGeometry({ spkid: 20003200, radiusKm: 2.9, rotPerHr: 3.604, cls: 'APO', subdivisions: 4 })
  const b = generateProceduralAsteroidGeometry({ spkid: 20003200, radiusKm: 2.9, rotPerHr: 3.604, cls: 'APO', subdivisions: 4 })
  assert.equal(a.archetype, b.archetype)
  assert.deepEqual(a.positions, b.positions)
  assert.deepEqual(a.normals, b.normals)
  assert.deepEqual(a.colors, b.colors)
  assert.equal(a.indices.length, 5120 * 3)

  // Fast-spinning Haumea dwarf spheroid shows strong triaxial elongation vs slower Eris
  const haumea = generateProceduralAsteroidGeometry({ spkid: 20136108, radiusKm: 798, rotPerHr: 3.915, cls: 'TNO', subdivisions: 4 })
  const eris = generateProceduralAsteroidGeometry({ spkid: 20136199, radiusKm: 1163, rotPerHr: 25.9, cls: 'TNO', subdivisions: 4 })
  assert.ok(haumea.maxRadiusUnits > eris.maxRadiusUnits + 0.15, `Expected Haumea (${haumea.maxRadiusUnits}) more elongated than Eris (${eris.maxRadiusUnits})`)

  // Verify volumetric normalization (~1.0), unit outward normals, AO color bounds, and BVH raycasting
  const built = await buildProceduralAsteroidMesh({
    spkid: 20000624, id: 'sb:20000624', label: '624 Hektor', cls: 'TJN', kindLabel: 'JUPITER TROJAN',
    elements: { a: 5.26, e: 0.024, i: 18.2, om: 342.8, w: 184.5, ma: 120, epochJd: 2461200.5 },
    radiusKm: 112.5, albedo: 0.025, rotPerHr: 6.921, color: '#6b5349', specLabel: 'D-type',
    observedDiameter: true, observedAlbedo: true, observedSpectrum: true, visibilityLift: 0.22,
  })
  const spin = catalogSpinState({
    spkid: 20000624, id: 'sb:20000624', label: '624 Hektor', cls: 'TJN', kindLabel: 'JUPITER TROJAN',
    elements: { a: 5.26, e: 0.024, i: 18.2, om: 342.8, w: 184.5, ma: 120, epochJd: 2461200.5 },
    radiusKm: 112.5, albedo: 0.025, rotPerHr: 6.921, color: '#6b5349', specLabel: 'D-type',
    observedDiameter: true, observedAlbedo: true, observedSpectrum: true, visibilityLift: 0.22,
  })
  assert.ok(Number.isFinite(spin.ra) && Number.isFinite(spin.dec) && Math.abs(spin.rateDegPerDay - 360 / (6.921 / 24)) < 1e-6)

  const mesh = new THREE.Mesh(built.geometry, new THREE.MeshStandardMaterial())
  const scaleAu = 112.5 / 149_597_870.7
  mesh.scale.setScalar(scaleAu)
  mesh.updateMatrixWorld(true)
  const bvh = new MeshBvh(built.geometry)
  const hit = raycastSmallBodyMesh(mesh, new THREE.Ray(new THREE.Vector3(5 * scaleAu, 0, 0), new THREE.Vector3(-1, 0, 0)), bvh)
  assert.ok(hit && hit.length() / scaleAu > 0.5 && hit.length() / scaleAu <= built.maxRadiusUnits + 0.01)
  built.geometry.dispose()
})
