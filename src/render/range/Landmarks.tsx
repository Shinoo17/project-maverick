import { useEffect, useMemo, useRef, useState } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import {
  AdditiveBlending, BoxGeometry, BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute,
  InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, PlaneGeometry, ShaderMaterial, UniformsLib,
  UniformsUtils, Vector3, type IUniform,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { hangars, landscape, solar, turbines } from '../../content/maps/saltwind'
import type { FlightWeather } from '../weather/FlightWeather'
import { SkyEnvironment } from '../aircraft/skyEnvironment'

// Bake painted static pieces into one draw per site, so a distant site can
// leave the frustum independently of the others.
function site() {
  const parts: BufferGeometry[] = []
  function add(shape: BufferGeometry, x: number, y: number, z: number, tint: string) {
    const count = shape.getAttribute('position').count, color = new Color(tint)
    const data = new Float32Array(3 * count)
    for (let i = 0; i < count; i++) color.toArray(data, i * 3)
    shape.setAttribute('color', new Float32BufferAttribute(data, 3))
    parts.push(shape.translate(x, y, z))
  }
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, tint: string) =>
    add(new BoxGeometry(w, h, d), x, y, z, tint)
  const tower = (x: number, y: number, z: number, bottom: number, top: number, h: number, tint: string) =>
    add(new CylinderGeometry(top, bottom, h, 14), x, y + h / 2, z, tint)
  return { add, box, tower, finish() {
    const geometry = mergeGeometries(parts)
    parts.forEach(p => p.dispose())
    return geometry
  } }
}

const white = '#ece8db', orange = '#dc581e', steel = '#57636b', glass = '#233941'
export function airfield() {
  const { add, box, tower, finish } = site()
  for (const x of hangars) {
    box(x, 6, 178, 70, 12, 46, '#b2b6b0')
    const roof = (length: number) => new CylinderGeometry(35.6, 35.6, length, 20, 1, false, -Math.PI / 2, Math.PI)
      .scale(1, 1, .36).rotateX(-Math.PI / 2)
    add(roof(48), x, 12, 178, white)
    for (let dz = -22; dz <= 22; dz += 11) add(roof(1.15).scale(1.018, 1.075, 1), x, 12, 178 + dz, steel)
    box(x, 7, 154, 58, 14, 2, glass)
    for (const side of [-1, 1]) {
      box(x + side * 15, 6.8, 152.8, 25, 13.6, 1, orange)
      box(x + side * 15, 10, 152, 24, 2, 1, glass)
      box(x + side * 33, 7.5, 153, 4, 15, 4, white)
    }
    box(x, 15.5, 152, 68, 1, 6, steel)
    box(x, 18, 153.7, 25, 2, 2, glass)
  }
  box(954, 4, 149, 48, 8, 28, '#bbbdb7')
  box(954, 7, 148, 49, 2, 29, glass)
  tower(960, 0, 130, 5, 3.5, 28, white)
  tower(960, 28, 130, 4, 8, 3, steel)
  tower(960, 31, 130, 8, 9, 5, glass)
  tower(960, 36, 130, 10, 10, 1, white)
  tower(960, 37, 130, .5, .25, 8, orange)
  for (let x = -80; x < 1300; x += 55) {
    for (const z of [-35, 35]) box(x, .54, z, 1.1, 1.08, 1.1, white)
  }
  return finish()
}

