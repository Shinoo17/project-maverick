/*
Other aircraft's condensation (bots, allies, enemies), drawn into one half-resolution target that
the player's composite adds to its own vapor (shaders.ts, othersTex).

Each aircraft keeps its own VaporBody, so its vapor builds and fades with its own flight. To stay
cheap only a few draw: the nearest, within range, whose vapor shows and whose volume is on screen.
Each draws one quad, clipped by the scissor to the screen box around its vapor, with additive
blending: the target ends up holding the sum of their optical depths, which is how overlapping
volumes compose. They always march at Low quality.
*/
import {
  AddEquation, Box3, Color, CustomBlending, HalfFloatType, Matrix4, Mesh, OneFactor, ShaderMaterial, Scene, Vector2, Vector3, Vector4,
  WebGLRenderTarget, type BufferGeometry, type Camera, type Data3DTexture, type DepthTexture, type WebGLRenderer,
} from 'three'
import type { AircraftId } from '../../content/schemas'
import type { VaporConditions, VaporSettings } from './conditions'
import { bodyFragment, vaporVertex } from './shaders'
import { copyVaporUniforms, createVaporUniforms, VaporBody, vaporSun } from './VaporBody'

/** Other aircraft whose vapor may draw at once, nearest first. */
export const OTHER_VAPOR_MAX = 3
/** Metres from the camera beyond which an aircraft's vapor is skipped (it is a few pixels at most). */
export const OTHER_VAPOR_RANGE = 1500
/** Their march quality: they are further from the camera than the flown jet. */
const OTHER_QUALITY = 'low'
/** Half-size of the box (aircraft frame, metres) that holds a jet's vapor, trails included. */
const VAPOR_EXTENT = 30

/** Another aircraft as drawn this frame. */
export interface VaporAircraft {
  id: string
  aircraftId: AircraftId
  conditions: VaporConditions
  /** The drawn model's world matrix (the distance-scaled group), current this frame. */
  matrix: Matrix4
}

/** A candidate for drawing: how far it is, whether its vapor shows, and whether it is on screen. */
export interface VaporCandidate { id: string; distance: number; visible: boolean; onScreen: boolean }

/** The ids to draw: visible, on screen and in range, nearest first, at most `max`. */
export function pickVaporAircraft(candidates: readonly VaporCandidate[], max = OTHER_VAPOR_MAX, range = OTHER_VAPOR_RANGE) {
  return candidates.filter(entry => entry.visible && entry.onScreen && entry.distance <= range)
    .sort((a, b) => a.distance - b.distance).slice(0, max).map(entry => entry.id)
}

const corner = new Vector4(), box = new Box3(), position = new Vector3()

/**
The half-resolution pixel box `matrix`'s vapor covers through `camera`: null when it is wholly off
screen or behind the camera, the whole target when the box straddles the camera plane.
*/
export function vaporScreenBox(matrix: Matrix4, camera: Camera, width: number, height: number) {
  const viewProjection = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  box.makeEmpty()
  let behind = 0
  for (let i = 0; i < 8; i++) {
    corner.set(i & 1 ? VAPOR_EXTENT : -VAPOR_EXTENT, i & 2 ? VAPOR_EXTENT : -VAPOR_EXTENT, i & 4 ? VAPOR_EXTENT : -VAPOR_EXTENT, 1)
      .applyMatrix4(matrix).applyMatrix4(viewProjection)
    if (corner.w <= 1e-3) { behind++; continue }
    position.set(corner.x / corner.w, corner.y / corner.w, 0)
    box.expandByPoint(position)
  }
  // Wholly behind the camera: nothing to draw. Straddling it: the projection is unbounded.
  if (behind === 8) return null
  if (behind) return { x: 0, y: 0, width, height }
  if (box.max.x < -1 || box.min.x > 1 || box.max.y < -1 || box.min.y > 1) return null
  const x0 = Math.max(0, Math.floor((box.min.x * .5 + .5) * width) - 2), x1 = Math.min(width, Math.ceil((box.max.x * .5 + .5) * width) + 2)
  const y0 = Math.max(0, Math.floor((box.min.y * .5 + .5) * height) - 2), y1 = Math.min(height, Math.ceil((box.max.y * .5 + .5) * height) + 2)
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : null
}

export class BotVaporPass {
  private readonly target = new WebGLRenderTarget(1, 1, { type: HalfFloatType, depthBuffer: false })
  private readonly uniforms
  private readonly material: ShaderMaterial
  private readonly scene = new Scene()
  private readonly camera
  private readonly bodies = new Map<string, VaporBody>()
  private others: readonly VaporAircraft[] = []
  private readonly clearColor = new Color()
  /** What the last render drew, for checks: the ids, in draw order. */
  drawn: string[] = []

