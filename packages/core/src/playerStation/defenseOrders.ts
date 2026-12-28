import type { DamageType } from '../types'
import { ammoTiersOf } from '../ammoTiers'
import { ammoIdFor } from '../combat/player/factors'
import { markCrewDuty } from './crew'
import type { PlayerStationGameRuntime as Runtime } from './gameRuntime'
import { stationSecurityPreview, identity } from './security'
import { SECURITY_SLOTS } from './securityModel'
import { researchCompleted } from './research'
import { recentWaves, validCondition, validReliefPoint, type WavePoint } from './defenseModel'
import { associationSailing } from './associationModel'
import { stationGuardSupplies } from './gameShips'
import type { SiegeEncounter } from './siegeBattle'
import { extraRoles, type DefenceRole } from './siegeModel'

const fail = (reason: string) => ({ ok: false as const, reason })
const success = { ok: true as const }

export function fallbackChoices(rt: Runtime, shipId: string) {
  if (!rt.state.fleet[shipId] || !rt.g.crew.teams.some(t => t.shipId === shipId && !t.archived)) return []
  const load = stationGuardSupplies(rt.state, rt.ctx, [shipId])
  return (Object.keys(load.plans[shipId]) as DamageType[]).map(type => {
    const primary = ammoIdFor(rt.state, rt.ctx, shipId, type)
    const permitted = rt.g.siege.fallback?.[shipId]?.[type]
    const tiers = ammoTiersOf(rt.ctx, type).filter(item => item.id !== primary)
    const actual = load.plans[shipId][type]!
    return { type, primary, permitted, tiers, actual, need: load.need[actual] }
  })
}

function setFallback(rt: Runtime, action: Record<string, unknown>) {
  const { g } = rt, z = g.siege
  if (!researchCompleted(g.research, 'station-fallback')) return fail('requirements')
  const { shipId, itemId } = action
  if (!identity(shipId)) return fail('ship')
  if ([g.security.mission, g.security.mission2].some(m => m?.shipIds.includes(shipId))) return fail('busy')
  const choice = fallbackChoices(rt, shipId).find(row => row.type === action.type)
  if (!choice || itemId !== null && (typeof itemId !== 'string' || !choice.tiers.some(t => t.id === itemId))) return fail('invalid-action')
  const table = z.fallback ??= {}
  if (itemId === null) {
    if (table[shipId]) {
      delete table[shipId][choice.type]
      if (!Object.keys(table[shipId]).length) delete table[shipId]
    }
    if (!Object.keys(table).length) delete z.fallback
  } else {
    table[shipId] = { ...table[shipId], [choice.type]: itemId }
  }
  return success
}

export function reserveCheck(rt: Runtime) {
  const { g, securityHost: host } = rt
  if (!host.ready()) return fail('facilities')
  const preview = stationSecurityPreview(g.security, host, g.siege.orders.reserve)
  if (!preview.ok) return preview
  const stock = host.guardSupplies?.(preview.entry.shipIds)
  if (!stock || Object.keys(stock.missing).length ||
    Object.values(stock.need).reduce((n, count) => n + count, 0) > g.siege.remaining) return fail('supplies')
  return preview
}

export function reliefCheck(rt: Runtime) {
  const { g } = rt
  if (!researchCompleted(g.research, 'station-relief') || !g.security.guard) return fail('requirements')
  if (g.siege.critical || g.siege.assigned.rescue || g.security.raid || g.frontier.director.active ||
    g.frontier.battle || associationSailing(g) === 'handover') return fail('busy')
  // 旧预案可能早于当前守备编制。交接后原队转为备用，不能同时占用另一条战线。
  if (g.security.guard.teamIds.some(id => extraRoles.some(role => g.siege.orders[role].includes(id)))) return fail('teams')
  return reserveCheck(rt)
}

function relieve(rt: Runtime) {
  const { g, securityHost: host } = rt
  const next = reliefCheck(rt)
  if (!next.ok) return next
  const old = g.security.guard!
  if (!host.claimTeams(next.entry.teamIds)) return fail('teams')
  for (const id of next.entry.teamIds) {
    if (!markCrewDuty(g.crew, id, 'guard')) throw new Error('Invalid guard replacement')
  }
  g.security.guard = next.entry
  host.releaseTeams(old.teamIds)
  g.siege.orders.reserve = [...old.teamIds]
  delete g.siege.wavePlan
  return success
}

export function waveAvailable(rt: Runtime, point: WavePoint) {
  const { orders, war } = rt.g.siege
  if (!orders.auto || !orders.reserve.length) return false
  if (point.line === 'supply' && war.strike || point.line === 'strike' && !war.strike) return false
  if (point.line === 'near' || point.line === 'final') {
    // 原守备队仍持有站内船锁。接防队需占一个外派席位，不能挤掉已授权的外线。
    const occupied = Number(!!orders.trade.length) + Number(!!orders.supply.length)
      + SECURITY_SLOTS.filter(slot => rt.g.security[slot]).length
    return !!rt.g.security.guard && occupied < SECURITY_SLOTS.length
  }
  return !!orders[point.line === 'strike' ? 'supply' : point.line].length
}

function setWavePlan(rt: Runtime, action: Record<string, unknown>) {
  const { g } = rt
  if (!researchCompleted(g.research, 'station-waves') || !researchCompleted(g.research, 'station-joint')) return fail('requirements')
  if (action.point === null) {
    delete g.siege.wavePlan
    return success
  }
  if (!validReliefPoint(action.point) || !validCondition(action.condition)) return fail('invalid-action')
  const { line, round, wave } = action.point
  if (!waveAvailable(rt, action.point)) return fail('requirements')
  const check = reserveCheck(rt)
  if (!check.ok) return check
  g.siege.wavePlan = { line, round, wave, condition: action.condition, ships: check.entry.shipIds }
  return success
}

export function plannedRelief(rt: Runtime, role: DefenceRole, order: SiegeEncounter) {
  const { g } = rt, z = g.siege, plan = z.wavePlan
  if (!plan || z.reserveFor || role === 'rescue' || role === 'reserve' || !z.previous[role]
    || plan.line !== order.line || order.round < plan.round || order.round === plan.round && order.wave < plan.wave
    || !researchCompleted(g.research, 'station-waves') || !researchCompleted(g.research, 'station-joint')) return false
  if (plan.condition === 'damaged' && !z.previous[role].fleet.some(ship => !ship.s || !ship.a || !ship.h)) return false
  return true
}

export function defenseCommand(rt: Runtime, action: Record<string, unknown>) {
  const { g } = rt
  if (g.siege.critical || g.siege.assigned.rescue || g.security.raid || g.frontier.battle) return fail('busy')
  switch (action.kind) {
    case 'defense-fallback': return setFallback(rt, action)
    case 'defense-relief': return relieve(rt)
    case 'defense-waves': return setWavePlan(rt, action)
    case 'defense-archive': {
      const waves = recentWaves(g)
      if (!waves || !researchCompleted(g.research, 'station-replay')) return fail('requirements')
      g.siege.drillWaves = structuredClone(waves)
      return success
    }
    default: return fail('invalid-action')
  }
}
