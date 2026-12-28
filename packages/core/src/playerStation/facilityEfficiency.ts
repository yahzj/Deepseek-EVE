import type { StationWork } from './adjacency'
import type { PlayerFacilityKind } from './types'

export const STATION_JOB_EFFICIENCY_PCT = 10

const jobs: Partial<Record<PlayerFacilityKind, readonly StationWork[]>> = {
  service: ['course', 'retrain'],
  refinery: ['refine'],
  manufacturing: ['make', 'equipment'],
  research: ['research', 'defenseResearch'],
  training: ['academy', 'qualification'],
  warning: ['patrol', 'escort'],
  shipyard: ['ship', 'heavyShip'],
  berth: ['hull', 'restock'],
}

export function stationJobFactor(kind: PlayerFacilityKind | undefined, work: StationWork, factor = 1): number {
  return kind && jobs[kind]?.includes(work) ? factor * 100 / (100 + STATION_JOB_EFFICIENCY_PCT) : factor
}
