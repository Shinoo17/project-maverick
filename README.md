# Project Maverick

React + TypeScript aircraft studio with P3 aircraft profiles and full armament and a playable P2 Playground. See [MASTER_PLAN.md](MASTER_PLAN.md) for the full game roadmap and [P2 implementation notes](docs/phase-2-playground.md) for the scope and validation of this slice.

## Run

Requires Node.js 22.12+.

```sh
npm install
npm run dev
```

Open http://127.0.0.1:5173/#/ for the hangar. Select Practice / Saltwind Range below the inspection panel and press Play, or open `#/flight` directly.

### Ground impacts

Falling wrecks and flying aircraft check the route between physics steps against the map’s terrain and solid structures. A crash at 30 m/s or more into the surface triggers an explosion at the point of contact. A lighter impact leaves the aircraft skidding along the surface under its remaining momentum. It can slide off a ledge, hit another obstacle or enter the water. A crash still ends the flight. Normal runway landings and the PvE respawn timer keep their existing rules.

### Weapon impacts

Cannon rounds kick up a short jet and a foam ring on water, or dust, debris and smoke on solid surfaces. Missiles burst on contact with land or water, throwing up a taller plume on water. These environmental bursts do no aircraft damage. Rounds and missiles can pass under bridges and through arch openings. The deck or roof blocks a missile’s proximity fuse.

### Skimming and water landings

Fly low over open water in Sea & Islands, Saltwind or Crimson Canyon. Keep the wings near level and ease the descent below 5 m/s. The wake widens behind the jet, and dipping a wingtip throws spray from that side. A gentle touch costs speed. Pull up to fly clear.

**Settings → Graphics → Effects → Water effects** controls the wake. High (default) draws fine spray and tracks other aircraft out to 1,800 m. Low reduces particle density and limits other aircraft to 550 m. The Low and Medium graphics presets use Low. Off clears the trails and leaves water contact, sound and sinking intact. With water effects and screen droplets enabled, a few beads cling to the lens as it comes back out of the water. They use the rain sprites and drain away even in clear weather.

During a fast pass, watch the reflections start to break up below 100 m. Foam appears below 40 m and spray below 25 m. Speed drives the spreading wake. Thrust, afterburner and the angle of each nozzle shape the narrower wash behind the engines. These distances are visual tuning targets.

Descending faster than 12 m/s, hitting nose-first or heavily banked, or slowing below 55 m/s horizontally at contact ends the flight. These limits use simulation speeds. A gentle ditch slides, rebounds slightly and floats briefly before the nose and low wing sink. A plunge carries the aircraft deeper on entry, then slows under water resistance. The sinking motion runs at the same rate even when little time remains before respawn. In open water the camera keeps your viewing direction, rises to a 45° view of the slide, then eases down to 10–12° as the aircraft sinks. You can see the submerged airframe through the ripples. Move the mouse during the shot to orbit the wreck without holding **C**. You can move the camera below the surface immediately wherever there is room above the bed. The camera keeps the angle you choose. A steep impact or a shot-down wreck throws up a heavier splash and dips below the surface sooner. The automatic camera follows underwater only near the end of the shot. The wreck and camera sample the same 3D bed, using Crimson Canyon’s river terrain and simulated depths based on the island reef and Saltwind shoreline and river channel. In shallow rivers and near tight shores the automatic camera stays above water. **Esc** skips to the respawn menu in free flight. PvE pilots respawn six seconds after death, including time spent falling.

### Crimson Canyon

In `#/flight`, choose **Map → Crimson Canyon**. Free flight starts facing east at 165 m. Fly level through the first sandstone arch and follow the turquoise river to the right across the Cathedral. Two side arches lead north and south into the outer canyons. For a runway start, choose Red Valley on the Arcade flight model via **Spawn → Runway**.

![The river below the western arch in Crimson Canyon](docs/images/crimson-canyon/echo-arch.jpg)

Two tributaries cut through the ridges. Try flying at 110 m above the water, in either direction.

