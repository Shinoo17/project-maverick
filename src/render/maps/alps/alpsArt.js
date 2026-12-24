/*
The tiling surface textures of Alps Valley (noise, cliff beds, tree tops) and the normals of its
10 m strip, made on the CPU: there are no image files. Ported from
example/alps-valley-demo-v4.html (sections 1 and 2) with the numbers unchanged.
*/
const pause = () => new Promise(done => setTimeout(done, 0))

/** 2048 × 2048 RGBA over the map, 20 m apart: signed distance to water + 160, ice, streams, lake depth.
 * The distance is the fine 10 m one where the map has it, so both the land and the water shader
 * put the shore in the same place. */
function groundMask({ mask, depth, shore }) {
  const n = 2048, m = 1024, out = new Uint8Array(n * n * 4)
  for (let y = 0, k = 0; y < n; y++) {
    const b = y >> 1, v = y & 1 && b < m - 1 ? m * 4 : 0
    for (let x = 0; x < n; x++, k += 4) {
      const a = x >> 1, u = x & 1 && a < m - 1 ? 4 : 0, q = (b * m + a) * 4
      out[k] = Math.max(0, Math.min(255, Math.round(shore((x - 1024) * 20, (y - 1024) * 20) + 160)))
      for (const c of [1, 2]) out[k + c] = (mask[q + c] + mask[q + c + u] + mask[q + c + v] + mask[q + c + u + v] + 2) >> 2
      out[k + 3] = depth[y * n + x]
    }
  }
  // The fine distance stops at +42 m; further out the coarse one goes on.
  for (let y = 0, k = 0; y < n; y++) for (let x = 0; x < n; x++, k += 4) if (out[k] >= 200) out[k] = Math.max(out[k], mask[((y >> 1) * m + (x >> 1)) * 4])
  return out
}

