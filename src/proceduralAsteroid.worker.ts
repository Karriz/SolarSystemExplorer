import { generateProceduralAsteroidGeometry, type ProceduralAsteroidParams } from './proceduralAsteroid.ts'

self.onmessage = (event: MessageEvent<{ requestId: number; params: ProceduralAsteroidParams }>) => {
  const { requestId, params } = event.data
  const mesh = generateProceduralAsteroidGeometry(params)
  self.postMessage(
    { requestId, mesh },
    { transfer: [mesh.positions.buffer, mesh.normals.buffer, mesh.colors.buffer, mesh.indices.buffer] },
  )
}