// Heliostats fill rings 2–14, 23 m apart, about 16 m apart along each ring, every other ring
// staggered by half a step. The ground shader paints their shadows from the same layout
// (heliostatShadow in range/shaders.ts): keep the two in step. With the sun down they lie flat.
const PIVOT = 5.6, RING = 23, SPACING = 16
function heliostats(sun: Vector3) {
  const { x, z, height } = solar
  const receiver = new Vector3(x, height - 10, z)
  const up = new Vector3(0, 1, 0), at = new Vector3(), normal = new Vector3(), axis = new Vector3(), slope = new Vector3()
  const list: { x: number; z: number; matrix: Matrix4 }[] = []
  for (let ring = 2; ring <= 14; ring++) {
    const radius = (ring + .5) * RING, count = Math.round(2 * Math.PI * radius / SPACING)
    for (let i = 0; i < count; i++) {
      const a = (i + .5 + ring % 2 * .5) * 2 * Math.PI / count
      at.set(x + radius * Math.sin(a), PIVOT, z + radius * Math.cos(a))
      // A mirror sends the sun to the receiver when its normal halves the angle between them.
      if (sun.y > .03) normal.subVectors(receiver, at).normalize().add(sun).normalize()
      else normal.set((x - at.x) * 1e-4, 1, (z - at.z) * 1e-4).normalize()
      // Azimuth-elevation drive: the tilt axis stays level.
      axis.crossVectors(up, normal).normalize()
      slope.crossVectors(axis, normal)
      list.push({ x: at.x, z: at.z, matrix: new Matrix4().makeBasis(axis, normal, slope).setPosition(at) })
    }
  }
  return list
}

export function solarField() {
  const { box, tower, finish } = site()
  const { x, z, height } = solar
  tower(x, 0, z, 10, 6, height - 24, white)
  tower(x, height - 24, z, 6, 9, 6, steel)
  tower(x, height - 2, z, 10, 10, 2, steel)
  box(x, 5, z, 44, 10, 36, white)
  return finish()
}

// One heliostat in its own frame: +Y is the mirror normal, X the level tilt axis through
// the pivot. 4 × 3 facets, each canted a little toward the centre, on a dark backing plate.
export function mirrorFacets() {
  const facets: BufferGeometry[] = []
  const cols = 4, rows = 3, w = 12 / cols, d = 9 / rows
  for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
    const cx = (c + .5) * w - 6, cz = (r + .5) * d - 4.5
    facets.push(new PlaneGeometry(w - .14, d - .14).rotateX(-Math.PI / 2)
      .rotateZ(cx * .003).rotateX(-cz * .003).translate(cx, .58, cz))
  }
  const geometry = mergeGeometries(facets)
  facets.forEach(f => f.dispose())
  return geometry
}
export function pedestal() {
  const { box, add, finish } = site()
  box(0, .2, 0, 1.4, .4, 1.4, '#a9a395')
  add(new CylinderGeometry(.24, .32, PIVOT - .4, 8), 0, (PIVOT - .4) / 2, 0, '#8d9396')
  return finish()
}
export function mirrorFrame() {
  const { box, add, finish } = site()
  box(0, .5, 0, 12.1, .1, 9.1, '#30373b')
  for (const x of [-4.5, -1.5, 1.5, 4.5]) box(x, .3, 0, .16, .3, 8.6, steel)
  add(new CylinderGeometry(.17, .17, 11.4, 8).rotateZ(Math.PI / 2), 0, 0, 0, steel)
  box(0, 0, 0, .9, .8, .9, '#6c7479')
  return finish()
}

export const farm = turbines.map(t => ({ ...t, y: landscape(t.x, t.z).height + t.height }))
export function windFarm(list = farm) {
  const { tower, box, finish } = site()
  for (const { x, y, z, height } of list) {
    tower(x, y - height - 3, z, 5.4, 2.1, height + 3, white)
    box(x, y, z, 6.5, 6.5, 13, white)
    box(x, y, z + 5, 6.6, 6.6, 2, orange)
  }
  return finish()
}
export function rotor() {
  const { add, finish } = site()
  for (let i = 0; i < 3; i++) {
    const a = i * 2 * Math.PI / 3
    add(new CylinderGeometry(.7, 2.7, 49, 5).translate(0, 24.5, 0).rotateZ(a), 0, 0, 0, white)
    add(new CylinderGeometry(.55, .7, 4, 5).translate(0, 51, 0).rotateZ(a), 0, 0, 0, orange)
  }
  return finish()
}

