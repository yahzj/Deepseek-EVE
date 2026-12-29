import type { CommandBudgetView } from '../combat/command/rules'
import type { CrewBattleEvent } from './crewBattleEvents'
import type { SiegeEncounter, SiegeEvidence } from './siegeBattle'
import { EDGE_REDUCTION, workRemaining, type StationWork } from './adjacency'
import { stationJobFactor } from './facilityEfficiency'

export const STATION_SECURITY_TRAVEL_MS = 5 * 60_000
export const STATION_SECURITY_JOB_MS = 30 * 60_000
export const STATION_SECURITY_RAID_MS = 6 * 60 * 60_000
export const STATION_SECURITY_REPORT_LIMIT = 100
/** nameId 复用既有异常卡身份，由宿主从本地化异常表取名。 */
export const STATION_SECURITY_SOURCES = Object.freeze([
  Object.freeze({ id: 'ano-harbor-escort', nameId: 'ano-harbor-escort' }),
  Object.freeze({ id: 'ano-pirate-post', nameId: 'ano-pirate-post' }),
  Object.freeze({ id: 'ano-abandoned-platform', nameId: 'ano-abandoned-platform' }),
] as const)
export const STATION_SECURITY_ESCORT_BILL = Object.freeze({ 'repairkit-civ': 4, 'ammo-kinetic-l': 60 })
export const STATION_SECURITY_ESCORT_REWARD = Object.freeze({ 'part-circuit': 20 })
export type StationSecuritySourceId = typeof STATION_SECURITY_SOURCES[number]['id']
export type StationSecurityKind = 'patrol' | 'clear' | 'escort'
export const SECURITY_WORK_MS = STATION_SECURITY_JOB_MS - 2 * STATION_SECURITY_TRAVEL_MS
const fastestWarningFactor = stationJobFactor('warning', 'escort', (100 - 4 * EDGE_REDUCTION) / 100)
export function minimumSecurityOperationMs(progressMs: number, battleMs = 0) {
  return battleMs + workRemaining({ progressMs: 0 }, progressMs - battleMs, fastestWarningFactor)
}
export const STATION_SECURITY_MIN_ESCORT_MS = 2 * STATION_SECURITY_TRAVEL_MS + minimumSecurityOperationMs(SECURITY_WORK_MS)
export const SECURITY_SLOTS = ['mission', 'mission2'] as const
export type SecuritySlot = typeof SECURITY_SLOTS[number]
export const SECURITY_TEMPLATES = [0, 1, 2] as const
export type SecurityRoute = 'local' | 'harbor'
export type SecurityStage = 'cutoff' | 'assault'
export interface SecurityBattleOptions {
  owned: 'guard' | SecuritySlot
  reinforced: boolean
  supplyCut: boolean
  routeGalaxyId?: string
  pirate?: { action: number; wave: number }
  stronghold?: boolean
  siege?: SiegeEncounter
}
export interface StationSecurityResult {
  /** ammoUsed 是实际消耗材料账，可含原引擎维修组件；宿主只原子扣一次。 */
  outcome: 'victory' | 'defeat'; durationMs: number; ammoUsed?: Record<string, number>; reward: Record<string, number>
  crewEvents?: CrewBattleEvent[]
  missing?: Record<string, number>
  objective?: boolean
  destroyed?: number
  siege?: SiegeEvidence
}
export interface SecurityTemplate { slot: number; teamIds: string[]; shipIds: string[] }
/** 只记录旧版在岗原编制，resume 表示首次核算通过后自动解除临时暂停。 */
export interface LegacySecurityHold {
  teamIds: string[]; shipIds: string[]; kind: 'guard' | StationSecurityKind
  phase: 'guard' | 'raid' | StationSecurityMission['phase']
  missionId?: number; sourceId?: StationSecuritySourceId; resume?: true
}
export interface Deployment { teamIds: string[]; shipIds: string[]; paused: boolean; legacyHold?: LegacySecurityHold }
interface MissionDetails {
  interdict?: true
  route?: SecurityRoute
  routeGalaxyId?: string
  jointId?: number
  stage?: SecurityStage
  drill?: boolean
  supplyCut?: boolean
  reinforced?: boolean
}
export interface StationSecurityMission extends Deployment, MissionDetails {
  onWatch?: true
  oldOrder?: true
  id: number; sourceId?: StationSecuritySourceId; kind: StationSecurityKind
  phase: 'outbound' | 'operation' | 'returning'; progressMs: number; durationMs: number
  stopped: boolean; reason?: StationSecurityReason; result?: StationSecurityResult; completed: boolean
  cellIndex?: number; remainder?: number; elapsedMs?: number
}
export interface StationSecurityReport extends MissionDetails {
  id: number; clockMs: number; kind: StationSecurityKind | 'raid' | 'harassment' | 'returned'
  missionId?: number; sourceId?: StationSecuritySourceId; teamIds: string[]; shipIds?: string[]
  outcome?: 'victory' | 'defeat'; durationMs: number; ammoUsed: Record<string, number>; reward: Record<string, number>
  /** 由宿主按报告 id 一次性发放；core 不写船员账。 */
  experience: number; materialRisk: boolean; reason?: StationSecurityReason
  /** 仅记录实际交战，空据点清剿仍有任务耗时和出勤。 */
  battleMs?: number; crewEvents?: CrewBattleEvent[]; missing?: Record<string, number>
}
export interface StationSecurity {
  version: 1; clockMs: number; sequence: number
  sources: { id: StationSecuritySourceId; nameId: string; cleared: boolean; nextRaidMs: number; raids: number; surveyed?: boolean; checkedExposure?: number }[]
  guard?: Deployment
  mission?: StationSecurityMission
  mission2?: StationSecurityMission
  templates?: SecurityTemplate[]
  raid?: { sourceId: StationSecuritySourceId; progressMs: number; result: StationSecurityResult; reinforced?: boolean }
  reports: StationSecurityReport[]
  /** 累计在外执行时间（毫秒），不读取财富或建筑等级。 */
  exposure: number
}
export interface StationSecurityHost {
  frontier?: boolean
  held?(mission: StationSecurityMission): boolean
  garrisonLoss?(id: StationSecuritySourceId, count:number): void
  ready(): boolean
  warningOnline(cellIndex?: number): boolean
  warningCell?(): number | undefined
  factor?(cellIndex: number, work: StationWork): number
  jointReady?(): boolean
  routeClearAvailable?(galaxyId: string): boolean
  routeCleared?(galaxyId: string, result: StationSecurityResult): void
  routePatrolAvailable?(galaxyId: string, shipIds?: readonly string[]): boolean
  routePatrolled?(galaxyId: string, result: StationSecurityResult): void
  routePatrolFailed?(galaxyId: string, reason: 'stock' | 'defeat' | 'stopped'): void
  budget?(shipIds: readonly string[], owned?: SecurityBattleOptions['owned']): CommandBudgetView
  guardSupplies?(shipIds: readonly string[]): { need: Record<string, number>; missing: Record<string, number>; damaged: string[] }
  team(id: string): { available: boolean; shipId: string; memberIds?: readonly number[] } | undefined
  /** 原子核对人员、队伍及实际船实例的跨岗位互斥，成功后同时锁定。 */
  claimTeams(ids: readonly string[]): boolean
  releaseTeams(ids: readonly string[]): void
  available(itemId: string): number
  take(bill: Readonly<Record<string, number>>): boolean
  settle(result: { reward: Record<string, number> }): void
  /** 必须由宿主调用既有战斗引擎；本模块只推进结果的真实耗时。 */
  resolve(teamIds: readonly string[], sourceId: StationSecuritySourceId, options: SecurityBattleOptions): StationSecurityResult
}
export const SECURITY_REASONS = ['invalid-action', 'busy', 'teams', 'source', 'cleared', 'facilities', 'supplies', 'unassigned',
  'paused', 'stopped', 'defeat', 'harassment', 'command-limit', 'command-standing', 'command-points', 'joint-locked'] as const