export async function createAlpsArt(world) {
  const { atlas, tileOf, columns: AC, side: AS, height10: h10 } = world
  const ground = groundMask(world)
  await pause()
  const TS = 65, atlasN = new Uint8Array(AS * AS * 4)
  for (let ty = 0; ty < 64; ty++) for (let tx = 0; tx < 64; tx++) {
    const t = tileOf[ty * 64 + tx]; if (t < 0) continue; const c0 = (t % AC) * TS, r0 = Math.floor(t / AC) * TS;
    for (let j = 0; j < TS; j++) for (let i = 0; i < TS; i++) { const q = (r0 + j) * AS + c0 + i, X = tx * 64 + i, Y = ty * 64 + j, e = i > 0 && j > 0 && i < 64 && j < 64; const nx = e ? atlas[q - 1] - atlas[q + 1] : h10(X - 1, Y) - h10(X + 1, Y), nz = e ? atlas[q - AS] - atlas[q + AS] : h10(X, Y - 1) - h10(X, Y + 1), l = 127.5 / Math.sqrt(nx * nx + nz * nz + 400); atlasN[q * 4] = 127.5 + nx * l; atlasN[q * 4 + 1] = 127.5 + nz * l; }
  }
  /* Curvature over ~20 m: ridges light, gullies dark. */
  for (let ty = 0; ty < 64; ty++) for (let tx = 0; tx < 64; tx++) { const t = tileOf[ty * 64 + tx]; if (t < 0) continue; const c0 = (t % AC) * TS, r0 = Math.floor(t / AC) * TS; for (let j = 0; j < TS; j++) for (let i = 0; i < TS; i++) { const q = (r0 + j) * AS + c0 + i, X = tx * 64 + i, Y = ty * 64 + j; const Q = (r0 + Math.min(62, Math.max(2, j))) * AS + c0 + Math.min(62, Math.max(2, i)), A2 = AS * 2, c = atlas[Q]; const v = 1.1 * (6 * c - atlas[Q - 1] - atlas[Q + 1] - atlas[Q - AS] - atlas[Q + AS] - .5 * (atlas[Q - AS - 1] + atlas[Q + AS + 1] + atlas[Q - AS + 1] + atlas[Q + AS - 1])) + .4 * (6 * c - atlas[Q - 2] - atlas[Q + 2] - atlas[Q - A2] - atlas[Q + A2] - .5 * (atlas[Q - A2 - 2] + atlas[Q + A2 + 2] + atlas[Q - A2 + 2] + atlas[Q + A2 - 2])); atlasN[q * 4 + 3] = Math.max(0, Math.min(255, 128 + v * 4.2)); } }
  await pause()
  const DN = 512, det = new Uint8Array(DN * DN * 4);
  {
    const hash = (x, y, s) => { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041); h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
    const gx = {}, layer = (P, s) => { const a = new Float32Array(P * P * 2); for (let y = 0; y < P; y++) for (let x = 0; x < P; x++) { const t = hash(x, y, s) * 6.2832; a[(y * P + x) * 2] = Math.cos(t); a[(y * P + x) * 2 + 1] = Math.sin(t); } return a; };
    const noise = (u, v, P, s) => {
      const g = gx[P + '_' + s] || (gx[P + '_' + s] = layer(P, s)); const x = u * P, y = v * P, xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
      const d = (i, j) => { const k = (((yi + j) % P) * P + (xi + i) % P) * 2; return g[k] * (fx - i) + g[k + 1] * (fy - j); };
      const a = fx * fx * fx * (fx * (fx * 6 - 15) + 10), b = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
      const p = d(0, 0), q = d(0, 1); return 1.5 * ((p + (d(1, 0) - p) * a) * (1 - b) + (q + (d(1, 1) - q) * a) * b);
    };
    const f = new Float32Array(DN * DN), g = new Float32Array(DN * DN);
    for (let y = 0, i = 0; y < DN; y++) for (let x = 0; x < DN; x++, i++) {
      const u = x / DN, v = y / DN; let a = .5, r = 0, rr = 0, w = 1, P = 6;
      for (let o = 0; o < 6; o++) { const n = noise(u, v, P, o); r += a * n; const c = 1 - Math.abs(noise(u, v, P, 20 + o)) * 1.6; rr += a * c * w; w = Math.min(1, Math.max(0, c)); a *= .52; P *= 2; }
      f[i] = r; g[i] = rr;
    }
    for (let y = 0, i = 0; y < DN; y++) for (let x = 0; x < DN; x++, i++) {
      const X = y * DN + (x + 1) % DN, x0 = y * DN + (x + DN - 1) % DN, Y = ((y + 1) % DN) * DN + x, y0 = ((y + DN - 1) % DN) * DN + x;
      det[i * 4] = Math.max(0, Math.min(255, 127.5 + f[i] * 190));
      det[i * 4 + 1] = Math.max(0, Math.min(255, 127.5 + (f[X] - f[x0] + (g[X] - g[x0]) * .6) * 1050));
      det[i * 4 + 2] = Math.max(0, Math.min(255, 127.5 + (f[Y] - f[y0] + (g[Y] - g[y0]) * .6) * 1050));
      det[i * 4 + 3] = Math.max(0, Math.min(255, (g[i] - .25) * 330));
    }
  }
  await pause()
  /* Cliffs: level beds and vertical cracks, in blocks of three sizes. */
  const KN = 512, cliff = new Uint8Array(KN * KN * 4);
  {
    let sd = 4711; const rnd = () => (sd = sd * 16807 % 2147483647) / 2147483647;
    const cuts = (n, j) => { const a = []; for (let i = 0; i < n; i++) a.push((i + (rnd() - .5) * j) / n); return a.sort((x, y) => x - y); };
    const levels = [[7, 5, 1.0, 5], [19, 13, .46, 2.6], [52, 34, .17, 1.4]].map(([beds, blk, amp, w]) => { const b = cuts(beds, .9); return { amp, w: w / KN, b, rows: b.map(() => { const hard = rnd(), n = Math.max(3, Math.round(blk * (.6 + rnd() * .9))); return { hard, c: cuts(n, 1), d: Array.from({ length: n }, () => [rnd(), (rnd() - .5) * 2.2, (rnd() - .5) * 1.2, rnd()]) }; }) }; });
    const find = (a, x) => { let i = a.length - 1; while (i >= 0 && a[i] > x) i--; return i < 0 ? a.length - 1 : i; };
    const D = (x, y, c) => det[(((y % DN) + DN) % DN * DN + ((x % DN) + DN) % DN) * 4 + c] / 255 - .5;
    const f = new Float32Array(KN * KN), tone = new Float32Array(KN * KN);
    for (let y = 0, i = 0; y < KN; y++) for (let x = 0; x < KN; x++, i++) {
      const wx = D(x, y, 0), wy = D(x + 191, y + 77, 0), u0 = x / KN + wx * .022 + D(x * 4, y * 4, 0) * .007, v0 = y / KN + wy * .014 + D(x * 4 + 90, y * 4, 0) * .005; let h = 0, t = 0;
      for (const L of levels) { const v = ((v0 % 1) + 1) % 1, u = ((u0 % 1) + 1) % 1, j = find(L.b, v), R = L.rows[j], k = find(R.c, u), b0 = L.b[j], b1 = j + 1 < L.b.length ? L.b[j + 1] : L.b[0] + 1, c0 = R.c[k], c1 = k + 1 < R.c.length ? R.c[k + 1] : R.c[0] + 1; let dv = v - b0, du = u - c0; if (dv < 0) dv += 1; if (du < 0) du += 1; const e = Math.min(dv, b1 - b0 - dv, (du) * 1.3, (c1 - c0 - du) * 1.3), q = R.d[k], cr = 1 - Math.min(1, Math.max(0, e / L.w)); h += L.amp * (R.hard * .75 + q[0] * .65 + (du / (c1 - c0) - .5) * q[1] * .45 + (dv / (b1 - b0) - .5) * q[2] * .45 - cr * cr * .35); t += L.amp * ((q[3] - .5) * .5 + (R.hard - .5) * .7); }
      f[i] = h + D(x * 2, y * 2, 0) * .7 + D(x * 6, y * 6, 0) * .22; tone[i] = t;
    }
    const at = (x, y) => f[((y + KN) % KN) * KN + (x + KN) % KN], B = 7, bl = new Float32Array(KN * KN), tmp = new Float32Array(KN * KN);
    for (let y = 0; y < KN; y++) { let a = 0; for (let k = -B; k <= B; k++) a += at(k, y); for (let x = 0; x < KN; x++) { tmp[y * KN + x] = a / (2 * B + 1); a += at(x + B + 1, y) - at(x - B, y); } }
    for (let x = 0; x < KN; x++) { let a = 0; for (let k = -B; k <= B; k++) a += tmp[((k + KN) % KN) * KN + x]; for (let y = 0; y < KN; y++) { bl[y * KN + x] = a / (2 * B + 1); a += tmp[((y + B + 1) % KN) * KN + x] - tmp[((y - B + KN) % KN) * KN + x]; } }
    const c8 = v => Math.max(0, Math.min(255, v));
    for (let y = 0, i = 0; y < KN; y++) for (let x = 0; x < KN; x++, i++) { cliff[i * 4] = c8(127.5 + tone[i] * 190); cliff[i * 4 + 1] = c8(127.5 + (at(x + 1, y) - at(x - 1, y)) * 210); cliff[i * 4 + 2] = c8(127.5 + (at(x, y + 1) - at(x, y - 1)) * 210); cliff[i * 4 + 3] = c8(128 + (f[i] - bl[i]) * 300); }
  }
  await pause()
  const CN = 256, can = new Uint8Array(CN * CN * 4);
  { /* Tree tops from above. */
    const G = 22, px = [], rnd = (() => { let s = 7; return () => (s = s * 16807 % 2147483647) / 2147483647; })();
    for (let i = 0; i < G * G; i++) px.push(rnd() * .8 + .1, rnd() * .8 + .1, rnd(), .75 + rnd() * .5);
    for (let y = 0, i = 0; y < CN; y++) for (let x = 0; x < CN; x++, i++) {
      const u = x / CN * G, v = y / CN * G, a = Math.floor(u), b = Math.floor(v); let m = 9, nx = 0, ny = 0, t = 0;
      for (let q = -1; q < 2; q++) for (let p = -1; p < 2; p++) { const k = (((b + q + G) % G) * G + (a + p + G) % G) * 4, dx = u - a - p - px[k], dy = v - b - q - px[k + 1], d = Math.hypot(dx, dy) * px[k + 3]; if (d < m) { m = d; nx = dx; ny = dy; t = px[k + 2]; } }
      can[i * 4] = 127.5 + Math.max(-1, Math.min(1, nx * 1.5)) * 127; can[i * 4 + 1] = 127.5 + Math.max(-1, Math.min(1, ny * 1.5)) * 127;
      can[i * 4 + 2] = Math.max(0, 1 - m * 1.05) * 255; can[i * 4 + 3] = t * 255;
    }
  }
  return { ground, normals: atlasN, detail: det, cliff, canopy: can }
}
