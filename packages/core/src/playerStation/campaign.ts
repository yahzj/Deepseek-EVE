import type { StationChronicleEntry, StationChronicleHost, StationFinaleSnapshot } from './chronicle'
import { STATION_GOAL_RESEARCH, STATION_GOAL_SOURCES } from './chronicle'
import { cleanChronicleFields } from './chronicleSave'
import { cleanVerification, type Verification, type Transfer } from './handoverRecord'
import type { PlayerStationGame } from './gameTypes'
import { STATION_INDEPENDENCE_PROSPERITY } from './prosperity'
import { researchCompleted } from './research'
import { STATION_SECURITY_JOB_MS } from './security'

export const STATION_STAGE_GOALS = ['settlement', 'industry', 'research', 'expansion', 'crew', 'logistics', 'security', 'defense'] as const
export { STATION_GOAL_RESEARCH, STATION_GOAL_SOURCES }
export type StationStageGoal = typeof STATION_STAGE_GOALS[number]
export interface StationCampaign {
  verification?: Verification
  version: 1
  achieved: StationStageGoal[]
  independent: boolean
  chronicle?: StationChronicleEntry[]
  receivingBatch?: number
  handover?: StationFinaleSnapshot
}
export interface StationCampaignHost {
  fulfilled(goal: StationStageGoal): boolean
  prosperity?(): number
  transfer?(): Transfer | undefined
  chronicle?: StationChronicleHost
}

export function stationGoalProved(g: PlayerStationGame, goal: StationStageGoal): boolean {
  switch (goal) {
    case 'settlement': return g.population.people.filter(person => person.status === 'resident').length >= 3
    case 'industry': return g.history.refiningPeak > 0 && g.history.manufacturingPeak > 0
    case 'research': return STATION_GOAL_RESEARCH.every(id => researchCompleted(g.research, id))
    case 'expansion': return g.development.expanded && ['power', 'life-support'].every(kind =>
      g.station.cells.some(cell => cell.kind === kind && (g.development.levels[cell.cellIndex] ?? 1) >= 2))
    case 'crew': return g.history.crewGrowthPeak > 0
    case 'logistics': return g.history.escortsReturned > 0
    case 'security': return STATION_GOAL_SOURCES.every(id => g.security.sources.some(source => source.id === id && source.cleared))
    case 'defense': return g.guardServiceMs >= STATION_SECURITY_JOB_MS || g.history.defensesWon > 0
  }
}

export function createStationCampaign(): StationCampaign { return { version: 1, independent: false, achieved: [], verification: { version: 1 } } }
export function reconcileStationCampaign(state: StationCampaign, host: StationCampaignHost): void {
  host.chronicle?.observe()
  for (const goal of STATION_STAGE_GOALS) if (!state.achieved.includes(goal) && host.fulfilled(goal)) state.achieved.push(goal)
  state.achieved.sort((a, b) => STATION_STAGE_GOALS.indexOf(a) - STATION_STAGE_GOALS.indexOf(b))
}
function eligible(state: StationCampaign, host: StationCampaignHost, prosperity: number) {
  if (!state.independent && prosperity >= STATION_INDEPENDENCE_PROSPERITY && host.chronicle) return host.transfer?.()
}
export function declareStationIndependence(state: StationCampaign, host: StationCampaignHost) {
  if (state.independent) return { ok: false, reason: 'completed' }
  reconcileStationCampaign(state, host)
  const transfer = eligible(state, host, host.prosperity?.() ?? 0)
  if (!transfer) return { ok: false, reason: 'requirements' }
  // 仅登记阶段成果，不改变声望、共享仓库、蓝图或其他系统的外交状态。
  state.handover = { ...host.chronicle!.snapshot(), transfer }
  state.independent = true
  return { ok: true }
}
export function stationCampaignView(state: StationCampaign, host: StationCampaignHost) {
  const goals = STATION_STAGE_GOALS.map(id => ({ id, achieved: state.achieved.includes(id), current: host.fulfilled(id) }))
  const prosperity = host.prosperity?.() ?? 0
  return { independent: state.independent, goals, prosperity, canDeclare: !!eligible(state, host, prosperity) }
}
export function cleanStationCampaign(value: unknown): StationCampaign {
  const invalid = (): never => { throw new Error('Invalid station campaign snapshot') }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid()
  const raw = value as StationCampaign
  if (raw.version !== 1 || typeof raw.independent !== 'boolean' || !Array.isArray(raw.achieved)
    || raw.achieved.some(id => !STATION_STAGE_GOALS.includes(id)) || new Set(raw.achieved).size !== raw.achieved.length
    || raw.independent && !raw.handover?.transfer && raw.achieved.length !== STATION_STAGE_GOALS.length) return invalid()
  return { version: 1, independent: raw.independent, achieved: [...raw.achieved], verification: cleanVerification(raw.verification), ...cleanChronicleFields(raw) }
}
