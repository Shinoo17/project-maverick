import { describe, expect, it } from 'vitest'
import { Matrix4, PerspectiveCamera, Vector3 } from 'three'
import { OTHER_VAPOR_MAX, OTHER_VAPOR_RANGE, pickVaporAircraft, vaporScreenBox } from '../src/render/vapor/BotVaporPass'
import { copyVaporUniforms, createVaporUniforms, VaporBody } from '../src/render/vapor/VaporBody'
import { defaultVaporSettings, vaporConditions } from '../src/render/vapor/conditions'

const candidate = (id: string, distance: number, visible = true, onScreen = true) => ({ id, distance, visible, onScreen })

describe('other aircraft vapor: which draw', () => {
  it('draws the nearest few whose vapor shows on screen and in range', () => {
    const picked = pickVaporAircraft([
      candidate('far', OTHER_VAPOR_RANGE + 1), candidate('d', 900), candidate('a', 120), candidate('quiet', 50, false),
      candidate('behind', 80, true, false), candidate('c', 600), candidate('b', 300),
    ])
    expect(picked).toEqual(['a', 'b', 'c'].slice(0, OTHER_VAPOR_MAX))
  })
  it('draws none when none qualifies', () => {
    expect(pickVaporAircraft([candidate('quiet', 50, false), candidate('far', 5000)])).toEqual([])
  })
})

describe('other aircraft vapor: screen box', () => {
  const camera = new PerspectiveCamera(69, 16 / 9, .5, 14000)
  camera.position.set(0, 0, 0); camera.lookAt(0, 0, -1); camera.updateMatrixWorld(); camera.updateProjectionMatrix()
  const at = (x: number, y: number, z: number) => new Matrix4().makeTranslation(new Vector3(x, y, z))
  it('is a small box for a jet far ahead', () => {
    const box = vaporScreenBox(at(0, 0, -800), camera, 900, 500)!
    expect(box.width).toBeLessThan(150)
    expect(box.x).toBeGreaterThan(300)
  })
  it('is none for a jet behind the camera', () => {
    expect(vaporScreenBox(at(0, 0, 800), camera, 900, 500)).toBeNull()
  })
  it('is the whole target when the camera is inside the vapor box', () => {
    expect(vaporScreenBox(at(0, 0, -10), camera, 900, 500)).toEqual({ x: 0, y: 0, width: 900, height: 500 })
  })
})

describe('vapor body', () => {
  it('builds vapor in a hard turn and copies into a shared material', () => {
    const body = new VaporBody({ ...defaultVaporSettings })
    const turn = vaporConditions({ speed: 130, aoa: 14, g: 6, sideslip: 0 }, 400, { temperatureC: 26, humidity: .82 })
    for (let i = 0; i < 60; i++) body.update(turn, 1 / 60)
    expect(body.visible('low')).toBe(true)
    expect(body.visible('off')).toBe(false)
    const shared = createVaporUniforms()
    copyVaporUniforms(shared, body.uniforms)
    expect(shared.lexPath.value[2].equals(body.uniforms.lexPath.value[2])).toBe(true)
    expect(shared.lexPath.value[2]).not.toBe(body.uniforms.lexPath.value[2])
    expect(shared.flowPhase.value).toBe(body.uniforms.flowPhase.value)
  })
})
