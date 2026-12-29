import { crimsonElevation } from '../content/maps/crimson'
import type { FlightCoreId } from '../game/flight/core'
import { waterLevel } from '../game/flight/terrain'
import type { WaterMap } from '../game/flight/water'
import { alpsLakeNear } from '../content/maps/alpsWorld'
import { fallsMist, fallsWaterNear } from '../content/maps/fallsWorld'
import { memo, Suspense, use, useEffect, useMemo, useRef, type RefObject } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { MathUtils, Box3, Group, PerspectiveCamera, Quaternion, Vector3 } from 'three'
import { AssetLoaderProvider, useAircraftAsset } from './aircraft/assetLoader'
import { buildFlightModel } from './aircraft/flightModel'
import { frameImpact, impactEntry } from './water/impact'
import { createUnderwater } from './water/underwater'
import { createBuoys } from './water/buoys'
import { buildMergedFlightModel, mergeStaticParts } from './aircraft/mergedFlightModel'
import type { VaporAircraft } from './vapor/BotVaporPass'
import { flightVaporConditions } from './vapor/conditions'
import { ownMaterials, SkyEnvironment } from './aircraft/skyEnvironment'
import { DroneWrecks, MatchAircraft, TargetDrone, type MatchSlotModel, type SlotView, type WreckModels } from './TargetDrone'
import { createCombatEffects } from './vfx/combatEffects'
import { HitboxWireframe } from './HitboxWireframe'
import { createTracers } from './tracers'
import { createSpeedStreaks } from './speedStreaks'
import { createGlidePath } from './glidePath'
import { between, createGunnery } from './gunneryFrame'
import { createSpawnShield, OWN_SHIELD } from './spawnShield'
import { createMatchTones } from './matchTones'
import { slotId } from '../game/match/config'
import type { IffMark } from '../features/flight/iffSymbols'
import { radarFrame } from './radarFrame'
import { createLockFrame } from './lockFrame'
import { createLockTone } from './lockTone'
import { createAudioMixer } from './audio/mixer'
import { createFlightSound } from './audio/flightSound'
import { createWeatherSound } from './audio/weatherSound'
import { MissileModels, placeMissiles, type MissilePool } from './MissileModels'
import { distanceScale, zoomShare } from './targetVisibility'
import { aimAssist, withAimAssist } from '../game/combat/aimAssist'
import { createGunLock, releaseGunLock, stepGunLock, trackGoal } from '../game/combat/gunLock'
import { cursorRay } from '../game/control/Instructor'
import { gunMountOf } from '../game/combat/gunSolution'
import { getAircraft, modelUrl } from '../content/aircraft'
import type { AircraftId } from '../content/schemas'
import { GameRuntime } from '../game/runtime/GameRuntime'
import type { AircraftState, Vec3, WorldState } from '../game/state/WorldState'
import type { FlightSession } from '../features/flight/session'
import { FlightCamera } from './FlightCamera'
import { ChaseCamera } from './ChaseCamera'
import type { CameraRig } from './cameraRig'
import { WORLD_STEP } from '../game/runtime/clock'
import { ArcadeCamera } from './ArcadeCamera'
import type { DayTime } from '../game/weather/daytime'
import type { WeatherConfig } from '../game/weather/WeatherSystem'
import { FlightWeather } from './weather/FlightWeather'
import { mapLight } from './weather/mapAir'
import { flightToneMapping } from './weather/grade'
import { MapEnvironment } from './maps/MapEnvironment'
import { loadAlpsAssets } from './maps/alps/AlpsValley'
import { loadFallsAssets } from './maps/falls/WorldsendFalls'
import { loadIslandAssets } from './maps/island/AlpineIsland'
import { CourseRings } from './range/CourseRings'
import { findMap } from '../content/maps'
import { islandElevation, islandWaterNear } from '../content/maps/islandWorld'
import { rangeElevation } from '../content/maps/saltwind'
import { FlightEffects } from './FlightEffects'
import { createFlightRig } from './aircraft/flightRig'
import { bayDoorNodes, createBayDoors, type BayDoors } from './aircraft/bayDoors'
import { createLandingGear, gearNodes, type LandingGear } from './aircraft/landingGear'
import type { HudDriver } from '../features/flight/FlightInstruments'
import type { RadarDriver } from '../features/flight/RadarScope'
import type { RwrDriver } from '../features/flight/RwrScope'
import { createRwrFrame } from './rwrFrame'
import type { GraphicsSettings } from './graphicsSettings'
import { useCanvasDpr } from './useCanvasDpr'
import type { AudioSettings } from './audio/audioSettings'
import { measureFrame, placeStudioCamera, skyClock, tunnelFlight } from './studio/studioView'
import { applyCoreTuning } from '../features/flight/coreTuning'
import { matchSessionConfig } from '../features/flight/matchSession'
import type { MatchState } from '../game/match/match'

