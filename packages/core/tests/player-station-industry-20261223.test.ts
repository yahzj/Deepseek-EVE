import { describe, expect, it } from 'vitest'
import { buildSimContext } from '../../data/src/context'
import { createInitialState } from '../src/state'
import { startManufacturing } from '../src/industry/manufacturing/start'
import { createPlayerStationGame } from '../src/playerStation/gameSave'
import { advanceStationManufacturing as make, cleanStationManufacturing as cleanMake, createStationManufacturing,
  stationManufacturingCommand as command, stationManufacturingView as view, stationManufacturingNextEventMs as next,
  stationManufacturingRequests, type StationManufacturingHost } from '../src/playerStation/manufacturing'
import { advanceStationRefining as refine, cleanStationRefining as cleanRefine, createStationRefining,
  stationRefiningCommand as assign, stationRefiningView, stationRefiningRequests, type StationRefiningHost } from '../src/playerStation/refining'
import { manufacturingRecipe, stationManufacturingItems, stationManufacturingInventory,
  validStationManufacturingRun, validStationRefiningRun } from '../src/playerStation/gameRecipes'
import { industryPreview, type IndustryPlan } from '../src/playerStation/industryLines'

const ctx = buildSimContext()
const minute = 60_000
function world(cycleMs = 1000) {
  const lines = createStationManufacturing(), furnaces = createStationRefining()
  const stock: Record<string, number> = { ore: 100, metal: 100, gas: 20, parts: 0 }
  const host: StationManufacturingHost = {
    residents: () => [0, 1, 2, 298, 299], personAvailable: () => true, powered: () => true,
    slots: () => 3, facilityAvailable: () => true,
    recipe: () => ({ input: { metal: 10, gas: 2 }, output: { parts: 3 }, cycleMs }),
    available: id => stock[id] ?? 0,
    settle(input, output) {
      if (Object.entries(input).some(([id, n]) => stock[id] < n)) return false
      for (const [id, n] of Object.entries(input)) stock[id] -= n
      for (const [id, n] of Object.entries(output)) stock[id] = (stock[id] ?? 0) + n
      return true
    },
  }
  const refinery: StationRefiningHost = { ...host, recipe: () => ({ batchUnits: 10, cycleMs }), output: () => ({ metal: 9, gas: 5 }) }
  const job = (slot: number, plan: IndustryPlan = { batches: 1 }, personIndex = slot) =>
    command(lines, host, { kind: 'assign', blueprintId: 'part', cellIndex: 24, slot, personIndex, ...plan })
  const ore = (slot: number, plan: IndustryPlan = {}) =>
    assign(furnaces, refinery, { kind: 'assign', itemId: 'ore', cellIndex: 23, slot, personIndex: slot, ...plan })
  return { lines, host, job, stock, furnaces, refinery, ore }
}
describe('站内独立工业工位', () => {
  it('三线分别计电、暂停、停止和占人，拒绝第四条、未安装及重复指派', () => {
    const { lines, host, job, stock } = world()
    host.slots = () => 2
    expect(job(2).ok).toBe(false)
    host.slots = () => 3
    expect(job(0, undefined, 299).ok).toBe(true)
    expect(job(1, undefined, 299).ok).toBe(false)
    expect(job(1, undefined, 298).ok).toBe(true)
    expect(job(2).ok).toBe(true)
    expect(job(2, undefined, 0).ok).toBe(false)
    expect(job(3, undefined, 0).ok).toBe(false)
    expect(stationManufacturingRequests(lines, host)).toEqual([24, 24, 24])
    make(lines, host, 100)
    command(lines, host, { kind: 'pause', cellIndex: 24, slot: 1 })
    command(lines, host, { kind: 'stop', cellIndex: 24, slot: 2 })
    expect(stationManufacturingRequests(lines, host)).toEqual([24])
    make(lines, host, 900)
    expect(stock.parts).toBe(3)
    expect(lines.runs.map(run => run.progressMs)).toEqual([0, 100, 0])
    expect(cleanMake(structuredClone(lines))).toEqual(lines)
    expect(view(lines, host).runs[1].downtime).toEqual({ paused: 900 })
    command(lines, host, { kind: 'resume', cellIndex: 24, slot: 1 })
    make(lines, host, 900)
    expect(stock.parts).toBe(6)
    expect(lines.runs.every(run => run.personIndex === undefined)).toBe(true)
  })
  it('同刻争料在交接时再查留存，待料停在整批，补料只结一次', () => {
    const { lines, stock, job, host } = world()
    stock.metal = 29
    for (const slot of [0, 1]) job(slot, { batches: 1, reserve: { metal: 10 } })
    make(lines, host, 3000)
    expect(stock).toMatchObject({ metal: 19, gas: 18, parts: 3 })
    expect(lines.runs[1]).toMatchObject({ progressMs: 1000, downtime: { materials: 2000 } })
    expect(next(lines, host)).toBe(Infinity)
    stock.metal++
    expect(next(lines, host)).toBe(0)
    const restored = cleanMake(JSON.parse(JSON.stringify(lines)))
    make(restored, host, 0)
    make(restored, host, 5000)
    expect(stock).toMatchObject({ metal: 10, gas: 16, parts: 6 })
  })
  it('目标看共仓、已排定批次和同格并发承诺，整批补齐后释放全部人', () => {
    const { lines, stock, job, host } = world()
    stock.parts = 1
    job(0, { batches: 2 })
    job(1, { target: 8 })
    job(2, { target: 8 })
    expect(stationManufacturingRequests(lines, host)).toEqual([24, 24])
    expect(view(lines, host).promised).toEqual({ parts: 9 })
    expect(view(lines, host).runs[2].blocked).toBe('committed')
    make(lines, host, 8000)
    expect(stock.parts).toBe(10)
    expect(lines.runs.map(run => run.batchesDone)).toEqual([2, 1, 0])
    expect(lines.runs.every(run => run.personIndex === undefined)).toBe(true)
    expect(cleanMake(lines)).toEqual(lines)
    expect(job(0, { target: 10 }).ok).toBe(false)
  })
  it('库存外部补足立即停，目标缺口扩大时继续按实料开工', () => {
    const { lines, stock, job, host } = world()
    stock.parts = 5
    job(0, { target: 6 })
    make(lines, host, 500)
    stock.parts = 0
    make(lines, host, 500)
    expect(stock.parts).toBe(3)
    stock.parts = 6
    expect(next(lines, host)).toBe(0)
    make(lines, host, 0)
    expect(lines.runs[0].targetReached).toBe(true)
    expect(stock.metal).toBe(90)
  })
  it('多产物精炼任选目标，暂停独立工位，按原料留存停机', () => {
    const { furnaces, refinery, ore, stock } = world()
    stock.ore = 30
    for (const slot of [0, 1, 2]) ore(slot, { target: 30, targetItemId: 'gas', reserve: { ore: 10 } })
    expect(stationRefiningRequests(furnaces, refinery)).toEqual([23, 23])
    assign(furnaces, refinery, { kind: 'pause', cellIndex: 23, slot: 0 })
    expect(stationRefiningRequests(furnaces, refinery)).toEqual([23, 23])
    refine(furnaces, refinery, 20_000)
    expect(stock).toMatchObject({ ore: 10, metal: 118, gas: 30 })
    expect(stationRefiningView(furnaces, refinery).runs.every(run => run.completed)).toBe(true)
    expect(cleanRefine(furnaces)).toEqual(furnaces)
  })
  it('旧档默认首工位，保留既有工时，停线不会误停第二条', () => {
    const { host, refinery, furnaces, lines, job, ore } = world()
    job(0); ore(0)
    lines.runs[0].progressMs = 678
    furnaces.runs[0].progressMs = 345
    delete lines.runs[0].slot
    delete furnaces.runs[0].slot
    expect(view(cleanMake(lines), host).runs[0]).toMatchObject({ slot: 0, progressMs: 678 })
    expect(stationRefiningView(cleanRefine(furnaces), refinery).runs[0]).toMatchObject({ slot: 0, progressMs: 345 })
    ore(1, { batches: 2 })
    assign(furnaces, refinery, { kind: 'stop', cellIndex: 23 })
    refine(furnaces, refinery, 3000)
    expect(furnaces.runs.map(run => run.batchesDone)).toEqual([0, 2])
  })
  it('清洗拒绝重复占人、占位、越界、伪造目标、留存、工时余数和停工账', () => {
    const { lines, job, ore, furnaces } = world()
    job(0); job(1); ore(0); ore(1)
    for (const patch of [{ slot: 0 }, { slot: 3 }, { personIndex: 0 }, { personIndex: 300 }, { cellIndex: 25 },
      { remainder: 2520 }, { target: -1 }, { reserve: { gas: -1 } }, { downtime: { paused: -1 } }]) {
      for (const [state, clean] of [[lines, cleanMake], [furnaces, cleanRefine]] as const) {
        expect(() => clean({ version: 1, runs: [state.runs[0], { ...state.runs[1], ...patch }] })).toThrow()
      }
    }
    expect(job(2, { target: 4, targetItemId: 'ore' }).ok).toBe(false)
    expect(job(2, { target: 4, batches: 1 }).ok).toBe(false)
    expect(ore(2, { reserve: { metal: 1 } }).ok).toBe(false)
    expect(validStationRefiningRun(ctx, { ...furnaces.runs[0], itemId: 'ore-veldspar', targetItemId: 'other' })).toBe(false)
  })
  it('两层工作24分钟，少一边再工作27分钟，不追溯改速', () => {
    const { host, lines, job, stock } = world(60 * minute)
    job(0)
    host.factor = (_, work) => { expect(work).toBe('make'); return 0.8 }
    make(lines, host, 24 * minute)
    expect(lines.runs[0].progressMs).toBe(30 * minute)
    host.factor = () => 0.9
    const restored = cleanMake(lines)
    expect(next(restored, host)).toBe(27 * minute)
    make(restored, host, 27 * minute - 1)
    expect(stock.parts).toBe(0)
    make(restored, host, 1)
    expect(stock.parts).toBe(3)
  })
  it('四层八小时断料对照分步，补料前不补发，不丢读档余数', () => {
    const a = world(60 * minute), b = world(60 * minute)
    for (const w of [a, b]) {
      w.stock.ore = 30
      w.refinery.factor = (_, work) => { expect(work).toBe('refine'); return 0.6 }
      w.ore(0, { batches: 5 })
    }
    refine(a.furnaces, a.refinery, 480 * minute)
    refine(b.furnaces, b.refinery, 1)
    expect(b.furnaces.runs[0].remainder).toBeGreaterThan(0)
    const saved = cleanRefine(b.furnaces)
    refine(saved, b.refinery, minute - 1)
    for (let i = 1; i < 480; i++) refine(saved, b.refinery, minute)
    expect(saved).toEqual(a.furnaces)
    expect(a.stock).toEqual(b.stock)
    expect(saved.runs[0]).toMatchObject({ batchesDone: 3, progressMs: 0, downtime: { materials: 372 * minute } })
    b.stock.ore = 20
    refine(saved, b.refinery, 72 * minute)
    expect(saved.runs[0].batchesDone).toBe(5)
  })
  it('预排展示留存、上游缺口、真实工时和已承诺件数', () => {
    const { host } = world()
    host.factor = () => 0.7
    expect(industryPreview(host, 24, 'make', host.recipe('part')!, { targetItemId: 'parts', target: 15, reserve: { gas: 17 } }, { parts: 3 }))
      .toMatchObject({ needed: 4, possible: 1, cycleMs: 700, stopMs: 700, deficits: [{ id: 'gas', short: 1 }] })
  })
})

