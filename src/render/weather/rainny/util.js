// Shared helpers (ported from RainEffect/src/random.js + times.js, plus a few extras)

export function random(from = null, to = null, interpolation = null) {
  if (from == null) {
    from = 0;
    to = 1;
  } else if (from != null && to == null) {
    to = from;
    from = 0;
  }
  const delta = to - from;
  if (interpolation == null) interpolation = (n) => n;
  return from + interpolation(Math.random()) * delta;
}

export function chance(c) {
  return random() <= c;
}

export function times(n, f) {
  for (let i = 0; i < n; i++) f(i);
}

export function clamp(v, a, b) {
  return v < a ? a : v > b ? b : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function createCanvas(width, height) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

export function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

// Cheap animated pseudo-noise in roughly [-1, 1]. Used for airflow turbulence.
export function noise2(x, y, t) {
  return (
    (Math.sin(x * 0.0113 + t * 1.7) * Math.cos(y * 0.0127 - t * 1.3) +
      0.5 * Math.sin((x - y) * 0.021 + t * 2.9)) /
    1.5
  );
}

// Static spatial noise in [-1, 1]. Used for per-position adhesion variation.
export function noiseStatic(x, y) {
  return Math.sin(x * 0.051) * Math.cos(y * 0.043) * 0.7 + Math.sin((x + y) * 0.017) * 0.3;
}

export const KT_TO_MS = 0.514444;
