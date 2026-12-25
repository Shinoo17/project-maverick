// Developer visual fixture: uses the actual flight model, normalization and volume.
import { ACESFilmicToneMapping, Box3, Color, DirectionalLight, Group, HemisphereLight, Mesh, PerspectiveCamera, Scene, SRGBColorSpace, Texture, Vector3, WebGLRenderer } from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { aircraft as roster, getAircraft, modelUrl } from '../../content/aircraft'
import type { AircraftId } from '../../content/schemas'
import { prepareAnimations } from '../aircraft/animationStages'
import { CondensationVolume } from '../vapor/CondensationVolume'
import { vaporConditions } from '../vapor/conditions'
import { createFlightRig } from '../aircraft/flightRig'
import { GameRuntime } from '../../game/runtime/GameRuntime'
import { stepThrustVectoring, tvcTargets } from '../../game/flight/thrustVectoring'
import { FLIGHT_STEP } from '../../game/runtime/clock'
import { getFlightProfile } from '../../game/flight/profile'
import { readFlight } from '../../game/flight/readout'
import { flightExhaustConditions } from './profile'
import { JetExhaust } from './JetExhaust'
import { resolveExhaustStyle } from './style'
import { clearSky, ownMaterials, SkyEnvironment } from '../aircraft/skyEnvironment'

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const renderer = new WebGLRenderer({ antialias: true })
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5)); renderer.outputColorSpace = SRGBColorSpace
renderer.toneMapping = ACESFilmicToneMapping
renderer.debug.onShaderError = (_gl, _program, vertex, fragment) => {
  element('error').textContent = `Shader error: ${_gl.getShaderInfoLog(vertex)} ${_gl.getShaderInfoLog(fragment)}`
}
element('view').appendChild(renderer.domElement)
const scene = new Scene(); scene.background = new Color('#527da0')
scene.add(new HemisphereLight('#edf5ff', '#707958', 2))
const sun = new DirectionalLight('#ffffff', 3); sun.position.set(100, 600, 300); scene.add(sun)
const camera = new PerspectiveCamera(38, 1, .2, 300)
const controls = new OrbitControls(camera, renderer.domElement)
controls.target.set(0, .4, 0); controls.minDistance = 2; controls.maxDistance = 70; controls.enableDamping = true
const jet = new Group(); scene.add(jet)
const volume = new CondensationVolume(renderer)
const params = new URLSearchParams(location.search)
// Same sky reflections as the flight scene, so metallic nozzles are not black here either.
const sky = new SkyEnvironment(renderer), envIntensity = Number(params.get('env') ?? 1)
const scenario = params.get('scenario')
let paused = false, modelReady = false, aircraft: AircraftId = roster.find(entry => entry.id === params.get('aircraft'))?.id ?? roster[0].id, loadId = 0
let power = Number(params.get('power') ?? 1), burner = params.get('burner') !== 'off', vector = Number(params.get('pitch') ?? 0), clouds = false, dark = false
let actuatorTime = 0
let exhaust = new JetExhaust(resolveExhaustStyle(aircraft))
jet.add(exhaust.group)
let updateRig: ReturnType<typeof createFlightRig> | undefined
let state = new GameRuntime({ mode: 'playground', mapId: 'flat-range', aircraftIds: [aircraft] }).snapshot().aircraft[0]
element<HTMLSelectElement>('aircraft').replaceChildren(...roster.map(entry => new Option(entry.designation, entry.id)))
element<HTMLSelectElement>('aircraft').value = aircraft
element<HTMLInputElement>('power').value = String(power)
element<HTMLInputElement>('vector').value = String(vector)
element('vectorValue').textContent = `${vector}°`
element('powerValue').textContent = `${Math.round(power * 100)}%`
element('burner').textContent = `Afterburner: ${burner ? 'ON' : 'OFF'}`
element('burner').setAttribute('aria-pressed', String(burner))
const ktx2 = new KTX2Loader().setTranscoderPath('/basis/').detectSupport(renderer)
const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).setKTX2Loader(ktx2)
function disposeModel(root: Group) { root.traverse(object => { if (object instanceof Mesh) { object.geometry.dispose(); const materials = Array.isArray(object.material) ? object.material : [object.material]; materials.forEach(m => { for (const value of Object.values(m)) if (value instanceof Texture && value !== sky.texture) value.dispose(); m.dispose() }); if ('skeleton' in object) (object.skeleton as { dispose(): void }).dispose() } }) }
async function loadModel() {
  const id = ++loadId; modelReady = false; element('status').textContent = 'กำลังโหลดโมเดล…'
  try {
    const definition = getAircraft(aircraft), asset = await loader.loadAsync(modelUrl(definition))
    if (id !== loadId) { disposeModel(asset.scene); return }
    for (const child of [...jet.children]) if (child !== exhaust.group) { jet.remove(child); disposeModel(child as Group) }
    exhaust.dispose(); exhaust = new JetExhaust(resolveExhaustStyle(aircraft)); jet.add(exhaust.group)
    for (const name of definition.removeNodes) asset.scene.getObjectByName(name)?.removeFromParent()
    prepareAnimations(asset.scene, asset.animations)
    const orientation = new Group(); orientation.rotation.set(...definition.rotation); orientation.add(asset.scene)
    const bounds = new Box3().setFromObject(orientation), size = bounds.getSize(new Vector3())
    orientation.position.copy(bounds.getCenter(new Vector3())).negate()
    const root = new Group(); root.add(orientation); root.scale.setScalar(18.9 / Math.max(size.x, size.y, size.z)); jet.add(root)
    sky.update(clearSky)
    for (const material of ownMaterials(root)) { material.envMap = sky.texture; material.envMapIntensity = envIntensity }
    modelReady = true; actuatorTime = 0; volume.reset(); updateRig = createFlightRig(root, aircraft)
    state = new GameRuntime({ mode: 'playground', mapId: 'flat-range', aircraftIds: [aircraft] }).snapshot().aircraft[0]
    element('error').textContent = ''; document.querySelector('h1')!.textContent = `${definition.designation} / Exhaust`
  } catch (error) { element('error').textContent = String(error) }
}
const views = { quarter: [-19, 3.2, 12], rear: [-17, -.45, 0], side: [-9, 1.2, 19], front: [22, 3, 12] } as const
function view(id: keyof typeof views) { camera.position.fromArray(views[id]); controls.target.set(-6.5, -.45, 0); controls.update() }
for (const id of Object.keys(views) as (keyof typeof views)[]) element(id).onclick = () => view(id)
view((Object.keys(views) as (keyof typeof views)[]).find(id => id === params.get('view')) ?? 'quarter')
element('power').oninput = () => { power = Number(element<HTMLInputElement>('power').value); element('powerValue').textContent = `${Math.round(power * 100)}%` }
element('vector').oninput = () => { vector = Number(element<HTMLInputElement>('vector').value); element('vectorValue').textContent = `${vector}°` }
element('burner').onclick = () => { burner = !burner; element('burner').textContent = `Afterburner: ${burner ? 'ON' : 'OFF'}`; element('burner').setAttribute('aria-pressed', String(burner)) }
element('pause').onclick = () => { paused = !paused; element('pause').textContent = paused ? 'ให้ไอพ่นไหลต่อ' : 'หยุดการไหล'; element('pause').setAttribute('aria-pressed', String(paused)) }
element('cloud').onclick = () => { clouds = !clouds; element('cloud').textContent = `Condensation: ${clouds ? 'ON' : 'OFF'}`; element('cloud').setAttribute('aria-pressed', String(clouds)) }
element('background').onclick = () => { dark = !dark; scene.background = new Color(dark ? '#131e29' : '#527da0'); element('background').textContent = `พื้นหลัง: ${dark ? 'มืด' : 'สว่าง'}` }
element('aircraft').onchange = () => { aircraft = element<HTMLSelectElement>('aircraft').value as AircraftId; void loadModel() }
function resize() { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix() }
addEventListener('resize', resize); resize(); void loadModel()
let previous = performance.now(), frames = 0, duration = 0
function frame(now: number) {
  requestAnimationFrame(frame)
  const rawDelta = (now - previous) / 1000; previous = now
  if (document.hidden) return
  const dt = paused ? 0 : Math.min(.05, rawDelta)
  controls.update(); camera.updateMatrixWorld()
  const profile = getFlightProfile(aircraft), flightProfile = profile.flight
  const pitch = scenario === 'pitch-up' || scenario === 'slow' || scenario === 'cobra' ? 1 : scenario === 'pitch-down' ? -1 : vector / (profile.thrustVectoring?.maxAngle ?? 14)
  const roll = scenario === 'roll' ? 1 : Number(params.get('roll') ?? 0)
  const speed = Number(params.get('speed') ?? (scenario === 'slow' || scenario === 'cobra' || scenario === 'recovery' ? 55 : 180))
  const aoa = Number(params.get('aoa') ?? (scenario === 'cobra' ? 90 : scenario === 'recovery' ? 60 : 0))
  state.velocity = { x: speed, y: scenario === 'recovery' ? -80 : 0, z: 0 }
  state.rates.pitch = pitch * flightProfile.pitchRate; state.rates.roll = roll * flightProfile.rollRate
  state.rates.yaw = scenario === 'yaw' ? flightProfile.yawRate : 0
  actuatorTime += dt
  while (actuatorTime >= FLIGHT_STEP) {
    stepThrustVectoring(state, tvcTargets({ pitch, roll, yaw: scenario === 'yaw' ? 1 : 0 }, 1, getFlightProfile(state.aircraftId).thrustVectoring!), FLIGHT_STEP)
    actuatorTime -= FLIGHT_STEP
  }
  // Preview fixture: the page's throttle, burner and incidence over the state's own readout.
  const base = readFlight(state), flight = { ...base, power, burner: { ...base.burner, active: burner }, noseVelocityDeg: aoa }
  updateRig?.(state, dt, false, flight); jet.updateMatrixWorld(true)
  volume.update(vaporConditions({ speed: 180, aoa: clouds ? 21 : 3, g: clouds ? 6.8 : 1, sideslip: 0 }, 400), dt, false, aircraft)
  const conditions = { ...flightExhaustConditions(state, flight), nozzles: updateRig?.exhaust }
  volume.exhaustPlume = exhaust.activeStyle.volumePlume
  volume.exhaustCavity = exhaust.activeStyle.volumeCavity
  volume.updateExhaust(conditions, dt)
  exhaust.update(conditions, dt, camera, jet.matrixWorld)
  if (modelReady) volume.render(renderer, scene, camera, jet.matrixWorld, [exhaust])
  else renderer.render(scene, camera)
  frames++; duration += rawDelta
  if (duration > 1 && modelReady) { element('status').textContent = `${Math.round(frames / duration)} FPS · ${paused ? 'หยุดการไหล' : 'ไอพ่นไหลต่อเนื่อง'}${flight.nozzle ? ` · L ${flight.nozzle.left.toFixed(1)}° / R ${flight.nozzle.right.toFixed(1)}°` : ''}`; frames = 0; duration = 0 }
}
requestAnimationFrame(frame)
// Handle for scripted screenshots: camera placement and per-source toggles.
Object.assign(window, { exhaustPreview: { camera, controls, volume, get exhaust() { return exhaust } } })
addEventListener('pagehide', event => { if (event.persisted) return; volume.dispose(); exhaust.dispose(); controls.dispose(); ktx2.dispose(); disposeModel(jet); sky.dispose(); renderer.dispose() }, { once: true })