// The receiver the mirrors aim at (height - 10): white-hot tube panels, dimmed as cloud
// takes the sun. Unfogged in part, so it reads as a landmark through the haze.
const receiverVertex = `#include <fog_pars_vertex>
varying vec2 vUv;
void main() {
  vUv = uv;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`
const receiverFragment = `#include <fog_pars_fragment>
uniform float uSunlight;
varying vec2 vUv;
void main() {
  float seam = smoothstep(.36,.5,abs(fract(vUv.x*72.)-.5));
  float band = 1.-.4*pow(abs(vUv.y-.5)*2.,3.);
  float ribs = 1.-.3*step(.92,fract(vUv.y*4.));
  vec3 color = vec3(.96,.86,.66)*(.84+.16*(1.-seam))*band*ribs;
  gl_FragColor = vec4(mix(vec3(.62,.58,.5),color,.3+.7*uSunlight),1.);
  #include <fog_fragment>
  gl_FragColor.rgb = mix(gl_FragColor.rgb,color*(.3+.7*uSunlight),.2);
}`
// A faint camera-facing glare, drawn just in front of the receiver. It keeps a small
// minimum size on screen, so the receiver still glints from a few kilometres out.
const haloVertex = `uniform float uSunlight;
varying vec2 vPos;
varying float vStrength;
void main() {
  vPos = position.xy;
  vec4 centre = modelViewMatrix * vec4(0.,0.,0.,1.);
  centre.z += 14.;
  float dist = -centre.z;
  centre.xy += position.xy*max(28.,dist*.012);
  vStrength = uSunlight*(.45+.55*smoothstep(150.,900.,dist));
  gl_Position = projectionMatrix * centre;
}`
const haloFragment = `varying vec2 vPos;
varying float vStrength;
void main() {
  float r = length(vPos);
  float glow = exp(-r*r*9.)*.16 + exp(-r*26.)*.3;
  gl_FragColor = vec4(vec3(1.,.82,.56)*glow*vStrength,1.);
}`

