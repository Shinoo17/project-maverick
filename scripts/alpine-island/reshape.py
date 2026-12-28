"""
Gives two places of Alpine Island a natural shape: the hill under the dish and the shore of the lake.
About 15 seconds. The second step after mountains.py; see README.md.

  python3 scripts/alpine-island/reshape.py height.png masks.webp [height.png and masks.webp to write]

- The dish stood on a cut cone. It gets a hill with uneven shoulders and spurs.
- post.py dammed the lake with an oval bank. The shore now follows SHORE below, inside the oval that
  islandLake in islandLayout.ts allows water in, and low moraines lead from it to the ground around.

Then rain runs over both: streams cut gullies between spurs, and every pit finds a way out. The dish's
pad, the base, the roads and the summit stay as they are.
"""
import sys
import cv2
import numpy as np
from scipy import sparse
from scipy.sparse.linalg import spsolve
from ground import C, HALF, N, X, Z, blur, noise, public, rain, read_ground, read_roads, ss, stream_mask, write_ground

if len(sys.argv) < 3: sys.exit(__doc__)
sources, targets = sys.argv[1:3], sys.argv[3:5] if len(sys.argv) > 4 else [public / 'height.png', public / 'masks.webp']
LEVEL = 330.
made, masks, roads = read_ground(sources[0]), cv2.imread(sources[1]), read_roads()

def smooth_max(a, b, k):
    t = np.clip(.5 + .5 * (a - b) / k, 0, 1)
    return b * (1 - t) + a * t + k * t * (1 - t)

h, streams = made.copy(), masks[..., 1].astype(np.float32) / 255
clear = ss(20, 80, roads)
def weather(x, z, reach, free, seed, steepest, **how):
    global h, streams
    i, j, r = int((x + HALF) / C), int((z + HALF) / C), int(reach / C)
    at = np.s_[j - r:j + r, i - r:i + r]
    worn, area = rain(h[at].astype(np.float64), free[at].astype(np.float64), np.full((2 * r, 2 * r), steepest), seed=seed, **how)
    h = h.copy(); h[at] = worn
    flow = stream_mask(area)
    old = streams[at]; streams = streams.copy()
    streams[at] = old + (np.maximum(flow, np.where(old > .55, old, 0)) - old) * free[at]

# ---- The hill under the dish
DX, DZ, DH = -2100, 2650, 640.
d, turn = np.hypot(X - DX, Z - DZ), np.arctan2(Z - DZ, X - DX)
open_side = ss(-.25, .35, np.cos(turn - 2.75))              # west and south, where the cone stood bare
broad, small = noise(620, 301, 3), noise(210, 302, 3)
spur = np.abs(np.sin(turn * 2.5 + .7 + .9 * noise(1100, 303, 2))) ** 1.3   # spurs that run out from the shoulders
out = d - 470 - 90 * spur * ss(440, 620, d) - 45 * broad * ss(450, 650, d) - 22 * small * ss(460, 600, d)
cliff = 140 + 70 * np.clip(noise(330, 304, 2), -1.2, 1.5)     # metres of crag under the edge, then scree that eases into the valley
steep = 1.60 + .25 * small
past = np.maximum(out - cliff, 0); drop = steep * np.minimum(np.maximum(out, 0), cliff) + 420 * (1 - np.exp(-.78 * past / 420))
drop = blur(drop.astype(np.float32), 1.5) + 9 * noise(120, 305, 3) * ss(30, 120, out)
ring = (d > 455) & (d < 1000)
valley = blur(np.where(ring, 0, np.minimum(made, 420)).astype(np.float32), 30) / np.maximum(blur(np.where(ring | (d <= 455), 0, 1).astype(np.float32), 30), 1e-3)
valley = np.where(d < 1000, np.minimum(valley, 300), made)
hill = smooth_max(DH - drop, valley, 45.)
share = open_side * ss(455, 500, d) * ss(1250, 850, d) * clear
h = h * (1 - share) + hill * share
weather(DX, DZ, 1900, (ss(455, 540, d) * ss(1450, 1050, d) * clear * np.maximum(open_side, .55)).astype(np.float32), 5, steps=16, cut=.022, spring=9_000, most=1e9, creep=.05, steepest=1.9)

