"""
Bakes the face of the moon that looks at the Earth, for the sky (render/weather/clouds/glsl.ts).

    python3 scripts/sky/moon.py

In: 2k_moon.jpg, a map of the whole moon (longitude across, latitude down, the near side in the middle).
Out: public/assets/sky/moon.webp, the near side as a disc that fills the picture, north up. On screen the
moon is some tens of pixels wide, so a small picture is enough, and the shader needs no sphere.
"""
from pathlib import Path
import numpy as np
from PIL import Image

SIZE, FINE = 512, 4
here = Path(__file__).parent
source = np.asarray(Image.open(here / '2k_moon.jpg').convert('RGB'), np.float32) / 255
height, width, _ = source.shape

axis = ((np.arange(SIZE * FINE) + .5) / (SIZE * FINE) * 2 - 1).astype(np.float32)
x, y = np.meshgrid(axis, -axis)
r = np.hypot(x, y)
# The rim goes on past the edge, so that filtering finds no dark border there.
k = np.where(r > .999, .999 / np.maximum(r, 1e-6), 1)
x, y = x * k, y * k
z = np.sqrt(np.maximum(0, 1 - x * x - y * y))
u = (np.arctan2(x, z) / (2 * np.pi) + .5) * width
v = (.5 - np.arcsin(y) / np.pi) * height
disc = source[np.clip(v.astype(int), 0, height - 1), u.astype(int) % width]
disc = disc.reshape(SIZE, FINE, SIZE, FINE, 3).mean((1, 3))

# The map is flat and grey. From the Earth the plains stand out dark against the highlands.
low, high = np.percentile(disc.mean(2), (2, 98))
disc = np.clip((disc - low) / (high - low), 0, 1) * .66 + .32
target = here.parents[1] / 'public/assets/sky/moon.webp'
target.parent.mkdir(parents=True, exist_ok=True)
Image.fromarray((disc * 255).round().clip(0, 255).astype(np.uint8)).save(target, quality=88, method=6)
print(target, target.stat().st_size)
