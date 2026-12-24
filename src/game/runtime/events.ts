import type { MissileBurst } from '../combat/missiles'
import type { StopReason } from '../state/WorldState'
import type { MatchPhase } from '../match/match'
import type { Team } from '../match/config'

export type GameEvent =
  | { id: string; tick: number; type: 'weapon-fired'; entityId: string; weaponId: string }
  | { id: string; tick: number; type: 'damage-applied'; targetId: string; sourceId: string | null; amount: number }
  | { id: string; tick: number; type: 'aircraft-destroyed'; entityId: string; sourceId: string | null; cause: StopReason }
  /** A match (src/game/match): its phase changed, a death was scored, a slot flew again, or it ended. */
  | { id: string; tick: number; type: 'match-phase'; phase: MatchPhase }
  | { id: string; tick: number; type: 'match-kill'; victimId: string; killerId: string | null; weaponId: string | null; cause: StopReason }
  /** Playground, immortal player: a tick of sliding along a surface instead of crashing (playground/slide.ts). `normal` points out of it. */
  | { id: string; tick: number; type: 'player-sliding'; entityId: string; normal: { x: number; y: number; z: number } }
  | { id: string; tick: number; type: 'pilot-respawned'; entityId: string; life: number }
  /** `winner` null is a draw. */
  | { id: string; tick: number; type: 'match-ended'; winner: Team | null; reason: 'score' | 'time' }
  /** A countermeasure burst started; `bursts` is what is left after it. */
  | { id: string; tick: number; type: 'countermeasure-dispensed'; entityId: string; bursts: number }
  | { id: string; tick: number; type: 'missile-launched'; entityId: string; weaponId: string; missileId: number; targetId: string; stationId: string; hardpoint: { x: number; y: number; z: number } }
  /** A missile's seeker changed what it follows: to flare or chaff `decoyId`, or back to its target (null). */
  | { id: string; tick: number; type: 'missile-decoyed'; missileId: number; ownerId: string; targetId: string; decoyId: number | null }
  /** `targetId`: the aircraft that set the burst off and took its damage; null for the ground or a self-destruct. */
  | { id: string; tick: number; type: 'missile-detonated'; missileId: number; ownerId: string; weaponId: string; position: { x: number; y: number; z: number }; cause: MissileBurst['cause']; targetId: string | null }
