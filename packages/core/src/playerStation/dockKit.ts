import { cargoUnitM3 } from '../inventory'
import type { PlayerStationGameRuntime as Runtime } from './gameRuntime'
import { matchesKit, REFIT_KIT, type DockKit, type DockResult } from './dockModel'
import { dockLoad, dockSupply } from './dockRecipes'
import { researchCompleted } from './research'
import { workshopReserve } from './workshopReserve'

function bound(rt: Runtime, kit: DockKit) {
  return matchesKit(rt.g, kit) && kit.teamIds.every((id, i) =>
    rt.g.crew.teams.some(team => team.id === id && !team.archived && team.shipId === kit.shipIds[i]))
}

export function kitCommand(rt: Runtime, action: Record<string, unknown>): DockResult {
  const { g } = rt
  const { kind, template, itemId, target, limit } = action
  if (!researchCompleted(g.research, 'station-kit')) return { ok: false, reason: 'research' }
  const kits = g.dock?.kits ?? []
  if (kind === 'kit-stop') {
    const index = kits.findIndex(k => k.slot === template && k.itemId === itemId)
    if (index < 0) return { ok: false, reason: 'no-run' }
    kits.splice(index, 1)
    if (!kits.length) delete g.dock!.kits
    return { ok: true }
  }
  const team = g.security.templates?.find(t => t.slot === template)
  const item = typeof itemId === 'string' && dockSupply(rt.ctx, itemId)
  if (!team?.shipIds.length || action.confirm !== true || !item || !(cargoUnitM3(rt.state, item) > 0)
    || typeof target !== 'number' || !Number.isSafeInteger(target) || target < 1
    || typeof limit !== 'number' || !Number.isSafeInteger(limit) || limit < 1) return { ok: false, reason: 'invalid-action' }
  const kit: DockKit = { ...structuredClone(team), itemId: item.id, target, limit, remaining: team.shipIds.map(() => limit) }
  if (!bound(rt, kit) || team.shipIds.some(id => !rt.state.fleet[id] || id === rt.state.shipId)) return { ok: false, reason: 'ship' }
  if (kits.some(k => k.itemId === itemId && k.shipIds.some(s => team.shipIds.includes(s)))) return { ok: false, reason: 'busy' }
  const dock = g.dock ??= { runs: [] }
  dock.kits = [...kits, kit]
  return { ok: true }
}

export function kitView(rt: Runtime) {
  if (!researchCompleted(rt.g.research, 'station-kit')) return
  const kits = rt.g.dock?.kits ?? []
  return {
    templates: (rt.g.security.templates ?? []).map(t => ({ ...t, valid: t.shipIds.every((id, i) =>
      rt.state.fleet[id] && id !== rt.state.shipId && rt.g.crew.teams.some(team =>
        team.id === t.teamIds[i] && team.shipId === id && !team.archived)) })),
    kits: kits.map(k => ({ ...k, waiting: k.remaining.filter(n => n > 0).length })),
  }
}

export function scheduleKits(rt: Runtime, start: (shipId: string, kit: DockKit, limit: number) => number) {
  const { g } = rt
  const dock = g.dock
  if (!dock?.kits || !researchCompleted(g.research, 'station-kit')) return
  const kits = dock.kits.filter(k => bound(rt, k))
  if (!kits.length) { delete dock.kits; return }
  dock.kits = kits
  const { mission, mission2 } = g.security
  for (const kit of kits) {
    for (const [index, shipId] of kit.shipIds.entries()) {
      if (mission?.shipIds.includes(shipId) || mission2?.shipIds.includes(shipId)) {
        kit.remaining[index] = kit.limit
        continue
      }
      const left = kit.remaining[index]
      if (!left || g.siege.closed || g.frontier.disruption?.service === 'berth' || !rt.shipFree(shipId)
        || g.sourceShips?.includes(shipId) || g.population.plan?.shipId === shipId) continue
      const load = dockLoad(rt, shipId, kit.itemId, kit.target, left)
      if (!load) continue
      if (load.aboard >= kit.target) { kit.remaining[index] = 0; continue }
      if (load.blocked || !rt.ready()) continue
      const keep = workshopReserve(rt, kit.itemId, kit.itemId === REFIT_KIT ? dock.militaryReserve : 0)
      const count = Math.min(load.count, load.stock - keep)
      if (count < 1) continue
      const spent = start(shipId, kit, count)
      if (spent > 0) kit.remaining[index] = load.aboard + spent >= kit.target ? 0 : left - spent
    }
  }
}
