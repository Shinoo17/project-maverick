import {
  CustomBlending, Group, Mesh, OneMinusSrcAlphaFactor, SrcAlphaFactor, ZeroFactor,
  Vector3, type BufferGeometry, type Matrix4, type MeshStandardMaterial, type Plane,
} from 'three'
import { outcrops } from '../../content/maps/karsts'
import type { WaterMap } from '../../game/flight/water'

/*
The underwater view (water/underwater.ts) is its own small scene around the wreck, so the
karsts of the flight scene never reach it. The island layer (limestone.ts) offers the best rock
it has loaded for each shape: the overview at once, then the detail and LOD1 rocks. Their bases
reach below the seabed (scripts/prepare-andaman.mjs), so the copies stand on the bed.
*/
type Rock = { geometry: BufferGeometry, material: MeshStandardMaterial, matrixWorld: Matrix4 }
const library = new Map<string, { rock: Rock, rank: number }>()
let revision = 0

/** rank: 0 overview, 1 detail, 2 LOD1. A better rank replaces the shape's rock. */
export function offerRock(name: string, rock: Rock, rank: number) {
  const held = library.get(name)
  if (held && held.rank >= rank) return
  library.set(name, { rock, rank })
  revision++
}
/** Forget rocks whose geometry is about to be disposed. */
export function withdrawRocks(rocks: Rock[]) {
  for (const [name, { rock }] of library) {
    if (rocks.includes(rock)) { library.delete(name); revision++ }
  }
}

// Same haze and absorption as the seabed (water/seabed.ts). Alpha 0 tags the rock like the
// bed: the waterline pass adds no second haze, and from above it shows through like the bed.
const haze = `
  vec3 rockEye = vRockWorld - cameraPosition;
  float rockRange = length(rockEye);
  vec3 rockFog = mix(vec3(.001,.016,.037), vec3(.006,.19,.24), pow(smoothstep(-.8,.34,rockEye.y/rockRange),2.));
  gl_FragColor = vec4(mix(rockFog, gl_FragColor.rgb*exp(min(vRockWorld.y,0.)*vec3(.049,.021,.014)),
    exp(-.00035*rockRange*rockRange)), 1.);`
function underwaterMaterial(source: MeshStandardMaterial, surface: Plane) {
  const m = source.clone()
  m.clippingPlanes = [surface]
  m.blending = CustomBlending
  m.blendSrc = SrcAlphaFactor; m.blendDst = OneMinusSrcAlphaFactor
  m.blendSrcAlpha = ZeroFactor; m.blendDstAlpha = ZeroFactor
  m.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec3 vRockWorld;\n' + shader.vertexShader.replace('#include <project_vertex>',
      '#include <project_vertex>\n vRockWorld = (modelMatrix * vec4(transformed, 1.)).xyz;')
    shader.fragmentShader = 'varying vec3 vRockWorld;\n' + shader.fragmentShader.replace('#include <opaque_fragment>',
      '#include <opaque_fragment>\n' + haze)
  }
  m.customProgramCacheKey = () => 'submerged-karst-v1'
  return m
}

// The bed and its haze end about 80 m from the wreck.
const reach = 110

export function submergedKarsts(surface: Plane) {
  const group = new Group()
  group.name = 'Submerged karsts'
  const materials = new Map<MeshStandardMaterial, MeshStandardMaterial>()
  const size = new Vector3()
  let built = -1, at: Vector3 | undefined
  function clear() {
    group.clear()
    for (const m of materials.values()) m.dispose()
    materials.clear()
  }
  return {
    group,
    update(map: WaterMap, end: Vector3) {
      if (built === revision && at?.equals(end)) return
      clear()
      built = revision
      at = end.clone()
      if (!map.islands) return
      for (const rock of outcrops) {
        const u = rock.x - end.x, v = rock.z - end.z
        if (Math.abs(u) > rock.dx + reach || Math.abs(v) > rock.dz + reach) continue
        const source = library.get(rock.asset)?.rock
        if (!source) continue
        let material = materials.get(source.material)
        if (!material) materials.set(source.material, material = underwaterMaterial(source.material, surface))
        const mesh = new Mesh(source.geometry, material)
        mesh.matrixAutoUpdate = false
        mesh.matrix.makeRotationY(rock.yaw).scale(size.setScalar(rock.scale)).setPosition(u, -end.y, v)
          .multiply(source.matrixWorld)
        group.add(mesh)
      }
    },
    dispose: clear,
  }
}
