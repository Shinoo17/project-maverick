# Project Maverick

Desktop flight game built with React, TypeScript and Three.js. Fly the F-22 or Su-57 in Training or play Team Deathmatch with bots from 1v1 to 5v5. The Campaign screen previews missions. See the [Thai documentation](docs/README.md) and [roadmap](MASTER_PLAN.md).

## Run

Use Node.js 22.12+ and a WebGL2 browser. If dependencies and local assets are already prepared, run `npm run dev`. For a fresh checkout, fetch Git LFS assets and supply the [local models](docs/game-design/13-assets.md) first.

- Place `F22_compact.glb` and `SU57_compact.glb` in `model/`. The install script copies them to `public/assets/aircraft/` and installs the Three.js Basis decoders in `public/basis/`. Run `npm run assets:prepare` after replacing an aircraft.
- Place `AIM9_compact.glb` and `AIM120_compact.glb` directly in `public/assets/missile/`. The install script handles aircraft and decoders only.

```sh
npm ci
npm run dev
```

Open http://127.0.0.1:5173/#/ for Home. Press **M → 4** for Training (`#/flight`), **M → 2** for [PVE Setup](docs/game-design/09-offline.md) or **H** for the [Hangar](docs/game-design/06-hangar.md). Enter launches the saved mode. The default is a 1v1 match on Saltwind Range.

## Flight controls

Use W/S for speed, Shift for afterburner and X for the airbrake. Hold Space and steer for PSM. Hold C for free look or R to look back. V cycles cameras, M switches input preset and L toggles the aim limit. G operates the landing gear in Arcade training on [maps with runways](docs/game-design/24-takeoff-landing.md). P or Esc pauses the game.

Fire the gun with left click or J. T cycles targets. Select an available missile station with the number keys, wait for a lock and launch with right click or K. F releases flares and chaff together. See [all default bindings](docs/flight-control-port.md) and [combat](docs/game-design/07-weapons-and-damage.md).

In [Playground](docs/game-design/10-playground.md), use the briefing or pause menu to set the map, weather, spawn and opponent. Dev Lab offers flight telemetry, slow motion, single-step, replay export and camera comparisons. The default flight core is Arcade.

## Flight and maps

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

The 10 × 10 km square has a 20,000 m Playground ceiling and a 3,000 m **PVE → Team Deathmatch** ceiling. The northern and southern detours each run about 10.1 km between the outer basins. The six arches, tunnel roofs and terrain are solid. Scattered boulders and shrubs are decorative.

### Sea & Islands

Open `#/flight`, select **Map → Sea & Islands** and start the flight. The approach from the west points east along the 2.8 km runway. Look left for the harbour, hangars and the three summit dishes. Bank left beyond the runway for the winding limestone passage to the northeast. The crescent lagoon and sand cay lie southwest of the airfield.

For a tighter [5.12 km run](docs/map-idea.md), approach the eastern chain from the south, heading north at about 105 m above sea level. Fly through Moon Gate, weave between the paired walls and climb to 285 m for High Eye.

The flying area is a 20 × 20 km square with a 20 km ceiling in the Playground and 8 km in matches. The central 10 × 10 km contains the islands. Two ridgelines rise to about 1,180 m. The 22 Andaman models form the eastern chains, scattered headlands and shoreline rocks. GND, low-altitude warnings and collision use the same baked rock volumes at every LOD. Major buildings use simplified volumes. Trees, parked aircraft and dockside props are decorative. Lowering render scale below 100% reduces tree density, water detail and the number of detailed islands. The map also supports PVE Team Deathmatch.

