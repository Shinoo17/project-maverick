import { useEffect, useMemo } from 'react'
import { Color, DodecahedronGeometry, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Vector3 } from 'three'
import { crimsonGround, redValley, riverX, tributaries } from '../../content/maps/crimson'
import { hash } from '../../content/maps/terrainNoise'
import { inRect } from '../../game/arcadeCore/landing'

// Clusters of talus and desert scrub provide scale at low altitude. Scenery only.
function scatter() {
  const items = new InstancedMesh(new DodecahedronGeometry(1), new MeshStandardMaterial({ flatShading: true }), 18000)
  const position = new Vector3(), scale = new Vector3(), rotation = new Quaternion(), up = new Vector3(0,1,0)
  const matrix = new Matrix4(), color = new Color()
  let count = 0
  for (let i = 0; i < 6200; i++) {
    const bank = i < 2010
    let z0 = hash(i,1)*9600-4800
    let x0 = bank ? riverX(z0)+(i%2 ? 1 : -1)*(130+hash(i,2)*160) : hash(i,2)*8400-4200
    // Concentrate small plants and gravel around the mouths, leaving the deep caves bare.
    if (i >= 1700 && bank) {
      const creek = tributaries[i%2]
      const s = hash(i,1)*(creek.source-creek.start)+creek.start
      if (s > creek.entry+60 && s < creek.exit-60) continue
      x0 = creek.sign*s
      z0 = creek.z(s) + (hash(i,2) > .5 ? 1 : -1)*(creek.width+25)
    }
    const shrub = bank || hash(i,3) > .81
    for (let j = 0; j < 6 && count < items.instanceMatrix.count; j++) {
      const x = x0+hash(i,4+j)*96-48, z = z0+hash(i,10+j)*96-48
      const y = crimsonGround(x,z)
      if (y < 1 || y > (shrub ? 60 : 230) || inRect(redValley.field,x,z)) continue
      if (Math.abs(crimsonGround(x+4,z)-y) + Math.abs(crimsonGround(x,z+4)-y) > 5) continue
      const s = (1+hash(i,16+j)**3*(shrub ? 5 : 11))*(1-.09*j)
      const bush = shrub && hash(i,22+j) < .78
      color.setHex(bush ? (bank ? 0x526547 : 0x978243) : 0x9d5036).multiplyScalar(.42+hash(i,28+j)*.93)
      rotation.setFromAxisAngle(up,hash(i,34+j)*6.28)
      matrix.compose(position.set(x,y,z),rotation,scale.set(1.3*s,s*(bush ? 1 : .78),s))
      items.setMatrixAt(count,matrix)
      items.setColorAt(count++,color)
    }
  }
  items.count = count
  return items
}

export function CrimsonScatter() {
  const items = useMemo(scatter,[])
  useEffect(() => () => { items.dispose(); items.geometry.dispose(); items.material.dispose() },[items])
  return <primitive object={items} />
}
