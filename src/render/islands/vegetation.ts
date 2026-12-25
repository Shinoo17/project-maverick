import {
  BufferGeometry, Color, CylinderGeometry, DoubleSide, Float32BufferAttribute, Group,
  DataTexture, LinearFilter, LinearMipmapLinearFilter, RedFormat, IcosahedronGeometry, InstancedMesh, MeshLambertMaterial, Object3D, OctahedronGeometry, Vector3,
} from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { airfield, buildings, gridStep, harbour, islandElevation, islandVertex, station, stationRoad } from '../../content/maps/archipelago'
import { outcrops, rockHeight } from '../../content/maps/karsts'
import { hash, noise } from '../../content/maps/terrainNoise'

// A bent trunk with seven folded, drooping fronds. One mesh per palm prototype.
export function palmGeometry(distant = false) {
  const trunk = new CylinderGeometry(.012, .025, .89, distant ? 3 : 5, 1, true).rotateZ(-.11).translate(.047, .38, 0).toNonIndexed()
  trunk.deleteAttribute('uv')
  const bark = new Float32Array(trunk.getAttribute('position').count * 3)
  for (let i = 0; i < bark.length; i += 3) bark.set([.47, .24, .12], i)
  trunk.setAttribute('color', new Float32BufferAttribute(bark, 3))
  const points: number[] = [], colors: number[] = []
  for (let i = 0; i < 7; i++) {
    const angle = 2 * Math.PI * i / 7, s = Math.sin(angle), c = Math.cos(angle)
    const leaf = (r: number, h: number, t: number) => [.097 + r*c - t*s, h, r*s + t*c]
    const start = leaf(0,.81,0), end = leaf(.41,.66+.046*(i%3),0)
    const left = leaf(.19,.84,-.065), right = leaf(.19,.84,.065), ridge = leaf(.17,.94,0)
    if (distant) points.push(...left,...end,...right)
    else points.push(...start,...left,...ridge,...ridge,...left,...end,...start,...ridge,...right,...right,...ridge,...end)
    for (let j = 0; j < (distant ? 3 : 12); j++) colors.push(.23+.09*(i%3),.58+.14*(i%2),.11)
  }
  const leaves = new BufferGeometry()
  leaves.setAttribute('position', new Float32BufferAttribute(points, 3))
  leaves.setAttribute('color', new Float32BufferAttribute(colors, 3))
  leaves.computeVertexNormals()
  const palm = mergeGeometries([trunk, leaves])
  trunk.dispose(); leaves.dispose()
  return palm
}

// A small, mipmapped ground mask gives tree clusters and buildings contact
// shadows. No per-frame shadow pass across the whole archipelago. The stamps are
// kept, and pressed again when the time of day moves the light.
function shadeMask() {
  const size = 2048, pixels = new Uint8Array(size * size)
  const texture = new DataTexture(pixels, size, size, RedFormat)
  texture.minFilter = LinearMipmapLinearFilter
  texture.magFilter = LinearFilter
  texture.generateMipmaps = true
  const stamps: number[] = []
  const stamp = (x: number, z: number, height: number, dx: number, dz: number, round: boolean, hardness = 1) => { stamps.push(x, z, height, dx, dz, round ? hardness : 0) }
  function* cast(sun: Vector3) {
    pixels.fill(0)
    for (let i = 0; i < stamps.length; i += 6) {
      press(sun, stamps[i], stamps[i+1], stamps[i+2], stamps[i+3], stamps[i+4], stamps[i+5])
      if (i % 6000 === 5994) yield
    }
    texture.needsUpdate = true
  }
  function press(sun: Vector3, x: number, z: number, height: number, dx: number, dz: number, hardness: number) {
    const u = size / 2 + (x - height*sun.x/sun.y)/5, v = size / 2 + (z - height*sun.z/sun.y)/5
    const a = dx/5, b = dz/5
    for (let i = Math.floor(u-a); i <= u+a; i++) for (let j = Math.floor(v-b); j <= v+b; j++) {
      if (i < 0 || i >= size || j < 0 || j >= size) continue
      const d = ((i+.5-u)/a)**2 + ((j+.5-v)/b)**2
      const index = j*size+i
      pixels[index] = Math.max(pixels[index], hardness ? 222 * Math.min(1, hardness * (1 - d)) : 245)
    }
  }
  // Project the actual silhouettes, leaving the water open between pillars.
  for (const rock of outcrops) {
    const { x,z,dx,dz } = rock
    for (let i = x-dx; i < x+dx; i += 10) for (let j = z-dz; j < z+dz; j += 10) {
      const h = rockHeight(i,j)
      if (!h) continue
      const steps = Math.ceil(h/26)
      for (let k = 0; k <= steps; k++) stamp(i,j,h*k/steps,12,12,true,2)
    }
  }
  for (const b of buildings) {
    if (b.kind === 'hangar') stamp(airfield.x+224,b.z,3,11,9,true)
    stamp(b.x,b.z,b.h*.15,b.dx,b.dz,b.kind === 'dish')
    stamp(b.x,b.z,b.h*.88,b.dx,b.dz,b.kind === 'dish')
  }
  return { texture, stamp, cast }
}

