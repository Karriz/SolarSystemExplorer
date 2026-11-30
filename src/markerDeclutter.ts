export type LabelPlacement = 'right' | 'left' | 'top' | 'bottom'

export type Vec3Like = { x: number; y: number; z: number }

export type OccludingSphere = {
  id: string
  x: number
  y: number
  z: number
  radius: number
}

/**
 * Returns true if the line of sight from `cam` to `target` intersects any
 * occluding sphere (other than `ignoreId`) strictly before reaching `target`.
 */
export function isPointOccluded(
  cam: Vec3Like,
  target: Vec3Like,
  occluders: readonly OccludingSphere[],
  ignoreId?: string,
): boolean {
  const dx = target.x - cam.x
  const dy = target.y - cam.y
  const dz = target.z - cam.z
  const distSq = dx * dx + dy * dy + dz * dz
  if (distSq <= 1e-24) return false
  const dist = Math.sqrt(distSq)
  const invDist = 1 / dist
  const rx = dx * invDist
  const ry = dy * invDist
  const rz = dz * invDist

  for (let i = 0; i < occluders.length; i++) {
    const occ = occluders[i]
    if (ignoreId !== undefined && occ.id === ignoreId) continue
    const ocx = occ.x - cam.x
    const ocy = occ.y - cam.y
    const ocz = occ.z - cam.z
    const t = ocx * rx + ocy * ry + ocz * rz
    if (t <= 0) continue
    const ocLenSq = ocx * ocx + ocy * ocy + ocz * ocz
    const rSq = occ.radius * occ.radius
    if (ocLenSq <= rSq) continue
    const perpSq = ocLenSq - t * t
    if (perpSq >= rSq) continue
    const tHit = t - Math.sqrt(rSq - perpSq)
    if (tHit > 0 && tHit < dist) return true
  }
  return false
}

export type MarkerKind =
  | 'star'
  | 'planet'
  | 'dwarf-planet'
  | 'moon'
  | 'small-body'
  | 'probe'
  | 'satellite'
  | 'surface-mission'
  | 'launch-site'
  | 'ground-station'
  | 'surface-feature'

export type DeclutterInput = {
  id: string
  x: number
  y: number
  visible: boolean
  label: string
  kind: MarkerKind
  priority: number
  selected?: boolean
  pinned?: boolean
  /** Projected 3D body disc radius in CSS pixels (0 for point-like objects). */
  projectedRadiusPx?: number
}

export type DeclutterOutput = {
  id: string
  x: number
  y: number
  visible: boolean
  showPoint: boolean
  showLabel: boolean
  placement: LabelPlacement
}

type Rect = {
  left: number
  top: number
  right: number
  bottom: number
}

type PrevMarkerState = {
  visible: boolean
  showLabel: boolean
  placement: LabelPlacement
}

const DEFAULT_PLACEMENTS: readonly LabelPlacement[] = ['right', 'left', 'top', 'bottom']

/** Minimum screen-space separation (px) between marker icons before lower-priority icons are culled. */
function minIconSeparation(kind: MarkerKind): number {
  switch (kind) {
    case 'star':
    case 'planet':
      return 10
    case 'dwarf-planet':
      return 14
    case 'moon':
      return 14
    case 'probe':
    case 'satellite':
    case 'small-body':
      return 16
    case 'surface-mission':
    case 'launch-site':
    case 'ground-station':
      return 18
    case 'surface-feature':
      return 26
  }
}

function estimateLabelSize(label: string, kind: MarkerKind, selected: boolean): { w: number; h: number } {
  const fontSize = selected ? 12 : kind === 'star' || kind === 'planet' ? 11 : 10.5
  const w = Math.ceil(label.length * (fontSize * 0.62) + 12)
  const h = selected ? 20 : 18
  return { w, h }
}

function labelRectFor(x: number, y: number, w: number, h: number, placement: LabelPlacement, gap: number): Rect {
  switch (placement) {
    case 'right':
      return { left: x + gap, top: y - h * 0.5, right: x + gap + w, bottom: y + h * 0.5 }
    case 'left':
      return { left: x - gap - w, top: y - h * 0.5, right: x - gap, bottom: y + h * 0.5 }
    case 'top':
      return { left: x - w * 0.5, top: y - gap - h, right: x + w * 0.5, bottom: y - gap }
    case 'bottom':
      return { left: x - w * 0.5, top: y + gap, right: x + w * 0.5, bottom: y + gap + h }
  }
}

function rectsOverlap(a: Rect, b: Rect, padX: number, padY: number): boolean {
  return (
    a.left < b.right + padX &&
    a.right + padX > b.left &&
    a.top < b.bottom + padY &&
    a.bottom + padY > b.top
  )
}

