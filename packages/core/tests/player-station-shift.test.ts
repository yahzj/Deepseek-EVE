import { describe, expect, it } from 'vitest'
import { buildSimContext } from '@whale/data'
import { createInitialState } from '../src/state'
import { cleanPlayerStationGame, createPlayerStationGame } from '../src/playerStation/gameSave'
import { PlayerStationGameRuntime } from '../src/playerStation/gameRuntime'
import { advanceStationRefining as refine, cleanStationRefining, createStationRefining, stationRefiningCommand,
  stationRefiningView, type StationRefiningHost } from '../src/playerStation/refining'
import { advanceStationManufacturing as make, cleanStationManufacturing, createStationManufacturing,
  stationManufacturingCommand, stationManufacturingRequests, stationManufacturingView,
  type StationManufacturingHost } from '../src/playerStation/manufacturing'

const minute = 60_000
const assign = { kind: 'assign', cellIndex: 3, personIndex: 0, itemId: 'ore' } as const
const build = { kind: 'assign', cellIndex: 4, personIndex: 0, blueprintId: 'part', shortage: 'return', batches: 1 } as const

function factory() {
  const ref = createStationRefining(), mfg = createStationManufacturing()
  const stock: Record<string, number> = { ore: 248, metal: 0, gas: 0, parts: 0 }
  const busy = new Set<number>()
  const host: StationManufacturingHost = {
    residents: () => [0, 1, 2], personAvailable: i => !busy.has(i),
    automaticWorker: (i, substitute) => !substitute || i === 2,
    slots: () => 2, facilityAvailable: () => true, powered: () => true,
    recipe: () => ({ cycleMs: 1000, input: { metal: 20, gas: 10 }, output: { parts: 3 } }),
    available: id => stock[id] ?? 0,
    settle(input, output) {
      if (Object.entries(input).some(([id, n]) => stock[id] < n)) return false
      for (const [id, amount] of Object.entries(input)) stock[id] -= amount
      for (const [id, amount] of Object.entries(output)) stock[id] += amount
      return true
    },
  }
  const furnace: StationRefiningHost = { ...host, recipe: () => ({ cycleMs: minute, batchUnits: 100 }),
    output: () => ({ metal: 20 }) }
  return { ref, mfg, stock, busy, host, furnace }
}

