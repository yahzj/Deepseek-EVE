import { ammoTiersOf } from '../ammoTiers'
import { ammoIdFor } from '../combat/player/factors'
import { shipDisplayName } from '../instances'
import { shipSlotsWithPlugsOf } from '../plugs'
import { AMMO_TYPES } from '../ships/fitting/ammo'
import type { DamageType } from '../types'
import type { PlayerStationGameRuntime as Runtime } from './gameRuntime'
import type { StationSecurityResult } from './securityModel'
import { siegeCombatDetails, siegeTasks, type SiegeEncounter, type SiegeMark } from './siegeBattle'

export type DrillStage = Pick<SiegeEncounter, 'line' | 'round' | 'wave'>
export type DrillIssue = 'stock' | 'limit' | 'disabled' | 'timeout' | 'cannot-engage' | 'hull'
  | 'damage' | 'power' | 'rescue' | 'guard' | 'closed' | 'unknown'
export type DrillStatus = 'passed' | 'guard' | 'supplies' | 'defeat' | 'recovery'
export interface DrillWave {
  stage: DrillStage
  total: number
  able: number
  enemies: number
  destroyed: number
  targets: SiegeMark[]
  issue?: DrillIssue
}

export interface DrillReport {
  status: DrillStatus
  issue?: DrillIssue
  deployed: number
  destroyed: number
  last?: DrillWave
  firstSetback?: DrillWave
  stopped?: { stage: DrillStage; targets: SiegeMark[] }
  firstDisabled?: { stage: DrillStage; shipIds: string[]; ships: string[]; elapsedMs?: number }
  disabledFittings?: { id: string; name: string; high: number; mid: number; low: number; preferred: string[]; loaded: string[] }[]
  disabled: string[]
  budget: number
  initial: number
  remaining: number
  shortage?: ReturnType<typeof drillShortage>
  ammo: { id: string; selected: string[]; stock: number; left: number; used: number }[]
  other: Record<string, number>
  fallback: { stage: DrillStage; ship: string; from: string; to: string }[]
}

export function drillShortage(rt: Runtime, ships = rt.g.security.guard?.shipIds) {
  const load = ships && rt.securityHost.guardSupplies?.(ships)
  if (!load) return
  const need = Object.values(load.need).reduce((sum, n) => sum + n, 0)
  const { remaining, orders } = rt.g.siege
  if (!Object.keys(load.missing).length && need <= remaining) return
  return { need, missing: load.missing, remaining, budget: orders.budget }
}

export function drillAmmoDemand(rt: Runtime, includeRescue = false) {
  const { security, siege, crew } = rt.g
  const ids = new Set(security.guard?.shipIds)
  const { supply, trade, reserve, rescue } = siege.orders
  for (const teamId of [...supply, ...trade, ...reserve, ...(includeRescue ? rescue : [])]) {
    const ship = crew.teams.find(t => t.id === teamId && !t.archived)?.shipId
    if (ship) ids.add(ship)
  }
  return [...ids].flatMap(shipId => {
    if (!rt.state.fleet[shipId]) return []
    const load = rt.securityHost.guardSupplies?.([shipId])
    return Object.entries(load?.need ?? {}).flatMap(([id, need]) => {
      const type = rt.ctx.items.get(id)?.damageType
      return type && need > 0 ? [{ shipId, type, need }] : []
    })
  })
}

export type AmmoPair = readonly [string, string]

export function drillAmmoPairs(rt: Runtime): AmmoPair[] {
  const ships = drillAmmoDemand(rt)
  return AMMO_TYPES.flatMap(type => {
    const min = Math.min(...ships.filter(s => s.type === type).map(s => s.need))
    const tiers = ammoTiersOf(rt.ctx, type).filter(item => rt.host.available(item.id) >= min)
    return tiers.flatMap((a, i) => tiers.slice(i + 1).map(b => [a.id, b.id] as const))
  })
}

const watches = new WeakMap<Runtime, DrillWatch>()
export function drillWatch(rt: Runtime) { return watches.get(rt) }

function stageOf({ line, round, wave }: DrillStage): DrillStage {
  return { line, round: round + 1, wave: wave + 1 }
}

export class DrillWatch {
  private readonly report: DrillReport
  private firstAt = Infinity
  private readonly preferences = new Map<string, Set<string>>()
  private setbackAt = Infinity

