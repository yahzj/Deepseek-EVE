import type { PlayerStationGame } from './gameTypes'
import { INTEL_MS } from './pirateDirectorIntel'
import { identity, integer } from './securityModel'
import { resultOf } from './securitySave'
import { siegeTasks } from './siegeBattle'
import type { SiegeWar, WarFront } from './siegeWar'
import { COOLDOWN_MS, LINES, ROUND_MS, ROUNDS, WARNING_MS, encounter, frontDeadline, sourceLost, waves } from './siegeWarModel'

export function newWar(): SiegeWar {
  return {
    phase: 'idle', resolved: false, strike: false, sequence: 0, nextAt: 0, cooldownUntil: 0,
    jointAt: 0, jointId: 0, startedAt: 0, roundAt: 0, round: 0, fronts: [], relays: 0,
    deployed: 0, destroyed: 0, landed: 0, light: false, heavy: false, tradeBlocked: false, spent: [],
  }
}

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Invalid station war snapshot')
}

function fields(v: unknown, allowed: string) {
  check(v && typeof v === 'object' && !Array.isArray(v)
    && (Object.getPrototypeOf(v) === Object.prototype || Object.getPrototypeOf(v) === null)
    && Object.keys(v).every(k => allowed.split(' ').includes(k)))
}

function same(ids: string[], expected: string[]) {
  return Array.isArray(ids) && ids.length > 0 && ids.length === expected.length && new Set(ids).size === ids.length
    && Array.from(ids).every((id, i) => identity(id) && id === expected[i])
}

function checkFight(g: PlayerStationGame, w: SiegeWar, f: WarFront) {
  const fight = f.fight!, now = g.security.clockMs
  fields(fight, 'endAt shipIds teamIds result')
  const { shipIds, teamIds, endAt } = fight
  const role = g.siege.reserveFor === f.line ? 'reserve' : f.line
  const post = role === 'near' ? 'guard' : g.siege.assigned[role]
  const unit = post && g.security[post]
  check(unit && !unit.paused && !unit.legacyHold && same(shipIds, unit.shipIds) && same(teamIds, unit.teamIds)
    && shipIds.length === teamIds.length && !shipIds.some(id => Object.hasOwn(g.siege.disabled, id)))
  const r = fight.result = resultOf(fight.result)
  const e = r.siege, tasks = siegeTasks(encounter(w, f))
  check(integer(endAt, now + r.durationMs) && endAt > now && endAt - r.durationMs >= w.roundAt
    && !r.missing && !Object.keys(r.reward).length && integer(r.destroyed, waves(w, f)[f.wave])
    && e && e.fleet.length === shipIds.length && e.fleet.every(s => shipIds.includes(s.shipId))
    && e.targets.length === tasks.length && e.targets.every((t, i) => t.role === tasks[i].role)
    && (r.objective === undefined || !!tasks.length && r.objective === (e.targets[0].killedMs !== undefined))
    && !r.crewEvents?.some(c => shipIds[teamIds.indexOf(c.teamId)] !== c.shipId || !shipIds.includes(c.targetShipId)))
}

function checkFronts(g: PlayerStationGame, w: SiegeWar) {
  const final = w.phase === 'final', cleared = sourceLost(g)
  check(w.fronts.length === (final ? 1 : LINES.length))
  const near = w.fronts[0]
  let pending = 0, minimum = final ? 648 : 0, stopped = 0
  const ships = new Set<string>(), teams = new Set<string>()
  for (const [i, f] of w.fronts.entries()) {
    fields(f, 'line wave state fight failed relay')
    const sizes = waves(w, f)
    check(f.line === LINES[i] && integer(f.wave, sizes.length - 1)
      && (f.failed === undefined || f.failed === true && f.wave > 0)
      && ['ready', 'waiting', 'lost', 'cut', 'fighting'].includes(f.state))
    const strike = f.line === 'supply' && w.strike
    const last = f.wave === sizes.length - 1
    check(f.relay === undefined || f.relay === true && last && (strike || w.round % 4 === 3)
      && (f.state === 'cut' || f.state === 'waiting'))
    if (f.state === 'cut') check(f.line === 'trade' ? !f.wave : strike && f.relay)
    if (f.state === 'waiting') check(!final && !strike && last)
    if (f.state === 'lost' && f.line === 'trade') check(w.tradeBlocked)
    if (f.state === 'ready') check(cleared || near.state === 'lost')
    if (strike && w.phase !== 'strike') check(['lost', 'cut', 'ready'].includes(f.state))
    if (final) check(f.state === 'fighting' && (!w.landed || f.wave > 3) && (!w.light || f.wave > 5) && (!w.heavy || f.wave > 6))
    const count = f.wave + Number(f.state === 'fighting' || f.state === 'waiting' || !!f.relay)
    minimum += sizes.slice(0, count).reduce((n, size) => n + size, 0)
    if (!final && !strike) {
      if (f.line !== 'near' && (f.state === 'cut' || f.state === 'lost')) stopped++
      else minimum += w.round * 54
    }
    if (f.state === 'fighting') {
      checkFight(g, w, f)
      pending += sizes[f.wave]
      for (const id of f.fight!.shipIds) { check(!ships.has(id)); ships.add(id) }
      for (const id of f.fight!.teamIds) { check(!teams.has(id)); teams.add(id) }
    } else check(f.fight === undefined)
  }
  if (!final) {
    check(!w.landed && !w.light && !w.heavy && w.relays <= Math.floor(w.round / 4))
    check(w.phase !== 'strike' || w.strike && !w.round && w.fronts[2].state === 'fighting')
    check(pending || w.round < ROUNDS - 1 && near.state === 'waiting' && !cleared)
    // 停发的外线只能少若干完整的 54 舰群。截援末波既可能缺弹未打，也可能打完未截住。
    const supply = w.fronts[2]
    const extra = w.deployed - minimum
    const full = (n: number) => n >= 0 && n <= stopped * w.round * 54 && n % 54 === 0
    check(full(extra) || w.strike && supply.state === 'lost' && supply.wave === 2 && full(extra - 12))
  }
  const maximum = (w.round + 1) * (w.strike ? 108 : 162) + (w.strike ? 36 : 0) + (final ? (near.wave + 1) * 12 : 0)
  check(w.deployed >= minimum && w.deployed <= maximum && w.destroyed + pending <= w.deployed && w.nextAt === frontDeadline(w))
}

