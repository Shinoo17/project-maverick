import { cloudNoise } from './noise'

const noise = cloudNoise()
postMessage(noise, { transfer: [noise.volume.buffer, noise.jitter.buffer] })
