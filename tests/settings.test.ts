import { describe, expect, it } from 'vitest'
import { backRoute, openSettings, parentRoute } from '../src/app/routes'
import { parseCameraFov } from '../src/game/camera/cameraSettings'
import { FlightInput } from '../src/game/input/FlightInput'
import { defaultMouseSettings } from '../src/game/control/mouseSettings'
import {
  assignBinding, defaultBindings, defaultKeyboardSettings, isBindableCode, parseBindings, parseKeyboardSettings, type KeyBindings,
} from '../src/game/input/keyBindings'
import { stepChoice, stepSlider, type ChoiceRow, type SliderRow } from '../src/features/settings/rows'
import { effectiveUiScale, parseDisplaySettings, parseSettings, resolveReducedMotion } from '../src/platform/storage'
import { altitudeIn, climbIn, defaultUnits, hintSpeed, speedIn } from '../src/platform/units'
import { canvasDpr, defaultGraphicsSettings, drawnSize, graphicsPreset, parseGraphicsSettings, presetValues, resolutionLines, type RenderScale, type Resolution } from '../src/render/graphicsSettings'
import { defaultAudioSettings, parseAudioSettings, volumeGain } from '../src/render/audio/audioSettings'

describe('saved settings', () => {
  it('reads a save from before the Settings page with every new group at its default', () => {
    const settings = parseSettings(JSON.stringify({ version: 1, aircraftId: 'su57', locale: 'en' }))
    expect(settings.aircraftId).toBe('su57')
    expect(settings.keyboard).toEqual(defaultKeyboardSettings)
    expect(settings.graphics).toEqual(defaultGraphicsSettings)
    expect(settings.display).toEqual({ speedUnit: 'kmh', altitudeUnit: 'm', uiScale: 100, reducedMotion: 'auto' })
    expect(settings.audio).toEqual(defaultAudioSettings)
    expect(settings.cameraFov).toBe(56)
  })

  it('keeps each volume a percent on the 5 % grid, and a missing channel at its default', () => {
    const audio = parseAudioSettings({ master: 137, engine: -4, gun: 42, missile: 'loud', music: 0 })
    expect(audio).toEqual({ ...defaultAudioSettings, master: 100, engine: 0, gun: 40, music: 0 })
    expect(volumeGain(100)).toBe(1)
    expect(volumeGain(50)).toBe(0.25)
    expect(volumeGain(0)).toBe(0)
  })

  it('clamps and snaps out-of-range numbers', () => {
    expect(parseCameraFov(120)).toBe(70)
    expect(parseCameraFov(Number.NaN)).toBe(56)
    expect(parseDisplaySettings({ uiScale: 137, reducedMotion: 'maybe' })).toEqual({ ...defaultUnits, uiScale: 120, reducedMotion: 'auto' })
    expect(parseDisplaySettings({ uiScale: 94 }).uiScale).toBe(90)
  })

  it('keeps the saved units one by one and drops unknown ones', () => {
    expect(parseDisplaySettings({ speedUnit: 'knots', altitudeUnit: 'miles' })).toMatchObject({ speedUnit: 'knots', altitudeUnit: 'm' })
    expect(parseDisplaySettings({ speedUnit: 'warp', altitudeUnit: 'ft' })).toMatchObject({ speedUnit: 'kmh', altitudeUnit: 'ft' })
  })

  it('converts speed, altitude and climb rate to the chosen units', () => {
    expect(speedIn('kmh', 900)).toBe(900)
    expect(speedIn('knots', 1852)).toBeCloseTo(1000)
    expect(speedIn('mph', 1609.344)).toBeCloseTo(1000)
    expect(altitudeIn('ft', 3048)).toBeCloseTo(10000)
    expect(climbIn('m', -12.4)).toBe(-12.4)
    // 50 m/s is 9,843 ft/min, shown in hundreds.
    expect(climbIn('ft', 50)).toBe(9800)
    expect([hintSpeed('kmh', 250), hintSpeed('knots', 250), hintSpeed('mph', 250)]).toEqual([250, 135, 155])
  })

  it('enlarges the UI only as far as the window has room', () => {
    expect(effectiveUiScale(80, 1280, 720)).toBe(0.8)
    expect(effectiveUiScale(120, 1280, 720)).toBe(1)
    expect(effectiveUiScale(120, 1440, 810)).toBeCloseTo(1.125)
    expect(effectiveUiScale(120, 1920, 1080)).toBe(1.2)
  })

  it('lets Reduced motion override the system setting only when not Auto', () => {
    expect(resolveReducedMotion('auto', true)).toBe(true)
    expect(resolveReducedMotion('auto', false)).toBe(false)
    expect(resolveReducedMotion('on', false)).toBe(true)
    expect(resolveReducedMotion('off', true)).toBe(false)
  })
})

