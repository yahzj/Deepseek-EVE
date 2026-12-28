import { STATION_MAX_PEOPLE, STATION_SOURCE_SIZE } from './stationLimits'
import { effectPercent, facilityEffects } from './adjacency'
import { STATION_BEDS } from './rules'
import type { PlayerStationHost, PlayerStationState } from './types'

export const POPULATION_SOURCE_COUNT = 6

export function stationHousing(state: PlayerStationState, online: ReadonlySet<number>, host?: PlayerStationHost) {
  const adjacency = host?.adjacency?.()
  const kinds = adjacency?.active ? new Map(state.cells.map(c => [c.cellIndex, c.kind])) : undefined
  const byCell: Record<number, number> = {}
  let populationCapacity = 0
  for (const { kind, cellIndex } of state.cells) {
    if (kind !== 'life-support' || !online.has(cellIndex)) continue
    const base = STATION_BEDS[host?.facilityState?.(cellIndex).level ?? 1]
    const percent = kinds ? effectPercent(facilityEffects(kinds, cellIndex, host?.cellCount?.() ?? 9, online, adjacency?.layout), 'capacity') : 100
    byCell[cellIndex] = Math.round(base * percent / 100)
    populationCapacity += byCell[cellIndex]
  }
  return { populationCapacity, byCell }
}

export function stationSourceSize(size: number) {
  if (!Number.isSafeInteger(size) || size < 1 || size > STATION_MAX_PEOPLE) throw new Error('Invalid station source size')
  return size
}

export function restoredSourceSize(previous: number, target = previous === STATION_SOURCE_SIZE ? STATION_SOURCE_SIZE : POPULATION_SOURCE_COUNT) {
  if (previous !== target && !(previous === POPULATION_SOURCE_COUNT && previous < target)) throw new Error('Invalid station source migration')
  return stationSourceSize(target)
}
