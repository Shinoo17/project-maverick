// Raindrop simulation on glass.
//
// Look: RainEffect (Lucas Bebber) drop sprites + micro-droplet layer.
// Physics: ported from fail_result/canopy.html
//   - slipstream field fanning out from a stagnation point (+ gusts, crosswind)
//   - drop stays pinned until |field| * r beats its hold (surface tension, per-drop seed)
//   - moving drops: field accel (∝ r), meander across the flow, exponential drag,
//     leave residue trail drops, absorb drops in their path, evaporate when parked
//   - wet map: moving drops paint a fading wet film (used by the compose shader)
// Parked (0 kt): RainEffect gravity "creep" so the still image matches the original.

import { random, chance, times, createCanvas, clamp, noise2 } from './util.js';

const DROP_SIZE = 64;
const THRESH = 0.014;

const Drop = {
  x: 0, y: 0, r: 0,
  spreadX: 0, spreadY: 0,
  momentum: 0, momentumX: 0,      // legacy gravity creep (px / frame @60fps)
  lastSpawn: 0, nextSpawn: 0,
  parent: null,
  isNew: true, killed: false,
  shrink: 0,
  // canopy physics
  vx: 0, vy: 0,                   // px / s (logical)
  dx: 0, dy: 1,                   // unit motion direction
  st: 0,                          // stretch 0..3.5
  age: 0, trail: 0, seed: 0,
  moving: false,
  kind: 0,                        // 0 rain, 1 residue trail
  stretch: 0, angle: 0,           // visual
};

export const defaultOptions = {
  // --- RainEffect ---
  minR: 20,
  maxR: 50,
  maxDrops: 1200,
  rainChance: 0.35,
  rainLimit: 6,
  dropletsRate: 50,
  dropletsSize: [3, 5.5],
  dropletsCleaningRadiusMultiplier: 0.28,
  raining: true,
  rainIntensity: 0.6,
  globalTimeScale: 1,
  trailRate: 1,
  autoShrink: true,
  spawnArea: [-0.1, 0.95],
  trailScaleRange: [0.25, 0.35],
  collisionRadius: 0.45,
  collisionRadiusIncrease: 0.0002,
  dropFallMultiplier: 1,
  collisionBoostMultiplier: 0.05,
  collisionBoost: 1,
  // --- canopy airflow ---
  airspeed: 0,                // knots
  flowCenter: [0.5, 1.4],     // stagnation point, screen fraction (y > 1 = below the bottom edge)
  flowSpread: 0.55,           // x compression of the fan (smaller = more vertical)
  airflow: 1,                 // slipstream strength multiplier
  turbulence: 1,              // gust amplitude
  crosswind: 1,               // slow lateral wander
  sideWind: null,             // the scene's wind instead of the wander, + = right
  drag: 1,                    // force multiplier
  adhesion: 1,                // hold threshold multiplier
  gravity: 0.6,               // canopy units/s² pulling moving drops down
  evaporation: 0,             // extra shrink per frame (sunny)
  impactStreaks: true,
};

export class RaindropSim {
  constructor(width, height, scale, dropAlpha, dropColor, options = {}) {
    this.width = width;
    this.height = height;
    this.scale = scale;
    this.dropAlpha = dropAlpha;
    this.dropColor = dropColor;
    this.options = Object.assign({}, defaultOptions, options);

    this.dropletsPixelDensity = 1;
    this.wetScale = 0.5;
    this.dropletsCounter = 0;
    this.impactCounter = 0;
    this.textureCleaningIterations = 0;
    this.time = 0;
    this.gustPhase = 0;
    this.crossWind = 0;
    this.wetFadeAcc = 0;
    this._F = [0, 0];

    // spatial hash
    this.cell = 64;
    this.gridW = 0; this.gridH = 0;
    this.head = new Int32Array(1);
    this.next = new Int32Array(0);

    this.init();
  }

  init() {
    this.canvas = createCanvas(this.width, this.height);
    this.ctx = this.canvas.getContext('2d');

    this.droplets = createCanvas(this.width * this.dropletsPixelDensity, this.height * this.dropletsPixelDensity);
    this.dropletsCtx = this.droplets.getContext('2d');
    this.tmp = createCanvas(this.droplets.width, this.droplets.height);
    this.tmpCtx = this.tmp.getContext('2d');

    this.wet = createCanvas(Math.max(1, Math.floor(this.width * this.wetScale)), Math.max(1, Math.floor(this.height * this.wetScale)));
    this.wetCtx = this.wet.getContext('2d');

    this.drops = [];
    this.dropsGfx = [];
    this.renderDropsGfx();
  }