describe('graphics presets', () => {
  it('names the preset the values match and calls anything else Custom', () => {
    expect(graphicsPreset(defaultGraphicsSettings)).toBe('high')
    expect(graphicsPreset({ ...presetValues.low, resolution: 'auto', showFps: true })).toBe('low')
    expect(graphicsPreset({ ...presetValues.medium, vapor: 'high', resolution: 'auto', showFps: false })).toBe('custom')
  })

  it('gives saves from before Bot vapor the value of the preset they match', () => {
    const { botVapor: _high, ...oldHigh } = presetValues.high
    const { botVapor: _medium, ...oldMedium } = presetValues.medium
    expect(parseGraphicsSettings(oldHigh).botVapor).toBe(true)
    expect(graphicsPreset(parseGraphicsSettings(oldMedium))).toBe('medium')
    expect(parseGraphicsSettings({ ...oldMedium, botVapor: true }).botVapor).toBe(true)
    expect(graphicsPreset({ ...presetValues.high, botVapor: false, resolution: 'auto', showFps: false })).toBe('custom')
  })

  it('restores water effects from older presets and keeps an explicit off', () => {
    for (const preset of Object.values(presetValues)) {
      const { waterEffects, ...legacy } = preset
      expect(parseGraphicsSettings(legacy).waterEffects).toBe(waterEffects)
      expect(parseGraphicsSettings({ ...legacy, waterEffects: 'invalid' }).waterEffects).toBe(waterEffects)
      expect(parseGraphicsSettings({ ...legacy, waterEffects: 'off' }).waterEffects).toBe('off')
    }
  })

  it('reads anti-aliasing from when it was on or off, and keeps the preset', () => {
    // A preset takes its own kind; settings of one's own keep what they had.
    expect(parseGraphicsSettings({ antialias: true }).antialias).toBe('smaa')
    expect(parseGraphicsSettings({ antialias: true, renderScale: 1.2 }).antialias).toBe('msaa')
    expect(parseGraphicsSettings({ ...presetValues.high, antialias: 'msaa' }).antialias).toBe('msaa')
    expect(parseGraphicsSettings({ antialias: false }).antialias).toBe('off')
    expect(parseGraphicsSettings({ antialias: 'smaa' }).antialias).toBe('smaa')
    for (const [name, preset] of Object.entries(presetValues)) {
      expect(graphicsPreset(parseGraphicsSettings({ ...preset, antialias: preset.antialias !== 'off' }))).toBe(name)
    }
  })

  it('draws the chosen number of lines in any window', () => {
    const at = (resolution: Resolution, height: number, renderScale: RenderScale = 'auto') => canvasDpr({ resolution, renderScale }, height)
    for (const height of [600, 875, 982, 1080, 1440, 1964]) for (const [name, lines] of Object.entries(resolutionLines)) {
      expect(Math.floor(height * (at(name as Resolution, height) as number))).toBe(lines)
    }
    // Exactly 1 on a screen of that size: map detail goes by the ratio.
    expect(at('fullHd', 1080)).toBe(1)
    expect(at('screen', 982, 2)).toBe(1); expect(at('auto', 982, 1.2)).toBe(1.2); expect(at('auto', 982)).toEqual([1, 1.5])
    expect(at('4k', 200)).toBe(4)
    expect(drawnSize({ resolution: 'fullHd', renderScale: 'auto' }, { innerWidth: 1512, innerHeight: 982, devicePixelRatio: 2 })).toEqual({ width: 1662, height: 1080 })
    expect(drawnSize(defaultGraphicsSettings, { innerWidth: 1512, innerHeight: 982, devicePixelRatio: 2 })).toEqual({ width: 2268, height: 1473 })
  })

  it('keeps the resolution out of the presets, and drops an unknown one', () => {
    expect(graphicsPreset({ ...presetValues.medium, resolution: '4k', showFps: false })).toBe('medium')
    expect(parseGraphicsSettings({ resolution: '2k' }).resolution).toBe('2k')
    expect(parseGraphicsSettings({ resolution: '8k' }).resolution).toBe('auto')
  })

  it('drops unknown values field by field', () => {
    expect(parseGraphicsSettings({ renderScale: 3, frameRate: 120, exhaust: 'ultra', antialias: 'fxaa' }))
      .toEqual({ ...defaultGraphicsSettings, frameRate: 120 })
  })
})

