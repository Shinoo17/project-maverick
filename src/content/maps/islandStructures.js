/*
What stands on Alpine Island: the air base with its parked aircraft, the giant steerable dish, the
chalet village on the lake, the radar stations, the harbour and its ships. Made from code, ported from
the map author's structures.js with the shapes and colours unchanged; the comments in Thai are theirs.

Each `Builder` collects one mesh (`position`, `normal`, `color`, `kind` = surface, `uv`) and, while it is
built, the simple solids an aircraft can hit (`solids`). So what is drawn and what is hit cannot drift apart.
Surfaces (`kind`): 0 plain, 1 windows, 2 metal sheet, 3 concrete, 4 dish panel, 5 glass, 6 beacon, 7 lamp, 8 paint.
*/
import * as THREE from 'three';

const K = { PLAIN: 0, WINDOW: 1, METAL: 2, CONCRETE: 3, DISH: 4, GLASS: 5, BEACON: 6, LAMP: 7, PAINT: 8 };
const V = (x, y, z) => new THREE.Vector3(x, y, z);

export class Builder {
  constructor() { this.p = []; this.n = []; this.c = []; this.k = []; this.q = []; this.m = new THREE.Matrix4(); this.nm = new THREE.Matrix3(); this.stack = []; this._c = new THREE.Color(); this.solids = []; }
  // Turns are about the vertical and scales are even, so a solid keeps its shape: only its place, turn and size change.
  place(x, y, z) { const e = this.m.elements, at = V(x, y, z).applyMatrix4(this.m), scale = Math.hypot(e[0], e[1], e[2]); return { x: at.x, y: at.y, z: at.z, scale, turn: Math.atan2(-e[2], e[0]) }; }
  /** A box `w` × `h` × `d` standing on (x, y, z), turned by `ry`. */
  solidBox(w, h, d, x, y, z, ry = 0) { const p = this.place(x, y, z), k = p.scale; this.solids.push({ t: 'box', x: p.x, y: p.y, z: p.z, w: w * k / 2, h: h * k, d: d * k / 2, cos: Math.cos(p.turn + ry), sin: Math.sin(p.turn + ry) }); return this; }
  solidCylinder(r, h, x, y, z) { const p = this.place(x, y, z), k = p.scale; this.solids.push({ t: 'cylinder', x: p.x, y: p.y, z: p.z, r: r * k, h: h * k }); return this; }
  solidBall(r, x, y, z) { const p = this.place(x, y, z); this.solids.push({ t: 'ball', x: p.x, y: p.y, z: p.z, r: r * p.scale }); return this; }
  /** Round a line from a to b. */
  solidRod(a, b, r) { const p = this.place(a.x, a.y, a.z), q = this.place(b.x, b.y, b.z); this.solids.push({ t: 'rod', ax: p.x, ay: p.y, az: p.z, bx: q.x, by: q.y, bz: q.z, r: r * p.scale }); return this; }
  push(x = 0, y = 0, z = 0, ry = 0, s = 1) { this.stack.push(this.m.clone()); this.m.multiply(new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), ry), V(s, s, s))); this.nm.getNormalMatrix(this.m); return this; }
  pop() { this.m = this.stack.pop(); this.nm.getNormalMatrix(this.m); return this; }
  tri(a, b, c, col, kind = 0, uv, nor) {
    const n0 = nor ? null : V().subVectors(b, a).cross(V().subVectors(c, a)).normalize(); this._c.set(col);
    [a, b, c].forEach((v, i) => { const w = v.clone().applyMatrix4(this.m), n = (nor ? nor[i].clone() : n0.clone()).applyMatrix3(this.nm).normalize(); this.p.push(w.x, w.y, w.z); this.n.push(n.x, n.y, n.z); this.c.push(this._c.r, this._c.g, this._c.b); this.k.push(kind); this.q.push(uv ? uv[i][0] : v.x, uv ? uv[i][1] : v.z); }); }
  quad(a, b, c, d, col, kind = 0, uv, nor) { this.tri(a, b, c, col, kind, uv && [uv[0], uv[1], uv[2]], nor && [nor[0], nor[1], nor[2]]); this.tri(a, c, d, col, kind, uv && [uv[0], uv[2], uv[3]], nor && [nor[0], nor[2], nor[3]]); }
  // กล่อง: (x,z) = กึ่งกลาง, y = ฐาน
  box(w, h, d, x, y, z, col, kind = 0, roof, ry = 0, roofKind = 0) {
    if (Math.min(w, d) >= 4 && h >= 2.5) this.solidBox(w, h, d, x, y, z, ry);
    this.push(x, y, z, ry); const a = w / 2, b = d / 2; const f = (p, q, L) => this.quad(V(p[0], 0, p[1]), V(q[0], 0, q[1]), V(q[0], h, q[1]), V(p[0], h, p[1]), col, kind, [[0, 0], [L, 0], [L, h], [0, h]]);
    f([-a, b], [a, b], w); f([a, b], [a, -b], d); f([a, -b], [-a, -b], w); f([-a, -b], [-a, b], d);
    this.quad(V(-a, h, b), V(a, h, b), V(a, h, -b), V(-a, h, -b), roof ?? col, roofKind); return this.pop(); }
  gable(w, h, d, x, y, z, rise, col, roof, ry = 0, kind = 1, over = 1) {
    this.push(x, y, z, ry); const a = w / 2, b = d / 2; this.box(w, h, d, 0, 0, 0, col, kind); if (d >= 8) this.solidBox(w, rise * .6, d * .5, 0, h, 0);
    this.tri(V(a, h, b), V(a, h, -b), V(a, h + rise, 0), col, 0); this.tri(V(-a, h, -b), V(-a, h, b), V(-a, h + rise, 0), col, 0);
    const o = over, dy = rise / b * o; const A = a + o, B = b + o;
    this.quad(V(-A, h - dy, B), V(A, h - dy, B), V(A, h + rise + .15, 0), V(-A, h + rise + .15, 0), roof, 2, [[0, 0], [2 * A, 0], [2 * A, B], [0, B]]);
    this.quad(V(A, h - dy, -B), V(-A, h - dy, -B), V(-A, h + rise + .15, 0), V(A, h + rise + .15, 0), roof, 2, [[0, 0], [2 * A, 0], [2 * A, B], [0, B]]); return this.pop(); }
  geo(g, col, kind = 0, x = 0, y = 0, z = 0) { g = g.index ? g.toNonIndexed() : g; const p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv; this.push(x, y, z);
    for (let i = 0; i < p.count; i += 3) { const v = [0, 1, 2].map((j) => V().fromBufferAttribute(p, i + j)), m = [0, 1, 2].map((j) => V().fromBufferAttribute(n, i + j)); this.tri(v[0], v[1], v[2], col, kind, u && kind === K.DISH ? [0, 1, 2].map((j) => [u.getX(i + j), u.getY(i + j)]) : [0, 1, 2].map((j) => [v[j].x + v[j].z, v[j].y]), m); } return this.pop(); }
  cyl(r0, r1, h, x, y, z, col, kind = 0, seg = 20, cap = true) { if (Math.max(r0, r1) >= 2 && h >= 2.5) this.solidCylinder(Math.max(r0, r1), h, x, y, z); return this.geo(new THREE.CylinderGeometry(r1, r0, h, seg, 1, !cap), col, kind, x, y + h / 2, z); }
  dome(r, x, y, z, col, kind = 0, cut = Math.PI * .62) { if (r >= 4) this.solidBall(r, x, y, z); return this.geo(new THREE.SphereGeometry(r, 28, 18, 0, Math.PI * 2, 0, cut), col, kind, x, y, z); }
  beam(a, b, t, col, kind = 0) { const d = V().subVectors(b, a), L = d.length(); d.normalize(); const u = (Math.abs(d.y) > .9 ? V(1, 0, 0) : V(0, 1, 0)).cross(d).normalize().multiplyScalar(t / 2), w = V().crossVectors(d, u).normalize().multiplyScalar(t / 2);
    const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => V().addScaledVector(u, i).addScaledVector(w, j)); for (let i = 0; i < 4; i++) { const p = c[i], q = c[(i + 1) % 4]; this.quad(a.clone().add(p), a.clone().add(q), b.clone().add(q), b.clone().add(p), col, kind, [[0, 0], [t, 0], [t, L], [0, L]]); } }
  // เสาโครงถัก 4 ขา
  lattice(a, b, w0, w1, n, t, col, kind = 0, alt) { this.solidRod(a, b, (w0 + w1) / 4); const d = V().subVectors(b, a).normalize(), u = (Math.abs(d.y) > .9 ? V(1, 0, 0) : V(0, 1, 0)).cross(d).normalize(), v = V().crossVectors(d, u); const at = (i, k) => { const f = i / n, w = (w0 + (w1 - w0) * f) / 2; const s = [[-1, -1], [1, -1], [1, 1], [-1, 1]][k]; return a.clone().lerp(b, f).addScaledVector(u, s[0] * w).addScaledVector(v, s[1] * w); };
    for (let i = 0; i < n; i++) { const c = alt && i % 2 ? alt : col; for (let k = 0; k < 4; k++) { const k2 = (k + 1) % 4; this.beam(at(i, k), at(i + 1, k), t, c, kind); this.beam(i % 2 ? at(i, k) : at(i, k2), i % 2 ? at(i + 1, k2) : at(i + 1, k), t * .6, c, kind); this.beam(at(i + 1, k), at(i + 1, k2), t * .6, c, kind); } } }
  geometry() { const g = new THREE.BufferGeometry(); const F = (a, n) => new THREE.Float32BufferAttribute(a, n); g.setAttribute('position', F(this.p, 3)); g.setAttribute('normal', F(this.n, 3)); g.setAttribute('color', F(this.c, 3)); g.setAttribute('kind', F(this.k, 1)); g.setAttribute('uv', F(this.q, 2)); return g; }
}