  resize(width, height, scale) {
    this.width = width; this.height = height; this.scale = scale;
    this.canvas.width = width; this.canvas.height = height;
    this.droplets.width = width * this.dropletsPixelDensity;
    this.droplets.height = height * this.dropletsPixelDensity;
    this.tmp.width = this.droplets.width; this.tmp.height = this.droplets.height;
    this.wet.width = Math.max(1, Math.floor(width * this.wetScale));
    this.wet.height = Math.max(1, Math.floor(height * this.wetScale));
    this.drops.length = 0;
  }

  get deltaR() { return this.options.maxR - this.options.minR; }
  get area() { return (this.width * this.height) / this.scale; }
  get areaMultiplier() { return Math.sqrt(this.area / (1024 * 768)); }
  get logicalWidth() { return this.width / this.scale; }
  get logicalHeight() { return this.height / this.scale; }
  get unit() { return this.logicalHeight / 2; }              // canopy unit in logical px
  get speedN() { return this.options.airspeed / 300; }
  get airQ() { const v = this.options.airspeed / 100; return v * v; }

  // ---------------------------------------------------------------- slipstream field (canopy.html)
  // returns wind force in px-space direction (y down), canopy units/s², into this._F
  field(x, y, t) {
    const o = this.options;
    const W = this.logicalWidth, H = this.logicalHeight, U = this.unit;
    const nx = (x - W / 2) / U, ny = (H / 2 - y) / U;                    // y up
    const ncx = (o.flowCenter[0] * W - W / 2) / U, ncy = (H / 2 - o.flowCenter[1] * H) / U;
    let fx = (nx - ncx) * o.flowSpread, fy = ny - ncy;
    const l = Math.hypot(fx, fy);
    if (l < 1e-4) { fx = 0; fy = 1; } else { fx /= l; fy /= l; }
    const sN = this.speedN, air = o.airflow;
    const gust = 1 + o.turbulence * air * (0.35 * Math.sin(t * 1.7 + nx * 3.0 + ny * 2.0) + 0.2 * Math.sin(t * 4.3 + ny * 7.0 + this.gustPhase));
    const mag = (sN * 1.2 + sN * sN * 3.0) * (0.4 + 0.6 * air) * gust * o.drag;
    const F = this._F;
    F[0] = fx * mag + this.crossWind * o.crosswind * sN * air * 0.8;
    F[1] = -(fy * mag);                                                    // flip to y-down
    return F;
  }

  // ---------------------------------------------------------------- gfx (RainEffect)
  renderDropsGfx() {
    const dropBuffer = createCanvas(DROP_SIZE, DROP_SIZE);
    const dropBufferCtx = dropBuffer.getContext('2d');
    this.dropsGfx = Array.apply(null, Array(255)).map((cur, i) => {
      const drop = createCanvas(DROP_SIZE, DROP_SIZE);
      const dropCtx = drop.getContext('2d');
      dropBufferCtx.clearRect(0, 0, DROP_SIZE, DROP_SIZE);
      dropBufferCtx.globalCompositeOperation = 'source-over';
      dropBufferCtx.drawImage(this.dropColor, 0, 0, DROP_SIZE, DROP_SIZE);
      dropBufferCtx.globalCompositeOperation = 'screen';
      dropBufferCtx.fillStyle = 'rgba(0,0,' + i + ',1)';
      dropBufferCtx.fillRect(0, 0, DROP_SIZE, DROP_SIZE);
      dropCtx.globalCompositeOperation = 'source-over';
      dropCtx.drawImage(this.dropAlpha, 0, 0, DROP_SIZE, DROP_SIZE);
      dropCtx.globalCompositeOperation = 'source-in';
      dropCtx.drawImage(dropBuffer, 0, 0, DROP_SIZE, DROP_SIZE);
      return drop;
    });

    this.clearDropletsGfx = createCanvas(128, 128);
    const c = this.clearDropletsGfx.getContext('2d');
    c.fillStyle = '#000';
    c.beginPath(); c.arc(64, 64, 64, 0, Math.PI * 2); c.fill();

    // soft blob for the wet map
    this.wetGfx = createCanvas(64, 64);
    const w = this.wetGfx.getContext('2d');
    const g = w.createRadialGradient(32, 32, 2, 32, 32, 32);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.45, 'rgba(255,255,255,0.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    w.fillStyle = g;
    w.fillRect(0, 0, 64, 64);
  }

