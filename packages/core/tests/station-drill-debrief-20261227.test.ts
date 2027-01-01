import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { buildSimContext } from '../../data/src/context'
import { L10N, l10nEntryText } from '../../data/src/l10n/table'
import { DEFENSIVE_MIX_PROFILE, sustainFixture } from '../../../tools/enemy-formation-sustain'
import { addShipToFleet } from '../src/fleetBook'
import { startFleetBattleFor } from '../src/combat/startFleet'
import { fitModule, unfitAt } from '../src/equipment'
import { shipDisplayName } from '../src/instances'
import { advanceStationCrew, CREW_QUALIFICATION_MS, crewTrainingMs, stationCrewCommand } from '../src/playerStation/crew'
import { createPlayerStationGame } from '../src/playerStation/gameSave'
import { PlayerStationGameRuntime as Runtime } from '../src/playerStation/gameRuntime'
import { handoverView, prepareDrill, rememberDrill } from '../src/playerStation/handover'
import { compareDrillAmmo, simulateHandover } from '../src/playerStation/handoverDrill'
import { DrillWatch, drillAmmoPairs, drillShortage, type DrillReport } from '../src/playerStation/drillDebrief'
import { siegeBattleResult } from '../src/playerStation/siegeBattle'
import { previewStationAmmo, runStationDrill } from '../../../apps/desktop/src/renderer/src/features/stations/stationDrill'

const ui = '../../../apps/desktop/src/renderer/src/features/stations/'
const { AmmoComparison, DisabledFit, DrillBreakdown, drillHeadline, supplyWarning } = await import(/* @vite-ignore */ ui + 'StationDebrief.tsx')
const ctx = buildSimContext()
const base = 'ammo-kinetic-l', mk2 = 'ammo-kinetic-2'
const pair = [base, mk2] as const
function text(id: string, args: Record<string, string | number> = {}) {
  if (!L10N[id]) throw Error(id)
  return l10nEntryText(L10N[id], 'zh').replace(/\{(p\d+)\}/g, (_, key) => {
    if (!(key in args)) throw Error(id + ' ' + key)
    return String(args[key])
  })
}

function station(full = false) {
  const fleet = full ? [...Array<string>(5).fill('sh-hammerhead'), 'sh-wh-d-frigate'] : ['sh-hammerhead']
  const { state, roster } = sustainFixture(ctx, { ...DEFENSIVE_MIX_PROFILE, fleet, rangeEwModules: 1 }, 20261224)
  state.shipId = addShipToFleet(state, 'sh-falconet')
  const g = state.playerStation = createPlayerStationGame()
  g.discovered = g.active = g.station.built = true
  g.station.cells = (['power', 'life-support', 'life-support', 'life-support', 'service', 'warning', 'training'] as const)
    .map((kind, cellIndex) => ({ kind, cellIndex, enabled: true }))
  g.development.levels = { 0: 3, 1: 3, 2: 3, 3: 3 }
  for (const id of ['station-simulation', 'station-joint'] as const)
    g.research.archives[id] = { completed: true, progressMs: 3 * 3_600_000 }
  for (const p of g.population.people.slice(0, 60)) Object.assign(p, { status: 'resident', receiveMs: 120_000 })
  const rt = new Runtime(state, ctx)
  const teamIds = roster.map(shipId => {
    const tier = rt.crewHost.ship(shipId)!.tier
    expect(stationCrewCommand(g.crew, rt.crewHost, { kind: 'create', shipId, tier }).ok).toBe(true)
    advanceStationCrew(g.crew, rt.crewHost, CREW_QUALIFICATION_MS)
    const teamId = g.crew.teams.at(-1)!.id
    const course = rt.crewHost.ship(shipId)!.trainingTags.includes('electronic') ? 'electronic' : 'fire-control'
    expect(stationCrewCommand(g.crew, rt.crewHost, { kind: 'plan', teamId, course, target: 48 }).ok).toBe(true)
    advanceStationCrew(g.crew, rt.crewHost, crewTrainingMs(0, 48))
    return teamId
  })
  expect(rt.command('security', { kind: 'guard', teamIds }).ok).toBe(true)
  expect(rt.command('siege', { kind: 'orders', orders: { ...g.siege.orders, auto: true, expensive: true } }).ok).toBe(true)
  return rt
}

