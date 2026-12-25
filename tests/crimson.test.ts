import { describe, expect, it } from 'vitest'
import { canPlayPve, getMap } from '../src/content/maps'
import {
  bloodRiver, crimson, crimsonBasins, crimsonCeiling, crimsonElevation, crimsonGround, highCanyon, hitsCrimson,
  redValley, riverX, tributaries, tunnelLimits, vaults, vaultSection,
} from '../src/content/maps/crimson'
import { buildMatchConfig, matchSessionConfig } from '../src/features/flight/matchSession'
import { flightWarning } from '../src/features/flight/telemetry'
import { flightEdge } from '../src/game/flight/flightEdge'
import { createArcadeFlight } from '../src/game/arcadeCore/step'
import type { WorldState } from '../src/game/state/WorldState'
import { GameRuntime } from '../src/game/runtime/GameRuntime'
import { defaultSettings } from '../src/platform/storage'

const free = () => new GameRuntime({ mode: 'playground', mapId: crimson.id, aircraftIds: ['f22'], flightCore: 'arcade' })
const match = () => new GameRuntime(matchSessionConfig(buildMatchConfig({
  ...defaultSettings, pveSetup: { ...defaultSettings.pveSetup, teamSize: 5 },
}), crimson.id, 'arcade'))

describe('Crimson Canyon', () => {
  it('offers TDM, with a square boundary and a lower match ceiling', () => {
    expect(canPlayPve(getMap(crimson.id),'tdm')).toBe(true)
    expect(canPlayPve(crimson,'control-point')).toBe(false)
    const pilot = free().snapshot().aircraft[0]
    expect(flightEdge(pilot,{ x: 4999, z: -4999, y: 300 })).toBe(1)
    expect(flightEdge(pilot,{ x: 0, z: 0, y: 19_999 })).toBe(1)
    const team = match().snapshot().aircraft
    expect(team).toHaveLength(10)
    expect(flightEdge(team[0],{ x: 0, z: 0, y: crimsonCeiling })).toBe(0)
    expect(flightWarning(team[0])).toBeNull()
  })

  it('flies from free spawn through the west arch into the Cathedral without input', () => {
    const game = free()
    game.start()
    for (let tick = 0; tick < 16*60; tick++) game.advance(1/60)
    const pilot = game.snapshot().aircraft[0]
    expect(pilot.alive).toBe(true)
    expect(Math.abs(pilot.position.z)).toBeLessThan(800)
  })

  it('has clearance under each arch, a solid roof and correct ground readings on both sides', () => {
    for (const a of vaults) {
      for (let d = -160; d <= 160; d += 10) {
        const x = a.x + (a.alongX ? 0 : d), z = a.z + (a.alongX ? d : 0)
        expect(hitsCrimson(x,105,z)).toBe(false)
        expect(crimsonElevation(x,z,105)).toBe(crimsonGround(x,z))
      }
      const top = crimsonElevation(a.x,a.z)
      expect(top).toBeGreaterThan(a.opening+70)
      expect(hitsCrimson(a.x,top-5,a.z)).toBe(true)
      expect(hitsCrimson(a.x,top+5,a.z)).toBe(false)
    }
  })

  it('has two broad openings above 500 m, with room across the approach', () => {
    const great = vaults.filter(a => a.opening > 500)
    expect(great).toHaveLength(2)
    for (const arch of great) {
      const section = vaultSection(arch,0)
      expect(section.centre-section.radius).toBeGreaterThan(500)
      for (let u = -240; u <= 240; u += 20) for (let v = -100; v <= 100; v += 20) {
        const x = arch.x+(arch.alongX ? u : v), z = arch.z+(arch.alongX ? v : u)
        expect(hitsCrimson(x,240,z)).toBe(false)
      }
    }
  })

  for (const creek of tributaries) {
    it(`keeps ${creek.name} continuous under a solid ridge`, () => {
      const { start,end } = tunnelLimits(creek,0)
      for (let s = Math.abs(riverX(creek.forkZ)); s <= creek.source; s += 10) {
        const x = creek.sign*s, z = creek.z(s)
        expect(crimsonGround(x,z)).toBe(0)
        expect(crimsonElevation(x,z,115)).toBe(0)
        for (const offset of [-45,0,45]) expect(hitsCrimson(x,125,z+offset)).toBe(false)
        if (s < start+40 || s > end-40) continue
        const peak = crimsonElevation(x,z)
        expect(peak).toBeGreaterThan(600)
        expect(hitsCrimson(x,500,z)).toBe(true)
        expect(hitsCrimson(x,peak+5,z)).toBe(false)
      }
    })

    for (const reverse of [false,true]) it(`flies ${creek.name} ${reverse ? 'inbound' : 'outbound'} at arcade cruise`, () => {
      const game = free()
      const pilot = (game as unknown as { world: WorldState }).world.aircraft[0]
      const { start, end } = tunnelLimits(creek,0)
      const from = reverse ? end+140 : start-140, to = reverse ? start-140 : end+140
      const dx = creek.sign*(to-from), dz = creek.z(to)-creek.z(from)
      const yaw = -Math.atan2(dz,dx)
      pilot.position = { x: creek.sign*from, y: 110, z: creek.z(from) }
      pilot.orientation = { x: 0, y: Math.sin(yaw/2), z: 0, w: Math.cos(yaw/2) }
      pilot.velocity = { x: 230*Math.cos(yaw), y: 0, z: -230*Math.sin(yaw) }
      pilot.arcadeFlight = createArcadeFlight(pilot)
      game.start()
      const frames = Math.ceil(60*Math.hypot(dx,dz)/230)
      for (let tick = 0; tick < frames; tick++) game.advance(1/60)
      expect(pilot.alive).toBe(true)
      expect(Math.abs(pilot.position.x-creek.sign*to)).toBeLessThan(10)
    })
  }

  it('preserves both 10 km detours and the three unobstructed 800 m circles', () => {
    for (const route of [highCanyon,bloodRiver]) {
      let length = 0
      for (let i = 1; i < route.length; i++) {
        const [x,z] = route[i-1], dx = route[i][0]-x, dz = route[i][1]-z
        length += Math.hypot(dx,dz)
        for (let k = 0; k <= 50; k++) expect(hitsCrimson(x+dx*k/50,150,z+dz*k/50)).toBe(false)
      }
      expect(length).toBeGreaterThan(9900)
      expect(length).toBeLessThan(11000)
    }
    for (const b of crimsonBasins) for (let i = -800; i <= 800; i += 50) for (let j = -800; j <= 800; j += 50) {
      if (Math.hypot(i,j) <= b.radius) expect(crimsonElevation(b.x+i,b.z+j)).toBeLessThan(130)
    }
  })

  it('keeps high ridges in the direct line and four lower saddles', () => {
    for (const sign of [-1,1]) {
      expect(crimsonGround(0,sign*1430)).toBeGreaterThan(1800)
      for (const z of [-820,820]) {
        const height = crimsonElevation(sign*1530,z)
        expect(height).toBeGreaterThan(1100)
        expect(height).toBeLessThan(1400)
      }
    }
  })

  it('keeps the runway level with space to take off and land', () => {
    const game = free()
    game.reset('runway')
    expect(game.snapshot().aircraft[0].landing?.onGround).toBe(true)
    for (let z = -2600; z <= 2600; z += 20) {
      const h = crimsonGround(redValley.start.x,z)
      if (Math.abs(z) <= 1250) expect(h).toBe(30)
      else expect(h).toBeLessThan(65)
    }
  })

  it('clears 1.5 km for every spawn including the respawn heading adjustments', () => {
    for (const p of Object.values(crimson.match!.spawns).flat()) {
      let highest = 0
      for (let deg = -30; deg <= 30; deg += 2) for (let d = 0; d <= 1500; d += 20) {
        const angle = Math.atan2(-p.z,-p.x)+deg*Math.PI/180
        highest = Math.max(highest,crimsonElevation(p.x+d*Math.cos(angle),p.z+d*Math.sin(angle)))
      }
      expect(highest).toBeLessThan(p.y-100)
    }
  })

  it('keeps both teams clear of cliffs through the opening of a 5v5 match', () => {
    const game = match()
    game.start()
    for (let i = 0; i < 60*12; i++) game.advance(1/60)
    const deaths = game.drainEvents().filter(e => e.type === 'aircraft-destroyed' && e.cause === 'terrain')
    expect(deaths).toEqual([])
  })
})
