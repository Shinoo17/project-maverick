/*
What the Settings page shows: tabs → sections → rows, built from the saved settings.
Each row knows how to read its value, change it, tell whether it differs from the default
and reset itself. The panel only draws rows and routes keys to them, so a new setting is
one entry here plus its locale strings.

Pending rows (a system that does not exist yet) stay visible with a reason instead of
being hidden (docs 20).
*/
import type { TFunction } from 'i18next'
import {
  selectAudio, selectCallsign, selectCamera, selectCameraFov, selectControls, selectDisplay, selectGraphics, selectKeyboard, selectLocale,
} from '../../app/sessionStore'
import { defaultAudioSettings, volumeRange, type VolumeChannel } from '../../render/audio/audioSettings'
import { cameraFovRange, cameraModeOption, cameraModeOptions, defaultCameraSettings, defaultLookBack, lookBackOption, lookBackOptions, speedSenseRange } from '../../game/camera/cameraSettings'
import { defaultKeyboardSettings, sameBindings, type KeyboardSettings } from '../../game/input/keyBindings'
import { aimLimits, aimModes, assistModels, defaultMouseSettings, type AimLimit, type AimMode, type AssistModel } from '../../game/control/mouseSettings'
import { aimAssistLevels, type AimAssistLevel } from '../../game/combat/aimAssist'
import type { Translation } from '../../locales/en'
import { defaultDisplaySettings, uiScaleRange, type Settings } from '../../platform/storage'
import { altitudeUnits, speedUnits, type AltitudeUnit, type SpeedUnit } from '../../platform/units'
import {
  antialiasModes,
  cloudQualities, defaultGraphicsSettings, drawnSize, effectQualities, frameRateLimits, graphicsPreset, presetValues, qualityPresets, renderScales, resolutions, vaporQualities,
} from '../../render/graphicsSettings'

export type TextKey = keyof Translation
export type SettingsTabId = 'keyboard' | 'controller' | 'camera' | 'graphics' | 'audio' | 'interface'
export const settingsTabIds: readonly SettingsTabId[] = ['keyboard', 'controller', 'camera', 'graphics', 'audio', 'interface']

interface RowBase {
  id: string
  label: string
  detail: string
  /** Why the row cannot be changed right now, or null. */
  disabled: string | null
  /** False for rows with no default (language, callsign). */
  modified: boolean
  reset?: () => void
}
export interface ChoiceRow<T = unknown> extends RowBase {
  kind: 'choice'
  options: { value: T; label: string }[]
  /** Index of the current value in `options`, or -1 when it matches none (Custom). */
  index: number
  /** Shown instead of the option label, e.g. "Custom" or "Default". */
  valueLabel?: string
  set: (value: T) => void
}
export interface SliderRow extends RowBase {
  kind: 'slider'
  value: number
  min: number
  max: number
  step: number
  format: (value: number) => string
  set: (value: number) => void
}
export interface TextRow extends RowBase { kind: 'text'; value: string; maxLength: number; set: (value: string) => void }
export interface PageRow extends RowBase { kind: 'page'; page: 'bindings'; valueLabel: string }
export interface PendingRow extends RowBase { kind: 'pending' }
export type SettingsRow = ChoiceRow | SliderRow | TextRow | PageRow | PendingRow

export interface SettingsSection { title: string; rows: SettingsRow[] }
export interface SettingsTab { id: SettingsTabId; label: string; pending: string | null; sections: SettingsSection[] }

/** Choice rows are built through this so option values keep their type. */
function choice<T>(row: Omit<ChoiceRow<T>, 'kind' | 'index'> & { value: T }): ChoiceRow {
  const { value, ...rest } = row
  return { kind: 'choice', ...rest, index: row.options.findIndex(option => option.value === value) } as ChoiceRow
}
const onOff = (t: TFunction) => [{ value: false, label: t('settingsOff') }, { value: true, label: t('settingsOn') }]
const noReason = null