# ---- The lake
SHORE = [(430, 420), (560, 180), (820, 60), (1000, -180), (1080, -480), (1330, -700), (1620, -760), (1790, -420), (1960, -360), (2110, -600), (2380, -760),
         (2600, -900), (3400, -1000), (4200, -820), (4700, -620), (5050, -330), (5280, 60), (5330, 330), (5180, 560), (5230, 800), (4980, 960), (4700, 900),
         (4450, 1080), (4180, 1330), (3950, 1290), (3780, 1330), (3620, 1180), (3470, 1110), (3330, 1230), (3240, 1440), (3080, 1620), (2820, 1690), (2580, 1600),
         (2420, 1400), (2250, 1290), (2070, 1350), (1900, 1500), (1640, 1530), (1420, 1330), (1330, 1080), (1130, 980), (880, 1020), (640, 900), (480, 660)]
line = SHORE
for _ in range(3):
    line = [p for (a, b), (c, e_) in zip(line, line[1:] + line[:1]) for p in ((a * .75 + c * .25, b * .75 + e_ * .25), (a * .25 + c * .75, b * .25 + e_ * .75))]
inside = np.zeros((N, N), np.uint8)
cv2.fillPoly(inside, [np.round((np.array(line) + HALF) / C * 16).astype(np.int32)], 1, shift=4)
away = (cv2.distanceTransform(1 - inside, cv2.DIST_L2, 5) - cv2.distanceTransform(inside, cv2.DIST_L2, 5)) * C   # metres from the shore, below 0 in the lake
away = blur(away, 2) + 34 * noise(420, 321, 2) + 13 * noise(130, 322, 3)
oval = np.hypot((X - 2850) / 2750, (Z - 350) / 1500)
away = np.maximum(away, (oval - .975) * 1500)               # water may not reach the oval's edge
hillside = blur(made, 4); gz, gx = np.gradient(hillside, C); hillside = np.hypot(gx, gz)
crag = (hillside > .50) & (made > LEVEL + 6) & (Z < 900)    # the mountains' own feet in the north and east
crag = cv2.dilate(crag.astype(np.uint8), np.ones((3, 3))) > 0
bank = ss(-.7, 1.1, noise(380, 323, 2))                     # 0 a flat beach, 1 a bank
bed = np.where(away < 0, LEVEL - .6 - np.minimum(-away, 70) * (.05 + .22 * bank) - np.maximum(-away - 70, 0) * .30, 0)
beach = LEVEL + .5 + (.05 + .30 * bank) * np.maximum(away, 0)
apron = (away >= 0) & (oval < 1.75 - .42 * ss(200, -500, Z) + .10 * noise(600, 324, 2)) & ~crag & (X > -350) & (X < 5700) & (Z < 2900)
apron |= np.hypot((X - 2850) / 1350, (Z - 2350) / 520) < 1  # the straight bank south of the village road
known = np.where(apron & (away < 40) & (roads >= 24), beach, made)
kept = LEVEL + 4 + .02 * away + 9 * np.abs(noise(430, 333, 2))   # the least that holds the lake in
def surface(fixed, known):
    """The smoothest ground that meets what is known."""
    j, i = np.nonzero(~fixed); number = np.full((N, N), -1); number[j, i] = np.arange(len(j))
    rows, cols, vals, right = [], [], [], np.zeros(len(j))
    # A thin plate with a little tension, so it does not swing over.
    for dj, di, v in ((0, 0, 20.4), (0, 1, -8.1), (0, -1, -8.1), (1, 0, -8.1), (-1, 0, -8.1), (1, 1, 2), (1, -1, 2), (-1, 1, 2), (-1, -1, 2), (0, 2, 1), (0, -2, 1), (2, 0, 1), (-2, 0, 1)):
        q = number[j + dj, i + di]; free = q >= 0
        rows.append(np.nonzero(free)[0]); cols.append(q[free]); vals.append(np.full(free.sum(), float(v)))
        right[~free] -= v * known[(j + dj)[~free], (i + di)[~free]]
    out = known.copy()
    out[j, i] = spsolve(sparse.csc_matrix((np.concatenate(vals), (np.concatenate(rows), np.concatenate(cols))), (len(j), len(j))), right)
    return out
