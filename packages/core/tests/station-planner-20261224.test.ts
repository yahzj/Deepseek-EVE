import { describe, expect, it } from 'vitest'
import { buildSimContext } from '@whale/data'
import { createInitialState } from '../src/state'
import { ensureMarket } from '../src/market/initialize'
import { buyAtMarket } from '../src/market/trading'
import { createPlayerStationGame } from '../src/playerStation/gameSave'
import { PlayerStationGameRuntime } from '../src/playerStation/gameRuntime'
import { POPULATION_RECEIVE_MS } from '../src/playerStation/population'
import { STATION_RESEARCH_CATALOG } from '../src/playerStation/research'
import { developmentBill } from '../src/playerStation/development'
import { playerStationCommand, playerStationPower } from '../src/playerStation/runtime'
import { PLAYER_FACILITIES, PLAYER_STATION_BODY_BILL } from '../src/playerStation/rules'
import type { PlayerFacilityKind } from '../src/playerStation/types'
import {
  newBuilding, projectMaterials, projectOptions, purchaseQuote, toggleProject,
} from '../../../apps/desktop/src/renderer/src/features/stations/stationMaterials'
import { jobLoad, projectPower } from '../../../apps/desktop/src/renderer/src/features/stations/stationPowerPreview'

const ctx = buildSimContext()
const frame = 'part-frame', metal = 'min-tritanium'
function fixture(kinds: PlayerFacilityKind[] = ['power', 'life-support', 'service', 'manufacturing']) {
  const state = createInitialState({ nowWallMs: 0, seed: 20261224 })
  const g = state.playerStation = createPlayerStationGame()
  g.active = g.discovered = true
  g.station.built = !!kinds.length
  g.station.bodyApproved = true
  g.station.cells = kinds.map((kind, cellIndex) => ({ kind, cellIndex, enabled: true }))
  state.warehouse.items = {}
  for (const p of g.population.people.slice(0, 4)) {
    p.status = 'resident'
    p.receiveMs = POPULATION_RECEIVE_MS
  }
  g.training.qualifications[0] = 'engineer'
  g.training.qualifications[2] = 'engineer'
  g.training.qualifications[1] = 'engineer'
  g.training.qualifications[3] = 'engineer'
  for (const p of STATION_RESEARCH_CATALOG) if (p.id !== g.research.projectId) {
    g.research.archives[p.id] = { completed: true, progressMs: p.durationMs }
  }
  return new PlayerStationGameRuntime(state, ctx)
}