describe('industrial shifts', () => {
  it('keeps the old default and shows the 29-minute stall, the next 52 ore and the operator', () => {
    const { ref, furnace, stock } = factory()
    stationRefiningCommand(ref, furnace, assign)
    refine(ref, furnace, 31 * minute)
    const run = stationRefiningView(ref, furnace).runs[0]
    expect(run).toMatchObject({ personIndex: 0, batchesDone: 2, blocked: 'materials', stalled: { ms: 29 * minute },
      deficits: [{ id: 'ore', stock: 48, reserve: 0, need: 100, short: 52 }] })
    expect(run.decision).toBeUndefined()
    expect(stationRefiningCommand(ref, furnace, { kind: 'shift', mode: 'return', cellIndex: 3 }).ok).toBe(true)
    expect(ref.runs[0].waitingFor).toBe(0)
    expect(ref.runs[0].personIndex).toBeUndefined()
    expect(stationRefiningCommand(ref, furnace, { ...assign, personIndex: 1 }).ok).toBe(false)
    stock.ore += 52
    refine(ref, furnace, minute)
    expect(stock).toMatchObject({ metal: 60, ore: 0 })
    expect(ref.runs[0].waitingFor).toBe(0)
    refine(ref, furnace, minute)
    expect(stationRefiningView(ref, furnace).runs[0]).toMatchObject({
      stalled: { ms: minute }, downtime: { materials: 30 * minute },
    })
  })

  it('forecasts release for 609 batches with current progress and distinguishes the last affordable batch', () => {
    const { ref, stock, furnace } = factory()
    stock.ore = 60900
    furnace.factor = () => 0.8
    stationRefiningCommand(ref, furnace, { ...assign, batches: 609 })
    refine(ref, furnace, 1)
    const decision = () => stationRefiningView(ref, furnace).runs[0].decision
    expect(decision()).toEqual({ ms: 609 * 48000 - 1, batches: 609, completes: true })
    stock.ore = 200
    expect(decision()).toEqual({ ms: 96000 - 1, batches: 2, completes: false })
    refine(ref, furnace, 95999)
    expect(stock.metal).toBe(40)
    expect(decision()).toBeUndefined()
  })

  it('preserves fractional work and reserves through shortage, pause, save, manual takeover and completion', () => {
    const { mfg, host, stock, busy } = factory()
    host.factor = () => 0.8
    stock.metal = 28; stock.gas = 10
    stationManufacturingCommand(mfg, host, { ...build, reserve: { metal: 8 } })
    make(mfg, host, 1)
    const { progressMs, remainder } = mfg.runs[0]
    expect(remainder).toBeGreaterThan(0)
    stock.metal = 24; stock.gas = 5
    make(mfg, host, minute)
    expect(stationManufacturingView(mfg, host).runs[0].deficits.map(d => d.short)).toEqual([4, 5])
    expect(stationManufacturingRequests(mfg, host)).toEqual([])
    stationManufacturingCommand(mfg, host, { kind: 'pause', cellIndex: 4 })
    const restored = cleanStationManufacturing(mfg)
    stock.metal = 28; stock.gas = 10
    make(restored, host, minute)
    expect(restored.runs[0]).toMatchObject({ paused: true, waitingFor: 0, progressMs, remainder })
    busy.add(0)
    stationManufacturingCommand(restored, host, { kind: 'resume', cellIndex: 4 })
    make(restored, host, minute)
    expect(stationManufacturingView(restored, host).runs[0].blocked).toBe('person')
    expect(stationManufacturingCommand(restored, host, { kind: 'takeover', personIndex: 0, cellIndex: 4 }).ok).toBe(false)
    expect(stationManufacturingCommand(restored, host, { kind: 'takeover', personIndex: 1, cellIndex: 4 }).ok).toBe(true)
    expect(restored.runs[0].shortage).toBeUndefined()
    make(restored, host, 798)
    expect(stock.parts).toBe(0)
    make(restored, host, 1)
    expect(stock).toMatchObject({ parts: 3, gas: 0, metal: 8 })
    expect(restored.runs[0].personIndex).toBeUndefined()
  })

  it('settles only one of two simultaneous claims and resumes completed work once, even across power loss', () => {
    const { mfg, host, stock } = factory()
    stock.gas = 10; stock.metal = 20
    stationManufacturingCommand(mfg, host, build)
    stationManufacturingCommand(mfg, host, { ...build, slot: 1, personIndex: 1 })
    make(mfg, host, 1000)
    expect(stock.parts).toBe(3)
    expect(mfg.runs[1]).toMatchObject({ waitingFor: 1, progressMs: 1000 })
    const loaded = cleanStationManufacturing(mfg)
    stock.gas = 10; stock.metal = 20
    host.powered = () => false
    make(loaded, host, minute)
    expect(stationManufacturingView(loaded, host).runs[1]).toMatchObject({ blocked: 'power', waitingFor: 1 })
    expect(loaded.runs[1].personIndex).toBeUndefined()
    expect(stock.parts).toBe(3)
    host.powered = () => true
    make(loaded, host, 0)
    make(loaded, host, minute)
    expect(stock).toMatchObject({ parts: 6, metal: 0, gas: 0 })
    expect(loaded.runs.map(run => run.batchesDone)).toEqual([1, 1])
  })

  it('does not reassign a busy worker, a specialist, a paused line or a cancelled order', () => {
    const { mfg, host, stock, busy } = factory()
    stationManufacturingCommand(mfg, host, { ...build, shortage: 'handoff' })
    busy.add(0); busy.add(2)
    stock.gas = 10; stock.metal = 20
    make(mfg, host, minute)
    expect(mfg.runs[0].personIndex).toBeUndefined()
    busy.delete(2)
    make(mfg, host, 1)
    expect(mfg.runs[0]).toMatchObject({ personIndex: 2, progressMs: 1 })
    stationManufacturingCommand(mfg, host, { kind: 'pause', cellIndex: 4 })
    stock.gas = 0
    make(mfg, host, minute)
    expect(mfg.runs[0].personIndex).toBe(2)
    stationManufacturingCommand(mfg, host, { kind: 'resume', cellIndex: 4 })
    expect(mfg.runs[0].waitingFor).toBe(2)
    stationManufacturingCommand(mfg, host, { kind: 'stop', cellIndex: 4 })
    stock.gas = 10
    make(mfg, host, minute)
    expect(stationManufacturingView(mfg, host).runs[0].blocked).toBe('no-run')
    expect(stock.parts).toBe(0)
  })

  it('closes an externally satisfied stock target without reclaiming the operator or charging materials', () => {
    const { ref, stock, furnace } = factory()
    stock.ore = 0
    stationRefiningCommand(ref, furnace, { ...assign, target: 20, shortage: 'return' })
    stock.metal = 20; stock.ore = 100
    refine(ref, furnace, minute)
    expect(ref.runs[0]).toMatchObject({ targetReached: true, batchesDone: 0 })
    expect(ref.runs[0].waitingFor).toBeUndefined()
    expect(stock.ore).toBe(100)
    expect(cleanStationRefining(ref)).toEqual(ref)
  })

  it('does not recall an operator for a target already covered by another fixed order', () => {
    const { mfg, host, stock } = factory()
    stationManufacturingCommand(mfg, host, { ...build, batches: undefined, target: 3 })
    stationManufacturingCommand(mfg, host, { ...build, slot: 1, personIndex: 1, shortage: undefined })
    stock.gas = 10; stock.metal = 20
    make(mfg, host, 1)
    expect(stationManufacturingView(mfg, host).runs[0]).toMatchObject({ waitingFor: 0, blocked: 'committed' })
    expect(stationManufacturingRequests(mfg, host)).toEqual([4])
    expect(cleanStationManufacturing(mfg)).toEqual(mfg)
    make(mfg, host, 999)
    expect(stock.parts).toBe(3)
    expect(mfg.runs[0]).toMatchObject({ batchesDone: 0, targetReached: true })
    expect(mfg.runs[0].personIndex).toBeUndefined()
  })

  it('rejects fabricated policies, orphaned progress, double occupancy and impossible delay histories', () => {
    const { ref, furnace } = factory()
    const invalid = { ...assign, shortage: 'force' } as unknown as Parameters<typeof stationRefiningCommand>[2]
    expect(stationRefiningCommand(ref, furnace, invalid).ok).toBe(false)
    stationRefiningCommand(ref, furnace, { ...assign, shortage: 'return' })
    refine(ref, furnace, 3 * minute)
    for (const change of [{ shortage: 'force' }, { waitingFor: -1 }, { shortage: undefined }, { personIndex: 1 },
      { waitingBlock: 'fake' }, { stalled: { reason: 'materials', ms: minute + 1 } }, { batches: 2 }]) {
      expect(() => cleanStationRefining({ ...ref, runs: [{ ...ref.runs[0], ...change }] })).toThrow()
    }
  })
})

