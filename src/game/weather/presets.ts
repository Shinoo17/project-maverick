/*
The weather presets, ported from example/Strata-Weather-Integration.md; `light-rain` is the game's own. Plain numbers, no
renderer. The player only ever picks a preset by name. Single values can be changed on top of
one through tuning.ts, as the Studio's Weather page does.
*/
export const weatherKinds = [
  'clear', 'partly-cloudy', 'overcast', 'pre-rain', 'light-rain', 'rain', 'heavy-rain',
  'thunderstorm', 'post-rain', 'fog', 'snow', 'blizzard', 'sandstorm',
] as const
export type WeatherKind = typeof weatherKinds[number]

/** The order of each preset row. */
export const weatherKeys = [
  'cover', 'density', 'base', 'thick', 'scale', 'rain', 'humidity', 'fog', 'visibility',
  'wind', 'turb', 'evolve', 'sheet', 'storm', 'bow', 'bank', 'ice', 'sand',
] as const
export type WeatherKey = typeof weatherKeys[number]

/**
What the air is like at one moment.
- `cover`, `density`, `scale`, `humidity`, `fog`, `turb`, `evolve`: percent.
- `base`, `thick`: cloud base and thickness in metres. Each map moves the base (src/render/weather/mapAir.ts).
- `rain`: everything that falls or blows, percent. `ice` and `sand` are the shares of it that are
  snow and dust, 0–1; the rest is rain.
- `visibility`: km, a term of the haze equation and not a promise of what can be seen.
- `wind`: km/h. The heading is the flight's own (render/weather/wind.ts), not the example's.
- `sheet`, `storm`, `bow`, `bank`: 0–1. Layered cloud, storm towers, rainbow, and the share of the
  haze that lies near the ground.
*/
export type WeatherState = Record<WeatherKey, number>

const rows: Record<WeatherKind, readonly number[]> = {
  clear: [6, 38, 3000, 900, 105, 0, 21, 4, 100, 12, 10, 60, .03, 0, 0, 0, 0, 0],
  'partly-cloudy': [38, 94, 2950, 2900, 100, 0, 36, 6, 90, 42, 26, 100, .05, 0, 0, 0, 0, 0],
  overcast: [93, 85, 2310, 1850, 146, 0, 74, 23, 30, 33, 20, 77, .96, .05, 0, .04, 0, 0],
  'pre-rain': [88, 109, 2220, 3400, 119, 5, 85, 32, 22, 69, 47, 108, .74, .44, 0, .085, 0, 0],
  'light-rain': [90, 92, 2290, 2100, 135, 22, 88, 32, 22, 36, 30, 86, .92, .08, 0, .1, 0, 0],
  rain: [91, 99, 2270, 2400, 126, 43, 91, 38, 16, 43, 41, 96, .88, .16, 0, .14, 0, 0],
  'heavy-rain': [99, 126, 2070, 3450, 144, 92, 98, 64, 7, 84, 73, 136, .98, .38, 0, .26, 0, 0],
  thunderstorm: [96, 141, 2090, 4600, 141, 96, 99, 57, 9, 119, 92, 160, .72, 1, 0, .18, 0, 0],
  'post-rain': [45, 72, 2300, 2020, 94, 6, 88, 30, 40, 21, 20, 66, .18, 0, 1, .14, 0, 0],
  fog: [24, 64, 3480, 1100, 161, 0, 100, 96, 3, 9, 14, 35, .27, 0, 0, 1, 0, 0],
  snow: [86, 84, 2390, 1920, 123, 64, 84, 36, 17, 17, 28, 62, .8, .02, 0, .24, 1, 0],
  blizzard: [98, 124, 2020, 3050, 155, 100, 96, 81, 4, 112, 97, 140, .96, .15, 0, .86, 1, 0],
  sandstorm: [31, 73, 3630, 1820, 172, 92, 14, 87, 5, 96, 88, 138, .26, .08, 0, .95, 0, 1],
}

export const weatherPresets = Object.fromEntries(weatherKinds.map(kind =>
  [kind, Object.freeze(Object.fromEntries(weatherKeys.map((key, i) => [key, rows[kind][i]])))],
)) as Record<WeatherKind, Readonly<WeatherState>>
