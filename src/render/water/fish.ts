import { Color, DoubleSide, Group, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, MeshStandardMaterial, Vector3, type IUniform } from 'three'
import { hash } from '../../content/maps/terrainNoise'
import { coralDepth, reefAt } from '../../content/maps/bedPattern'
import { mapName, openSea, waterDepth } from '../../game/flight/seabed'
import type { WaterMap } from '../../game/flight/water'
import { randomStream } from '../vfx/effects'
import { fishBody, mantaBody } from './reefShapes'

/*
Schools of fish and a manta ray, after example/water-pro-max. Each school circles its own place on the bed, which
is the same every time; the few nearest to the eye are drawn, all in one call. The GPU swims them.
*/

/** One school at most lives in each square of this many metres. */
const HOME = 25
const SCHOOLS = 11, EACH = 72
/** Metres to which schools are looked for. */
const REACH = 120
const reefHues = [0xf08a24, 0x2f6fe0, 0xf2d23a, 0x3aa0d8, 0xd8dfe0, 0xe05a4a].map(hex => new Color(hex))
const silver = new Color(0xc4d4d8), olive = new Color(0x8b9470)

interface School { x: number; y: number; z: number; round: number; size: number; pace: number; tall: number; hue: Color; seed: number; away: number }

function schoolAt(map: WaterMap, i: number, j: number): Omit<School, 'away'> | null {
  const x = (i + .2 + .6 * hash(i, j + 71)) * HOME, z = (j + .2 + .6 * hash(i + 29, j)) * HOME, depth = waterDepth(map, x, z), pick = hash(i + 7, j + 13)
  if (depth < 3.2) return null
  const sea = openSea(map, x, z), reef = sea ? reefAt(x, z) * coralDepth(depth) : 0
  if (pick > (sea ? .2 + .8 * reef : .22)) return null
  const seed = hash(i + 3, j + 5), way = seed < .5 ? -1 : 1
  if (reef > .3 && seed < .72) return { x, z, y: -depth + Math.min(2.6, .45 * depth), round: 5, size: .1 + .09 * hash(i, j), pace: way * (.18 + .12 * pick), tall: 1.3, hue: reefHues[Math.floor(seed * 97) % reefHues.length], seed }
  // Larger ones hang in the open water over the bed.
  const mid = Math.min(depth * .5, 9)
  return { x, z, y: -mid, round: 8.5, size: sea ? .2 + .16 * hash(j, i) : .17, pace: way * .3, tall: Math.min(3.4, .3 * depth), hue: sea ? silver : olive, seed }
}

