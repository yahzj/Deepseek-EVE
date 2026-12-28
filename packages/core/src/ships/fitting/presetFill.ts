import type { CommandResult, CoreBlockReason } from '../../engine'
import { fitPresetJobs, fitPresetsOf } from '../../fitPresets'
import { fleetDefOf, shipDisplayName } from '../../instances'
import { isRackModule, rackOf } from '../../labels'
import { marketGoodOf } from '../../market/access'
import { shipSlotsWithPlugsOf } from '../../plugs'
import { shipOperationBlockReason } from '../../shipActionPolicy'
import { addLog, shipLockedReason, type GameState } from '../../state'
import type { FittedModules, RackSlot, SimContext } from '../../types'
import { fitModule } from './commands'
import { cpuBudgetOf, droneCpuUsed, fittedCpuUsed } from './cpu'
import { countModule, ownedModuleCount, removeModule } from './stock'

interface FillSlot {
  rack: RackSlot
  index: number
  moduleId: string
  status: 'occupied' | 'outside' | 'invalid' | 'empty' | 'install' | 'missing' | 'blocked'
  reason?: CommandResult
}

interface FillShip {
  shipId: string
  name: string
  current: FittedModules
  plugs: string[]
  droneLoad: Record<string, number>
  selected: boolean
  selectable: boolean
  blocked: CoreBlockReason | null
  slots: FillSlot[]
  installed: number
  cpuBefore: number
  cpuAfter: number
  budget: number
}

interface FillStock {
  moduleId: string
  available: number
  mounted: number
  used: number
  missing: number
  unitPrice: number | null
}

export interface FitFillPreview {
  defId: string
  index: number
  name: string
  ships: FillShip[]
  stock: FillStock[]
  changed: number
  installed: number
  missing: number
  referenceTotal: number
  unpriced: number
}

function copyRacks(fitted: FittedModules): FittedModules {
  return { high: [...fitted.high], mid: [...fitted.mid], low: [...fitted.low] }
}

function planFill(state: GameState, ctx: SimContext, defId: string, index: number, selected?: readonly string[]) {
  const preset = fitPresetsOf(state, defId)[index]
  if (!preset || !Number.isInteger(index) || !ctx.ships.has(defId)) return null
  const jobs = fitPresetJobs(preset, ctx)
  const selection = selected && new Set(selected)
  const draft: GameState = { ...state, fleet: { ...state.fleet }, moduleBay: { ...state.moduleBay }, logs: [] }
  const stock = new Map<string, FillStock>()
  const preview: FitFillPreview = {
    defId, index, name: preset.name, ships: [], stock: [], changed: 0,
    installed: 0, missing: 0, referenceTotal: 0, unpriced: 0,
  }
  for (const { moduleId } of jobs) {
    if (stock.has(moduleId) || !ctx.modules.has(moduleId)) continue
    const available = countModule(state, moduleId)
    const price = marketGoodOf(ctx, 'module', moduleId)?.basePrice ?? 0
    stock.set(moduleId, {
      moduleId, available, mounted: ownedModuleCount(state, moduleId) - available,
      used: 0, missing: 0, unitPrice: price > 0 ? price : null,
    })
  }
  preview.stock = [...stock.values()]
  for (const [shipId, ship] of Object.entries(state.fleet)) {
    const def = fleetDefOf(state, ctx, shipId)
    if (def?.id !== defId) continue
    const capacity = shipSlotsWithPlugsOf(state, ctx, shipId)
    const blocked = shipOperationBlockReason(state, ctx, shipId, 'configure')
    const lock = !blocked && shipLockedReason(state, shipId)
    const slots = jobs.map((job): FillSlot => {
      const { rack, index, moduleId } = job
      const module = ctx.modules.get(moduleId)
      if (index >= capacity[rack]) return { ...job, status: 'outside' }
      if (ship.fitted[rack][index]) return { ...job, status: 'occupied' }
      if (!module || !isRackModule(module) || rackOf(module) !== rack) return { ...job, status: 'invalid' }
      return { ...job, status: 'empty' }
    })
    const selectable = !blocked && !lock && slots.some(slot => slot.status === 'empty')
    const droneCpu = droneCpuUsed(ship.droneLoad, ctx)
    const cpuBefore = fittedCpuUsed(ship.fitted, ctx, def) + droneCpu
    const row: FillShip = {
      shipId, name: shipDisplayName(state, ctx, shipId), slots,
      current: copyRacks(ship.fitted), plugs: [...(ship.plugs ?? [])], droneLoad: { ...ship.droneLoad },
      selectable, selected: selectable && (!selection || selection.has(shipId)),
      blocked: blocked ?? (lock ? { error: lock } : null), installed: 0,
      cpuBefore, cpuAfter: cpuBefore, budget: cpuBudgetOf(state, ctx, shipId),
    }
    preview.ships.push(row)
    if (!row.selected) continue
    const fitted = copyRacks(ship.fitted)
    draft.fleet[shipId] = { ...ship, fitted }
    for (const slot of slots) {
      if (slot.status !== 'empty') continue
      const { moduleId, rack, index } = slot
      const item = stock.get(moduleId)!
      if (!(countModule(draft, moduleId) >= 1)) {
        slot.status = 'missing'
        item.missing++
        preview.missing++
        continue
      }
      const result = fitModule(draft, moduleId, ctx, { shipId, rack, index })
      if (!result.ok) {
        slot.status = 'blocked'
        slot.reason = result
        continue
      }
      slot.status = 'install'
      row.installed++
      item.used++
      preview.installed++
      if (item.unitPrice === null) preview.unpriced++
      else preview.referenceTotal += item.unitPrice
    }
    if (row.installed) {
      preview.changed++
      row.cpuAfter = fittedCpuUsed(fitted, ctx, def) + droneCpu
      row.budget = cpuBudgetOf(draft, ctx, shipId)
    }
  }
  return { preview, draft }
}

export function previewFitFill(state: GameState, ctx: SimContext, defId: string, index: number,
  selected?: readonly string[]): FitFillPreview | null {
  return planFill(state, ctx, defId, index, selected)?.preview ?? null
}

export function applyFitFill(state: GameState, ctx: SimContext, expected: FitFillPreview): CommandResult {
  const selected = expected.ships.filter(row => row.selected).map(row => row.shipId)
  const plan = planFill(state, ctx, expected.defId, expected.index, selected)
  if (!plan || JSON.stringify(plan.preview) !== JSON.stringify(expected)) {
    return { ok: false, errorId: 'core.fitFill.001' }
  }
  const { preview, draft } = plan
  if (!preview.installed) return { ok: false, errorId: 'core.fitFill.002' }
  for (const row of preview.ships) {
    if (row.installed) state.fleet[row.shipId]!.fitted = draft.fleet[row.shipId]!.fitted
  }
  for (const item of preview.stock) {
    if (item.used) removeModule(state, item.moduleId, item.used)
  }
  addLog(state, 'fleet', '', 'core.fitFill.003', { p1: preview.name, p2: preview.changed, p3: preview.installed })
  return { ok: true }
}
