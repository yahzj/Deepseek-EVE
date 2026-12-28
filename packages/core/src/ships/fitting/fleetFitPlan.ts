import type { GameState } from '../../state'
import type { CommandResult } from '../../engine'
import type { SimContext } from '../../types'
import { fleetDefOf } from '../../instances'
import { combatRosterOf } from '../../combat/command/roster'
import { commandBudgetOf } from '../../combat/command/rules'
import { shipActuallyDocked, shipOperationBlockReason } from '../../shipActionPolicy'
import { changeShip } from '../../shipyard'
import { notePreparationSquad } from '../../preparationSquads'
import { clearDroneLoad, unfitAllModules } from '../../fitPresets'
import { installPlug, shipSlotsWithPlugsOf } from '../../plugs'
import { fitModule } from './commands'
import { adjustDroneLoad } from './drones'
import { setAmmoTier, AMMO_TYPES } from './ammo'
import { cpuBudgetOf, fittedCpuUsed, droneCpuUsed } from '../../equipmentCpu'
import { FLEET_FIT_RACKS, fleetFitError, parseFleetFitFile, type FleetFitFile } from './fleetFitFile'

export interface FleetFitStockRow {
  id: string
  kind: 'module' | 'plug' | 'drone'
  needed: number
  available: number
  missing: number
}
export interface FleetFitTarget {
  shipId: string
  candidates: string[]
}
export interface FleetFitPlan {
  ok: boolean
  targets: FleetFitTarget[]
  stock: FleetFitStockRow[]
  issues: Array<CommandResult & { index?: number }>
  newPlugs: Array<{ shipId: string; moduleId: string }>
  confirmationKey: string
}

function counts(ids: readonly string[]): Map<string, number> {
  const out = new Map<string, number>()
  for (const id of ids) out.set(id, (out.get(id) ?? 0) + 1)
  return out
}

function missingPlugs(have: readonly string[], want: readonly string[]): string[] | null {
  const rest = counts(want)
  for (const id of have) {
    const n = rest.get(id) ?? 0
    if (!n) return null
    rest.set(id, n - 1)
  }
  return [...rest].flatMap(([id, n]) => Array<string>(n).fill(id))
}

function ready(state: GameState, ctx: SimContext, id: string): CommandResult | null {
  const blocked = shipOperationBlockReason(state, ctx, id, 'configure')
  if (blocked) return { ok: false, ...blocked }
  return shipActuallyDocked(state, ctx, id) ? null : fleetFitError('002')
}

function selectTargets(state: GameState, ctx: SimContext, file: FleetFitFile, selected?: readonly string[]): FleetFitTarget[] {
  const preferred = [...new Set([...combatRosterOf(state), ...Object.keys(state.fleet)])]
  const targets = file.ships.map(template => {
    const candidates = preferred.filter(id => fleetDefOf(state, ctx, id)?.id === template.defId)
    return { shipId: '', candidates }
  })
  if (selected) return targets.map((target, index) => ({ ...target, shipId: selected[index] ?? '' }))
  const compatible = targets.map((target, index) => target.candidates.flatMap(id => {
    const extra = missingPlugs(state.fleet[id]?.plugs ?? [], file.ships[index]!.plugs)
    return extra !== null && !ready(state, ctx, id) ? [{ id, count: extra.length }] : []
  }).sort((a, b) => a.count - b.count).map(row => row.id))
  const owners = new Map<string, number>()
  // 增广匹配为后续受限装配腾出兼容舰船，避免逐行贪心误报插件冲突。
  function assign(index: number, visited: Set<string>): boolean {
    const choices = compatible[index]!
    for (const id of [...choices.filter(id => !owners.has(id)), ...choices.filter(id => owners.has(id))]) {
      if (visited.has(id)) continue
      visited.add(id)
      const owner = owners.get(id)
      if (owner === undefined || assign(owner, visited)) {
        owners.set(id, index)
        targets[index]!.shipId = id
        return true
      }
    }
    return false
  }
  targets.forEach((_, index) => assign(index, new Set()))
  const used = new Set(owners.keys())
  for (const target of targets) if (!target.shipId) {
    target.shipId = target.candidates.find(id => !used.has(id)) ?? ''
    if (target.shipId) used.add(target.shipId)
  }
  return targets
}