The web assets in `public/andaman` (overview, `detail` and `lod1` rock levels with each shape's own normal and AO maps, shared textures) and collision data in `src/content/maps/andaman.json` ship with the project. The map warms all 22 shapes in the background and keeps them for the flight. Once the LOD1 file of a shape arrives, both cliff levels share its canopy, whose leaf cards turn into 3D crowns close up. Deploy the directories together: the GLBs refer to `../textures/` and to the maps next to them. To reimport them from a local `example/Andaman_DeepBase` kit, run `node scripts/prepare-andaman.mjs`; it also re-bakes the collision from the LOD1 rocks. Every rock base reaches below the seabed (S shapes 8 m deep, S02 15 m; `tests/karstBase.test.ts` checks every placement), and the underwater view of a water crash draws the karsts within about 110 m, clipped at the surface, so they stand on the bed.

Islands and karsts mask sensors: an aircraft behind terrain cannot be painted, seen, locked or tracked by a seeker, and missiles and rounds stop on the rock (`src/game/combat/sight.ts`). The match centre is over the karst passage.

### Saltwind Range

Saltwind uses the map ID `flat-range`. Turn left from the runway for the solar island and salt lake, right for the wind farm and fields, or follow the canyon river through the mesa to the delta. Follow the western inlet away from the lake to reach higher country. The terrain spans 57.3 × 41.0 km including shoreline and offshore islands. Open water continues beyond it.

Easy and Normal run over open terrain. Hard follows the river through 55 gates with a 44 m radius. Descend towards the first red arch and hold close to 100 m above the water in the canyon. The return bend into the salt lake is open for free flight. Each course tracks its best time locally. GND follows the terrain, including the tunnel floor when inside. Trees are scenery. Tower and turbine collisions use simplified volumes. Water contact uses a flat surface under the rendered waves. Rendering below 100% scale reduces distant tree and canyon detail and removes the finest water ripples.

## Development

```sh
npm test
npm run typecheck
npm run build
npm run preview
```

See [architecture](docs/game-design/01-architecture.md) and [test coverage](docs/game-design/17-quality-and-balance.md). Open `#/studio` directly for the developer's Studio: maps, weather, exhaust and vapor, and models. The [HUD and effects guide](docs/game-design/12-hud-and-feedback.md) lists the standalone previews.

## Weather

In Training, open **Weather** in the briefing or pause menu and pick the day (3 presets), the time (8) and the weather (12). Changes keep the current flight and come in gradually over 30 seconds of flight; picked before take-off, they are there at once. **Clearing** gives 20 seconds of rain followed by a 10-second transition to a partly cloudy sky. Restarting starts the forecast over. Selecting another map loads that map's default.

Set `weather` on a `MapDefinition` or `MissionDefinition`. Use one of the [presets](src/game/weather/presets.ts), such as `'partly-cloudy'` or `'thunderstorm'`, or supply a timeline. `daytime` on a map names the day and time its light was made in.

```ts
weather: {
  initial: 'rain',
  changes: [
    { at: 60, to: 'overcast', duration: 15 },
    { at: 90, to: 'clear', duration: 10 },
  ],
}
```

`at` is the start time in simulation seconds. Changes must be ordered and cannot overlap. Omit `duration` for an immediate change. The last state holds indefinitely. `weatherForFlight` resolves the mission override, then map weather, then `'partly-cloudy'`. [WeatherSystem](src/game/weather/WeatherSystem.ts) can also be sampled without a renderer.

**Settings → Graphics → Weather** controls clouds and fog, rain streak quality, screen droplets and sun flare independently. Low flare shows a halo. High adds ghost reflections and a starburst. Reduced motion suppresses storm flashes. Weather affects visuals and vapor humidity only. Flight dynamics, sensors and bots are unchanged. The [weather guide](docs/game-design/22-environment-and-maps.md) lists the files, the GPU cost of each cloud level and the seam for a future Dev page.

[Wave settings](src/render/water/waves.ts) blend wind, wave height and speed across the weather presets. A [camera-centred mesh](src/render/water/grid.ts) follows the FFT displacement below 300 m. Water contact uses the simulation surface. [Wind](src/render/weather/wind.ts) also drives foam streaks, clouds, their shadows and rain.

[Rain settings](src/render/weather/rainConfig.ts) include the central flow origin `[0.5, 0.5]`, spread 0.55 and intensity 0.6. High uses the demo streak count. Low draws 40% of those streaks. The glass maps keep the reference aspect-adjusted pixel budget of 1280 × 800 to avoid overspawning on large displays. The aircraft speed supplies knots, and the flight clock drives the simulation and drying.

## Wing condensation

Open **Training → DEV LAB → Vapor Lab** before takeoff or from the pause menu. The simulation stays paused while you inspect the current aircraft. Drag to orbit, scroll to zoom, and use Pause to freeze the flow. Choose one of seven scenarios or edit the eight Atmosphere controls. Temperature and relative humidity here are local readings at the selected altitude. Effects switches each available layer on or off and sets its strength from 0 to 200%. Debug shows the flow, emission points, vectors, intensity and projected wake. Esc returns to the briefing and discards inspection overrides.

**Settings → Graphics → Vapor effects** saves a quality level independently of exhaust, water and other effects. Off skips the player's vapor and disables vapor on other aircraft. High is the default.

| Quality | Layers | Samples | Width and height | Trails |
| --- | ---: | ---: | ---: | --- |
| Low | 5 | 952 | 50% | Current airflow |
| Medium | 8 | 2,476 | 65% | Recorded wingtip paths |
| High | 10 | 5,060 | 80% | Recorded paths and wake |
| Ultra | 10 | 7,240 | 100% | Full sampling and finer noise |

Low keeps chine vortices, wing condensation, wingtip vortices and both kinds of stabilizer vapor. Medium adds the leading edge, vortex breakdown and transient cloud. High and Ultra add separated flow and the longer aerodynamic wake. The one-shot transonic collar remains separate in flight on High and Ultra. Nearby bots retain their own limited volume pass.

The [configuration](src/render/vapor/config.ts) defines the presets, controls, layer lengths and sample budgets. [Local cooling](src/render/vapor/mistModel.ts) uses humidity, temperature, altitude, HUD speed, load, signed incidence and sideslip. [Aircraft stations](src/render/vapor/profile.ts) place the emitters on each model. Overlapping soft kernels fade against scene depth. A distance-sampled history follows each wingtip through turns. The effect is visual only and resets with the aircraft.

Open `/vapor-preview.html` for a standalone view with adjustable G, weather and a left/right intensity readout. See the [Vapor Lab guide](docs/vapor-overhaul-plan.md).

## Engine exhaust

[JetExhaust](src/render/exhaust/JetExhaust.ts) attaches layered flames to each moving nozzle. [SIM_FX](src/render/exhaust/style.ts) supplies the default appearance. High quality enables heat haze on devices with floating-point render targets. Open `/exhaust-preview.html` to compare aircraft and nozzle motion. See [exhaust implementation and validation](docs/exhaust-effects.md).

## Asset presentation

Source GLBs are unchanged. The registry excludes F-22's two detached bay fittings and Su-57's oversized `Nozzles_ORIG_backup`. The Su-57 starts with its probe stowed and omits the prototype antenna. Its flight rig swaps gear meshes as the wheels deploy. Both models are oriented to +X forward and normalized to a studio display length; this display scale is not the physical flight scale.

The animation rest-pose/static-track preparation is adapted from `example/F22`, under its MIT license. See [third-party notice](THIRD_PARTY_NOTICES.md). Model provenance and distribution rights remain with the supplied assets; the code license is not a model license.