describe('原蓝图与实际产物', () => {
  it.each(['bp-ammo-kinetic', 'bp-repairkit-civ', 'bp-miner-1', 'bp-turret-1'])('%s 要求研究与许可，扣料工时对齐主控，按原单位入对应库存', id => {
    const state = createInitialState({ nowWallMs: 0, seed: 20261223 })
    const bp = ctx.blueprints.get(id)!, output = bp.moduleId ?? bp.itemId!
    state.playerStation = createPlayerStationGame()
    state.learnedRecipes = []
    expect(stationManufacturingItems(state, ctx)).toHaveLength(7)
    expect(manufacturingRecipe(state, ctx, id)).toBeUndefined()
    state.playerStation.research.archives[bp.moduleId ? 'station-equipment' : 'station-supplies'] = { completed: true, progressMs: 150 * minute }
    expect(manufacturingRecipe(state, ctx, id)).toBeUndefined()
    state.learnedRecipes = [id]
    expect(stationManufacturingItems(state, ctx)).toHaveLength(8)
    state.skills.trained.materials = 5
    state.skills.trained['industrial-automation'] = 3
    state.moduleBay = {}
    state.warehouse.items = Object.fromEntries(bp.materials.map(m => [m.itemId, 100_000]))
    const pilot = structuredClone(state)
    expect(startManufacturing(pilot, id, 'pilot', ctx).ok).toBe(true)
    const { host, lines } = world()
    Object.assign(host, stationManufacturingInventory(state, ctx))
    host.recipe = key => manufacturingRecipe(state, ctx, key)
    host.factor = (_, work) => { expect(work).toBe(bp.moduleId ? 'equipment' : 'make'); return 0.8 }
    expect(command(lines, host, { kind: 'assign', cellIndex: 24, slot: 2, personIndex: 299, blueprintId: id, target: 1 }).ok).toBe(true)
    const run = lines.runs[0], manual = pilot.manufacturingRuns[0]
    expect(run.input).toEqual(Object.fromEntries(manual.spentMaterials!.map(row => [row.itemId, row.count])))
    expect(run.cycleMs).toBe(manual.durationMs)
    expect(validStationManufacturingRun(state, ctx, run)).toBe(true)
    expect(validStationManufacturingRun(state, ctx, { ...run, output: { [output]: 999 } })).toBe(false)
    make(lines, host, next(lines, host) - 1)
    expect(host.available(output)).toBe(0)
    make(lines, host, 1)
    expect(host.available(output)).toBe(bp.outputUnits ?? 1)
    expect(state.moduleBay[output]).toBe(bp.moduleId ? 1 : undefined)
    if (bp.moduleId) expect(state.warehouse.items[output]).toBeUndefined()
    for (const row of bp.materials) expect(state.warehouse.items[row.itemId]).toBe(pilot.warehouse.items[row.itemId])
    expect(state.manufacturingRuns).toEqual([])
    expect(cleanMake(lines)).toEqual(lines)
  })
})
