import { describe, expect, it, vi } from 'vitest'
import type { PlayerStationGameRuntime as Runtime } from '../src/playerStation/gameRuntime'
import type { SiegeOutcome } from '../src/playerStation/siegeModel'
import { newPirates, settlePirateWave, updatePirates } from '../src/playerStation/pirateDirector'
import { SCOUT_MS } from '../src/playerStation/pirateDirectorIntel'
import { gatherTraffic } from '../src/playerStation/frontierRoutes'
import { siegeEvidence, siegePack, siegeTasks, type SiegeEncounter, type SiegeMark } from '../src/playerStation/siegeBattle'
import { beginSiege, fightSiege, finishSiegeFight, siegeUnit } from '../src/playerStation/siegeFleet'
import { endSiege } from '../src/playerStation/siegePort'
import { newSpoils, spoilsView } from '../src/playerStation/siegeSpoils'
import {
  cleanWar, newWar, noteJointReturn, reconcileWar, warActive, warCommand, warNext, warView, type WarLine,
} from '../src/playerStation/siegeWar'

vi.mock('../src/playerStation/siegeFleet', () => ({
  beginSiege: vi.fn(), fightSiege: vi.fn(), finishSiegeFight: vi.fn(), siegeUnit: vi.fn(), siegeAssignment: vi.fn(() => false),
}))
vi.mock('../src/playerStation/siegePort', () => ({ endSiege: vi.fn() }))

const minute = 60_000, hour = 60 * minute
type Plan = {
  duration?: number
  loss?: true
  marks?: SiegeMark[]
  stop?: true
  replace?: true
}
type Order = SiegeEncounter & { role: WarLine; at: number }
const unit = (name: string) => ({ shipIds: ['s-' + name], teamIds: ['t-' + name], paused: false })
function fixture(plan: (order: Order) => Plan = () => ({})) {
  vi.resetAllMocks()
  const director = newPirates([false, false, false])
  const rt = {
    ctx: { stationSiegeSimulation: true },
    g: {
      station: { built: true, cells: [] }, active: true,
      population: { people: Array.from({ length: 40 }, () => ({ status: 'resident' })) },
      mining: { runs: [] }, refining: { runs: [] }, manufacturing: { runs: [] },
      frontier: { director, flights: [], serial: 0, cutId: 1 },
      security: {
        clockMs: 6 * hour, reports: [], sources: [0, 1, 2].map(i => ({ id: 'src' + i, cleared: false })),
        guard: unit('near'), mission: unit('trade'), mission2: unit('supply'),
      },
      siege: {
        war: newWar(), spoils: newSpoils(), orders: { auto: true }, closed: false, disabled: {},
        assigned: { trade: 'mission', supply: 'mission2' },
      },
      trade: { leg: {}, status: 'running' },
    }, ready: () => true, warningView: () => ({ online: true }),
  } as unknown as Runtime
  const { g } = rt, { security: s, siege: z } = g
  const orders: Order[] = [], ends: SiegeOutcome[] = []
  function intelligence() {
    director.sequence += 7
    director.lastJoint = 15
    for (const b of director.bases.slice(1)) {
      b.defenses = [1, 2].map(n => ({
        source: 1, action: 3, at: s.clockMs - n, trip: { id: 'v' + n, kind: 'mine', route: 'ore-x' },
      }))
      b.position = { ...b.defenses[0], action: 2 }
    }
    noteJointReturn(g)
  }
  intelligence()
  vi.mocked(beginSiege).mockImplementation(() => { z.critical = true })
  vi.mocked(endSiege).mockImplementation((_, result) => {
    expect(z.war.phase).not.toBe('idle')
    expect(z.critical).toBe(true)
    ends.push(result)
    z.critical = false
    if (result.defeat) z.closed = true
  })
  vi.mocked(siegeUnit).mockImplementation((_, role) => {
    const post = z.reserveFor === role ? z.assigned.reserve : role === 'near' ? 'guard' : z.assigned[role]
    const team = post && s[post]
    if (post && team && !team.paused) return { post, shipIds: team.shipIds, teamIds: team.teamIds }
  })
  vi.mocked(fightSiege).mockImplementation((_, role, order) => {
    expect(z.critical).toBe(true)
    expect(role).toBe(order.line === 'final' ? 'near' : order.line === 'strike' ? 'supply' : order.line)
    if (!z.orders.auto) return
    const call = { ...order, at: s.clockMs, role: role as WarLine }
    const p = plan(call)
    if (p.stop) return
    if (p.replace) {
      z.reserveFor = 'near'
      z.assigned.reserve = 'mission'
      delete z.assigned.trade
    }
    const deployed = siegeUnit(rt, role)
    if (!deployed) return
    orders.push(call)
    const fleet = deployed.shipIds.map(shipId => ({ shipId, s: 1, a: 2, h: 3, weapons: [] }))
    const targets = p.marks ?? siegeTasks(order).map(t => ({ role: t.role!, killedMs: 100 }))
    const destroyed = siegePack(order).reduce((a, b) => a + b) - targets.filter(t => !('killedMs' in t)).length
    return { outcome: p.loss ? 'defeat' : 'victory', durationMs: p.duration ?? 1000, reward: {}, ammoUsed: {},
      destroyed, siege: siegeEvidence(fleet, targets) }
  })
  vi.mocked(finishSiegeFight).mockImplementation((_, role, result) => {
    if (result.outcome === 'defeat') s[siegeUnit(rt, role)!.post]!.paused = true
  })
  function save() {
    const before = z.war
    z.war = cleanWar(JSON.parse(JSON.stringify(before)), g)
    expect(z.war).toEqual(before)
  }
  function step(by = warNext(rt)) {
    expect(by).toBeGreaterThan(0)
    expect(by).toBeLessThan(Infinity)
    s.clockMs += by
    reconcileWar(rt)
  }
  function run(reload = false) {
    reconcileWar(rt)
    for (let steps = 0; warActive(g); steps++) {
      expect(steps).toBeLessThan(210)
      if (reload) save()
      step()
    }
    save()
  }
  return { rt, g, z, s, orders, ends, intelligence, save, step, run }
}