describe('key bindings', () => {
  it('never lets a hand-edited save bind one key to two actions', () => {
    const parsed = parseBindings({ pitchUp: ['KeyW', null], speedUp: ['KeyW', null], airbrake: ['Escape', 'KeyB'] })
    expect(parsed.pitchUp).toEqual(['KeyW', null])
    // speedUp's W is taken, so the slot empties rather than stealing it.
    expect(parsed.speedUp).toEqual([null, null])
    // Esc is reserved: the slot falls back to its default (X since bindings v2).
    expect(parsed.airbrake).toEqual(['KeyX', 'KeyB'])
  })

  it('keeps Esc, P and function keys for the game and the browser', () => {
    expect(isBindableCode('Escape')).toBe(false)
    expect(isBindableCode('KeyP')).toBe(false)
    expect(isBindableCode('F5')).toBe(false)
    expect(isBindableCode('F12')).toBe(false)
    expect(isBindableCode('KeyF')).toBe(true)
    expect(assignBinding(defaultBindings, 'airbrake', 0, 'KeyP')).toEqual({ status: 'reserved' })
  })

  it('binds a free key at once', () => {
    const result = assignBinding(defaultBindings, 'airbrake', 1, 'KeyB')
    expect(result.status).toBe('done')
    expect(result.status === 'done' && result.bindings.airbrake).toEqual(['KeyX', 'KeyB'])
  })

  it('asks before taking a key from another action, and swaps on yes', () => {
    const result = assignBinding(defaultBindings, 'speedUp', 0, 'KeyE')
    expect(result.status).toBe('conflict')
    if (result.status !== 'conflict') return
    expect(result.owner).toBe('yawRight')
    expect(result.swap.speedUp[0]).toBe('KeyE')
    expect(result.swap.yawRight[0]).toBe('KeyW')
  })

  it('moves a key between the two slots of the same action', () => {
    // Since bindings v3 (example/flight-control port) ←/→ are roll's second keys again.
    const result = assignBinding(defaultBindings, 'rollLeft', 1, 'KeyA')
    expect(result.status === 'done' && result.bindings.rollLeft).toEqual(['ArrowLeft', 'KeyA'])
  })

  it('flies with rebound keys', () => {
    const bindings: KeyBindings = { ...defaultBindings, pitchUp: ['KeyI', null] }
    // Keys build up progressively (example/flight-control), so each is held for a second.
    const held = (code: string) => {
      const input = new FlightInput(defaultMouseSettings, parseKeyboardSettings({ bindingsVersion: 3, bindings }))
      input.press(code)
      let pitch = 0
      for (let tick = 0; tick < 60; tick++) pitch = input.command(tick, 'a', 'keyboard').pitch
      return pitch
    }
    expect(held('KeyI')).toBe(1)
    expect(held('ArrowUp')).toBe(0)
  })

  it('latches a toggle-mode afterburner on one press, ignores key repeat, and clears on pause', () => {
    const input = new FlightInput(defaultMouseSettings, { ...defaultKeyboardSettings, afterburner: 'toggle' })
    input.press('ShiftLeft'); input.held.delete('ShiftLeft')
    expect(input.command(0, 'a', 'keyboard').afterburner).toBe(true)
    input.press('ShiftLeft', true)
    expect(input.command(1, 'a', 'keyboard').afterburner).toBe(true)
    input.press('ShiftLeft')
    expect(input.command(2, 'a', 'keyboard').afterburner).toBe(false)
    input.press('ShiftLeft'); input.clear()
    expect(input.command(3, 'a', 'keyboard').afterburner).toBe(false)
  })
})

describe('settings rows and route', () => {
  const choice = (index: number, count = 3) => ({ index, options: Array.from({ length: count }, (_, value) => ({ value, label: '' })) }) as unknown as ChoiceRow
  it('steps choices without wrapping, and steps into the list from Custom', () => {
    expect(stepChoice(choice(0), -1)).toBeNull()
    expect(stepChoice(choice(0), 1)).toBe(1)
    expect(stepChoice(choice(2), 1)).toBeNull()
    expect(stepChoice(choice(-1), 1)).toBe(0)
    expect(stepChoice(choice(-1), -1)).toBe(2)
  })

  it('keeps slider steps on the grid and inside the range', () => {
    const slider = { value: 1.9, min: 0.5, max: 2, step: 0.1 } as SliderRow
    expect(stepSlider(slider, 1)).toBe(2)
    expect(stepSlider({ ...slider, value: 2 }, 1)).toBe(2)
    expect(stepSlider({ ...slider, value: 0.5 }, -1)).toBe(0.5)
  })

  it('goes back from Settings to the screen that opened it', () => {
    // navigate() writes location.hash; tests run without a browser.
    const global = globalThis as { location?: { hash: string } }
    global.location ??= { hash: '' }
    expect(parentRoute.settings).toBe('home')
    openSettings('hangar')
    expect(backRoute('settings')).toBe('hangar')
    openSettings('home')
    expect(backRoute('settings')).toBe('home')
  })
})
