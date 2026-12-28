import type { PlayerStationGame } from './gameTypes'
import type { SiegeEncounter } from './siegeBattle'
import type { SiegeWar, WarFront, WarLine } from './siegeWar'
import { INTEL_MS } from './pirateDirectorIntel'

export function warActive(g: PlayerStationGame): boolean {
  return g.siege.war.phase !== 'idle'
}

export function noteJointReturn(g: PlayerStationGame): void {
  const w = g.siege.war
  const id = g.frontier.director.sequence
  if (w.resolved || id <= w.jointId || warActive(g) || sourceLost(g)) return
  w.jointId = id
  w.jointAt = g.security.clockMs
}

export const WARNING_MS = 30 * 60_000
export const ROUND_MS = 15 * 60_000
export const COOLDOWN_MS = 24 * 3_600_000
export const ROUNDS = 12
export const LINES: readonly WarLine[] = ['near', 'trade', 'supply']
const group = [8, 10, 12, 12, 12]
const strike = [12, 12, 12]
const final = [12, 12, 12, 12, 12, 12, 12, 12]

export function waveSizes(line: SiegeEncounter['line']) {
  return line === 'final' ? final : line === 'strike' ? strike : group
}

function waveLine(w: SiegeWar, f: WarFront) {
  return w.phase === 'final' ? 'final' : w.strike && f.line === 'supply' ? 'strike' : f.line
}

export function waves(w: SiegeWar, f: WarFront) {
  return waveSizes(waveLine(w, f))
}

export function finalScale(w: Pick<SiegeWar, 'relays'>) {
  return (185 + 5 * w.relays) / 100
}

export function waveScale(line: SiegeEncounter['line'], round: number, relays: number) {
  return line === 'final' ? finalScale({ relays }) : line === 'strike' ? 2 : [1.7, 1.85, 2][Math.floor(round / 4)]
}

export function encounter(w: SiegeWar, f: WarFront): { line: ReturnType<typeof waveLine>; round: number; wave: number; scale: number } {
  const line = waveLine(w, f)
  return { line, round: line === 'final' ? 0 : w.round, wave: f.wave, scale: waveScale(line, w.round, w.relays) }
}

export function sourceLost(g: PlayerStationGame) {
  return [1, 2].some(i => g.frontier.director.bases[i].cleared || g.security.sources[i].cleared)
}

export function evidence(g: PlayerStationGame) {
  const now = g.security.clockMs
  const w = g.siege.war
  const { bases } = g.frontier.director
  const fresh = (at: number) => at >= w.cooldownUntil && at <= now && now - at < INTEL_MS
  const joint = w.jointId > 0 && fresh(w.jointAt)
  const reports = Math.min(...[1, 2].map(i => new Set(bases[i].defenses.filter(r => fresh(r.at)).map(r => r.trip.id)).size))
  const located = !sourceLost(g) && !!bases[1].position && !!bases[2].position
  const strategic = g.frontier.cutId > 0 || g.security.reports.some(r => r.kind === 'clear' && !r.drill
    && r.sourceId === g.security.sources[2].id && !!r.battleMs)
  const population = g.population.people.filter(p => p.status === 'resident').length
  return { population, located, reports, strategic, joint }
}

export function frontDeadline(w: SiegeWar) {
  const ends = w.fronts.flatMap(f => f.fight ? [f.fight.endAt] : [])
  return ends.length ? Math.min(...ends) : w.roundAt + ROUND_MS
}
