import type { PlayerStationGame } from './gameTypes'
import type { StationSiege } from './siegeModel'
import type { WarLine } from './siegeWar'
import { identity, integer } from './securityModel'
import { LINES, ROUNDS, waveScale, waveSizes } from './siegeWarModel'
import { researchCompleted } from './research'

export const PLAN_LINES = [...LINES, 'strike', 'final'] as const
export type PlanLine = WarLine | 'strike' | 'final'
export type WavePoint = { line: PlanLine; round: number; wave: number }
export type WavePlan = WavePoint & { condition: 'always' | 'damaged'; ships: string[] }
export type ReplayWave = WavePoint & { scale: number }

export function waveRounds(line: PlanLine) {
  return line === 'final' || line === 'strike' ? 1 : ROUNDS
}

export function wavePositions(line: PlanLine): WavePoint[] {
  return Array.from({ length: waveRounds(line) }, (_, round) =>
    waveSizes(line).map((_, wave) => ({ line, round, wave }))).flat()
}

function fields(value: unknown, keys: string) {
  return !!value && typeof value === 'object' && !Array.isArray(value)
    && Object.keys(value).every(k => keys.split(' ').includes(k))
}

export function validPoint(value: unknown): value is WavePoint {
  const p = value as WavePoint
  return !!p && PLAN_LINES.includes(p.line) && integer(p.round, waveRounds(p.line) - 1)
    && integer(p.wave, waveSizes(p.line).length - 1)
}

export function validCondition(value: unknown): value is WavePlan['condition'] {
  return value === 'always' || value === 'damaged'
}

export function validReliefPoint(value: unknown): value is WavePoint {
  return validPoint(value) && (value.round > 0 || value.wave > 0 || value.line === 'final')
}

function validArchive(archive: ReplayWave[]) {
  const max = ROUNDS * LINES.length * waveSizes('near').length + waveSizes('final').length
  if (!Array.isArray(archive) || !archive.length || archive.length > max) return false
  const seen = new Set<string>()
  for (const p of archive) {
    if (!fields(p, 'line round wave scale') || !validPoint(p)) return false
    const key = [p.line, p.round, p.wave].join('/')
    if (seen.has(key) || ![0, 1, 2, 3].some(n => waveScale(p.line, p.round, n) === p.scale)) return false
    seen.add(key)
  }
  return true
}

export function validDefenseOrders(z: StationSiege, g: PlayerStationGame) {
  if (z.fallback !== undefined) {
    if (!researchCompleted(g.research, 'station-fallback') || !z.fallback || typeof z.fallback !== 'object'
      || Array.isArray(z.fallback)) return false
    for (const [id, row] of Object.entries(z.fallback)) {
      if (!identity(id) || !fields(row, 'kinetic explosive plasma') || !Object.keys(row).length
        || !Object.entries(row).every(([type, item]) => typeof item === 'string'
          && ['l', '2', '3'].some(tier => item === 'ammo-' + type + '-' + tier))) return false
    }
  }
  if (z.wavePlan !== undefined) {
    const p = z.wavePlan
    if (!z.orders.auto || !researchCompleted(g.research, 'station-waves') || !researchCompleted(g.research, 'station-joint')
      || !fields(p, 'line round wave condition ships') || !validReliefPoint(p) || !validCondition(p.condition)
      || !Array.isArray(p.ships) || !p.ships.length || p.ships.length !== z.orders.reserve.length
      || !Array.from(p.ships).every(identity) || new Set(p.ships).size !== p.ships.length) return false
  }
  return (z.battleWaves === undefined || validArchive(z.battleWaves))
    && (z.drillWaves === undefined || researchCompleted(g.research, 'station-replay') && validArchive(z.drillWaves))
}

const recent = new WeakMap<PlayerStationGame, ReplayWave[]>()

export function rememberWaves(g: PlayerStationGame, list: ReplayWave[] | undefined) {
  if (list?.length) recent.set(g, structuredClone(list))
}

export function recentWaves(g: PlayerStationGame) { return recent.get(g) }
