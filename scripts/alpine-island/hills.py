"""
Gives the low hills of Alpine Island a natural shape: those along the coast on the airfield's side, and
those on the slope between the lake and the airfield. About 30 seconds. The third step, after
reshape.py; see README.md.

  python3 scripts/alpine-island/hills.py height.png masks.webp [height.png and masks.webp to write]

terrain.cpp cut them into a comb: gullies side by side, 300 m apart, along the grid, with steps on the
valley floors. Hills this low are covered in soil, and soil creeps: their crests are round and broad,
their valleys few and branching, and the foot runs out gently. So only the broad shape is kept, with
uneven summits and saddles, and then streams and creeping soil work on it together until they balance.
The coast, the lake's shore, the roads, the base and the mountains stay, and nothing rises into the
approaches to the runway (tests/landingApproach.test.ts).
"""
import sys
import cv2
import numpy as np
from ground import C, HALF, X, Z, blur, coast_hills, noise, public, rain, read_ground, read_roads, slope_hills, ss, stream_mask, write_ground

if len(sys.argv) < 3: sys.exit(__doc__)
sources, targets = sys.argv[1:3], sys.argv[3:5] if len(sys.argv) > 4 else [public / 'height.png', public / 'masks.webp']
before, masks, roads = read_ground(sources[0]), cv2.imread(sources[1]), read_roads()

# Streams' bite, the ground a stream needs (m2, thirds of a metre), creep, how uneven the summits are, and the rise a round.
# More creep or a larger stream ground: softer, broader hills. Less: more and sharper gullies.
CUT, SPRING, CREEP, SWELL, RISE = .08, 380, .45, .27, .4