  blit(ctx, img, x, y, w, h, angle, s = this.scale) {
    if (Math.abs(angle) < 0.005) {
      ctx.drawImage(img, (x - w / 2) * s, (y - h / 2) * s, w * s, h * s);
    } else {
      ctx.save();
      ctx.translate(x * s, y * s);
      ctx.rotate(angle);
      ctx.drawImage(img, (-w / 2) * s, (-h / 2) * s, w * s, h * s);
      ctx.restore();
    }
  }

  drawDrop(ctx, drop) {
    const o = this.options;
    let d = clamp(((drop.r - o.minR) / this.deltaR) * 0.9, 0, 1);
    d *= 1 / ((drop.spreadX + drop.spreadY) * 0.5 + 1);
    const gfx = this.dropsGfx[Math.floor(d * (this.dropsGfx.length - 1))];

    const st = drop.stretch;
    const w = drop.r * 2 * (drop.spreadX + 1) * (1 - 0.35 * st);
    const h = drop.r * 2 * 1.5 * (drop.spreadY + 1) * (1 + 0.9 * st);
    const angle = drop.angle;

    ctx.globalCompositeOperation = 'source-over';
    if (st > 0.15) {
      // tapered tail behind the head
      for (let k = 2; k >= 1; k--) {
        ctx.globalAlpha = (k === 1 ? 0.7 : 0.4) * st;
        const back = k * h * 0.32;
        this.blit(ctx, gfx, drop.x - drop.dx * back, drop.y - drop.dy * back, w * (k === 1 ? 0.6 : 0.42), h * 0.7, angle);
      }
    }
    ctx.globalAlpha = 1;
    this.blit(ctx, gfx, drop.x, drop.y, w, h, angle);
  }

  drawDroplet(x, y, r, angle = 0, stretch = 0) {
    const ctx = this.dropletsCtx;
    const pd = this.dropletsPixelDensity;
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    const w = r * 2 * (1 - 0.35 * stretch) * pd;
    const h = r * 3 * (1 + 2.5 * stretch) * pd;
    this.blit(ctx, this.dropsGfx[0], x * pd, y * pd, w, h, angle);
  }

  clearDroplets(x, y, r = 30) {
    const ctx = this.dropletsCtx;
    const pd = this.dropletsPixelDensity, s = this.scale;
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'destination-out';
    ctx.drawImage(this.clearDropletsGfx, (x - r) * pd * s, (y - r) * pd * s, r * 2 * pd * s, r * 2 * pd * s * 1.5);
  }

  paintWet(drop, spU, dt) {
    const ctx = this.wetCtx;
    const a = clamp((0.35 + spU * 0.6) * 2.2 * dt, 0.01, 0.5);
    ctx.globalAlpha = a;
    ctx.globalCompositeOperation = 'source-over';
    const size = drop.r * 2.4 * (1 + 0.25 * drop.stretch);
    this.blit(ctx, this.wetGfx, drop.x, drop.y, size, size * 1.15, drop.angle, this.scale * this.wetScale);
  }

  clearCanvas() { this.ctx.clearRect(0, 0, this.width, this.height); }