const ctx = buildSimContext()
function runtimeFixture() {
  const state = createInitialState({ nowWallMs: 0, seed: 20261224 })
  state.exploredGalaxies = [...ctx.galaxies.keys()]
  const game = state.playerStation = createPlayerStationGame()
  game.discovered = game.active = game.station.built = true
  game.station.clockMs = 60 * minute
  game.station.cells = [{ kind: 'power', cellIndex: 0, enabled: true }, { kind: 'life-support', cellIndex: 1, enabled: true },
    { kind: 'service', cellIndex: 2, enabled: true }, { kind: 'refinery', cellIndex: 3, enabled: true }]
  for (let i = 0; i < 3; i++) game.population.people[i] = { status: 'resident', receiveMs: 120000 }
  game.training.qualifications[0] = 'engineer'
  game.training.qualifications[2] = 'engineer'
  const runtime = new PlayerStationGameRuntime(state, ctx)
  const itemId = 'ore-veldspar', order = { ...assign, itemId }
  const { cycleMs, batchUnits } = runtime.refiningHost.recipe(itemId)!
  state.warehouse.items[itemId] = 0
  return { runtime, state, game, itemId, order, cycleMs, batchUnits }
}

describe('runtime dispatch priority', () => {
  it('checks original posts across both industries before allocating an idle substitute', () => {
    const { game, runtime, state, order, itemId, batchUnits } = runtimeFixture()
    game.station.cells.push({ kind: 'manufacturing', enabled: true, cellIndex: 4 }, { kind: 'power', enabled: true, cellIndex: 5 })
    const blueprintId = 'bp-part-circuit'
    const recipe = runtime.manufacturingHost.recipe(blueprintId)!
    for (const id of Object.keys(recipe.input)) state.warehouse.items[id] = 0
    expect(runtime.command('refining', { ...order, shortage: 'handoff' }).ok).toBe(true)
    expect(runtime.command('manufacturing', { ...build, blueprintId, personIndex: 2 }).ok).toBe(true)
    expect(runtime.command('training', { kind: 'enqueue', course: 'engineer' }).ok).toBe(true)
    Object.assign(state.warehouse.items, recipe.input, { [itemId]: batchUnits })
    runtime.advance(0)
    expect(game.training.active?.personIndex).toBe(1)
    expect(game.manufacturing.runs[0].personIndex).toBe(2)
    expect(game.refining.runs[0].personIndex).toBe(0)
    expect(runtime.refiningView().runs[0].blocked).toBeUndefined()
    runtime.command('manufacturing', { kind: 'stop', cellIndex: 4 })
    expect(game.refining.runs[0].personIndex).toBe(0)
    expect(game.manufacturing.runs[0].personIndex).toBeUndefined()
  })

  it('starts queued training at the depletion boundary, even inside one long offline step', () => {
    const setup = () => {
      const w = runtimeFixture()
      w.game.training.qualifications[2] = 'engineer'
      w.state.warehouse.items[w.itemId] = w.batchUnits
      w.runtime.command('refining', { ...w.order, shortage: 'return' })
      expect(w.runtime.command('training', { kind: 'enqueue', course: 'engineer' }).ok).toBe(true)
      expect(w.game.training.active?.personIndex).toBe(1)
      return w
    }
    const a = setup(), b = setup()
    const batch = a.runtime.refiningView().runs[0].remainingMs
    a.runtime.advance(batch + minute)
    b.runtime.advance(batch)
    expect(b.game.training.active).toMatchObject({ personIndex: 1 })
    b.runtime.advance(minute)
    expect(a.game.training.active?.progressMs).toBeGreaterThan(0)
    expect(a.game.training).toEqual(b.game.training)
    expect(a.game.refining).toEqual(b.game.refining)
  })

  it('persists released orders, rejects absent operators and lets an ordinary substitute work while the owner trains', () => {
    const { runtime, game, order, state, batchUnits, itemId } = runtimeFixture()
    expect(runtime.command('refining', { ...order, shortage: 'handoff', batches: 2 }).ok).toBe(true)
    expect(runtime.populationView().jobs).toMatchObject({ idle: { ordinary: 1, engineer: 2, researcher: 0 }, held: 0, waiting: 1 })
    expect(cleanPlayerStationGame(game)).toEqual(game)
    const invalid = structuredClone(game)
    invalid.refining.runs[0].waitingFor = 5
    expect(() => cleanPlayerStationGame(invalid)).toThrow()
    expect(runtime.command('training', { kind: 'enqueue', course: 'engineer' }).ok).toBe(true)
    expect(game.training.active?.personIndex).toBe(1)
    state.warehouse.items[itemId] = batchUnits
    runtime.advance(0)
    const { remainingMs } = runtime.refiningView().runs[0]
    expect(remainingMs).toBeGreaterThan(1)
    runtime.advance(remainingMs - 1)
    expect(game.refining.runs[0]).toMatchObject({ personIndex: 0, batchesDone: 0 })
    expect(game.training.active?.personIndex).toBe(1)
    runtime.advance(1)
    expect(game.refining.runs[0]).toMatchObject({ waitingFor: 0, batchesDone: 1 })
    expect(runtime.populationView().jobs?.idle).toEqual({ ordinary: 0, engineer: 2, researcher: 0 })
    expect(cleanPlayerStationGame(game)).toEqual(game)
  })

  it('gives explicit after-batch instructions priority over shortage policy, including across a reload', () => {
    const { runtime, game, order, state, batchUnits, itemId, cycleMs } = runtimeFixture()
    state.warehouse.items[itemId] = batchUnits
    runtime.command('refining', { ...order, shortage: 'handoff' })
    const handover = { kind: 'handover', work: 'refining', mode: 'after', slot: 0, cellIndex: 3 }
    expect(runtime.command('population', handover).ok).toBe(true)
    expect(game.refining.runs[0].shortage).toBeUndefined()
    expect(runtime.command('refining', { kind: 'shift', cellIndex: 3, mode: 'return' }).ok).toBe(false)
    runtime.advance(cycleMs)
    expect(game.population.handovers?.[0].stage).toBe('available')
    state.playerStation = cleanPlayerStationGame(game)
    state.warehouse.items[itemId] = batchUnits
    const loaded = new PlayerStationGameRuntime(state, ctx)
    loaded.advance(cycleMs)
    expect(loaded.g.refining.runs[0].personIndex).toBeUndefined()
    expect(state.warehouse.items[itemId]).toBe(batchUnits)
    expect(loaded.command('population', { ...handover, mode: 'resume' }).ok).toBe(true)
    loaded.advance(cycleMs)
    expect(loaded.populationView().jobs).toMatchObject({ held: 1, waiting: 0 })
    expect(loaded.g.refining.runs[0]).toMatchObject({ personIndex: 0, batchesDone: 2 })
  })
})