/** The inland tree, one metre tall at scale 1, and its crown alone. */
export function treeGeometry() {
  const canopy = new IcosahedronGeometry(.5, 0).translate(0,.6,0)
  const crown = canopy.getAttribute('position')
  for (let i = 0; i < crown.count; i++) {
    const x = crown.getX(i), y = crown.getY(i), z = crown.getZ(i)
    const spread = 1.36 - .49*y
    crown.setXYZ(i, x*spread, y + .09*Math.sin(x*15+z*8), z*spread*.88)
  }
  const trunk = new CylinderGeometry(.032,.052,.62,4).translate(0,.12,0).toNonIndexed()
  const tree = mergeGeometries([canopy,trunk])
  trunk.dispose()
  return { tree, canopy }
}

export function forest(low: boolean) {
  const shade = shadeMask()
  const { tree, canopy } = treeGeometry()
  // Match the actual crown extents instead of inflating distant trees.
  canopy.computeBoundingBox()
  const { min, max } = canopy.boundingBox!
  const distant = new OctahedronGeometry(.5).scale(max.x-min.x,max.y-min.y,max.z-min.z)
    .translate((max.x+min.x)/2,(max.y+min.y)/2,(max.z+min.z)/2)
  canopy.dispose()
  const groves: InstancedMesh[] = []
  const palm = palmGeometry(), farPalm = palmGeometry(true)
  const green = new MeshLambertMaterial({ flatShading: true })
  const fronds = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide })
  const group = new Group(), pose = new Object3D(), color = new Color()
  const spacing = low ? 32 : 20
  for (let tx = -5000; tx < 5000; tx += 2000) for (let tz = -5000; tz < 5000; tz += 2000) {
    const inland: number[] = [], beach: number[] = []
    for (let i = tx; i < tx + 2000; i += spacing) for (let j = tz; j < tz + 2000; j += spacing) {
      const x = i + hash(i, j) * spacing, z = j + hash(j, i + 21) * spacing
      const { shore, height, cliff } = islandVertex(Math.round(x/gridStep)*gridStep, Math.round(z/gridStep)*gridStep)
      // The GLBs already supply their own canopy.
      if (cliff || shore < 58 || height < 1) continue
      const along = Math.abs(z - airfield.z)
      if (x > airfield.x-108 && x < airfield.x+380 && along < 1560) {
        // Fringe the open grass beyond the apron and keep both thresholds clear.
        if (along < 820 || x < airfield.x+199 || hash(x,z) > .29) continue
        beach.push(x,islandElevation(x,z),z,11+hash(z,x)*9)
        shade.stamp(x,z,10,10,10,true)
        continue
      }
      if (Math.hypot(x - station.x, z - station.z) < 150 || Math.hypot(x - harbour.x, z - harbour.z) < 178) continue
      if (x > -360 && x < 850 && Math.abs(z - stationRoad(x)) < 26) continue
      if (z > -3770 && z < -2680 && Math.abs(x - (160 - .53*(z+3680))) < 23) continue
      const coastal = x < -1500 || shore < 135
      if (hash(i+32,j) > (coastal ? .42 : .46 + .77 * noise(x / 145, z / 145))) continue
      const y = islandElevation(x, z)
      if (y < 2 || Math.abs(islandElevation(x+7,z+7)-y) > 7) continue
      const h = (coastal ? 10 : 14) + hash(i, j+23) * (coastal ? 10 : 14)
      const batch = coastal ? beach : inland
      batch.push(x, y, z, h)
      const r = h * (coastal ? .46 : .69)
      shade.stamp(x,z,h*.56,r,r,true)
    }
    for (const points of [inland, beach]) {
      if (!points.length) continue
      const isPalm = points === beach
      const mesh = new InstancedMesh(isPalm ? palm : tree, isPalm ? fronds : green, points.length / 4)
      for (let k = 0; k < points.length; k += 4) {
        const x = points[k], y = points[k+1], z = points[k+2], h = points[k+3]
        pose.position.set(x,y,z); pose.rotation.y = h
        pose.scale.set(h*(isPalm ? 1 : 1.14),h*(isPalm ? 1 : .72+hash(z,x)*.29),h); pose.updateMatrix()
        mesh.setMatrixAt(k/4,pose.matrix)
        const t = hash(x,z)
        mesh.setColorAt(k/4, isPalm ? color.setScalar(.49+.48*t) : color.setRGB(.017+.064*t,.079+.124*t,.027+.017*t))
      }
      mesh.computeBoundingSphere()
      groves.push(mesh)
      group.add(mesh)
    }
  }
  // Keep full trees nearby. Distant crowns use eight faces, and the ground
  // mask and colour carry the forest beyond the haze.
  function update(camera: Vector3) {
    for (const grove of groves) {
      const bounds = grove.boundingSphere!
      const range = camera.distanceTo(bounds.center) - bounds.radius
      grove.visible = range < (low ? 3500 : 5900) * (grove.visible ? 1 : .9)
      const wasFar = grove.geometry === distant || grove.geometry === farPalm
      const far = range > (low ? 500 : 1100) * (wasFar ? .82 : 1.12)
      grove.geometry = grove.material === green ? (far ? distant : tree) : (far ? farPalm : palm)
    }
  }
  return { group, shade: shade.texture, castShade: shade.cast, update, dispose() {
    group.children.forEach(m => { if (m instanceof InstancedMesh) m.dispose() })
    shade.texture.dispose(); distant.dispose(); tree.dispose(); palm.dispose(); farPalm.dispose(); green.dispose(); fronds.dispose()
  } }
}