  // ---------------------------------------------------------------- spatial hash
  buildGrid() {
    const n = this.drops.length;
    this.cell = Math.max(32, this.options.maxR * 1.3);
    this.gridW = Math.ceil(this.logicalWidth / this.cell) + 2;
    this.gridH = Math.ceil(this.logicalHeight / this.cell) + 2;
    const cells = this.gridW * this.gridH;
    if (this.head.length < cells) this.head = new Int32Array(cells);
    this.head.fill(-1, 0, cells);
    if (this.next.length < n) this.next = new Int32Array(n * 2);
    for (let i = 0; i < n; i++) {
      const d = this.drops[i];
      if (d.killed) continue;
      const c = this.cellOf(d.x, d.y);
      this.next[i] = this.head[c];
      this.head[c] = i;
    }
  }
  cellOf(x, y) {
    const cx = clamp(((x / this.cell) | 0) + 1, 0, this.gridW - 1);
    const cy = clamp(((y / this.cell) | 0) + 1, 0, this.gridH - 1);
    return cy * this.gridW + cx;
  }
  // first neighbour index for which fn(j) is true, else -1
  nearby(x, y, fn) {
    const c = this.cellOf(x, y);
    const cx = c % this.gridW, cy = (c / this.gridW) | 0;
    for (let oy = -1; oy <= 1; oy++) {
      const yy = cy + oy; if (yy < 0 || yy >= this.gridH) continue;
      for (let ox = -1; ox <= 1; ox++) {
        const xx = cx + ox; if (xx < 0 || xx >= this.gridW) continue;
        for (let j = this.head[yy * this.gridW + xx]; j !== -1; j = this.next[j]) {
          if (!this.drops[j].killed && fn(j)) return j;
        }
      }
    }
    return -1;
  }

  // ---------------------------------------------------------------- spawning
  createDrop(options) {
    if (this.drops.length >= this.options.maxDrops * this.areaMultiplier) return null;
    const d = Object.assign(Object.create(Drop), options);
    if (d.seed === 0) d.seed = Math.random();
    return d;
  }

  updateRain(ts) {
    const o = this.options;
    const out = [];
    if (!o.raining) return out;
    const W = this.logicalWidth, H = this.logicalHeight;
    const sN = this.speedN;
    const limit = o.rainLimit * ts * this.areaMultiplier;
    let count = 0;
    while (chance(o.rainChance * ts * this.areaMultiplier) && count < limit) {
      count++;
      let r = random(o.minR, o.maxR, (n) => Math.pow(n, 3));
      r *= 1 / (1 + 1.2 * sN);                // impacts at speed are smaller / thinner
      const x = random(W);
      const y = random(H * o.spawnArea[0], H * o.spawnArea[1]);
      const drop = this.createDrop({
        x, y, r,
        momentum: 1 + (r - o.minR) * 0.1 + random(2),
        spreadX: 1.5, spreadY: 1.5,
      });
      if (drop == null) continue;
      if (sN > 0.05) {
        // canopy: big drops get a kick from the field when they land
        const F = this.field(x, y, this.time);
        const U = this.unit;
        drop.vx = F[0] * 0.05 * U;
        drop.vy = F[1] * 0.05 * U;
      }
      out.push(drop);
    }
    return out;
  }

  // very high speed: rain arrives as short-lived streaks that get wiped immediately
  updateImpacts(ts) {
    const o = this.options;
    const out = [];
    const sN = this.speedN;
    if (!o.raining || sN < 0.6) return out;
    const W = this.logicalWidth, H = this.logicalHeight, U = this.unit;
    const n = Math.min(12, o.rainChance * 3 * (sN - 0.6) * ts * this.areaMultiplier);
    this.impactCounter += n;
    while (this.impactCounter >= 1) {
      this.impactCounter--;
      const x = random(W), y = random(H);
      const F = this.field(x, y, this.time);
      const v0 = clamp(Math.hypot(F[0], F[1]) * 0.25, 0.4, 3.5) * U * random(0.6, 1.0);
      const l = Math.hypot(F[0], F[1]) || 1;
      const drop = this.createDrop({
        x, y, r: random(3, 8),
        vx: (F[0] / l) * v0, vy: (F[1] / l) * v0,
        shrink: 0.25 + random(0.3),
        spreadX: 1.2, spreadY: 0.4,
        moving: true, kind: 1,
      });
      if (drop) out.push(drop);
    }
    return out;
  }

  clearDrops() {
    this.drops.forEach((drop) => { setTimeout(() => { drop.shrink = 0.1 + random(0.5); }, random(1200)); });
    this.clearTexture();
    this.wetCtx.clearRect(0, 0, this.wet.width, this.wet.height);
  }
  clearTexture() { this.textureCleaningIterations = 50; }