function inViewport(r: Rect, width: number, height: number, bottomMargin: number): boolean {
  const margin = 8
  return r.left >= margin && r.right <= width - margin && r.top >= margin && r.bottom <= height - bottomMargin
}

export class MarkerDeclutterer {
  private prevState = new Map<string, PrevMarkerState>()

  reset() {
    this.prevState.clear()
  }

  declutter(inputs: readonly DeclutterInput[], width: number, height: number): DeclutterOutput[] {
    const outputs = new Map<string, DeclutterOutput>()
    const nextState = new Map<string, PrevMarkerState>()

    if (width <= 0 || height <= 0) {
      for (const item of inputs) {
        outputs.set(item.id, {
          id: item.id,
          x: item.x,
          y: item.y,
          visible: false,
          showPoint: false,
          showLabel: false,
          placement: 'right',
        })
      }
      this.prevState = nextState
      return inputs.map(item => outputs.get(item.id)!)
    }

    const bottomMargin = height > 220 ? 54 : 8

    // Sort candidate indices by effective priority descending, preserving original order on ties.
    const candidates: Array<{ input: DeclutterInput; index: number; effPriority: number }> = []
    for (let i = 0; i < inputs.length; i++) {
      const input = inputs[i]
      if (!input.visible) {
        outputs.set(input.id, {
          id: input.id,
          x: input.x,
          y: input.y,
          visible: false,
          showPoint: false,
          showLabel: false,
          placement: 'right',
        })
        continue
      }
      // Reject off-screen points early
      if (input.x < -24 || input.x > width + 24 || input.y < -24 || input.y > height + 24) {
        outputs.set(input.id, {
          id: input.id,
          x: input.x,
          y: input.y,
          visible: false,
          showPoint: false,
          showLabel: false,
          placement: 'right',
        })
        continue
      }
      const effPriority =
        input.priority +
        (input.selected ? 10000 : 0) +
        (input.pinned ? 5000 : 0)
      candidates.push({ input, index: i, effPriority })
    }

    candidates.sort((a, b) => (b.effPriority - a.effPriority) || (a.index - b.index))

    // Stage 1: Icon / point decluttering & large-disc rim handling.
    // Sort by base priority so major bodies (Sun/planets) are not hidden when a pinned
    // or selected detail marker passes nearby; selected/pinned markers are never culled.
    const iconCandidates = [...candidates].sort((a, b) => (b.input.priority - a.input.priority) || (a.index - b.index))

    type Accepted = {
      input: DeclutterInput
      effPriority: number
      index: number
      x: number
      y: number
      showPoint: boolean
      isRimLabel: boolean
    }
    const accepted: Accepted[] = []
    const acceptedPoints: Array<{ id: string; x: number; y: number; box: Rect }> = []

    for (const { input, effPriority, index } of iconCandidates) {
      const prev = this.prevState.get(input.id)
      const radiusPx = input.projectedRadiusPx ?? 0
      const mustKeep = Boolean(input.selected || input.pinned)

      // When a non-selected 3D body disc is large on screen, don't stamp a glowing dot over its face.
      // For medium-large discs (14..160px), float the label cleanly above the limb; for huge discs, hide it.
      if (!mustKeep && radiusPx >= 14) {
        if (radiusPx >= 160) {
          outputs.set(input.id, {
            id: input.id,
            x: input.x,
            y: input.y,
            visible: false,
            showPoint: false,
            showLabel: false,
            placement: 'top',
          })
          continue
        }
        const rimY = input.y - radiusPx - 8
        if (rimY < 16 || rimY > height - bottomMargin) {
          outputs.set(input.id, {
            id: input.id,
            x: input.x,
            y: input.y,
            visible: false,
            showPoint: false,
            showLabel: false,
            placement: 'top',
          })
          continue
        }
        accepted.push({
          input,
          effPriority,
          index,
          x: input.x,
          y: rimY,
          showPoint: false,
          isRimLabel: true,
        })
        continue
      }

      if (!mustKeep) {
        const baseSep = minIconSeparation(input.kind)
        // Hysteresis: previously visible icons resist culling slightly; hidden ones need more room to reappear.
        const reqSep = prev?.visible ? baseSep * 0.85 : baseSep * 1.12
        const reqSepSq = reqSep * reqSep
        let crowded = false
        for (const pt of acceptedPoints) {
          const dx = input.x - pt.x
          const dy = input.y - pt.y
          if (dx * dx + dy * dy < reqSepSq) {
            crowded = true
            break
          }
        }
        if (crowded) {
          outputs.set(input.id, {
            id: input.id,
            x: input.x,
            y: input.y,
            visible: false,
            showPoint: false,
            showLabel: false,
            placement: prev?.placement ?? 'right',
          })
          nextState.set(input.id, {
            visible: false,
            showLabel: false,
            placement: prev?.placement ?? 'right',
          })
          continue
        }
      }

      accepted.push({
        input,
        effPriority,
        index,
        x: input.x,
        y: input.y,
        showPoint: true,
        isRimLabel: false,
      })
      acceptedPoints.push({
        id: input.id,
        x: input.x,
        y: input.y,
        box: {
          left: input.x - 6,
          top: input.y - 6,
          right: input.x + 6,
          bottom: input.y + 6,
        },
      })
    }

    // Stage 2: Label placement & collision avoidance (selected & pinned get first choice)
    accepted.sort((a, b) => (b.effPriority - a.effPriority) || (a.index - b.index))
    const placedLabels: Rect[] = []

    for (const item of accepted) {
      const { input, x, y, showPoint, isRimLabel } = item
      const prev = this.prevState.get(input.id)
      const mustKeep = Boolean(input.selected || input.pinned)
      const { w, h } = estimateLabelSize(input.label, input.kind, Boolean(input.selected))

      // Hysteresis padding for labels
      const wasLabeled = Boolean(prev?.visible && prev?.showLabel)
      const padX = wasLabeled ? 4 : 8
      const padY = wasLabeled ? 3 : 6

      if (isRimLabel) {
        const rect: Rect = {
          left: x - w * 0.5,
          top: y - h,
          right: x + w * 0.5,
          bottom: y,
        }
        const fits =
          inViewport(rect, width, height, bottomMargin) &&
          !placedLabels.some(existing => rectsOverlap(rect, existing, padX, padY)) &&
          !acceptedPoints.some(pt => pt.id !== input.id && rectsOverlap(rect, pt.box, 3, 3))

        if (fits) {
          placedLabels.push(rect)
          outputs.set(input.id, {
            id: input.id,
            x,
            y,
            visible: true,
            showPoint: false,
            showLabel: true,
            placement: 'top',
          })
          nextState.set(input.id, { visible: true, showLabel: true, placement: 'top' })
        } else {
          outputs.set(input.id, {
            id: input.id,
            x,
            y,
            visible: false,
            showPoint: false,
            showLabel: false,
            placement: 'top',
          })
          nextState.set(input.id, { visible: false, showLabel: false, placement: 'top' })
        }
        continue
      }

      const gap = 10
      const order: LabelPlacement[] =
        wasLabeled && prev?.placement
          ? [prev.placement, ...DEFAULT_PLACEMENTS.filter(p => p !== prev.placement)]
          : [...DEFAULT_PLACEMENTS]

      let chosenPlacement: LabelPlacement | null = null
      let chosenRect: Rect | null = null

      for (const placement of order) {
        const rect = labelRectFor(x, y, w, h, placement, gap)
        if (!inViewport(rect, width, height, bottomMargin)) continue
        let collides = false
        for (const existing of placedLabels) {
          if (rectsOverlap(rect, existing, padX, padY)) {
            collides = true
            break
          }
        }
        if (collides) continue
        for (const pt of acceptedPoints) {
          if (pt.id === input.id) continue
          if (rectsOverlap(rect, pt.box, 3, 3)) {
            collides = true
            break
          }
        }
        if (!collides) {
          chosenPlacement = placement
          chosenRect = rect
          break
        }
      }

      if (chosenPlacement && chosenRect) {
        placedLabels.push(chosenRect)
        outputs.set(input.id, {
          id: input.id,
          x,
          y,
          visible: true,
          showPoint,
          showLabel: true,
          placement: chosenPlacement,
        })
        nextState.set(input.id, { visible: true, showLabel: true, placement: chosenPlacement })
      } else if (mustKeep) {
        const fallback: LabelPlacement = x + gap + w > width - 8 ? 'left' : 'right'
        const rect = labelRectFor(x, y, w, h, fallback, gap)
        placedLabels.push(rect)
        outputs.set(input.id, {
          id: input.id,
          x,
          y,
          visible: true,
          showPoint,
          showLabel: true,
          placement: fallback,
        })
        nextState.set(input.id, { visible: true, showLabel: true, placement: fallback })
      } else {
        // Keep the clean icon/dot visible; label is hidden until hover
        const fallback: LabelPlacement = x + gap + w > width - 8 ? 'left' : 'right'
        outputs.set(input.id, {
          id: input.id,
          x,
          y,
          visible: true,
          showPoint,
          showLabel: false,
          placement: prev?.placement ?? fallback,
        })
        nextState.set(input.id, {
          visible: true,
          showLabel: false,
          placement: prev?.placement ?? fallback,
        })
      }
    }

    this.prevState = nextState
    return inputs.map(item => outputs.get(item.id)!)
  }
}
