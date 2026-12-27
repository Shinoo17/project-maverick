import type { UnderwaterView } from './water/underwater'
import type { FlightWeather } from './weather/FlightWeather'
import { useEffect, useRef, type RefObject } from 'react'
import { vaporSun } from './vapor/VaporBody'
import { useFrame, useThree } from '@react-three/fiber'
import { Vector2, type Group, type PerspectiveCamera } from 'three'
import type { FlightSession } from '../features/flight/session'
import type { AircraftId } from '../content/schemas'
import { WORLD_STEP } from '../game/runtime/clock'
import { CondensationVolume } from './vapor/CondensationVolume'
import type { VaporAircraft } from './vapor/BotVaporPass'
import { labConditions } from './vapor/mistModel'
import { defaultVaporSettings, flightVaporConditions, stillAir } from './vapor/conditions'
import { flightExhaustConditions, type ExhaustNozzles } from './exhaust/profile'
import { JetExhaust } from './exhaust/JetExhaust'
import { resolveExhaustStyle, type ExhaustStyle } from './exhaust/style'
import { tunnelFlight } from './studio/studioView'
import { SmoothEdges } from './smaa'

/** `others`: the other aircraft as drawn this frame (FlightScene fills it before this runs), for their vapor. */
export function FlightEffects({ underwater, atmosphere, session, aircraft, aircraftId, nozzles, others }: { underwater: UnderwaterView; atmosphere: FlightWeather; session: FlightSession; aircraft: RefObject<Group | null>; aircraftId: AircraftId; nozzles?: ExhaustNozzles; others?: RefObject<VaporAircraft[]> }) {
  const gl = useThree(state => state.gl), invalidate = useThree(state => state.invalidate)
  const volume = useRef<CondensationVolume | null>(null)
  const exhaust = useRef<JetExhaust | null>(null)
  // The Studio's exhaust look now on the flame, null for the airframe's own.
  const styled = useRef<ExhaustStyle | null>(null)
  const reset = useRef(-1), tick = useRef(-1), warmed = useRef<CondensationVolume | null>(null)
  useEffect(() => {
    const effect = new CondensationVolume(gl, atmosphere.lens)
    volume.current = effect
    return () => { volume.current = null; effect.dispose() }
  }, [gl, atmosphere])
  const smooth = useRef<SmoothEdges | null>(null)
  useEffect(() => {
    const edges = smooth.current = new SmoothEdges()
    return () => { smooth.current = null; edges.dispose() }
  }, [gl])
  useEffect(() => {
    const flame = new JetExhaust(resolveExhaustStyle(aircraftId))
    exhaust.current = flame; styled.current = null
    return () => { exhaust.current = null; flame.dispose() }
  }, [aircraftId])
  useEffect(() => {
    const noon = vaporSun.clone(), unfollow = atmosphere.followSun(sun => { vaporSun.copy(sun) })
    return () => { unfollow(); vaporSun.copy(noon) }
  }, [atmosphere])
  // Clouds that finish loading while the flight is paused still show.
  useEffect(() => {
    atmosphere.layer.onReady = invalidate
    return () => { atmosphere.layer.onReady = undefined }
  }, [atmosphere, invalidate])
  // Runs after the simulation, pose interpolation and chase camera. Sharing the
  // displayed aircraft matrix prevents vapor from jittering at simulation ticks.
  useFrame(({ gl, scene, camera }, delta) => {
    const { antialias } = session.graphics, multisampled = antialias === 'msaa'
    // What goes to the canvas goes through here.
    const present = (draw: () => void) => smooth.current ? smooth.current.render(gl, antialias === 'smaa', draw) : draw()
    if (underwater.coverage >= 1) return present(() => underwater.cross(gl, camera as PerspectiveCamera, atmosphere.transmission))
    const world = session.runtime?.snapshot(), state = world?.aircraft[0]
    // A map with water: have the sinking shot ready before it is needed.
    if (state && (state.islands || state.canyon || state.crimson || state.alps || state.falls)) {
      underwater.setQuality(session.graphics.waterEffects, multisampled)
      underwater.warm(gl, camera as PerspectiveCamera, present)
    }
    // The same for rain, snow, lightning and drops on the glass: the weather may change in flight.
    if (volume.current && warmed.current !== volume.current) {
      warmed.current = volume.current
      const effect = volume.current
      effect.setMultisampled(gl, multisampled)
      present(() => effect.warm(gl, (world, linear) => atmosphere.warm(gl, camera as PerspectiveCamera, world, linear)))
    }
    const { layer } = atmosphere
    layer.prepare(gl, camera, gl.getDrawingBufferSize(size))
    atmosphere.applyShade()
    const flame = exhaust.current
    if (!volume.current || !flame || !state || !aircraft.current) { gl.render(scene, camera); return }
    if (flame.group.parent !== aircraft.current) aircraft.current.add(flame.group)
    if (reset.current !== session.resetId) { volume.current.reset(); flame.reset(); reset.current = session.resetId; tick.current = -1 }
    const now = world!.tick
    const dt = session.running ? Math.min(delta, .1) * session.timeScale : tick.current >= 0 ? Math.max(0, now - tick.current) * WORLD_STEP : 0
    tick.current = now
    const graphics = session.graphics, lab = session.vaporLab, studio = session.studio
    if (studio && styled.current !== studio.exhaustStyle) { styled.current = studio.exhaustStyle; flame.setStyle(studio.exhaustStyle ?? resolveExhaustStyle(aircraftId)) }
    const look = studio?.vapor ?? undefined
    if (studio) Object.assign(volume.current.settings, look?.settings ?? defaultVaporSettings)
    const hidden = !!studio && !studio.showAircraft
    volume.current.quality = hidden ? { vapor: 'off', exhaust: 'off' } : { vapor: lab?.quality ?? look?.quality ?? graphics.vapor, exhaust: graphics.exhaust }
    volume.current.setMultisampled(gl, multisampled)
    flame.setQuality(graphics.exhaust)
    volume.current.exhaustPlume = flame.activeStyle.volumePlume
    volume.current.exhaustCavity = flame.activeStyle.volumeCavity
    const tunnel = studio?.tunnel
    const conditions = { ...flightExhaustConditions(state, tunnel ? tunnelFlight(state, tunnel).flight : undefined), nozzles }
    const vaporDt = lab ? lab.paused ? 0 : Math.min(delta, .1) * lab.rate : dt
    const vapor = lab ? labConditions(lab.inputs) : underwater.active ? stillAir(atmosphere.air) : flightVaporConditions(state, atmosphere.air)
    volume.current.update(vapor, vaporDt, session.reducedMotion, state.aircraftId, !!lab?.paused, lab, look)
    // Graphics › Vapor on other aircraft (and Vapor itself on): an empty list turns theirs off.
    volume.current.updateOthers(!lab && graphics.botVapor && graphics.vapor !== 'off' ? others?.current ?? [] : [], dt, session.reducedMotion, camera)
    // In the wind tunnel the flight stands still, and the flame burns on the lab's clock. Carried along a route it stands still too.
    const flameDt = tunnel ? vaporDt : studio?.ride ? Math.min(delta, .1) : dt
    volume.current.updateExhaust(conditions, flameDt, session.reducedMotion)
    aircraft.current.updateWorldMatrix(true, false)
    flame.update(conditions, flameDt, camera, aircraft.current.matrixWorld, session.reducedMotion)
    volume.current.airLight.copy(atmosphere.sky.airTint)
    const compositor = volume.current, matrix = aircraft.current.matrixWorld
    const drawAir = () => atmosphere.glass.render(gl, () => compositor.render(gl, scene, camera, matrix, [flame], layer))
    present(() => {
      if (underwater.active) underwater.cross(gl, camera as PerspectiveCamera, atmosphere.transmission, drawAir)
      else drawAir()
    })
    // Paused, the clouds need some frames to lose their grain.
    if (!session.running && layer.settling > 0) invalidate()
  }, 1)
  return null
}
const size = new Vector2()