export function createFish(shared: { clock: IUniform; uSea: IUniform }) {
  const group = new Group()
  group.name = 'Fish'
  const body = fishBody(), geometry = new InstancedBufferGeometry(), count = SCHOOLS * EACH
  geometry.setIndex(body.index)
  for (const name of ['position', 'normal', 'color']) geometry.setAttribute(name, body.attributes[name])
  const list = (size: number) => new InstancedBufferAttribute(new Float32Array(count * size), size)
  const home = list(4), path = list(4), build = list(4), hue = list(3)
  geometry.setAttribute('home', home); geometry.setAttribute('path', path); geometry.setAttribute('build', build); geometry.setAttribute('hue', hue)
  geometry.instanceCount = 0
  const random = randomStream(411)
  const own = Array.from({ length: count }, () => [Math.sqrt(random.between(.12, 1)), random.between(-1, 1), random.between(0, 6.283), random.between(.75, 1.2), random.between(.7, 1.25), random.between(7, 12)])
  const material = new MeshStandardMaterial({ roughness: .42, metalness: .08, vertexColors: true })
  const swim = { eye: { value: new Vector3() } }
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, { clock: shared.clock }, swim)
    // `home`: middle and pace. `path`: radius, place in height, angle, own pace. `build`: length, tail beat, height of the school.
    shader.vertexShader = `attribute vec4 home, path, build; attribute vec3 hue; uniform float clock; uniform vec3 eye;
      ` + shader.vertexShader.replace('#include <color_vertex>', '#include <color_vertex>\nvColor.rgb*=hue;').replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
      float turn=path.z+clock*path.w*home.w*(6./path.x);
      vec3 mid=home.xyz+vec3(3.*sin(clock*.11+home.z),0.,3.*cos(clock*.09+home.x));
      vec3 at=mid+vec3(cos(turn)*path.x,path.y*build.z+.35*sin(clock*.5+path.z*3.),.85*sin(turn)*path.x);
      vec3 ahead=normalize(vec3(-sin(turn),.12*sin(clock*.4+path.z),.85*cos(turn))*sign(home.w));
      // They give way to whoever comes close.
      vec3 off=at-eye; float close=length(off), shy=1.-smoothstep(1.,5.,close);
      at+=off/max(.2,close)*shy*3.2; at.y=min(at.y,-.5);
      vec3 side=normalize(cross(ahead,vec3(0.,1.,0.))), top=cross(side,ahead);
      float beat=sin(clock*build.y*(1.+shy)+path.z*9.+position.x*2.6)*.16*(.55-position.x*.55);
      objectNormal=ahead*objectNormal.x+top*objectNormal.y+side*objectNormal.z;`)
      .replace('#include <begin_vertex>', `vec3 transformed=at+build.x*(ahead*position.x+top*position.y+side*(position.z+beat));`)
  }
  material.customProgramCacheKey = () => 'reef-fish'
  const fish = new Mesh(geometry, material)
  fish.frustumCulled = false

  const skin = new MeshStandardMaterial({ roughness: .6, vertexColors: true, side: DoubleSide })
  skin.onBeforeCompile = shader => {
    shader.uniforms.clock = shared.clock
    shader.vertexShader = 'uniform float clock;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n{ float a=abs(position.z); transformed.y+=sin(clock*1.5-a*1.1)*.3*a*a; }')
  }
  skin.customProgramCacheKey = () => 'reef-manta'
  const manta = new Mesh(mantaBody(), skin)
  manta.scale.setScalar(2.1)
  manta.frustumCulled = false
  group.add(fish, manta)

  let placed = '', looked = { x: 1e9, z: 0, map: '' }, near: School[] = []
  const lair = { x: 0, z: 0, depth: 0 }
  return {
    group,
    /** As the reef's update (reef.ts). */
    update(map: WaterMap, eye: Vector3, origin: { x: number; z: number }, share: number) {
      const name = mapName(map)
      swim.eye.value.set(eye.x - origin.x, eye.y, eye.z - origin.z)
      if (name !== looked.map || Math.hypot(eye.x - looked.x, eye.z - looked.z) > 6) {
        looked = { x: eye.x, z: eye.z, map: name }
        const a = Math.floor(eye.x / HOME), b = Math.floor(eye.z / HOME), n = Math.ceil(REACH / HOME)
        near = []
        for (let j = b - n; j <= b + n; j++) for (let i = a - n; i <= a + n; i++) {
          const school = schoolAt(map, i, j), away = school ? Math.hypot(school.x - eye.x, school.z - eye.z) : 1e9
          if (school && away < REACH) near.push({ ...school, away })
        }
        near = near.sort((p, q) => p.away - q.away).slice(0, SCHOOLS)
        // The ray patrols the middle of a wide square, where the water is deep enough for it.
        const wide = 170
        lair.x = (Math.floor(eye.x / wide) + .5) * wide; lair.z = (Math.floor(eye.z / wide) + .5) * wide
        lair.depth = openSea(map, lair.x, lair.z) ? Math.min(...[[0, 0], [30, 0], [-30, 0], [0, 26], [0, -26]].map(([x, z]) => waterDepth(map, lair.x + x, lair.z + z))) : 0
      }
      const each = Math.ceil(EACH * share), key = `${near.map(s => `${s.x},${s.z}`)}|${origin.x},${origin.z}|${each}`
      if (key !== placed) {
        placed = key
        let k = 0
        near.forEach((school, s) => {
          for (let f = 0; f < each; f++, k++) {
            const [r, high, angle, pace, size, beat] = own[s * EACH + f]
            home.setXYZW(k, school.x - origin.x, school.y, school.z - origin.z, school.pace)
            path.setXYZW(k, r * school.round, high, angle, pace)
            build.setXYZW(k, size * school.size, beat, school.tall, 0)
            hue.setXYZ(k, school.hue.r, school.hue.g, school.hue.b)
          }
        })
        geometry.instanceCount = k
        for (const attribute of [home, path, build, hue]) attribute.needsUpdate = true
      }
      fish.visible = geometry.instanceCount > 0
      manta.visible = lair.depth > 6.5
      if (manta.visible) {
        const clock = shared.clock.value as number, a = clock * .075, r = 21
        manta.position.set(lair.x - origin.x + Math.cos(a) * r * 1.25, -Math.min(6.5, .5 * lair.depth) + 1.1 * Math.sin(a * 2.3), lair.z - origin.z + Math.sin(a) * r)
        manta.rotation.set(Math.sin(a) * .05 - .24, -a - Math.PI / 2, 0, 'YXZ')
      }
    },
    dispose() {
      geometry.dispose(); body.dispose(); manta.geometry.dispose()
      material.dispose(); skin.dispose()
    },
  }
}
