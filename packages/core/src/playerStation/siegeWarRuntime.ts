import type { PlayerStationGameRuntime as Runtime } from './gameRuntime'
import type { PlayerStationGame } from './gameTypes'
import type { StationSecurityResult } from './securityModel'
import type { SiegeWar, WarFront, WarLine, WarOutcome, WarView } from './siegeWar'
import { associationSailing } from './associationModel'
import { gatherTraffic } from './frontierRoutes'
import { beginSiege, fightSiege, finishSiegeFight, siegeUnit } from './siegeFleet'
import { endSiege } from './siegePort'
import { unopposedSiege } from './siegeBattle'
import { earnSpoils } from './siegeSpoils'
import {
  COOLDOWN_MS, LINES, ROUND_MS, ROUNDS, WARNING_MS, encounter, evidence, finalScale, frontDeadline, sourceLost, warActive, waves,
} from './siegeWarModel'
import { newWar } from './siegeWarSave'
import { drillWatch } from './drillDebrief'

export { warActive, noteJointReturn } from './siegeWarModel'

const LIVE_SIEGES = false

function siegeEnabled(rt: Runtime) {
  return LIVE_SIEGES || rt.ctx.stationSiegeSimulation === true
}

export function warNext(rt: Runtime): number {
  const { g } = rt
  const w = g.siege.war
  if (w.phase === 'idle' && !siegeEnabled(rt)) return Infinity
  if (warActive(g)) return Math.max(0, w.nextAt - g.security.clockMs)
  if (!w.resolved && w.cooldownUntil > g.security.clockMs) return w.cooldownUntil - g.security.clockMs
  return Infinity
}

function canSetStrike(g: PlayerStationGame) {
  const w = g.siege.war
  return !w.resolved && !sourceLost(g) && (w.phase === 'idle' || w.phase === 'warning')
}

export function warCommand(rt: Runtime, action: Record<string, unknown>) {
  if (action.kind !== 'war-strike' || typeof action.enabled !== 'boolean'
    || Object.keys(action).some(k => k !== 'kind' && k !== 'enabled')) return { ok: false, reason: 'invalid-action' } as const
  if (!canSetStrike(rt.g)) return { ok: false, reason: 'busy' } as const
  rt.g.siege.war.strike = action.enabled
  return { ok: true } as const
}

export function warView(rt: Runtime): WarView {
  const { g } = rt, now = g.security.clockMs, w = g.siege.war
  const drillOnly = w.phase === 'idle' && !siegeEnabled(rt)
  const cancelled = drillOnly && w.outcome === 'held' && !w.deployed
  return {
    ...evidence(g), active: warActive(g), phase: w.phase, resolved: w.resolved, drillOnly,
    ...(w.outcome && !cancelled && { outcome: w.outcome }), remainingMs: Math.max(0, w.nextAt - now),
    cooldownMs: w.resolved ? 0 : Math.max(0, w.cooldownUntil - now), rounds: ROUNDS,
    round: w.phase === 'front' || w.phase === 'strike' || w.phase === 'final' ? w.round + 1 : 0,
    strike: w.strike, canSetStrike: canSetStrike(g), relays: w.relays, finalScale: finalScale(w),
    deployed: w.deployed, destroyed: w.destroyed, tradeBlocked: w.tradeBlocked,
    fronts: w.fronts.map(f => ({
      line: f.line, state: f.state, wave: f.wave + 1, waves: waves(w, f).length,
      remainingMs: Math.max(0, (f.fight?.endAt ?? (f.state === 'waiting' ? w.roundAt + ROUND_MS : now)) - now),
    })),
  }
}

function mobilize(rt: Runtime) {
  const { g } = rt
  const w = g.siege.war, now = g.security.clockMs
  if (w.resolved || g.siege.closed || now < w.cooldownUntil || g.security.raid || g.frontier.director.active
    || g.frontier.battle || !w.jointId || !g.station.built || !g.active) return
  const { located, reports, strategic, joint, population } = evidence(g)
  if (!located || reports < 2 || !strategic || !joint || population < 40) return
  const reopen = g.siege.lastReopen
  // 封港时敌舰仍能带回报告，开港后必须再看到一趟真实航次。
  if (reopen !== undefined && w.jointAt <= reopen && !gatherTraffic(rt).trips.some(t =>
    g.frontier.flights.some(f => f.id === t.id && f.at > reopen))) return
  delete w.outcome
  Object.assign(w, {
    ...newWar(), phase: 'warning', sequence: w.sequence + 1, startedAt: now, nextAt: now + WARNING_MS,
    strike: w.strike, spent: w.spent, jointAt: w.jointAt, jointId: w.jointId,
  } satisfies SiegeWar)
}

