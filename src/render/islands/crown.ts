/*
Adaptive 3D crowns for the Monsoon canopy (ported from the Andaman Canopy kit, crown.mjs).

The LOD1 canopy is flat leaf cards. Close up, each card whose crown is at least 65 px tall on
screen (kept until it drops under 52 px) is swapped for a sculpted bush: a folded two-sided
crown with a leafy shoot, a bole and side sprays for trees, cupped fronds for palms and draped
folds for vines. The swap only rewrites the index range that is drawn: the original cards stay
in the first part of the index buffer, so a budget of 0 draws exactly the source canopy.

The bushes rely on the vertex order of the kit's LOD1 Monsoon canopy (four vertices per card,
BL, BR, TR, TL, and the atlas row in V). Do not reorder or re-atlas those files.

One budget (extra triangles) is shared by every canopy on screen; limestone.ts hands it out
nearest island first. The largest bushes on screen win when it runs out.
*/
import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Matrix4, type Camera, type InstancedMesh, type PerspectiveCamera } from 'three'

/** The most extra triangles the crowns of one canopy, or all of them together, may add. */
export const crownBudget = 12000

type Sculpt = ReturnType<typeof sculpt>

function sculpt(source: BufferGeometry, uvScale: number) {
  const p = source.attributes.position, u = source.attributes.uv, n = source.attributes.normal, c = source.attributes.color
  const index = source.index
  const cards = p.count / 4
  if (!index || !Number.isInteger(cards) || index.count !== 6 * cards) throw new Error('Invalid Monsoon geometry')
  let trees = 0
  const families = new Uint8Array(cards)
  for (let i = 0; i < cards; i++) {
    const a = i * 4
    if (!(u.getY(a) > u.getY(a + 3) && u.getY(a) === u.getY(a + 1) && u.getX(a) === u.getX(a + 3))) throw new Error('Unexpected Monsoon UV order ' + i)
    const row = Math.floor((u.getY(a) + u.getY(a + 2)) * 2 / uvScale)
    families[i] = row
    if (!row) trees++
  }
  const capacity = cards * 19 + trees * 16
  const P = new Float32Array(capacity * 3), N = new Float32Array(capacity * 3), C = new Float32Array(capacity * 3), U = new Float32Array(capacity * 2)
  const faces = capacity > 65535 ? new Uint32Array(3 * (cards * 20 + trees * 14)) : new Uint16Array(3 * (cards * 20 + trees * 14))
  const starts = new Uint32Array(cards + 1), bounds = new Float32Array(cards * 4)
  let count = 0, off = 0
  function put(x: number, y: number, z: number, nx: number, ny: number, nz: number, red: number, green: number, blue: number, s: number, t: number) {
    const a = count * 3, v = count * 2, f = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1)
    P[a] = x; P[a + 1] = y; P[a + 2] = z
    N[a] = nx * f; N[a + 1] = ny * f; N[a + 2] = nz * f
    C[a] = Math.min(1, red); C[a + 1] = Math.min(1, green); C[a + 2] = Math.min(1, blue)
    U[v] = s; U[v + 1] = t
    return count++
  }
  for (let i = 0; i < p.count; i++) put(p.getX(i), p.getY(i), p.getZ(i), n.getX(i), n.getY(i), n.getZ(i), c.getX(i), c.getY(i), c.getZ(i), u.getX(i), u.getY(i))
  function tri(a: number, b: number, d: number) { faces[off++] = a; faces[off++] = b; faces[off++] = d }
  const ring = new Uint32Array(8)
  for (let i = 0; i < cards; i++) {
    const v = i * 4, k = v * 3, j = v * 2, row = families[i]
    starts[i] = off
    const x = (P[k] + P[k + 3]) * .5, y = (P[k + 1] + P[k + 4]) * .5, z = (P[k + 2] + P[k + 5]) * .5
    const dx = P[k + 3] - P[k], dz = P[k + 5] - P[k + 2], w = Math.sqrt(dx * dx + dz * dz)
    const rx = dx / w, rz = dz / w, fx = -rz, fz = rx
    const hx = (P[k + 6] + P[k + 9]) * .5 - x, hy = (P[k + 7] + P[k + 10]) * .5 - y, hz = (P[k + 8] + P[k + 11]) * .5 - z
    const h = Math.sqrt(hx * hx + hy * hy + hz * hz), span = Math.min(w, h * 1.22)
    bounds[v] = x + .5 * hx; bounds[v + 1] = y + .5 * hy; bounds[v + 2] = z + .5 * hz; bounds[v + 3] = Math.max(w, h)
    const r = (C[k + 6] + C[k + 9]) * .5, g = (C[k + 7] + C[k + 10]) * .5, b = (C[k + 8] + C[k + 11]) * .5
    const seed = (((i + 9) * 1664525) ^ (i * 1013904223)) >>> 0
    const var1 = (seed & 255) / 255, var2 = ((seed >>> 16) & 255) / 255
    // Use the source outline, interpolating position and UV independently.
    function mid(s: number, t: number, depth: number, along: number, up: number, nr: number, ny: number, nf: number, shade: number) {
      const a = (1 - t) * (1 - s), d = (1 - t) * s, e = s * t, f = (1 - s) * t
      return put(
        a * P[k] + d * P[k + 3] + e * P[k + 6] + f * P[k + 9] + span * (depth * fx + along * rx),
        a * P[k + 1] + d * P[k + 4] + e * P[k + 7] + f * P[k + 10] + span * up,
        a * P[k + 2] + d * P[k + 5] + e * P[k + 8] + f * P[k + 11] + span * (depth * fz + along * rz),
        nr * rx + nf * fx, ny, nr * rz + nf * fz, r * shade, g * shade, b * shade,
        U[j] + s * (U[j + 2] - U[j]), U[j + 1] + t * (U[j + 5] - U[j + 1]))
    }
    ring[0] = v; ring[2] = v + 1; ring[4] = v + 2; ring[6] = v + 3
    if (row <= 1) {
      // Two convex sides with independent peaks. Keep the root fixed, roll the rim.
      const fold = .064 + .048 * var2
      ring[0] = mid(0, 0, fold, .095, .08, -.82, .08, .14, .31)
      ring[2] = mid(1, 0, -fold, -.09, .079, .86, .12, .09, .34)
      ring[4] = mid(1, 1, fold, -.073, -.105, .72, .84, .2, .83)
      ring[6] = mid(0, 1, -fold, .102, -.089, -.71, .7, .19, .88)
      ring[1] = mid(.5, 0, 0, 0, 0, 0, .13, .7, .35)
      ring[3] = mid(1, .49, .09 * var2, .019, .02, .97, .41, .12, .73)
      ring[5] = mid(.51, 1, .09 * (var2 - .55), 0, .035, 0, 1, .06, 1.10)
      ring[7] = mid(0, .53, -.1 * var1, -.029, -.02, -.95, .5, .09, .79)
      const depth = (row === 0 ? .23 : .20) + .05 * var1
      const front = mid(.4 + .17 * var2, .51 + .11 * var1, depth, 0, .022, .12, .46, 1, .81)
      const back = mid(.56 - .12 * var1, .52 + .14 * var2, -depth * .89, 0, .005, -.06, .52, -1, .74)
      for (let q = 0; q < 8; q++) {
        const a = ring[q], b = ring[(q + 1) % 8]
        tri(a, b, front); tri(b, a, back)
      }
      // A leafy off-axis shoot softens the ridge when viewed from above.
      {
        const branch = count, dir = var1 > .5 ? 1 : -1
        const tile = (seed >>> 8) & 3
        for (let l = 0; l < 5; l++) {
          const side = l === 4 ? 0 : l === 0 || l === 3 ? -1 : 1, top = l === 4 ? 0 : l < 2 ? -1 : 1
          const lean = .365 * side + .045 * top
          const depth = dir * ((.13 + .16 * top) + (l === 4 ? .133 : 0) + side * .059)
          const rise = .767 + .19 * top + .066 * side * (var2 - .45)
          const px = x + hx * rise + span * (lean * rx + depth * fx), py = y + hy * rise, pz = z + hz * rise + span * (lean * rz + depth * fz)
          const light = l === 4 ? .91 : top > 0 ? 1.08 : .49
          put(px, py, pz, side * .82 * rx + dir * .5 * fx, .72 + top * .34, side * .82 * rz + dir * .5 * fz,
            light * r, light * g, light * b, (tile * 313 + 156 + side * 151) * uvScale / 1254, (468 - top * 151) * uvScale / 1254)
        }
        for (let q = 0; q < 4; q++) tri(branch + q, branch + (q + 1) % 4, branch + 4)
      }
      if (row === 0) {
        // Triangular tapered bole. Sample bark from the original tree tile.
        const trunk = count
        for (let level = 0; level < 2; level++) for (let f = 0; f < 3; f++) {
          const th = 2.094395 * f + var1, cs = Math.cos(th), sn = Math.sin(th)
          const rad = span * (level ? .019 : .038), t = level ? .43 : -.013
          const nx = cs * rx + sn * fx, nz = cs * rz + sn * fz
          put(x + t * hx + rad * nx, y + t * hy, z + t * hz + rad * nz, nx, .2, nz, .40, .41, .34,
            (145 + 6 * f) * uvScale / 1254, (305 - level * 33) * uvScale / 1254)
        }
        for (let f = 0; f < 3; f++) {
          const a = trunk + f, d = trunk + (f + 1) % 3
          tri(a, a + 3, d); tri(d, a + 3, d + 3)
        }
        // Offset sprays around the lateral boughs break up a continuous dome.
        for (let m = 0; m < 2; m++) {
          const sign = m * 2 - 1, swing = m ? var1 : var2, tx = sign * .26, tz = sign * (.13 + .12 * swing), t = .52 + .22 * swing
          const ax = x + hx * t + span * (rx * tx + fx * tz), ay = y + hy * t, az = z + hz * t + span * (rz * tx + fz * tz)
          const l = count, tile = (seed >>> (m * 3)) & 3
          for (let q = 0; q < 5; q++) {
            const side = q === 4 ? 0 : q === 0 || q === 3 ? -1 : 1, up = q === 4 ? 0 : q < 2 ? -1 : 1
            const right = side * .229 + sign * up * .042, forward = -side * .123 + sign * (q === 4 ? .119 : up * .067)
            const light = q === 4 ? .87 : up === 1 ? 1.01 : .50
            put(ax + span * (rx * right + fx * forward), ay + span * (up * .162 + side * .037), az + span * (rz * right + fz * forward),
              rx * (side * .49 + sign * .4) + fx * sign * .62, .6 + up * .42, rz * (side * .49 + sign * .4) + fz * sign * .62,
              r * light, g * light, b * light, (tile * 313 + 156 + side * 151) * uvScale / 1254, (468 - up * 150) * uvScale / 1254)
          }
          for (let q = 0; q < 4; q++) tri(l + q, l + (q + 1) % 4, l + 4)
        }
      }
    } else {
      // Palms cup upward at the rachis, vines drape down in offset folds.
      const vine = row === 3
      ring[1] = mid(.5, 0, vine ? .122 : 0, 0, 0, 0, .25, .87, vine ? .74 : .37)
      ring[3] = mid(1, .5, vine ? -.076 : .16, .026, -.05, .8, .48, .47, .69)
      ring[5] = mid(.5, 1, vine ? .02 : .215, 0, vine ? 0 : .07, 0, .9, .35, vine ? .59 : 1.1)
      ring[7] = mid(0, .5, vine ? -.011 : -.112, -.01, .019, -.84, .55, .28, .64)
      const center = mid(.43 + .12 * var2, .55, vine ? .203 : -.104, .028, .03, .08, .54, .78, vine ? .98 : .72)
      for (let q = 0; q < 8; q++) tri(ring[q], ring[(q + 1) % 8], center)
    }
  }
  starts[cards] = off
  return { count, position: P.subarray(0, 3 * count), normal: N.subarray(0, 3 * count), color: C.subarray(0, 3 * count),
    uv: U.subarray(0, 2 * count), faces: faces.subarray(0, off), starts, bounds, cards, trees }
}

