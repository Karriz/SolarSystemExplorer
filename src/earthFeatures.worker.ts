/// <reference lib="webworker" />
import { buildEarthFeatureTile, type EarthFeatureBuildInput } from './earthFeatureGeometry.ts'

const scope = self as unknown as DedicatedWorkerGlobalScope
scope.onmessage = event => {
  const { id, input } = event.data as { id: number; input: EarthFeatureBuildInput }
  try {
    const result = buildEarthFeatureTile(input)
    const transfers: Transferable[] = [
      result.roads.positions.buffer,
      result.roads.normals.buffer,
      result.roads.uvs.buffer,
      result.roads.kinds.buffer,
      result.roads.indices.buffer,
      result.buildings.positions.buffer,
      result.buildings.normals.buffer,
      result.buildings.uvs.buffer,
      result.buildings.colors.buffer,
      result.buildings.styles.buffer,
      result.buildings.indices.buffer,
      result.buildings.roofGrid.buffer,
      ...result.trees.biomes.map(b => b.buffer),
    ]
    scope.postMessage({ id, result }, transfers)
  } catch (error) {
    scope.postMessage({ id, error: String(error) })
  }
}