function end(rt: Runtime, outcome: WarOutcome) {
  const { g } = rt, w = g.siege.war
  const engaged = w.phase !== 'warning'
  w.outcome = outcome
  w.resolved = outcome === 'cleared' || outcome === 'repelled'
  if (engaged) endSiege(rt, {
    landed: w.landed, light: w.light, heavy: w.heavy, defeat: outcome === 'defeat', tradeBlocked: w.tradeBlocked,
  })
  w.phase = 'idle'
  w.cooldownUntil = g.security.clockMs + COOLDOWN_MS
  w.nextAt = 0
  w.fronts = []
}

function ready(line: WarLine): WarFront {
  return { line, state: 'ready', wave: 0 }
}

function hasTrade(g: PlayerStationGame) {
  const a = g.association, p = g.trade
  if (associationSailing(g) || p?.leg && p.status === 'running') return true
  return !!a?.route && (!!a.handover && !a.handover.paused && !a.handover.returnMs
    || !!p?.pickup && p.status === 'waiting' && p.runs < p.trips && p.filled < p.quantity)
}

function batch(w: SiegeWar, f: WarFront) {
  return ({ trade: 0, supply: 12, near: 24 }[f.line]) + w.round
}

function settleBatch(rt: Runtime, id: number, controlled: boolean) {
  const w = rt.g.siege.war
  if (w.spent.includes(id)) return
  w.spent.push(id)
  if (controlled) earnSpoils(rt, id)
}

function applyEvidence(w: SiegeWar, e: NonNullable<StationSecurityResult['siege']>) {
  w.landed = Math.min(2, w.landed + e.landed)
  w.light ||= e.light
  w.heavy ||= e.heavy
}

function overrun(rt: Runtime) {
  const w = rt.g.siege.war
  const next = w.phase === 'final' ? w.fronts[0].wave : 0
  // 只结算仍能到达的任务艇。未交火的护卫不计作击破、出勤或缴获。
  for (const wave of [3, 5, 6]) {
    if (wave >= next) applyEvidence(w, unopposedSiege({ line: 'final', round: 0, wave, scale: finalScale(w) }))
  }
  end(rt, 'defeat')
}

function loseLine(rt: Runtime, f: WarFront) {
  const w = rt.g.siege.war
  f.state = 'lost'
  if (f.line === 'trade') w.tradeBlocked = true
  if (w.phase !== 'final' && (f.wave || f.failed)) settleBatch(rt, batch(w, f), false)
}

function finishFinal(rt: Runtime, f: WarFront, result: StationSecurityResult) {
  const w = rt.g.siege.war, e = result.siege!
  const won = result.outcome === 'victory'
  applyEvidence(w, e)
  if (f.wave === 1) settleBatch(rt, 36, won && !f.failed && !e.targets.some(t => t.completedMs !== undefined))
  if (f.wave === 3) settleBatch(rt, 37, won && !w.landed)
  if (f.wave === 6) settleBatch(rt, 38, won && !w.heavy && !w.light)
  if (f.wave === 7) {
    settleBatch(rt, 39, won && e.flagship)
    const resolved = e.flagship && !w.tradeBlocked && !w.relays
    end(rt, sourceLost(rt.g) ? 'cleared' : resolved ? 'repelled' : won || e.flagship ? 'held' : 'defeat')
    return
  }
  if (!won) f.failed = true
  f.wave++
  f.state = 'ready'
}

