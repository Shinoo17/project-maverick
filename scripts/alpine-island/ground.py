"""What the steps share: the island's grid, noise, where the coast hills are, and rain that shapes the ground."""
import heapq
from pathlib import Path
import cv2
import numpy as np
from numba import njit

public = Path(__file__).resolve().parents[2] / 'public/alpine-island'
N, HALF, C = 2048, 12288., 12.
axis = np.arange(N, dtype=np.float32) * C - HALF
X, Z = np.meshgrid(axis, axis)

def read_ground(path): return cv2.imread(str(path), cv2.IMREAD_UNCHANGED).astype(np.float32) / 16 - 128
def write_ground(path, h): cv2.imwrite(str(path), np.clip(np.round((h + 128) * 8) * 2, 0, 65535).astype(np.uint16), [cv2.IMWRITE_PNG_COMPRESSION, 9])
def read_roads(): return cv2.imread(str(public / 'roads.png'), cv2.IMREAD_GRAYSCALE).astype(np.float32) / 2
def blur(a, s): return cv2.GaussianBlur(a, (0, 0), s)
def ss(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)
def slope(h):
    gz, gx = np.gradient(h, C)
    return np.hypot(gx, gz)
def noise(scale, seed, octaves):
    r, out, a, total = np.random.default_rng(seed), np.zeros((N, N), np.float32), 1, 0
    for i in range(octaves):
        n = max(2, int(2 * HALF / scale * 2 ** i))
        out += a * cv2.resize(r.standard_normal((n + 3, n + 3)).astype(np.float32), (N, N), interpolation=cv2.INTER_CUBIC)
        total += a * a; a *= .5
    return out / np.sqrt(total)
COAST = [(-5700, 6500), (-4300, 6350), (-3500, 5600), (-3000, 4300), (-1900, 4000), (-900, 4300), (-300, 5200), (4300, 5200), (4600, 4100), (5300, 3900),
         (6100, 4500), (6700, 3900), (7900, 4000), (9300, 4700), (9300, 9900), (-5700, 9900)]     # from the western cape round to the northern bay
SLOPE = [(-2500, 3500), (-1300, 2500), (-500, 2150), (700, 2300), (2500, 2250), (3300, 1950), (4900, 1850), (5300, 2700), (5500, 4000), (5000, 4900), (-900, 5200), (-2100, 4900)]   # from the lake's shelf down to the airfield
def low_hills(h, line, ramp):
    """0-1: the low hills inside `line`, up to the foot of the mountains, 1 from `ramp` metres in."""
    zone = np.zeros((N, N), np.uint8)
    cv2.fillPoly(zone, [np.round((np.array(line) + HALF) / C).astype(np.int32)], 1)
    # The mountains' feet are steep: the change from one to the other is spread over the low ground beside them.
    _, label, stats, _ = cv2.connectedComponentsWithStats((blur(h, 10) > 340).astype(np.uint8), connectivity=4)
    mountains = np.isin(label, 1 + np.nonzero(stats[1:, 4] * C * C > 3e6)[0])
    within = cv2.distanceTransform((zone.astype(bool) & ~mountains).astype(np.uint8), cv2.DIST_L2, 5) * C
    return blur(ss(0, ramp, within).astype(np.float32), 4)
def coast_hills(h): return low_hills(h, COAST, 480)
def slope_hills(h): return low_hills(h, SLOPE, 380)
def stream_mask(area):
    """The streams of masks.webp (G), from the square metres that drain to each place, as post.py has them."""
    return blur(np.clip((np.log10(np.maximum(area, 144)) - 3) / 4, 0, 1).astype(np.float32), 1)

@njit(cache=False)
def rain(h, free, steepest, steps, cut, spring, most, creep, seed):
    """Streams cut in by the area they drain, slopes creep, and cliffs fall. `free` 0-1: how far a place may move.
    `spring`: square metres that must drain to a place before it has a stream, so slopes between gullies stay smooth.
    `most`: no stream cuts as if more than this drained to it.
    `steepest`: the slope each place can hold before it falls. Ground at 0 or lower is the sea, where all water ends."""
    n, m = h.shape; np.random.seed(seed)
    dj, di = np.array([0, 1, 1, 1, 0, -1, -1, -1]), np.array([1, 1, 0, -1, -1, -1, 0, 1])
    length = np.array([1., 2 ** .5] * 4) * 12.
    area = np.zeros(n * m)
    for step in range(steps):
        # Water level of every pit: flood from the edge inwards, lowest first (a binary heap).
        flat = h.copy().reshape(-1); level = flat.copy(); seen = np.zeros(n * m, np.bool_); down = np.full(n * m, -1); order = np.empty(n * m, np.int64); done = 0
        heap = [(0., 0)]; heap.pop()
        for j in range(n):
            for i in range(m):
                k = j * m + i; edge = j in (0, n - 1) or i in (0, m - 1)
                if flat[k] <= 0:
                    seen[k] = True
                    for d in range(8):
                        a, b = j + dj[d], i + di[d]
                        if 0 <= a < n and 0 <= b < m and flat[a * m + b] > 0: edge = True
                if edge: heapq.heappush(heap, (level[k], k)); seen[k] = True
        while heap:
            v, k = heapq.heappop(heap); order[done] = k; done += 1; j, i = k // m, k % m
            for d in range(8):
                a, b = j + dj[d], i + di[d]
                if 0 <= a < n and 0 <= b < m and not seen[a * m + b]:
                    q = a * m + b; seen[q] = True; down[q] = k; level[q] = max(level[q], v + .002); heapq.heappush(heap, (level[q], q))
        run = np.full(n * m, 12.)
        order = order[:done]
        for k in order:  # Down the steepest way, a little by chance, so no stream follows the grid.
            j, i = k // m, k % m
            if j in (0, n - 1) or i in (0, m - 1) or flat[k] <= 0: continue
            best = 0.
            for d in range(8):
                q = (j + dj[d]) * m + i + di[d]; s = (level[k] - level[q]) / length[d] * (.7 + .6 * np.random.random())
                if s > best and level[q] < level[k]: best = s; down[k] = q; run[k] = length[d]
        area[:] = 144.
        for x in range(done - 1, -1, -1):
            k = order[x]
            if down[k] >= 0: area[down[k]] += area[k]
        for k in order:
            q = down[k]; w = free[k // m, k % m]
            if q < 0 or w <= 0: continue
            c = cut * max(min(area[k], most) ** .5 - spring ** .5, 0.) / run[k]; new = (flat[k] + c * flat[q]) / (1 + c) if flat[k] > flat[q] else flat[q] + .01
            flat[k] += (min(new, flat[q] + steepest[k // m, k % m] * run[k]) - flat[k]) * w
        h = flat.reshape(n, m)
        soft = h.copy()
        for j in range(1, n - 1):
            for i in range(1, m - 1):
                h[j, i] += creep * free[j, i] * (soft[j - 1, i] + soft[j + 1, i] + soft[j, i - 1] + soft[j, i + 1] - 4 * soft[j, i])
    return h, area.reshape(n, m)
