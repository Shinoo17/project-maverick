import { DataTexture, FloatType, Matrix4, RGBAFormat, Vector3 } from 'three'
import type { getVaporProfile } from './profile'

const size = 128 // One station per metre, long enough for the 119 m wake.
type Origins = ReturnType<typeof getVaporProfile>['origins']

/** Two RGBA texels per station. Interpolate the drawn tips, including roll, between frames. */
export class TipHistory {
  readonly data = new Float32Array(size * 8)
  readonly texture = new DataTexture(this.data, 2, size, RGBAFormat, FloatType)
  private readonly position = new Vector3()
  private readonly previous = new Float64Array(8)
  private readonly current = new Float64Array(8)
  private readonly point = new Vector3()
  head = -1
  fraction = 0
  length = 0

  reset() { this.head = -1; this.fraction = this.length = 0 }

  record(matrix: Matrix4, origins: Origins, levels: Float32Array) {
    const distance = this.point.setFromMatrixPosition(matrix).distanceTo(this.position)
    this.position.copy(this.point)
    this.point.fromArray(origins.left).applyMatrix4(matrix).toArray(this.current, 0)
    this.point.fromArray(origins.right).applyMatrix4(matrix).toArray(this.current, 4)
    this.current[3] = levels[3]; this.current[7] = levels[13]
    if (this.head < 0 || distance >= size) {
      this.reset()
      this.head = 0
      this.data.set(this.current)
      this.texture.needsUpdate = true
    } else {
      const run = this.fraction + distance
      for (let i = 1; i <= run; i++) {
        this.head = (this.head + 1) % size
        const t = (i - this.fraction) / distance
        for (let j = 0; j < 8; j++) this.data[this.head * 8 + j] = this.previous[j] + (this.current[j] - this.previous[j]) * t
      }
      if (run >= 1) this.texture.needsUpdate = true
      this.fraction = run % 1
      this.length = Math.min(size - 2, this.length + distance)
    }
    this.previous.set(this.current)
    return distance
  }
}