export function Landmarks({ weather }: { weather: FlightWeather }) {
  // Sunlight on the receiver: none once the sun is down.
  const sunlight = useMemo<IUniform<number>>(() => ({ value: 1 }), [])
  const parts = useMemo(() => [airfield(), solarField(), windFarm()], [])
  const blades = useMemo(rotor, [])
  const material = useMemo(() => new MeshStandardMaterial({ vertexColors: true, roughness: .69 }), [])
  const gl = useThree(state => state.gl)
  // Built in the effect, not memoised: StrictMode's extra cleanup would leave a memoised
  // environment map disposed, and the mirrors black.
  const [field, setField] = useState<{ mirrors: InstancedMesh; frames: InstancedMesh; posts: InstancedMesh; receiver: Mesh; halo: Mesh; sky: SkyEnvironment } | null>(null)
  useEffect(() => {
    const sky = new SkyEnvironment(gl), facets = mirrorFacets(), frame = mirrorFrame(), post = pedestal()
    // Near-polished metal reflecting the sky; the sun's highlight glints where it reaches the receiver.
    const mirror = new MeshStandardMaterial({ color: '#c6d4de', metalness: 1, roughness: .07, envMapIntensity: 1.15 })
    const places = heliostats(weather.sun)
    const mirrors = new InstancedMesh(facets, mirror, places.length)
    const frames = new InstancedMesh(frame, material, places.length)
    const posts = new InstancedMesh(post, material, places.length)
    const tint = new Color(), cool = new Color('#b8cce0'), place = new Matrix4()
    places.forEach(({ x, z }, i) => {
      posts.setMatrixAt(i, place.makeTranslation(x, 0, z))
      // Slight differences in coating and dust between mirrors.
      mirrors.setColorAt(i, tint.setScalar(1).lerp(cool, ((i * 7919) % 13) / 13 * .35))
    })
    const unfollow = weather.followSun(() => {
      heliostats(weather.sun).forEach(({ matrix }, i) => { mirrors.setMatrixAt(i, matrix); frames.setMatrixAt(i, matrix) })
      for (const mesh of [mirrors, frames, posts]) { mesh.instanceMatrix.needsUpdate = true; mesh.computeBoundingSphere(); mesh.computeBoundingBox() }
    })
    const receiver = new Mesh(new CylinderGeometry(9, 9, 16, 32, 1, true), new ShaderMaterial({
      vertexShader: receiverVertex, fragmentShader: receiverFragment, fog: true, toneMapped: false,
      uniforms: { ...UniformsUtils.clone(UniformsLib.fog), uSunlight: sunlight },
    }))
    receiver.position.set(solar.x, solar.height - 10, solar.z)
    const halo = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
      vertexShader: haloVertex, fragmentShader: haloFragment, uniforms: { uSunlight: sunlight },
      transparent: true, depthWrite: false, blending: AdditiveBlending, toneMapped: false,
    }))
    halo.position.copy(receiver.position)
    // Billboarded in the shader: the plane's own bounds say nothing about where it is drawn.
    halo.frustumCulled = false; halo.renderOrder = 2
    halo.userData.behindClouds = true
    setField({ sky, mirrors, frames, posts, receiver, halo })
    return () => {
      setField(null); unfollow()
      mirrors.dispose(); frames.dispose(); posts.dispose()
      facets.dispose(); frame.dispose(); post.dispose(); mirror.dispose(); sky.dispose()
      for (const mesh of [receiver, halo]) { mesh.geometry.dispose(); (mesh.material as ShaderMaterial).dispose() }
    }
  }, [gl, material, sunlight, weather])
  const bladesRef = useRef<InstancedMesh>(null)
  const sites = useRef<Mesh[]>([])
  const matrix = useMemo(() => new Matrix4(), [])
  const time = useRef(0)
  useFrame(({ camera }, dt) => {
    time.current += Math.min(dt, .1)
    const { uSunlight, uSunTint } = weather.uniforms
    sunlight.value = uSunlight.value * uSunTint.value.x * (weather.sun.y > .03 ? 1 : 0)
    if (field) {
      field.sky.update(weather.reflection());
      (field.mirrors.material as MeshStandardMaterial).envMap = field.sky.texture
    }
    const rotors = bladesRef.current!
    sites.current.forEach(mesh => {
      const sphere = mesh.geometry.boundingSphere!
      mesh.visible = sphere.center.distanceToSquared(camera.position) < (9800 + sphere.radius) ** 2
    })
    if (field) {
      // Frames and pedestals are lost in a pixel or two past 2.5 km; the mirrors carry on.
      field.mirrors.visible = field.receiver.visible = field.halo.visible = sites.current[1].visible
      field.frames.visible = field.posts.visible = field.mirrors.visible
        && camera.position.distanceToSquared(field.mirrors.boundingSphere!.center) < 2500 ** 2
    }
    rotors.visible = sites.current[2].visible
    if (!rotors.visible) return
    farm.forEach(({ x, y, z }, i) => {
      matrix.makeRotationZ(i * 2.37 + time.current * (.96 + .04 * (i % 4)))
      rotors.setMatrixAt(i, matrix.setPosition(x, y, z - 7))
    })
    rotors.instanceMatrix.needsUpdate = true
  })
  useEffect(() => () => {
    parts.forEach(p => p.dispose()); blades.dispose(); material.dispose()
  }, [parts, blades, material])
  return <>
    {parts.map((geometry, i) => <mesh key={i} ref={m => {
      if (m) { m.geometry.computeBoundingSphere(); sites.current[i] = m }
    }} geometry={geometry} material={material} />)}
    {field && <primitive object={field.mirrors} />}
    {field && <primitive object={field.frames} />}
    {field && <primitive object={field.posts} />}
    {field && <primitive object={field.receiver} />}
    {field && <primitive object={field.halo} />}
    <instancedMesh ref={bladesRef} args={[blades, material, farm.length]} frustumCulled={false} />
  </>
}
