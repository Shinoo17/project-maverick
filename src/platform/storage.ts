import type { AircraftId, Locale } from '../content/schemas'
import { aircraft, getAircraft } from '../content/aircraft'
import { findMap } from '../content/maps'
import { arcadeModes, getArcadeStage, type ArcadeModeId } from '../content/arcade/modes'
import { isDifficulty, isPveModeId, teamSizeRange, type Difficulty, type PveModeId } from '../content/pve/modes'
import { defaultMouseSettings, parseMouseSettings, type MouseSettings } from '../game/control/mouseSettings'
import { cameraFovRange, defaultCameraSettings, parseCameraFov, parseCameraSettings, type CameraSettings } from '../game/camera/cameraSettings'
import { defaultKeyboardSettings, parseKeyboardSettings, type KeyboardSettings } from '../game/input/keyBindings'
import { defaultGraphicsSettings, parseGraphicsSettings, type GraphicsSettings } from '../render/graphicsSettings'
import { defaultAudioSettings, parseAudioSettings, type AudioSettings } from '../render/audio/audioSettings'
import { matchWeapons, type MatchWeapons } from '../game/match/config'
import { altitudeUnits, defaultUnits, speedUnits, type Units } from './units'

/** The modes on Select Mode, in their order there. */
export const selectedModes = ['campaign', 'pve', 'arcade', 'training'] as const
export type SelectedMode = typeof selectedModes[number]
export type ReducedMotionPreference = 'auto' | 'on' | 'off'

/** Interface choices: the units on the HUD, menu text size and motion. */
export interface DisplaySettings extends Units {
  /** Percent. Scales menu overlays and the flight pause dialog, not the HUD glass. */
  uiScale: number
  reducedMotion: ReducedMotionPreference
}
export const uiScaleRange = { min: 80, max: 120, step: 10, default: 100 } as const
export const defaultDisplaySettings: Readonly<DisplaySettings> = { ...defaultUnits, uiScale: uiScaleRange.default, reducedMotion: 'auto' }

export function parseDisplaySettings(value: unknown): DisplaySettings {
  const data = isRecord(value) ? value : {}
  const scale = typeof data.uiScale === 'number' && Number.isFinite(data.uiScale)
    ? Math.min(uiScaleRange.max, Math.max(uiScaleRange.min, Math.round(data.uiScale / uiScaleRange.step) * uiScaleRange.step)) : uiScaleRange.default
  const reducedMotion = data.reducedMotion === 'on' || data.reducedMotion === 'off' ? data.reducedMotion : 'auto'
  return {
    speedUnit: speedUnits.find(unit => unit === data.speedUnit) ?? defaultUnits.speedUnit,
    altitudeUnit: altitudeUnits.find(unit => unit === data.altitudeUnit) ?? defaultUnits.altitudeUnit,
    uiScale: scale, reducedMotion,
  }
}

/** The window size the menu layouts are drawn for at 100%. */
const uiBaseSize = { width: 1280, height: 720 }
/**
 * The zoom actually used. Shrinking always applies. Enlarging only goes as far as the
 * window has room beyond the 1280 × 720 layout, so 120% needs a window of about 1536 × 864.
 */
export function effectiveUiScale(uiScale: number, width: number, height: number): number {
  const wanted = uiScale / 100
  if (wanted <= 1) return wanted
  const room = Math.min(width / uiBaseSize.width, height / uiBaseSize.height)
  return Math.max(1, Math.min(wanted, room))
}

/** Auto follows the system setting; On and Off override it. */
export function resolveReducedMotion(preference: ReducedMotionPreference, systemPrefersReduced: boolean): boolean {
  return preference === 'auto' ? systemPrefersReduced : preference === 'on'
}

/** Last PVE Setup choices. Bot aircraft lists hold one entry per possible slot. */
export interface PveSetup {
  modeId: PveModeId
  mapId: string
  teamSize: number
  difficulty: Difficulty
  allyAircraft: AircraftId[]
  enemyAircraft: AircraftId[]
  /** What every aircraft in the match may shoot (doc 23 D21). */
  weapons: MatchWeapons
  /** TDM score limit per pilot; the team limit is this × team size. */
  killsPerPilot: KillsPerPilot
}
/** Score limit presets offered on PVE Setup (doc 23 D21). */
export const killsPerPilotOptions = [3, 5, 10] as const
export type KillsPerPilot = typeof killsPerPilotOptions[number]

/** Last Arcade choice. `stageId` always belongs to `modeId`. */
export interface ArcadeSetup {
  modeId: ArcadeModeId
  stageId: string
}

/**
 * Fields added after v1 (`controls` in MR1; `callsign`, `selectedMode` and
 * `pveSetup` in P3b; `camera` with the camera styles; `cameraFov`, `keyboard`,
 * `graphics` and `display` with the Settings page; `audio` with the flight sounds; `arcadeSetup`
 * with the Arcade screen) read as their defaults from an older blob, so no bump.
 */
