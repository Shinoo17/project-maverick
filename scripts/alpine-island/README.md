# Alpine Island's generator

The scripts that made the island in `public/alpine-island/`. `terrain.cpp`, `post.py`, `tex.py`, `shade.py`
and `meta.json` are the map author's own files, unchanged.

| File | What it does |
| --- | --- |
| `terrain.cpp` | Grows the mountains: uplift along the ranges in its tables P, Q and R, then river erosion on 512², 1024² and 2048² grids |
| `post.py` | Cleans it up, carves glacial troughs and rock facets, lays the lake, the airfield, the dish pad, the coast and the roads; bakes the masks |
| `tex.py` | The tiling `rock.webp`, `ground.webp` and `water.webp` |
| `build.sh` | Runs all of them into `artifacts/alpine-island/`, about two minutes. The game's files stay as they are |
| `mountains.py` | Step 1 from the author's `height.png`: takes off the bowls that `post.py` stamped on the mountains (knobs, pits, walls), lays crags on the steep ground and lets simulated rain and rockfall shape them |
| `reshape.py` | Step 2: a natural hill under the dish, and the lake's shore (the list `SHORE`) |
| `hills.py` | Step 3: the low hills along the coast on the airfield's side, and the slope between the lake and the airfield, shaped by streams and creeping soil |
| `ground.py` | What the steps share: the grid, noise, where the coast hills are, and the rain |
| `rebake.py` | Step 4: bakes `masks.webp` again after `height.png` was edited by hand |

## The game's files

| `public/alpine-island/` | |
| --- | --- |
| `height.png` | 2048 × 2048, 16-bit grey, metres = value / 16 − 128, 12 m a sample, north (−Z) at the top. Drawn **and** flown against |
| `masks.webp` | R: sky seen (ambient occlusion). G: streams, where snow reaches lower. B: forest, over low ridges and down both sides, off the bare crests above about 700 m |
| `roads.png` | Metres to the nearest road × 2 |
| `rock.webp`, `ground.webp` | Rock facets and soft ground. Alps Valley uses them too (`src/render/maps/mountainArt.ts`) |
| `water.webp` | The author's waves. The game draws its own water |

## Three ways to change the island

**Improve the one we have.** Edit `height.png` in a program that keeps 16 bits, then run
`python3 scripts/alpine-island/rebake.py`. Keep the ground under the base, the dish, the village, the harbour
and the roads: their places are in `src/content/maps/islandLayout.ts`.

**Make its mountains again** with other numbers in `mountains.py`, `reshape.py` or `hills.py`. About a minute in all; needs
numba besides numpy, scipy and opencv-python. In this order, always from the author's files:

```sh
A=docs/alpine-island/assets G=artifacts/alpine-island; mkdir -p $G
python3 scripts/alpine-island/mountains.py $A/height.png $A/masks.webp $G/height.png $G/masks.webp
python3 scripts/alpine-island/reshape.py $G/height.png $G/masks.webp $G/height.png $G/masks.webp
python3 scripts/alpine-island/hills.py $G/height.png $G/masks.webp
python3 scripts/alpine-island/rebake.py
```

**Grow another.** Run `build.sh`. `terrain.cpp` breaks ties with floating-point noise, so another computer
or compiler grows **other mountains** from the same numbers: here the summit came out at 3,245 m, not 3,173 m.
Look at `artifacts/alpine-island/work/p.png`. To take it, copy the pictures to `public/alpine-island/`, run
`mountains.py` and `rebake.py` on them (`reshape.py` and `hills.py` fit only the island we have, and `mountains.py` keeps the base
and the dish where they are now), and take
the village, harbour, peak and roads from `work/meta.json` to `islandLayout.ts`, then bake the Arcade charts
again (`node scripts/bake-arcade-charts.mjs`).

The author's own `README.md`, `height.png` and `masks.webp`, before these steps, are in [docs/alpine-island](../../docs/alpine-island/).
The other pictures in `public/alpine-island/` are still the author's.

After any of them, run `npx vitest run`: the tests check the flat ground, the spawns and the lines of sight.
