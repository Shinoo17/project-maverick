/*
The rings on the flat training range, drawn from the live world: the ring course being flown
(src/game/playground/course.ts), or with no course the three practice rings on the spawn line.
A course can change without the scene being rebuilt (the runtime restarts), so the rings are a
fixed pool placed every frame, not React children.

  next ring     solid amber, glowing
  ring after    white, half see-through: where the line goes next
  later rings   faint white
  passed        hidden
*/
import { useEffect, useMemo, useRef, type RefObject } from 'react'
import { useFrame } from '@react-three/fiber'
import { Group, Mesh, MeshStandardMaterial, Quaternion, TorusGeometry, Vector3 } from 'three'
import { courses } from '../../game/playground/course'
import { trainingRings } from '../../game/playground/practice'
import type { WorldState } from '../../game/state/WorldState'

const POOL = 96
/** The practice rings: facing +x, 400 m up on the spawn line. */
const PRACTICE = { y: 400, radius: 65 }
const axis = new Vector3(0, 0, 1), facing = new Vector3(), upAxis = new Vector3(0, 1, 0)

export function CourseRings({ world, practiceRings }: { world: RefObject<WorldState | null>; /** The map shows the practice rings when no course is flown. */ practiceRings: boolean }) {
  const group = useRef<Group>(null)
  // One ring geometry per radius, the tube as thick as example/flight-control's (3.2 m on 42 m).
  const geometry = useMemo(() => new TorusGeometry(1, 0.05, 10, 72), [])
  const sized = useMemo(() => new Map<number, TorusGeometry>(), [])
  const ringOf = (radius: number) => {
    let ring = sized.get(radius)
    if (!ring) { ring = new TorusGeometry(radius, 3, 10, 72); sized.set(radius, ring) }
    return ring
  }
  const materials = useMemo(() => ({
    next: new MeshStandardMaterial({ color: '#ffb02e', emissive: '#ff8a00', emissiveIntensity: 1.1, roughness: 0.4 }),
    after: new MeshStandardMaterial({ color: '#ffffff', emissive: '#9fc6ff', emissiveIntensity: 0.5, transparent: true, opacity: 0.7, roughness: 0.5 }),
    later: new MeshStandardMaterial({ color: '#ffffff', emissive: '#7d8fa8', emissiveIntensity: 0.3, transparent: true, opacity: 0.35, roughness: 0.5, depthWrite: false }),
    practice: new MeshStandardMaterial({ color: '#f2b545', emissive: '#7a4f0f', emissiveIntensity: 0.7, roughness: 0.45, metalness: 0.15 }),
  }), [])
  const meshes = useMemo(() => Array.from({ length: POOL }, () => { const mesh = new Mesh(geometry, materials.later); mesh.visible = false; return mesh }), [geometry, materials])
  useEffect(() => () => { geometry.dispose(); sized.forEach(ring => ring.dispose()); sized.clear(); Object.values(materials).forEach(material => material.dispose()) }, [geometry, sized, materials])
  const quaternion = useMemo(() => new Quaternion(), [])

  useFrame(() => {
    const course = world.current?.practice.course ?? null
    meshes.forEach(mesh => { mesh.visible = false })
    if (!course) {
      if (!practiceRings) return
      trainingRings.forEach((x, i) => {
        const mesh = meshes[i]
        mesh.visible = true; mesh.material = materials.practice; mesh.geometry = geometry
        mesh.position.set(x, PRACTICE.y, 0); mesh.quaternion.setFromAxisAngle(upAxis, Math.PI / 2)
        mesh.scale.setScalar(PRACTICE.radius)
      })
      return
    }
    courses[course.level].forEach((ring, i) => {
      const mesh = meshes[i]
      if (!mesh || i < course.next) return
      mesh.visible = true
      mesh.material = i === course.next ? materials.next : i === course.next + 1 ? materials.after : materials.later
      mesh.position.set(ring.centre.x, ring.centre.y, ring.centre.z)
      mesh.quaternion.copy(quaternion.setFromUnitVectors(axis, facing.set(ring.normal.x, ring.normal.y, ring.normal.z)))
      mesh.geometry = ringOf(ring.radius); mesh.scale.setScalar(1)
    })
  })
  return <group ref={group}>{meshes.map((mesh, i) => <primitive key={i} object={mesh} />)}</group>
}
