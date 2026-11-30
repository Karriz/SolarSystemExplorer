import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import { AU_KM } from './earthSatellites.ts'

const dracoLoader = new DRACOLoader()
dracoLoader.setDecoderPath(`${import.meta.env?.BASE_URL ?? '/'}draco/`)
dracoLoader.setDecoderConfig({ type: 'wasm' })

const gltfLoader = new GLTFLoader()
gltfLoader.setDRACOLoader(dracoLoader)
const modelCache = new Map<string, Promise<THREE.Group | null>>()

/**
 * Build a clean, lightweight procedural spacecraft mesh (central bus + gold MLI
 * thermal blanket accent + twin photovoltaic solar arrays) normalized so its
 * total wing-to-wing span equals `spanMeters` in scene AU units.
 */
export function buildProceduralSpacecraft(spanMeters: number, accentHex = '#7dd3fc'): THREE.Group {
  const group = new THREE.Group()
  const scaleAu = (Math.max(4, spanMeters) / 1000) / AU_KM

  const busMat = new THREE.MeshStandardMaterial({
    color: '#d8dde6',
    metalness: 0.65,
    roughness: 0.35,
  })
  const goldMat = new THREE.MeshStandardMaterial({
    color: '#d4a64a',
    metalness: 0.8,
    roughness: 0.28,
  })
  const panelMat = new THREE.MeshStandardMaterial({
    color: '#1b3556',
    emissive: new THREE.Color(accentHex),
    emissiveIntensity: 0.08,
    metalness: 0.45,
    roughness: 0.22,
  })

  // Central octagonal-ish spacecraft bus (0.22 of total span)
  const busGeo = new THREE.CylinderGeometry(0.08, 0.09, 0.22, 8)
  busGeo.rotateX(Math.PI / 2)
  const bus = new THREE.Mesh(busGeo, busMat)
  group.add(bus)

  // Gold thermal foil end-cap / instrument module
  const capGeo = new THREE.CylinderGeometry(0.065, 0.08, 0.07, 8)
  capGeo.rotateX(Math.PI / 2)
  const cap = new THREE.Mesh(capGeo, goldMat)
  cap.position.z = 0.14
  group.add(cap)

  // Dish antenna
  const dishGeo = new THREE.ConeGeometry(0.055, 0.025, 16, 1, true)
  dishGeo.rotateX(-Math.PI / 2)
  const dish = new THREE.Mesh(dishGeo, busMat)
  dish.position.set(0, 0.09, 0.02)
  group.add(dish)

  // Twin solar arrays spanning X from -0.5 to +0.5
  const wingGeo = new THREE.BoxGeometry(0.38, 0.008, 0.14)
  const leftWing = new THREE.Mesh(wingGeo, panelMat)
  leftWing.position.set(-0.30, 0, 0)
  const rightWing = new THREE.Mesh(wingGeo, panelMat)
  rightWing.position.set(0.30, 0, 0)
  group.add(leftWing, rightWing)

  // Thin connecting truss
  const trussGeo = new THREE.CylinderGeometry(0.01, 0.01, 0.96, 6)
  trussGeo.rotateZ(Math.PI / 2)
  const truss = new THREE.Mesh(trussGeo, busMat)
  group.add(truss)

  group.scale.setScalar(scaleAu)
  return group
}

// Known stray artist-artifact meshes floating detached from NASA's ISS (B) GLB
const EXCLUDED_MODEL_NODES: Record<string, Set<string>> = {
  iss: new Set(['bendedtru1', 'bendedtru2', 'bendedtru3', 'bendedtrus', 'pCylinder1', 'pCylinder2', 'pCylinder8']),
}

/**
 * Lazily load and normalize a spacecraft GLB model from
 * `${baseUrl}models/spacecraft/${modelId}.glb`.
 * Returns a fresh cloned Group scaled so its max bounding-box extent equals
 * `spanMeters` in scene AU units, or `null` if unavailable.
 */
export async function loadSpacecraftGlb(
  modelId: string,
  spanMeters: number,
  baseUrl = import.meta.env.BASE_URL,
): Promise<THREE.Group | null> {
  if (!modelId) return null
  const key = `${baseUrl}models/spacecraft/${modelId}.glb`
  let pending = modelCache.get(key)
  if (!pending) {
    pending = new Promise<THREE.Group | null>(resolve => {
      gltfLoader.load(
        key,
        gltf => {
          const root = gltf.scene
          const excluded = EXCLUDED_MODEL_NODES[modelId]
          if (excluded) {
            const toRemove: THREE.Object3D[] = []
            root.traverse(obj => {
              if (excluded.has(obj.name)) toRemove.push(obj)
            })
            for (const obj of toRemove) {
              obj.parent?.remove(obj)
              disposeObject3D(obj)
            }
          }
          // NASA GLB exports often tag solid hull/solar-panel/truss materials as
          // alphaMode=BLEND (transparent=true, depthWrite=false) simply because
          // their source PNGs carried an alpha channel. Convert full-opacity
          // blended materials to alpha-cutout with depthWrite so panels and
          // modules never sort through each other.
          root.traverse(obj => {
            const mesh = obj as THREE.Mesh
            if (!mesh.isMesh || !mesh.material) return
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
            for (const mat of mats) {
              if (mat.transparent && mat.opacity >= 0.95) {
                mat.transparent = false
                mat.depthWrite = true
                mat.alphaTest = 0.5
                mat.needsUpdate = true
              }
            }
          })
          // Normalize centered at origin with unit max extent.
          // Center inside an inner offset group BEFORE scaling so translation
          // is not left unscaled relative to the normalized geometry.
          root.updateMatrixWorld(true)
          const box = new THREE.Box3().setFromObject(root)
          const size = new THREE.Vector3()
          const center = new THREE.Vector3()
          box.getSize(size)
          box.getCenter(center)
          const maxDim = Math.max(size.x, size.y, size.z)
          if (!(maxDim > 0)) {
            resolve(null)
            return
          }
          const offset = new THREE.Group()
          root.position.sub(center)
          offset.add(root)
          offset.scale.setScalar(1 / maxDim)
          const wrapper = new THREE.Group()
          wrapper.add(offset)
          resolve(wrapper)
        },
        undefined,
        () => resolve(null),
      )
    })
    modelCache.set(key, pending)
  }

  const template = await pending
  if (!template) return null
  const clone = template.clone(true)
  const scaleAu = (Math.max(4, spanMeters) / 1000) / AU_KM
  clone.scale.setScalar(scaleAu)
  return clone
}

export function disposeObject3D(root: THREE.Object3D): void {
  root.traverse(obj => {
    const mesh = obj as THREE.Mesh
    if (mesh.geometry) mesh.geometry.dispose()
    const mat = mesh.material
    if (Array.isArray(mat)) {
      for (const m of mat) m.dispose()
    } else if (mat) {
      mat.dispose()
    }
  })
}
