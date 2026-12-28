import type { PlayerStationGameRuntime } from './gameRuntime'
import { newFrontier } from './frontierSave'
import { handoverView } from './handover'
import { rememberWaves } from './defenseModel'
import { copyFireControl } from '../combat/fireControl'
import { createStationSecurity } from './securityModel'
import { siegeUnit } from './siegeFleet'
import { reopeningBlock } from './siegePort'
import { newSpoils } from './siegeSpoils'
import { newWar, warActive, warNext } from './siegeWar'
import { ROUNDS, WARNING_MS, waves } from './siegeWarModel'
import { DrillWatch, drillAmmoDemand, drillAmmoPairs, type AmmoPair, type DrillReport } from './drillDebrief'

type DrillResult = {
  passed: boolean
  deployed: number
  destroyed: number
  spent: Record<string, number>
  reason?: 'guard' | 'supplies' | 'defeat' | 'recovery' | 'cancelled'
}

const RECOVERY_MS = 2 * 3_600_000
const STAGES = 1 + ROUNDS + 1 + 1

function scenario(rt: PlayerStationGameRuntime, preference?: string) {
  const Runtime = rt.constructor as typeof PlayerStationGameRuntime
  const state = structuredClone(rt.state)
  copyFireControl(rt.state, state)
  delete state.workBoost
  state.gameMs = state.wallMs = state.savedAtWallMs = 0
  state.rng = { seed: 1, count: 0 }
  const sim = new Runtime(state, { ...structuredClone(rt.ctx), stationSiegeSimulation: true })
  const { g } = sim, { security, siege } = g
  if (preference) {
    const item = sim.ctx.items.get(preference)!
    for (const { type, shipId } of drillAmmoDemand(sim)) {
      if (type !== item.damageType) continue
      const ship = state.fleet[shipId]!
      ship.ammoPref = { ...ship.ammoPref, [type]: item.id }
    }
  }

  // 战役和追击分别以预警、被掳时刻取种。只平移旧工单的截止时间，保留剩余工时和授权余额。
  const now = security.clockMs
  for (const [id, until] of Object.entries(siege.disabled)) {
    if (until && until <= now) delete siege.disabled[id]
    else if (until) siege.disabled[id] -= now
  }
  for (const hit of siege.damage.light) hit.until = Math.max(0, hit.until - now)
  delete siege.damage.last
  security.clockMs = 0
  security.sources = createStationSecurity().sources
  g.frontier = newFrontier()
  g.frontier.director.scoutAt = g.frontier.director.riskAt = Infinity
  delete siege.daily
  siege.war = { ...newWar(), phase: 'warning', sequence: 1, nextAt: WARNING_MS, strike: siege.war.strike }
  siege.spoils = newSpoils()
  siege.spent = {}
  siege.missingStock = {}
  siege.previous = {}
  delete siege.battleWaves

  // 在途清剿仍占用实船，不能把真实目标的清场结果结给演练敌军。
  const held = sim.securityHost.held
  sim.securityHost.held = m => (m.kind === 'clear' && !m.drill && m.phase !== 'returning') || !!held?.(m)
  return sim
}

function guardReady(rt: PlayerStationGameRuntime) {
  const unit = siegeUnit(rt, 'near')
  return unit && unit.post === 'guard' && rt.securityHost.budget?.(unit.shipIds, unit.post).ok
}

function battleProgress(rt: PlayerStationGameRuntime) {
  const w = rt.g.siege.war
  if (w.phase === 'warning') return 0
  const near = w.fronts[0]
  const part = near.state === 'waiting' ? 1 : near.wave / waves(w, near).length
  return (1 + (w.phase === 'final' ? ROUNDS : w.round) + part) / STAGES
}