describe('regional siege mobilization', () => {
  it('暂停正式攻城期间满足全部动员条件也保持空闲，清剿结果照常保留', () => {
    const { rt, g, z, save } = fixture()
    delete rt.ctx.stationSiegeSimulation
    expect(warView(rt)).toMatchObject({ drillOnly: true, population: 40, located: true, reports: 2, strategic: true, joint: true })
    reconcileWar(rt)
    expect(z.war).toMatchObject({ phase: 'idle', sequence: 0, resolved: false })
    expect(warNext(rt)).toBe(Infinity)
    g.frontier.director.bases[2].cleared = true
    reconcileWar(rt)
    expect(z.war).toMatchObject({ phase: 'idle', sequence: 0, resolved: true, outcome: 'cleared' })
    save()
  })

  it('requires residents, two distinct fresh reports at both sources, a strategic hit and a returned joint force', () => {
    const { rt, g, z, s, step } = fixture()
    const b = g.frontier.director.bases[1]
    const resident = g.population.people.pop()!
    reconcileWar(rt)
    expect(warActive(g)).toBe(false)
    g.population.people.push(resident)
    b.defenses[1].trip.id = 'v1'
    reconcileWar(rt)
    expect(warView(rt).reports).toBe(1)
    b.defenses[1].trip.id = 'v2'
    b.defenses[1].at = s.clockMs - 12 * hour
    expect(warView(rt).reports).toBe(1)
    b.defenses[1].at = s.clockMs - 1
    g.frontier.cutId = 0
    reconcileWar(rt)
    expect(warActive(g)).toBe(false)
    g.frontier.cutId = 1
    z.war = newWar()
    reconcileWar(rt)
    expect(warActive(g)).toBe(false)
    noteJointReturn(g)
    reconcileWar(rt)
    expect(warView(rt)).toMatchObject({ phase: 'warning', round: 0, remainingMs: 30 * minute, joint: true })
    step(30 * minute - 1)
    expect(beginSiege).not.toHaveBeenCalled()
    s.sources[2].cleared = true
    step(1)
    expect(z.war).toMatchObject({ phase: 'idle', resolved: true, outcome: 'cleared' })
    expect(beginSiege).not.toHaveBeenCalled()
    expect(endSiege).not.toHaveBeenCalled()
    expect(warNext(rt)).toBe(Infinity)
  })

  it('uses actual scouting flights and a cut supply counterattack, including a report received during closure', () => {
    const { rt, g, s, z } = fixture()
    z.war = newWar()
    const d = g.frontier.director = newPirates([false, false, false])
    for (let i = 0; i <= 6; i++) {
      const scene = i === 6 ? { trips: [], cutId: 1 } : {
        trips: [{ id: 'v' + (i + 1), kind: i < 3 ? 'mine' as const : 'mission' as const,
          route: i < 3 ? 'ore-x' : 'local', loaded: i < 3, returning: i === 3 }],
      }
      s.clockMs = i * SCOUT_MS
      updatePirates(d, s.clockMs, scene)
      expect(d.active?.action).toBe([0, 0, 1, 2, 3, 3, 15][i])
      while (d.active) {
        s.clockMs = d.active.dueAt
        const wave = updatePirates(d, s.clockMs, scene)
        if (wave) settlePirateWave(d, s.clockMs, { id: wave.id, wave: wave.wave, won: false, intercepted: false, destroyed: 0 })
      }
    }
    z.closed = true
    noteJointReturn(g)
    expect(warView(rt)).toMatchObject({ joint: true, located: true, reports: 2 })
    reconcileWar(rt)
    expect(warActive(g)).toBe(false)
    z.closed = false
    z.lastReopen = s.clockMs
    delete s.mission
    delete s.mission2
    g.trade = { ...g.trade!, runs: 0, kind: 'surplus', leg: { ...g.trade!.leg!, phase: 'outbound', units: 2 } }
    gatherTraffic(rt)
    reconcileWar(rt)
    expect(warActive(g)).toBe(false)
    s.clockMs += 5000
    reconcileWar(rt)
    expect(z.war.phase).toBe('warning')
  })
})

