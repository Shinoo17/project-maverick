"""Small terrain tools: noise, blur and river erosion on a square grid. Single precision, so a
region of a few million cells stays light on memory."""
import numpy as np
from numba import njit, prange

DX = np.array([1, -1, 0, 0, 1, 1, -1, -1])
DY = np.array([0, 0, 1, -1, 1, -1, 1, -1])


@njit(cache=True)
def _hash(x, y, s):
    h = np.uint32(x * 374761393 + y * 668265263 + s * 2147483647)
    h = np.uint32((h ^ (h >> np.uint32(13))) * np.uint32(1274126177))
    h ^= h >> np.uint32(16)
    h = np.uint32(h * np.uint32(2246822519))
    return h ^ (h >> np.uint32(13))


@njit(cache=True, fastmath=True)
def _gradient(x, y, s):
    xi, yi = int(np.floor(x)), int(np.floor(y))
    fx, fy = x - xi, y - yi
    v = [0., 0., 0., 0.]
    for k in range(4):
        i, j = k & 1, k >> 1
        a = _hash(xi + i, yi + j, s) * (6.2831853 / 4294967296.)
        v[k] = np.cos(a) * (fx - i) + np.sin(a) * (fy - j)
    u = fx * fx * fx * (fx * (fx * 6 - 15) + 10)
    w = fy * fy * fy * (fy * (fy * 6 - 15) + 10)
    top = v[0] + (v[1] - v[0]) * u
    low = v[2] + (v[3] - v[2]) * u
    return 1.5 * (top + (low - top) * w)


@njit(parallel=True, cache=True)
def fbm(x, z, size, octaves, seed, ridged=False):
    """Noise at the world points x (columns) by z (rows); the longest wave is `size` metres.
    About -0.6..0.6, or 0..1 for `ridged`."""
    out = np.empty((len(z), len(x)), np.float32)
    for j in prange(len(z)):
        for i in range(len(x)):
            px, py, a, r, w = x[i] / size + 131.7, z[j] / size + 47.3, .5, 0., 1.
            for o in range(octaves):
                n = _gradient(px, py, seed + o)
                if ridged:
                    n = 1 - abs(n)
                    n *= n
                    r += a * n * w
                    w = min(1., n * 1.6)
                else:
                    r += a * n
                px, py, a = px * 2.03 + 17.1, py * 2.01 + 9.7, a * .5
            out[j, i] = r
    return out


@njit(cache=True)
def _push(hh, hi, n, h, i):
    k = n
    while k:
        p = (k - 1) >> 1
        if hh[p] <= h:
            break
        hh[k], hi[k] = hh[p], hi[p]
        k = p
    hh[k], hi[k] = h, i
    return n + 1


@njit(cache=True)
def _pop(hh, hi, n):
    top, n = hi[0], n - 1
    h, i, k = hh[n], hi[n], 0
    while True:
        c = 2 * k + 1
        if c >= n:
            break
        if c + 1 < n and hh[c + 1] < hh[c]:
            c += 1
        if hh[c] >= h:
            break
        hh[k], hi[k] = hh[c], hi[c]
        k = c
    hh[k], hi[k] = h, i
    return top, n


@njit(cache=True)
def drain(h, fixed, area, cell, seed):
    """Routes water downhill, over the lip of any hollow. Returns the cells from the outlets up, the
    receiver of each and the drained area in m2. Outlets are `fixed` cells and the border."""
    R, C = h.shape
    n = R * C
    f, hf = fixed.ravel(), h.ravel()
    order, to = np.empty(n, np.int32), np.full(n, -1, np.int32)
    hh, hi = np.empty(n, np.float32), np.empty(n, np.int32)
    level = np.empty(n, np.float32)
    m = o = 0
    for i in range(n):
        x, y = i % C, i // C
        if f[i] or x == 0 or y == 0 or x == C - 1 or y == R - 1:
            to[i], level[i] = i, hf[i]
            m = _push(hh, hi, m, hf[i], i)
    while m:
        i, m = _pop(hh, hi, m)
        order[o] = i
        o += 1
        x, y = i % C, i // C
        for k in range(8):
            a, b = x + DX[k], y + DY[k]
            if a < 0 or b < 0 or a >= C or b >= R:
                continue
            j = b * C + a
            if to[j] >= 0:
                continue
            to[j] = i
            level[j] = max(hf[j], level[i] + 1e-3)
            m = _push(hh, hi, m, level[j], j)
    for i in range(n):
        x, y = i % C, i // C
        if to[i] == i:
            continue
        best, pick = 0., to[i]
        for k in range(8):
            j = (y + DY[k]) * C + x + DX[k]
            s = (level[i] - level[j]) / (1. if k < 4 else 1.41421)
            # A little chance keeps the streams from following the grid.
            s *= .55 + .9 * (_hash(i, k, seed) / 4294967296.)
            if s > best:
                best, pick = s, j
        to[i] = pick
    total = area.ravel().copy()
    for q in range(n - 1, -1, -1):
        i = order[q]
        if to[i] != i:
            total[to[i]] += total[i]
    return order, to, total


@njit(cache=True)
def carve(h, order, to, total, strength, steep, cell, power=.45):
    """One implicit step of stream erosion, then the steepest slope the ground can hold (`steep`),
    measured in every direction so that valley walls come out as faces, not as combs."""
    R, C = h.shape
    v, k, s = h.ravel(), strength.ravel(), steep.ravel()
    for i in order:
        r = to[i]
        if r == i or k[i] <= 0:
            continue
        x, y = i % C, i // C
        d = cell * (1.41421 if x != r % C and y != r // C else 1.)
        if v[i] > v[r]:
            f = k[i] * total[i] ** power / d
            v[i] = (v[i] + f * v[r]) / (1 + f)
        a, b = min(v[i - 1], v[i + 1]), min(v[i - C], v[i + C])
        if a > b:
            a, b = b, a
        q = s[i] * cell
        top = a + q if b - a >= q else .5 * (a + b + np.sqrt(2 * q * q - (a - b) ** 2))
        if v[i] > top:
            v[i] = top


@njit(parallel=True, cache=True)
def soften(h, amount, times):
    """Soil creep: `amount` 0..1 of the way to the mean of the neighbours, in place."""
    R, C = h.shape
    for _ in range(times):
        old = h.copy()
        for y in prange(1, R - 1):
            for x in range(1, C - 1):
                h[y, x] += amount[y, x] * ((old[y, x - 1] + old[y, x + 1] + old[y - 1, x] + old[y + 1, x]) * .25 - old[y, x])


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def higher(a, b, k):
    """The higher of two surfaces, rounded over a height of `k` metres where they meet."""
    t = np.clip(.5 + .5 * (a - b) / k, 0, 1)
    return b + (a - b) * t + k * t * (1 - t)