RX, RZ, RA = 2300, 5250, -.14
c, s = np.cos(RA), np.sin(RA)
U, V = (X - RX) * c + (Z - RZ) * s, -(X - RX) * s + (Z - RZ) * c
base = np.hypot(np.maximum(np.abs(U) - 2050, 0), np.maximum(np.abs(V + 430) - 660, 0))
inland = cv2.distanceTransform((before > 1.5).astype(np.uint8), cv2.DIST_L2, 5) * C
plain = 58 * ss(900, 0, base)                                                # round the base the ground stays level
# Under both approaches the hills stay as low as they were: a wide saddle in line with the runway, the ridge 2 km out behind it.
out = np.abs(U) - 1600
open_way = np.interp(out, (0, 900, 1450, 1900, 2300, 3000), (54, 58, 78, 200, 290, 400)) + .55 * np.maximum(np.abs(V) - 260, 0)
bend_x, bend_z = 230 * noise(1700, 601, 2), 230 * noise(1700, 602, 2)            # no ridge runs straight
def bent(a): return cv2.remap(a, ((X + bend_x + HALF) / C).astype(np.float32), ((Z + bend_z + HALF) / C).astype(np.float32), cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
swell = SWELL * bent(noise(1900, 603, 2))

def balance(h, free, shape, lift, rounds, wide, most, spring, creep, seed):
    """The land rises, streams and creeping soil wear it down, and in the end the two are equal. How fast it
    rises is set place by place so that the hills are as high as `shape`, averaged over some 400 m."""
    want, hold, limit = blur(shape, wide), np.full(h.shape, .70), 2.2 * lift
    for step in range(rounds):
        worn, area = rain((h + lift * free).astype(np.float64), free.astype(np.float64), hold, steps=1, cut=CUT, spring=spring, most=most, creep=0., seed=seed + step)
        h = worn.astype(np.float32)
        h += (blur(h, creep) - h) * free
        lift = np.minimum(lift * np.clip(want / np.maximum(blur(np.maximum(h, 0), wide), .5), .5, 2) ** .12, limit)
    return h, area, lift

def broad_shape(made, uneven):
    """As high as before, without the comb, and with summits and saddles of its own."""
    land = (made > 0).astype(np.float32)
    broad = blur(np.maximum(made, 0), 24) / np.maximum(blur(land, 24), .05)
    shape = np.minimum(plain + (bent(broad) - plain) * np.clip(1 + uneven * swell, .5, 1.5), 3 + .42 * inland)
    return np.where(out > 0, np.minimum(shape, open_way), shape).astype(np.float32)

def soften(made, zone, shape, x, z, across, down, most, streams, rise=RISE, rounds=250):
    """New hills where `zone` is, as high as `shape`, worked out in the window from (x, z), `across` by `down`
    samples (threes). `most`: no stream cuts as if more than this drained to it. Without `rise` the ground
    starts at `shape` and streams only cut back into it, for `rounds`."""
    free = ss(0, .2, zone) * ss(40, 420, base) * ss(14, 110, roads) * ss(0, 70, inland)
    j, i = int((z + HALF) / C), int((x + HALF) / C)
    at = np.s_[j:j + down, i:i + across]
    g, f, to, under = made[at], free[at], shape[at], plain[at].astype(np.float32)
    # First on a grid three times as coarse, heights by three as well, where a stream finds its way far inland.
    def coarse(a): return cv2.resize(a, (across // 3, down // 3), interpolation=cv2.INTER_AREA)
    def fine(a): return blur(cv2.resize(a * 3, (across, down), interpolation=cv2.INTER_CUBIC), 2)
    start = coarse(g + ((under + .3 * np.maximum(to - under, 0) if rise else to) + 10 * noise(300, 605, 3)[at] - g) * f)
    lift = np.maximum(to - under, 0) * np.clip(1 + .6 * noise(800, 606, 3)[at], .2, 2.2)      # uneven, so no two valleys are alike
    lift = coarse(lift) * rise / lift[f > .5].mean()
    rough, _, lift = balance(np.where(coarse(g) > 0, np.maximum(start, .5), coarse(g)) / 3, coarse(f), coarse(to) / 3, lift, rounds, 12, most, SPRING, CREEP, 100)
    g, area, _ = balance(g + (fine(rough) - g) * f, f, to, fine(lift), 6, 36, most, SPRING * 9, CREEP * 3, 900)
    g = made[at] + (g - made[at]) * zone[at]                                 # only here, or 250 rounds would cut the mountains' feet off
    h = made.copy(); h[at] = np.where(made[at] > 1.5, np.maximum(g, 1.5), made[at])
    streams[at] += (stream_mask(area) - streams[at]) * f
    change, inner = np.abs(h - made), free * zone > .9
    print(f'{(free * zone > .5).sum() * C * C / 1e6:.0f} km2 of hills, {made[inner].mean():.0f} m high on average, now {h[inner].mean():.0f} m; moved {change[inner].mean():.0f} m on average; '
          f'roads {change[roads < 14].max():.2f} m, base {change[base < 40].max():.2f} m, coast {change[made < 1.5].max():.2f} m')
    return h

flow = masks[..., 1].astype(np.float32) / 255
h = soften(before, coast_hills(before), broad_shape(before, 1), -6300, 3000, 1350, 600, 1e7, flow)
# The slope from the lake's shelf down to the airfield: a shelf's edge, uneven, that streams cut back into.
zone, wide = slope_hills(h), blur(h, 26)
edge = 300 * noise(1700, 613, 2) - 120                                       # how far out or in the edge is
wide = cv2.remap(wide, ((X + .5 * bend_x + HALF) / C).astype(np.float32), ((Z + edge + HALF) / C).astype(np.float32), cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
wide = plain + (wide - plain) * (1 + .8 * swell)
on_road = (roads < 6).astype(np.float32)                                     # the roads stay, so the hills beside them are as high as they are
by_road = blur(h * on_road, 14) / np.maximum(blur(on_road, 14), 1e-4)
wide += (by_road - wide) * ss(450, 60, cv2.distanceTransform(1 - on_road.astype(np.uint8), cv2.DIST_L2, 5) * C)
wide = np.where(out > 0, np.minimum(wide, open_way), wide)
h = soften(h, zone, (h + (wide - h) * ss(0, .5, zone)).astype(np.float32), -3600, 1500, 840, 330, 1e6, flow, rise=0, rounds=40)

write_ground(targets[0], h)
masks[..., 1] = np.clip(flow * 255, 0, 255)
cv2.imwrite(str(targets[1]), masks, [cv2.IMWRITE_WEBP_QUALITY, 95])
