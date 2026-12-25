/*
The pilot's keys and mouse on a flight session: held keys, one-shot presses, pointer lock and what
ends the flight (Esc, P, a lost pointer, a hidden or blurred window). Shared by the flight page and
the Studio.
*/
import { useEffect, type RefObject } from 'react'
import { selectCamera, selectControls, selectKeyboard } from '../../app/sessionStore'
import { nextCameraSettings } from '../../game/camera/cameraSettings'
import { MOUSE } from '../../game/control/config'
import { actionForCode, type FlightAction } from '../../game/input/keyBindings'
import type { FlightSession } from './session'

/*
Takes the pointer with the system's pointer acceleration off where the browser can (raw counts,
as example/flight-control's MouseInput asks): the same travel of the hand is then the same turn of
the aim whether the hand moves fast or slowly, which is what makes a flick repeatable. A browser
that does not know the option locks the ordinary way.
*/
function lockPointer(element: Element): Promise<void> | void {
  const ask = (options?: { unadjustedMovement: boolean }) => (element.requestPointerLock as (options?: { unadjustedMovement: boolean }) => Promise<void> | void).call(element, options)
  const request = ask({ unadjustedMovement: true })
  return request?.catch((error: unknown) => {
    if (error instanceof DOMException && error.name === 'NotSupportedError') return ask()
    throw error
  })
}

/** Resolves once `surface` holds the pointer; rejects when the browser refuses it or does not answer. */
export function takePointer(surface: HTMLElement | null): Promise<void> {
  if (!surface?.requestPointerLock) return Promise.reject(new Error('Pointer lock unavailable'))
  return new Promise<void>((resolve, reject) => {
    const cleanup = () => { document.removeEventListener('pointerlockchange', changed); document.removeEventListener('pointerlockerror', denied); clearTimeout(timeout) }
    const changed = () => { if (document.pointerLockElement === surface) { cleanup(); resolve() } }
    const denied = (reason?: unknown) => { cleanup(); reject(reason instanceof Error ? reason : new Error('Pointer lock denied')) }
    const timeout = setTimeout(denied, 3000)
    document.addEventListener('pointerlockchange', changed); document.addEventListener('pointerlockerror', denied)
    try { const request = lockPointer(surface); request?.catch(denied) } catch { denied() }
  })
}

export interface FlightControls {
  session: FlightSession
  /** The element that takes the pointer. */
  surface: RefObject<HTMLElement | null>
  /** Stops the flight. */
  pause: () => void
  /** Told of each weapon press, so the page can show a refusal. */
  refuse?: (action: FlightAction) => void
  onCameraCycle?: () => void
  /** The key that switches between mouse and keyboard does nothing. */
  fixedPreset?: boolean
}
/** Every callback must be stable: a new one clears the held keys and stops the flight. */
export function useFlightControls({ session, surface, pause, refuse, onCameraCycle, fixedPreset }: FlightControls) {
  useEffect(() => {
    const keydown = (e: KeyboardEvent) => {
      if (['INPUT', 'SELECT', 'TEXTAREA', 'BUTTON'].includes((e.target as HTMLElement)?.tagName)) return
      if (!session.running) return
      if (e.code === 'Escape' || e.code === 'KeyP') { e.preventDefault(); pause(); return }
      const bound = actionForCode(session.input.keyboard.bindings, e.code)
      if (!bound) return
      e.preventDefault()
      if (bound.action === 'cameraCycle') { if (!e.repeat) { selectCamera(nextCameraSettings(session.camera)); onCameraCycle?.() }; return }
      // G: Aim limited ↔ Aim free (example/flight-control). Saved with the mouse settings.
      if (bound.action === 'aimLimit') { if (!e.repeat) selectControls({ aimLimit: session.input.mouse.aimLimit === 'limited' ? 'free' : 'limited' }); return }
      // M: Mouse + Keyboard ↔ Keyboard only, in flight. Keyboard only lets the pointer go and keeps
      // flying; Mouse + Keyboard takes the pointer (a key press is a user gesture) or pauses if refused.
      if (bound.action === 'inputMode') { if (!e.repeat && !fixedPreset) switchPreset(session.preset === 'mouse' ? 'keyboard' : 'mouse'); return }
      if ((bound.action === 'fireGun' || bound.action === 'fireMissile' || bound.action === 'countermeasure') && !e.repeat) refuse?.(bound.action)
      session.input.press(e.code, e.repeat)
    }
    const switchPreset = (next: 'mouse' | 'keyboard') => {
      session.preset = next
      selectKeyboard({ preset: next })
      if (next === 'keyboard') { if (document.pointerLockElement === surface.current) document.exitPointerLock(); return }
      try { const request = surface.current ? lockPointer(surface.current) : undefined; request?.then(() => session.input.engage(), pause) } catch { pause() }
    }
    const keyup = (e: KeyboardEvent) => session.input.held.delete(e.code)
    // The keyboard preset has no pointer lock, but free look still turns the camera with the mouse.
    // A delta past MOUSE.maxEventDelta is a pointer-lock glitch, not the hand (as the example's MouseInput drops it): it would throw the aim tens of degrees.
    const move = (e: MouseEvent) => {
      if (!session.running || Math.abs(e.movementX) > MOUSE.maxEventDelta || Math.abs(e.movementY) > MOUSE.maxEventDelta) return
      const enabled = session.preset === 'mouse' ? document.pointerLockElement === surface.current
        : session.input.waterLook || session.input.holds('freeLook')
      if (enabled) session.input.move(e.movementX, e.movementY)
    }
    // Only a press made while already locked fires: the click that takes the lock never does (doc 02).
    const mousedown = (e: MouseEvent) => {
      if (!session.running || document.pointerLockElement !== surface.current || session.preset !== 'mouse') return
      if (e.button === 0) { session.input.mouseGun = true; refuse?.('fireGun') }
      // Right button: launch the selected missile (weapon panel rules).
      if (e.button === 2) { session.input.pressLaunch(); refuse?.('fireMissile') }
    }
    // The right button launches; it never opens the browser menu over the flight.
    const menu = (e: MouseEvent) => { if (session.running) e.preventDefault() }
    const mouseup = (e: MouseEvent) => { if (e.button === 0) session.input.mouseGun = false }
    const lock = () => { session.input.clear(); if (!document.pointerLockElement && session.preset === 'mouse' && session.running) pause() }
    const hidden = () => { if (document.hidden) pause() }
    addEventListener('keydown', keydown); addEventListener('keyup', keyup); addEventListener('mousemove', move); addEventListener('blur', pause)
    addEventListener('mousedown', mousedown); addEventListener('mouseup', mouseup); addEventListener('contextmenu', menu)
    document.addEventListener('pointerlockchange', lock); document.addEventListener('visibilitychange', hidden)
    return () => {
      removeEventListener('keydown', keydown); removeEventListener('keyup', keyup); removeEventListener('mousemove', move); removeEventListener('blur', pause)
      removeEventListener('mousedown', mousedown); removeEventListener('mouseup', mouseup); removeEventListener('contextmenu', menu)
      document.removeEventListener('pointerlockchange', lock); document.removeEventListener('visibilitychange', hidden)
      session.running = false; session.input.clear(); if (document.pointerLockElement === surface.current) document.exitPointerLock()
    }
  }, [pause, session, surface, refuse, onCameraCycle, fixedPreset])
}