export function cleanWar(raw: unknown, g: PlayerStationGame): SiegeWar {
  if (raw === undefined) return newWar()
  fields(raw, 'phase resolved strike sequence nextAt cooldownUntil jointAt jointId startedAt roundAt round fronts relays deployed destroyed landed light heavy tradeBlocked spent outcome')
  const w = structuredClone(raw) as SiegeWar, now = g.security.clockMs
  check(['idle', 'warning', 'strike', 'front', 'final'].includes(w.phase)
    && [w.resolved, w.strike, w.light, w.heavy, w.tradeBlocked].every(b => typeof b === 'boolean')
    && integer(w.nextAt) && integer(w.cooldownUntil, now + COOLDOWN_MS)
    && integer(w.startedAt, now) && integer(w.roundAt, now) && integer(w.round, ROUNDS - 1)
    && integer(w.jointId, g.frontier.director.sequence) && integer(w.jointAt, now) && (w.jointId || !w.jointAt)
    && integer(w.sequence, w.jointId) && integer(w.deployed, 2040) && integer(w.destroyed, w.deployed)
    && integer(w.relays, 3) && integer(w.landed, 2) && Array.isArray(w.fronts)
    && Array.isArray(w.spent) && w.spent.length <= 40 && new Set(w.spent).size === w.spent.length
    && Array.from(w.spent).every(id => integer(id, 39)))
  check(g.siege.spoils.batches.every((s, id) => s === 'unsecured' || w.spent.includes(id)))
  if (w.jointId) check(g.frontier.director.lastJoint >= 12)
  if (!w.sequence || w.phase === 'warning') {
    check(!w.roundAt && !w.round && !w.deployed && !w.relays && !w.landed && !w.heavy && !w.light && !w.tradeBlocked)
    if (!w.sequence) check(!w.startedAt && !w.cooldownUntil && !w.spent.length)
  }
  if (w.phase === 'idle') {
    check(!w.nextAt && !w.fronts.length
      && (w.sequence ? w.cooldownUntil >= w.startedAt + COOLDOWN_MS && !!w.outcome : !w.outcome || w.outcome === 'cleared')
      && (w.outcome === undefined || ['cleared', 'repelled', 'held', 'defeat'].includes(w.outcome))
      && w.resolved === (w.outcome === 'cleared' || w.outcome === 'repelled'))
    if (w.outcome === 'cleared') check(sourceLost(g))
    if (w.outcome === 'repelled') check(w.round === ROUNDS - 1 && w.deployed >= 744 && !w.tradeBlocked && !w.relays)
    return w
  }
  check(g.active && g.station.built && !g.siege.closed && !g.frontier.director.active && !g.frontier.battle
    && !w.resolved && w.outcome === undefined
    && w.sequence && !w.cooldownUntil && w.nextAt > now && w.startedAt >= w.jointAt && w.startedAt - w.jointAt < INTEL_MS)
  if (w.sequence === 1) {
    for (const id of w.spent) {
      check(w.phase !== 'warning')
      if (id >= 36) check(w.phase === 'final' && w.fronts[0]?.wave > [1, 3, 6, 7][id - 36])
      else {
        const line = (['trade', 'supply', 'near'] as const)[Math.floor(id / 12)]
        const front = w.fronts.find(f => f?.line === line)
        check(!w.strike || line !== 'supply' || id === 12)
        check(w.phase === 'final' || id % 12 < w.round || id % 12 === w.round && front && !front.fight && front.state !== 'ready')
      }
    }
  }
  if (w.phase === 'warning') check(!w.fronts.length && w.nextAt === w.startedAt + WARNING_MS)
  else {
    check(g.siege.orders.auto && w.roundAt >= w.startedAt + WARNING_MS + w.round * ROUND_MS && (w.phase !== 'final' || w.round === ROUNDS - 1))
    checkFronts(g, w)
  }
  return w
}