export type StationSecurityReason = typeof SECURITY_REASONS[number]
export type StationSecurityAction =
  | { kind: 'start'; teamIds: string[]; trainingShipIds?: string[]; sourceId?: string; routeGalaxyId?: string; missionKind: StationSecurityKind; interdict?: true; target?: SecuritySlot; route?: SecurityRoute }
  | import('./miningRoutes').StationMiningRoutePatrolAction
  | { kind: 'joint'; teamIds: string[]; secondTeamIds: string[]; sourceId: string }
  | { kind: 'guard'; teamIds: string[] } | { kind: 'stop'; target?: SecuritySlot } | { kind: 'unguard' }
  | { kind: 'pause' | 'resume'; target?: SecuritySlot | 'guard' }
  | { kind: 'save-template'; slot: number; teamIds: string[] }
  | { kind: 'delete-template'; slot: number }

export const integer = (n: unknown, max = Number.MAX_SAFE_INTEGER): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n <= max
export const identity = (id: unknown): id is string => typeof id === 'string' && id.length > 0 && id.length <= 128 && !['constructor', 'prototype'].includes(id) && /^[a-zA-Z0-9][a-zA-Z0-9_.:#-]*$/.test(id)
export const sourceId = (id: unknown): id is StationSecuritySourceId => STATION_SECURITY_SOURCES.some(source => source.id === id)
export const missionKind = (kind: unknown): kind is StationSecurityKind => kind === 'patrol' || kind === 'clear' || kind === 'escort'
export function createStationSecurity(): StationSecurity {
  return { version: 1, clockMs: 0, sequence: 0, sources: STATION_SECURITY_SOURCES.map(source =>
    ({ ...source, cleared: false, nextRaidMs: STATION_SECURITY_RAID_MS, raids: 0 })), reports: [], exposure: 0 }
}