// ───────── เครื่องบินขับไล่ (หัวชี้ -Z, ยาว ~19 m) ─────────
function addJet(b, col = '#6d757d', dark = '#4d545b') {
  const S = [[-9.8, .05, .06, .06], [-8.2, .05, .48, .42], [-6, .12, .82, .72], [-3.6, .18, 1.1, .95], [-1.2, .1, 1.9, .92], [2, .05, 2.15, .86], [5.4, .05, 2.0, .78], [7.6, .05, 1.75, .62]], n = 12;
  const ring = (s) => Array.from({ length: n }, (_, i) => { const a = i / n * 6.2832, c = Math.cos(a), e = Math.sin(a); return V(Math.sign(c) * Math.abs(c) ** .8 * s[2], s[1] + Math.sign(e) * Math.abs(e) ** .8 * s[3], s[0]); });
  for (let i = 0; i + 1 < S.length; i++) { const A = ring(S[i]), B = ring(S[i + 1]); for (let k = 0; k < n; k++) { const l = (k + 1) % n; b.quad(A[k], A[l], B[l], B[k], col, K.PAINT, undefined, [k, l, l, k].map((q) => { const a = q / n * 6.2832; return V(Math.cos(a) * .8, Math.sin(a), 0); })); } }
  const plate = (P, t, c, y = 0) => { for (const s of [1, -1]) { const T = P.map(([x, z, h = 0]) => V(x * s, y + h + t, z)), D = P.map(([x, z, h = 0]) => V(x * s, y + h - t, z)); for (let i = 1; i + 1 < P.length; i++) { b.tri(...(s > 0 ? [T[0], T[i + 1], T[i]] : [T[0], T[i], T[i + 1]]), c, K.PAINT); b.tri(...(s > 0 ? [D[0], D[i], D[i + 1]] : [D[0], D[i + 1], D[i]]), dark, K.PAINT); } for (let i = 0; i < P.length; i++) { const j = (i + 1) % P.length; b.quad(D[i], D[j], T[j], T[i], c, K.PAINT); } } };
  plate([[1.3, -4.6], [2.0, -1.2], [6.7, 2.8], [6.7, 4.2], [2.0, 5.2]], .09, col); plate([[1.6, 5.4], [4.3, 7.6], [4.3, 8.8], [1.5, 8.4]], .07, col);
  for (const s of [1, -1]) { const a = [V(1.5 * s, .6, 3.4), V(2.5 * s, 3.5, 6.2), V(2.55 * s, 3.55, 7.5), V(1.6 * s, .6, 7.2)]; b.quad(...a, dark, K.PAINT); b.quad(...a.map((v) => v.clone().add(V(-.12 * s, 0, 0))).reverse(), dark, K.PAINT);
    b.box(1.15, 1.15, 5.4, 1.45 * s, -.75, -1.1, dark, K.PAINT); b.geo(new THREE.CylinderGeometry(.62, .78, 1.7, 14, 1, true).rotateX(Math.PI / 2), '#2b2d30', K.PLAIN, .85 * s, .05, 8.2); b.geo(new THREE.CircleGeometry(.6, 14), '#120d0b', 0, .85 * s, .05, 8.3); }
  b.geo(new THREE.SphereGeometry(1, 16, 10).scale(.62, .72, 2.3), '#20303a', K.GLASS, 0, .72, -4.7);
}
function gear(b, h = 1.9) { for (const [x, z] of [[0, -5], [1.7, 1.6], [-1.7, 1.6]]) { b.beam(V(x, -h + .3, z), V(x, 0, z), .16, '#d8d8d4'); b.geo(new THREE.CylinderGeometry(.38, .38, .3, 12).rotateZ(Math.PI / 2), '#17181a', 0, x, -h + .4, z); } }
function parkedJet(b, x, z, ry, col, dark) { b.push(x, 1.95, z, ry); addJet(b, col, dark); gear(b); b.pop(); b.solidBox(11, 4.4, 17, x, 0, z, ry); }