- [Echo Creek](docs/images/crimson-canyon/echo-creek.jpg) branches left before the western arch. Follow it northeast [under the ridge](docs/images/crimson-canyon/inside-echo-creek.jpg) for about 990 m to reach the northern loop.
- [Cathedral Wash](docs/images/crimson-canyon/cathedral-wash.jpg) branches right in the central basin, beyond the western arch. Its narrower tunnel curves southeast for about 790 m towards the southern loop.

The 10 × 10 km square has an 8,000 m free-flight ceiling and a 3,000 m **PVE → Team Deathmatch** ceiling. The northern and southern detours each run about 10.1 km between the outer basins. The three basins reserve space for future Control Point play. The six arches, tunnel roofs and terrain are solid. Scattered boulders and shrubs are decorative.

### Sea & Islands

Open `#/flight`, select **Map → Sea & Islands** and start the flight. The approach from the west points east along the 2.8 km runway. Look left for the harbour, hangars and the three summit dishes. Bank left beyond the runway for the winding limestone passage to the northeast. The crescent lagoon and sand cay lie southwest of the airfield.

For a tighter [5.12 km run](docs/map-idea.md), approach the eastern chain from the south, heading north at about 105 m above sea level. Fly through Moon Gate, weave between the paired walls and climb to 285 m for High Eye.

The flying area is a 20 × 20 km square with an 8 km ceiling. The central 10 × 10 km contains the islands. Two ridgelines rise to about 1,180 m. The 22 Andaman models form the eastern chains, scattered headlands and shoreline rocks. GND, low-altitude warnings and collision use the same baked rock volumes at every LOD. Major buildings use simplified volumes. Trees, parked aircraft and dockside props are decorative. Lowering render scale below 100% reduces tree density, water detail and the number of detailed islands. The map also supports PVE Team Deathmatch.