describe('siege timetable, evidence and finite stock', () => {
  it('fights 2,040 actual ships across 188 waves with three simultaneous fronts and one final guard', () => {
    const { rt, g, s, z, orders, ends, run } = fixture()
    const start = s.clockMs
    delete g.trade
    g.association = { version: 1, contacted: true, delivered: 100, escorted: false, partner: false, maintenance: 0,
      route: { durationMs: minute, capacityM3: 8 }, handover: { reserve: 0, stock: 1 } }
    run(true)
    expect(orders).toHaveLength(188)
    expect(orders.slice(0, 3).map(o => o.role)).toEqual(['near', 'trade', 'supply'])
    for (let round = 0; round < 12; round++) {
      const starts = orders.filter(o => o.round === round && !o.wave && o.line !== 'final')
      expect(starts.map(o => (o.at - start) / minute)).toEqual(Array(3).fill(30 + round * 15))
      expect(starts.map(o => o.scale)).toEqual(Array(3).fill([1.7, 1.85, 2][Math.floor(round / 4)]))
    }
    expect(orders.slice(-8).every(o => o.line === 'final' && o.role === 'near' && o.scale === 1.85)).toBe(true)
    expect(z.war).toMatchObject({ phase: 'idle', deployed: 2040, destroyed: 2040, resolved: true, outcome: 'repelled' })
    expect(ends).toEqual([{ defeat: false, landed: 0, light: false, heavy: false, tradeBlocked: false }])
    expect(spoilsView(rt)).toMatchObject({ pending: 40, collected: 0, pendingGoods: { 'part-armor-plate': 4000, 'part-qchip': 400 } })
    expect(warNext(rt)).toBe(Infinity)
    expect(finishSiegeFight).toHaveBeenCalledTimes(188)
  })

  it('uses the supply role for a preselected 36-ship strike, skipping the other 612 and their spoils', () => {
    const { rt, z, orders, run, step, save } = fixture()
    reconcileWar(rt)
    expect(warCommand(rt, { kind: 'war-strike', enabled: 1 })).toEqual({ ok: false, reason: 'invalid-action' })
    expect(warCommand(rt, { kind: 'war-strike', enabled: true })).toEqual({ ok: true })
    expect(beginSiege).not.toHaveBeenCalled()
    step()
    save()
    expect(warView(rt)).toMatchObject({ phase: 'strike', canSetStrike: false })
    expect(warCommand(rt, { kind: 'war-strike', enabled: false })).toEqual({ ok: false, reason: 'busy' })
    run(true)
    expect(orders.filter(o => o.role === 'supply').map(o => o.line)).toEqual(['strike', 'strike', 'strike'])
    expect(z.war).toMatchObject({ deployed: 1428, destroyed: 1428, resolved: true, relays: 0 })
    expect(spoilsView(rt)).toMatchObject({ pending: 29, supply: { pending: 1 } })
    expect(z.spoils.batches[12]).toBe('pending')
  })

  it('delays each following round until all current fights finish, dropping an empty trade lane', () => {
    const { rt, g, z, s, orders, run } = fixture(o => o.line === 'supply' && o.round === 0 ? { duration: 4 * minute } : {})
    const start = s.clockMs
    delete g.trade
    run(true)
    expect(orders.filter(o => o.line === 'trade')).toHaveLength(0)
    expect(orders.find(o => o.line === 'supply' && o.round === 1)?.at).toBe(start + 50 * minute)
    expect(orders.find(o => o.line === 'near' && o.round === 11)?.at).toBe(start + 200 * minute)
    expect(z.war).toMatchObject({ deployed: 1392, tradeBlocked: false, relays: 0 })
    expect(spoilsView(rt)).toMatchObject({ pending: 28, trade: { pending: 0 } })
  })

  it('counts uncovered relay breakthroughs at segment boundaries, never phantom kills or shipments', () => {
    const { rt, z, s, orders, run, step } = fixture()
    delete s.mission
    delete s.mission2
    reconcileWar(rt)
    step()
    expect(z.war).toMatchObject({ deployed: 8, destroyed: 0, relays: 0, tradeBlocked: true })
    expect(warView(rt).fronts.map(f => f.state)).toEqual(['fighting', 'lost', 'lost'])
    run(true)
    expect(orders).toHaveLength(68)
    expect(orders.at(-1)?.scale).toBe(2)
    expect(z.war).toMatchObject({ deployed: 744, destroyed: 744, resolved: false, outcome: 'held', relays: 3 })
    expect(spoilsView(rt).pending).toBe(16)
    expect(warNext(rt)).toBe(24 * hour)
  })

  it('retains stopped supply results while later relay breakthroughs interpolate the final scale', () => {
    const { z, orders, run } = fixture(o => o.line === 'supply' && o.round === 4 ? { stop: true } : {})
    run(true)
    expect(z.war).toMatchObject({ relays: 2, deployed: 1608, resolved: false })
    expect(orders.at(-1)?.scale).toBe(1.95)
  })

  it('finishes only already committed waves after clearing a source and releases locks once', () => {
    const { rt, s, z, run, save, step } = fixture(o => ({ duration: { near: 3000, trade: 2000, supply: 1000 }[o.role] }))
    reconcileWar(rt)
    step()
    s.sources[1].cleared = true
    step()
    save()
    expect(z.war.destroyed).toBe(8)
    run(true)
    expect(z.war).toMatchObject({ deployed: 24, destroyed: 24, resolved: true, outcome: 'cleared' })
    expect(spoilsView(rt).pending).toBe(0)
    expect(finishSiegeFight).toHaveBeenCalledTimes(3)
    expect(endSiege).toHaveBeenCalledTimes(1)
    reconcileWar(rt)
    expect(endSiege).toHaveBeenCalledTimes(1)
  })

  it('collapses an unstaffed defence into one incident, preserving effective-time protection and requiring fresh intel', () => {
    const { rt, s, z, ends, run, step, intelligence } = fixture()
    z.orders.auto = false
    run()
    expect(ends).toEqual([{ defeat: true, landed: 2, light: true, heavy: true, tradeBlocked: false }])
    expect(z.war).toMatchObject({ deployed: 0, destroyed: 0, resolved: false })
    expect(finishSiegeFight).not.toHaveBeenCalled()
    expect(spoilsView(rt).pending).toBe(0)
    expect(warNext(rt)).toBe(24 * hour)
    step(64 * hour)
    expect(warNext(rt)).toBe(Infinity)
    z.closed = false
    reconcileWar(rt)
    expect(warActive(rt.g)).toBe(false)
    expect(ends).toHaveLength(1)
    intelligence()
    reconcileWar(rt)
    expect(z.war).toMatchObject({ phase: 'warning', sequence: 2, nextAt: s.clockMs + 30 * minute })
  })
})

