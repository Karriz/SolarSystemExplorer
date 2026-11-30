import assert from 'node:assert/strict'
import test from 'node:test'
import { isPointOccluded, MarkerDeclutterer } from '../src/markerDeclutter.ts'

test('culls tightly clustered lower-priority icons while preserving selected and pinned', () => {
  const declutterer = new MarkerDeclutterer()
  const out = declutterer.declutter(
    [
      { id: 'sun', x: 400, y: 300, visible: true, label: 'Sun', kind: 'star', priority: 1000 },
      { id: 'mercury', x: 404, y: 302, visible: true, label: 'Mercury', kind: 'planet', priority: 908 },
      { id: 'pinned-comet', x: 405, y: 301, visible: true, label: 'Halley', kind: 'small-body', priority: 380, pinned: true },
      { id: 'selected-site', x: 403, y: 301, visible: true, label: 'Apollo 11', kind: 'surface-mission', priority: 445, selected: true },
    ],
    1200,
    800,
  )

  const byId = new Map(out.map(m => [m.id, m]))
  assert.equal(byId.get('sun')?.visible, true)
  assert.equal(byId.get('mercury')?.visible, false)
  assert.equal(byId.get('pinned-comet')?.visible, true)
  assert.equal(byId.get('selected-site')?.visible, true)
})

test('places nearby planet labels on opposite sides instead of overlapping', () => {
  const declutterer = new MarkerDeclutterer()
  const out = declutterer.declutter(
    [
      { id: 'earth', x: 500, y: 400, visible: true, label: 'Earth', kind: 'planet', priority: 920 },
      { id: 'venus', x: 475, y: 400, visible: true, label: 'Venus', kind: 'planet', priority: 910 },
    ],
    1200,
    800,
  )

  const earth = out.find(m => m.id === 'earth')
  const venus = out.find(m => m.id === 'venus')
  assert.equal(earth?.visible, true)
  assert.equal(earth?.showLabel, true)
  assert.equal(earth?.placement, 'right')

  assert.equal(venus?.visible, true)
  assert.equal(venus?.showLabel, true)
  assert.notEqual(venus?.placement, 'right')
})

test('suppresses crowded labels to dot-only when all 4 placements are blocked', () => {
  const declutterer = new MarkerDeclutterer()
  // Surround a lower-priority site on all 4 sides with higher-priority labels
  const out = declutterer.declutter(
    [
      { id: 'p-right', x: 525, y: 400, visible: true, label: 'Right Planet', kind: 'planet', priority: 920 },
      { id: 'p-left', x: 420, y: 400, visible: true, label: 'Left Planet', kind: 'planet', priority: 915 },
      { id: 'p-top', x: 480, y: 376, visible: true, label: 'Top Planet', kind: 'planet', priority: 910 },
      { id: 'p-bottom', x: 480, y: 424, visible: true, label: 'Bottom Planet', kind: 'planet', priority: 905 },
      { id: 'crowded', x: 500, y: 400, visible: true, label: 'Long Launch Site Name (5)', kind: 'launch-site', priority: 460 },
    ],
    1200,
    800,
  )

  const crowded = out.find(m => m.id === 'crowded')
  assert.equal(crowded?.visible, true)
  assert.equal(crowded?.showPoint, true)
  assert.equal(crowded?.showLabel, false)
})

test('floats rim label without center dot for medium-large globes and hides huge non-selected globes', () => {
  const declutterer = new MarkerDeclutterer()
  const out = declutterer.declutter(
    [
      { id: 'jupiter', x: 400, y: 400, visible: true, label: 'Jupiter', kind: 'planet', priority: 915, projectedRadiusPx: 42 },
      { id: 'earth', x: 800, y: 400, visible: true, label: 'Earth', kind: 'planet', priority: 920, projectedRadiusPx: 220 },
    ],
    1200,
    800,
  )

  const jupiter = out.find(m => m.id === 'jupiter')
  assert.equal(jupiter?.visible, true)
  assert.equal(jupiter?.showPoint, false)
  assert.equal(jupiter?.showLabel, true)
  assert.equal(jupiter?.y, 400 - 42 - 8)

  const earth = out.find(m => m.id === 'earth')
  assert.equal(earth?.visible, false)
})

test('hysteresis keeps previous label placement stable across small camera moves', () => {
  const declutterer = new MarkerDeclutterer()
  const frame1 = declutterer.declutter(
    [
      { id: 'earth', x: 500, y: 400, visible: true, label: 'Earth', kind: 'planet', priority: 920 },
      { id: 'venus', x: 475, y: 400, visible: true, label: 'Venus', kind: 'planet', priority: 910 },
    ],
    1200,
    800,
  )
  const venusPlacement1 = frame1.find(m => m.id === 'venus')?.placement
  assert.equal(venusPlacement1, 'left')

  // Move Venus slightly; even if right were now marginally open, hysteresis keeps 'left'
  const frame2 = declutterer.declutter(
    [
      { id: 'earth', x: 500, y: 400, visible: true, label: 'Earth', kind: 'planet', priority: 920 },
      { id: 'venus', x: 470, y: 400, visible: true, label: 'Venus', kind: 'planet', priority: 910 },
    ],
    1200,
    800,
  )
  assert.equal(frame2.find(m => m.id === 'venus')?.placement, 'left')
})

test('isPointOccluded hides markers behind a foreground planet and keeps unobstructed ones visible', () => {
  const cam = { x: 0, y: 0, z: 3 }
  const earth = { id: 'earth', x: 0, y: 0, z: 0, radius: 1 }

  // Mars directly behind Earth
  assert.equal(isPointOccluded(cam, { x: 0, y: 0, z: -100 }, [earth], 'mars'), true)
  // Mars behind Earth's limb
  assert.equal(isPointOccluded(cam, { x: 20, y: 0, z: -100 }, [earth], 'mars'), true)
  // Mars clear of Earth's silhouette
  assert.equal(isPointOccluded(cam, { x: 50, y: 0, z: -100 }, [earth], 'mars'), false)
  // Satellite in front of Earth
  assert.equal(isPointOccluded(cam, { x: 0, y: 0, z: 1.5 }, [earth], 'iss'), false)
  // Earth does not occlude itself
  assert.equal(isPointOccluded(cam, { x: 0, y: 0, z: 0 }, [earth], 'earth'), false)
  // Target behind camera relative to Earth (looking away from Earth)
  assert.equal(isPointOccluded(cam, { x: 0, y: 0, z: 10 }, [earth], 'venus'), false)
})