export function buildSettingsTabs(s: Settings, t: TFunction): SettingsTab[] {
  const mouseOff = s.keyboard.preset === 'keyboard' ? t('settingsNeedsMouse') : noReason
  const m = s.controls, dm = defaultMouseSettings
  // Mouse aim has no stick to frame or to put on another axis.
  const g = s.graphics, dg = defaultGraphicsSettings
  const preset = graphicsPreset(g)
  const pending = (id: string, label: TextKey, reason: TextKey): PendingRow =>
    ({ kind: 'pending', id, label: t(label), detail: t(reason), disabled: t(reason), modified: false })
  const effectOptions = effectQualities.map(value => ({ value, label: t(`settingsQuality_${value}` as const) }))
  const volume = (channel: VolumeChannel, label: TextKey, detail: TextKey): SliderRow => ({
    kind: 'slider', id: `volume-${channel}`, label: t(label), detail: t(detail), disabled: noReason,
    value: s.audio[channel], min: volumeRange.min, max: volumeRange.max, step: volumeRange.step, format: value => `${value}%`,
    modified: s.audio[channel] !== defaultAudioSettings[channel],
    set: value => selectAudio({ [channel]: value }), reset: () => selectAudio({ [channel]: defaultAudioSettings[channel] }) })

  return [
    {
      id: 'keyboard', label: t('settingsTabKeyboard'), pending: null, sections: [
        { title: t('settingsSectionInput'), rows: [
          choice({ id: 'preset', label: t('inputPreset'), detail: t('settingsPresetDetail'), disabled: noReason,
            options: [{ value: 'mouse', label: t('mousePreset') }, { value: 'keyboard', label: t('keyboardPreset') }],
            value: s.keyboard.preset, modified: s.keyboard.preset !== defaultKeyboardSettings.preset,
            set: preset => selectKeyboard({ preset: preset as 'mouse' | 'keyboard' }), reset: () => selectKeyboard({ preset: defaultKeyboardSettings.preset }) }),
        ] },
        { title: t('settingsSectionAim'), rows: [
          choice({ id: 'aimAssist', label: t('aimAssist'), detail: t('settingsAimAssistDetail'), disabled: noReason,
            options: aimAssistLevels.map(level => ({ value: level, label: t(`aimAssist_${level}` as const) })),
            value: m.aimAssist, modified: m.aimAssist !== dm.aimAssist, set: level => selectControls({ aimAssist: level as AimAssistLevel }), reset: () => selectControls({ aimAssist: dm.aimAssist }) }),
          choice({ id: 'assistModel', label: t('assistModel'), detail: t('settingsAssistModelDetail'), disabled: mouseOff,
            options: assistModels.map(model => ({ value: model, label: t(`assistModel_${model}` as const) })),
            value: m.assistModel, modified: m.assistModel !== dm.assistModel, set: model => selectControls({ assistModel: model as AssistModel }), reset: () => selectControls({ assistModel: dm.assistModel }) }),
          choice({ id: 'leadTracking', label: t('leadTracking'), detail: t('settingsLeadTrackingDetail'), options: onOff(t),
            disabled: mouseOff ?? (m.assistModel === 'proto' ? t('settingsNotWithCarry') : m.aimMode !== 'screen' ? t('settingsNeedsScreenSteering') : noReason),
            value: m.leadTracking, modified: m.leadTracking !== dm.leadTracking, set: on => selectControls({ leadTracking: on as boolean }), reset: () => selectControls({ leadTracking: dm.leadTracking }) }),
          choice({ id: 'closeFollow', label: t('closeFollow'), detail: t('settingsCloseFollowDetail'), options: onOff(t),
            disabled: mouseOff ?? (m.assistModel === 'proto' ? t('settingsNotWithCarry') : noReason),
            value: m.closeFollow, modified: m.closeFollow !== dm.closeFollow, set: on => selectControls({ closeFollow: on as boolean }), reset: () => selectControls({ closeFollow: dm.closeFollow }) }),
        ] },
        { title: t('settingsSectionMouse'), rows: [
          choice({ id: 'aimMode', label: t('aimMode'), detail: t('settingsAimModeDetail'), disabled: mouseOff,
            options: aimModes.map(mode => ({ value: mode, label: t(`aimMode_${mode}` as const) })),
            value: m.aimMode, modified: m.aimMode !== dm.aimMode, set: mode => selectControls({ aimMode: mode as AimMode }), reset: () => selectControls({ aimMode: dm.aimMode }) }),
          choice({ id: 'aimLimit', label: t('aimLimit'), detail: t('settingsAimLimitDetail'), disabled: mouseOff,
            options: aimLimits.map(limit => ({ value: limit, label: t(`aimLimit_${limit}` as const) })),
            value: m.aimLimit, modified: m.aimLimit !== dm.aimLimit, set: limit => selectControls({ aimLimit: limit as AimLimit }), reset: () => selectControls({ aimLimit: dm.aimLimit }) }),
          { kind: 'slider', id: 'sensitivity', label: t('mouseSensitivity'), detail: t('settingsSensitivityDetail'), disabled: mouseOff,
            value: m.sensitivity, min: 0.5, max: 2, step: 0.1, format: value => `${value.toFixed(1)}×`,
            modified: m.sensitivity !== dm.sensitivity, set: sensitivity => selectControls({ sensitivity: Math.round(sensitivity * 10) / 10 }), reset: () => selectControls({ sensitivity: dm.sensitivity }) },
          choice({ id: 'invert', label: t('invertPitch'), detail: t('settingsInvertDetail'), disabled: mouseOff, options: onOff(t),
            value: m.invertPitch, modified: m.invertPitch !== dm.invertPitch, set: on => selectControls({ invertPitch: on as boolean }), reset: () => selectControls({ invertPitch: dm.invertPitch }) }),
        ] },
        { title: t('settingsSectionBindings'), rows: [
          { kind: 'page', id: 'bindings', page: 'bindings', label: t('settingsBindings'), detail: t('settingsBindingsDetail'), disabled: noReason,
            valueLabel: t(sameBindings(s.keyboard.bindings, defaultKeyboardSettings.bindings) ? 'settingsDefault' : 'settingsCustom'),
            modified: !sameBindings(s.keyboard.bindings, defaultKeyboardSettings.bindings), reset: () => selectKeyboard({ bindings: defaultKeyboardSettings.bindings }) },
          ...(['afterburner', 'airbrake', 'psm'] as const).map(action => choice({
            id: `${action}Mode`, label: t(`settingsPressMode_${action}` as const), detail: t('settingsPressModeDetail'), disabled: noReason,
            options: [{ value: 'hold', label: t('settingsHold') }, { value: 'toggle', label: t('settingsToggle') }],
            value: s.keyboard[action], modified: s.keyboard[action] !== defaultKeyboardSettings[action],
            set: mode => selectKeyboard({ [action]: mode } as Partial<KeyboardSettings>), reset: () => selectKeyboard({ [action]: defaultKeyboardSettings[action] }) })),
        ] },
      ],
    },
    {
      id: 'controller', label: t('settingsTabController'), pending: t('settingsControllerPending'), sections: [
        { title: t('settingsSectionController'), rows: [
          pending('deadzone', 'settingsDeadzone', 'settingsControllerPending'),
          pending('curve', 'settingsCurve', 'settingsControllerPending'),
          pending('padPitch', 'settingsPadPitch', 'settingsControllerPending'),
          pending('padRoll', 'settingsPadRoll', 'settingsControllerPending'),
          pending('padInvert', 'invertPitch', 'settingsControllerPending'),
          pending('vibration', 'settingsVibration', 'settingsControllerPending'),
          pending('padLayout', 'settingsPadLayout', 'settingsControllerPending'),
          pending('prompts', 'settingsPrompts', 'settingsControllerPending'),
        ] },
      ],
    },
    {
      id: 'camera', label: t('settingsTabCamera'), pending: null, sections: [
        { title: t('settingsSectionChase'), rows: [
          choice({ id: 'cameraMode', label: t('cameraMode'), detail: t(cameraModeOption(s.camera.mode).detailKey), disabled: noReason,
            options: cameraModeOptions.map(option => ({ value: option.id, label: t(option.labelKey) })),
            value: s.camera.mode, modified: s.camera.mode !== defaultCameraSettings.mode,
            set: mode => selectCamera({ mode: mode as typeof s.camera.mode }), reset: () => selectCamera({ mode: defaultCameraSettings.mode }) }),
          choice({ id: 'lookBack', label: t('lookBackStyle'), detail: t(lookBackOption(s.camera.lookBack).detailKey), disabled: noReason,
            options: lookBackOptions.map(option => ({ value: option.id, label: t(option.labelKey) })),
            value: s.camera.lookBack ?? defaultLookBack, modified: (s.camera.lookBack ?? defaultLookBack) !== defaultLookBack,
            set: style => selectCamera({ lookBack: style as typeof s.camera.lookBack }), reset: () => selectCamera({ lookBack: defaultLookBack }) }),
          { kind: 'slider', id: 'fov', label: t('settingsFov'), detail: t('settingsFovDetail'), disabled: noReason,
            value: s.cameraFov, min: cameraFovRange.min, max: cameraFovRange.max, step: cameraFovRange.step, format: value => `${value}°`,
            modified: s.cameraFov !== cameraFovRange.default, set: selectCameraFov, reset: () => selectCameraFov(cameraFovRange.default) },
          { kind: 'slider', id: 'speedSense', label: t('settingsSpeedSense'), detail: t('settingsSpeedSenseDetail'), disabled: noReason,
            value: s.camera.speedSense ?? speedSenseRange.default, min: speedSenseRange.min, max: speedSenseRange.max, step: speedSenseRange.step, format: value => `${value}%`,
            modified: (s.camera.speedSense ?? speedSenseRange.default) !== speedSenseRange.default, set: speedSense => selectCamera({ speedSense }), reset: () => selectCamera({ speedSense: speedSenseRange.default }) },
        ] },
      ],
    },
    {
      id: 'graphics', label: t('settingsTabGraphics'), pending: null, sections: [
        { title: t('settingsSectionQuality'), rows: [
          choice({ id: 'quality', label: t('settingsQualityPreset'), detail: t('settingsQualityPresetDetail'), disabled: noReason,
            options: qualityPresets.map(value => ({ value, label: t(`settingsQuality_${value}` as const) })),
            value: preset, valueLabel: preset === 'custom' ? t('settingsCustom') : undefined, modified: preset !== 'high',
            set: value => selectGraphics(presetValues[value as keyof typeof presetValues]), reset: () => selectGraphics(presetValues.high) }),
          choice({ id: 'resolution', label: t('settingsResolution'), detail: t('settingsResolutionDetail', { ...drawnSize(g, window) }), disabled: noReason,
            options: resolutions.map(value => ({ value, label: value === 'auto' ? t('settingsAuto') : value === 'screen' ? t('settingsResolutionScreen', { width: screen.width, height: screen.height }) : t(`settingsResolution_${value}` as const) })),
            value: g.resolution, modified: g.resolution !== dg.resolution, set: resolution => selectGraphics({ resolution: resolution as typeof g.resolution }), reset: () => selectGraphics({ resolution: dg.resolution }) }),
          choice({ id: 'renderScale', label: t('settingsRenderScale'), detail: t('settingsRenderScaleDetail'), disabled: g.resolution === 'auto' ? noReason : t('settingsNeedsAutoResolution'),
            options: renderScales.map(value => ({ value, label: value === 'auto' ? t('settingsAuto') : `${value.toFixed(1)}×` })),
            value: g.renderScale, modified: g.renderScale !== dg.renderScale, set: renderScale => selectGraphics({ renderScale: renderScale as typeof g.renderScale }), reset: () => selectGraphics({ renderScale: dg.renderScale }) }),
          choice({ id: 'antialias', label: t('settingsAntialias'), detail: t('settingsAntialiasDetail'), disabled: noReason,
            options: antialiasModes.map(value => ({ value, label: value === 'off' ? t('settingsOff') : t(`settingsAntialias_${value}` as const) })),
            value: g.antialias, modified: g.antialias !== dg.antialias, set: antialias => selectGraphics({ antialias: antialias as typeof g.antialias }), reset: () => selectGraphics({ antialias: dg.antialias }) }),
        ] },
        { title: t('settingsSectionEffects'), rows: [
          choice({ id: 'exhaust', label: t('settingsExhaust'), detail: t('settingsExhaustDetail'), disabled: noReason, options: effectOptions,
            value: g.exhaust, modified: g.exhaust !== dg.exhaust, set: exhaust => selectGraphics({ exhaust: exhaust as typeof g.exhaust }), reset: () => selectGraphics({ exhaust: dg.exhaust }) }),
          choice({ id: 'waterEffects', label: t('settingsWaterEffects'), detail: t('settingsWaterEffectsDetail'), disabled: noReason, options: effectOptions,
            value: g.waterEffects, modified: g.waterEffects !== dg.waterEffects, set: value => selectGraphics({ waterEffects: value as typeof g.waterEffects }), reset: () => selectGraphics({ waterEffects: dg.waterEffects }) }),
          choice({ id: 'vapor', label: t('settingsVapor'), detail: t('settingsVaporDetail'), disabled: noReason,
            options: vaporQualities.map(value => ({ value, label: t(`settingsQuality_${value}` as const) })),
            value: g.vapor, modified: g.vapor !== dg.vapor, set: vapor => selectGraphics({ vapor: vapor as typeof g.vapor }), reset: () => selectGraphics({ vapor: dg.vapor }) }),
          choice({ id: 'botVapor', label: t('settingsBotVapor'), detail: t('settingsBotVaporDetail'), disabled: g.vapor === 'off' ? t('settingsNeedsVapor') : noReason, options: onOff(t),
            value: g.botVapor, modified: g.botVapor !== dg.botVapor, set: on => selectGraphics({ botVapor: on as boolean }), reset: () => selectGraphics({ botVapor: dg.botVapor }) }),
        ] },
        { title: t('weather'), rows: [
          choice({ id: 'clouds', label: t('settingsClouds'), detail: t('settingsCloudsDetail'), disabled: noReason,
            options: cloudQualities.map(value => ({ value, label: t(`settingsQuality_${value}` as const) })),
            value: g.clouds, modified: g.clouds !== dg.clouds, set: clouds => selectGraphics({ clouds: clouds as typeof g.clouds }), reset: () => selectGraphics({ clouds: dg.clouds }) }),
          choice({ id: 'rain', label: t('settingsRain'), detail: t('settingsRainDetail'), disabled: noReason, options: effectOptions,
            value: g.rain, modified: g.rain !== dg.rain, set: rain => selectGraphics({ rain: rain as typeof g.rain }), reset: () => selectGraphics({ rain: dg.rain }) }),
          choice({ id: 'screenDrops', label: t('settingsScreenDrops'), detail: t('settingsScreenDropsDetail'), disabled: noReason, options: onOff(t),
            value: g.screenDrops, modified: g.screenDrops !== dg.screenDrops, set: on => selectGraphics({ screenDrops: on as boolean }), reset: () => selectGraphics({ screenDrops: dg.screenDrops }) }),
          choice({ id: 'lensFlare', label: t('settingsLensFlare'), detail: t('settingsLensFlareDetail'), disabled: noReason, options: effectOptions,
            value: g.lensFlare, modified: g.lensFlare !== dg.lensFlare, set: lensFlare => selectGraphics({ lensFlare: lensFlare as typeof g.lensFlare }), reset: () => selectGraphics({ lensFlare: dg.lensFlare }) }),
        ] },
        { title: t('settingsSectionPerformance'), rows: [
          choice({ id: 'frameRate', label: t('settingsFrameRate'), detail: t('settingsFrameRateDetail'), disabled: noReason,
            options: frameRateLimits.map(value => ({ value, label: value === 'unlimited' ? t('settingsUnlimited') : `${value} FPS` })),
            value: g.frameRate, modified: g.frameRate !== dg.frameRate, set: frameRate => selectGraphics({ frameRate: frameRate as typeof g.frameRate }), reset: () => selectGraphics({ frameRate: dg.frameRate }) }),
          choice({ id: 'showFps', label: t('settingsShowFps'), detail: t('settingsShowFpsDetail'), disabled: noReason, options: onOff(t),
            value: g.showFps, modified: g.showFps !== dg.showFps, set: on => selectGraphics({ showFps: on as boolean }), reset: () => selectGraphics({ showFps: dg.showFps }) }),
        ] },
      ],
    },
    {
      id: 'audio', label: t('settingsTabAudio'), pending: null, sections: [
        { title: t('settingsSectionVolume'), rows: [volume('master', 'settingsVolumeMaster', 'settingsVolumeMasterDetail')] },
        { title: t('settingsSectionAircraftSound'), rows: [
          volume('engine', 'settingsVolumeEngine', 'settingsVolumeEngineDetail'),
          volume('air', 'settingsVolumeAir', 'settingsVolumeAirDetail'),
        ] },
        { title: t('settingsSectionWeaponSound'), rows: [
          volume('gun', 'settingsVolumeGun', 'settingsVolumeGunDetail'),
          volume('missile', 'settingsVolumeMissile', 'settingsVolumeMissileDetail'),
          volume('impacts', 'settingsVolumeImpacts', 'settingsVolumeImpactsDetail'),
        ] },
        { title: t('settingsSectionCockpitSound'), rows: [volume('warning', 'settingsVolumeWarning', 'settingsVolumeWarningDetail')] },
        { title: t('settingsSectionMusicMenu'), rows: [
          volume('music', 'settingsVolumeMusic', 'settingsVolumeMusicDetail'),
          volume('ui', 'settingsVolumeUi', 'settingsVolumeUiDetail'),
        ] },
      ],
    },
    {
      id: 'interface', label: t('settingsTabInterface'), pending: null, sections: [
        { title: t('settingsSectionGeneral'), rows: [
          choice({ id: 'language', label: t('language'), detail: t('settingsLanguageDetail'), disabled: noReason,
            options: [{ value: 'th', label: 'ไทย' }, { value: 'en', label: 'English' }],
            value: s.locale, modified: false, set: locale => selectLocale(locale as 'th' | 'en') }),
          { kind: 'text', id: 'callsign', label: t('settingsCallsign'), detail: t('settingsCallsignDetail'), disabled: noReason,
            value: s.callsign, maxLength: 16, modified: false, set: selectCallsign },
        ] },
        { title: t('settingsSectionUnits'), rows: [
          choice({ id: 'speedUnit', label: t('settingsSpeedUnit'), detail: t('settingsSpeedUnitDetail'), disabled: noReason,
            options: speedUnits.map(value => ({ value, label: t(`settingsSpeedUnit_${value}` as const) })),
            value: s.display.speedUnit, modified: s.display.speedUnit !== defaultDisplaySettings.speedUnit,
            set: unit => selectDisplay({ speedUnit: unit as SpeedUnit }), reset: () => selectDisplay({ speedUnit: defaultDisplaySettings.speedUnit }) }),
          choice({ id: 'altitudeUnit', label: t('settingsAltitudeUnit'), detail: t('settingsAltitudeUnitDetail'), disabled: noReason,
            options: altitudeUnits.map(value => ({ value, label: t(`settingsAltitudeUnit_${value}` as const) })),
            value: s.display.altitudeUnit, modified: s.display.altitudeUnit !== defaultDisplaySettings.altitudeUnit,
            set: unit => selectDisplay({ altitudeUnit: unit as AltitudeUnit }), reset: () => selectDisplay({ altitudeUnit: defaultDisplaySettings.altitudeUnit }) }),
        ] },
        { title: t('settingsSectionAccessibility'), rows: [
          { kind: 'slider', id: 'uiScale', label: t('settingsUiScale'), detail: t('settingsUiScaleDetail'), disabled: noReason,
            value: s.display.uiScale, min: uiScaleRange.min, max: uiScaleRange.max, step: uiScaleRange.step, format: value => `${value}%`,
            modified: s.display.uiScale !== defaultDisplaySettings.uiScale, set: uiScale => selectDisplay({ uiScale }), reset: () => selectDisplay({ uiScale: defaultDisplaySettings.uiScale }) },
          choice({ id: 'reducedMotion', label: t('settingsReducedMotion'), detail: t('settingsReducedMotionDetail'), disabled: noReason,
            options: [{ value: 'auto', label: t('settingsAutoSystem') }, { value: 'on', label: t('settingsOn') }, { value: 'off', label: t('settingsOff') }],
            value: s.display.reducedMotion, modified: s.display.reducedMotion !== defaultDisplaySettings.reducedMotion,
            set: reducedMotion => selectDisplay({ reducedMotion: reducedMotion as 'auto' | 'on' | 'off' }), reset: () => selectDisplay({ reducedMotion: defaultDisplaySettings.reducedMotion }) }),
        ] },
      ],
    },
  ]
}

/** Every row of a tab in display order (the order ↑ ↓ walks). */
export function tabRows(tab: SettingsTab): SettingsRow[] {
  return tab.sections.flatMap(section => section.rows)
}

/** The option a ← or → press selects, or null at the end of the list. Custom (-1) steps into the list. */
export function stepChoice(row: ChoiceRow, direction: -1 | 1): number | null {
  if (row.index < 0) return direction > 0 ? 0 : row.options.length - 1
  const next = row.index + direction
  return next >= 0 && next < row.options.length ? next : null
}

/** A slider value one step along, kept on the step grid and inside the range. */
export function stepSlider(row: SliderRow, direction: -1 | 1): number {
  const steps = Math.round((row.value - row.min) / row.step) + direction
  return Math.min(row.max, Math.max(row.min, Math.round((row.min + steps * row.step) * 1000) / 1000))
}
