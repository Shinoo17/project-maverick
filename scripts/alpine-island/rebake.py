"""
Bakes masks.webp again after the ground was edited by hand: the way to improve the island the game
has, because terrain.cpp grows other mountains on another computer.

  python3 scripts/alpine-island/rebake.py [height.png] [masks.webp to write]

height.png: 2048 x 2048, 16-bit grey, metres = value / 16 - 128, one sample every 12 m, north (-Z) at
the top. Any program that keeps 16 bits can edit it (Blender, Gaea, Krita, numpy). Without arguments
it reads and writes public/alpine-island/.

R, how much sky a place sees, is worked out from the ground with the formula of post.py. B, the forest,
starts from post.py's too, but asks how steep the flanks 48 m around are: the slope at the point itself
is nought on any crest, and that drew lines of trees along bare ridges. Below about 700 m the wood goes
over the ridges and down both sides; higher up a crest that stands out is bare. G, the streams, is kept: it
comes from the erosion itself. Roads and buildings stay where content/maps/islandLayout.ts has them, so keep
the ground under them.
"""
import sys
from pathlib import Path
import cv2
import numpy as np
from ground import C, N, X, Z, blur, coast_hills, noise, public, slope_hills, ss

source = Path(sys.argv[1]) if len(sys.argv) > 1 else public / 'height.png'
target = Path(sys.argv[2]) if len(sys.argv) > 2 else public / 'masks.webp'

picture = cv2.imread(str(source), cv2.IMREAD_UNCHANGED)
if picture is None or picture.shape != (N, N) or picture.dtype != np.uint16:
    sys.exit(f'{source}: must be {N} x {N}, 16-bit grey')
h = picture.astype(np.float32) / 16 - 128
old = cv2.imread(str(public / 'masks.webp'), cv2.IMREAD_COLOR)  # BGR: forest, streams, sky
roads = cv2.imread(str(public / 'roads.png'), cv2.IMREAD_GRAYSCALE).astype(np.float32) / 2

# Sky seen: the steepest rise in 24 directions.
low = np.maximum(cv2.resize(h, (1024, 1024), interpolation=cv2.INTER_AREA), 0)
seen, directions = np.zeros_like(low), 24
for k in range(directions):
    a, rise = 2 * np.pi * k / directions, np.zeros_like(low)
    for r in (1, 2, 3, 4, 6, 8, 11, 15, 20, 27, 36, 48, 64):
        moved = cv2.warpAffine(low, np.float32([[1, 0, np.cos(a) * r], [0, 1, np.sin(a) * r]]), (1024, 1024), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REPLICATE)
        rise = np.maximum(rise, (moved - low) / (r * 24))
    seen += 1 - rise / np.sqrt(1 + rise * rise)
sky = cv2.resize(seen / directions, (N, N), interpolation=cv2.INTER_CUBIC)

# Forest: below the tree line, not too steep, away from the shore, the base, the dish, roads and the lake.
RX, RZ, RA, DX, DZ, DR, LEVEL = 2300, 5250, -.14, -2100, 2650, 450., 330.
c, s = np.cos(RA), np.sin(RA)
U, V = (X - RX) * c + (Z - RZ) * s, -(X - RX) * s + (Z - RZ) * c
base = np.hypot(np.maximum(np.abs(U) - 2050, 0), np.maximum(np.abs(V + 430) - 660, 0))
base = np.where(base > 0, np.maximum(base + 110 * noise(600, 41, 3) * ss(0, 250, base), 0), 0)
wet = ((h < LEVEL) & (np.hypot((X - 2850) / 2750, (Z - 350) / 1500) < 1.01)).astype(np.uint8)
_, label, stats, _ = cv2.connectedComponentsWithStats(wet, connectivity=4)
lake = cv2.dilate((label == 1 + stats[1:, 4].argmax()).astype(np.uint8), np.ones((5, 5)))
gy, gx = np.gradient(h, C)
around = np.stack([np.roll(h, (z, x), (0, 1)) - h for x, z in ((4, 0), (3, 3), (0, 4), (-3, 3), (-4, 0), (-3, -3), (0, -4), (3, -3))])
flanks = np.sqrt(2 * np.square(around).mean(0)) / 48   # as steep as an even slope that rises as much
stands = -around.mean(0) / 48                          # above 0 on a crest, below 0 in a gully
slope, high = np.maximum(np.hypot(gx, gy), flanks), ss(550, 950, h)
n1, n2 = noise(1500, 21, 5), noise(350, 22, 3)
# On the low hills round the airfield the wood asks for the slope of the whole hill, or crests and valley floors
# show as bare stripes; and it stops at a distance from the beach, not at a height.
hills, inland = np.maximum(coast_hills(h), slope_hills(h)), cv2.distanceTransform((h > 1.5).astype(np.uint8), cv2.DIST_L2, 5) * C
wooded = ss(.12, .4, slope) * (1 - hills) + ss(.09, .31, blur(slope, 22)) * hills
shore = ss(22, 60, h) * (1 - hills) + ss(70, 150, inland + 45 * n2) * ss(3, 9, h) * hills
forest = ss(1500, 1180, h + 130 * n1) * shore * ss(1.18 - .13 * high, .80 - .08 * high, slope) * (1 - high * ss(.10, .28, stands)) * ss(-.55, .05, n1 + .45 * n2 + wooded * 1.5 - .35)
forest *= ss(60, 300, base) * ss(DR + 30, DR + 110, np.hypot(X - DX, Z - DZ)) * ss(14, 30, roads) * cv2.erode(1 - lake.astype(np.float32), np.ones((5, 5)))

forest *= ss(.70, 1.10, np.hypot((X - 3420) / 800, (Z - 1704) / 360) + .16 * n2)  # the village's pasture

baked = np.dstack([np.clip(forest, 0, 1) * 255, old[..., 1], np.clip(sky, 0, 1) * 255]).astype(np.uint8)
for name, i in (('sky', 2), ('forest', 0)):
    print(f'{name}: mean change {np.abs(baked[..., i].astype(int) - old[..., i]).mean():.2f} of 255')
cv2.imwrite(str(target), baked, [cv2.IMWRITE_WEBP_QUALITY, 88])
flat = np.hypot(X - DX, Z - DZ) < DR - 30
print(f'summit {h.max():.0f} m; dish pad {h[flat].min():.1f} to {h[flat].max():.1f} m (640); base {h[base == 0].min():.1f} to {h[base == 0].max():.1f} m (58)')