  // ---------------------------------------------------------------- micro droplets + wet map
  updateLayers(ts, dt) {
    const o = this.options;
    const q = this.airQ, sN = this.speedN;
    const ctx = this.dropletsCtx;
    const DW = this.droplets.width, DH = this.droplets.height;

    if (this.textureCleaningIterations > 0) {
      this.textureCleaningIterations -= 1 * ts;
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = 'rgba(0,0,0,' + 0.05 * ts + ')';
      ctx.fillRect(0, 0, DW, DH);
    }
    if (o.evaporation > 0) {
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = 'rgba(0,0,0,' + Math.min(1, o.evaporation * 0.25 * ts) + ')';
      ctx.fillRect(0, 0, DW, DH);
    }
    if (q > 0.25) {
      // advect the micro layer along the fan + sweep it off
      const s = Math.min(1.06, 1 + 0.08 * q * dt * o.drag * o.airflow);
      this.tmpCtx.clearRect(0, 0, DW, DH);
      this.tmpCtx.drawImage(this.droplets, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 1;
      ctx.clearRect(0, 0, DW, DH);
      const cx = o.flowCenter[0] * DW, cy = o.flowCenter[1] * DH;
      ctx.setTransform(s, 0, 0, s, cx * (1 - s), cy * (1 - s));
      ctx.drawImage(this.tmp, 0, 0);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalCompositeOperation = 'destination-out';
      ctx.fillStyle = 'rgba(0,0,0,' + Math.min(0.25, 0.005 * q * ts) + ')';
      ctx.fillRect(0, 0, DW, DH);
    }
    if (o.raining) {
      const W = this.logicalWidth, H = this.logicalHeight;
      this.dropletsCounter += o.dropletsRate * ts * this.areaMultiplier;
      times(this.dropletsCounter, () => {
        this.dropletsCounter--;
        const x = random(W), y = random(H);
        const r = random(o.dropletsSize[0], o.dropletsSize[1], (n) => n * n);
        if (sN > 0.35) {
          const F = this.field(x, y, this.time);
          const st = clamp((sN - 0.35) / 1.2, 0, 1);
          const angle = Math.atan2(F[1], F[0]) - Math.PI / 2;
          this.drawDroplet(x, y, r * (1 - 0.3 * st), angle, st);
        } else {
          this.drawDroplet(x, y, r);
        }
      });
    }

    // wet map dries: rate from canopy.html, applied in quantised steps (8-bit alpha)
    const dryRate = 0.45 + sN * 0.4 + (1 - o.rainIntensity) * 0.2 + (o.raining ? 0 : 0.6);
    this.wetFadeAcc += dryRate * dt;
    if (this.wetFadeAcc >= 0.012) {
      const wctx = this.wetCtx;
      wctx.globalAlpha = 1;
      wctx.globalCompositeOperation = 'destination-out';
      wctx.fillStyle = 'rgba(0,0,0,' + Math.min(1, this.wetFadeAcc) + ')';
      wctx.fillRect(0, 0, this.wet.width, this.wet.height);
      this.wetFadeAcc = 0;
    }

    this.ctx.globalAlpha = 1;
    this.ctx.globalCompositeOperation = 'source-over';
    this.ctx.drawImage(this.droplets, 0, 0, this.width, this.height);
  }

  // ---------------------------------------------------------------- main update
  updateDrops(ts, dt) {
    const o = this.options;
    const t = this.time;
    const W = this.logicalWidth, H = this.logicalHeight, U = this.unit;
    const sN = this.speedN;

    this.gustPhase += dt * 0.3;
    this.crossWind += ((o.sideWind ?? 0.45 * Math.sin(t * 0.23) + 0.3 * Math.sin(t * 0.71 + 2.0)) - this.crossWind) * Math.min(1, dt * 2);

    this.updateLayers(ts, dt);
    let newDrops = this.updateRain(ts);
    if (o.impactStreaks) newDrops = newDrops.concat(this.updateImpacts(ts));

    this.buildGrid();

    // canopy evaporation for parked drops (units/s -> px/s)
    const evapBase = 0.0011 * (1 + sN * 1.6) * Math.max(0.15, 1.15 - o.rainIntensity) * U;
    const dragK = Math.exp(-3.2 * dt);
    const stLerp = Math.min(1, dt * 9);

    const drops = this.drops;
    for (let i = 0; i < drops.length; i++) {
      const drop = drops[i];
      if (drop.killed) continue;
      drop.age += dt;

      // shrink
      if (o.autoShrink && drop.r <= o.minR && chance(0.05 * ts)) drop.shrink += 0.01;
      if (o.evaporation > 0) drop.shrink = Math.max(drop.shrink, o.evaporation);
      drop.r -= drop.shrink * ts;
      if (drop.r <= 0) { drop.killed = true; continue; }

      let x = drop.x, y = drop.y, r = drop.r;
      const rn = (r / U) * 0.7;                           // canopy radius (visible part of the sprite)
      const F = this.field(x, y, t);
      const fmag = Math.hypot(F[0], F[1]);
      const hold = THRESH * (0.4 + 1.2 * drop.seed) * o.adhesion * (drop.kind === 1 ? 1.5 : 1);

      let mx = 0, my = 0;
      if (!drop.moving && fmag * rn > hold) drop.moving = true;

      if (drop.moving) {
        // ---- canopy motion
        const k = rn * 45;
        let vx = drop.vx + (F[0]) * U * k * dt;
        let vy = drop.vy + (F[1] + o.gravity) * U * k * dt;
        let sp = Math.hypot(vx, vy);
        const wob = Math.sin(t * 9 + drop.seed * 40) * 0.35 * sp;   // meander across the flow
        vx += -drop.dy * wob * dt;
        vy += drop.dx * wob * dt;
        vx *= dragK; vy *= dragK;
        mx = vx * dt; my = vy * dt;
        x += mx; y += my;
        sp = Math.hypot(vx, vy);
        const spU = sp / U;
        if (sp > 1e-3) { drop.dx = vx / sp; drop.dy = vy / sp; }
        drop.st += (Math.min(3.5, spU * 3.0) - drop.st) * stLerp;
        if (spU < 0.03 && fmag * rn < hold * 0.7) { drop.moving = false; vx = 0; vy = 0; }
        drop.vx = vx; drop.vy = vy;
        drop.momentum = 0; drop.momentumX = 0;

        // wet film + clear micro droplets
        if (sp > 1) {
          this.paintWet(drop, spU, dt);
          if (o.dropletsRate > 0) this.clearDroplets(x, y, r * o.dropletsCleaningRadiusMultiplier * (1 + 0.3 * drop.stretch));
        }

        // fast water shears thin and breaks up
        if (spU > 1.2) r -= r * 0.15 * (spU - 1.2) * dt;

        // residue trail (denser at speed: the drop bleeds out into a streak)
        drop.trail += sp * dt;
        if (drop.trail > (r * 3.0 * o.trailRate) / (1 + spU * 0.8) && r > o.minR * 0.35 && drop.kind === 0) {
          drop.trail = 0;
          const rt = r * (0.25 + 0.2 * Math.random());
          const td = this.createDrop({
            x: x - drop.dx * r * 1.25 + (Math.random() - 0.5) * r * 0.7,
            y: y - drop.dy * r * 1.25 + (Math.random() - 0.5) * r * 0.7,
            r: rt, kind: 1, parent: drop,
            spreadY: 0.3, spreadX: 0.1,
          });
          if (td) { newDrops.push(td); r = Math.sqrt(Math.max(0, r * r - rt * rt * 0.8)); }
        }
      } else {
        // ---- parked: RainEffect gravity creep
        if (chance((r - o.minR * o.dropFallMultiplier) * (0.1 / this.deltaR) * ts)) {
          drop.momentum += random((r / o.maxR) * 4);
        }
        if (drop.kind === 1 || drop.momentum <= 0) {
          r -= evapBase * (drop.kind === 1 ? 2.6 : 1) * dt;
          if (r < 1.5) { drop.killed = true; continue; }
        }
        // legacy trails while creeping
        if (o.raining && drop.momentum > 0) {
          drop.lastSpawn += drop.momentum * ts * o.trailRate;
          if (drop.lastSpawn > drop.nextSpawn) {
            const td = this.createDrop({
              x: x + random(-r, r) * 0.1,
              y: y - r * 0.01,
              r: r * random(o.trailScaleRange[0], o.trailScaleRange[1]),
              spreadY: drop.momentum * 0.1,
              parent: drop, kind: 1,
            });
            if (td) {
              newDrops.push(td);
              r *= Math.pow(0.97, ts);
              drop.lastSpawn = 0;
              drop.nextSpawn = Math.max(4, random(o.minR, o.maxR) - drop.momentum * 2 * o.trailRate + (o.maxR - r));
            }
          }
        }
        mx = drop.momentumX * ts; my = drop.momentum * ts;
        x += mx; y += my;
        drop.st *= 0.85;
        drop.dx = 0; drop.dy = 1;
        if (my > 0.05 && o.dropletsRate > 0) this.clearDroplets(x, y, r * o.dropletsCleaningRadiusMultiplier);
        drop.momentum -= Math.max(1, o.minR * 0.5 - drop.momentum) * 0.1 * ts;
        if (drop.momentum < 0) drop.momentum = 0;
        drop.momentumX *= Math.pow(0.7, ts);
      }

      // visual stretch / orientation
      const stv = drop.st * (1 + 0.12 * Math.sin(drop.age * 25 + drop.seed * 30) * Math.min(1, drop.st));
      drop.stretch = clamp(stv / 3.5, 0, 1);
      drop.angle = drop.moving ? Math.atan2(drop.dy, drop.dx) - Math.PI / 2 : 0;
      drop.spreadX *= Math.pow(0.4, ts);
      drop.spreadY *= Math.pow(0.7, ts);

      // bounds
      if (x < -r * 2 || x > W + r * 2 || y < -r * 2 || y > H + r * 2) { drop.killed = true; continue; }

      // ---- absorb drops in the path / merge (spatial hash)
      const moved = Math.abs(mx) + Math.abs(my) > 0.01;
      if (moved || drop.isNew) {
        drop.isNew = false;
        const self = drop;
        const j = this.nearby(x, y, (j) => {
          const d2 = drops[j];
          if (d2 === self || d2.parent === self || self.parent === d2) return false;
          if (d2.r > r && !(self.moving && !d2.moving)) return false;   // bigger one absorbs, unless we are the moving one
          const ddx = d2.x - x, ddy = d2.y - y;
          const rr = (d2.r + r) * o.collisionRadius * 2;
          return ddx * ddx + ddy * ddy < rr * rr;
        });
        if (j >= 0) {
          const d2 = drops[j];
          const m1 = r * r, m2 = d2.r * d2.r, m = m1 + m2;
          x = (x * m1 + d2.x * m2) / m; y = (y * m1 + d2.y * m2) / m;
          drop.vx = (drop.vx * m1 + d2.vx * m2) / m;
          drop.vy = (drop.vy * m1 + d2.vy * m2) / m;
          r = Math.min(o.maxR * 1.3, Math.sqrt(m1 + m2 * 0.85));
          drop.spreadX = 0; drop.spreadY = 0;
          if (!drop.moving) {
            drop.momentum = Math.max(d2.momentum, Math.min(40, drop.momentum + r * o.collisionBoostMultiplier + o.collisionBoost));
            drop.momentumX += (d2.x - x) * 0.1;
          } else if (d2.moving) {
            drop.moving = true;
          }
          d2.killed = true;
        }
      }

      if (!isFinite(x) || !isFinite(y) || !isFinite(r) || !isFinite(drop.vx) || !isFinite(drop.vy)) {
        if (!this._nanLogged) { this._nanLogged = true; console.warn('NaN drop', JSON.stringify({ x, y, r, vx: drop.vx, vy: drop.vy, dx: drop.dx, dy: drop.dy, st: drop.st, moving: drop.moving, kind: drop.kind, seed: drop.seed, momentum: drop.momentum, momentumX: drop.momentumX, age: drop.age, mx, my, F0: F[0], F1: F[1], fmag, rn, U })); }
        drop.killed = true; continue;
      }
      drop.x = x; drop.y = y; drop.r = r;
      newDrops.push(drop);
      this.drawDrop(this.ctx, drop);
    }

    this.drops = newDrops;
  }

  update(dt) {
    dt = Math.min(dt, 0.05);
    this.time += dt;
    let ts = dt / (1 / 60);
    if (ts > 1.5) ts = 1.5;
    ts *= this.options.globalTimeScale;
    const simDt = ts / 60;

    this.clearCanvas();
    this.updateDrops(ts, simDt);
  }
}