function transport(b, x, z, ry) { // เครื่องบินลำเลียง 4 เครื่องยนต์
  b.solidBox(6, 8.5, 46, x, 0, z, ry).solidBox(50, 2, 8, x, 7, z, ry); b.push(x, 0, z, ry); const c = '#7c8488', d = '#5c6468'; const S = [[-24, 5, .3, .3], [-22.5, 5, 1.5, 1.5], [-19, 5.2, 2.6, 2.6], [-14, 5.3, 3, 3], [8, 5.3, 3, 3], [16, 6.2, 2.2, 2.2], [24, 7.4, .5, .9]], n = 16;
  for (let i = 0; i + 1 < S.length; i++) { const R = (s) => Array.from({ length: n }, (_, k) => V(Math.cos(k / n * 6.2832) * s[2], s[1] + Math.sin(k / n * 6.2832) * s[3], s[0])); const A = R(S[i]), B = R(S[i + 1]); for (let k = 0; k < n; k++) { const l = (k + 1) % n; b.quad(A[k], A[l], B[l], B[k], c, K.PAINT, undefined, [k, l, l, k].map((q) => V(Math.cos(q / n * 6.2832), Math.sin(q / n * 6.2832), 0))); } }
  for (const s of [1, -1]) { b.quad(V(0, 8.5, -5), V(26 * s, 8, 1), V(26 * s, 8, 3.4), V(0, 8.5, 3.5), c, K.PAINT); b.quad(V(0, 8, 3.5), V(26 * s, 7.8, 3.4), V(26 * s, 7.8, 1), V(0, 8, -5), d, K.PAINT); b.quad(V(0, 17, 21), V(9 * s, 17, 25), V(9 * s, 17, 27), V(0, 17, 26.5), c, K.PAINT);
    for (const e of [8.5, 16]) b.geo(new THREE.CylinderGeometry(1.15, .95, 5, 14).rotateX(-Math.PI / 2), d, K.PAINT, e * s, 6.7, -3 + e * .16); b.box(1.2, 2.2, 6, 3 * s, 0, 2, '#33373a'); }
  b.quad(V(.2, 7.5, 15), V(.2, 17, 21), V(.2, 17, 26.5), V(.2, 7.8, 24), c, K.PAINT); b.quad(V(-.2, 7.8, 24), V(-.2, 17, 26.5), V(-.2, 17, 21), V(-.2, 7.5, 15), c, K.PAINT); b.box(3.6, 1, 1.4, 0, 6, -21.6, '#1b252c', K.GLASS); b.box(.6, 2.6, 1, 0, 0, -17, '#33373a'); b.pop(); }

function heli(b, x, z, ry) { b.push(x, 0, z, ry); const c = '#4b5443'; b.geo(new THREE.SphereGeometry(1, 16, 12).scale(1.35, 1.5, 4.2), c, K.PAINT, 0, 2.4, 0); b.beam(V(0, 2.8, 3), V(0, 3.4, 11), .6, c, K.PAINT); b.quad(V(.05, 3, 9.6), V(.05, 5.6, 11.6), V(.05, 5.6, 12.4), V(.05, 3, 11.3), c, K.PAINT); b.geo(new THREE.SphereGeometry(1, 12, 8).scale(1.15, 1, 1.7), '#1c2930', K.GLASS, 0, 2.75, -2.3); b.cyl(.3, .3, 1, 0, 3.8, 0, '#222');
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + .4; b.beam(V(0, 4.7, 0), V(Math.cos(a) * 8.2, 4.45, Math.sin(a) * 8.2), .32, '#1d1f20'); } for (const s of [1, -1]) { b.beam(V(1.3 * s, .15, -2.6), V(1.3 * s, .15, 2.4), .18, '#222'); b.beam(V(1.3 * s, .15, -1), V(.8 * s, 1.4, -1), .14, '#222'); b.beam(V(1.3 * s, .15, 1.2), V(.8 * s, 1.4, 1.2), .14, '#222'); b.box(.5, .5, 1.6, 1.9 * s, 1.7, 0, '#3a4135'); } b.pop(); }

function truck(b, x, z, ry, c = '#545c42') { b.push(x, 0, z, ry); b.box(2.6, 1.9, 2.3, 0, .9, -3, c); b.box(2.3, .7, .2, 0, 1.9, -4.15, '#1b252c', K.GLASS); b.box(2.7, 2.6, 5.4, 0, 1.1, 1.1, c, K.METAL); for (const q of [-3, .4, 2.6]) b.box(2.8, 1.1, 1.1, 0, 0, q, '#151617'); b.pop(); }

