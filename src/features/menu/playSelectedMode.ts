/*
What PLAY on Home does with the saved mode choice.
- Training opens free flight; a playable PVE setup opens the match.
- Arcade opens the map page of the saved mode until its modes are built.
- Anything that cannot start yet opens its setup screen, which says why.
*/
import { launchFlight, navigate } from '../../app/routes'
import { canPlayPve, findMap } from '../../content/maps'
import type { Settings } from '../../platform/storage'

export function canStartPve(settings: Settings): boolean {
  const map = findMap(settings.pveSetup.mapId)
  return map !== undefined && canPlayPve(map, settings.pveSetup.modeId)
}

export function playSelectedMode(settings: Settings) {
  switch (settings.selectedMode) {
    case 'training': return launchFlight('home')
    case 'campaign': return navigate('campaign')
    case 'arcade': return navigate('arcadeMap')
    case 'pve': return canStartPve(settings) ? navigate('match') : navigate('pve')
  }
}
