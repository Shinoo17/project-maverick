/*
Top-level switch: menu screens share MenuLayout (and its 3D scene), the flight
page and the Studio (the developer's page) each own the whole window.
*/
import { lazy, Suspense, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { isMenuRoute, isStudioRoute, useRoute } from './routes'
import { useSessionSettings } from './sessionStore'
import { aircraft } from '../content/aircraft'
import { firstOperation } from '../content/campaign/firstOperation'
import { validateOperation } from '../content/campaign/validateOperation'
import { validateAircraft } from '../content/validate'
import { MenuLayout } from '../features/menu/MenuLayout'

validateAircraft(aircraft)
validateOperation(firstOperation)

// Flight and the Studio are loaded only when opened.
const FlightPage = lazy(() => import('../features/flight/FlightPage').then(module => ({ default: module.FlightPage })))
const StudioPage = lazy(() => import('../features/studio/StudioPage').then(module => ({ default: module.StudioPage })))

export function App() {
  const { locale } = useSessionSettings()
  const route = useRoute()
  const { t } = useTranslation()
  useEffect(() => { document.documentElement.lang = locale }, [locale])

  if (isMenuRoute(route)) return <div className="app-shell is-menu"><MenuLayout route={route} /></div>

  // One element for every Studio page, so the scene stays built between them. A match is the flight
  // page built from PVE Setup; keyed by route so each opens a fresh session.
  return <div className={`app-shell ${isStudioRoute(route) ? 'is-studio' : 'is-flight'}`}>
    <Suspense fallback={<p role="status">{t('flightLoading')}</p>}>
      {isStudioRoute(route) ? <StudioPage route={route} /> : <FlightPage key={route} match={route === 'match'} />}
    </Suspense>
  </div>
}
