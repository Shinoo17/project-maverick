"""Builds the Alps Valley ground that the game loads.

    python3 scripts/alps/build.py            # writes public/alps/terrain.bin and the numbers in alps.json
    python3 scripts/alps/build.py --keep DIR # also saves the arrays for scripts/alps/look.py

It starts from the original map (example/alps-map-source/gen/data.bin) and reshapes only what is
listed below, so every other mountain stays as it was. Needs Python 3 with numpy, scipy and numba.
Change a number, run it, reload the game. About 40 seconds.

Coordinates are metres: +X, +Z on the map, heights above sea level. `s` is the valley's own km.
"""
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from scipy.ndimage import distance_transform_edt as distances, gaussian_filter, label, map_coordinates
from scipy.spatial import cKDTree

from scipy.interpolate import CubicSpline
from scipy.ndimage import gaussian_filter1d, maximum_filter1d

import codec
from erosion import carve, drain, fbm, higher, smoothstep, soften

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / 'example/alps-map-source'
JSON = ROOT / 'src/content/maps/alps.json'
HALF = 20480

# ---- What to change ---------------------------------------------------------------------------

LAKES = [
    # level: water, m. span: valley km with water. taper: km over which each end narrows.
    # width: half the usual width. sway: how far bays and headlands swing. deep: deepest bed.
    # near/far: the flanks are fully rebuilt up to `near` metres from the middle, untouched past `far`.
    # box: where this level applies (x0, z0, x1, z1); it may reach past the map edge.
    dict(name='south', level=560, span=(-9, 9.1), taper=(0, 1.9), width=500, sway=760, deep=85, near=3000, far=4700,
         box=(-61440, 8200, -4300, 16200), window=(-20480, 5120, -2560, 17920)),
    dict(name='dam', level=1050, span=(41.95, 50.3), taper=(0, 1.7), width=440, sway=470, deep=95, near=1500, far=2600,
         box=(-4300, -900, 4900, 5200), window=(-7680, -2560, 7680, 7680)),
    dict(name='north', level=640, span=(83.7, 130), taper=(1.8, 0), width=520, sway=760, deep=90, near=3000, far=4700,
         box=(5200, -61440, 61440, -5600), window=(2560, -20480, 20480, -3840)),
]
# The clearing for the plant of the strike route: level ground beside the stream of the north side valley.
SITE = dict(x=3090, z=-13700, along=(.23, -.97), half=(210, 150), rise=6, near=550, far=1500)
# The strike route follows these valleys: (branch, from, to), in km of the main valley for branch 0 and
# as a share of the length for the others (scripts read them from the original generator).
STRIKE = [(0, 0, 15.3), (2, .03, .97), (0, 47.5, 48.7), (3, .03, .97), (0, 78.5, 79.4), (9, .03, .74)]
# Ground past the map edge, seen but never reached: valley floors climb, so nothing opens onto a bare plain.
FAR = dict(cell=120, n=1024, bend=5200, climb=(1200, 12000), rise=900)

# -----------------------------------------------------------------------------------------------


def grid(x0, z0, x1, z1, cell=10):
    return np.arange(x0, x1 + 1, cell, dtype=np.float64), np.arange(z0, z1 + 1, cell, dtype=np.float64)


