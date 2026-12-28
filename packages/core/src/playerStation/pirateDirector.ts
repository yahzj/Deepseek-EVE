export type PirateSource = 0 | 1 | 2
export type PirateKind = 'mine' | 'cargo' | 'pickup' | 'liner' | 'mission'
export interface PirateTrip {
  /** 与宿主共用全站递增的 v1、v2 等航次号。 */
  id: string
  kind: PirateKind
  route: string
  loaded?: boolean
  returning?: boolean
}
/** 只传此刻可见的真实航次。id 跨段、读档稳定，route 不含趟号。cutId 为最近一次已切断补给的递增任务号。 */
export interface PirateScene {
  trips: readonly PirateTrip[]
  warning?: boolean
  production?: boolean
  berth?: boolean
  exposed?: boolean
  cutId?: number
  paused?: boolean
}

export { PIRATE_WAVES, PIRATE_SCALE } from './pirateDirectorFleet'
export type PirateLoot = Record<string, number>
export interface PirateReport {
  source: PirateSource
  trip: PirateTrip
  at: number
  action: number
}
export interface PirateBase {
  cleared: boolean
  ships: number
  destroyed: number
  stock: PirateLoot
  captured: PirateLoot
  lost: PirateLoot
  sightings: PirateReport[]
  relay?: PirateReport
  position?: PirateReport
  defenses: PirateReport[]
}
export interface PirateDetachment {
  source: PirateSource
  wave: number
  ships: number
  stock: PirateLoot
}
export interface PirateEvent {
  id: number
  action: number
  source: PirateSource
  wave: number
  phase: 'warning' | 'approach' | 'battle' | 'return'
  startedAt: number
  dueAt: number
  trip: PirateTrip
  second?: PirateTrip
  forces: PirateDetachment[]
  issued: PirateLoot
  report?: boolean
  reportWave?: number
  skippedMine?: true
  cutId?: number
}
export interface PirateDirector {
  bases: PirateBase[]
  sequence: number
  active?: PirateEvent
  seen: string[]
  through: number
  scoutAt: number
  riskAt: number
  jointAt: number
  lastAction: number
  lastRisk: number
  lastJoint: number
  repeats: number
  lastCut: number
  pendingCut: number
}
export interface PirateOutcome {
  id: number
  wave: number
  intercepted: boolean
  won: boolean
  destroyed: number
  reported?: boolean
  leaderDefeated?: boolean
}

export { newPirates, cleanPirates } from './pirateDirectorSave'
export { updatePirates, nextPirateAt, settlePirateWave, clearPirateSource } from './pirateDirectorRuntime'
