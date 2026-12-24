import { BufferGeometry, Float32BufferAttribute, ShaderMaterial } from 'three'
import { describe, expect, it } from 'vitest'
import { buildWaveGrid, createWaveGrid, waveField } from '../src/render/water/grid'

const domain = { west: -20, east: 0, north: 0, south: 20, step: 20 }

function tile() {
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute([
    -20,-15,0, 0,-1,0, -20,2,20, 0,3,20,
  ], 3))
  return geometry
}

describe('near water mesh', () => {
  it.each([160, 288])('covers the centre and every ring with upward-facing triangles (%i spokes)', spokes => {
    const grid = buildWaveGrid(spokes)
    const p = grid.attributes.position, index = grid.index!
    expect((p.count - 1) % spokes).toBe(0)
    expect(index.count).toBe(3 * (2 * (p.count - 1) - spokes))
    expect(p.getX(p.count - spokes)).toBeGreaterThan(620)
    let minArea = Infinity
    for (let i = 0; i < index.count; i += 3) {
      const a = index.getX(i), b = index.getX(i+1), c = index.getX(i+2)
      const area = (p.getZ(b)-p.getZ(a)) * (p.getX(c)-p.getX(a))
                 - (p.getX(b)-p.getX(a)) * (p.getZ(c)-p.getZ(a))
      minArea = Math.min(minArea, area)
    }
    expect(minArea).toBeGreaterThan(0)
    grid.dispose()
  })

  it('preserves the river bed, bank elevations and shade at the terrain vertices', () => {
    const land = tile()
    land.setAttribute('sun', new Float32BufferAttribute([1, .25, .5, .75], 1))
    const field = waveField([land], domain)
    expect(Array.from(field.image.data)).toEqual([-15,1,0,0, -1,.25,0,0, 2,.5,0,0, 3,.75,0,0])
    field.dispose()
    land.dispose()
  })

  it('cuts out the flat map only while the displaced surface is visible', () => {
    const land = tile()
    const zones = [-200,1,0,0, -40,.5,0,0, 20,0,180,90, 40,0,200,80]
    land.setAttribute('zone', new Float32BufferAttribute(zones, 4))
    const ready = { value: false }
    const terrain = new ShaderMaterial({ uniforms: { uWaveReady: ready } })
    const grid = createWaveGrid(terrain, { tiles: [land], domain })
    expect(Array.from(grid.mesh.material.uniforms.uWaveField.value.image.data)).toEqual(zones)
    for (const [wet, altitude, expected] of [[false,3,false], [true,3,true], [true,320,false],
      [true,-2,false], [true,50,true], [false,50,false], [true,20,true]] as const) {
      ready.value = wet
      grid.update(altitude)
      expect(grid.mesh.visible).toBe(expected)
      expect(terrain.uniforms.uGridActive.value).toBe(expected)
    }
    grid.dispose()
    expect(terrain.uniforms.uGridActive.value).toBe(false)
    land.dispose()
    terrain.dispose()
  })
})
