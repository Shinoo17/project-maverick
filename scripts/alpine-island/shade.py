import numpy as np, cv2, sys
def shade(h, cell, out, size=1024, az=-0.75, el=0.6):
    gy, gx = np.gradient(h.astype(np.float32), cell)
    n = 1/np.sqrt(gx*gx+gy*gy+1)
    l = (np.cos(el)*np.sin(az), np.cos(el)*np.cos(az), np.sin(el))  # from west-north
    s = np.clip((-gx*l[0]*1 + gy*l[1]*1 + l[2])*n, 0, 1)
    c = np.zeros(h.shape+(3,), np.float32)
    t = np.clip(h/2600, 0, 1)[..., None]
    lo = np.array([70, 130, 90]); mid = np.array([120, 125, 130]); hi = np.array([255, 250, 248])
    c = np.where(t < .5, lo+(mid-lo)*t*2, mid+(hi-mid)*(t*2-1))
    c = c*(0.25+0.95*s[..., None])
    c[h <= 0.02] = (120, 80, 40)
    cv2.imwrite(out, cv2.resize(np.clip(c, 0, 255).astype(np.uint8), (size, size), interpolation=cv2.INTER_AREA))
if __name__ == '__main__':
    h = np.fromfile(sys.argv[1], np.float32); n = int(len(h)**.5); h = h.reshape(n, n)
    if len(sys.argv) > 3:
        x, y, w = map(int, sys.argv[3:6]); shade(h[y:y+w, x:x+w], 24576/n, sys.argv[2])
    else: shade(h, 24576/n, sys.argv[2])