fixed = ~apron | (away < 40) | (roads < 24)
land = surface(fixed, known)
for _ in range(3):                                          # where it would sink under the lake, hold it up and draw it again
    low = ~fixed & (oval < 1.04) & (land < kept - .5)
    if not low.any(): break
    known, fixed = np.where(low, kept, known), fixed | low
    land = surface(fixed, known)
gap = cv2.distanceTransform((apron & (away >= 40) & (roads >= 24)).astype(np.uint8), cv2.DIST_L2, 5) * C
land += (24 * np.abs(noise(480, 331, 2)) + 6 * noise(170, 332, 3)) * ss(0, 260, gap)     # moraines
land = np.where((away > 0) & (oval < 1.03), np.maximum(land, np.minimum(beach, LEVEL + 7)), land)
water = away < 0
new = np.where(apron, land, np.where(water & (made < LEVEL), np.maximum(made, bed), h))
new = np.where((away >= 0) & ~apron & (made < LEVEL) & (oval < 1.03), np.minimum(beach, LEVEL + 7), new)
h = new.astype(np.float32)
worn = (apron & (away > 60)).astype(np.float32); worn = np.minimum(blur(worn, 3), worn) * clear * ss(1.0, 1.10, oval)
weather(2700, 700, 3300, worn.astype(np.float32), 7, steps=12, cut=.03, spring=30_000, most=90_000, creep=.12, steepest=1.1)
h = np.where((away > 0) & (oval < 1.03) & (made < LEVEL + 40), np.maximum(h, LEVEL + .5), h)
# Where new ground meets old with a step, the step falls as scree.
def steps(g):
    out = np.zeros_like(g)
    for way in (0, 1):
        rise = np.abs(np.diff(g, axis=way, append=0)) / C
        out = np.maximum(out, rise - 1.5 * np.maximum(np.roll(rise, 2, way), np.roll(rise, -2, way)))
    return out
for _ in range(3):
    seam = ((steps(h) > .8) & (steps(h) > steps(made) + .4)).astype(np.uint8)
    loose = blur(cv2.dilate(seam, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (27, 27))).astype(np.float32), 3) * ss(16, 36, roads) * ss(450, 500, d)
    for _ in range(150):
        moved = np.zeros_like(h)
        for dz, dx, length in ((0, 1, 1.), (1, 0, 1.), (1, 1, 1.4142), (1, -1, 1.4142)):
            fall = h - np.roll(h, (-dz, -dx), (0, 1))
            fall = np.sign(fall) * np.maximum(np.abs(fall) - .75 * C * length, 0) * .11 * np.minimum(loose, np.roll(loose, (-dz, -dx), (0, 1)))
            moved += np.roll(fall, (dz, dx), (0, 1)) - fall
        h = h + moved
# The crag on the north shore ended in a spike once the bay beside it was land.
spike = ss(330, 120, np.hypot(X - 2410, Z + 690))
h = h * (1 - spike) + blur(h, 8) * spike
h = np.where((away > 0) & (oval < 1.03) & (made < LEVEL + 40), np.maximum(h, LEVEL + .5), h)
# One lake: a pond cut off from it fills up.
wet = ((h < LEVEL) & (oval < 1)).astype(np.uint8)
_, label, stats, _ = cv2.connectedComponentsWithStats(cv2.erode(wet, np.ones((5, 5))), connectivity=4)
lake = cv2.dilate((label == 1 + stats[1:, 4].argmax()).astype(np.uint8), np.ones((9, 9)))
h = np.where((wet > 0) & (lake == 0), LEVEL + 1.5, h).astype(np.float32)
shore = np.exp(-(away / 40) ** 2) * (oval < 1.03) * clear * ~crag
h = np.where(np.abs(away) < 110, h * (1 - shore) + blur(h, 1.2) * shore, h)

write_ground(targets[0], h)
masks[..., 1] = np.clip(streams * 255, 0, 255)
cv2.imwrite(str(targets[1]), masks, [cv2.IMWRITE_WEBP_QUALITY, 95])
wet = (made < LEVEL) & (oval < 1), (h < LEVEL) & (oval < 1)
print(f'lake {wet[0].sum() * C * C / 1e6:.2f} km2, now {wet[1].sum() * C * C / 1e6:.2f} km2; pad moved {np.abs(h - made)[d < 440].max():.2f} m, roads {np.abs(h - made)[roads < 15].max():.2f} m; summit {h.max():.0f} m')
