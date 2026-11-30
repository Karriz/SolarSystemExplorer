import assert from 'node:assert/strict'
import { chromium } from 'playwright'

const url = process.env.VECTOR_PREVIEW_URL || 'http://127.0.0.1:5175'
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] })
const errors = []

try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 780 } })
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {
    if (message.type() === 'error' && /THREE|shader|WebGLProgram/.test(message.text())) errors.push(message.text())
  })
  await page.route('**/src/ExplorerScene.ts*', async route => {
    const response = await route.fetch()
    await route.fulfill({ response, body: (await response.text()).replace('pilotMetrics() {', 'pilotMetrics() { window.__stage0Scene=this;') })
  })
  const requests = []
  page.on('request', req => requests.push(req.url()))

  await page.goto(`${url}/?terrainPilot=1`, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => window.terrainPilot)
  await page.waitForTimeout(800)

  // 1. Zero eager terrain or hillshade requests on startup.
  const startupTerrain = requests.filter(u => /\/terrain\/|\/hillshade\//.test(u))
  assert.equal(startupTerrain.length, 0, `expected 0 startup terrain/hillshade requests, got ${startupTerrain.join(', ')}`)

  // 2. Sidebar grouping: expand & collapse Jupiter's moons (closed by default), and verify Moons orbit switch toggles cleanly.
  assert.equal(await page.locator('.body-row').filter({ hasText: 'Europa' }).count(), 0)
  await page.getByRole('button', { name: /Show Jupiter moons/i }).click()
  assert.equal(await page.locator('.body-row').filter({ hasText: 'Europa' }).count(), 1)
  await page.getByRole('button', { name: /Hide Jupiter moons/i }).click()
  assert.equal(await page.locator('.body-row').filter({ hasText: 'Europa' }).count(), 0)

  await page.getByRole('button', { name: /Layers/i }).click()
  const moonsSwitch = page.getByRole('switch', { name: 'Moons' })
  await moonsSwitch.click()
  assert.equal(await page.evaluate(() => [...__stage0Scene.satelliteOrbits.values()].every(o => !o.visible)), true)
  await moonsSwitch.click()
  assert.equal(await page.evaluate(() => [...__stage0Scene.satelliteOrbits.values()].every(o => o.visible)), true)
  await page.keyboard.press('Escape')

  // 3. Visit 5 solid worlds to verify single shared catalog fetch, bounded VRAM LRU (<= 4), and clean reload on revisit.
  const visit = async (body, lat, lon) => {
    await page.evaluate(({ body, lat, lon }) => {
      terrainPilot.metrics()
      terrainPilot.location(body, lat, lon, 300000)
    }, { body, lat, lon })
    await page.waitForFunction(body => {
      const m = terrainPilot.metrics()
      return m.global[body]?.ready && m.surfaces[body]?.color !== 'loading'
    }, body, { timeout: 60000 })
    await page.waitForTimeout(300)
  }

  for (const [body, lat, lon] of [
    ['moon', 26, 3],
    ['mars', -12, -70],
    ['io', 0, 0],
    ['europa', 0, 0],
    ['enceladus', 0, 0],
  ]) {
    await visit(body, lat, lon)
  }

  const metricsAfter5 = await page.evaluate(() => terrainPilot.metrics())
  const terrainCatalogFetches = requests.filter(u => u.endsWith('/terrain/catalog.json')).length
  const hillshadeCatalogFetches = requests.filter(u => u.endsWith('/hillshade/catalog.json')).length
  assert.equal(terrainCatalogFetches, 1, `expected 1 terrain/catalog.json fetch, got ${terrainCatalogFetches}`)
  assert.ok(hillshadeCatalogFetches <= 1, `expected <= 1 hillshade/catalog.json fetch, got ${hillshadeCatalogFetches}`)
  assert.ok(metricsAfter5.residentSolidSurfaces.length <= 4, `expected <= 4 resident solid surfaces, got ${metricsAfter5.residentSolidSurfaces.join(', ')}`)
  assert.equal(metricsAfter5.surfaces.moon.resident, false, 'oldest visited body (moon) should have been evicted by LRU')

  // Revisit evicted Moon and confirm seamless reload.
  await visit('moon', 26, 3)
  const metricsRevisit = await page.evaluate(() => terrainPilot.metrics())
  assert.equal(metricsRevisit.surfaces.moon.resident, true)
  assert.equal(metricsRevisit.surfaces.moon.color, 'compact')
  assert.ok(metricsRevisit.residentSolidSurfaces.length <= 4)

  assert.equal(errors.length, 0, `browser errors: ${errors.join('; ')}`)
  console.log('Stage 0 browser check passed:', {
    startupTerrainRequests: startupTerrain.length,
    terrainCatalogFetches,
    hillshadeCatalogFetches,
    residentAfter5: metricsAfter5.residentSolidSurfaces,
    residentAfterRevisit: metricsRevisit.residentSolidSurfaces,
    programs: metricsRevisit.renderer.programs,
    textures: metricsRevisit.renderer.textures,
  })
} finally {
  await browser.close()
}
