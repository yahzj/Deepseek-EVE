import { describe, expect, it } from 'vitest'
import { buildSimContext } from '../../data/src/context'
import { DEFENSIVE_MIX_PROFILE, sustainFixture } from '../../../tools/enemy-formation-sustain'
import { addShipToFleet } from '../src/fleetBook'
import { newAssociation, TRIAL_UNITS } from '../src/playerStation/associationModel'
import { advanceStationCrew, CREW_QUALIFICATION_MS, crewTrainingMs, stationCrewCommand } from '../src/playerStation/crew'
import { newFrontier } from '../src/playerStation/frontierSave'
import { PlayerStationGameRuntime } from '../src/playerStation/gameRuntime'
import { createPlayerStationGame } from '../src/playerStation/gameSave'
import { handoverView } from '../src/playerStation/handover'
import { simulateHandover } from '../src/playerStation/handoverDrill'
import { cleanTrade } from '../src/playerStation/trade'

const ctx = buildSimContext()
const ammo = 'ammo-kinetic-l'
const hour = 3_600_000

function station(lines = 1) {
  const fleet = [...Array<string>(5).fill('sh-hammerhead'), 'sh-wh-d-frigate']
  const { state, roster } = sustainFixture(ctx, { ...DEFENSIVE_MIX_PROFILE, fleet, rangeEwModules: 1 }, 20261224)
  state.shipId = addShipToFleet(state, 'sh-falconet')
  const g = state.playerStation = createPlayerStationGame()
  g.active = g.discovered = g.station.built = true
  const cells = ['power', 'life-support', 'life-support', 'life-support', 'service', 'warning', 'training'] as const
  g.station.cells = cells.map((kind, cellIndex) => ({ kind, cellIndex, enabled: true }))
  g.development.levels = { 0: 3, 1: 3, 2: 3, 3: 3 }
  for (const id of ['station-simulation', 'station-joint'] as const) {
    g.research.archives[id] = { completed: true, progressMs: 3 * hour }
  }
  for (const p of g.population.people.slice(0, 60)) Object.assign(p, { status: 'resident', receiveMs: 120_000 })
  g.training.qualifications.fill('engineer', 0, 60)
  const rt = new PlayerStationGameRuntime(state, ctx)
  const teams = Array.from({ length: lines }, (_, line) => roster.map(id => {
    const shipId = line ? addShipToFleet(state, state.fleet[id]!.defId!) : id
    if (line) state.fleet[shipId] = structuredClone(state.fleet[id]!)
    const tier = rt.crewHost.ship(shipId)!.tier
    expect(stationCrewCommand(g.crew, rt.crewHost, { kind: 'create', shipId, tier }).ok).toBe(true)
    const team = g.crew.teams.at(-1)!
    advanceStationCrew(g.crew, rt.crewHost, CREW_QUALIFICATION_MS)
    const course = rt.crewHost.ship(shipId)!.trainingTags.includes('electronic') ? 'electronic' : 'fire-control'
    expect(stationCrewCommand(g.crew, rt.crewHost, { kind: 'plan', teamId: team.id, course, target: team.potential }).ok).toBe(true)
    advanceStationCrew(g.crew, rt.crewHost, crewTrainingMs(0, team.potential))
    expect(team.growth).toBe(team.potential)
    return team.id
  }))
  expect(rt.command('security', { kind: 'guard', teamIds: teams[0] }).ok).toBe(true)
  expect(g.siege.orders).toMatchObject({ auto: false, budget: 80_000 })
  expect(rt.command('siege', { kind: 'orders', orders: { ...g.siege.orders, auto: true, expensive: true,
    supply: teams[1] ?? [], trade: teams[2] ?? [] } }).ok).toBe(true)
  if (lines === 3) g.association = { ...newAssociation(), contacted: true, delivered: TRIAL_UNITS,
    route: { durationMs: 60_000, capacityM3: 100 }, handover: { stock: 0, reserve: 0 } }
  return rt
}