function hangar(b, x, z, ry, w, d, h, col, roof, open) { // หลังคาโค้ง
  b.solidBox(w, h * .62, d, x, 0, z, ry).solidBox(w * .8, h * .84, d, x, 0, z, ry).solidBox(w * .5, h, d, x, 0, z, ry); b.push(x, 0, z, ry); const n = 18, wall = h * .38; const P = (i) => { const t = Math.PI * (1 - i / n); return [Math.cos(t) * w / 2, wall + Math.sin(t) * (h - wall)]; };
  for (let i = 0; i < n; i++) { const [x0, y0] = P(i), [x1, y1] = P(i + 1); const L = i * w * .075, L1 = (i + 1) * w * .075, n0 = V(x0 / w * 2, (y0 - wall) / (h - wall), 0), n1 = V(x1 / w * 2, (y1 - wall) / (h - wall), 0); b.quad(V(x0, y0, d / 2), V(x1, y1, d / 2), V(x1, y1, -d / 2), V(x0, y0, -d / 2), roof, K.METAL, [[0, L], [0, L1], [d, L1], [d, L]], [n0, n1, n1, n0]);
    for (const s of [1, -1]) { const zz = s * d / 2 - (s > 0 ? 1.2 : 0); const q = [V(x0, s > 0 ? h * .74 : 0, zz), V(x1, s > 0 ? h * .74 : 0, zz), V(x1, Math.max(y1, s > 0 ? h * .74 : 0), zz), V(x0, Math.max(y0, s > 0 ? h * .74 : 0), zz)]; b.quad(...(s > 0 ? q : q.reverse()), col, K.METAL, [[x0, 0], [x1, 0], [x1, y1], [x0, y0]]); } }
  for (const s of [1, -1]) { const q = [V(s * w / 2, 0, -d / 2), V(s * w / 2, 0, d / 2), V(s * w / 2, wall, d / 2), V(s * w / 2, wall, -d / 2)]; b.quad(...(s < 0 ? q : q.reverse()), col, K.METAL, [[0, 0], [d, 0], [d, wall], [0, wall]]); b.box(w * .07, h * .74, 2, s * w * .465, 0, d / 2 - 1.5, col, K.METAL); }
  // บานเลื่อน
  const nd = 6, dw = w * .86 / nd; for (let i = 0; i < nd; i++) { const sl = open ? (i < nd / 2 ? -w * .43 + dw * .5 + i * dw * .22 : w * .43 - dw * .5 - (nd - 1 - i) * dw * .22) : -w * .43 + dw * (i + .5); b.box(dw * .98, h * .73, .5, sl, 0, d / 2 - 2.4 - (i % 3) * .7, i % 2 ? col : '#8d9498', K.METAL); }
  b.quad(V(-w / 2, .08, d / 2), V(w / 2, .08, d / 2), V(w / 2, .08, -d / 2), V(-w / 2, .08, -d / 2), '#7d7b75', K.CONCRETE); b.box(w * .5, .5, .5, 0, h * .77, d / 2 - .6, '#ffe2b0', K.LAMP); b.pop(); }

function shelter(b, x, z, ry) { // โรงเก็บเครื่องบินเสริมคอนกรีต (HAS)
  b.solidBox(32, 6, 46, x, 0, z, ry).solidBox(25, 10, 46, x, 0, z, ry).solidBox(14, 13, 46, x, 0, z, ry); b.push(x, 0, z, ry); const w = 32, d = 46, h = 13, n = 12; const P = (i, k) => { const t = Math.PI * (1 - i / n); return [Math.cos(t) * w / 2 * k, Math.sin(t) * h * k]; };
  for (let i = 0; i < n; i++) { const [a0, b0] = P(i, 1), [a1, b1] = P(i + 1, 1), [c0, d0] = P(i, .82), [c1, d1] = P(i + 1, .82); const N0 = V(a0 / w, b0 / h, 0), N1 = V(a1 / w, b1 / h, 0); b.quad(V(a0, b0, d / 2), V(a1, b1, d / 2), V(a1, b1, -d / 2), V(a0, b0, -d / 2), '#77786b', K.CONCRETE, [[0, i * 4], [0, i * 4 + 4], [d, i * 4 + 4], [d, i * 4]], [N0, N1, N1, N0]); b.quad(V(c1, d1, d / 2), V(c0, d0, d / 2), V(c0, d0, -d / 2 + 4), V(c1, d1, -d / 2 + 4), '#34352f', 0); b.quad(V(c0, d0, d / 2), V(c1, d1, d / 2), V(a1, b1, d / 2), V(a0, b0, d / 2), '#8a8b7e', K.CONCRETE); b.quad(V(a1, 0, -d / 2), V(a0, 0, -d / 2), V(a0, b0, -d / 2), V(a1, b1, -d / 2), '#77786b', K.CONCRETE); b.quad(V(c0, 0, -d / 2 + 4), V(c1, 0, -d / 2 + 4), V(c1, d1, -d / 2 + 4), V(c0, d0, -d / 2 + 4), '#2a2b27'); }
  b.box(3, 5, 12, w / 2 + 2, 0, -8, '#6d6e62', K.CONCRETE); b.pop(); }

function smallDish(b, x, y, z, r, az, el) { b.solidBall(r * .75, x, y + r * 1.15, z); b.push(x, y, z, az); b.cyl(r * .34, r * .26, r * .55, 0, 0, 0, '#c9ccca', K.CONCRETE, 14); b.beam(V(0, r * .5, 0), V(0, r * 1.02, 0), r * .2, '#b9bec0', K.PAINT); const g = dishGeo(r, .3, 40, 8), q = new THREE.Matrix4().makeRotationX(Math.PI / 2 - el); g.applyMatrix4(q); b.geo(g, '#eceeec', K.DISH, 0, r * 1.05, 0); const f = V(0, r * .62, 0).applyMatrix4(q).add(V(0, r * 1.05, 0)); for (let i = 0; i < 3; i++) { const a = i * 2.094; b.beam(V(Math.cos(a) * r * .8, r * .19, Math.sin(a) * r * .8).applyMatrix4(q).add(V(0, r * 1.05, 0)), f, r * .025, '#d5d8d6'); } b.dome(r * .07, f.x, f.y, f.z, '#9aa0a2', 0, Math.PI); b.pop(); }

// พาราโบลา y = c·r²  (uv = ช่องแผง)
function dishGeo(R, depth, seg, rings, back = false) { const c = depth / R; const pts = Array.from({ length: rings + 1 }, (_, i) => { const r = Math.max(.001, R * i / rings); return new THREE.Vector2(r, c * r * r * .85); }); const g = new THREE.LatheGeometry(pts, seg); const u = g.attributes.uv; for (let i = 0; i < u.count; i++) u.setXY(i, u.getX(i) * seg / 2, u.getY(i) * rings); g.computeVertexNormals(); return g; }