export interface Crown {
  geometry: BufferGeometry
  /** Picks the bushes for `mesh` (its instances, this camera) within `budget` extra triangles;
   * returns the triangles added. `height` is the viewport height in pixels. */
  update(mesh: InstancedMesh, camera: Camera, height: number, budget: number): number
  /** Draws the source cards only (for a shadow pass), then back to the chosen set. */
  shadow(): void
  restore(): void
}

/** Takes over `source` (the LOD1 canopy, still quantized: UVs in texels of `uvScale`). */
export function adaptiveCrown(source: BufferGeometry, uvScale = 1024): Crown {
  const { position, normal, uv, color, faces, starts, bounds, cards }: Sculpt = sculpt(source, uvScale)
  const base = source.index!.array
  const geometry = new BufferGeometry()
  const texels = new Int16Array(uv.length), rgb = new Uint8Array(color.length), norms = new Int8Array(normal.length)
  for (let i = 0; i < uv.length; i++) texels[i] = Math.round(uv[i])
  for (let i = 0; i < color.length; i++) {
    rgb[i] = Math.round(255 * color[i])
    norms[i] = Math.round(127 * normal[i])
  }
  geometry.setAttribute('position', new BufferAttribute(position, 3))
  geometry.setAttribute('uv', new BufferAttribute(texels, 2))
  geometry.setAttribute('color', new BufferAttribute(rgb, 3, true))
  geometry.setAttribute('normal', new BufferAttribute(norms, 3, true))
  const ix = faces instanceof Uint32Array ? new Uint32Array(2 * base.length + 3 * crownBudget) : new Uint16Array(2 * base.length + 3 * crownBudget)
  ix.set(base)
  geometry.setIndex(new BufferAttribute(ix, 1).setUsage(DynamicDrawUsage))
  geometry.setDrawRange(0, base.length)
  geometry.boundingSphere = source.boundingSphere?.clone() ?? null
  const scores = new Float32Array(cards), chosen = new Uint8Array(cards), was = new Uint8Array(cards)
  const buckets = new Int32Array(128), next = new Int32Array(cards)
  const mv = new Matrix4(), matrix = new Matrix4()
  let extras = 0, visibleStart = 0, visibleCount = base.length
  const shadow = () => { geometry.setDrawRange(0, base.length) }
  const restore = () => { geometry.setDrawRange(visibleStart, visibleCount) }
  function update(mesh: InstancedMesh, camera: Camera, height: number, budget: number) {
    budget = Math.min(crownBudget, budget)
    if (!mesh.count || !budget) {
      if (extras) { was.fill(0); extras = 0; visibleStart = 0; visibleCount = base.length; restore() }
      return 0
    }
    scores.fill(0); buckets.fill(-1); chosen.fill(0)
    const perspective = (camera as PerspectiveCamera).isPerspectiveCamera === true
    const far = (camera as PerspectiveCamera).far ?? Infinity, near = (camera as PerspectiveCamera).near ?? 0
    const px = camera.projectionMatrix.elements[0], py = camera.projectionMatrix.elements[5]
    const pixels = .5 * py * Math.min(height, 1080)
    for (let inst = 0; inst < mesh.count; inst++) {
      mesh.getMatrixAt(inst, matrix)
      mv.multiplyMatrices(camera.matrixWorldInverse, matrix)
      const m = mv.elements, scale = mv.getMaxScaleOnAxis()
      for (let i = 0; i < cards; i++) {
        const j = i * 4, x = bounds[j], y = bounds[j + 1], z = bounds[j + 2], diam = bounds[j + 3] * scale
        const vz = -(m[2] * x + m[6] * y + m[10] * z + m[14])
        if (vz < -diam || vz > far + diam) continue
        const threshold = was[i] ? 52 : 65
        if (perspective && vz > diam * pixels / threshold) continue
        const dx = m[0] * x + m[4] * y + m[8] * z + m[12], dy = m[1] * x + m[5] * y + m[9] * z + m[13]
        const depth = perspective ? Math.max(near, vz) : 1
        if (Math.abs(dx) > depth / px + diam || Math.abs(dy) > depth / py + diam) continue
        const size = diam * pixels / depth
        if (size < threshold) continue
        const score = size * (was[i] ? 1.16 : 1)
        if (score > scores[i]) scores[i] = score
      }
    }
    for (let i = 0; i < cards; i++) if (scores[i]) {
      const bin = Math.min(127, Math.floor(scores[i] * .28))
      next[i] = buckets[bin]; buckets[bin] = i
    }
    let used = 0
    for (let b = 127; b >= 0 && used + 6 <= budget; b--) for (let i = buckets[b]; i !== -1; i = next[i]) {
      const cost = ((starts[i + 1] - starts[i]) / 3 - 2) * mesh.count
      if (cost + used <= budget) { chosen[i] = 1; used += cost }
    }
    let changed = false
    for (let i = 0; i < cards; i++) if (was[i] !== chosen[i]) { changed = true; break }
    if (changed) {
      was.set(chosen)
      visibleStart = used ? base.length : 0
      visibleCount = base.length
      if (used) {
        let at = base.length
        for (let i = 0; i < cards; i++) {
          if (chosen[i]) { for (let j = starts[i]; j < starts[i + 1]; j++) ix[at++] = faces[j] }
          else for (let j = i * 6; j < i * 6 + 6; j++) ix[at++] = base[j]
        }
        visibleCount = at - base.length
        const index = geometry.index!
        index.clearUpdateRanges()
        index.addUpdateRange(visibleStart, visibleCount)
        index.needsUpdate = true
      }
      restore()
    }
    extras = used
    return used
  }
  return { geometry, update, shadow, restore }
}