export interface Settings {
  version: 1
  aircraftId: AircraftId
  locale: Locale
  controls: MouseSettings
  camera: CameraSettings
  /** Base vertical field of view in degrees. */
  cameraFov: number
  keyboard: KeyboardSettings
  graphics: GraphicsSettings
  display: DisplaySettings
  audio: AudioSettings
  callsign: string
  selectedMode: SelectedMode
  pveSetup: PveSetup
  arcadeSetup: ArcadeSetup
}

export const defaultPveSetup: PveSetup = {
  modeId: 'tdm', mapId: 'flat-range', teamSize: 1, difficulty: 'normal',
  allyAircraft: ['su57', 'f22', 'su57', 'f22'], enemyAircraft: ['su57', 'f22', 'su57', 'f22', 'su57'], weapons: 'full', killsPerPilot: 10,
}
export const defaultArcadeSetup: ArcadeSetup = { modeId: arcadeModes[0].id, stageId: arcadeModes[0].stages[0].id }
export const defaultSettings: Settings = {
  version: 1, aircraftId: 'f22', locale: 'th', controls: { ...defaultMouseSettings }, camera: { ...defaultCameraSettings },
  cameraFov: cameraFovRange.default, keyboard: defaultKeyboardSettings, graphics: defaultGraphicsSettings, display: defaultDisplaySettings,
  audio: defaultAudioSettings, callsign: 'VIPER 1-1', selectedMode: 'pve', pveSetup: defaultPveSetup, arcadeSetup: defaultArcadeSetup,
}
const STORAGE_KEY = 'maverick.settings'
const maxCallsignLength = 16

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isAircraftId = (value: unknown): value is AircraftId =>
  typeof value === 'string' && aircraft.some(entry => entry.id === value)

/** Keeps each valid slot and replaces bad or missing ones with the default. */
function parseAircraftSlots(value: unknown, fallback: AircraftId[]): AircraftId[] {
  const list = Array.isArray(value) ? value : []
  return fallback.map((defaultId, index) => isAircraftId(list[index]) ? list[index] : defaultId)
}

export function parsePveSetup(value: unknown): PveSetup {
  if (!isRecord(value)) return defaultPveSetup
  const d = defaultPveSetup
  const teamSize = typeof value.teamSize === 'number' && Number.isInteger(value.teamSize)
    && value.teamSize >= teamSizeRange.min && value.teamSize <= teamSizeRange.max ? value.teamSize : d.teamSize
  return {
    modeId: isPveModeId(value.modeId) ? value.modeId : d.modeId,
    // A removed map falls back to the default instead of breaking PLAY.
    mapId: typeof value.mapId === 'string' && findMap(value.mapId)?.pveModes.length ? value.mapId : d.mapId,
    teamSize,
    difficulty: isDifficulty(value.difficulty) ? value.difficulty : d.difficulty,
    allyAircraft: parseAircraftSlots(value.allyAircraft, d.allyAircraft),
    enemyAircraft: parseAircraftSlots(value.enemyAircraft, d.enemyAircraft),
    weapons: matchWeapons.includes(value.weapons as MatchWeapons) ? value.weapons as MatchWeapons : d.weapons,
    killsPerPilot: killsPerPilotOptions.includes(value.killsPerPilot as KillsPerPilot) ? value.killsPerPilot as KillsPerPilot : d.killsPerPilot,
  }
}

/** An unknown mode gives the default; an unknown stage gives the mode's first one. */
export function parseArcadeSetup(value: unknown): ArcadeSetup {
  const data = isRecord(value) ? value : {}
  const mode = arcadeModes.find(item => item.id === data.modeId)
  if (!mode) return defaultArcadeSetup
  return { modeId: mode.id, stageId: getArcadeStage(mode, String(data.stageId)).id }
}

export function parseCallsign(value: unknown): string {
  if (typeof value !== 'string') return defaultSettings.callsign
  const trimmed = value.trim().slice(0, maxCallsignLength)
  return trimmed || defaultSettings.callsign
}

export function parseSettings(raw: string | null): Settings {
  try {
    const value: unknown = JSON.parse(raw ?? 'null')
    if (!isRecord(value) || value.version !== 1) return defaultSettings
    const aircraftId = typeof value.aircraftId === 'string' ? getAircraft(value.aircraftId).id : 'f22'
    const selectedMode: SelectedMode = selectedModes.find(mode => mode === value.selectedMode) ?? 'pve'
    return {
      version: 1, aircraftId, locale: value.locale === 'en' ? 'en' : 'th', controls: parseMouseSettings(value.controls), camera: parseCameraSettings(value.camera),
      cameraFov: parseCameraFov(value.cameraFov), keyboard: parseKeyboardSettings(value.keyboard),
      graphics: parseGraphicsSettings(value.graphics), display: parseDisplaySettings(value.display), audio: parseAudioSettings(value.audio),
      callsign: parseCallsign(value.callsign), selectedMode, pveSetup: parsePveSetup(value.pveSetup),
      arcadeSetup: parseArcadeSetup(value.arcadeSetup),
    }
  } catch { return defaultSettings }
}

export function loadSettings(): Settings {
  try { return parseSettings(localStorage.getItem(STORAGE_KEY)) } catch { return defaultSettings }
}
export function saveSettings(settings: Settings) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)) } catch { /* Private/storage-restricted browsing still works in memory. */ }
}