function stageFits(staged: GameState, ctx: SimContext, file: FleetFitFile, plan: FleetFitPlan): void {
  for (const { shipId } of plan.targets) {
    clearDroneLoad(staged, ctx, shipId)
    const result = unfitAllModules(staged, ctx, shipId, true)
    if (!result.ok) { plan.issues.push(result); return }
  }
  for (const [index, template] of file.ships.entries()) {
    const shipId = plan.targets[index]!.shipId
    const fail = (result: CommandResult): boolean => {
      if (!result.ok) plan.issues.push({ ...result, index })
      return !result.ok
    }
    for (const { moduleId } of plan.newPlugs.filter(row => row.shipId === shipId)) {
      if (fail(installPlug(staged, ctx, moduleId, shipId))) return
    }
    const slots = shipSlotsWithPlugsOf(staged, ctx, shipId)
    const jobs: Array<{ rack: typeof FLEET_FIT_RACKS[number]; index: number; moduleId: string }> = []
    for (const rack of FLEET_FIT_RACKS) {
      if (template.fitted[rack].slice(slots[rack]).some(id => id !== null)) {
        plan.issues.push({ ...fleetFitError('006'), index }); return
      }
      template.fitted[rack].forEach((moduleId, slot) => { if (moduleId) jobs.push({ rack, index: slot, moduleId }) })
    }
    jobs.sort((a, b) => (ctx.modules.get(b.moduleId)?.cpuBonus ?? 0) - (ctx.modules.get(a.moduleId)?.cpuBonus ?? 0))
    for (const job of jobs) if (fail(fitModule(staged, job.moduleId, ctx, { rack: job.rack, index: job.index, shipId }))) return
    for (const [droneId, count] of Object.entries(template.droneLoad)) {
      if (fail(adjustDroneLoad(staged, ctx, droneId, count, shipId))) return
    }
    const fitted = staged.fleet[shipId]!
    const used = fittedCpuUsed(fitted.fitted, ctx, fleetDefOf(staged, ctx, shipId)) + droneCpuUsed(fitted.droneLoad, ctx)
    const budget = cpuBudgetOf(staged, ctx, shipId)
    if (used > budget) {
      fail({ ok: false, errorId: 'core.equipment.032', errorParams: { p1: used, p2: budget } }); return
    }
    for (const type of AMMO_TYPES) if (fail(setAmmoTier(staged, ctx, type, template.ammoPref[type] ?? null, shipId))) return
  }
  const ids = plan.targets.map(target => target.shipId)
  if (ids[0] !== staged.shipId) {
    const result = changeShip(staged, ids[0]!, ctx)
    if (!result.ok) { plan.issues.push(result); return }
  }
  notePreparationSquad(staged, 'combat', ids, ctx)
}

function prepare(state: GameState, ctx: SimContext, file: FleetFitFile, selected?: readonly string[]): { plan: FleetFitPlan; staged?: GameState } {
  const plan: FleetFitPlan = { ok: false, targets: [], stock: [], issues: [], newPlugs: [], confirmationKey: '' }
  const parsed = parseFleetFitFile(JSON.stringify(file), ctx)
  if (!parsed.ok) { plan.issues.push(parsed); return { plan } }
  file = parsed.file
  plan.targets = selectTargets(state, ctx, file, selected)
  const currentBlocked = ready(state, ctx, state.shipId)
  if (currentBlocked) plan.issues.push(currentBlocked)
  if (state.pendingStationActivity || state.encounter.active || state.departure) plan.issues.push(fleetFitError('002'))
  const picked = new Set<string>()
  const modules = new Map(Object.entries(state.moduleBay))
  const drones = new Map(Object.entries(state.warehouse.items))
  const required = new Map<string, { kind: FleetFitStockRow['kind']; count: number }>()
  const need = (id: string, kind: FleetFitStockRow['kind'], count = 1) => {
    required.set(id, { kind, count: (required.get(id)?.count ?? 0) + count })
  }
  for (const [index, template] of file.ships.entries()) {
    for (const rack of FLEET_FIT_RACKS) for (const id of template.fitted[rack]) if (id) need(id, 'module')
    for (const [id, count] of Object.entries(template.droneLoad)) need(id, 'drone', count)
    for (const id of template.plugs) need(id, 'plug')
    const { shipId, candidates } = plan.targets[index]!
    if (!shipId || !candidates.includes(shipId)) { plan.issues.push({ ...fleetFitError('003'), index }); continue }
    if (picked.has(shipId)) { plan.issues.push({ ...fleetFitError('004'), index }); continue }
    picked.add(shipId)
    const blocked = ready(state, ctx, shipId)
    if (blocked) { plan.issues.push({ ...blocked, index }); continue }
    const ship = state.fleet[shipId]!
    for (const rack of FLEET_FIT_RACKS) for (const id of ship.fitted[rack]) if (id) modules.set(id, (modules.get(id) ?? 0) + 1)
    for (const [id, count] of Object.entries(ship.droneLoad ?? {})) drones.set(id, (drones.get(id) ?? 0) + count)
    const missing = missingPlugs(ship.plugs ?? [], template.plugs)
    if (missing === null) plan.issues.push({ ...fleetFitError('005'), index })
    else {
      for (const id of ship.plugs ?? []) modules.set(id, (modules.get(id) ?? 0) + 1)
      for (const moduleId of missing) plan.newPlugs.push({ shipId, moduleId })
    }
  }
  plan.stock = [...required].map(([id, row]) => {
    const available = (row.kind === 'drone' ? drones : modules).get(id) ?? 0
    return { id, kind: row.kind, needed: row.count, available, missing: Math.max(0, row.count - available) }
  })
  plan.confirmationKey = JSON.stringify(plan.newPlugs)
  if (plan.stock.some(row => row.missing > 0)) plan.issues.push(fleetFitError('007'))
  if (plan.issues.length) return { plan }
  const budget = commandBudgetOf(state, ctx, plan.targets.map(target => target.shipId))
  if (!budget.ok) { plan.issues.push(budget); return { plan } }
  const staged = structuredClone(state)
  stageFits(staged, ctx, file, plan)
  plan.ok = plan.issues.length === 0
  return { plan, ...(plan.ok ? { staged } : {}) }
}

export function fleetFitPlan(state: GameState, ctx: SimContext, file: FleetFitFile, selected?: readonly string[]): FleetFitPlan {
  return prepare(state, ctx, file, selected).plan
}

export function applyFleetFitFile(state: GameState, ctx: SimContext, file: FleetFitFile, selected: readonly string[], pluginConsent?: string): CommandResult {
  const { plan, staged } = prepare(state, ctx, file, selected)
  if (!plan.ok || !staged) return plan.issues[0] ?? fleetFitError('001')
  if (plan.newPlugs.length && pluginConsent !== plan.confirmationKey) return fleetFitError('008')
  Object.assign(state, staged)
  return { ok: true }
}