// ═════════ ฐานทัพ ═════════
/** `L`: the layout, `H`: ground height with the water at its surface. */
export function buildBase(L, H) {
  const b = new Builder(), R = L.runway; let sd = 5; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
  b.push(R.x, R.elev, R.z, -R.angle);     // จากนี้ไป x = ตามแนว runway, z = ขวาง (ลบ = เหนือ)
  const C = { wall: '#a9a797', wall2: '#8e9184', tan: '#b3a98c', roof: '#59605c', roofG: '#4f5b4a', con: '#9b9a92', steel: '#8b9296', red: '#b3322a', white: '#e4e4de' };
  // โรงเก็บใหญ่หน้าลานจอด
  [-640, -520, -400, -280].forEach((x, i) => { hangar(b, x + 0, -532 + 0, 0, 104, 78, 31, i % 2 ? '#9aa1a0' : '#a5a898', i % 2 ? '#6a7472' : '#737a70', i !== 1); if (i !== 1) { parkedJet(b, x - 14, -520, Math.PI, '#6d757d', '#4d545b'); parkedJet(b, x + 16, -528, Math.PI, '#79817f', '#545b5b'); } });
  // เครื่องบินขับไล่จอดเรียงแถว
  for (let i = 0; i < 9; i++) if (i !== 6) parkedJet(b, -170 + i * 62 - 14, -400, Math.PI, i % 3 ? '#6d757d' : '#596470', '#4a5158');
  for (let i = 0; i < 3; i++) transport(b, 520 + i * 125, -390, Math.PI);
  for (let i = 0; i < 6; i++) parkedJet(b, -640 + i * 62, -330, Math.PI * .5 + .5, '#7b8076', '#565b52');
  for (let i = 0; i < 4; i++) heli(b, -1420 + i * 160, -345, .5 + i * .2);
  // HAS
  for (let i = 0; i < 4; i++) { shelter(b, 1140 + i * 120, -565 + 0, 0); shelter(b, 1140 + i * 120, -240 + 14, Math.PI); if (i % 2) parkedJet(b, 1140 + i * 120, -548, Math.PI, '#5d6872', '#454c54'); }
  // หอบังคับการบิน
  b.push(-790, 0, -545); b.box(46, 13, 26, 0, 0, 0, C.wall, K.WINDOW, C.roof); b.cyl(6.6, 5, 48, 0, 12, 0, '#cfcfc6', K.CONCRETE, 8); b.cyl(6, 12, 5, 0, 57, 0, '#8f948f', K.CONCRETE, 8); b.cyl(11.2, 13, 6.6, 0, 62, 0, '#20353f', K.GLASS, 8); b.cyl(13.8, 13, 1.6, 0, 68.6, 0, '#e8e8e2', K.PLAIN, 8); b.cyl(2.6, 2.6, 3, 0, 70, 0, C.white); b.beam(V(0, 72, 0), V(0, 88, 0), .5, C.red); b.dome(1, 0, 88, 0, '#ff2a18', K.BEACON, Math.PI); for (let i = 0; i < 8; i++) { const a = (i + .5) * Math.PI / 4; b.beam(V(Math.cos(a) * 11.4, 62, Math.sin(a) * 11.4), V(Math.cos(a) * 13.2, 68.6, Math.sin(a) * 13.2), .45, '#e8e8e2'); } b.pop();
  // อาคาร ops / HQ
  b.box(120, 15, 30, 40, 0, -520, C.wall, K.WINDOW, C.roof); b.box(50, 24, 34, 40, 0, -528, C.wall2, K.WINDOW, C.roof); b.box(96, 12, 40, 210, 0, -522, C.tan, K.WINDOW, C.roofG); b.box(140, 14, 46, 400, 0, -523, C.wall2, K.METAL, C.roof, 0, K.METAL); b.box(140, 14, 46, 570, 0, -523, C.wall, K.METAL, C.roofG, 0, K.METAL); b.box(110, 18, 46, 730, 0, -523, C.wall2, K.METAL, C.roof, 0, K.METAL);
  b.box(120, 19, 22, -420, 0, -668, C.tan, K.WINDOW, C.roof); b.box(22, 19, 70, -469, 0, -645, C.tan, K.WINDOW, C.roof); b.box(22, 19, 70, -371, 0, -645, C.tan, K.WINDOW, C.roof); b.beam(V(-420, 0, -610), V(-420, 26, -610), .4, C.white);
  // โรงนอน + โรงอาหาร
  for (let i = 0; i < 8; i++) for (let j = 0; j < 2; j++) b.gable(62, 9, 16, -1180 + i * 78 - (i > 3 ? 0 : 0), 0, -640 - j * 62, 4.5, i % 2 ? C.tan : C.wall, i % 3 ? '#5c4a3f' : '#4f5b4a', 0);
  for (let i = 0; i < 18; i++) if (i !== 12) b.gable(70, 10, 24, -1450 + i * 96, 0, -835, 5, C.wall2, C.roof, 0, K.METAL); for (let i = 0; i < 18; i++) if (i % 7 !== 6) b.box(72, 10 + (i * 5 % 3) * 4, 34, -1440 + i * 96, 0, -905, i % 2 ? C.wall : C.tan, K.WINDOW, C.roof);
  // สวนรถ
  b.box(230, .3, 90, 60, 0, -668, '#6e6c66', K.CONCRETE); for (let i = 0; i < 18; i++) for (let j = 0; j < 3; j++) if (rnd() > .22) truck(b, -45 + i * 12, -640 - j * 26, 0, rnd() > .3 ? '#545c42' : '#8c8264');
  // คลังน้ำมัน
  b.push(860, 0, -680); b.box(230, 1.8, 130, 0, 0, 0, '#8a8878', K.CONCRETE); for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) { b.cyl(20, 20, 17, -84 + i * 56, 1.8, -31 + j * 62, C.white, K.PAINT, 32); b.geo(new THREE.ConeGeometry(20.4, 3.4, 32), '#cfd0ca', K.PAINT, -84 + i * 56, 20.5, -31 + j * 62); } for (let j = 0; j < 2; j++) b.beam(V(-110, 3, -31 + j * 62 - 24), V(110, 3, -31 + j * 62 - 24), .8, '#a8772c'); b.pop();
  // คลังสรรพาวุธ: เนินดิน
  for (let i = 0; i < 6; i++) for (let j = 0; j < 2; j++) { b.push(430 + i * 74, 0, -845 - j * 74); b.solidBox(40, 7.5, 34, 0, 0, 0); b.geo(new THREE.SphereGeometry(1, 20, 8, 0, 6.2832, 0, Math.PI / 2).scale(28, 9, 24), '#4a5a2c', 0); b.box(20, 7.5, 3, 0, 0, 22.4, C.con, K.CONCRETE); b.box(7, 5, .4, 0, 0, 24, '#3a423c', K.METAL); b.pop(); }
  // เรดาร์โดม + เสาอากาศ
  for (const [x, z, r] of [[1080, -700, 22], [1150, -745, 15], [1035, -765, 12]]) { b.cyl(r * .72, r * .72, r * .7, x, 0, z, C.con, K.CONCRETE, 20); b.dome(r, x, r * 1.25, z, '#eef0ee', K.PAINT, Math.PI * .78); }
  for (const [x, z, h] of [[1330, -720, 120], [-1560, -1010, 95]]) { b.push(x, 0, z); const n = 8; b.lattice(V(0, 0, 0), V(0, h, 0), 9, 2.2, n, .55, C.red, K.PAINT, C.white); b.dome(1.3, 0, h + 1, 0, '#ff2a18', K.BEACON, Math.PI); b.pop(); }
  smallDish(b, 1240, 0, -800, 30, .7, .7); smallDish(b, 1330, 0, -850, 22, .7, .7); smallDish(b, 1180, 0, -880, 22, .7, .7);
  // ฐานยิง SAM 4 จุด
  for (const [x, z] of [[-1700, -760], [1720, -620], [-1720, 150], [1700, 160]]) { b.push(x, 0, z); b.geo(new THREE.TorusGeometry(34, 5, 6, 28, 5.5).rotateX(Math.PI / 2), '#59623a', 0, 0, 0, 0); b.cyl(28, 28, .4, 0, 0, 0, '#77746a', K.CONCRETE, 28); for (let i = 0; i < 3; i++) { const a = i * 2.094 + .5; b.push(Math.cos(a) * 16, .4, Math.sin(a) * 16, -a + Math.PI / 2); b.box(3.4, 1.8, 9, 0, 0, 0, '#5a6142', K.PAINT); for (const k of [-1, 1]) b.beam(V(k * .9, 2.2, 3.6), V(k * .9, 7.6, -4.4), 1.3, '#6a7150', K.PAINT); b.pop(); } b.box(4, 3, 7, 0, 0, 0, '#5a6142', K.PAINT); b.box(5, 4, .6, 0, 3.6, 0, '#7c836a', K.PAINT); b.pop(); }
  // รั้ว + หอยาม + เสาไฟ
  const F = [[-1770, 260], [-1770, -1060], [1790, -1060], [1790, 260]]; for (let i = 0; i < 3; i++) { const [x0, z0] = F[i], [x1, z1] = F[i + 1], len = Math.hypot(x1 - x0, z1 - z0), n = Math.round(len / 40); for (let k = 0; k <= n; k++) { const x = x0 + (x1 - x0) * k / n, z = z0 + (z1 - z0) * k / n; b.beam(V(x, 0, z), V(x, 4, z), .25, '#8d9296'); if (k < n) for (const y of [1.3, 2.6, 3.9]) b.beam(V(x, y, z), V(x + (x1 - x0) / n, y, z + (z1 - z0) / n), .08, '#8d9296'); if (k % 11 === 0) { b.push(x, 0, z); b.lattice(V(0, 0, 0), V(0, 13, 0), 4.5, 3.6, 3, .3, '#6b6f60'); b.box(5.6, 3, 5.6, 0, 13, 0, '#6d725c', K.PLAIN); b.box(5.7, 1.2, 5.7, 0, 14.6, 0, '#1b252c', K.GLASS); b.geo(new THREE.ConeGeometry(5.2, 2, 4).rotateY(Math.PI / 4), C.roof, 0, 0, 17, 0); b.pop(); } } }
  for (let x = -720; x <= 940; x += 166) { b.beam(V(x, 0, -478), V(x, 30, -478), .7, '#9aa0a2'); b.box(8, 1.2, 1.2, x, 30, -477, '#ffe6bc', K.LAMP); }
  // ไฟนำร่อนหัวท้าย runway
  for (const s of [1, -1]) for (let i = 1; i < 11; i++) { const x = s * (1615 + i * 30); b.box(.35, .3, i === 5 ? 46 : 16, x, 1.0, 0, '#8d9296', K.PLAIN); for (const q of [-1, 1]) b.box(.3, 1, .3, x, 0, q * (i === 5 ? 18 : 6), '#8d9296'); for (let k = -3; k <= 3; k++) b.box(.8, .8, .8, x, 1.4, k * (i === 5 ? 7 : 2.3), '#ffedc8', K.LAMP); }
  b.pop();

  // ── หมู่บ้านชาเลต์ริมทะเลสาบ (สไตล์สวิส)
  const vil = L.village; let placed = [[vil.x + 40, vil.z]];
  const nearRoad = (x, z) => { let m = 1e9; for (const r of L.roads) for (let i = 0; i + 1 < r.length; i++) { const [a, c] = r[i], [e, f] = r[i + 1], dx = e - a, dz = f - c, k = Math.max(0, Math.min(1, ((x - a) * dx + (z - c) * dz) / (dx * dx + dz * dz || 1))); m = Math.min(m, Math.hypot(x - a - dx * k, z - c - dz * k)); } return m; }; for (let t = 0; t < 900 && placed.length < 58; t++) { const a = rnd() * 6.283, r = 40 + 620 * Math.sqrt(rnd()), x = vil.x + Math.cos(a) * r * 1.5, z = vil.z + Math.sin(a) * r * .62, y = H(x, z); const sl = Math.max(Math.abs(H(x + 12, z) - H(x - 12, z)), Math.abs(H(x, z + 12) - H(x, z - 12))) / 24; if (y < 333.5 || y > 470 || sl > .34 || nearRoad(x, z) < 24 || placed.some(([p, q]) => Math.hypot(p - x, q - z) < 34)) continue; placed.push([x, z]);
    const big = rnd() > .8, w = big ? 26 : 15 + rnd() * 5, d = big ? 16 : 11 + rnd() * 3; b.push(x, y - 2.2, z, rnd() * .7 - .35 + (rnd() > .5 ? Math.PI / 2 : 0)); b.box(w, 4.6, d, 0, 0, 0, '#d9d3c4', K.WINDOW); b.gable(w + .6, big ? 7 : 4.4, d + .6, 0, 4.6, 0, 4.6, rnd() > .4 ? '#7a4a28' : '#91663c', rnd() > .3 ? '#4a3a33' : '#6e3f30', 0, K.WINDOW, 1.8); b.box(1.4, 4, 1.4, w * .22, 9 + (big ? 3 : 0), 1.5, '#8a7f74'); b.pop(); }
  { const y = H(vil.x + 40, vil.z); b.push(vil.x + 40, y - 1, vil.z, .4); b.gable(30, 11, 13, 6, 0, 0, 8, '#ece8dc', '#4a3a33', 0, K.WINDOW, .8); b.box(8, 27, 8, -13, 0, 0, '#ece8dc', K.PLAIN); b.geo(new THREE.ConeGeometry(6.4, 19, 4).rotateY(Math.PI / 4), '#3c4a44', K.METAL, -13, 36.5, 0); b.pop(); }   // โบสถ์

  // ── สถานีเรดาร์บนสันเขา: หายอดใกล้จุดที่กำหนด
  const top = (x, z, r) => { let m = [-1]; for (let i = -r; i <= r; i += 12) for (let j = -r; j <= r; j += 12) { const h = H(x + i, z + j); if (h > m[0]) m = [h, x + i, z + j]; } return m; };
  for (const [x, z, r] of [[-1700, -400, 500], [5600, 1900, 700], [-5200, 4300, 600]]) { const [y, px, pz] = top(x, z, r); b.push(px, y - 9, pz, .3); b.cyl(24, 19, 13, 0, 0, 0, C.con, K.CONCRETE, 10); b.box(22, 9, 13, 3, 13, 0, C.wall, K.WINDOW, C.roof); b.cyl(7, 7, 7, -8, 13, 0, C.con, K.CONCRETE, 16); b.dome(11, -8, 27, 0, '#eef0ee', K.PAINT, Math.PI * .8); b.beam(V(9, 22, 0), V(9, 44, 0), .7, C.red); b.dome(1.4, 9, 45, 0, '#ff2a18', K.BEACON, Math.PI); b.pop(); }

  // ── ท่าเรือ + เรือตรวจการณ์
  const hb = L.harbour; let dx = 0, dz = 1; { let best = 1e9; for (let i = 0; i < 24; i++) { const a = i / 24 * 6.283, h = H(hb.x + Math.cos(a) * 260, hb.z + Math.sin(a) * 260) + H(hb.x + Math.cos(a) * 420, hb.z + Math.sin(a) * 420) + H(hb.x + Math.cos(a) * 700, hb.z + Math.sin(a) * 700) - Math.sin(a) * .5; if (h < best) { best = h; dx = Math.cos(a); dz = Math.sin(a); } } }
  b.push(hb.x, 0, hb.z, Math.atan2(dx, dz)); b.box(26, 9, 520, 0, -4.4, 250, '#8d8a80', K.CONCRETE); b.box(190, 9, 24, 0, -4.4, 420, '#8d8a80', K.CONCRETE); b.box(70, 5, 60, -30, -.4, -30, '#8d8a80', K.CONCRETE); b.gable(44, 9, 20, -34, 4.4, -28, 4, C.wall2, C.roof, 0, K.METAL); for (let i = 0; i < 5; i++) { b.beam(V(8, 4.6, 80 + i * 90), V(8, 14, 80 + i * 90), .4, '#9aa0a2'); b.box(1.4, .7, 1.4, 8, 14, 80 + i * 90, '#ffe6bc', K.LAMP); }
  const ship = (x, z, s, ry) => { b.push(x, 0, z, ry, s); b.solidBox(14, 8.5, 120, 0, -2, 0); const g = '#7d868c'; const sec = [[-62, .4, 9], [-46, 5, 8], [-20, 7.6, 6.8], [30, 7.8, 6], [58, 6.6, 6]]; for (let i = 0; i + 1 < sec.length; i++) { const [z0, w0, h0] = sec[i], [z1, w1, h1] = sec[i + 1]; for (const q of [1, -1]) { const f = [V(q * w0 * .78, -2, z0), V(q * w1 * .78, -2, z1), V(q * w1, h1, z1), V(q * w0, h0, z0)]; b.quad(...(q > 0 ? f.reverse() : f), g, K.PAINT); } b.quad(V(-w0, h0, z0), V(-w1, h1, z1), V(w1, h1, z1), V(w0, h0, z0), '#5b6368', 0); } b.quad(V(-5.2, -2, 58), V(5.2, -2, 58), V(6.6, 6, 58), V(-6.6, 6, 58), g, K.PAINT);
    b.box(11, 6, 34, 0, 6, -6, '#8b949a', K.PAINT); b.box(9.6, 4.4, 13, 0, 12, -14, '#8b949a', K.PAINT); b.box(9.8, 1.3, 13.3, 0, 13.8, -14, '#1b252c', K.GLASS); b.lattice(V(0, 16, -10), V(0, 32, -8), 4, 1.4, 4, .35, '#8b949a'); b.box(6, 5, 8, 0, 12, 6, '#747d83', K.PAINT); b.box(12, 6.5, 14, 0, 6, 22, '#8b949a', K.PAINT); b.dome(2, 0, 8.4, -36, '#8b949a', 0); b.beam(V(0, 9.4, -36), V(0, 10.6, -44), .5, '#5b6368'); b.pop(); };
  ship(27, 235, 1, 0); ship(-24, 300, .72, Math.PI); ship(-60, 442, .55, Math.PI / 2); b.pop();

  return b;
}

