import { advanceIndustry, cleanIndustry, industryBill, industryBlock, industryCommand, industryNextEvent, industryPlan,
  industryRequests, industryView, validIndustryPlan, reconcileIndustry, shiftPhases, type ShiftPhase, type IndustryAddress, type IndustryControl, type IndustryLine,
  type IndustryPlan, type IndustryReason, type IndustryRun, type StationIndustryHost } from './industryLines'

export interface StationManufacturingRecipe {
  cycleMs: number
  input: Record<string, number>
  output: Record<string, number>
  equipment?: true
}
export interface StationManufacturingRun extends IndustryRun, StationManufacturingRecipe {
  blueprintId: string
}
export interface StationManufacturing { version: 1; runs: StationManufacturingRun[] }
export interface StationManufacturingHost extends StationIndustryHost {
  /** 宿主复用既有主控制造参数；派工后锁定整份单批配方。 */
  recipe(blueprintId: string): StationManufacturingRecipe | undefined
}
export type StationManufacturingAction = IndustryControl
  | (IndustryAddress & IndustryPlan & { kind: 'assign'; personIndex: number; blueprintId: string })
export type StationManufacturingReason = IndustryReason

export function createStationManufacturing(): StationManufacturing { return { version: 1, runs: [] } }
function line(run: StationManufacturingRun): IndustryLine<StationManufacturingRun> {
  return { run, input: run.input, output: run.output, work: run.equipment ? 'equipment' : 'make' }
}
export function stationManufacturingBlock(run: StationManufacturingRun, host: StationManufacturingHost): StationManufacturingReason | undefined {
  return industryBlock(line(run), host)
}
export function reconcileStationManufacturing(state: StationManufacturing, host: StationManufacturingHost, phase: ShiftPhase) {
  if (state.runs.some(run => run.shortage)) reconcileIndustry(state.runs.map(line), host, phase)
}
export function stationManufacturingCommand(state: StationManufacturing, host: StationManufacturingHost, action: StationManufacturingAction, deferShifts = false) {
  const result = industryCommand(state.runs, host, action, () => {
    if (action.kind !== 'assign' || typeof action.blueprintId !== 'string' || !action.blueprintId.trim()) return 'recipe'
    const { cellIndex, personIndex, blueprintId } = action
    const recipe = host.recipe(blueprintId)
    if (!recipe || !Number.isSafeInteger(recipe.cycleMs) || recipe.cycleMs < 1 || !industryBill(recipe.input) || !industryBill(recipe.output)
      || recipe.equipment !== undefined && recipe.equipment !== true) return 'recipe'
    const plan = industryPlan(action, recipe.output)
    if (!validIndustryPlan({ ...plan, reserve: action.reserve }, recipe.input, recipe.output, false)) return 'batches'
    return { cellIndex, personIndex, blueprintId, ...plan, cycleMs: recipe.cycleMs,
      input: { ...recipe.input }, output: { ...recipe.output }, ...(recipe.equipment ? { equipment: true as const } : {}),
      progressMs: 0, batchesDone: 0, paused: false }
  })
  if (result.ok && !deferShifts) for (const phase of shiftPhases) reconcileStationManufacturing(state, host, phase)
  return result
}
export function stationManufacturingRequests(state: StationManufacturing, host: StationManufacturingHost) {
  return industryRequests(state.runs.map(line), host)
}
export function stationManufacturingNextEventMs(state: StationManufacturing, host: StationManufacturingHost): number {
  return industryNextEvent(state.runs.map(line), host)
}
export function advanceStationManufacturing(state: StationManufacturing, host: StationManufacturingHost, deltaMs: number, deferShifts = false): void {
  advanceIndustry(state.runs.map(line), host, deltaMs, 'manufacturing', deferShifts)
}
export function stationManufacturingView(state: StationManufacturing, host: StationManufacturingHost) {
  const view = industryView(state.runs.map(line), host)
  return { ...view, runs: view.runs.map(run => ({ ...run, available: run.stock })) }
}
export function cleanStationManufacturing(value: unknown): StationManufacturing {
  return cleanIndustry(value, 'manufacturing', (entry, run, invalid) => {
    const { blueprintId, input, output, equipment } = entry
    if (typeof blueprintId !== 'string' || !blueprintId.trim() || !industryBill(input) || !industryBill(output)
      || equipment !== undefined && equipment !== true || !validIndustryPlan(run, input, output, false)) return invalid()
    return { ...run, blueprintId, input: { ...input }, output: { ...output }, ...(equipment ? { equipment } : {}) }
  })
}
