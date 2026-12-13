import { useEffect, useMemo } from 'react'
import { useLoader, useThree } from '@react-three/fiber'
import { BoxGeometry, BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute, Matrix4, Mesh, type Object3D } from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { airfield, buildings, harbour } from '../../content/maps/archipelago'
import hangarUrl from './assets/Hangar-01.glb?url'
import towerUrl from './assets/Control-Tower.glb?url'
import dishUrl from './assets/Satellite-Dish.glb?url'

// The Blender kit uses flat material colours only. Bake those to vertices
// and batch the whole base instead of drawing every submesh of each copy.
function buildBase(hangar: Object3D, tower: Object3D, dish: Object3D) {
  const parts: BufferGeometry[] = []
  function add(geometry: BufferGeometry, color: Color) {
    const n = geometry.getAttribute('position').count
    const colors = new Float32Array(n * 3)
    for (let i = 0; i < n; i++) color.toArray(colors, i * 3)
    geometry.setAttribute('color', new Float32BufferAttribute(colors, 3))
    geometry.deleteAttribute('uv')
    parts.push(geometry)
  }
  function box(x: number, y: number, z: number, w: number, h: number, d: number, color: string) {
    add(new BoxGeometry(w, h, d).translate(x, y, z), new Color(color))
  }
  for (const b of buildings) {
    const { x, y, z, dx, dz, h } = b
    const model = b.kind === 'hangar' ? hangar : b.kind === 'tower' ? tower : b.kind === 'dish' ? dish : null
    if (model) {
      const yaw = b.kind === 'dish' ? (z + 120) * .011 - .85 : -Math.PI / 2
      const transform = new Matrix4().makeRotationY(yaw).setPosition(x, y, z)
      model.updateMatrixWorld()
      model.traverse(node => {
        if (node instanceof Mesh) add(node.geometry.clone().applyMatrix4(node.matrixWorld).applyMatrix4(transform), node.material.color)
      })
    } else {
      box(x, y+h/2, z, 2*dx,h,2*dz, '#c5c5b5')
      box(x, y+h, z, 2*dx+1,1,2*dz+1, '#879594')
      if (b.kind === 'hq') {
        for (let floor = 3; floor < h; floor += 4) box(x, y+floor, z, 2*dx+.3,1.8,2*dz+.3,'#254553')
        box(x, y+h+1, z, 8,2,10, '#a6b1ac')
      } else box(x, y+4, z-dz, 23,8,.5,'#3b484b')
    }
  }
  // Parked trainers and ground carts. Simple silhouettes at flight scale.
  for (const b of buildings.filter(b => b.kind === 'hangar')) {
    const { z, y } = b, x = airfield.x + 224
    const hull = new CylinderGeometry(.48,1.25,13,8).rotateZ(-Math.PI/2).translate(x+1,y+2.2,z)
    add(hull, new Color('#acb9bb'))
    add(new CylinderGeometry(1.25,.09,5,8).rotateZ(-Math.PI/2).translate(x-8,y+2.2,z), new Color('#dae1db'))
    box(x-3,y+3.28,z,4.6,.92,1.34,'#244451')
    box(x+7,y+2.62,z,2.8,.34,7,'#bac4c4')
    box(x+7,y+3.7,z,2.3,3.1,.38,'#aeb7b5')
    box(x+7,y+5.3,z,2.3,.35,.39,'#d45a29')
    for (const side of [-1,1]) {
      add(new BoxGeometry(3.45,.44,8.6).rotateY(.46*side).translate(x+.52,y+2,z+side*4),new Color('#c2cbcc'))
      box(x+1,y+.9,z+side*1.55,.68,1.8,.49,'#313e43')
    }
    box(x-5,y+.94,z,.55,1.88,.35,'#313e43')
    box(x+30,y+.65,z+28,3.4,1.3,6.2,'#c78235')
    box(x+30,y+1.92,z+26,3,1.25,2.1,'#445357')
  }
  // Two low piers and a row of painted freight containers.
  for (const x of [harbour.x - 70, harbour.x + 70]) {
    box(x, 2, -3880, 26, 5, 250, '#777975')
    for (let i = 0; i < 7; i++) box(x + 7, 6, -3780 - i*16, 4, 3, 12, ['#b0643c','#596c71','#9aabaf'][i%3])
  }
  for (const side of [-1, 1]) for (let i = -23; i <= 23; i++) {
    box(airfield.x + side*33, airfield.height+.45, airfield.z + i*60, .8,.9,1.15,'#f4de99')
  }
  const merged = mergeGeometries(parts)
  parts.forEach(p => p.dispose())
  return merged
}

export function Airbase() {
  const [hangar, tower, dish] = useLoader(GLTFLoader, [hangarUrl, towerUrl, dishUrl])
  const base = useMemo(() => buildBase(hangar.scene, tower.scene, dish.scene), [hangar, tower, dish])
  const invalidate = useThree(s => s.invalidate)
  useEffect(() => { invalidate(); return () => base.dispose() }, [base, invalidate])
  return <mesh geometry={base}><meshStandardMaterial vertexColors roughness={.82} /></mesh>
}
