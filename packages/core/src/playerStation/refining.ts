import { advanceIndustry, cleanIndustry, industryBill, industryBlock, industryCommand, industryNextEvent, industryPlan,
  industryRequests, industryView, validIndustryPlan, reconcileIndustry, shiftPhases, type ShiftPhase, type IndustryAddress, type IndustryControl, type IndustryLine,
  type IndustryPlan, type IndustryReason, type IndustryRun, type StationIndustryHost } from './industryLines'

export interface StationRefineryRun extends IndustryRun {
  itemId: string
  batchUnits: number
}
export interface StationRefining { version: 1; runs: StationRefineryRun[] }
export interface StationRefiningHost extends StationIndustryHost {
  /** 必须复用现有手动精炼参数与产出单点，不另造人类倍率。 */
  recipe(itemId: string): { batchUnits: number; cycleMs: number } | undefined
  output(itemId: string, batchUnits: number): Record<string, number>
}
export type StationRefiningAction = IndustryControl
  | (IndustryAddress & IndustryPlan & { kind: 'assign'; personIndex: number; itemId: string })
export type StationRefiningReason = IndustryReason

export function createStationRefining(): StationRefining { return { version: 1, runs: [] } }

function line(run: StationRefineryRun, host: StationRefiningHost): IndustryLine<StationRefineryRun> {
  return { run, input: { [run.itemId]: run.batchUnits }, output: host.output(run.itemId, run.batchUnits), work: 'refine' }
}

export function stationRefiningBlock(run: StationRefineryRun, host: StationRefiningHost): StationRefiningReason | undefined {
  return industryBlock(line(run, host), host)
}
export function reconcileStationRefining(state: StationRefining, host: StationRefiningHost, phase: ShiftPhase) {
  if (state.runs.some(run => run.shortage)) reconcileIndustry(state.runs.map(run => line(run, host)), host, phase)
}
export function stationRefiningCommand(state: StationRefining, host: StationRefiningHost, action: StationRefiningAction, deferShifts = false) {
  const result = industryCommand(state.runs, host, action, () => {
    if (action.kind !== 'assign' || typeof action.itemId !== 'string' || !action.itemId.trim()) return 'recipe'
    const { cellIndex, personIndex, itemId } = action
    const recipe = host.recipe(itemId)
    if (!recipe || !Number.isSafeInteger(recipe.batchUnits) || recipe.batchUnits < 1 || !Number.isSafeInteger(recipe.cycleMs) || recipe.cycleMs < 1) return 'recipe'
    const { batchUnits, cycleMs } = recipe, output = host.output(itemId, batchUnits)
    if (!industryBill(output)) return 'recipe'
    const plan = industryPlan(action, output)
    if (!validIndustryPlan({ ...plan, reserve: action.reserve }, { [itemId]: batchUnits }, output, true)) return 'batches'
    return { cellIndex, personIndex, itemId, batchUnits, cycleMs, ...plan, progressMs: 0, batchesDone: 0, paused: false }
  })
  if (result.ok && !deferShifts) for (const phase of shiftPhases) reconcileStationRefining(state, host, phase)
  return result
}
export function stationRefiningRequests(state: StationRefining, host: StationRefiningHost) {
  return industryRequests(state.runs.map(run => line(run, host)), host)
}
export function stationRefiningNextEventMs(state: StationRefining, host: StationRefiningHost): number {
  return industryNextEvent(state.runs.map(run => line(run, host)), host)
}
export function advanceStationRefining(state: StationRefining, host: StationRefiningHost, deltaMs: number, deferShifts = false): void {
  advanceIndustry(state.runs.map(run => line(run, host)), host, deltaMs, 'refining', deferShifts)
}
export function stationRefiningView(state: StationRefining, host: StationRefiningHost) {
  const view = industryView(state.runs.map(run => line(run, host)), host)
  return { ...view, runs: view.runs.map(run => ({ ...run, available: run.stock[run.itemId] })) }
}
export function cleanStationRefining(value: unknown): StationRefining {
  return cleanIndustry(value, 'refining', (entry, run, invalid) => {
    const { itemId, batchUnits } = entry
    if (typeof itemId !== 'string' || !itemId.trim() || typeof batchUnits !== 'number'
      || !Number.isSafeInteger(batchUnits) || batchUnits < 1
      || !validIndustryPlan(run, { [itemId]: batchUnits }, run.targetItemId ? { [run.targetItemId]: 1 } : {}, true)) return invalid()
    return { ...run, itemId, batchUnits }
  })
}
