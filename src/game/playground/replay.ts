import { GameRuntime } from '../runtime/GameRuntime'
import { flightProfileVersion } from '../flight/profile'
import { commandSchemaVersion } from '../runtime/commands'
export type FlightReplay = ReturnType<GameRuntime['exportReplay']>
// Developer entry point: run a saved normalized command track without a renderer.
// The shipped Playground records one player aircraft, capped at 60 sim seconds.
export function runFlightReplay(replay: FlightReplay) {
  if (replay.schemaVersion !== commandSchemaVersion || replay.profileVersion !== flightProfileVersion || replay.hz !== 60
    || replay.config.mode !== 'playground' || replay.config.aircraftIds.length !== 1
    || replay.durationTicks !== replay.commands.length || replay.commands.length > 3600
    || replay.coreTunedTick !== undefined || replay.statusChangedTick !== undefined) throw new Error('Unsupported flight replay')
  const runtime = new GameRuntime(replay.config)
  try {
    if (replay.coreTuning) runtime.tuneCore(replay.coreTuning)
    runtime.reset(replay.preset); runtime.start()
    for (const command of replay.commands) runtime.advance(1 / 60, () => command)
    return runtime.snapshot()
  } finally { runtime.dispose() }
}