def part(x0, z0, x1, z1):
    c = lambda v: int(v // 10 + 2048)
    return np.s_[c(z0):c(z1) + 1, c(x0):c(x1) + 1]


def valley_lines():
    """The valley floors the original generator starts from: x, z, s, floor, flat, river, level, ice, gorge, branch."""
    with tempfile.TemporaryDirectory() as folder:
        for name in ('gen', 'gen_v1'):
            (Path(folder) / name).mkdir()
        shutil.copy(SOURCE / 'gen/route3.py', Path(folder) / 'gen')
        shutil.copy(SOURCE / 'gen_v1/route.bin', Path(folder) / 'gen_v1')
        subprocess.run([sys.executable, 'route3.py'], cwd=Path(folder) / 'gen', check=True, stdout=subprocess.DEVNULL)
        return np.fromfile(Path(folder) / 'gen/lines.bin', np.float32).reshape(-1, 10)


def along(points, xs, zs):
    """Distance in metres to a line of points, and which point is nearest."""
    miss = np.ones((len(zs), len(xs)), bool)
    which = np.zeros(miss.shape, np.int32)
    i, j = np.round((points[:, 0] - xs[0]) / 10).astype(int), np.round((points[:, 1] - zs[0]) / 10).astype(int)
    k = np.nonzero((i >= 0) & (j >= 0) & (i < len(xs)) & (j < len(zs)))[0]
    miss[j[k], i[k]] = False
    which[j[k], i[k]] = k
    d, at = distances(miss, return_indices=True)
    return (d * 10).astype(np.float32), which[at[0], at[1]]


def weather(h, w, water, xs, zs, seed, strength=(.012, .007), steps=(34, 7)):
    """Rivers and creep over the reshaped ground (w > 0), first on a 20 m grid and then on 10 m."""
    for cell, k0, times in ((20, strength[0], steps[0]), (10, strength[1], steps[1])):
        q = cell // 10
        b, ww, x, z = h[::q, ::q].copy(), w[::q, ::q], xs[::q], zs[::q]
        start = b.copy()
        k = (k0 * np.exp(1.1 * fbm(x, z, 1800, 3, seed)) * ww).astype(np.float32)
        k[ww < .01] = 0
        # The limit on slopes fades out with the weight, or the untouched ground would end in a cliff.
        steep = (.86 + .5 * fbm(x, z, 900, 3, seed + 9) + 4 * (1 - smoothstep(0, .6, ww))).astype(np.float32)
        area, creep = np.full(b.shape, cell * cell, np.float32), (.17 * ww).astype(np.float32)
        for n in range(times):
            order, to, total = drain(b, b < water, area, cell, seed + n)
            carve(b, order, to, total, k, steep, cell)
            soften(b, creep, 1)
        if q == 1:
            return b, total.reshape(b.shape), to.reshape(b.shape)
        d, up = b - start, np.zeros(h.shape, np.float32)
        up[::2, ::2] = d
        up[1::2, ::2] = (d[:-1] + d[1:]) / 2
        up[:, 1::2] = (up[:, :-1:2] + up[:, 2::2]) / 2
        h = h + up


def deltas(h, total, to, level, xs, zs, keep):
    """Streams that reach a lake build a fan of gravel into it."""
    wet = h < level
    mouth = np.nonzero((~wet & wet.ravel()[to] & (total > 4.5e5) & (keep > .6)).ravel())[0]
    mouth = mouth[np.argsort(-total.ravel()[mouth])]
    used = []
    for i in mouth:
        z, x = divmod(int(i), h.shape[1])
        if any((x - a) ** 2 + (z - b) ** 2 < 70 ** 2 for a, b in used):
            continue
        used.append((x, z))
        size = float(np.clip((total[z, x] / 1.6e6) ** .36, .5, 1.6))
        top, reach = 12 + 15 * size, 330 * size
        r = int(reach * 2.4 / 10)
        # The tip of the fan sits a little up the stream, so that it spreads out from the mouth.
        gz, gx = np.mgrid[max(0, z - r):min(h.shape[0], z + r + 1), max(0, x - r):min(h.shape[1], x + r + 1)]
        s = np.s_[gz[0, 0]:gz[-1, 0] + 1, gx[0, 0]:gx[0, -1] + 1]
        d = np.hypot(gx - x, gz - z) * 10.
        d = d * (1 + .9 * fbm(xs[s[1]], zs[s[0]], 520, 4, 700 + x % 97)) + 60
        cone = level + top * (1 - d / reach)
        cone = np.where(cone < level, level + (cone - level) * 5, cone)
        h[s] = np.maximum(h[s], h[s] + (higher(h[s], cone, 5) - h[s]) * keep[s])
    return len(used)


def reshape_lake(h, lines, lake, dam, wide):
    window = part(*lake['window'])
    xs, zs = grid(*lake['window'])
    old, level = h[window].copy(), lake['level']
    main = lines[lines[:, 9] == 0]
    s0, s1 = lake['span']
    d, near = along(main[(main[:, 2] / 1000 > s0 - 2.5) & (main[:, 2] / 1000 < s1 + 2.5)], xs, zs)
    s = main[(main[:, 2] / 1000 > s0 - 2.5) & (main[:, 2] / 1000 < s1 + 2.5)][near, 2] / 1000
    t0, t1 = lake['taper']
    ends = np.ones_like(d)
    if t0: ends *= smoothstep(s0, s0 + t0, s)
    if t1: ends *= 1 - smoothstep(s1 - t1, s1, s)
    ragged = 500 * fbm(xs, zs, 2600, 2, 5)
    w = 1 - smoothstep(lake['near'], lake['far'], d + ragged)
    if t0: w *= smoothstep(s0 - 1.6, s0 + .2, s)
    if t1: w *= 1 - smoothstep(s1 - .2, s1 + 1.6, s)
    X, Z = np.meshgrid(xs, zs)
    if lake['name'] == 'dam':
        w *= smoothstep(450, 1100, np.hypot(X - dam[0], Z - dam[1])) * smoothstep(s0 + .1, s0 + 1, s)
    w = w.astype(np.float32)

    # The water line: a half width that swings between headlands and bays, on each bank by itself.
    seed = 11 + level
    half = (lake['width'] + lake['sway'] * fbm(xs, zs, 2300, 3, seed) + .4 * lake['sway'] * fbm(xs, zs, 700, 4, seed + 6)) * ends - 130 * (1 - ends)
    half = np.clip(half, -200, lake['width'] * 1.95)
    out = d - half
    # Some shores are meadows, others drop straight into the water.
    gentle = smoothstep(-.16, .22, fbm(xs, zs, 1700, 3, seed + 12))
    rise = np.maximum(out, 0)
    foot = level + np.minimum((.10 - .075 * gentle) * rise + rise ** 2 / (2 * (850 + 1000 * gentle)), 480)
    bed = level - lake['deep'] * (1 - np.exp(np.minimum(out, 0) / 190))
    low = np.where(out < 0, bed, foot)
    # The old flanks without their creases, let go gradually towards the old flat belt.
    flank = gaussian_filter(old, 22) - 260 * (1 - smoothstep(half + 60, half + 1150, d))
    v = np.where(out < 0, low, higher(flank, low, 110))
    v = low + (v - low) * smoothstep(0, 260, out)
    up = smoothstep(15, 520, v - level)
    v += up * (250 * (fbm(xs, zs, 1500, 5, seed + 20, True) - .45) + 70 * fbm(xs, zs, 520, 4, seed + 30))
    b = (old * (1 - w) + v * w).astype(np.float32)
    del v, up, flank, low, bed, foot, rise, gentle, ragged

    b, total, to = weather(b, w, level, xs, zs, seed)
    fans = deltas(b, total, to, level, xs, zs, w)
    soften(b, .3 * w, 2)
    # Only one body of water: hollows elsewhere in the box are filled to just above it.
    if lake['name'] == 'dam':
        side = (X - dam[0]) * dam[2] + (Z - dam[1]) * dam[3]
        across = -(X - dam[0]) * dam[3] + (Z - dam[1]) * dam[2]
        behind = side + across ** 2 / 600 > 0
    else:
        behind = np.ones_like(wide[window], bool)
    x0, z0, x1, z1 = lake['box']
    inside = (X >= x0) & (X <= x1) & (Z >= z0) & (Z <= z1) & behind
    bodies, _ = label((b < level) & inside)
    keep = np.bincount(bodies.ravel())
    keep[0] = 0
    lakebed = bodies == keep.argmax()
    # The old map stored this lake as a flat sheet at its level: near the dam, give it a bed too.
    sheet = inside & (np.abs(old - level) < .3) & (w < .5)
    if sheet.any():
        depth = np.minimum(distances(sheet) * 10 * .28, 55)
        b[sheet] = np.minimum(b[sheet], level - .3 - depth[sheet])
        lakebed |= sheet
    dry = inside & ~lakebed
    b[dry] = np.maximum(b[dry], level + .75)
    h[window] = b
    wide[window] |= lakebed
    print(f"  {lake['name']}: {lakebed.sum() * 1e-4:.1f} km2 of water, {fans} fans, deepest {level - b[lakebed].min():.0f} m")
    return window, w


def clear_site(h, lines, site):
    x, z = site['x'], site['z']
    box = [round(v / 40) * 40 for v in (x - 2600, z - 2600, x + 2600, z + 2600)]
    window = part(*box)
    xs, zs = grid(*box)
    X, Z = np.meshgrid(xs, zs)
    ax, az = np.array(site['along']) / np.hypot(*site['along'])
    a, b = (X - x) * ax + (Z - z) * az, -(X - x) * az + (Z - z) * ax
    # Metres outside a rounded rectangle, with an uneven edge.
    pad = np.hypot(np.maximum(np.abs(a) - site['half'][0] + 80, 0), np.maximum(np.abs(b) - site['half'][1] + 80, 0)) - 80
    pad = pad + 55 * fbm(xs, zs, 380, 3, 902) * smoothstep(0, 90, pad)
    # The valley goes on up and down from the clearing, along its stream.
    stream = lines[(lines[:, 5] > 0) & (np.hypot(lines[:, 0] - x, lines[:, 1] - z) < 4500)]
    away, near = along(stream, xs, zs)
    out = np.minimum(pad, away - 45 + 60 * fbm(xs, zs, 600, 3, 905))
    base = gaussian_filter(stream[near, 3], 6)
    base = base + (site['y'] - base) * (1 - smoothstep(0, 260, pad))
    old = h[window].copy()
    w = (1 - smoothstep(site['near'], site['far'], pad)).astype(np.float32)
    rise = np.maximum(out, 0)
    foot = base + .04 * rise + np.minimum(rise ** 2 / (2 * 480), 400)
    v = higher(gaussian_filter(old, 14) - 160 * (1 - smoothstep(0, 520, out)), foot, 60)
    v = foot + (v - foot) * smoothstep(0, 240, out)
    v += smoothstep(25, 420, v - base) * (190 * (fbm(xs, zs, 1100, 5, 910, True) - .45) + 45 * fbm(xs, zs, 420, 4, 920))
    b_ = (old * (1 - w) + v * w).astype(np.float32)
    b_, _, _ = weather(b_, w * smoothstep(20, 160, pad).astype(np.float32), -1e9, xs, zs, 930, steps=(22, 5))
    # Rock and gravel keep off the pad itself.
    flat = (1 - smoothstep(0, 110, pad)).astype(np.float32)
    h[window] = b_ * (1 - flat) + site['y'] * flat
    return window, w


def far_ring(h, lakes):
    """Mountains outside the map on a coarse grid. They start as a bent mirror image, so they join up at the edge."""
    cell, n = FAR['cell'], FAR['n']
    half = cell * n / 2
    xs = np.arange(n) * cell - half
    X, Z = np.meshgrid(xs, xs)
    out = np.maximum(np.abs(X), np.abs(Z)) - HALF
    bend = FAR['bend'] * smoothstep(1500, 14000, out)
    x = X + bend * 1.6 * fbm(xs, xs, 21000, 2, 41)
    z = Z + bend * 1.6 * fbm(xs, xs, 21000, 2, 43)
    fold = lambda v: HALF - np.abs((v + HALF) % (4 * HALF) - 2 * HALF)
    smooth = gaussian_filter(h[:-1, :-1], 4)
    b = map_coordinates(smooth, [(fold(z) + HALF) / 10, (fold(x) + HALF) / 10], order=1, mode='nearest').astype(np.float32)
    del smooth
    c0, c1 = FAR['climb']
    floor = 420 + FAR['rise'] * smoothstep(c0, c1, out)
    b = np.where(out > 0, higher(b, floor, 260), b)
    grow = smoothstep(1500, 9000, out)
    b += grow * (1500 * (fbm(xs, xs, 6200, 5, 51, True) - .40) + 260 * fbm(xs, xs, 2400, 4, 61))
    # The north lake leaves through a corner. Its mirror images along both sides are closed off.
    corner = (X < HALF) ^ (Z > -HALF)
    b = np.where((X > 0) & (Z < 0) & corner & (out > 0), higher(b, 640 + np.clip(.35 * (out - 200), 0, 950), 40), b)
    b = b.astype(np.float32)
    k = (.007 * np.exp(1.0 * fbm(xs, xs, 9000, 3, 71)) * smoothstep(900, 3000, out)).astype(np.float32)
    steep = (.92 + .4 * fbm(xs, xs, 4000, 3, 81)).astype(np.float32)
    area = np.full(b.shape, cell * cell, np.float32)
    for i in range(20):
        order, to, total = drain(b, out < 0, area, cell, 90 + i)
        carve(b, order, to, total, k, steep, cell)
        soften(b, (.10 * smoothstep(900, 3000, out)).astype(np.float32), 1)
    # Only the lakes that cross the edge carry on, and they end within sight.
    for lake in lakes:
        x0, z0, x1, z1 = lake['box']
        inside = (X >= x0) & (X <= x1) & (Z >= z0) & (Z <= z1) & (out > -cell)
        bodies, _ = label((b < lake['level']) & inside)
        touching = np.unique(bodies[(out < cell * 2) & (bodies > 0)])
        stray = inside & ~np.isin(bodies, touching)
        b[stray] = np.maximum(b[stray], lake['level'] + 3)
        print(f"  {lake['name']}: water reaches {max(0, (out[np.isin(bodies, touching) & (bodies > 0)]).max(initial=0)) / 1000:.1f} km past the edge")
    b[out < -2 * cell] = 400
    return np.clip(b, 400, 4600)


def water_distance(h, lines, wet, dam, changed):
    """Signed metres to the nearest water, positive inside it. Rivers are cut into the ground on the way."""
    n = 4096
    sdf = (np.clip(distances(wet[:n, :n]) * 10, 0, 200) - np.clip(distances(~wet[:n, :n]) * 10, 0, 400)).astype(np.float32)
    rivers = lines[lines[:, 5] > 0]
    miss = np.ones((n, n), bool)
    i = np.round(rivers[:, :2] / 10 + 2048).astype(int)
    k = ((i >= 0) & (i < n)).all(1)
    miss[i[k, 1], i[k, 0]] = False
    close = np.argwhere(distances(miss) < 14)
    d, at = cKDTree(rivers[:, :2]).query(close[:, ::-1] * 10. - HALF)
    v = rivers[at, 5] * (1 + .2 * np.sin(at / 17.)) - np.maximum(0, 9 - rivers[at, 5]) * 3.2 - d
    bed = rivers[at, 3]
    dry = sdf[close[:, 0], close[:, 1]] < 0
    r, c = close[dry].T
    v, bed = v[dry], bed[dry]
    sdf[r, c] = np.maximum(sdf[r, c], v)
    # The channel only needs cutting where the ground was rebuilt; elsewhere the original already has it.
    new = changed[r, c] > 0
    r, c, v, bed = r[new], c[new], v[new], bed[new]
    ground = h[r, c]
    t = smoothstep(-45, -5, v)
    cut = ground + (np.minimum(ground, bed + np.clip(-v * .16, 0, 30)) - ground) * t
    h[r, c] = np.where(v > -4, np.minimum(ground, bed), cut)
    return sdf


def ground(h, x, z):
    return map_coordinates(h, [(np.asarray(z) + HALF) / 10, (np.asarray(x) + HALF) / 10], order=1, mode='nearest')


def strike_route(h, lines):
    """Way points down the middle of the STRIKE valleys, and how much room they leave."""
    legs = []
    for branch, a, b in STRIKE:
        leg = lines[lines[:, 9] == branch]
        t = leg[:, 2] / 1000 if branch == 0 else np.linspace(0, 1, len(leg))
        legs.append(leg[(t >= a) & (t <= b), :2])
    p = np.concatenate(legs).astype(float)
    step = np.r_[0, np.cumsum(np.maximum(1e-6, np.hypot(*np.diff(p, axis=0).T)))]
    s = np.arange(0, step[-1], 10.)
    x, z = (gaussian_filter1d(np.interp(s, step, p[:, i]), 34) for i in (0, 1))
    # The last leg passes over the plant.
    n = round(s[-1] / 1700)
    points = np.round(np.c_[np.interp(np.linspace(0, s[-1], n + 1), s, x), np.interp(np.linspace(0, s[-1], n + 1), s, z)])
    points[np.argmin(np.hypot(points[:, 0] - SITE['x'], points[:, 1] - SITE['z']))] = SITE['x'], SITE['z']
    for _ in range(200):
        t = np.r_[0, np.cumsum(np.hypot(*np.diff(points, axis=0).T))]
        u = np.linspace(0, t[-1], 6000)
        cx, cz = (CubicSpline(t, points[:, i], bc_type='natural') for i in (0, 1))
        turn = np.abs(cx(u, 1) * cz(u, 2) - cz(u, 1) * cx(u, 2)) / np.hypot(cx(u, 1), cz(u, 1)) ** 3
        worst = int(turn.argmax())
        if 1 / turn[worst] > 1500:
            break
        i = int(np.clip(np.argmin(np.abs(t - u[worst])), 1, len(points) - 2))
        if tuple(points[i]) == (SITE['x'], SITE['z']):
            i -= 1
        points[i] += .15 * ((points[i - 1] + points[i + 1]) / 2 - points[i])
    points = np.round(points)
    px, pz = cx(u), cz(u)
    dx, dz = cx(u, 1), cz(u, 1)
    size = np.hypot(dx, dz)
    high = np.max([ground(h, px - dz / size * k, pz + dx / size * k) for k in (-40, 0, 40)], 0)
    # Height of a smooth path 110 m over the ground, as in the original exporter.
    cell = u[1]
    path = gaussian_filter1d(maximum_filter1d(high, int(400 / cell)), 370 / cell)
    room = []
    for i in range(0, len(u), 20):
        total = 0
        for sign in (-1, 1):
            k = np.arange(0, 2000, 20)
            blocked = ground(h, px[i] - dz[i] / size[i] * k * sign, pz[i] + dx[i] / size[i] * k * sign) > path[i] + 110
            total += k[blocked.argmax()] if blocked.any() else 2000
        room.append(total)
    print(f'strike route: {t[-1] / 1000:.1f} km, {len(points)} way points, tightest turn {1 / turn.max():.0f} m, '
          f'width at 110 m: {np.percentile(room, 2):.0f} m at the narrowest, usually {np.median(room):.0f} m')
    return points.astype(int).tolist()


def main():
    meta = json.loads((SOURCE / 'gen/meta.json').read_text())
    data = codec.read(SOURCE / 'gen/data.bin', meta['tiles'])
    h, mask, lines = data['h'], data['mask'], valley_lines()
    del data['base']
    gate = next(g for g in meta['gates'] if g['n'] == 'dam')
    dam = (gate['x'], gate['z'], gate['dx'], gate['dz'])
    changed, wet = np.zeros(h.shape, np.float32), np.zeros(h.shape, bool)
    print('lakes')
    for lake in LAKES:
        window, w = reshape_lake(h, lines, lake, dam, wet)
        changed[window] = np.maximum(changed[window], w)
    stream = lines[lines[:, 5] > 0]
    to_site = np.hypot(stream[:, 0] - SITE['x'], stream[:, 1] - SITE['z'])
    nearest = stream[np.argmin(to_site)]
    SITE['y'] = round(float(nearest[3]) + SITE['rise'], 1)
    # The stream climbs 7 m in 100: level it beside the clearing, and make up for that further on.
    branch = lines[:, 9] == nearest[9]
    step = np.hypot(lines[:, 0] - nearest[0], lines[:, 1] - nearest[1])
    lines[branch, 3] += ((nearest[3] - lines[:, 3]) * (1 - smoothstep(260, 1200, step)))[branch]
    window, w = clear_site(h, lines, SITE)
    changed[window] = np.maximum(changed[window], w)
    print(f"clearing at {SITE['x']}, {SITE['z']}: {SITE['y']} m, stream {np.hypot(nearest[0] - SITE['x'], nearest[1] - SITE['z']):.0f} m away")

    sdf = water_distance(h, lines, wet, dam, changed)
    # Fine tiles: the original ones, and all of the rebuilt lake shores.
    fine = {tuple(map(int, t)) for t in data['tiles']}
    shores = np.argwhere(((sdf > -500) & (changed[:-1, :-1] > .3))[32::64, 32::64])
    fine |= {(int(x), int(z)) for z, x in shores}
    tiles = np.array(sorted(fine, key=lambda t: (t[1], t[0])), np.uint8)
    edge = np.pad(sdf, ((0, 1), (0, 1)), mode='edge')
    shore = np.stack([np.clip(edge[z * 64:z * 64 + 65, x * 64:x * 64 + 65] * 2 + 170, 0, 255).round() for x, z in tiles.astype(int)]).astype(np.uint8)
    old = {tuple(map(int, t)): k for k, t in enumerate(data['tiles'])}
    mask[..., 0] = np.clip(sdf[::4, ::4] + 160, 0, 255).round()
    route = strike_route(h, lines)
    print('far ring')
    ring = far_ring(h, LAKES)

    raw = codec.terrain_bytes(h, mask, tiles, shore) + codec.ring_bytes(ring)
    packed = codec.pack(raw)
    (ROOT / 'public/alps').mkdir(exist_ok=True)
    (ROOT / 'public/alps/terrain.bin').write_bytes(packed)
    game = json.loads(JSON.read_text())
    game['tiles'] = len(tiles)
    game['lakes'] = [dict(level=k['level'], box=list(k['box'])) for k in LAKES]
    game['strike'] = route
    # A waterfall whose cliff is gone would hang in the air.
    game['falls'] = [f for f in game['falls'] if (ground(h, *np.array(f).T[[0, 2]]) > np.array(f)[:, 1] - 25).all()]
    game['site'] = dict(x=SITE['x'], z=SITE['z'], y=SITE['y'], dx=SITE['along'][0], dz=SITE['along'][1], length=2 * SITE['half'][0], width=2 * SITE['half'][1])
    save(game)
    print(f'{len(tiles)} tiles, {len(packed) / 1e6:.2f} MB')
    if '--keep' in sys.argv:
        folder = Path(sys.argv[sys.argv.index('--keep') + 1])
        np.save(folder / 'h1.npy', h.astype(np.float32))
        np.save(folder / 'ring.npy', ring)
        np.save(folder / 'sdf.npy', sdf)


def save(game):
    """alps.json with one short row for each point."""
    rows = lambda v: json.dumps(v)
    lines = []
    for key, value in game.items():
        if isinstance(value, list) and value and not isinstance(value[0], (int, float)):
            lines.append(f'  "{key}": [\n' + ',\n'.join('    ' + rows(v) for v in value) + '\n  ]')
        else:
            lines.append(f'  "{key}": {rows(value)}')
    JSON.write_text('{\n' + ',\n'.join(lines) + '\n}\n')


if __name__ == '__main__':
    main()