describe('war outcomes and save integrity', () => {
  it('attributes each final objective independently and pays only intact targets or controlled wrecks', () => {
    const { rt, orders, ends, run } = fixture(o => {
      if (o.line !== 'final') return {}
      if (o.wave === 1) return { duration: 30_000, marks: [{ role: 'jammer', completedMs: 30_000 }, { role: 'jammer', killedMs: 100 }] }
      if (o.wave === 3) return { duration: minute, marks: [{ role: 'lander', killedMs: 20 }, { role: 'lander', completedMs: minute }] }
      if (o.wave === 5) return { duration: minute, marks: [{ role: 'saboteur', completedMs: minute }] }
      if (o.wave === 6) return { duration: 90_000, marks: [{ role: 'siege', completedMs: 90_000 }, { role: 'jammer', killedMs: 100 }] }
      return {}
    })
    run(true)
    expect(orders).toHaveLength(188)
    expect(ends).toEqual([{ defeat: false, landed: 1, light: true, heavy: true, tradeBlocked: false }])
    expect(spoilsView(rt).objectives).toEqual(['unsecured', 'unsecured', 'unsecured', 'pending'])
    expect(rt.g.siege.war.destroyed).toBe(2036)
  })

  it('does not restore already stopped landers or retroactively add light damage after the guard fails', () => {
    const { rt, ends, z, run } = fixture(o => o.line === 'final' && o.wave === 6 ? { stop: true } : {})
    run(true)
    expect(ends).toEqual([{ defeat: true, landed: 0, light: false, heavy: true, tradeBlocked: false }])
    expect(z.war).toMatchObject({ deployed: 2016, destroyed: 2016 })
    expect(spoilsView(rt).objectives).toEqual(['pending', 'pending', 'unsecured', 'unsecured'])
  })

  it('saves the actual replacement roster and never counts an incomplete group as controlled', () => {
    const { rt, g, z, run, save, step } = fixture(o => {
      if (o.line !== 'near' || o.round) return {}
      if (!o.wave) return { loss: true }
      return o.wave === 1 ? { replace: true } : {}
    })
    delete g.trade
    reconcileWar(rt)
    step()
    step()
    expect(z.war.fronts[0].fight?.shipIds).toEqual(['s-trade'])
    save()
    run(true)
    expect(z.spoils.batches[24]).toBe('unsecured')
    expect(spoilsView(rt).near.pending).toBe(11)
  })

  it('drains parallel fights after a guard fails without starting more, counting only completed waves', () => {
    const { rt, z, run, ends } = fixture(o => {
      if (o.line === 'near') return { loss: true }
      return { duration: o.line === 'trade' ? 3000 : 2000 }
    })
    run(true)
    expect(z.war).toMatchObject({ deployed: 24, destroyed: 24, outcome: 'defeat' })
    expect(finishSiegeFight).toHaveBeenCalledTimes(3)
    expect(ends).toHaveLength(1)
    expect(spoilsView(rt).pending).toBe(0)
  })

  it('暂停时撤销第二次预警，保留已领和待领军需，不显示新的胜利', () => {
    const { rt, g, z, run, step, intelligence, save, ends } = fixture()
    delete g.security.mission
    delete g.security.mission2
    run()
    z.spoils.batches[24] = 'collected'
    const spoils = structuredClone(z.spoils)
    const spent = [...z.war.spent]
    step(24 * hour + minute)
    intelligence()
    reconcileWar(rt)
    expect(z.war).toMatchObject({ sequence: 2, phase: 'warning' })
    save()
    delete rt.ctx.stationSiegeSimulation
    reconcileWar(rt)
    save()
    expect(z.war).toMatchObject({ phase: 'idle', spent, resolved: false })
    expect(warView(rt).outcome).toBeUndefined()
    expect(warNext(rt)).toBe(Infinity)
    expect(z.spoils).toEqual(spoils)
    expect(ends).toHaveLength(1)
  })

  it('retains batch identities and does not queue another siege from reports received during protection', () => {
    const { rt, g, z, run, step, intelligence } = fixture()
    delete g.security.mission
    delete g.security.mission2
    run()
    z.spoils.batches[24] = 'collected'
    step(23 * hour)
    intelligence()
    step(hour)
    expect(warNext(rt)).toBe(Infinity)
    expect(warActive(g)).toBe(false)
    step(minute)
    intelligence()
    run(true)
    expect(z.war.sequence).toBe(2)
    expect(spoilsView(rt)).toMatchObject({ collected: 1, pending: 15, secured: 16 })
  })

  it('rejects forged phase, times, units, enemy credit, loot and objective evidence', () => {
    const { rt, g, z, step, save } = fixture()
    expect(cleanWar(undefined, g)).toEqual(newWar())
    reconcileWar(rt)
    expect(() => cleanWar({ ...z.war, nextAt: z.war.nextAt - 1 }, g)).toThrow()
    step()
    save()
    const invalid = (fn: (w: typeof z.war) => void) => {
      const w = structuredClone(z.war)
      fn(w)
      expect(() => cleanWar(w, g)).toThrow()
    }
    invalid(w => { w.deployed = 23 })
    invalid(w => { w.deployed = 25 })
    invalid(w => { w.destroyed = 1 })
    invalid(w => { w.fronts.reverse() })
    invalid(w => { w.resolved = true })
    invalid(w => { w.fronts[0].state = 'waiting' })
    invalid(w => { w.fronts[0].fight!.shipIds = ['s-trade'] })
    invalid(w => { w.fronts[0].fight!.teamIds = ['t-supply'] })
    invalid(w => { w.fronts[0].fight!.endAt++ })
    invalid(w => { w.fronts[0].fight!.result.reward = { armor: 1 } })
    invalid(w => { w.fronts[0].fight!.result.destroyed = 9 })
    invalid(w => { w.fronts[0].fight!.result.siege!.fleet[0].shipId = 'unknown' })
    invalid(w => { w.fronts[0].fight!.result.siege!.targets.push({ role: 'relay' }) })
    invalid(w => { w.fronts[0].fight!.result.siege!.heavy = true })
    invalid(w => { w.spent = [2, 2] })
    invalid(w => { w.spent = [0] })
    invalid(w => { w.spent = [38] })
    invalid(w => { w.spent = [40] })
    invalid(w => { w.jointId = g.frontier.director.sequence + 1 })
    z.spoils.batches[0] = 'pending'
    expect(() => cleanWar(z.war, g)).toThrow()
  })

  it('produces the same settlement with interrupted online steps, exact deadlines and repeated reloads', () => {
    const plan = (o: Order) => ({ duration: { near: 501, trade: 900, supply: 702 }[o.role] })
    const offline = fixture(plan)
    offline.run()
    const online = fixture(plan)
    const { rt, g, z, s, step, save } = online
    reconcileWar(rt)
    while (warActive(g)) {
      const next = warNext(rt)
      if (next > 1) step(next - 1)
      save()
      step()
      reconcileWar(rt)
    }
    expect(s.clockMs).toBe(offline.s.clockMs)
    expect(z.war).toEqual(offline.z.war)
    expect(z.spoils).toEqual(offline.z.spoils)
    expect(online.ends).toEqual(offline.ends)
    expect(online.orders).toEqual(offline.orders)
  })
})