The web assets in `public/andaman` (overview, `detail` and `lod1` rock levels with each shape's own normal and AO maps, shared textures) and collision data in `src/content/maps/andaman.json` ship with the project. The map warms all 22 shapes in the background and keeps them for the flight. Once the LOD1 file of a shape arrives, both cliff levels share its canopy, whose leaf cards turn into 3D crowns close up. Deploy the directories together: the GLBs refer to `../textures/` and to the maps next to them. To reimport them from a local `example/Andaman_DeepBase` kit, run `node scripts/prepare-andaman.mjs`; it also re-bakes the collision from the LOD1 rocks. Every rock base reaches below the seabed (S shapes 8 m deep, S02 15 m; `tests/karstBase.test.ts` checks every placement), and the underwater view of a water crash draws the karsts within about 110 m, clipped at the surface, so they stand on the bed.

Islands and karsts mask sensors: an aircraft behind terrain cannot be painted, seen, locked or tracked by a seeker, and missiles and rounds stop on the rock (`src/game/combat/sight.ts`). The match centre is over the karst passage.

### Saltwind Range

The original `flat-range` map ID now opens Saltwind. Turn left from the runway for the solar island and salt lake, right for the wind farm and fields, or follow the canyon river through the mesa to the delta. Follow the western inlet away from the lake to reach higher country. The terrain spans 57.3 × 41.0 km including shoreline and offshore islands. Open water continues beyond it.

Easy and Normal retain their original routes. Hard follows the river through 55 gates with a 44 m radius. Descend towards the first red arch and hold close to 100 m above the water in the canyon. The return bend into the salt lake is open for free flight. The new course tracks its best time separately from the old Hard layout. GND follows the terrain, including the tunnel floor when inside. Trees are scenery. Tower and turbine collisions use simplified volumes. Water uses a flat collision surface and animated shading. Rendering below 100% scale reduces distant tree and canyon detail and removes the finest water ripples.

`npm install` copies the two source aircraft from `model/` into the generated public asset directory and installs the matching Three.js Basis texture decoders locally. After replacing a source GLB, run `npm run assets:prepare`. Generated copies and decoder binaries are ignored by Git; keep the source GLBs with the project.

```sh
npm test
npm run build
npm run preview
```

## Foundation studio

- Select F-22 or Su-57 and inspect the actual GLB with orbit, zoom, camera presets and reset.
- F-22 exposes ten independent animation stages. Toggle forward/reverse from the current pose; pause/resume, reset and adjust speed.
- Su-57 has no embedded clips and shows an explicit empty state.
- Studio lighting, shadows, grid and optional camera rotation. Rendering sleeps when idle.
- Thai/English and the selected aircraft persist in versioned settings; corrupt/unavailable storage falls back safely.
- Mouse, touch and labeled keyboard-accessible camera buttons. Focus the scene for arrows, +/− and R.
- Asset loading/retry and explicit WebGL2-unavailable states.

## Code boundaries

| Directory | Owns |
| --- | --- |
| `src/app` | App shell, routes and selection/settings store |
| `src/content` | Typed aircraft registry, schema and validation |
| `src/game` | Serializable state, command/event contracts and headless fixed clock/runtime |
| `src/render` | Asset loading, per-instance model poses, animation mixer and studio cameras |
| `src/features/hangar` | Studio interaction and UI state |
| `src/platform` | Settings storage and WebGL capability detection |
| `src/locales` | Thai/English copy |
| `tests` | Runtime/content/storage and animation behavior checks |

Phase 1 adds a 60 Hz world / 120 Hz flight runtime, direct W/S acceleration with a short coast on release, a positional mouse stick that reads as a joystick on the glass, with the pointer angle setting the bank and a swirl around the gate rolling the aircraft, pitch/yaw/roll, Mouse + Keyboard and Keyboard-only presets, two chase camera roll modes, telemetry, pause/reset and terrain/boundary stops. Thai/English uses react-i18next. F-22 and Su-57 now resolve separate experimental flight/maneuver profiles; combat, bots and multiplayer follow in later phases. The hangar runs without starting a game session.

## P3 profiles and aircraft weapons

Flight tuning lives in one file per aircraft under `src/content/flight-profiles/`, with shared defaults and explicit PSM capability. Set `topSpeedKph` and `afterburnerTopSpeedKph` in displayed ARCADE km/h; the runtime converts them to simulation speed. Optional session `flightOverrides` change these limits without editing shared profiles.

Each aircraft also defines a `stall` block: speed/AoA entry and recovery thresholds,
remaining surface control, drag and transition times. Stall progressively costs
height and energy while preserving manual PSM/TVC control. Flight Lab shows its
severity, signed AoA and cause; player advisories explain how to recover.

The **Flight** tab controls the airframe and exhaust. **Weapons** inspects every supported weapon, including the gun: All shows every available model, and selecting a weapon isolates it or displays No model. Every aircraft automatically carries the full capacity of every weapon station; there is no loadout selector or saved preset. Runtime spawn, reset and replay use the same station definitions. F-22 carries 1 M61A2, 2 AIM-9 and 6 AIM-120; Su-57 carries 1 cannon, 2 IR training missiles and 4 radar training missiles. Firing remains a later phase; Su-57 missile identities are explicit game placeholders.

See [P3 implementation and remaining gates](docs/phase-3-aircraft-loadouts.md) for the branch audit, extension recipe, provenance and limitations. P3 is in progress: facts content, weapon geometry and asset LODs remain outstanding.

## P2 Playground

Choose a lesson in the flight briefing; it selects a suitable spawn. Hold **C + steer** inside the PSM speed band (65–115 m/s / 351–621 ARCADE km/h, ≥150 m altitude). C alone never pitches or brakes. Pull up then push down for Cobra, or pull farther for a 180° reversal; centre the stick, release C and use W to rebuild speed. Recovery preserves your chosen nose direction. Hold **Space + turn** for High-G, **X** to airbrake and **Shift** for afterburner. **R** resets; **P / Esc** pauses.

The flight HUD follows a transparent green fighter display: heading tape, scrolling speed/altitude tapes, world-projected pitch ladder, afterburner reserve (seconds and percent), vertical speed, engine/airbrake/High-G state, pitch, bank, path-load G and distance to the nearest training boundary. Speed retains the `ARCADE km/h` scale; altitude is metres AGL on the flat range, vertical speed is m/s. North is +X and east is +Z; positive pitch is nose-up and positive bank is right-wing-down. Heading/bank display `—` at the exact vertical singularity. The winged circle marks velocity direction and `+` marks the nose, independently of the pitch ladder. The glass is a canvas port of the reference implementation's HUD painter (`src/features/flight/hudPainter.ts`), redrawn from the interpolated pose every rendered frame with no React re-render; the speed tape brackets the PSM entry band and the status block carries ground clearance and boundary distance. Open `/hud-preview.html` to inspect the real instruments over a synthetic flight without WebGL or pointer lock (`?t=12` freezes time; also `?size=1280x672`, `?lang=en`, `?lesson=2`, `?lab`, `?warning`).

Flight Lab in Pause includes detailed telemetry, ×0.25/×0.5 time, single-step and replay JSON export (first 60 simulation seconds). `runFlightReplay` is the headless replay entry point. See [P2 scope, measured tuning and validation](docs/phase-2-playground.md).

## Weather

In Training, open **Weather** in the briefing or pause menu. Switching weather keeps the current flight. **Clearing** gives 20 seconds of rain followed by a 10-second transition to sunshine. Restarting starts the forecast over. Selecting another map loads that map's default.

Set `weather` on a `MapDefinition` or `MissionDefinition`. Use `'sunny'`, `'cloudy'`, `'rain'` or `'storm'` for a fixed forecast, or supply a timeline.

```ts
weather: {
  initial: 'rain',
  changes: [
    { at: 60, to: 'cloudy', duration: 15 },
    { at: 90, to: 'sunny', duration: 10 },
  ],
}
```

`at` is the start time in simulation seconds. Changes must be ordered and cannot overlap. Omit `duration` for an immediate change. The last state holds indefinitely. The future campaign launcher can pass `weatherForFlight(mission)` to `FlightScene`. It resolves the mission override, then map weather, then sunshine. [WeatherSystem](src/game/weather/WeatherSystem.ts) can also be sampled without a renderer.

**Settings → Graphics → Weather** controls rain streak quality, screen droplets and sun flare independently. Low flare shows a halo. High adds ghost reflections and a starburst. Reduced motion suppresses storm flashes. Weather affects visuals and vapor humidity only. Flight dynamics are unchanged.

Rain builds a rolling swell. Storms add faster, steeper waves with breaking crests. Tune `waveHeight` (amplitude multiplier) and `waveSpeed` (clock multiplier) in [waveSettings](src/render/water/waves.ts). Below 300 m a [camera-centred mesh](src/render/water/grid.ts) follows the FFT displacement from `example/ultra-water`. Crests and troughs taper into the original surface near banks, under the skimming aircraft and at the outer edge. Aircraft contact stays at sea level. Devices without floating-point render targets use the existing ripples with increased slope and speed.

Rain uses the original `example/rainny` simulation and drop sprites. [rainConfig.ts](src/render/weather/rainConfig.ts) carries the live demo settings from `main.js`, including the central flow origin `[0.5, 0.5]`, spread 0.55 and intensity 0.6. High uses the demo streak count. Low draws 40% of those streaks. The glass maps keep the reference aspect-adjusted pixel budget of 1280 × 800 to avoid overspawning on large displays. The aircraft speed supplies knots, and the flight clock drives the simulation and drying.

## Wing condensation

Open **Playground → DEV LAB → Vapor Lab** before takeoff or from the pause menu. The simulation stays paused while you inspect the current aircraft. Drag to orbit, scroll to zoom, and use Pause to freeze the flow. Choose one of seven scenarios or edit the eight Atmosphere controls. Temperature and relative humidity here are local readings at the selected altitude. Effects switches each available layer on or off and sets its strength from 0 to 200%. Debug shows the flow, emission points, vectors, intensity and projected wake. Esc returns to the briefing and discards inspection overrides.

**Settings → Graphics → Vapor effects** saves a quality level independently of exhaust, water and other effects. Off skips the player's vapor and disables vapor on other aircraft. High is the default.

| Quality | Layers | Samples | Width and height | Trails |
| --- | ---: | ---: | ---: | --- |
| Low | 5 | 952 | 50% | Current airflow |
| Medium | 8 | 2,476 | 65% | Recorded wingtip paths |
| High | 10 | 5,060 | 80% | Recorded paths and wake |
| Ultra | 10 | 7,240 | 100% | Full sampling and finer noise |

Low keeps chine vortices, wing condensation, wingtip vortices and both kinds of stabilizer vapor. Medium adds the leading edge, vortex breakdown and transient cloud. High and Ultra add separated flow and the longer aerodynamic wake. The one-shot transonic collar remains separate in flight on High and Ultra. Nearby bots retain their own limited volume pass.

The [configuration](src/render/vapor/config.ts) defines the presets, controls, layer lengths and sample budgets. [Local cooling](src/render/vapor/mistModel.ts) uses humidity, temperature, altitude, HUD speed, load, signed incidence and sideslip. [Aircraft stations](src/render/vapor/profile.ts) place the emitters on each model. Overlapping soft kernels fade against scene depth. A distance-sampled history follows each wingtip through turns. The effect is visual only and resets with the aircraft.

Open `/vapor-preview.html` for a standalone view with adjustable G, weather and a left/right intensity readout.

## Engine exhaust

F-22 and Su-57 have depth-clipped procedural exhaust in flight. F-22 has a soft elliptical glow recessed about 0.74 m inside each nozzle, with a yellow-orange hot center, orange-red edges and subtle animated heat. Warm cavity gas connects continuously to predominantly orange/gold afterburner flames with subtle pink-violet accents and warm standing shock diamonds. Its external plume uses a wide, flat cross-section and follows the existing 2D nozzle rig. Su-57 retains a recessed blue annular throat, amber inner sleeve and round orange/gold jets with stronger downstream turbulence. Engine power scales emission, plume width and length. The accepted afterburner state controls smooth ignition/extinction; dry power leaves the chamber visible with no external flame.

Heat refraction only samples the opaque background in the outer exhaust shear layer, before flame emission is added: maximum displacement is 0.4 physical pixels with a 16% blend, with no blur filter. The flame and diamonds are never distorted. Exhaust shares the existing scene color, depth and noise textures with condensation; each intersected nozzle uses 48 integration steps with afterburner, or 16 for dry exhaust. Pause, slow motion, single-step, reset and reduced motion follow the flight presentation clock.

Open `/exhaust-preview.html` for both real models, throttle/afterburner, nozzle/side/front views, F-22 vectoring, flow pause, light/dark backgrounds and simultaneous condensation. Placement and response live in `src/render/exhaust/profile.ts`; layered GLSL lives in `src/render/exhaust/shaders.ts`. See [implementation and validation](docs/exhaust-effects.md).

## Asset presentation

Source GLBs are unchanged. The registry excludes F-22's two detached bay fittings and Su-57's oversized `Nozzles_ORIG_backup`. Su-57 displays the stowed gear/probe variant and omits the prototype antenna. Both models are oriented to +X forward and normalized to a studio display length; this display scale is not the physical flight scale.

The animation rest-pose/static-track preparation is adapted from `example/F22`, under its MIT license. See [third-party notice](THIRD_PARTY_NOTICES.md). Model provenance and distribution rights remain with the supplied assets; the code license is not a model license.

Phase 3 uses **C** to open debug limiter permission. Angular response is allocated
from physical aero, geometry/thrust-based TVC and a separate low-speed control floor.
There is no generic powered PSM rate envelope. **W** requests dry power, **Shift**
requests afterburner and **X** adds drag independently; actual engine power spools.
The governor trims only base drag. F-22 has no commanded yaw TVC; Su-57 has coupled
yaw/roll TVC. Legacy labels/path grip remain until Phase 4; automatic breakout is not implemented.

Flight Lab shows requested/actual power, signed capacity, aero/TVC/floor/unmet allocation,
actual and coupled torque, actuator lag, nozzle targets and the controlled path-rate cap.
Its aircraft selector includes the Playground-only `f22-notvc` validation variant.
The player's default flight is now the arcade core ported from example/flight-control; see
[docs/flight-control-port.md](docs/flight-control-port.md).
