import type { PlayerStationBill } from './types'
import type { PlayerStationGame } from './gameTypes'
import type { StationHandover, StationJobAction, StationStaffing } from './residentJobs'

export type PopulationPhase = 'loading' | 'outbound' | 'processing' | 'boarding' | 'inbound' | 'receiving' | 'safety-return' | 'empty-home'
export type PopulationStatus = 'dormant' | 'processing' | 'waiting' | 'aboard' | 'receiving' | 'protected' | 'resident'
export interface ReceptionOptions {
  goal?: number | 'prosperity'
  reserve?: Record<string, number>
  keepFree?: number
  byGap?: boolean
}
export interface PopulationTrip {
  shipId: string
  phase: PopulationPhase
  progressMs: number
  /** 本地航段位置，0为玩家站，120000为来源站；转向不传送。 */
  positionMs: number
  slots: number
  people: number[]
  protectedQueue: number[]
  cargo: Record<string, number>
  active?: number
  safety: boolean
}
export interface PlayerStationPopulation {
  version: 1
  people: { status: PopulationStatus; receiveMs: number }[]
  sourceMaterials: Record<string, number>
  plan?: ReceptionOptions & { shipId: string; remaining: number; stopped: boolean }
  trip?: PopulationTrip
  staffing?: StationStaffing
  /** 按设施地块保存的岗位目标。缺省时继续使用旧版全站目标。 */
  postTargets?: Record<string, Partial<StationStaffing>>
  handovers?: StationHandover[]
  lastHandover?: { personIndex: number; work: StationHandover['work']; cellIndex: number; returned: boolean }
}
export interface PopulationHost {
  prosperity?(): { buildings: number; stationLevel: number; total: number }
  workforce?(): ReturnType<typeof import('./populationWork').populationWork>
  stockHolds?(): (id: string) => import('./industryLines').IndustryStockHold
  game?(): PlayerStationGame
  personFree?(index: number): boolean
  dispatchUnlocked?(): boolean
  workstations?(cellIndex: number): number
  sourceKnown(): boolean
  canDepart?(): boolean
  reception(): { ready: boolean; capacity: number }
  lanes?(): number
  ship(id: string): { available: boolean; auxiliary: boolean; location: 'home' | 'source' | 'elsewhere'; freeM3: number } | undefined
  claimShip(id: string): boolean
  releaseShip(id: string, location: 'home' | 'source'): void
  available(id: string): number
  itemName?(id: string): string
  take(bill: PlayerStationBill): boolean
  give(bill: PlayerStationBill): void
}
export type PopulationAction = (ReceptionOptions & { kind: 'start'; shipId: string; count: number })
  | { kind: 'stop' } | StationJobAction
export type PopulationReason = 'source' | 'facilities' | 'capacity' | 'ship' | 'materials' | 'busy' | 'invalid-count' | 'no-plan'
  | 'research' | 'person' | 'no-run' | 'invalid-action' | 'requirements'