  constructor(private readonly settings: VaporSettings, quad: BufferGeometry, camera: Camera, noise: Data3DTexture) {
    this.camera = camera
    this.uniforms = { ...createVaporUniforms(), sceneDepth: { value: null as DepthTexture | null }, noiseTex: { value: noise }, inverseProjection: { value: new Matrix4() }, cameraWorld: { value: new Matrix4() }, sunWorld: { value: vaporSun } }
    this.material = new ShaderMaterial({
      vertexShader: vaporVertex, fragmentShader: bodyFragment, depthTest: false, depthWrite: false, uniforms: this.uniforms,
      // Sum the aircraft: RGB light-weighted and A optical depth both add.
      blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneFactor,
      blendEquationAlpha: AddEquation, blendSrcAlpha: OneFactor, blendDstAlpha: OneFactor,
    })
    const mesh = new Mesh(quad, this.material)
    mesh.frustumCulled = false
    this.scene.add(mesh)
  }

  /** This frame's other aircraft: their vapor state steps on, and aircraft no longer listed are forgotten. */
  update(others: readonly VaporAircraft[], dt: number, reducedMotion: boolean, camera: Camera) {
    this.others = others
    const eye = position.setFromMatrixPosition(camera.matrixWorld)
    const listed = new Set<string>()
    for (const other of others) {
      listed.add(other.id)
      // Out of range nothing draws; the state is dropped and starts afresh on the way back in.
      if (eye.distanceTo(new Vector3().setFromMatrixPosition(other.matrix)) > OTHER_VAPOR_RANGE) { this.bodies.delete(other.id); continue }
      let body = this.bodies.get(other.id)
      if (!body) this.bodies.set(other.id, body = new VaporBody(this.settings))
      body.update(other.conditions, dt, reducedMotion, other.aircraftId)
    }
    for (const id of this.bodies.keys()) if (!listed.has(id)) this.bodies.delete(id)
  }

  reset() { this.bodies.clear(); this.others = []; this.drawn = [] }

  /**
  Draws the chosen aircraft's vapor at half the drawing buffer `size`, reading the resolved scene
  `depth`. Returns the texture and its texel, or null when none drew (the composite then skips it).
  */
  render(renderer: WebGLRenderer, camera: Camera, size: Vector2, depth: DepthTexture) {
    this.drawn = []
    if (!this.bodies.size) return null
    const width = Math.max(1, Math.ceil(size.x / 2)), height = Math.max(1, Math.ceil(size.y / 2))
    const eye = new Vector3().setFromMatrixPosition(camera.matrixWorld)
    const boxes = new Map<string, NonNullable<ReturnType<typeof vaporScreenBox>>>()
    const candidates: VaporCandidate[] = []
    for (const other of this.others) {
      const body = this.bodies.get(other.id)
      if (!body) continue
      const visible = body.visible(OTHER_QUALITY)
      const screen = visible ? vaporScreenBox(other.matrix, camera, width, height) : null
      if (screen) boxes.set(other.id, screen)
      candidates.push({ id: other.id, distance: eye.distanceTo(new Vector3().setFromMatrixPosition(other.matrix)), visible, onScreen: !!screen })
    }
    const ids = pickVaporAircraft(candidates)
    if (!ids.length) return null
    if (this.target.width !== width || this.target.height !== height) this.target.setSize(width, height)
    const u = this.uniforms
    u.sceneDepth.value = depth
    u.cameraWorld.value.copy(camera.matrixWorld)
    u.inverseProjection.value.copy(camera.projectionMatrixInverse)
    const autoClear = renderer.autoClear, clearAlpha = renderer.getClearAlpha()
    renderer.getClearColor(this.clearColor)
    try {
      // Clear the whole target before any scissor: a clear under a scissor only clears its box.
      this.target.scissorTest = false
      renderer.setRenderTarget(this.target)
      renderer.setClearColor(0x000000, 0)
      renderer.clear(true, false, false)
      renderer.autoClear = false
      for (const id of ids) {
        const other = this.others.find(entry => entry.id === id)!, body = this.bodies.get(id)!, screen = boxes.get(id)!
        body.applyView(OTHER_QUALITY, camera, other.matrix, height)
        copyVaporUniforms(u, body.uniforms)
        this.target.scissor.set(screen.x, screen.y, screen.width, screen.height)
        this.target.scissorTest = true
        renderer.setRenderTarget(this.target)
        // One render per aircraft, so its uniforms upload before its quad draws.
        renderer.render(this.scene, this.camera)
        this.drawn.push(id)
      }
    } finally {
      renderer.autoClear = autoClear
      renderer.setClearColor(this.clearColor, clearAlpha)
      this.target.scissorTest = false
    }
    return { texture: this.target.texture, texel: new Vector2(1 / width, 1 / height) }
  }

  dispose() { this.target.dispose(); this.material.dispose(); this.bodies.clear() }
}
