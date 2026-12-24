"""Reads and writes public/alps/terrain.bin (the decoder the game uses: src/content/maps/alpsTerrain.ts).

Arrays: `h` 4097 x 4097 heights on the 10 m grid (exact on the fine tiles, interpolated from 20 m
elsewhere), `mask` 1024 x 1024 x 4 on the 40 m grid, `tiles` the (column, row) of each fine tile,
`shore` the fine water distance of each tile. Row = +Z, column = +X, centre of the map at 2048.
"""
import zlib
import numpy as np

N, M, TS = 2048, 1024, 64


def _unzig(z):
    z = z.astype(np.int32)
    return (z >> 1) ^ -(z & 1)


def _zig(r):
    z = ((r << 1) ^ (r >> 31)).astype(np.uint32)
    assert z.max() < 65536, 'height step too large to store'
    return np.concatenate([(z & 255).astype(np.uint8).ravel(), (z >> 8).astype(np.uint8).ravel()])


def _words(raw, at, n):
    return raw[at:at + n].astype(np.int32) | raw[at + n:at + 2 * n].astype(np.int32) << 8


def upsample(base):
    b = np.pad(base.astype(np.float32), ((0, 1), (0, 1)), mode='reflect')
    up = np.zeros((2 * N + 1, 2 * N + 1), np.float32)
    up[::2, ::2] = b
    up[1::2, ::2] = (b[:-1] + b[1:]) / 2
    up[:, 1::2] = (up[:, :-1:2] + up[:, 2::2]) / 2
    return up


def read(path, tiles):
    raw = np.frombuffer(zlib.decompress(open(path, 'rb').read(), -15), np.uint8)
    p = _unzig(_words(raw, 0, N * N)).reshape(N, N)
    base = (np.cumsum(np.cumsum(p, 0, np.int32), 1, np.int32) / 8. + 400).astype(np.float32)
    del p
    at = 2 * N * N
    mask = np.full((M, M, 4), 255, np.uint8)
    for c in range(3):
        mask[..., c] = np.cumsum(raw[at:at + M * M].reshape(M, M), 1) & 255
        at += M * M
    xy = raw[at:at + 2 * tiles].reshape(-1, 2).copy()
    at += 2 * tiles
    n = tiles * (TS + 1) ** 2
    fine = _unzig(_words(raw, at, n)).reshape(tiles, TS + 1, TS + 1).astype(np.float32) / 8
    at += 2 * n
    shore = np.cumsum(raw[at:at + n].reshape(tiles, TS + 1, TS + 1), 2) & 255
    h = upsample(base)
    # Neighbouring tiles share their edge samples, so every block starts from the untouched grid.
    blocks = [h[y * TS:y * TS + TS + 1, x * TS:x * TS + TS + 1] + fine[t] for t, (x, y) in enumerate(xy.astype(int))]
    for (x, y), block in zip(xy.astype(int), blocks):
        h[y * TS:y * TS + TS + 1, x * TS:x * TS + TS + 1] = block
    return dict(h=h, base=base, mask=mask, tiles=xy, shore=shore.astype(np.uint8))


def _rows(a):
    b = a.astype(np.int16)
    c = b.copy()
    c[..., 1:] -= b[..., :-1]
    return (c & 255).astype(np.uint8).tobytes()


def terrain_bytes(h, mask, tiles, shore):
    """The same layout as the reader. `h` is 4097 x 4097, `shore` one 65 x 65 block for each tile."""
    q = np.round((h[:-1:2, :-1:2] - 400) * 8).astype(np.int32)
    p = q.copy()
    p[:, 1:] -= q[:, :-1]
    p[1:] -= q[:-1]
    p[1:, 1:] += q[:-1, :-1]
    up = upsample(q / 8. + 400)
    cut = [np.s_[y * TS:y * TS + TS + 1, x * TS:x * TS + TS + 1] for x, y in np.asarray(tiles, int)]
    fine = np.stack([h[c] - up[c] for c in cut])
    del up
    return (_zig(p).tobytes() + b''.join(_rows(mask[..., c]) for c in range(3)) + np.asarray(tiles, np.uint8).tobytes()
            + _zig(np.round(fine * 8).astype(np.int32)).tobytes() + _rows(shore))


def pack(raw):
    c = zlib.compressobj(9, zlib.DEFLATED, -15)
    return c.compress(raw) + c.flush()


def ring_bytes(ring):
    """The coarse ground outside the map, in whole metres; the hidden middle is level and costs nothing."""
    q = np.round(ring - 400).astype(np.int32)
    p = q.copy()
    p[:, 1:] -= q[:, :-1]
    p[1:] -= q[:-1]
    p[1:, 1:] += q[:-1, :-1]
    return _zig(p).tobytes()