function finishWave(rt: Runtime, f: WarFront) {
  const w = rt.g.siege.war
  const { result } = f.fight!
  const archive = rt.g.siege.battleWaves ??= []
  archive.push(encounter(w, f))
  delete f.fight
  finishSiegeFight(rt, f.line, result)
  w.destroyed += result.destroyed ?? 0
  if (w.phase === 'final') return finishFinal(rt, f, result)
  if (result.siege!.relay) f.relay = true
  if (result.outcome !== 'victory') f.failed = true
  if (f.wave + 1 < waves(w, f).length) {
    f.wave++
    f.state = 'ready'
    return
  }
  const strike = w.phase === 'strike' && f.line === 'supply'
  settleBatch(rt, batch(w, f), !f.failed && (!strike && w.round % 4 !== 3 || !!f.relay))
  if (strike) {
    if (!f.relay) return loseLine(rt, f)
    f.state = 'cut'
    return
  }
  if (f.line === 'trade' && f.failed) w.tradeBlocked = true
  f.state = 'waiting'
}

function launch(rt: Runtime, f: WarFront) {
  const w = rt.g.siege.war
  // 宿主可能在缺弹或失能时切到预备队，必须记录实际接战的船。
  const order = encounter(w, f), prior = rt.g.siege.missingStock
  const result = fightSiege(rt, f.line, order)
  if (!result) {
    if (f.line === 'near') drillWatch(rt)?.stopped(order, prior !== rt.g.siege.missingStock ? siegeUnit(rt, f.line)?.shipIds : undefined)
    return loseLine(rt, f)
  }
  const unit = siegeUnit(rt, f.line)
  if (!unit || !result.siege || !Number.isSafeInteger(result.durationMs) || result.durationMs < 1)
    throw new Error('Missing siege combat evidence')
  f.fight = {
    endAt: rt.g.security.clockMs + result.durationMs, result,
    shipIds: [...unit.shipIds], teamIds: [...unit.teamIds],
  }
  f.state = 'fighting'
  const enemies = waves(w, f)[f.wave]
  drillWatch(rt)?.record(order, enemies, result)
  w.deployed += enemies
}

function advanceRound(rt: Runtime) {
  const { g } = rt, w = g.siege.war
  const supply = w.fronts.find(f => f.line === 'supply')!
  if (w.round % 4 === 3 && supply.state !== 'cut' && !supply.relay) w.relays++
  w.phase = 'front'
  if (w.round === ROUNDS - 1) {
    w.phase = 'final'
    w.fronts = [ready('near')]
    return
  }
  w.round++
  w.roundAt = g.security.clockMs
  w.fronts = w.fronts.map(f => {
    if (f.state !== 'waiting') return f
    const next = ready(f.line)
    if (f.line === 'trade' && !hasTrade(g)) next.state = 'cut'
    return next
  })
}

export function reconcileWar(rt: Runtime): void {
  const { g } = rt, w = g.siege.war, now = g.security.clockMs
  const cleared = sourceLost(g)
  if (w.phase === 'idle') {
    if (cleared && !w.resolved) {
      w.resolved = true
      w.outcome = 'cleared'
    } else if (siegeEnabled(rt)) mobilize(rt)
    return
  }
  if (w.phase === 'warning') {
    if (cleared) return end(rt, 'cleared')
    if (!siegeEnabled(rt)) {
      if (w.sequence > 1) return end(rt, 'held')
      Object.assign(w, newWar(), { strike: w.strike, jointAt: w.jointAt, jointId: w.jointId })
      return
    }
    if (g.siege.closed) return end(rt, 'held')
    if (now < w.nextAt) return
    beginSiege(rt)
    w.phase = w.strike ? 'strike' : 'front'
    w.roundAt = now
    w.fronts = LINES.map(line => line === 'trade' && !hasTrade(g) ? { ...ready(line), state: 'cut' } : ready(line))
  }
  for (const f of w.fronts) {
    if (f.fight && f.fight.endAt <= now) finishWave(rt, f)
    if (!warActive(g)) return
  }
  for (;;) {
    const near = w.fronts[0]
    if (!cleared && near.state !== 'lost') {
      for (const f of w.fronts) {
        if (f.state === 'ready') launch(rt, f)
        if (f.line === 'near' && f.state === 'lost') break
      }
    }
    if (w.phase === 'strike' && !w.fronts.some(f => f.line === 'supply' && f.fight)) w.phase = 'front'
    w.nextAt = frontDeadline(w)
    if (w.fronts.some(f => f.fight)) return
    if (cleared) return end(rt, 'cleared')
    if (near.state === 'lost') return overrun(rt)
    if (w.round < ROUNDS - 1 && now < w.nextAt) return
    advanceRound(rt)
  }
}
