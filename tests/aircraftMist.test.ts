import { describe, expect, it } from 'vitest'
import { Data3DTexture, Matrix4 } from 'three'
import { graphicsPreset, parseGraphicsSettings, presetValues, qualityPresets } from '../src/render/graphicsSettings'
import { AircraftMist, mistGeometry, mistResolution } from '../src/render/vapor/AircraftMist'
import { defaultVaporSettings, vaporConditions } from '../src/render/vapor/conditions'
import { createVaporLab, layerCount, presetInputs, vaporLayers, vaporPresets } from '../src/render/vapor/config'
import { labConditions, mistTargets } from '../src/render/vapor/mistModel'
import { wingtipOrigins } from '../src/render/vapor/profile'
import { TipHistory } from '../src/render/vapor/TipHistory'

describe('vapor quality', () => {
  it('round-trips presets independently of the other effects and preserves explicit off', () => {
    for (const quality of qualityPresets) {
      const saved = parseGraphicsSettings(presetValues[quality])
      expect(graphicsPreset(saved)).toBe(quality)
      expect(saved.vapor).toBe(quality)
    }
    expect(parseGraphicsSettings({ ...presetValues.low, vapor: 'off' }).vapor).toBe('off')
    expect(parseGraphicsSettings({ vapor: 'bad' }).vapor).toBe('high')
  })

  it('removes unused geometry on Low, with symmetric, evenly spaced samples on every tier', () => {
    let previous = 0, resolution = 0
    for (const quality of qualityPresets) {
      const geometry = mistGeometry(quality), info = geometry.getAttribute('layer')
      const left = new Array(10).fill(0), right = new Array(10).fill(0)
      expect(geometry.instanceCount).toBeGreaterThan(previous)
      expect(mistResolution[quality]).toBeGreaterThan(resolution)
      previous = geometry.instanceCount
      resolution = mistResolution[quality]
      for (let i = 0; i < info.count; i++) {
        const k = info.getX(i), bank = info.getY(i) < 0 ? left : right
        if (bank[k]) expect(info.getZ(i) - info.getZ(i - 2)).toBeCloseTo(2 / layerCount(quality, k), 6)
        bank[k]++
      }
      expect(left).toEqual(right)
      expect(left).toEqual(vaporLayers.map((_, i) => layerCount(quality, i) / 2))
      if (quality === 'low') {
        expect(info.count).toBeLessThan(1000)
        expect(left.map(Boolean)).toEqual([false, true, true, true, true, true, false, false, false, false])
      }
      geometry.dispose()
    }
  })
})

describe('local condensation', () => {
  function sample(index: number) {
    const p = presetInputs(index), levels = new Float32Array(20)
    mistTargets(labConditions(p), p.turb / 100, 0, 0, levels)
    return levels
  }

  it('distinguishes dry, humid, cold, high-alpha, sideslip and transonic conditions', () => {
    expect(vaporPresets).toHaveLength(7)
    expect(Math.max(...sample(0))).toBe(0)
    expect(sample(1)[2]).toBeGreaterThan(.25)
    expect(Math.max(...sample(2))).toBeLessThan(.1)
    expect(sample(3)[3]).toBeCloseTo(sample(3)[13])
    expect(sample(4)[7]).toBeGreaterThan(sample(3)[7])
    expect(sample(5)[13]).toBeGreaterThan(sample(5)[3])
    expect(sample(6)[8]).toBeGreaterThan(.1)
  })

  it('stays clear in level cruise and responds to a pull even with small arcade AoA', () => {
    const out = new Float32Array(20)
    const flight = (g: number) => vaporConditions({ speed: 150, aoa: 3, g, sideslip: 0 }, 400)
    mistTargets(flight(1), .2, 0, 0, out)
    expect(Math.max(...out)).toBe(0)
    mistTargets(flight(7), .2, 0, 0, out, true)
    expect(out[3]).toBeGreaterThan(.2)
    expect(out[9]).toBe(0)
  })

  it('balances the two wings with roll and yaw and clears both at rest or in reverse flow', () => {
    const c = labConditions(presetInputs(3)), out = new Float32Array(20)
    mistTargets({ ...c, rollRate: 1 }, .2, 0, 0, out)
    expect(out[13]).toBeGreaterThan(out[3])
    mistTargets({ ...c, yawRate: 1 }, .2, 0, 0, out)
    expect(out[13]).toBeLessThan(out[3])
    for (const condition of [{ speed: 0 }, { aoa: 180 }, { humidity: 0 }]) {
      mistTargets({ ...c, ...condition }, .2, 0, 0, out)
      expect(Math.max(...out)).toBe(0)
    }
  })

  it.each(qualityPresets)('caps flight turbulence at 12% through high-alpha maneuvers on %s', quality => {
    const mist = new AircraftMist(quality, new Data3DTexture(), true)
    const c = labConditions(presetInputs(4))
    const turbulence = mist.mesh.material.uniforms.turbulence
    mist.update({ ...c, aoa: 2 }, 1 / 60, false, 'f22', defaultVaporSettings)
    expect(turbulence.value).toBeCloseTo(.098)
    mist.update({ ...c, g: 7 }, 1 / 60, false, 'f22', defaultVaporSettings)
    expect(turbulence.value).toBe(.12)
    mist.update(c, 1 / 60, true, 'f22', defaultVaporSettings)
    expect(turbulence.value).toBe(0)
    mist.dispose()
  })

  it('applies lab controls, pause, and reset to the rendered layers', () => {
    const lab = createVaporLab('low'), mist = new AircraftMist('low', new Data3DTexture(), true)
    const update = () => mist.update(labConditions(lab.inputs), 0, true, 'su57', defaultVaporSettings, lab)
    update()
    expect(mist.mesh.visible).toBe(true)
    expect(mist.mesh.material.uniforms.history.value).toBe(null)
    lab.layers.forEach(layer => { layer.enabled = false })
    update()
    expect(mist.mesh.visible).toBe(false)
    lab.layers[3] = { enabled: true, weight: 150 }
    update()
    expect(mist.mesh.material.uniforms.weights.value[3]).toBe(1.5)
    expect(mist.mesh.material.uniforms.elapsed.value).toBe(0)
    lab.inputs.density = 0
    update()
    expect(mist.mesh.visible).toBe(false)
    mist.reset()
    mist.dispose()
  })
})

describe('world-space wingtip history', () => {
  it('resamples by distance, retains birth strength, wraps and resets after a teleport', () => {
    const history = new TipHistory(), levels = new Float32Array(20)
    const move = (x: number) => history.record(new Matrix4().makeTranslation(x, 0, 0), wingtipOrigins.f22, levels)
    move(0)
    levels[3] = 1
    move(2.5)
    expect(history.head).toBe(2)
    expect(history.fraction).toBe(.5)
    expect(history.data[16]).toBeCloseTo(wingtipOrigins.f22.left[0] + 2)
    expect(history.data[19]).toBeCloseTo(.8)
    move(100); move(142)
    expect(history.head).toBe(14)
    move(500)
    expect(history.length).toBe(0)
    expect(history.head).toBe(0)
    history.texture.dispose()
  })
})
