/*
The team datalink (datalink.ts, owner decision 2026-11-30): an enemy a teammate sees shows on the
scope wherever the player points, but only the player's own radar can lock it; bots share it too.
*/
import { describe, expect, it } from 'vitest'
import { GameRuntime } from '../src/game/runtime/GameRuntime'
import type { WorldState } from '../src/game/state/WorldState'
import type { MatchSlot } from '../src/game/match/config'
import { linkedContacts } from '../src/game/combat/datalink'
import { candidates, stepTargeting } from '../src/game/combat/targeting'
import { radarFrame } from '../src/render/radarFrame'
import { botCommand, botRules, createBotSteering } from '../src/game/bot/botPilot'

const slot = (team: MatchSlot['team'], control: MatchSlot['control'], callsign: string): MatchSlot => ({ team, aircraftId: 'su57', control, callsign, ...(control === 'bot' ? { difficulty: 'normal' as const } : {}) })
const AHEAD = { x: 0, y: 0, z: 0, w: 1 }, BEHIND = { x: 0, y: 1, z: 0, w: 0 }

/** A 2v2 world: the player at the origin flying +X, its teammate, and two enemies, placed by the test. */
function world(): WorldState {
  const roster = [slot('ally', 'pilot', 'VIPER 1-1'), slot('ally', 'bot', 'ALLY-1'), slot('enemy', 'bot', 'BOT-1'), slot('enemy', 'bot', 'BOT-2')]
  const runtime = new GameRuntime({ mode: 'offline', mapId: 'flat-range', flightCore: 'arcade', aircraftIds: roster.map(entry => entry.aircraftId),
    match: { gameMode: 'tdm', timeLimitSeconds: 300, scoreLimit: 20, weapons: 'full', roster } })
  const state = (runtime as unknown as { world: WorldState }).world
  const place = (index: number, x: number, z: number, orientation: typeof AHEAD) => {
    const entity = state.aircraft[index]
    entity.position = { x, y: 1500, z }; entity.orientation = { ...orientation }
    entity.velocity = { x: orientation === AHEAD ? 200 : -200, y: 0, z: 0 }
    entity.targeting.targetId = null
  }
  place(0, 0, 0, AHEAD)
  // The teammate 6 km behind, nose back toward the player; BOT-1 between them, 3 km behind the
  // player: outside its radar cone and past visual range, but in the teammate's cone.
  place(1, -6000, 0, AHEAD)
  place(2, -3000, 0, BEHIND)
  // BOT-2 far off to the side, seen by nobody.
  place(3, 0, 40000, AHEAD)
  return state
}

describe('team datalink', () => {
  it('shows an enemy a teammate sees on the scope, but never lets the player lock it', () => {
    const state = world()
    const [me, , seen, unseen] = state.aircraft
    expect(linkedContacts(me, state.aircraft).map(entity => entity.id)).toEqual([seen.id])
    const scope = radarFrame(state, state, 1, me, me)!
    expect(scope.contacts.find(contact => contact.id === seen.id)).toMatchObject({ linked: true, painted: false, locked: false })
    expect(scope.contacts.find(contact => contact.id === unseen.id)).toBeUndefined()
    expect(scope.contacts.find(contact => contact.id === 'aircraft-2')).toMatchObject({ friendly: true })
    expect(candidates(me, state.aircraft).map(contact => contact.entity.id)).not.toContain(seen.id)
    stepTargeting(me, state.aircraft, true, 1 / 60)
    expect(me.targeting.targetId).toBeNull()
  })

  it('Playground has no link', () => {
    const state = new GameRuntime({ mode: 'playground', aircraftIds: ['f22', 'su57'] }).snapshot()
    expect(linkedContacts(state.aircraft[0], state.aircraft)).toEqual([])
  })

  it('a bot hunts an enemy past its own sensor range that a teammate is close to', () => {
    const state = world()
    const [player, ally, , enemy] = state.aircraft
    // The ally bot far out; BOT-2 out of its sensor range but close to the player.
    ally.position = { x: 0, y: 1500, z: -botRules.sensorRange - 6000 }
    enemy.position = { x: 0, y: 1500, z: 3000 }
    state.aircraft[2].position = { x: 0, y: 1500, z: 90000 }
    botCommand(ally.bot!, createBotSteering(), ally, state.aircraft, 0, 0)
    expect(ally.bot!.contact?.id).toBe(enemy.id)
    // Without the player near it, nobody sees it.
    player.alive = false
    ally.bot!.contact = null
    botCommand(ally.bot!, createBotSteering(), ally, state.aircraft, 0, 0)
    expect(ally.bot!.contact).toBeNull()
  })
})
