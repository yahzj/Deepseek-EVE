import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { buildSimContext } from '../../data/src/context'
import { createInitialState } from '../src/state'
import { newSettleStats } from '../src/settleStats'
import { offlineCapMsOf, offlineSplit, simulateOffline } from '../src/simulation'
import { ensureMarket } from '../src/market/initialize'
import { newFrontier } from '../src/playerStation/frontierSave'
import { createPlayerStationGame } from '../src/playerStation/gameSave'
import { PlayerStationGameRuntime as Runtime } from '../src/playerStation/gameRuntime'
import { HOUR } from '../src/playerStation/masteryRate'
import { POPULATION_RECEIVE_MS } from '../src/playerStation/population'
import { ALL_STATION_RESEARCH, researchProgress, scienceTiming } from '../src/playerStation/research'
import { researchSupplyInputs } from '../src/playerStation/researchSupply'
import { researchSupplyView } from '../src/playerStation/researchSupplyView'
import { scienceChanges, scienceSnapshot } from '../src/playerStation/scienceReport'

const ui = '../../../apps/desktop/src/renderer/src/features/stations/'
const { ResearchPlans, ResearchSupplies } = await import(/* @vite-ignore */ ui + 'StationScience.tsx')
const { ScienceProgress } = await import(/* @vite-ignore */ ui + 'StationProgress.tsx')
const { stationText } = await import(/* @vite-ignore */ ui + 'PlayerStationGameSupport.ts')
const ctx = buildSimContext()
const lens = 'part-lens', crystal = 'min-isotope', gel = 'min-mexallon'
const fire = 'mastery-fire', backup = 'mastery-mining'

function fixture(kind = 'parts', reserve: Record<string, number> = {}) {
  const state = createInitialState({ nowWallMs: 0, seed: 20261227 })
  state.exploredGalaxies = [...ctx.galaxies.keys()]
  ensureMarket(state, ctx)
  const g = state.playerStation = createPlayerStationGame()
  g.discovered = g.active = g.station.built = g.development.expanded = g.development.outer = true
  g.station.cells = (['power', 'life-support', 'service', 'manufacturing', 'refinery', 'power', 'research'] as const)
    .map((kind, cellIndex) => ({ cellIndex, kind, enabled: true }))
  g.development.levels = { 0: 2, 1: 3, 3: 2, 4: 2, 6: 2 }
  g.training.qualifications.fill('researcher', 0, 2)
  for (const p of g.population.people.slice(0, 18)) Object.assign(p, { status: 'resident', receiveMs: POPULATION_RECEIVE_MS })
  g.training.qualifications.fill('engineer', 2, 18)
  for (const project of ALL_STATION_RESEARCH) {
    const done = { progressMs: project.durationMs, completed: true }
    if (project.id === g.research.projectId) Object.assign(g.research, done)
    else g.research.archives[project.id] = done
  }
  g.history.refiningPeak = 1
  g.security.sources.forEach(s => { s.cleared = true })
  g.frontier = newFrontier([true, true, true])
  state.warehouse.items = { [gel]: 100000, 'part-frame': 50000, 'part-coolant': 50000,
    'part-cable': 50000, 'part-circuit': 50000, 'part-gyro': 50000 }
  const rt = new Runtime(state, ctx)
  expect(rt.command('research', { kind: 'plan', projects: [fire], level: 2, cellIndex: 6,
    personIndex: 0, supply: { kind, reserve } })).toMatchObject({ ok: true })
  return rt
}

function offline(rt: Runtime, ms: number) {
  const before = scienceSnapshot(rt.g), stats = newSettleStats()
  simulateOffline(rt.state, 0, ms, ctx, undefined, { stats })
  return scienceChanges(before, rt.g, structuredClone(stats.science), rt)
}