// ═════════ จานดาวเทียมยักษ์ (หมุนได้) ═════════
export const DISH = { scale: 1.25, radius: 260, axis: 238, depth: .37, offset: 34 };
/** The reflector's face and the lower edge of the trusses behind it, over its tilt axis, `r` from the middle. */
export const dishFace = (r) => DISH.depth / DISH.radius * r * r * .85 + DISH.offset;
export const dishBack = (r) => dishFace(r) - 5 - 46 * (1 - Math.min(1, r / DISH.radius) ** 1.6);
/** Where it points `seconds` into the flight: azimuth 0 is +Z. It follows a slow target. */
export const dishPose = (seconds) => ({ azimuth: .75 + Math.sin(seconds * .02) * .55, elevation: .82 + Math.sin(seconds * .031) * .14 });
/** Three parts, each in its own frame: `ground` stands still, `alidade` turns about the vertical, and `reflector` tilts
 * in it about its X axis at the height DISH.axis. All are `DISH.scale` times larger on the map. */
export function buildDish() {
  const R = DISH.radius, axis = DISH.axis, white = '#eff0ec', steel = '#c6cbcc', red = '#c0392b';
  // ฐานคอนกรีตคงที่
  const s = new Builder(); s.cyl(190, 184, 9, 0, 0, 0, '#a5a39a', K.CONCRETE, 64); s.cyl(166, 166, 3, 0, 9, 0, '#54585a', K.METAL, 64); s.cyl(60, 54, 22, 0, 9, 0, '#b5b3aa', K.CONCRETE, 32);
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + .6; s.push(Math.cos(a) * 292, 0, Math.sin(a) * 292, -a); s.box(24, 12, 56, 0, 0, 0, '#a9a797', K.WINDOW, '#59605c'); s.box(12, 5, 20, 0, 12, 0, '#8b9296', K.METAL); s.pop(); }
  for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6 + .2; s.push(Math.cos(a) * 318, 0, Math.sin(a) * 318); s.beam(V(0, 0, 0), V(0, 24, 0), .8, '#9aa0a2'); s.box(3, 1.2, 3, 0, 24, 0, '#ffe6bc', K.LAMP); s.pop(); }
  for (let i = 0; i < 6; i++) truck(s, -240 + i * 9, 205, 0, i % 2 ? '#d9d9d2' : '#545c42');

  // ส่วนหมุนรอบแกนตั้ง: ฐานล้อ + ขา A-frame สองข้าง
  const a = new Builder(); const W = 128, y0 = 14;
  for (const sx of [1, -1]) { const f = V(sx * 134, y0, 122), bk = V(sx * 134, y0, -122), t = V(sx * W, axis, 0); a.lattice(f, V(sx * W, axis - 6, 9), 19, 13, 9, 2.9, white, K.PAINT); a.lattice(bk, V(sx * W, axis - 6, -9), 19, 13, 9, 2.9, white, K.PAINT); a.lattice(V(sx * 134, y0 + 5, -122), V(sx * 134, y0 + 5, 122), 12, 12, 9, 2.4, steel, K.PAINT); a.lattice(V(sx * 131, 118, -58), V(sx * 131, 118, 58), 10, 10, 5, 2, steel, K.PAINT);
    a.geo(new THREE.CylinderGeometry(20, 20, 30, 28).rotateZ(Math.PI / 2), '#aeb4b6', K.PAINT, sx * W, axis, 0); a.geo(new THREE.CylinderGeometry(9, 9, 36, 20).rotateZ(Math.PI / 2), '#5d6568', K.PAINT, sx * W, axis, 0);
    for (const z of [122, -122]) { a.box(38, 13, 46, sx * 134, 11, z, '#8b9296', K.METAL); a.box(30, 6, 30, sx * 134, 24, z, red, K.PAINT); } a.box(26, 20, 34, sx * 108, axis - 60, 0, '#d5d8d6', K.WINDOW); }
  for (const z of [122, -122]) a.lattice(V(-134, y0 + 5, z), V(134, y0 + 5, z), 12, 12, 10, 2.4, steel, K.PAINT); a.lattice(V(-134, y0 + 6, -122), V(134, y0 + 6, 122), 9, 9, 12, 1.9, steel, K.PAINT); a.lattice(V(134, y0 + 6, -122), V(-134, y0 + 6, 122), 9, 9, 12, 1.9, steel, K.PAINT);
  a.cyl(26, 20, 40, 0, 12, 0, '#c9ccca', K.PAINT, 24);

  // ส่วนเงย: จาน + โครงหลัง + ขารับสัญญาณ (แกน +Y = ทิศที่จานชี้)
  const d = new Builder(); const dep = DISH.depth, off = DISH.offset, py = dishFace;
  d.geo(dishGeo(R, dep, 96, 14), white, K.DISH, 0, off, 0);
  const rim = 96; for (let i = 0; i < rim; i++) { const p = i / rim * 6.2832, q = (i + 1) / rim * 6.2832; d.beam(V(Math.cos(p) * R, py(R), Math.sin(p) * R), V(Math.cos(q) * R, py(R), Math.sin(q) * R), 4.2, i % 8 < 4 ? red : white, K.PAINT); }
  const ribs = 32, st = [34, 78, 122, 166, 210, R - 4]; const back = dishBack; // โครงถักหลังจาน
  for (let i = 0; i < ribs; i++) { const p = i / ribs * 6.2832, c = Math.cos(p), e = Math.sin(p), at = (r, y) => V(c * r, y, e * r); for (let k = 0; k + 1 < st.length; k++) { d.beam(at(st[k], back(st[k])), at(st[k + 1], back(st[k + 1])), 2.6, steel, K.PAINT); d.beam(at(st[k], back(st[k])), at(st[k + 1], py(st[k + 1]) - 2), 1.7, steel, K.PAINT); d.beam(at(st[k], back(st[k])), at(st[k], py(st[k]) - 2), 1.7, steel, K.PAINT); }
    const q = (i + 1) / ribs * 6.2832; for (const r of st) d.beam(at(r, back(r)), V(Math.cos(q) * r, back(r), Math.sin(q) * r), 1.9, steel, K.PAINT); }
  d.cyl(30, 44, 26, 0, -34, 0, '#aeb4b6', K.PAINT, 24); d.lattice(V(-W + 8, 0, 0), V(W - 8, 0, 0), 26, 26, 8, 3.2, steel, K.PAINT); for (const sx of [1, -1]) { d.beam(V(sx * 70, 0, 0), V(sx * 60, back(78), 40), 4, steel, K.PAINT); d.beam(V(sx * 70, 0, 0), V(sx * 60, back(78), -40), 4, steel, K.PAINT); d.beam(V(sx * 40, -6, 0), V(sx * 26, -78, 0), 5, steel, K.PAINT); } d.box(78, 24, 30, 0, -100, 0, '#6d7578', K.METAL); // น้ำหนักถ่วง
  const fy = off + 205; for (let i = 0; i < 4; i++) { const p = i * Math.PI / 2 + Math.PI / 4, r = R * .66; d.lattice(V(Math.cos(p) * r, py(r), Math.sin(p) * r), V(Math.cos(p) * 14, fy, Math.sin(p) * 14), 9, 5.5, 12, 1.5, red, K.PAINT, white); }
  d.cyl(19, 19, 20, 0, fy - 6, 0, '#dfe2e0', K.PAINT, 24); d.geo(new THREE.SphereGeometry(27, 32, 10, 0, 6.2832, Math.PI * .62, Math.PI * .38), '#e9ebe8', K.PAINT, 0, fy + 14, 0); d.cyl(13, 7, 44, 0, off, 0, '#d8dbd9', K.PAINT, 20); d.dome(3.4, 0, fy + 18, 0, '#ff2a18', K.BEACON, Math.PI);
  for (let i = 0; i < 4; i++) { const p = i * Math.PI / 2; d.dome(3.2, Math.cos(p) * R, py(R) + 4, Math.sin(p) * R, '#ff2a18', K.BEACON, Math.PI); }
  return { ground: s, alidade: a, reflector: d };
}