export async function simulateHandover(
  rt: PlayerStationGameRuntime, progress?: (n: number) => void, cancelled?: () => boolean,
  report?: (report: DrillReport) => void,
): Promise<DrillResult> {
  const empty = { passed: false, deployed: 0, destroyed: 0, spent: {} }
  if (cancelled?.()) return { ...empty, reason: 'cancelled' }
  const { g } = rt
  if (!g.active || !g.station.built || !g.siege.orders.auto || !g.security.guard || g.security.raid
    || g.frontier.battle?.post === 'guard' || g.siege.critical) return { ...empty, reason: 'guard' }
  if (g.siege.closed || g.siege.rescue.batch) return { ...empty, reason: 'recovery' }

  const copy = scenario(rt)
  const result = await runScenario(copy, progress, cancelled, report)
  if (result.reason !== 'cancelled' && !cancelled?.()) rememberWaves(g, copy.g.siege.battleWaves)
  return result
}

export async function compareDrillAmmo(
  rt: PlayerStationGameRuntime, pair: AmmoPair, progress?: (n: number) => void, cancelled?: () => boolean,
) {
  if (cancelled?.() || !handoverView(rt).canDrill || pair.length !== 2
    || !drillAmmoPairs(rt).some(([a, b]) => a === pair[0] && b === pair[1])) return
  // 在首次让出执行权之前固定两份起点。预览只返回战报，不能作为当前编队的交班凭证。
  const runs = pair.map(id => ({ id, copy: scenario(rt, id) }))
  const previews: { id: string; report: DrillReport }[] = []
  for (const [i, { id, copy }] of runs.entries()) {
    if (cancelled?.()) return
    const result = await runScenario(copy, n => progress?.((i + n) / runs.length), cancelled,
      report => previews.push({ id, report }))
    if (cancelled?.() || result.reason === 'cancelled') return
  }
  return previews
}

async function runScenario(
  sim: PlayerStationGameRuntime, progress?: (n: number) => void, cancelled?: () => boolean,
  report?: (report: DrillReport) => void,
): Promise<DrillResult> {
  const { siege, security } = sim.g, { war } = siege
  const watch = report && new DrillWatch(sim)
  const finish = (reason?: DrillResult['reason']): DrillResult => {
    if (reason !== 'cancelled') {
      if (watch) {
        const block = reason === 'recovery' ? reopeningBlock(sim) : undefined
        report?.(watch.finish(reason ?? 'passed', block === 'war' ? 'unknown' : block ?? (siege.closed ? 'closed' : undefined)))
      }
      progress?.(1)
    }
    return { passed: !reason, deployed: war.deployed, destroyed: war.destroyed, spent: { ...siege.spent },
      ...(reason && { reason }) }
  }
  if (!guardReady(sim)) return finish('guard')
  if (!sim.ready()) return finish('recovery')
  const pause = async (value: number) => {
    progress?.(value)
    await new Promise<void>(resolve => setTimeout(resolve, 0))
    return cancelled?.()
  }
  while (warActive(sim.g)) {
    if (await pause(battleProgress(sim))) return finish('cancelled')
    sim.advance(warNext(sim))
  }
  if (war.round !== ROUNDS - 1 || war.outcome !== 'repelled' && war.outcome !== 'held') {
    return finish(Object.keys(siege.missingStock).length && guardReady(sim) ? 'supplies' : 'defeat')
  }

  const deadline = security.clockMs + RECOVERY_MS
  while (reopeningBlock(sim) || !handoverView(sim).canDrill) {
    const left = deadline - security.clockMs
    if (left <= 0) return finish('recovery')
    if (await pause(1 - left / RECOVERY_MS / STAGES)) return finish('cancelled')
    const prior = siege.rescue.batch?.trip?.result
    sim.advance(Math.min(left, sim.nextEventMs()))
    const batch = siege.rescue.batch, trip = batch?.trip
    if (batch && trip?.result && !prior) watch?.record({ line: trip.kind, round: 0, wave: 0 }, batch.guards, trip.result)
  }
  return finish()
}