describe('工程备料', () => {
  it('主体已送达、在途与共仓各扣一次，未派出物资和来源站运单不抵扣', () => {
    const rt = fixture([])
    rt.g.station.bodyMaterials[frame] = 1100
    rt.g.bodyFlights = [{ phase: 'outbound', shipId: 'aux', cargo: { [frame]: 100 }, progressMs: 1, durationMs: 1000 }]
    rt.state.warehouse.items[frame] = 2000
    const building = newBuilding(0, 'power')
    const both = () => projectMaterials(rt, rt.view(), [{ kind: 'body' }, building, building]).rows.find(r => r.id === frame)!
    const demand = PLAYER_STATION_BODY_BILL[frame] + PLAYER_FACILITIES.power.bill[frame] - 1100
    const snapshot = structuredClone(rt.state)
    expect(both()).toMatchObject({ demand, stock: 2000, onWay: 100, short: demand - 2100 })
    expect(projectMaterials(rt, rt.view(), [building]).rows.find(r => r.id === frame)?.onWay).toBe(0)
    expect(rt.state).toEqual(snapshot)
    rt.g.bodyFlights[0].phase = 'return'
    expect(both().short).toBe(demand - 2000)
    delete rt.g.bodyFlights
    rt.g.delivery = { target: 'source', shipId: 'aux', cargo: { [frame]: 100 }, progressMs: 1, durationMs: 1000 }
    expect(both().short).toBe(demand - 2000)
    rt.g.delivery.target = 'recovery'
    expect(both().onWay).toBe(100)
  })

  it('同格替换、取消和开工失效，工程学减免逐项取整，扩建和升级复用发展账单', () => {
    const rt = fixture()
    rt.state.skills.trained['station-engineering'] = 3
    const p = newBuilding(4, 'training'), q = newBuilding(4, 'warning')
    expect(toggleProject([p], q)).toEqual([q])
    expect(toggleProject([q], q)).toEqual([])
    const view = rt.view()
    const selected = projectOptions(rt, view).choices.filter(p => p.kind === 'expand' || p.kind === 'life-upgrade' || p.kind === 'power-upgrade')
    expect(selected).toHaveLength(3)
    const result = projectMaterials(rt, view, [...selected, p, newBuilding(5, 'warning')])
    const bills = selected.map(p => developmentBill(p.kind as 'expand' | 'life-upgrade' | 'power-upgrade', p.cellIndex, rt.developmentHost)!)
    const expected = bills.reduce((s, b) => s + (b[frame] ?? 0), 0) +
      Math.ceil(PLAYER_FACILITIES.training.bill[frame] * .76) + Math.ceil(PLAYER_FACILITIES.warning.bill[frame] * .76)
    expect(result.rows.find(r => r.id === frame)?.demand).toBe(expected)
    expect(result.durationMs).toBeGreaterThan(PLAYER_FACILITIES.training.durationMs + PLAYER_FACILITIES.warning.durationMs)
    rt.g.station.cells.push({ kind: 'training', cellIndex: 4, enabled: true })
    expect(projectMaterials(rt, rt.view(), [p]).rows).toEqual([])
  })

  it('返航只扣实得货物，出航不预支，剩余零件按真实配方折算批数、用料和工时', () => {
    const rt = fixture()
    rt.g.trade = { version: 1, kind: 'parts', shipId: 'aux', itemId: frame, price: 30, quantity: 100, budget: 3000,
      reserve: 0, trips: 2, risk: 'open', runs: 0, filled: 35, gross: 1050, amount: 1050, escortAfter: 0, status: 'running',
      leg: { phase: 'returning', progressMs: 0, durationMs: 1000, units: 100, filled: 35 } }
    const result = () => projectMaterials(rt, rt.view(), [newBuilding(6, 'power')])
    const row = () => result().rows.find(r => r.id === frame)!
    expect(row().onWay).toBe(35)
    rt.g.trade.kind = 'surplus'
    expect(row().onWay).toBe(65)
    rt.g.trade.leg!.phase = 'outbound'
    expect(row().onWay).toBe(0)
    const recipe = rt.manufacturingHost.recipe('bp-part-frame')!
    expect(row().make?.batches).toBe(Math.ceil(row().short / recipe.output[frame]))
    expect(result().makeMs).toBeGreaterThan(0)
    expect(result().ingredients.find(i => i.id === metal)!.need).toBeGreaterThanOrEqual(recipe.input[metal] * row().make!.batches)
  })

  it('已承诺批次只抵一次，预留对应的生产原料，停线显示延迟风险', () => {
    const rt = fixture()
    rt.state.warehouse.items[metal] = 150000
    rt.state.warehouse.items['min-pyerite'] = 25000
    expect(rt.command('manufacturing', { kind: 'assign', cellIndex: 3, personIndex: 1, blueprintId: 'bp-part-frame', batches: 5 })).toMatchObject({ ok: true })
    const result = () => projectMaterials(rt, rt.view(), [newBuilding(6, 'power')])
    const recipe = rt.manufacturingHost.recipe('bp-part-frame')!
    const report = result()
    const r = report.rows.find(r => r.id === frame)!
    expect(r.promised).toBe(recipe.output[frame] * 5)
    expect(r.short).toBe(Math.max(0, r.demand - r.promised))
    expect(report.rows.find(r => r.id === metal)?.used).toBe(recipe.input[metal] * 5)
    expect(report.ingredients.find(i => i.id === metal)?.available).toBe(50000 - recipe.input[metal] * 5)
    rt.g.manufacturing.runs[0].paused = true
    expect(result().stalled).toBe(true)
  })

  it('卖盘逐档取价，净缺数量可直接用于手动成交，流动性不足的部分按基准价单列', () => {
    const rt = fixture()
    const { state } = rt
    state.wallet.isk = 1000000
    ensureMarket(state, ctx)
    const key = purchaseQuote(rt, frame, 5)!.key
    state.market.npcSell[key] = [
      { price: 30, qty: 3, expiresAtGameMs: 60000 },
      { price: 20, qty: 2, expiresAtGameMs: 60000 },
    ]
    state.warehouse.items[frame] = PLAYER_FACILITIES.power.bill[frame] - 7
    const read = () => projectMaterials(rt, rt.view(), [newBuilding(4, 'power')]).rows.find(r => r.id === frame)!
    const before = structuredClone(state)
    expect(purchaseQuote(rt, frame, 3)).toMatchObject({ fill: 3, cost: 70, remaining: 0 })
    const row = read()
    expect(row.quote).toMatchObject({ fill: 5, cost: 130, remaining: 2, estimate: 130 + ctx.marketGoods.get(key)!.basePrice * 2 })
    expect(state).toEqual(before)
    const bought = buyAtMarket(state, ctx, row.quote!.key, row.short)
    expect(bought).toMatchObject({ bought: row.quote!.fill, total: row.quote!.cost })
    expect(read().short).toBe(2)
    expect(read().quote?.fill).toBe(0)
  })
})

