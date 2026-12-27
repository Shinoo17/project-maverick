import { useSyncExternalStore } from 'react'
import { canvasDpr, type GraphicsSettings } from './graphicsSettings'

const onResize = (changed: () => void) => { addEventListener('resize', changed); return () => removeEventListener('resize', changed) }

/** `canvasDpr` for this window. A resize renders again only if it changes the answer. */
export function useCanvasDpr(graphics: Pick<GraphicsSettings, 'resolution' | 'renderScale'>) {
  return useSyncExternalStore(onResize, () => canvasDpr(graphics, innerHeight))
}