export type FlightIndicators = { stick: RefObject<HTMLDivElement | null>; gate?: RefObject<HTMLDivElement | null>; hud: RefObject<HudDriver | null>; radar?: RefObject<RadarDriver | null>; rwr?: RefObject<RwrDriver | null>; fps?: RefObject<HTMLElement | null> }
interface Props { weather: WeatherConfig; when?: DayTime; /** The moon is to cover the sun. */ eclipse?: boolean; /** Seconds it takes to, instead of ECLIPSE_SECONDS: for a mission. */ eclipseSeconds?: number; /** Height of the snow line, metres; undefined = the map's own. */ snowLine?: number; indicators: FlightIndicators; aircraftId: AircraftId; mapId: string; flightCore: FlightCoreId; session: FlightSession; running: boolean; targetDrone: boolean; graphics: GraphicsSettings; audio: AudioSettings; onReady: () => void; onTelemetry: (state: AircraftState, tick: number, match: MatchState | null, water: boolean) => void; onDown: () => void }
/** Far plane, metres. The ground fades out over the last half of it, so the view must grow as the jet climbs. */
const VIEW_FAR = 14_000
const viewFar = (altitude: number) => Math.max(VIEW_FAR, altitude * 2.6)
/** Simulation seconds the player's wreck lies burning on the ground before the menu comes up. */
const DOWN_SETTLE = 1.5
function FlightWorld({ aircraftId, mapId, flightCore, session, running, targetDrone, audio, onReady, onTelemetry, onDown, indicators, weather, when, eclipse = false, eclipseSeconds, snowLine, atmosphere }: Props & { atmosphere: FlightWeather }) {
  // The simulation reads this map's ground, so no flight is built before it is in.
  if (findMap(mapId)?.world?.alps) use(loadAlpsAssets())
  if (findMap(mapId)?.world?.falls) use(loadFallsAssets())
  if (findMap(mapId)?.world?.island) use(loadIslandAssets())
  const saltwind = findMap(mapId)?.world?.canyon
  const crimson = findMap(mapId)?.world?.crimson
  const definition = getAircraft(aircraftId)
  const asset = useAircraftAsset(modelUrl(definition))
  // The chase camera ported from example/flight-control (ArcadeCamera) flies every core. Flight Lab
  // can still pick the FR2 rewrite camera or the legacy one for comparison. `?driftCamera` (the
  // fixed diagnostic view) is the legacy rig's.
  const diagnosticView = useMemo(() => new URLSearchParams(window.location.search).has('driftCamera'), [])
  const legacyRig = useMemo(() => new FlightCamera(diagnosticView), [diagnosticView])
  const chaseRig = useMemo(() => new ChaseCamera(), [])
  const arcadeRig = useMemo(() => new ArcadeCamera(), [])
  // The chase shot without shake or free look, which the mouse aims through.
  const steadyView = useMemo(() => new PerspectiveCamera(), [])
  const activeRig = useRef<CameraRig | null>(null)
  const showHitboxes = useMemo(() => new URLSearchParams(window.location.search).has('hitboxes'), [])
  // The latest whole-world snapshot, for views of other entities (the target drone).
  const world = useRef<WorldState | null>(null)
  // The snapshot before the last tick, for drawing the drone between ticks like the player.
  const previousWorld = useRef<WorldState | null>(null)
  // The last tick's hit points by round id, for tracers of rounds removed on that tick.
  const endedHits = useRef<{ tick: number; points: Map<number, Vec3> }>({ tick: -1, points: new Map() })
  const drone = useRef<Group>(null), droneModel = useRef<Group>(null)
  const missilePool = useRef<MissilePool | null>(null)
  const takeSnapshot = (runtime: GameRuntime) => { world.current = runtime.snapshot(); return world.current.aircraft[0] }
  const group = useRef<Group>(null)
  const elapsed = useRef(0), reset = useRef(-1)
  const rigTick = useRef(-1)
  const waterPullback = useRef(0)
  const impactView = useRef<ReturnType<typeof impactEntry> | null>(null)
  // The Studio's camera last frame: coming back to the flight's own, the rig starts afresh.
  const studioCamera = useRef('game')
  // The sky it drew last, to start another one at once.
  const studioSky = useRef<readonly unknown[]>([])
  const previous = useRef<AircraftState | null>(null), current = useRef<AircraftState | null>(null)
  const wasRunning = useRef(false), fps = useRef({ frames: 0, since: -1 })
  // When the menu comes up after the player's death (simulation seconds): once the wreck is down, or at once off the map.
  const downAt = useRef<number | null>(null), downed = useRef(false)
  const invalidate = useThree(state => state.invalidate)
  const gl = useThree(state => state.gl)
  useEffect(() => { invalidate() }, [weather, when, eclipse, snowLine, invalidate])
  const model = useMemo(() => buildFlightModel(asset, definition), [asset, definition])
  const underwater = useMemo(() => createUnderwater(buildMergedFlightModel(asset, definition), atmosphere.uniforms), [asset, definition, atmosphere])
  useEffect(() => () => underwater.dispose(), [underwater])
  const buoys = useMemo(() => createBuoys(findMap(mapId)?.world as WaterMap ?? {}, atmosphere.uniforms, underwater.medium), [mapId, atmosphere, underwater])
  useEffect(() => { underwater.scene.add(buoys.below); return () => { buoys.below.removeFromParent(); buoys.dispose() } }, [underwater, buoys])
  const diagnosticBounds = useMemo(() => new Box3().setFromObject(model), [model])
  const updateRig = useMemo(() => createFlightRig(model, aircraftId), [model, aircraftId])
  // Every part that neither the rig nor a bay door moves, merged by material (mergedFlightModel.ts):
  // the F-22 alone was about 290 draw calls. After the rig, which re-parents the Su-57's surfaces,
  // and before the sky materials below, which copy each mesh's material.
  const merged = useMemo(() => mergeStaticParts(model, [...updateRig.moving, ...bayDoorNodes(model, asset.animations, aircraftId), ...gearNodes(model, asset.animations, aircraftId)]), [model, updateRig, asset, aircraftId])
  useEffect(() => () => merged.forEach(geometry => geometry.dispose()), [merged])
  // Sky reflections on the airframe's own material copies; without them its metallic nacelles render black.
  const sky = useMemo(() => new SkyEnvironment(gl), [gl])
  const skinned = useMemo(() => ownMaterials(model), [model, merged])
  useEffect(() => () => sky.dispose(), [sky])
  useEffect(() => () => skinned.forEach(material => material.dispose()), [skinned])
  // Built in the effect, not memoised: StrictMode's extra cleanup would leave a memoised mixer disposed.
  const bayDoors = useRef<BayDoors | null>(null)
  useEffect(() => {
    const doors = createBayDoors(model, asset.animations, aircraftId)
    bayDoors.current = doors
    return () => { doors?.dispose(); bayDoors.current = null }
  }, [model, asset, aircraftId])
  const landingGear = useRef<LandingGear | null>(null)
  useEffect(() => {
    const gear = createLandingGear(model, asset.animations, aircraftId)
    landingGear.current = gear
    return () => { gear?.dispose(); landingGear.current = null }
  }, [model, asset, aircraftId])
  const tracers = useMemo(createTracers, [])
  // Streaks of air at speed, round the chase camera (speedStreaks.ts).
  const streaks = useMemo(createSpeedStreaks, [])
  // The frames stop short of the map's ground, on the maps with an airfield.
  const glidePath = useMemo(() => createGlidePath(crimson ? crimsonElevation : saltwind ? (x, z, y) => rangeElevation(x, y, z) : islandElevation), [saltwind, crimson])
  const effects = useMemo(() => createCombatEffects({ ripples: atmosphere.ripples }), [atmosphere])
  const wreckModels = useRef<WreckModels>({})
  // In a match: the enemy drawn on the drone's view in its own paint, and a wreck model for every
  // type that can die (the player's too, for a wreck still falling when the player flies again).
  const match = session.match
  // Every slot but the player's, drawn by MatchAircraft (M3); views by slot id, each with its shield.
  const others = useMemo<MatchSlotModel[]>(() => match ? match.roster.map((slot, index) => ({ id: slotId(index), aircraftId: slot.aircraftId, team: slot.team })).slice(1) : [], [match])
  const otherViews = useRef(new Map<string, SlotView>())
  // The other aircraft as drawn this frame, for FlightEffects' vapor.
  const vaporOthers = useRef<VaporAircraft[]>([])
  const otherShields = useMemo(() => new Map(others.map(slot => [slot.id, createSpawnShield(slot.aircraftId)])), [others])
  const wreckTypes = useMemo(() => match ? [...new Set(match.roster.map(slot => slot.aircraftId))] : undefined, [match])
  // The spawn shield on the player's jet and on the enemy's (spawnShield.ts), match only.
  const ownShield = useMemo(() => match ? createSpawnShield(aircraftId, OWN_SHIELD) : null, [match, aircraftId])
  // The player's life in a match, to notice a respawn; null until the first frame after a reset.
  const life = useRef<number | null>(null)
  const gunnery = useMemo(() => createGunnery(aircraftId), [aircraftId])
  const lockFrame = useMemo(createLockFrame, [])
  // One audio context for the synthesised tones and the recorded sounds.
  const mixer = useMemo(createAudioMixer, [])
  const lockTone = useMemo(() => createLockTone(mixer), [mixer])
  const matchTones = useMemo(() => createMatchTones(mixer), [mixer])
  const flightSound = useMemo(() => createFlightSound(mixer), [mixer])
  const weatherSound = useMemo(() => createWeatherSound(mixer), [mixer])
  /** The jet's loops may still be running: it has flown since they were last stopped. */
  const soundFlown = useRef(false)
  const rwrFrame = useMemo(createRwrFrame, [])
  useEffect(() => () => { flightSound.reset(); weatherSound.reset(); mixer.dispose() }, [mixer, flightSound, weatherSound])
  // Volumes apply at once, even paused: the mixer keeps them for a context it makes later.
  useEffect(() => { mixer.setVolumes(audio) }, [mixer, audio])
  // Paused or hidden, the loop may not draw again, so sound is cut here rather than in a frame.
  // Stopped by the death itself (the wreck down, or off the map), the explosion and the engine's fade
  // play out first; paused by the pilot, even while falling, everything stops at once.
  useEffect(() => { if (!running) { mixer.silence(downed.current ? 3 : 0); downed.current = false } }, [running, mixer])
  useEffect(() => { session.refused = lockTone.refuse; return () => { session.refused = undefined } }, [session, lockTone])
  useEffect(() => {
    const hidden = () => { if (document.hidden) mixer.silence() }, blur = () => mixer.silence()
    document.addEventListener('visibilitychange', hidden); addEventListener('blur', blur)
    return () => { document.removeEventListener('visibilitychange', hidden); removeEventListener('blur', blur) }
  }, [mixer])
  const mount = useMemo(() => gunMountOf(aircraftId), [aircraftId])
  const gunLock = useMemo(createGunLock, [])
  // Whether aim assist moved the stick on the last command; the HUD names it.
  const assisting = useRef(false)
  // Whether the pilot held the gun trigger on the last command; the camera zooms on the target while it is.
  const firing = useRef(false)
  useEffect(() => () => tracers.dispose(), [tracers])
  useEffect(() => () => streaks.dispose(), [streaks])
  useEffect(() => () => glidePath.dispose(), [glidePath])
  useEffect(() => () => effects.dispose(), [effects])
  useEffect(() => {
    const runtime = new GameRuntime(session.match ? matchSessionConfig(session.match, mapId, flightCore)
      : { mode: 'playground', mapId, aircraftIds: [aircraftId], flightCore, ...(session.targetDrone ? { targetDrone: session.targetDrone } : {}), ...(session.targetDrone === 'bot' ? { bot: session.bot } : {}), ...(session.course ? { course: session.course } : {}), playerStatus: session.playerStatus })
    session.runtime = runtime; runtime.start(); runtime.pause()
    // The new core starts on the Flight Lab's tuning: patch, then rebuild the world on it.
    applyCoreTuning(session, aircraftId); if (flightCore === 'new') runtime.reset()
    previous.current = current.current = takeSnapshot(runtime); previousWorld.current = world.current
    // Paused, the canvas draws on demand; the page asks for a frame after a paused change.
    session.invalidate = invalidate
    legacyRig.reset(); chaseRig.reset(); arcadeRig.reset(); onReady(); invalidate()
    return () => { session.input.waterLook = undefined; runtime.dispose(); session.runtime = null; session.invalidate = undefined }
  }, [aircraftId, mapId, flightCore, session, legacyRig, chaseRig, arcadeRig, onReady, invalidate])
  useEffect(() => () => model.traverse(object => {
    if ('isSkinnedMesh' in object && object.isSkinnedMesh && 'skeleton' in object) (object.skeleton as { dispose(): void }).dispose()
  }), [model])
  useFrame(({ camera, size, viewport }, dt) => {
    const runtime = session.runtime
    if (!runtime || !group.current) return
    const studio = session.studio
    if (studio) { measureFrame(studio, gl, dt); studio.onFrame?.(Math.min(dt, .1)) }
    const rigReset = reset.current !== session.resetId
    const rig: CameraRig = diagnosticView || session.cameraRig === 'legacy' ? legacyRig : session.cameraRig === 'chase' ? chaseRig : arcadeRig
    // A camera switched in mid-flight starts from its own first frame.
    if (activeRig.current !== rig) { activeRig.current = rig; rig.reset() }
    if (rigReset) {
      reset.current = session.resetId; downAt.current = null; life.current = null; rig.reset(); gunnery.reset(); effects.reset(); rwrFrame.reset(); flightSound.reset(); weatherSound.reset(); matchTones.reset(); bayDoors.current?.reset(); session.input.resyncAim(); releaseGunLock(gunLock); assisting.current = false; firing.current = false
      previous.current = current.current = takeSnapshot(runtime); previousWorld.current = world.current
    }
    let alpha = 1
    // The first running frame after the menu closes carries the whole pause as its delta.
    const resumed = session.running && !wasRunning.current
    wasRunning.current = session.running
    if (session.running) {
      runtime.resume()
      alpha = runtime.advance(resumed ? 0 : dt * session.timeScale, (tick, id) => {
        previousWorld.current = runtime.snapshot()
        const live = previousWorld.current.aircraft[0]
        previous.current = live
        // Refreshed per simulation tick, not per rendered frame, so the aim controller answers
        // the same at 30 fps as at 144.
        session.input.pose = live
        if (session.studio?.command) return session.studio.command(tick, id, live)
        const target = previousWorld.current.aircraft.find(entity => entity.id === live.targeting.targetId)
        session.input.target = target ?? null
        // Mouse aim: the assist draws the aim once per rendered frame (below), like the hand moving
        // the mouse, and the aim controller flies whatever aim this command finds.
        const aiming = session.preset === 'mouse'
        // Looking away (free look, look back) the jet holds its course, so no assist pulls it either.
        const away = session.input.lookingAway
        // The gun lock's magnet (arcade core): the command carries where the nose must point, and the
        // aim controller keeps off the stick meanwhile. Other cores have no magnet.
        const tracking = aiming && !away && gunLock.locked && flightCore === 'arcade'
        session.input.gunTracking = tracking
        // Aim assist joins the command here, so the simulation and a replay see the assisted stick.
        const command = session.input.command(tick, id, session.preset)
        // The goal is worked out here, on this tick's live state: a frame-old goal trails a crossing target.
        const track = tracking && target?.alive ? trackGoal(gunLock, live, target, mount, WORLD_STEP) : null
        if (track) command.gunTrack = track
        if (aiming || away) { if (!aiming) assisting.current = false; firing.current = command.gunHeld; return command }
        const assist = aimAssist(session.input.mouse.aimAssist, live, target, mount, command)
        assisting.current = assist.active
        firing.current = command.gunHeld
        return withAimAssist(command, assist)
      })
      current.current = takeSnapshot(runtime)
    } else { runtime.pause(); previous.current = current.current = takeSnapshot(runtime); previousWorld.current = world.current }
    const state = current.current!
    const tick = runtime.snapshot().tick
    const rigDt = session.running ? Math.min(dt, .1) * session.timeScale : rigTick.current >= 0 ? Math.max(0, tick - rigTick.current) * WORLD_STEP : 0
    const posed = studio?.tunnel ? tunnelFlight(state, studio.tunnel) : null
    if (posed) updateRig(posed.state, Math.min(dt, .1), rigReset, posed.flight)
    else updateRig(state, rigDt, rigReset)
    rigTick.current = tick
    const simClock = ((world.current?.tick ?? 0) - 1 + alpha) * WORLD_STEP
    // A match respawn, read from the snapshot (the event would only be drained below, a frame late):
    // a wreck still falling falls on as a scorched copy, the jet is drawn where it now is rather than
    // swept there from the wreck, and the camera, aim and weapon views start afresh. The enemy's
    // wrecks and the smoke in the air stay.
    const lifeNow = world.current?.match?.pilots[state.id]?.life ?? null
    if (life.current !== null && lifeNow !== life.current) {
      effects.releaseOwn(simClock)
      atmosphere.glass.dry()
      previous.current = state; previousWorld.current = world.current
      rig.reset(); gunnery.reset(); rwrFrame.reset(); flightSound.reset(); bayDoors.current?.reset(); session.input.resyncAim(); releaseGunLock(gunLock); assisting.current = false; firing.current = false; downAt.current = null
    }
    life.current = lifeNow
    // Shot down, the jet is drawn on its falling wreck, and the camera follows it there.
    const water = session.graphics.waterEffects
    effects.beginWater(water, atmosphere.uniforms.uLight.value * atmosphere.uniforms.uDay.value)
    effects.daylight.setFromVector3(atmosphere.sky.airTint)
    sky.update(atmosphere.reflection())
    for (const material of skinned) material.envMap = sky.texture
    const wreck = effects.ownWreck(simClock)
    // Velocity is interpolated with the pose, so the camera's path look and the drawn FPM agree between ticks.
    const pose = wreck ? { ...state, position: wreck.position.clone(), orientation: wreck.orientation.clone(), velocity: wreck.velocity.clone() }
      : { ...state, position: new Vector3().copy(previous.current!.position).lerp(state.position, alpha), orientation: new Quaternion().copy(previous.current!.orientation).slerp(new Quaternion().copy(state.orientation), alpha),
        velocity: new Vector3().copy(previous.current!.velocity).lerp(state.velocity, alpha) }
    if (posed) pose.orientation.copy(posed.state.orientation)
    if (studio?.ride) { pose.position.copy(studio.ride.position); pose.orientation.copy(studio.ride.orientation) }
    group.current.position.copy(pose.position); group.current.quaternion.copy(pose.orientation)
    // Mouse aim's gun lock (game/combat/gunLock.ts), per rendered frame on the drawn poses, like
    // the hand on the mouse: the cursor held on the target charges a lock that puts it on the lead.
    // Looking away, flying the PSM virtual stick, or without a live aim, there is no lock. The aim
    // is the input, not the record: replays keep the commands.
    if (session.preset === 'mouse' && session.input.protoAssist) {
      // Gun assist prototype (gunAssist.ts): no lock. World aim is assisted in the command tick;
      // screen steering's × is moved below, once this frame's camera is placed.
      releaseGunLock(gunLock); session.input.aimHeld = false
      if (session.running) assisting.current = session.input.gunAssist.weight > 0
    } else if (session.preset === 'mouse') {
      const drawnTarget = wreck || !state.alive || session.input.lookingAway || session.input.virtualStick || !session.input.aim.synced ? null
        : between(previousWorld.current, world.current, entity => entity.id === state.targeting.targetId, alpha)
      const shooter = { ...state, position: pose.position, orientation: pose.orientation, velocity: pose.velocity }
      const target = drawnTarget && { ...drawnTarget.entity, position: drawnTarget.position, orientation: drawnTarget.orientation, velocity: drawnTarget.velocity }
      const frameDt = session.running ? Math.min(dt, 0.1) * session.timeScale : 0
      // Screen steering: the lock works on the direction under the ×, read through the camera as last
      // drawn (the frame the hand saw). What the filling ring drew goes back into the × through that
      // same camera, so the × stays a place on the screen; once the lock holds, the × rides the
      // direction itself (placed below, through this frame's camera).
      const input = session.input, steered = input.screenAim
      // While the view eases home from a free look the × steers through the look-free chase view.
      const aimView = rig.lookingAway ? steadyView : camera as PerspectiveCamera
      if (steered && !input.aimHeld) input.readCursor(aimView)
      stepGunLock(gunLock, { level: input.mouse.aimAssist, shooter, target, mount, aim: steered ? input.cursorAim.dir : input.aim.direction, dt: frameDt })
      if (steered && !input.aimHeld && !gunLock.locked && gunLock.charging) input.placeCursor(aimView)
      input.aimHeld = steered && gunLock.locked
      if (session.running) assisting.current = gunLock.locked
    } else { releaseGunLock(gunLock); session.input.aimHeld = false }
    // Keep a skidding airframe visible even after it comes to rest.
    const hit = wreck?.water
    // Corals come out only once the own aircraft lies in the water, under the splash, wherever the camera is.
    const reef = atmosphere.uniforms.uReef
    reef.value = hit ? MathUtils.smoothstep(simClock - hit.start, .1, 1.3) : state.stopReason === 'water' ? reef.value : 0
    group.current.visible = (!wreck?.landed || wreck.skid || !!hit) && (studio?.showAircraft ?? true)
    rig.baseFov = session.cameraFov; rig.snapFov = !session.running
    rig.gunZoom = session.running && firing.current && state.alive ? zoomOn(camera, world.current, state.targeting.targetId) : 0
    const aiming = session.preset === 'mouse' && session.input.aim.synced && state.alive
    // World aim looks along the aim; under screen steering the camera keeps the nose, and the × is a place on the screen.
    const steered = session.preset === 'mouse' && session.input.screenAim
    rig.aim = aiming && !steered ? session.input.aim.direction : null
    arcadeRig.psm = session.input.lastCommand?.psm ?? false
    arcadeRig.aimRides = session.input.aim.rides
    arcadeRig.gunLock = session.preset === 'mouse' && gunLock.locked && !steered
    rig.lookTurn = session.input.lookTarget()
    rig.trace = session.cameraTrace
    const spray = studio?.ride ? 0 : effects.flyby(pose, pose.position, simClock, updateRig.exhaust)
    // The same over land: dust.
    if (!studio?.ride && !wreck) effects.lowPass(pose, pose.position, simClock)
    // Ease the camera back along its own axis to show the spray without turning the aim.
    if (rigReset || !state.alive) waterPullback.current = 0
    else waterPullback.current += (10 * spray - waterPullback.current) * (1 - Math.exp(-5 * rigDt))
    let submerged = false, dives = false
    if (studio && studio.camera !== studioCamera.current) { studioCamera.current = studio.camera; rig.reset() }
    if (studio && studio.camera !== 'game') {
      session.input.waterLook = undefined
      impactView.current = null
      waterPullback.current = 0
      placeStudioCamera(studio, camera as PerspectiveCamera, group.current, state, Math.min(dt, .1))
      dives = studio.camera === 'free' || studio.camera === 'orbit'
    } else if (hit) {
      const lens = camera as PerspectiveCamera, jet = group.current.position
      // The shot counts heights from its own water, which a lake holds above sea level.
      lens.position.y -= hit.base; jet.y -= hit.base
      if (impactView.current?.hit !== hit) impactView.current = impactEntry(lens, hit)
      session.input.waterLook = impactView.current.turn
      frameImpact(lens, hit, simClock, session.reducedMotion, impactView.current)
      underwater.setQuality(water, session.graphics.antialias === 'msaa')
      underwater.update(hit, group.current, simClock, lens, session.reducedMotion)
      lens.position.y += hit.base; jet.y += hit.base
      submerged = underwater.coverage > .5
    } else if (state.stopReason === 'water' && !wreck) {
      // Direct contact is delivered at the end of this frame. Hold the
      // chase pose for one frame instead of switching to the crash rig.
      underwater.clear()
    } else {
      session.input.waterLook = undefined
      impactView.current = null
      // Watch a falling wreck horizon-locked until it reaches the water.
      rig.update(camera as PerspectiveCamera, pose, wreck ? FALL_VIEW : session.camera, Math.min(dt, 0.1), session.reducedMotion, diagnosticBounds)
      camera.translateZ(waterPullback.current)
      if (spray > 0 || waterPullback.current > .01) {
        if (!session.reducedMotion) camera.position.y += .055 * spray * Math.sin(simClock * 67)
        camera.position.y = Math.max(waterLevel(state, camera.position.x, camera.position.z) + .85, camera.position.y)
      }
    }
    if (studio) {
      if (studio.camera === 'game') placeStudioCamera(studio, camera as PerspectiveCamera, group.current, state, 0)
      studio.air = atmosphere.air
      // The sky and the camera move on while the flight stands still.
      if (!session.running) invalidate()
    }
    const lab = session.vaporLab
    if (lab && !studio) {
      // Orbit the displayed aircraft while the runtime stays paused.
      const horizon = Math.cos(lab.elevation), lens = camera as PerspectiveCamera
      camera.position.set(-Math.cos(lab.yaw) * horizon, Math.sin(lab.elevation), Math.sin(lab.yaw) * horizon)
      camera.position.multiplyScalar(lab.distance).applyQuaternion(group.current.quaternion).add(group.current.position)
      camera.up.set(0, 1, 0).applyQuaternion(group.current.quaternion)
      camera.lookAt(group.current.position)
      camera.up.set(0, 1, 0)
      const halfHeight = lab.distance * Math.tan(lens.fov * Math.PI / 360)
      if (size.width > 740) camera.translateX(halfHeight * Math.min(360, size.width * .46) / size.height)
      else camera.translateY(-halfHeight * .43)
      if (!lab.paused) invalidate()
    }
    // The mountain maps see 90 km and more at any height.
    const view = camera as PerspectiveCamera, far = viewFar(camera.position.y)
    if (!state.alps && !state.falls && !state.island && Math.abs(view.far - far) > far * .01) { view.far = far; view.updateProjectionMatrix() }
    camera.updateMatrixWorld()
    studio?.onPlaced?.(view)
    const waves = atmosphere.uniforms
    waves.uWaterLevel.value = hit ? hit.base : state.alps ? alpsLakeNear(camera.position.x, camera.position.z) : state.falls ? fallsWaterNear(camera.position.x, camera.position.z) : state.island ? islandWaterNear(camera.position.x, camera.position.z) : 0
    buoys.update(camera.position, waves.uWaterLevel.value)
    // What lies in the water, for every view but the shot of a sinking wreck, which has set its own above.
    // The Studio's own camera leaves that shot too.
    if (dives || !hit && !(state.stopReason === 'water' && !wreck)) {
      underwater.setQuality(water, session.graphics.antialias === 'msaa')
      underwater.look(state, view, waves.uWaterLevel.value, waves.uSeconds.value, session.reducedMotion, dives)
      submerged = underwater.coverage > .5
    }
    atmosphere.when = when
    atmosphere.eclipse = eclipse
    atmosphere.eclipseSeconds = eclipseSeconds
    atmosphere.snowLine = snowLine
    atmosphere.tuning = session.weatherTuning
    // The Studio's sky can stand still or race, and its camera moves on.
    atmosphere.eyeDt = studio ? Math.min(dt, .1) : undefined
    atmosphere.glassTuning = session.glassTuning
    // The time slider moves the sun through the same sky: clouds and wind go on.
    const skyNow = [atmosphere, weather, when]
    const cut = !!studio && (skyNow[0] !== studioSky.current[0] || !studio.gradualSky && (weather !== studioSky.current[1] || when !== studioSky.current[2] && when?.hour === undefined))
    // In the Studio the moon travels whatever else is picked, unless the map is new or the sky stands still.
    if (studio) atmosphere.eclipseAtOnce = skyNow[0] !== studioSky.current[0] || !session.running && !studio.skyRate
    studioSky.current = skyNow
    if (studio?.summons) { atmosphere.layer.lightning.summon(studio.summons); studio.summons = null }
    atmosphere.update(weather, studio ? skyClock(studio, simClock, Math.min(dt, .1), session.running, cut) : Math.max(0, simClock), studio ? cut : rigReset, camera as PerspectiveCamera, studio && studio.camera !== 'game' ? studio.velocity : pose.velocity, session.graphics, session.reducedMotion,
      water === 'off' ? 0 : hit ? (submerged ? 0 : Math.max(0, 1 - (simClock - hit.start))) : Math.max(spray * .32, state.falls ? .8 * fallsMist(camera.position.x, camera.position.y, camera.position.z) : 0),
      (hit || dives && underwater.active) && water !== 'off' ? underwater.coverage : undefined)
    gl.toneMappingExposure = atmosphere.exposure
    if (studio) studio.glass = { ...atmosphere.wetting, wetness: atmosphere.glass.wetness, drops: atmosphere.glass.drops }
    if (studio) studio.clouds = atmosphere.layer.active ? atmosphere.layer.drawn : null
    if (state.island || state.canyon || state.crimson || state.alps || state.falls) {
      waves.uWaveAircraft.value.copy(pose.position)
      waves.uWaveAircraft.value.y -= waves.uWaterLevel.value
      atmosphere.waves.render(gl, camera.position.y - waves.uWaterLevel.value)
    }
    session.input.viewAway = rig.lookingAway
    // Mouse motion turns the aim about the view as drawn: right is right and up is up on screen.
    // The chase shot's view, so neither shake nor a view easing back from a free look can skew it.
    const lens = camera as PerspectiveCamera
    steadyView.position.copy(rig.chasePosition ?? camera.position); steadyView.quaternion.copy(rig.chase)
    if (rig.chasePosition) steadyView.translateZ(waterPullback.current)
    if (steadyView.fov !== lens.fov || steadyView.aspect !== lens.aspect) { steadyView.fov = lens.fov; steadyView.aspect = lens.aspect; steadyView.near = lens.near; steadyView.far = lens.far; steadyView.updateProjectionMatrix() }
    steadyView.updateMatrixWorld()
    session.input.setView(steadyView)
    // Screen steering: the × the gun lock holds is drawn on its direction; then the ray through the ×
    // for the next commands, and the lens it was read through.
    session.input.setViewport(size.width, size.height)
    // Screen steering reads the × through the drawn camera, or through the look-free chase view while
    // the picture eases home from a free look (the controls answer at once, not once it is home).
    const steerView = rig.lookingAway ? steadyView : lens
    if (steered) session.input.settleCursor(steerView)
    if (steered && session.input.aimHeld) session.input.placeCursor(steerView)
    if (steered) session.input.resumeCursor(steadyView)
    if (steered && session.input.protoAssist) session.input.assistCursor(steerView, session.running ? Math.min(dt, 0.1) * session.timeScale : 0)
    // The hand steers along the horizon where the view only leans with the bank (control/levelView.ts).
    session.input.levelView = !wreck && session.camera.mode !== 'aircraft'
    const steerAt = steered && state.alive ? session.input.steerPoint(steerView) : null
    session.input.cursorRay = steerAt ? cursorRay(steerView, steerAt.px, steerAt.py, size.width, size.height, pose.position) : null
    session.input.setLens(lens.fov)
    // Only in the chase shot over water: not for a wreck, the Studio's own camera or the other rigs.
    const chased = rig === arcadeRig && !wreck && !hit && !submerged && !(studio && studio.camera !== 'game')
    if (!chased) streaks.reset()
    else streaks.update({ share: arcadeRig.streaks, velocity: pose.velocity, view: camera.quaternion, dt: session.running ? rigDt : 0, tint: atmosphere.sky.airTint, width: size.width * viewport.dpr, height: size.height * viewport.dpr })
    const hits = runtime.drainHits(), events = runtime.drainEvents()
    // Sliding along the ground (immortal): the aim eases out of the surface with the nose, or it would look and steer into it.
    for (const event of events) if (event.type === 'player-sliding') session.input.slideAim(event.normal, WORLD_STEP)
    // The player's bay doors open for each missile leaving them.
    for (const event of events) if (event.type === 'missile-launched' && event.entityId === state.id) bayDoors.current?.open(event.stationId, event.hardpoint.z, simClock)
    bayDoors.current?.update(simClock)
    landingGear.current?.update(state.landing?.gear ?? 0)
    glidePath.update(state)
    // Rounds removed on the last tick still fly the part of it on screen, up to where they hit.
    // Frames between ticks reuse that tick's hit points: the queue is empty on those frames.
    const lastTick = world.current?.tick ?? -1
    if (lastTick !== endedHits.current.tick) endedHits.current = { tick: lastTick, points: new Map(hits.map(entry => [entry.projectileId, entry.hit.point])) }
    const ended = session.running && previousWorld.current ? { previous: previousWorld.current.projectiles, hits: endedHits.current.points } : undefined
    tracers.update(world.current?.projectiles ?? [], alpha, camera as PerspectiveCamera, size.height, viewport.dpr, ended)
    // Other aircraft as drawn, for their vapor (FlightEffects runs after this): the drone or each match slot.
    const vapor: VaporAircraft[] = []
    const vaporOf = (id: string, entity: AircraftState, model: Group | null) => {
      if (!model) return
      model.updateWorldMatrix(true, false)
      vapor.push({ id, aircraftId: entity.aircraftId, conditions: flightVaporConditions(entity, atmosphere.air), matrix: model.matrixWorld })
    }
    const placedDrone = placeDrone(drone.current, droneModel.current, previousWorld.current, world.current, alpha, camera.position)
    if (placedDrone && !match) vaporOf(placedDrone.entity.id, placedDrone.entity, droneModel.current)
    // Spawn shields, from the live match: a fire press can end one early.
    const shown = world.current, live = shown?.match
    const shieldLeft = (id: string | undefined) => shown && live && id ? (live.pilots[id].protectedUntil - (shown.tick - 1 + alpha)) * WORLD_STEP : 0
    ownShield?.update(state.alive && !wreck ? shieldLeft(state.id) : 0, simClock)
    // IFF marks over each slot as drawn (iffSymbols.ts); none for the player's own jet.
    const iff: IffMark[] = []
    const mine = live?.pilots[state.id]?.team
    for (const [id, view] of otherViews.current) {
      const drawn = placeSlot(view, id, previousWorld.current, world.current, alpha, camera.position)
      if (drawn) vaporOf(id, drawn.entity, view.scaled)
      const pilot = live?.pilots[id]
      if (drawn && pilot && view.group) iff.push({ id, position: view.group.position.clone(), ally: pilot.team === mine, label: pilot.callsign, range: view.group.position.distanceTo(pose.position) })
      const shield = otherShields.get(id)
      if (!shield) continue
      if (view.scaled && shield.mesh.parent !== view.scaled) view.scaled.add(shield.mesh)
      shield.update(drawn ? shieldLeft(id) : 0, simClock)
    }
    vaporOthers.current = vapor
    placeMissiles(missilePool.current, previousWorld.current, world.current, alpha, camera.position)
    // Each queue is drained once a frame and shared: a second drain would come back empty.
    // Damage is applied inside the simulation; the HUD shows the player's confirmed hits, the effects show every hit and kill.
    effects.update({ clock: simClock, events, hits, world: world.current, camera: camera as PerspectiveCamera, viewportHeight: size.height, wreckModels: wreckModels.current })
    // Wait for the wreck to explode, sink or finish sliding. A boundary exit stops at once.
    // In a match there is no menu: the player flies again on the match's own respawn clock.
    if (!match) for (const event of events) if (event.type === 'aircraft-destroyed' && event.entityId === state.id && event.cause === 'boundary') downAt.current = simClock
    if (!match && wreck?.landedNow) downAt.current = hit ? hit.start + hit.duration : simClock + DOWN_SETTLE
    // The menu reads the stop from telemetry, which may not have caught up with the death yet.
    if (session.running && downAt.current !== null && simClock >= downAt.current) { downAt.current = null; downed.current = true; onTelemetry(state, tick, world.current?.match ?? null, !!hit); onDown() }
    const marks = gunnery.update(previousWorld.current, world.current, alpha,
      { id: state.id, targetId: state.alive ? state.targeting.targetId : null, lockOutside: state.targeting.outside, position: pose.position, orientation: pose.orientation, velocity: pose.velocity }, events, session.running && assisting.current)
    // What the radar shows: the scope at the bottom left and the carets on the heading tape.
    const radar = radarFrame(previousWorld.current, world.current, alpha, state, pose)
    // The missile lock: the frame closing on the target, and its tones (silent unless flying).
    const seeker = lockFrame.update(previousWorld.current, world.current, alpha, state, camera.position, session.reducedMotion)
    lockTone.update(seeker, session.running && state.alive && !document.hidden)
    indicators.radar?.current?.(radar, ((world.current?.tick ?? 0) - 1 + alpha) * WORLD_STEP)
    // The warning gear: the RWR scope above the radar, and its tones.
    const warning = rwrFrame.update(world.current, state, simClock)
    indicators.rwr?.current?.(state.alive ? warning : null, simClock)
    lockTone.warn(warning, session.running && state.alive && !document.hidden)
    // Kill confirmed and 30 seconds left (match only); heard while dead too.
    matchTones.update(events, world.current?.match, world.current?.tick ?? 0, state.id, session.running && !document.hidden)
    // The recorded sounds: engines, guns, missiles, explosions and the lock warning.
    flightSound.update({ active: session.running && !document.hidden, world: world.current, player: state, velocity: pose.velocity, camera, events, hits, warning: warning.top, spray, splash: !!hit && !!wreck?.landedNow, underwater: submerged,
      crash: wreck?.landedNow && !hit && !wreck.skid ? wreck.position : null, skid: wreck?.skidNow, falling: !!wreck && !wreck.landed && !wreck.skid })
    // Rain and thunder. The Studio's sky runs with nobody flying: there the jet is hushed first, or its loops
    // would sound again with the context. A window without the focus stays silent.
    const skyAlone = !!studio && !session.running && !document.hidden && document.hasFocus()
    if (session.running) soundFlown.current = true
    else if (skyAlone && soundFlown.current) { flightSound.reset(); soundFlown.current = false }
    if (session.running && !document.hidden || skyAlone) {
      if (skyAlone) mixer.setSubmerged(submerged)
      weatherSound.update({ rain: atmosphere.shower, stroke: atmosphere.layer.lightning.stroke, speed: session.running ? Math.hypot(pose.velocity.x, pose.velocity.y, pose.velocity.z) : 0, camera })
    }
    session.input.setViewport(size.width, size.height)
    // The PSM virtual stick: the cursor's place on the screen is the stick, centre = neutral.
    const marker = indicators.stick.current, stick = session.input.virtualStick
    if (marker) {
      marker.hidden = !stick
      if (stick) {
        marker.style.left = `${size.width / 2 * (1 + stick.x)}px`
        marker.style.top = `${size.height / 2 * (1 - stick.y)}px`
        marker.dataset.full = String(Math.max(Math.abs(stick.x), Math.abs(stick.y)) >= 0.999)
      }
    }
    // The HUD glass (ladder, nose pipper, tapes) is redrawn from the
    // rendered, interpolated pose through the same camera every frame; React only
    // receives the 10 Hz telemetry below for text status.
    const cursor = steered && !session.input.lookingAway ? session.input.drawnCursor(steerView, lens) : null
    indicators.hud.current?.({ saltwind, camera, state, position: pose.position, orientation: pose.orientation, velocity: pose.velocity, gunnery: marks, radar, seeker, iff, warning: state.alive ? { display: warning, seconds: simClock } : null,
      aim: !aiming || steered && !cursor ? null : { ...(cursor ? { screen: { x: cursor.px, y: cursor.py } } : { direction: session.input.aim.direction }), share: session.input.aim.share, lock: { progress: gunLock.progress, locked: gunLock.locked } } })
    elapsed.current += dt
    if (elapsed.current >= 0.1) { elapsed.current = 0; onTelemetry(state, tick, world.current?.match ?? null, !!hit) }
    // Counted over wall time while flying only; the window restarts on resume.
    const now = performance.now(), counter = fps.current
    if (!session.running || resumed || counter.since < 0) { counter.frames = 0; counter.since = now }
    else counter.frames++
    if (counter.frames && now - counter.since >= 500) {
      if (indicators.fps?.current) indicators.fps.current.textContent = `${Math.round(counter.frames * 1000 / (now - counter.since))} FPS`
      counter.frames = 0; counter.since = now
    }
  })
  return <><group ref={group}><primitive object={model} dispose={null} />{ownShield && <primitive object={ownShield.mesh} dispose={null} />}{showHitboxes && <HitboxWireframe profileId={definition.hitboxProfileId} />}</group>
    <primitive object={buoys.above} dispose={null} />
    <primitive object={tracers.mesh} />
    <primitive object={streaks.mesh} />
    <primitive object={glidePath.mesh} />
    <primitive object={effects.mesh} />
    {session.studio && <primitive object={session.studio.overlay} dispose={null} />}
    <CourseRings world={world} practiceRings={findMap(mapId)?.flight?.scene === 'range'} />
    <FlightEffects underwater={underwater} atmosphere={atmosphere} session={session} aircraft={group} aircraftId={aircraftId} nozzles={updateRig.exhaust} others={vaporOthers} />
    <Suspense fallback={null}><MissileModels pool={missilePool} /></Suspense>
    {targetDrone && !match && <Suspense fallback={null}><TargetDrone group={drone} scaled={droneModel} showHitboxes={showHitboxes} /><DroneWrecks models={wreckModels} /></Suspense>}
    {match && <><MatchAircraft slots={others} views={otherViews} showHitboxes={showHitboxes} /><Suspense fallback={null}><DroneWrecks models={wreckModels} aircraftIds={wreckTypes} /></Suspense></>}</>
}
const FALL_VIEW = { mode: 'horizon', roll: 'horizon', horizonStyle: 'balanced' } as const
const view = new Vector3(), toTarget = new Vector3()
/** The gun zoom's share: none without a live target, fading as the target sits off the view axis (last frame's view). */
function zoomOn(camera: { position: Vector3; getWorldDirection(target: Vector3): Vector3 }, now: WorldState | null, targetId: string | null) {
  const target = now?.aircraft.find(entity => entity.id === targetId && entity.alive)
  if (!target) return 0
  toTarget.set(target.position.x, target.position.y, target.position.z).sub(camera.position)
  return zoomShare(camera.getWorldDirection(view).angleTo(toTarget) * 180 / Math.PI)
}
/** Draws one match slot between ticks, like the drone below. Returns what is drawn, or null. */
function placeSlot(view: SlotView, id: string, before: WorldState | null, now: WorldState | null, alpha: number, eye: Vector3) {
  if (!view.group) return null
  const drawn = between(before, now, entity => entity.id === id, alpha)
  view.group.visible = !!drawn
  if (!drawn) return null
  view.group.position.copy(drawn.position); view.group.quaternion.copy(drawn.orientation)
  view.scaled?.scale.setScalar(distanceScale(eye.distanceTo(drawn.position)))
  return drawn
}
/** Draws the drone between ticks, larger with distance from the camera. Shot down it is hidden; just respawned it is drawn where it is, not swept from the wreck. */
function placeDrone(group: Group | null, model: Group | null, before: WorldState | null, now: WorldState | null, alpha: number, eye: Vector3) {
  if (!group) return null
  const drone = between(before, now, entity => entity.control !== 'pilot', alpha)
  group.visible = !!drone
  if (!drone) return null
  group.position.copy(drone.position); group.quaternion.copy(drone.orientation)
  model?.scale.setScalar(distanceScale(eye.distanceTo(drone.position)))
  return drone
}
// Memoised: the page re-renders on every 10 Hz telemetry update, the scene never needs to.
// With the menu open nothing moves, so the loop stops and frames are drawn only on demand.
// Antialiasing comes from CondensationVolume's multisampled target or from smaa.ts, so the canvas carries none.
// A frame-rate limit (Graphics settings) switches the running loop to on-demand frames paced by FrameLimiter.
export default memo(function FlightScene(props: Props) {
  const atmosphere = useMemo(() => new FlightWeather(mapLight(props.mapId)), [props.mapId])
  useEffect(() => () => atmosphere.dispose(), [atmosphere])
  const limit = props.graphics.frameRate === 'unlimited' ? null : props.graphics.frameRate, dpr = useCanvasDpr(props.graphics)
  return <Canvas frameloop={props.running && limit === null ? 'always' : 'demand'} dpr={dpr} gl={{ antialias: false, toneMapping: flightToneMapping }} camera={{ fov: 69, near: 0.5, far: VIEW_FAR }}>
    <MapEnvironment mapId={props.mapId} weather={atmosphere} /><AssetLoaderProvider><Suspense fallback={null}><FlightWorld {...props} atmosphere={atmosphere} /></Suspense></AssetLoaderProvider>
    {props.running && limit !== null && <FrameLimiter fps={limit} />}
  </Canvas>
})

/** Renders at most `fps` times a second. The browser still caps it at the display's refresh rate. */
function FrameLimiter({ fps }: { fps: number }) {
  const advance = useThree(state => state.advance), invalidate = useThree(state => state.invalidate)
  useEffect(() => {
    const interval = 1000 / fps
    let last = -Infinity, id = requestAnimationFrame(loop)
    function loop(now: number) {
      id = requestAnimationFrame(loop)
      // 1 ms of slack: a 60 Hz display ticks at 16.6–16.8 ms, so a strict 60 FPS cap would drop frames.
      // Advancing by whole intervals keeps the average rate right on displays that are not a multiple.
      if (now - last < interval - 1) return
      last = Math.max(last + interval, now - interval)
      // Render in this frame. invalidate() would queue R3F's demand loop for the next one, and that
      // loop stops after each frame, so asking every refresh rendered only every other refresh:
      // a 120 FPS limit ran at 60 on a 120 Hz display.
      advance(now)
    }
    // A frame asked for from inside advance() is lost: R3F counts it as the one just drawn. So the paused
    // scene asks again here, or the Studio's camera would stand still after the flight stops.
    return () => { cancelAnimationFrame(id); invalidate() }
  }, [fps, advance, invalidate])
  return null
}