describe('真实供电预演', () => {
  function busy() {
    const rt = fixture(['power', 'life-support', 'life-support', 'life-support', 'service', 'selection', 'selection', 'life-support'])
    rt.g.development.expanded = true
    rt.g.station.cells[7].enabled = false
    return rt
  }
  it('开启生命维持挤掉末位选拔，关闭发电设施会影响接收与床位，不改运行状态', () => {
    const rt = busy()
    const snapshot = structuredClone(rt.state)
    const move = { kind: 'toggle' as const, cellIndex: 7 }
    const result = projectPower(rt, move)
    expect(result.lost.map(c => c.cellIndex)).toEqual([5, 6])
    expect(result).toMatchObject({ draw: 26, demand: 30, free: 0, delta: 2 })
    expect(projectPower(rt, { kind: 'toggle', cellIndex: 0 })).toMatchObject({ stoppedReception: true, capacity: 0, supply: 0 })
    expect(rt.state).toEqual(snapshot)
    expect(playerStationCommand(rt.g.station, rt.host, move).ok).toBe(true)
    expect(rt.view().power.demand).toBe(result.demand)
    expect(rt.view().cells.filter(c => !c.operational).map(c => c.cellIndex)).toEqual([5, 6])
  })

  it('施工抢占选拔用电、开机导致已开工建筑停工，与正式开工一致', () => {
    const rt = busy()
    const build = { kind: 'build' as const, facility: 'power' as const, cellIndex: 8, level: 1 }
    const before = structuredClone(rt.state)
    const result = projectPower(rt, build)
    expect(result.failure).toBeUndefined()
    expect(result.lost.map(c => c.cellIndex)).toEqual([6])
    expect(rt.state).toEqual(before)
    Object.assign(rt.state.warehouse.items, PLAYER_FACILITIES.power.bill)
    expect(playerStationCommand(rt.g.station, rt.host, build).ok).toBe(true)
    expect(rt.view().cells.filter(c => c.enabled && !c.operational).map(c => c.cellIndex)).toEqual([6])
    const toggle = { kind: 'toggle' as const, cellIndex: 7 }
    expect(projectPower(rt, toggle).builds.map(p => p.cellIndex)).toEqual([8])
    expect(playerStationCommand(rt.g.station, rt.host, toggle).ok).toBe(true)
    expect(playerStationPower(rt.g.station, rt.g.station.projects, rt.host).powered.size).toBe(0)
  })

  it('首座发电设施免施工电，开工缺电和正常工作的增量分别反映', () => {
    const rt = fixture()
    expect(jobLoad(rt, 3, 'manufacturing')).toMatchObject({ standby: 1, extra: 4 })
    expect(projectPower(rt, { kind: 'work', cellIndex: 3 })).toMatchObject({ delta: 4, demand: 13, draw: 13 })
    rt.g.station.cells = []
    expect(projectPower(rt, { kind: 'build', facility: 'power', cellIndex: 0, level: 1 })).toMatchObject({ draw: 0, demand: 0, failure: undefined })
    expect(projectPower(rt, { kind: 'build', facility: 'life-support', cellIndex: 1, level: 1 }).failure).toBe('power')
  })
})
