import { useEffect, useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import {
  BoxGeometry, BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute, InstancedMesh,
  Matrix4, Mesh, MeshStandardMaterial,
} from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { hangars, landscape, solar, turbines } from '../../content/maps/saltwind'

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
function airfield() {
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

function solarField() {
  const { box, tower, add, finish } = site()
  const { x, z, height } = solar
  tower(x, 0, z, 10, 6, height - 24, white)
  tower(x, height - 24, z, 6, 9, 6, steel)
  tower(x, height - 18, z, 9, 9, 16, '#fff2c6')
  tower(x, height - 2, z, 10, 10, 2, steel)
  box(x, 5, z, 44, 10, 36, white)
  // The outer rings of heliostats are in the ground material.
  for (let ring = 2; ring <= 7; ring++) {
    const radius = (ring + .5) * 23
    for (let i = 0; i < ring * 8; i++) {
      const a = (i + .5) * Math.PI / (ring * 4)
      const mirror = new BoxGeometry(12, 1, 9).rotateX(-.42).rotateY(a)
      add(mirror, x + radius * Math.sin(a), 4, z + radius * Math.cos(a), i % 3 ? '#52687d' : '#8ba3ab')
    }
  }
  return finish()
}

const farm = turbines.map(t => ({ ...t, y: landscape(t.x, t.z).height + t.height }))
function windFarm() {
  const { tower, box, finish } = site()
  for (const { x, y, z, height } of farm) {
    tower(x, y - height - 3, z, 5.4, 2.1, height + 3, white)
    box(x, y, z, 6.5, 6.5, 13, white)
    box(x, y, z + 5, 6.6, 6.6, 2, orange)
  }
  return finish()
}
function rotor() {
  const { add, finish } = site()
  for (let i = 0; i < 3; i++) {
    const a = i * 2 * Math.PI / 3
    add(new CylinderGeometry(.7, 2.7, 49, 5).translate(0, 24.5, 0).rotateZ(a), 0, 0, 0, white)
    add(new CylinderGeometry(.55, .7, 4, 5).translate(0, 51, 0).rotateZ(a), 0, 0, 0, orange)
  }
  return finish()
}

export function Landmarks() {
  const parts = useMemo(() => [airfield(), solarField(), windFarm()], [])
  const blades = useMemo(rotor, [])
  const material = useMemo(() => new MeshStandardMaterial({ vertexColors: true, roughness: .69 }), [])
  const bladesRef = useRef<InstancedMesh>(null)
  const sites = useRef<Mesh[]>([])
  const matrix = useMemo(() => new Matrix4(), [])
  const time = useRef(0)
  useFrame(({ camera }, dt) => {
    time.current += Math.min(dt, .1)
    const rotors = bladesRef.current!
    sites.current.forEach(mesh => {
      const sphere = mesh.geometry.boundingSphere!
      mesh.visible = sphere.center.distanceToSquared(camera.position) < (9800 + sphere.radius) ** 2
    })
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
    <instancedMesh ref={bladesRef} args={[blades, material, farm.length]} frustumCulled={false} />
  </>
}
