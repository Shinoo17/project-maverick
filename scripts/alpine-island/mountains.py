"""
Makes the mountains of Alpine Island again from the author's height.png, the way terrain tools do:
broad shape, then crags, then water and falling rock. About a minute. The first step; see README.md.

  python3 scripts/alpine-island/mountains.py author's-height.png author's-masks.webp height.png masks.webp

terrain.cpp grew good mountains with rivers. post.py then stamped 105 m of tilted bowls (`facets`) on
them, which gave knobs, pits and one-sample walls that no water ever made. The stamp comes from fixed
seeds, so it can be drawn again, matched to the ground place by place, and taken off. What is left are
the rivers' own ridges and valleys. New crags are then laid on the steep ground and rain runs over all
of it, so they end up as spurs and gullies that lead downhill.

The base, the dish's pad, the roads, the coast, the lake's floor and the height of the summit stay.
"""
import sys
from concurrent.futures import ThreadPoolExecutor
import cv2
import numpy as np
from scipy.spatial import cKDTree
from ground import C, HALF, X, Z, N, blur, noise, rain, read_ground, read_roads, slope, ss, stream_mask, write_ground

if len(sys.argv) != 5: sys.exit(__doc__)
made, masks, roads = read_ground(sys.argv[1]), cv2.imread(sys.argv[2]), read_roads()

# ---- 1. Take the stamp off
def facets(cell, seed, warp):  # post.py's own, with its 9 neighbours
    r = np.random.default_rng(seed); n = int((2 * HALF / cell) ** 2)
    at, tilt, lift = r.uniform(-HALF, HALF, (n, 2)), r.normal(0, .62, (n, 2)), r.normal(0, .22, n)
    wx, wz = X + warp * noise(cell * 1.2, seed + 1, 3), Z + warp * noise(cell * 1.2, seed + 2, 3)
    high = made > 230; p = np.stack([wx[high], wz[high]], 1); far, i = cKDTree(at).query(p, k=9, workers=2)
    out = np.zeros((N, N), np.float32)
    out[high] = (lift[i] + ((p[:, None] - at[i]) * tilt[i]).sum(2) / cell + .42 * (far / cell) ** 2).min(1)
    return out
with ThreadPoolExecutor(3) as pool:
    big, middle, small = pool.map(lambda q: facets(*q), ((520, 51, 70), (200, 61, 26), (85, 71, 9)))
stamp = (1 - np.abs(noise(420, 3, 4)) - .3) * 10 + (big + .25) * 105 + (middle + .25) * 46 + (small + .25) * 15
high = made > 300
def fine(a): return a - blur(a, 2.5)
def by_slope(ground, rounds):  # post.py laid it on by the slope of the ground before, which is what is asked for
    for _ in range(rounds):
        laid = blur((ss(.5, 1., blur(slope(ground), 2)) * ss(300, 800, ground)).astype(np.float32), 2)
        ground = .5 * ground + .5 * (made - stamp * laid)
    return ground
matched = [np.clip(blur(fine(stamp) * fine(made), s) / (blur(fine(stamp) ** 2, s) + .3), 0, 1.05) for s in (4, 8, 14)]
matched = blur((np.median(matched, 0) * ss(260, 420, blur(made, 3))).astype(np.float32), 2)
answers = [made - stamp * matched] + [by_slope(blur(made, s), 14) for s in (3, 8, 16)]
best = np.stack([blur(fine(a) ** 2, 5) for a in answers]).argmin(0)[None]   # the smoothest is the one without a stamp
strong = np.abs(stamp) > 3
laid = np.stack([np.where(strong, (made - a) / np.where(strong, stamp, 1), 0) for a in answers])
laid = np.clip(np.take_along_axis(laid, best, 0)[0], 0, 1)
laid = blur(laid.astype(np.float32), 2) / np.maximum(blur(strong.astype(np.float32), 2), 1e-3)
bare = made - stamp * laid + blur(stamp * laid, 30)                         # the mountains keep their height

# ---- 2. What may move
RX, RZ, RA, DX, DZ, DR = 2300, 5250, -.14, -2100, 2650, 450.
c, s = np.cos(RA), np.sin(RA)
U, V = (X - RX) * c + (Z - RZ) * s, -(X - RX) * s + (Z - RZ) * c
base = np.hypot(np.maximum(np.abs(U) - 2050, 0), np.maximum(np.abs(V + 430) - 660, 0))
free = ss(60, 400, base) * ss(DR + 10, DR + 200, np.hypot(X - DX, Z - DZ)) * ss(18, 90, roads) * ss(15, 90, made)
free *= np.where(np.hypot((X - 2850) / 2750, (Z - 350) / 1500) < 1.05, ss(334, 380, made), 1)
top = made.argmax(); near = np.hypot(X - X.flat[top], Z - Z.flat[top])
free *= ss(20, 160, near)                                                   # the summit stays where islandPeak has it
h = made + (bare - made) * free

# ---- 3. Crags: ribs of harder rock, more of them where it is steep and high
steep = blur(slope(blur(h, 3)), 3)
rough = ss(.45, .95, steep) * ss(250, 750, h)
wx, wz = 60 * noise(500, 401, 3), 60 * noise(500, 402, 3)
def warped(a): return cv2.remap(a, ((X + wx + HALF) / C).astype(np.float32), ((Z + wz + HALF) / C).astype(np.float32), cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
def ribs(scale, seed):
    r = 1 - np.abs(warped(noise(scale, seed, 2)))
    return r - blur(r, 3 * scale / C)
h = h + free * rough * (34 * ribs(460, 411) + 15 * ribs(170, 412) + 5 * noise(70, 413, 2))

# ---- 4. Rain: streams gather, cut gullies between the ribs and join; what stands too steep falls
hold = np.clip(1.55 + .40 * noise(380, 421, 3) + .45 * ss(1100, 2200, h), 1.15, 2.5)   # soft beds make scree, hard ones cliffs
worn, area = rain(h.astype(np.float64), free.astype(np.float64), hold.astype(np.float64), steps=14, cut=.02, spring=5_000, most=160_000, creep=.015, seed=9)
h = worn.astype(np.float32)

write_ground(sys.argv[3], h)
masks[..., 1] = np.clip((masks[..., 1] / 255. * (1 - free) + stream_mask(area) * free) * 255, 0, 255)
cv2.imwrite(sys.argv[4], masks, [cv2.IMWRITE_WEBP_QUALITY, 95])
change = np.abs(h - made)
print(f'summit {made.max():.0f} m, now {h.max():.0f} m at {X.flat[h.argmax()]:.0f}, {Z.flat[h.argmax()]:.0f}; ground moved {change[high].mean():.0f} m on average above 300 m; kept places {change[free == 0].max():.2f} m')
