import { useEffect, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import type { BufferGeometry, ShaderMaterial } from 'three'
import { createWaveGrid, type WaveDomain } from './grid'

export function WavePatch({ terrain, tiles, domain }: {
  terrain: ShaderMaterial
  tiles: BufferGeometry[]
  domain: WaveDomain
}) {
  const grid = useMemo(() => createWaveGrid(terrain, { tiles, domain }), [terrain, tiles, domain])
  // After FlightWorld advances the FFT and camera, before FlightEffects draws.
  useFrame(({ camera }) => grid.update(camera.position.y), .5)
  useEffect(() => () => grid.dispose(), [grid])
  return <primitive object={grid.mesh} />
}
