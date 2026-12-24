/*
The bridges, the dam and the rock arch of Alps Valley: the mesh to draw and the solids to hit,
built together so what is seen is what is struck. Ported from example/alps-valley-demo-v4.html
(section 10.5) with the numbers unchanged.

A gate's frame: `a` runs across the valley, `b` along the flight direction (dx, dz), y is altitude.
Solids: t 0 = a box in that frame (a0..a1, y0..y1, |b| <= hb), t 2 = a capsule from a to b.
*/
export function buildAlpsStructures(gates, getHeight) {
  const prims = []
  const P = [], NR = [], C = [], K = []; const STONE = [.40, .37, .32], CONC = [.50, .50, .485], PALE = [.60, .60, .585], ROCK = [.27, .262, .245], STEEL = [.62, .64, .66];
  const tri = (a, b, c, col, k) => { const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2]; let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz); if (l < 1e-6) return; nx /= l; ny /= l; nz /= l; for (const p of [a, b, c]) { P.push(...p); NR.push(nx, ny, nz); C.push(...col); K.push(k); } };
  const quad = (a, b, c, d, col, k) => { tri(a, b, c, col, k); tri(a, c, d, col, k); };
  const frame = g => (a, y, b) => [g.x - g.dz * a + g.dx * b, y, g.z + g.dx * a + g.dz * b];
  /* Tapered box: half widths (a, b) at the base and the top. */
  const frustum = (F, a, b, y0, y1, a0, b0, a1, b1, col, k) => { const q = (y, s, t) => [F(a - s, y, b - t), F(a + s, y, b - t), F(a + s, y, b + t), F(a - s, y, b + t)], l = q(y0, a0, b0), u = q(y1, a1, b1); for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; quad(l[i], u[i], u[j], l[j], col, k); } quad(u[0], u[3], u[2], u[1], col, k); quad(l[0], l[1], l[2], l[3], col, k); };
  const hitBox = (g, a0, a1, y0, y1, hb, gate) => prims.push({ t: 0, x: g.x, z: g.z, dx: g.dx, dz: g.dz, a0, a1, y0, y1, hb, gate });
  const ground = (g, a) => getHeight(g.x - g.dz * a, g.z + g.dx * a);
  /* From the middle of the bridge to where the ground is as high as the deck. */
  const reach = (g, y, sg) => { let a = 90; while (a < 760 && ground(g, sg * a) < y) a += 6; return sg * (a + 8); };
  const span = (F, g, y0, y1, l, r, hw0, hw1, col, k) => frustum(F, (l + r) / 2, 0, y0, y1, (r - l) / 2, hw0, (r - l) / 2, hw1, col, k);
  const gate = n => gates.find(g => g.n === n);

  { /* 1. Stone railway viaduct: 80 m openings. */
    const g = gate('viaduct'), F = frame(g), nm = g.n, top = g.g + g.top, sp = g.g + 55, r = 40, pt = 94; const b = 6.5, L = reach(g, top - 3, -1), Rr = reach(g, top - 3, 1);
    for (let k = -8; k <= 8; k++) {
      const c = k * pt; if (Math.min(ground(g, c - 47), ground(g, c), ground(g, c + 47)) > top - 4) continue; let pa = c - 47, py = sp; const pts = [[c - 47, sp - 2], [c - 40, sp - 2]]; for (let i = 0; i <= 14; i++) { const t = Math.PI * (1 - i / 14); pts.push([c + Math.cos(t) * r, sp + Math.sin(t) * r]); } pts.push([c + 40, sp - 2], [c + 47, sp - 2]);
      for (let i = 1; i < pts.length; i++) { const [a0, y0] = pts[i - 1], [a1, y1] = pts[i]; if (a1 - a0 < .01) continue; quad(F(a0, y0, -b), F(a0, top, -b), F(a1, top, -b), F(a1, y1, -b), STONE, 0); quad(F(a1, y1, b), F(a1, top, b), F(a0, top, b), F(a0, y0, b), STONE, 0); quad(F(a0, y0, b), F(a0, y0, -b), F(a1, y1, -b), F(a1, y1, b), STONE.map(v => v * .8), 0); hitBox(g, a0, a1, Math.min(y0, y1), top, b, nm); }
      for (const a of [c - 47, c + 47]) { const y = ground(g, a) - 14; if (y < sp) { frustum(F, a, 0, y, sp, 8.6, 10, 7, 6.9, STONE, 0); hitBox(g, a - 8, a + 8, y, sp, 9, nm); } }
    }
    span(F, g, top - .2, top + 2.2, L, Rr, 7.6, 7.6, PALE, 0); hitBox(g, L, Rr, top, top + 2.2, 7.6, nm);
  }
  { /* 2. Single concrete arch. */
    const g = gate('arch'), F = frame(g), nm = g.n, top = g.g + g.top, L = 128, y = a => g.g + 60 + 70 * (1 - (a / L) ** 2); const n = 26, b = 5.2, Lf = reach(g, top - 7, -1), Rr = reach(g, top - 7, 1);
    for (let i = 0; i < n; i++) { const a0 = -L + 2 * L * i / n, a1 = -L + 2 * L * (i + 1) / n, t0 = 6 + 5 * Math.abs(a0 / L), t1 = 6 + 5 * Math.abs(a1 / L), y0 = y(a0), y1 = y(a1); quad(F(a0, y0, -b), F(a0, y0 + t0, -b), F(a1, y1 + t1, -b), F(a1, y1, -b), CONC, 1); quad(F(a1, y1, b), F(a1, y1 + t1, b), F(a0, y0 + t0, b), F(a0, y0, b), CONC, 1); quad(F(a0, y0, b), F(a0, y0, -b), F(a1, y1, -b), F(a1, y1, b), CONC, 1); quad(F(a0, y0 + t0, -b), F(a0, y0 + t0, b), F(a1, y1 + t1, b), F(a1, y1 + t1, -b), CONC, 1); hitBox(g, a0, a1, Math.min(y0, y1), Math.max(y0 + t0, y1 + t1), b, nm); }
    for (let a = -640; a <= 640; a += 16) { const lo = Math.abs(a) < L ? y(a) + 5 : ground(g, a) - 8; if (lo > top - 9) continue; if (Math.abs(a) >= L && (a / 16 & 1)) continue; const w = Math.abs(a) < L ? 1.1 : 2; frustum(F, a, 0, lo, top - 6, w, 4.6, w, 4.6, CONC, 1); hitBox(g, a - w, a + w, lo, top - 6, 4.6, nm); }
    span(F, g, top - 6.5, top, Lf, Rr, 4.2, 6.6, PALE, 1); for (const b of [-6.3, 6.3]) frustum(F, (Lf + Rr) / 2, b, top, top + 1.4, (Rr - Lf) / 2, .3, (Rr - Lf) / 2, .3, PALE, 1); hitBox(g, Lf, Rr, top - 6.5, top + 1.4, 6.6, nm);
  }
  { /* 3. Low bridge. */
    const g = gate('low'), F = frame(g), nm = g.n, top = g.g + g.top, bt = g.g + 55, Lf = reach(g, bt, -1), Rr = reach(g, bt, 1);
    for (const a of [-600, -536, -472, -408, -344, -280, -216, -152, -88, 88, 152, 216, 280, 344, 408, 472, 536, 600]) { const y = ground(g, a) - 10; if (y > bt - 12 || a < Lf || a > Rr) continue; frustum(F, a, 0, y, bt - 5, 7.4, 8.6, 5.2, 6.4, STONE, 0); frustum(F, a, 0, bt - 5, bt + .2, 5.6, 6.6, 9.5, 7, PALE, 1); hitBox(g, a - 8, a + 8, y, bt, 8, nm); }
    span(F, g, bt, top, Lf, Rr, 4.8, 7.2, CONC, 1); for (const b of [-6.9, 6.9]) frustum(F, (Lf + Rr) / 2, b, top, top + 1.5, (Rr - Lf) / 2, .3, (Rr - Lf) / 2, .3, PALE, 1); hitBox(g, Lf, Rr, bt, top + 1.5, 7.2, nm);
  }
  { /* 4. Cable-stayed bridge. */
    const g = gate('cable'), F = frame(g), nm = g.n, dk = g.g + 80, ph = g.g + 182, Lf = Math.min(-272, reach(g, dk, -1)), Rr = Math.max(272, reach(g, dk, 1));
    span(F, g, dk, dk + 4.5, Lf, Rr, 5, 8.4, PALE, 1); for (const b of [-8.1, 8.1]) frustum(F, (Lf + Rr) / 2, b, dk + 4.5, dk + 5.8, (Rr - Lf) / 2, .3, (Rr - Lf) / 2, .3, STEEL, 2); for (let a = -728; a <= 728; a += 52) { if (Math.abs(a) < 274 || a < Lf || a > Rr) continue; const y = ground(g, a) - 10; if (y > dk - 9) continue; frustum(F, a, 0, y, dk, 2.6, 6, 2.2, 5, CONC, 1); hitBox(g, a - 3, a + 3, y, dk, 6, nm); } hitBox(g, Lf, Rr, dk, dk + 6, 8.4, nm);
    for (const p of [-137, 137]) { const y = ground(g, p) - 14; for (const b of [-9.5, 9.5]) { frustum(F, p, b, y, dk, 4.6, 3.4, 3.4, 2.5, CONC, 1); frustum(F, p, b, dk, ph, 3.4, 2.5, 2.2, 1.8, PALE, 1); } for (const [q, h] of [[dk - 7, 5], [ph - 16, 5]]) frustum(F, p, 0, q, q + h, 2.4, 9, 2.4, 9, PALE, 1); hitBox(g, p - 5, p + 5, y, ph, 13, nm);
      for (const d of [-1, 1]) for (let i = 1; i <= 11; i++) { const a = p + d * i * 11.8, y1 = ph - 5 - (11 - i) * 3.2; for (const b of [-8.4, 8.4]) { const w = .32; quad(F(p, y1 - w, b), F(p, y1 + w, b), F(a, dk + 5 + w, b), F(a, dk + 5 - w, b), STEEL, 2); quad(F(p, y1, b - w), F(p, y1, b + w), F(a, dk + 5, b + w), F(a, dk + 5, b - w), STEEL, 2); } } }
  }
  { /* 5. Curved dam. */
    const g = gate('dam'), F = frame(g), nm = g.n, top = 1058, y0 = 884, arc = a => -a * a / 600, n = 40, LV = 9; const face = (a, y) => arc(a) - 6 - (top - y) * .11;
    for (let i = 0; i < n; i++) { const a0 = -250 + 500 * i / n, a1 = -250 + 500 * (i + 1) / n; for (let j = 0; j < LV; j++) { const u = y0 + (top - y0) * j / LV, v = y0 + (top - y0) * (j + 1) / LV; quad(F(a0, u, face(a0, u)), F(a0, v, face(a0, v)), F(a1, v, face(a1, v)), F(a1, u, face(a1, u)), CONC, 3); }
      quad(F(a0, top, arc(a0) - 7), F(a0, top, arc(a0) + 6), F(a1, top, arc(a1) + 6), F(a1, top, arc(a1) - 7), PALE, 1); quad(F(a1, 1030, arc(a1) + 6), F(a1, top, arc(a1) + 6), F(a0, top, arc(a0) + 6), F(a0, 1030, arc(a0) + 6), CONC, 1);
      for (const e of [-7, 6]) { quad(F(a0, top - 2.5, arc(a0) + e - .4), F(a0, top + 1.6, arc(a0) + e - .4), F(a1, top + 1.6, arc(a1) + e - .4), F(a1, top - 2.5, arc(a1) + e - .4), PALE, 1); quad(F(a1, top - 2.5, arc(a1) + e + .4), F(a1, top + 1.6, arc(a1) + e + .4), F(a0, top + 1.6, arc(a0) + e + .4), F(a0, top - 2.5, arc(a0) + e + .4), PALE, 1); quad(F(a0, top + 1.6, arc(a0) + e - .4), F(a0, top + 1.6, arc(a0) + e + .4), F(a1, top + 1.6, arc(a1) + e + .4), F(a1, top + 1.6, arc(a1) + e - .4), PALE, 1); }
      const m = (a0 + a1) / 2, f = { ...g, x: g.x + g.dx * (arc(m) - 9), z: g.z + g.dz * (arc(m) - 9) }; hitBox(f, a0, a1, y0, top + 1.6, 16, nm); }
    for (const a of [-48, -16, 16, 48]) frustum(F, a, arc(a) - 8.6, top - 15, top - 5, 6.5, 1.9, 6.5, 1.2, [.05, .055, .06], 1);
  }
  /* 6. Rock arch, faceted. */
  let sd = 77; const rnd = () => (sd = sd * 16807 % 2147483647) / 2147483647;
  { const g = gate('rockarch'), F = frame(g), nm = g.n, S = 9, n = 22, W = 160, Hh = 158, rg = []; const cen = t => [Math.cos(t) * W * (1 + .05 * Math.sin(t * 5)), g.g - 6 + Math.sin(t) * Hh], off = Array.from({ length: S }, () => .84 + rnd() * .32);
    for (let j = 0; j <= n; j++) { const t = -.12 + (Math.PI + .24) * j / n, [a, y] = cen(t), rr = 33 + 16 * Math.abs(Math.cos(t)) + 5 * Math.sin(j * 1.9); rg.push(off.map((o, i) => { const an = i / S * 6.2832, q = rr * o * (.9 + rnd() * .2), ra = Math.cos(an) * q; return F(a + Math.cos(t) * ra, y + Math.sin(t) * ra * (ra > 0 ? 1.25 : 1), Math.sin(an) * q * 1.15); })); }
    for (let j = 0; j < n; j++) { for (let i = 0; i < S; i++) { const k = (i + 1) % S; tri(rg[j][i], rg[j + 1][k], rg[j + 1][i], ROCK, 4); tri(rg[j][i], rg[j][k], rg[j + 1][k], ROCK, 4); } const t0 = -.12 + (Math.PI + .24) * j / n, t1 = -.12 + (Math.PI + .24) * (j + 1) / n, A = cen(t0), B = cen(t1); prims.push({ t: 2, a: F(A[0], A[1], 0), b: F(B[0], B[1], 0), r: 38 + 14 * Math.abs(Math.cos((t0 + t1) / 2)), gate: nm }); } }
  return { position: P, normal: NR, color: C, kind: K, prims }
}