  constructor(private readonly rt: Runtime) {
    const { state, ctx, g } = rt
    const { orders, remaining } = g.siege
    const selected = new Map<string, string[]>()
    for (const { type, shipId } of drillAmmoDemand(rt, true)) {
      for (const item of ammoTiersOf(ctx, type)) if (!selected.has(item.id)) selected.set(item.id, [])
      const id = ammoIdFor(state, ctx, shipId, type)
      selected.get(id)?.push(shipDisplayName(state, ctx, shipId))
      if (!this.preferences.has(shipId)) this.preferences.set(shipId, new Set())
      this.preferences.get(shipId)!.add(id)
    }
    this.report = { status: 'guard', deployed: 0, destroyed: 0, disabled: [], budget: orders.budget,
      initial: remaining, remaining, other: {}, fallback: [], ammo: [...selected].map(([id, ships]) =>
        ({ id, selected: ships, stock: rt.host.available(id), left: 0, used: 0 })) }
    watches.set(rt, this)
  }

  stopped(order: SiegeEncounter, shortShips?: string[]) {
    this.report.stopped = { stage: stageOf(order), targets: siegeTasks(order).map(t => ({ role: t.role! })) }
    if (shortShips) this.report.shortage = drillShortage(this.rt, shortShips)
  }

  record(order: DrillStage, enemies: number, result: StationSecurityResult) {
    const { state, ctx, g } = this.rt, report = this.report
    const near = order.line === 'near' || order.line === 'final'
    const stage = stageOf(order)
    if (!result.siege) return
    const e = result.siege, detail = siegeCombatDetails(e)
    const name = (id: string) => shipDisplayName(state, ctx, id)
    for (const { shipId, ids } of detail?.loads ?? []) {
      for (const [family, to] of Object.entries(ids)) {
        const from = ammoIdFor(state, ctx, shipId, family as DamageType)
        if (to !== from && !report.fallback.some(f => f.from === from && f.to === to))
          report.fallback.push({ stage, ship: name(shipId), from, to })
      }
    }
    const issue = e.disabled.length ? 'disabled' : result.outcome === 'defeat' ? detail?.escape ?? 'unknown' : undefined
    const wave: DrillWave = { stage, enemies, destroyed: result.destroyed ?? 0, targets: e.targets,
      total: e.fleet.length, able: e.fleet.length - e.disabled.length, issue }
    if (near) report.last = wave
    const start = g.security.clockMs, end = start + result.durationMs
    if ((issue || e.targets.some(t => t.completedMs !== undefined)) && end < this.setbackAt) {
      this.setbackAt = end
      report.firstSetback = wave
    }
    if (e.disabled.length) {
      const times = e.disabled.map(id => detail?.down[id])
      const elapsedMs = times.every(t => t !== undefined) ? Math.min(...times) : undefined
      const at = start + (elapsedMs ?? result.durationMs)
      const lost = e.disabled.filter((_, i) => elapsedMs === undefined || times[i] === elapsedMs)
      report.disabled.push(...e.disabled.map(name))
      if (at < this.firstAt) {
        this.firstAt = at
        report.firstDisabled = { stage, shipIds: lost, ships: lost.map(name), elapsedMs }
        report.disabledFittings = lost.flatMap(id => {
          const ship = state.fleet[id]
          if (!ship) return []
          const slots = shipSlotsWithPlugsOf(state, ctx, id)
          const empty = (rack: keyof typeof slots) => Math.max(0, slots[rack] - ship.fitted[rack].filter(Boolean).length)
          const load = detail?.loads.find(l => l.shipId === id)?.ids
          const loaded = Object.values(load ?? {}).filter((x): x is string => !!x)
          return [{ id, name: name(id), high: empty('high'), mid: empty('mid'), low: empty('low'),
            preferred: [...this.preferences.get(id) ?? []], loaded }]
        })
      }
    }
  }

  finish(status: DrillStatus, recovery?: DrillIssue): DrillReport {
    const { g, ctx, host } = this.rt, { siege } = g
    const r = this.report
    watches.delete(this.rt)
    r.status = status
    r.deployed = siege.war.deployed
    r.destroyed = siege.war.destroyed
    r.remaining = siege.remaining
    for (const row of r.ammo) {
      row.left = host.available(row.id)
      row.used = siege.spent[row.id] ?? 0
    }
    r.ammo = r.ammo.filter(a => a.stock || a.left || a.used || a.selected.length)
    r.other = Object.fromEntries(Object.entries(siege.spent).filter(([id]) => ctx.items.get(id)?.kind !== 'ammo'))
    if (status === 'recovery' && (!recovery || recovery === 'guard')) r.shortage = drillShortage(this.rt)
    if (r.shortage) r.issue = Object.keys(r.shortage.missing).length ? 'stock' : 'limit'
    else if (status === 'recovery') r.issue = recovery ?? 'unknown'
    else if (status === 'guard') r.issue = 'guard'
    else if (status !== 'passed') r.issue = r.last?.issue ?? 'unknown'
    return r
  }
}