async function observe(runtime: Runtime) {
  let report!: DrillReport
  const before = structuredClone(runtime.state)
  const result = await simulateHandover(runtime, undefined, undefined, r => { report = r })
  expect(runtime.state).toEqual(before)
  expect(report).toMatchObject({ deployed: result.deployed, destroyed: result.destroyed, status: result.reason ?? 'passed' })
  expect(report.remaining).toBe(report.initial - report.ammo.reduce((n, a) => n + a.used, 0))
  for (const a of report.ammo) expect(a.used).toBe(result.spent[a.id] ?? 0)
  const html = renderToStaticMarkup(createElement(DrillBreakdown, { runtime, report, text }))
  expect(html).not.toMatch(/\{p\d+\}|undefined|NaN/)
  expect(drillHeadline(report, text)).not.toMatch(/\{p\d+\}|undefined/)
  return { report, html }
}

describe('守城演练取证与换弹预览', () => {
  it('预案撤下自动追击队后需重新复核，恢复原编队可沿用演练结果', () => {
    const rt = station(true)
    const [guard, chase] = rt.g.crew.teams
    expect(rt.command('security', { kind: 'unguard' }).ok).toBe(true)
    expect(rt.command('security', { kind: 'guard', teamIds: [guard.id] }).ok).toBe(true)
    const setRescue = (rescue: string[]) =>
      expect(rt.command('siege', { kind: 'orders', orders: { ...rt.g.siege.orders, rescue } }).ok).toBe(true)
    setRescue([chase.id])
    expect(rememberDrill(rt, prepareDrill(rt), { passed: true, deployed: 744, destroyed: 740, spent: {} })).toBe(true)
    setRescue([])
    expect(handoverView(rt)).toMatchObject({ defense: false, changed: 'plan' })
    setRescue([chase.id])
    expect(handoverView(rt).defense).toBe(true)
  })

  it('按实测失能时刻排序，同刻并列，证据不全时不按编队先后猜测', () => {
    const rt = station(true)
    const ids = rt.g.security.guard!.shipIds.slice(0, 3)
    const state = { ...structuredClone(rt.state), shipId: ids[0], playerStation: undefined }
    const battle = startFleetBattleFor(state, ctx, ids, 'ano-abandoned-platform', 1000)!
    const trace = (times: (number | undefined)[]) => {
      const watch = new DrillWatch(rt)
      for (const [i, { tag }] of battle.myFleet!.entries()) {
        const unit = battle.units[tag]
        unit.hp = { s: 0, a: 0, h: 0 }
        unit.downAtMs = times[i]
      }
      const evidence = siegeBattleResult(battle, [], 5000)
      expect(JSON.stringify(evidence)).not.toMatch(/downAtMs|idsByTag/)
      watch.record({ line: 'near', round: 0, wave: 0 }, 8, { ...evidence, outcome: 'defeat', reward: {} })
      return watch.finish('defeat').firstDisabled!
    }
    expect(trace([3300, 2500, 4100])).toMatchObject({ elapsedMs: 1500, shipIds: [ids[1]] })
    expect(trace([3300, 2500, 2500])).toMatchObject({ elapsedMs: 1500, shipIds: ids.slice(1) })
    expect(trace([undefined, undefined, 4100])).toMatchObject({ elapsedMs: undefined, shipIds: ids })
  })

  it('实际接战和后续未出战分开记录，失能舰来自本波舰况', async () => {
    const rt = station()
    const { report, html } = await observe(rt)
    expect(report).toMatchObject({ status: 'defeat', issue: 'disabled', last: { total: 1, able: 0 } })
    expect(report.firstDisabled?.ships).toEqual([shipDisplayName(rt.state, ctx, rt.g.security.guard!.shipIds[0])])
    expect(report.firstDisabled?.stage).toEqual(report.last!.stage)
    expect(report.stopped?.stage.wave).toBe(report.last!.stage.wave + 1)
    expect(html).toContain(report.firstDisabled!.ships[0])
    const fitting = report.disabledFittings![0]
    expect(fitting.id).toBe(report.firstDisabled!.shipIds[0])
    expect(fitting.preferred).toContain(base)
    const detail = renderToStaticMarkup(createElement(DisabledFit, { runtime: rt, report, text }))
    expect(detail).toContain(fitting.name)
    expect(detail).toContain('空槽')
    expect(detail).toContain('授权余量')
    expect(detail).not.toMatch(/ui\.station|\{p\d+\}|undefined|NaN/)
    expect(handoverView(rt).proof).toBeUndefined()
  })

  it('打到交战时限仍有敌舰时，不归为缺弹或失能', async () => {
    const original = station()
    const copy = structuredClone(ctx)
    copy.balance.battle.maxBattleMs = 100
    const { report } = await observe(new Runtime(original.state, copy))
    expect(report).toMatchObject({ status: 'defeat', issue: 'timeout', disabled: [], deployed: 8, destroyed: 0,
      last: { able: 1, stage: { line: 'near', round: 1, wave: 1 } } })
    expect(report.shortage).toBeUndefined()
  })

  it('分清仓库缺弹、授权余量不足和首次备弹后不足，均不虚报交火', async () => {
    const rt = station()
    const need = rt.securityView().guardSupplies!.need[base]
    rt.g.siege.remaining = 1
    expect(drillShortage(rt)).toMatchObject({ remaining: 1, need, missing: {} })
    expect(supplyWarning(rt, text)).toContain(text('ui.stationDebrief.003'))
    expect((await observe(rt)).report).toMatchObject({ issue: 'limit', deployed: 0, stopped: { stage: { wave: 1 } } })
    rt.g.siege.remaining = rt.g.siege.orders.budget
    rt.state.warehouse.items[base] = 0
    expect(drillShortage(rt)?.missing).toEqual({ [base]: need })
    expect(supplyWarning(rt, text)).toContain(rt.host.itemName(base))
    expect((await observe(rt)).report).toMatchObject({ issue: 'stock', deployed: 0, remaining: 80_000 })
    const full = station(true)
    full.state.warehouse.items[base] = full.securityView().guardSupplies!.need[base]
    expect((await observe(full)).report).toMatchObject({ issue: 'stock', deployed: 8, last: { stage: { wave: 1 } },
      stopped: { stage: { wave: 2 } } })
  }, 20_000)

  it('按实装正需求选同系两档，排除船货、缺量、无弹药武器与跨系组合', async () => {
    const rt = station(), shipId = rt.g.security.guard!.shipIds[0]
    const { state } = rt, ship = state.fleet[shipId]!, stock = state.warehouse.items
    expect(rt.command('security', { kind: 'unguard' }).ok).toBe(true)
    for (const i of ship.fitted.high.keys()) expect(unfitAt(state, 'high', i, shipId, ctx)).toBe(true)
    const guard = () => expect(rt.command('security', { kind: 'guard', teamIds: [rt.g.crew.teams[0].id] }).ok).toBe(true)
    guard()
    stock[mk2] = 10000
    expect(drillAmmoPairs(rt)).toEqual([])
    expect(rt.command('security', { kind: 'unguard' }).ok).toBe(true)
    for (const id of ['mod-laser-1', 'mod-missile-1', 'mod-turret-kin-1']) {
      state.moduleBay[id] = 1
      expect(fitModule(state, id, ctx, { shipId }).ok).toBe(true)
    }
    guard()
    stock[mk2] = rt.securityView().guardSupplies!.need[base] - 1
    ship.cargo[mk2] = 10000
    stock['ammo-plasma-3'] = stock['ammo-explosive-2'] = 10000
    expect(drillAmmoPairs(rt)).toEqual([['ammo-explosive-l', 'ammo-explosive-2'], ['ammo-plasma-l', 'ammo-plasma-3']])
    expect(await compareDrillAmmo(rt, pair)).toBeUndefined()
    expect(await compareDrillAmmo(rt, [base, 'ammo-plasma-3'])).toBeUndefined()
    expect(await compareDrillAmmo(rt, [base, base])).toBeUndefined()
  })

  it('两档同场景比较，回退取逐舰预装，即使通过也不签发凭证，实装另验', async () => {
    const rt = station(true)
    rt.state.warehouse.items[mk2] = rt.securityView().guardSupplies!.need[base]
    expect(drillAmmoPairs(rt)).toEqual([pair])
    const before = structuredClone(rt.state)
    const progress: number[] = []
    const preview = await previewStationAmmo(rt, pair, n => progress.push(n), new AbortController().signal)
    expect(preview?.map(p => p.id)).toEqual(pair)
    expect(progress[0]).toBe(0)
    expect(progress.at(-1)).toBe(1)
    expect(progress).toEqual([...progress].sort((a, b) => a - b))
    const [a, b] = preview!.map(p => p.report)
    expect(a).toMatchObject({ status: 'passed', deployed: 744, fallback: [], last: { stage: { line: 'final', wave: 8 } } })
    expect(a.last?.targets).toMatchObject([{ role: 'flagship', killedMs: expect.any(Number) }])
    expect(b.fallback).toMatchObject([{ from: mk2, to: base, stage: { line: 'near', wave: 2 } }])
    for (const id of pair) expect(b.ammo.find(row => row.id === id)!.used).toBeGreaterThan(0)
    expect('passed' in a).toBe(false)
    expect(rememberDrill(rt, prepareDrill(rt), a as unknown as Parameters<typeof rememberDrill>[2])).toBe(false)
    expect(handoverView(rt).proof).toBeUndefined()
    const html = renderToStaticMarkup(createElement(AmmoComparison, { runtime: rt, text, preview, start: () => {} }))
    expect(html).toContain(text('ui.stationDebrief.041'))
    expect(html.match(/data-station-preview=/g)).toHaveLength(2)
    expect(html).toContain(b.fallback[0].ship)
    expect(html).not.toMatch(/\{p\d+\}|undefined|NaN|data-station-proof/)
    expect(rt.state).toEqual(before)
    let actual: DrillReport | undefined
    expect(await runStationDrill(rt, () => {}, new AbortController().signal, r => { actual = r })).toBe('passed')
    expect(actual).toEqual(a)
    expect(handoverView(rt).defense).toBe(true)
    expect(rt.state).toEqual(before)
    rt.g.siege.remaining = a.initial - a.remaining + rt.securityView().guardSupplies!.need[base] - 1
    expect((await observe(rt)).report).toMatchObject({ status: 'recovery', issue: 'limit', deployed: 744 })
  }, 90_000)

  it('让出执行权时原库存发生变化，第二档仍从同一份起点开战，不回写旧库存', async () => {
    const rt = station()
    rt.state.warehouse.items[mk2] = 8000
    const results = await compareDrillAmmo(rt, pair, n => {
      if (n > 0) rt.state.warehouse.items[mk2] = 0
    })
    expect(results?.map(row => row.report.ammo.find(a => a.id === mk2)?.stock)).toEqual([8000, 8000])
    expect(rt.state.warehouse.items[mk2]).toBe(0)
    expect(handoverView(rt).proof).toBeUndefined()
  }, 15_000)

  it('比较中途取消不会交付半份结果或污染实装，当前演练同样可以取消', async () => {
    const rt = station()
    rt.state.warehouse.items[mk2] = 8000
    const before = structuredClone(rt.state)
    const controller = new AbortController()
    expect(await previewStationAmmo(rt, pair, n => { if (n >= .5) controller.abort() }, controller.signal)).toBeUndefined()
    expect(controller.signal.aborted).toBe(true)
    expect(await runStationDrill(rt, () => {}, controller.signal)).toBe('cancelled')
    const second = new AbortController()
    expect(await runStationDrill(rt, () => second.abort(), second.signal)).toBe('cancelled')
    expect(rt.state).toEqual(before)
    expect(handoverView(rt).proof).toBeUndefined()
  }, 15_000)
})