describe('科研缺料与回站简报', () => {
  it('精研暂停与缺前置均显示登记的中文状态', () => {
    const rt = fixture('stock')
    expect(rt.command('research', { kind: 'pause' })).toMatchObject({ ok: true })
    const render = () => renderToStaticMarkup(createElement(ResearchPlans, {
      runtime: rt, text: stationText, onCommand: () => {},
    }))
    expect(render()).toContain('已暂停，人员与进度保留')
    delete rt.g.research.archives['station-joint']
    expect(scienceTiming(rt.g.research, rt.researchHost).seats[0].block).toBe('project')
    const html = render()
    expect(html).toContain('尚缺前置条件')
    expect(html).not.toContain('ui.playerStation.science.status.')
  })

  it('按真实整批用料合并共享底料，只动用留存以外的库存', () => {
    const rt = fixture('stock')
    const items = rt.state.warehouse.items
    items[crystal] = 23
    items[gel] = 40
    items['part-coolant'] = 0
    const before = structuredClone(rt.state)
    const { materials } = researchSupplyInputs(rt, { [lens]: 11, 'part-coolant': 1 }, { [crystal]: 8 })
    expect(materials.find(m => m.id === crystal)).toMatchObject({ free: 15, target: 20, short: 5 })
    expect(materials.find(m => m.id === gel)).toMatchObject({ free: 40, target: 90, short: 50, parts: [lens, 'part-coolant'] })
    expect(rt.state).toEqual(before)
  })

  it('已领的一组持续到本组结束，双席不重复占用同一批库存', () => {
    const rt = fixture('stock')
    rt.state.warehouse.items[lens] = 30
    expect(rt.command('research', { kind: 'plan', projects: ['station-tutor'], level: 1, cellIndex: 6,
      personIndex: 1, second: true, supply: { kind: 'stock', reserve: {} } })).toMatchObject({ ok: true })
    const view = researchSupplyView(rt)
    const duration = scienceTiming(rt.g.research, rt.researchHost).next
    expect(view.studies[0].support).toBe(duration)
    expect(view.studies[1].support).toBe(0)
    rt.advance(2000)
    expect(researchSupplyView(rt).studies[0].support).toBe(duration - 2000)
    expect(rt.state.warehouse.items[lens]).toBe(0)
  })

  it('离线按本次有效时长分列缺料停工与备选，回站即见透镜和同位聚晶', () => {
    const rt = fixture('parts', { [crystal]: 12 })
    rt.state.warehouse.items[crystal] = 12
    const wallet = rt.state.wallet.isk
    rt.advance(5000)
    const cap = offlineCapMsOf(rt.state)
    const away = cap + 2 * HOUR
    const { overflowMs } = offlineSplit(away, cap)
    expect(overflowMs).toBe(2 * HOUR)
    const report = offline(rt, away)!
    expect(report.waits).toEqual([{ id: fire, amount: cap }])
    expect(report.idle).toEqual(report.waits)
    expect(report.alternate).toEqual([])
    expect(report.batches).toBe(0)
    expect(report.gap?.materials.find(m => m.id === crystal)).toMatchObject({ free: 0, short: 270 })
    expect(rt.state.wallet.isk).toBe(wallet)
    expect(rt.state.warehouse.items[crystal]).toBe(12)
    const before = structuredClone(rt.state)
    const html = renderToStaticMarkup(createElement(ResearchSupplies, { runtime: rt, text: stationText,
      onCommand: () => { throw Error() }, onProduction: () => {}, onMarket: () => {} }))
    expect(html).toContain('查看开采')
    expect(html).toContain('查看组装')
    expect(html).toContain('data-station-shop="min-isotope"')
    const summary = renderToStaticMarkup(createElement(ScienceProgress, { changes: report, itemName: rt.host.itemName, overflowMs }))
    expect(summary).toContain('超出上限未结算 2小时</div>')
    expect(summary).toMatch(/本次缺料等待 · 舰队火控 8小时.*其中研究席停工 · 舰队火控 8小时.*本次备选精研 · 0秒/)
    for (const output of [html, summary]) {
      const visible = output.replace(/<[^>]*>/g, '')
      expect(visible).toMatch(/舰队火控.*光学透镜组.*同位聚晶.*可动用 0，还缺 270/)
      expect(visible).not.toMatch(/ui\.station|mastery-fire|min-isotope|\{p\d\}/)
    }
    expect(rt.state).toEqual(before)
  })

  it('备选仅抵扣主席停工，同期另一席缺料仍独立记账', () => {
    const rt = fixture('stock')
    expect(rt.command('research', { kind: 'plan', projects: ['station-tutor'], level: 1, cellIndex: 6,
      personIndex: 1, second: true, supply: { kind: 'stock', reserve: {} } })).toMatchObject({ ok: true })
    expect(rt.command('research', { kind: 'plan', projects: [backup], level: 1, cover: true,
      supply: { kind: 'stock', reserve: {} } })).toMatchObject({ ok: true })
    const report = offline(rt, 60000)!
    expect(report.idle).toEqual([{ id: 'station-tutor', amount: 60000 }])
    expect(report.waits).toHaveLength(2)
    expect(report.alternate).toEqual([{ id: backup, amount: 60000 }])
    expect(report.gap?.paths.find(p => p.id === lens)?.projects).toEqual([fire, 'station-tutor'])
    const summary = renderToStaticMarkup(createElement(ScienceProgress, { changes: report, itemName: rt.host.itemName }))
    expect(summary).toContain('本次备选精研 · 深空采掘 1分')
  })

  it('缺料时仅授权备选占用主席，补足后自动组装并接回原计划，后续简报不重报', () => {
    const rt = fixture()
    expect(rt.command('research', { kind: 'plan', projects: [backup], level: 1, cover: true,
      supply: { kind: 'stock', reserve: {} } })).toMatchObject({ ok: true })
    rt.advance(10000)
    const report = offline(rt, HOUR)!
    expect(report.waits).toEqual([{ id: fire, amount: HOUR }])
    expect(report.idle).toEqual([])
    expect(report.alternate).toEqual([{ id: backup, amount: HOUR }])
    const progress = researchProgress(rt.g.research, backup).progressMs
    const wallet = rt.state.wallet.isk
    rt.state.warehouse.items[crystal] = 10000
    const resumed = offline(rt, HOUR)!
    expect(resumed.batches).toBeGreaterThan(0)
    expect(resumed.gap).toBeUndefined()
    expect(resumed.alternate?.[0]?.amount ?? 0).toBeLessThan(HOUR)
    expect(researchProgress(rt.g.research, fire).progressMs).toBeGreaterThan(0)
    expect(researchProgress(rt.g.research, backup).progressMs).toBeGreaterThanOrEqual(progress)
    expect(rt.state.wallet.isk).toBe(wallet)
    expect(offline(rt, HOUR)?.alternate).toEqual([])
    expect(rt.g.research.projectId).toBe(fire)
  })
})