function observe(rt: PlayerStationGameRuntime, after: (sim: PlayerStationGameRuntime) => void) {
  class ObservedRuntime extends PlayerStationGameRuntime {
    override advance(deltaMs: number) {
      super.advance(deltaMs)
      after(this)
    }
  }
  return new ObservedRuntime(rt.state, rt.ctx)
}

describe('交班无损演练', () => {
  it('未授权、守备暂停、无弹或剩余额度不足时不补发资源', async () => {
    const rt = station(), { g, state } = rt
    g.siege.orders.auto = false
    expect(await simulateHandover(rt)).toMatchObject({ passed: false, reason: 'guard', deployed: 0 })
    g.siege.orders.auto = true
    g.security.guard!.paused = true
    expect(await simulateHandover(rt)).toMatchObject({ passed: false, reason: 'guard', deployed: 0 })
    g.security.guard!.paused = false
    g.siege.remaining = 1
    expect(await simulateHandover(rt)).toEqual({ passed: false, reason: 'supplies', deployed: 0, destroyed: 0, spent: {} })
    g.siege.remaining = g.siege.orders.budget
    state.warehouse.items[ammo] = 0
    expect(await simulateHandover(rt)).toMatchObject({ passed: false, reason: 'supplies', spent: {} })
    expect(g.siege.closed).toBe(false)
  })

  it('预警期内按真实订单生产，旧预案的授权不重置', async () => {
    const rt = station(), { state, g } = rt
    const blueprintId = 'bp-ammo-kinetic'
    g.station.cells.push({ kind: 'manufacturing', cellIndex: 7, enabled: true })
    g.research.archives['station-manufacturing'] = { completed: true, progressMs: 2 * hour }
    g.research.archives['station-supplies'] = { completed: true, progressMs: 2.5 * hour }
    state.learnedRecipes = [blueprintId]
    const { input, output } = rt.manufacturingHost.recipe(blueprintId)!
    Object.assign(state.warehouse.items, input)
    state.warehouse.items[ammo] = rt.securityView().guardSupplies!.need[ammo]
    expect(rt.command('manufacturing', { kind: 'assign', personIndex: 59, cellIndex: 7, blueprintId, batches: 1 }).ok).toBe(true)
    g.siege.orders.budget = 31_000
    g.siege.remaining = 30_000
    const before = structuredClone(state)
    let stop = false
    const result = await simulateHandover(observe(rt, sim => {
      if (!sim.g.siege.war.deployed) return
      expect(sim.g.siege.remaining).toBe(30_000 - sim.g.siege.spent[ammo])
      expect(sim.host.available(ammo)).toBe(before.warehouse.items[ammo] + output[ammo] - sim.g.siege.spent[ammo])
      stop = true
    }), undefined, () => stop)
    expect(result).toMatchObject({ passed: false, reason: 'cancelled', deployed: 8 })
    expect(rt.state).toEqual(before)
  })

  it('允许立即取消，也能在三线首波后取消并保留本次实际消耗', async () => {
    const rt = station(3)
    const before = structuredClone(rt.state)
    expect(await simulateHandover(rt, undefined, () => true)).toMatchObject({ reason: 'cancelled', deployed: 0 })
    let stop = false
    const result = await simulateHandover(rt, n => {
      if (n > 0) setTimeout(() => { stop = true }, 0)
    }, () => stop)
    expect(result).toMatchObject({ passed: false, reason: 'cancelled', deployed: 24, destroyed: 0 })
    expect(result.spent[ammo]).toBeGreaterThan(0)
    expect(rt.state).toEqual(before)
  })

  it('守备失利按实战失败结算，副本的失能和封港不回写', async () => {
    const rt = station()
    const team = rt.g.security.guard!.teamIds.at(-1)!
    expect(rt.command('security', { kind: 'unguard' }).ok).toBe(true)
    expect(rt.command('security', { kind: 'guard', teamIds: [team] }).ok).toBe(true)
    const before = structuredClone(rt.state)
    const result = await simulateHandover(rt)
    expect(result).toMatchObject({ passed: false, reason: 'defeat' })
    expect(result.deployed).toBeGreaterThan(0)
    expect(rt.state).toEqual(before)
  })

  it('沿用提前截援命令，只将实际接战的援军计入战报', async () => {
    const rt = station(2)
    expect(rt.command('siege', { kind: 'war-strike', enabled: true }).ok).toBe(true)
    const before = structuredClone(rt.state)
    expect(await simulateHandover(rt)).toMatchObject({ passed: true, deployed: 780 })
    expect(rt.state).toEqual(before)
  }, 60_000)

  it('有商路并授权三线时完整调度 2040 艘，按弹药实耗记账', async () => {
    const rt = station(3)
    const before = structuredClone(rt.state)
    const spent: Record<string, number> = {}
    const result = await simulateHandover(observe(rt, sim => {
      if (sim.g.siege.war.phase !== 'idle') return
      for (const [id, count] of Object.entries(before.warehouse.items)) {
        const used = count - sim.host.available(id)
        if (used) spent[id] = used
      }
    }))
    expect(result).toMatchObject({ passed: true, deployed: 2040 })
    expect(result.destroyed).toBeGreaterThan(0)
    expect(result.spent[ammo]).toBeGreaterThan(0)
    expect(result.spent).toEqual(spent)
    expect(handoverView(rt).proof).toBeUndefined()
    expect(rt.state).toEqual(before)
  }, 90_000)

  it('近站独守在清场前后结果相同，战后两小时内补足下一次预装才能通过', async () => {
    const rt = station(), { state, g } = rt
    const before = structuredClone(state), progress: number[] = []
    const result = await simulateHandover(rt, n => progress.push(n))
    expect(result).toMatchObject({ passed: true, deployed: 744 })
    expect(result.destroyed).toBeGreaterThan(648)
    expect(result.spent[ammo]).toBeGreaterThan(0)
    expect(progress[0]).toBe(0)
    expect(progress.at(-1)).toBe(1)
    expect(progress.length).toBeGreaterThan(12)
    expect(progress).toEqual([...progress].sort((a, b) => a - b))
    expect(state).toEqual(before)
    g.frontier = newFrontier([true, true, true])
    for (const source of g.security.sources) source.cleared = true
    Object.assign(g.siege.war, { resolved: true, outcome: 'cleared', sequence: 7, deployed: 2040, destroyed: 1998 })
    g.siege.spent = { [ammo]: 12345 }
    state.rng = { seed: 9999, count: 98765 }
    state.gameMs = g.security.clockMs = g.station.clockMs = 1234 * hour
    const cleared = structuredClone(state)
    expect(await simulateHandover(rt)).toEqual(result)
    expect(state).toEqual(cleared)

    let ended = 0, elapsed = 0
    g.siege.remaining = result.spent[ammo] + rt.securityView().guardSupplies!.need[ammo] - 1
    const short = await simulateHandover(observe(rt, sim => {
      if (sim.g.siege.war.phase !== 'idle') return
      ended ||= sim.g.security.clockMs
      elapsed = sim.g.security.clockMs - ended
    }))
    expect(short).toEqual({ ...result, passed: false, reason: 'recovery' })
    expect(elapsed).toBe(2 * hour)

    state.warehouse.items[ammo] = g.siege.remaining
    g.siege.remaining = g.siege.orders.budget
    g.research.archives['station-dispatch'] = { completed: true, progressMs: 2 * hour }
    const shipId = addShipToFleet(state, 'sh-humpback')
    g.shipLocks[shipId] = 'trade'
    g.trade = cleanTrade({
      version: 1, kind: 'ammo', itemId: ammo, shipId, status: 'stopping', reason: 'stopped',
      quantity: 1, price: 1, budget: 1, reserve: 0, trips: 1, risk: 'open', runs: 1, filled: 1, gross: 1, amount: 1,
      escortAfter: 0, leg: { phase: 'returning', units: 1, filled: 1, progressMs: 0, durationMs: ended + 2 * hour },
    }, g)
    const inTransit = structuredClone(state)
    expect(await simulateHandover(rt)).toEqual(result)
    expect(state).toEqual(inTransit)
  }, 90_000)
})
