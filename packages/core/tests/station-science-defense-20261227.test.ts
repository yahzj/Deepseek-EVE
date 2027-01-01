import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { buildSimContext } from '../../data/src/context'
import { L10N, l10nEntryText } from '../../data/src/l10n/table'
import { PLAYER_STATION_TEXT_IDS } from '../../data/src/playerStationText'
import { DEFENSIVE_MIX_PROFILE, sustainFixture } from '../../../tools/enemy-formation-sustain'
import { addShipToFleet } from '../src/fleetBook'
import { advanceStationCrew, CREW_QUALIFICATION_MS, stationCrewCommand } from '../src/playerStation/crew'
import { createPlayerStationGame } from '../src/playerStation/gameSave'
import { PlayerStationGameRuntime as Runtime } from '../src/playerStation/gameRuntime'
import { ALL_STATION_RESEARCH } from '../src/playerStation/research'
import { EXPERIMENT_RESEARCH } from '../src/playerStation/scienceCatalog'
import { HOUR } from '../src/playerStation/masteryRate'
import { stationGuardSupplies, stationSecurityResolve } from '../src/playerStation/gameShips'
import { defensePlan, handoverView, prepareDrill, rememberDrill } from '../src/playerStation/handover'
import { simulateHandover } from '../src/playerStation/handoverDrill'
import { practiceCases, practiceGroups, replayWave, sparGroups } from '../src/playerStation/defensePractice'
import { cleanSiege } from '../src/playerStation/siegeSave'
import { reconcileWar, warNext } from '../src/playerStation/siegeWar'
import { WARNING_MS } from '../src/playerStation/siegeWarModel'
import { beginSiege, fightSiege, finishSiegeFight, siegeUnit } from '../src/playerStation/siegeFleet'

const ctx = buildSimContext()
const base = 'ammo-kinetic-l', advanced = 'ammo-kinetic-2'
const ui = '../../../apps/desktop/src/renderer/src/features/stations/'
const { DefenseOrders, DefensePractice, PracticeForm } = await import(/* @vite-ignore */ ui + 'StationScienceDefense.tsx')
const text = (id: string, params: Record<string, string | number> = {}) => {
  const entry = L10N[PLAYER_STATION_TEXT_IDS[id] ?? id]
  if (!entry) throw Error(id)
  return l10nEntryText(entry, 'zh').replace(/\{(p\d+)\}/g, (_, k) => {
    if (!(k in params)) throw Error(id + ' ' + k)
    return String(params[k])
  })
}

function setup(unlocked = true, squad = false, context = ctx) {
  const { state, roster } = sustainFixture(ctx, { ...DEFENSIVE_MIX_PROFILE,
    fleet: Array<string>(squad ? 6 : 3).fill('sh-hammerhead'), rangeEwModules: 0 }, 20261227)
  state.shipId = addShipToFleet(state, 'sh-falconet')
  const g = state.playerStation = createPlayerStationGame()
  g.discovered = g.active = g.station.built = true
  g.station.cells = (['power', 'life-support', 'life-support', 'life-support', 'service', 'warning', 'training'] as const)
    .map((kind, cellIndex) => ({ kind, cellIndex, enabled: true }))
  g.development.levels = { 0: 3, 1: 3, 2: 3, 3: 3 }
  for (const def of [...ALL_STATION_RESEARCH, ...unlocked ? EXPERIMENT_RESEARCH.filter(p => p.category === 'defense') : []]) {
    const done = { completed: true, progressMs: def.durationMs }
    if (g.research.projectId === def.id) Object.assign(g.research, done)
    else g.research.archives[def.id] = done
  }
  for (const p of g.population.people.slice(0, 60)) Object.assign(p, { status: 'resident', receiveMs: 120_000 })
  g.training.qualifications.fill('engineer', 0, 60)
  const rt = new Runtime(state, context)
  const teams = roster.map(shipId => {
    expect(stationCrewCommand(g.crew, rt.crewHost, { kind: 'create', tier: rt.crewHost.ship(shipId)!.tier, shipId }).ok).toBe(true)
    advanceStationCrew(g.crew, rt.crewHost, CREW_QUALIFICATION_MS)
    return g.crew.teams.at(-1)!.id
  })
  state.warehouse.items = { [base]: 80_000, [advanced]: 80_000 }
  expect(rt.command('security', { kind: 'guard', teamIds: [teams[0], ...teams.slice(3)] }).ok).toBe(true)
  expect(rt.command('security', { kind: 'save-template', slot: 0, teamIds: [teams[1], teams[2]] }).ok).toBe(true)
  const command = (kind: string, args = {}) => rt.command('siege', { kind: 'defense-' + kind, ...args })
  const orders = { ...g.siege.orders, auto: true, reserve: [teams[1]] }
  expect(rt.command('siege', { kind: 'orders', orders }).ok).toBe(true)
  return { rt, state, g, z: g.siege, teams, ids: roster, command }
}

const near = { line: 'near', round: 0, wave: 1 } as const
const plan = { point: near, condition: 'always' }
const markup = (component: typeof DefenseOrders, runtime: Runtime) =>
  renderToStaticMarkup(createElement(component, { runtime, text, onCommand: () => {} }))

describe('防务科研 · 授权和交班', () => {
  it('未研发不显示、不执行，保留原有同系回落与基础演练', () => {
    const { rt, ids, command } = setup(false)
    expect(markup(DefenseOrders, rt) + markup(DefensePractice, rt)).toBe('')
    expect(command('relief').ok).toBe(false)
    expect(command('waves', plan).ok).toBe(false)
    expect(command('fallback', { shipId: ids[0], type: 'kinetic', itemId: advanced }).ok).toBe(false)
    expect(practiceCases(rt)).toHaveLength(0)
    expect(sparGroups(rt, 'guard', 'reserve')).toBeUndefined()
    rt.state.warehouse.items[base] = 0
    expect(rt.securityView().guardSupplies?.need[advanced]).toBeGreaterThan(0)
    expect(handoverView(rt).canDrill).toBe(true)
  })

  it('逐舰限制同系备用弹，实际共仓、不同舰、撤权、额度和交班凭证同步核验', () => {
    const { rt, state, ids, command, z } = setup()
    const grant = (itemId: string | null) => command('fallback', { shipId: ids[0], type: 'kinetic', itemId })
    const need = rt.securityView().guardSupplies!.need[base]
    expect(need).toBeGreaterThan(1)
    state.warehouse.items[base] = 0
    expect(grant('ammo-plasma-l').ok).toBe(false)
    expect(handoverView(rt).drillBlock).toBe('supplies')
    expect(grant(advanced).ok).toBe(true)
    expect(stationGuardSupplies(state, ctx, ids.slice(0, 2))).toMatchObject({ need: { [advanced]: need, [base]: need }, missing: { [base]: need } })
    expect(state.fleet[ids[0]].ammoPref?.kinetic).not.toBe(advanced)
    const result = stationSecurityResolve(state, ctx, [ids[0]], 'ano-abandoned-platform', {},
      { owned: 'guard', reinforced: false, supplyCut: false, siege: { ...near, scale: 1.7 } })
    expect(result.ammoUsed?.[advanced]).toBeGreaterThan(0)
    expect(result.ammoUsed?.[base]).toBeUndefined()
    z.remaining = need - 1
    expect(handoverView(rt).drillBlock).toBe('supplies')
    z.remaining = need
    expect(handoverView(rt).canDrill).toBe(true)
    const proof = prepareDrill(rt)
    expect(rememberDrill(rt, proof, { passed: true, deployed: 744, destroyed: 744, spent: { [advanced]: 10 } })).toBe(true)
    expect(grant(null).ok).toBe(true)
    expect(z.remaining).toBe(need)
    expect(handoverView(rt).defense).toBe(false)
    expect(defensePlan(rt)).not.toBe(proof.plan)
  })

  it('临时药不改变自主守城和凭证，火控、预案和换防改变编制标识', () => {
    const { rt, state, g, command, z } = setup(true, true)
    const id = defensePlan(rt)
    const fight = () => stationSecurityResolve(state, ctx, g.security.guard!.shipIds, 'ano-abandoned-platform', {},
      { owned: 'guard', reinforced: false, supplyCut: false, siege: { ...near, scale: 1.7 } })
    const first = fight()
    for (const key of ['fire', 'guard'] as const) {
      state.workBoost = { active: { key, remainingMs: HOUR } }
      expect(defensePlan(rt)).toBe(id)
      expect(fight()).toEqual(first)
    }
    g.research.archives['mastery-fire'] = { completed: true, progressMs: HOUR * 3000 }
    expect(defensePlan(rt)).not.toBe(id)
    expect(fight()).not.toEqual(first)
    const next = defensePlan(rt)
    expect(command('waves', plan).ok).toBe(true)
    expect(defensePlan(rt)).not.toBe(next)
    expect(command('relief').ok).toBe(true)
    expect(z.wavePlan).toBeUndefined()
    expect(defensePlan(rt)).not.toBe(next)
  })

  it('多舰混装不把各弹种的预装额度分别算满，授权与存档中的弹系一致', () => {
    const { rt, state, g, ids, z, command } = setup(true, true)
    const need = stationGuardSupplies(state, ctx, [ids[0]]).need[base]
    state.warehouse.items[base] = 3 * need
    expect(command('fallback', { shipId: ids[5], type: 'kinetic', itemId: advanced }).ok).toBe(true)
    const copy = JSON.parse(JSON.stringify(z))
    expect(cleanSiege(copy, structuredClone(g)).fallback).toEqual(z.fallback)
    copy.fallback[ids[5]].kinetic = 'ammo-plasma-2'
    expect(() => cleanSiege(copy, structuredClone(g))).toThrow()
    expect(command('waves', plan).ok).toBe(true)
    z.remaining = need * 4 - 1
    const before = structuredClone(state.warehouse)
    beginSiege(rt)
    expect(fightSiege(rt, 'near', { ...near, wave: 0, scale: 1.7 })).toBeUndefined()
    expect(z.reserveFor).toBeUndefined()
    expect(state.warehouse).toEqual(before)
    expect(z.missingStock).toEqual({ [advanced]: 1 })
  })

  it('备用队失能、缺弹或交战时均不撤防，接班成功后原队才解锁，额度不重置', () => {
    const { g, z, command, ids, teams } = setup()
    z.remaining = 0
    expect(command('relief')).toMatchObject({ ok: false, reason: 'supplies' })
    z.remaining = 7000
    z.disabled[ids[1]] = 0
    expect(command('relief').ok).toBe(false)
    expect(g.security.guard!.shipIds).toEqual([ids[0]])
    delete z.disabled[ids[1]]
    expect(command('relief').ok).toBe(true)
    expect(g.security.guard!.teamIds).toEqual([teams[1]])
    expect(z.orders.reserve).toEqual([teams[0]])
    expect(g.shipLocks).toEqual({ [ids[1]]: 'security' })
    expect(g.crew.teams.map(t => t.activity)).toEqual(['idle', 'guard', 'idle'])
    expect(z.remaining).toBe(7000)
  })

  it('已指定接防的备用队断供时，交班和换防都重验授权，原队留守', () => {
    const { state, command, rt, ids, g } = setup()
    state.fleet[ids[1]].ammoPref = { kinetic: advanced }
    expect(command('waves', plan).ok).toBe(true)
    state.warehouse.items[advanced] = 0
    expect(handoverView(rt).drillBlock).toBe('supplies')
    expect(command('relief')).toMatchObject({ ok: false, reason: 'supplies' })
    expect(g.security.guard!.shipIds).toEqual([ids[0]])
    expect(command('fallback', { shipId: ids[1], type: 'kinetic', itemId: base }).ok).toBe(true)
    expect(handoverView(rt).canDrill).toBe(true)
  })

  it('分波预案在第二波切换，失败时沿用原舰况，不会重新授权或一船两用', () => {
    for (const busy of [false, true]) {
      const { rt, command, ids, z, teams } = setup(true, true)
      const guard = [...rt.g.security.guard!.shipIds]
      expect(command('waves', { ...plan, point: { ...near, wave: 5 } }).ok).toBe(false)
      expect(command('waves', plan).ok).toBe(true)
      if (busy) expect(rt.command('security', { kind: 'start', missionKind: 'escort', teamIds: [teams[1]] }).ok).toBe(true)
      beginSiege(rt)
      const first = fightSiege(rt, 'near', { ...near, wave: 0, scale: 1.7 })!
      const after = z.remaining
      finishSiegeFight(rt, 'near', first)
      expect(siegeUnit(rt, 'near')?.shipIds).toEqual(guard)
      const second = fightSiege(rt, 'near', { ...near, scale: 1.7 })!
      expect(siegeUnit(rt, 'near')?.shipIds).toEqual(busy ? guard : [ids[1]])
      expect(z.remaining).toBe(after - (second.ammoUsed?.[base] ?? 0))
      expect(!!z.previous.near).toBe(busy)
    }
  })

  it('按损伤条件换防，要逐波核对舰况与留给近防的席位', () => {
    const { rt, g, z, command, teams } = setup(true, true)
    const conditional = { ...plan, condition: 'damaged' }
    expect(rt.command('siege', { kind: 'orders', orders: { ...z.orders, supply: [teams[2]] } }).ok).toBe(true)
    expect(rt.command('security', { kind: 'start', missionKind: 'escort', teamIds: [teams[1]] }).ok).toBe(true)
    expect(command('waves', conditional).ok).toBe(false)
    const fresh = setup(true, true)
    expect(fresh.command('waves', conditional).ok).toBe(true)
    beginSiege(fresh.rt)
    const first = fightSiege(fresh.rt, 'near', { ...near, wave: 0, scale: 1.7 })!
    finishSiegeFight(fresh.rt, 'near', first)
    const fleet = fresh.z.previous.near!.fleet
    for (const ship of fleet) { ship.s = 1; ship.a = 1 }
    expect(fightSiege(fresh.rt, 'near', { ...near, scale: 1.7 })).toBeDefined()
    expect(fresh.z.reserveFor).toBeUndefined()
    fleet[0].s = 0
    expect(fightSiege(fresh.rt, 'near', { ...near, wave: 2, scale: 1.7 })).toBeDefined()
    expect(fresh.z.reserveFor).toBe('near')
    expect(g.security.mission!.teamIds).toEqual([teams[1]])
  })
})

describe('防务科研 · 自由演习', () => {
  it('沿线战报按行动与波次重演，避战记录不能充当实战', () => {
    const { rt, g, state } = setup()
    const report = { id: 1, at: 0, source: 1, action: 12, route: 'cargo', outcome: 'defeat',
      ships: 6, waves: 2, intercepted: false, controlled: false, loot: {}, spent: {} } as const
    g.frontier.reports.push(report, { ...report, id: 2, outcome: 'evaded' })
    state.warehouse.items = {}
    const before = structuredClone(state)
    const rows = practiceCases(rt).filter(c => c.source === 'raid')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ total: 6, action: 12, wave: 1 })
    expect(replayWave(rt, 'guard', rows[0].key)?.total).toBe(6)
    expect(state).toEqual(before)
  })

  it('实际攻城保留已打的波次，演练可选波次复盘并单独留存，越界数据拒读', async () => {
    const { rt, g, z, command } = setup(true, false, { ...ctx, stationSiegeSimulation: true })
    const before = structuredClone(rt.state)
    await simulateHandover(rt)
    expect(rt.state).toEqual(before)
    const drill = practiceCases(rt).find(c => c.source === 'drill')!
    expect(drill).toMatchObject({ total: 8, order: { line: 'near', round: 0, wave: 0 } })
    const result = replayWave(rt, 'guard', drill.key)
    expect(result?.total).toBe(8)
    expect(result?.ammo).toBeGreaterThan(0)
    expect(handoverView(rt).proof).toBeUndefined()
    expect(rt.state).toEqual(before)
    expect(command('archive').ok).toBe(true)
    expect(command('waves', plan).ok).toBe(true)
    const value = JSON.parse(JSON.stringify(z))
    expect(cleanSiege(value, structuredClone(g))).toEqual(z)
    value.drillWaves[0].scale = 999
    expect(() => cleanSiege(value, structuredClone(g))).toThrow()
    Object.assign(g.frontier.director, { sequence: 1, lastJoint: 12 })
    Object.assign(z.war, { phase: 'warning', jointId: 1, sequence: 1, nextAt: WARNING_MS })
    for (let i = 0; i < 2; i++) {
      g.security.clockMs += warNext(rt)
      reconcileWar(rt)
    }
    expect(z.battleWaves).toEqual([{ line: 'near', round: 0, wave: 0, scale: 1.7 }])
    expect(z.reserveFor).toBe('near')
    expect(cleanSiege(JSON.parse(JSON.stringify(z)), structuredClone(g))).toEqual(z)
    expect(command('relief').ok).toBe(false)
  }, 25_000)

  it('两份自有模板同拍对练，实装开火并结算，拒绝同舰、占用与失效模板，无物资、经验和凭证副作用', () => {
    const { rt, g, ids } = setup()
    const before = structuredClone(rt.state)
    expect(sparGroups(rt, 'reserve', 'slot-0')).toBeUndefined()
    const result = sparGroups(rt, 'guard', 'slot-0')!
    expect(result.durationMs).toBeGreaterThan(0)
    expect(result.left.total).toBe(1)
    expect(result.right.total).toBe(2)
    expect(result.left.damage + result.right.damage).toBeGreaterThan(0)
    expect(result.left.ammo + result.right.ammo).toBeGreaterThan(0)
    expect(rt.state).toEqual(before)
    expect(handoverView(rt).proof).toBeUndefined()
    g.security.templates![0].shipIds[0] = ids[0]
    expect(practiceGroups(rt).some(t => t.key === 'slot-0')).toBe(false)
    expect(sparGroups(rt, 'guard', 'slot-0')).toBeUndefined()
  }, 15_000)

  it('守备与演习控件沿用中文、模板和库存，中英文映射与参数齐全', () => {
    const { rt } = setup()
    const html = [DefenseOrders, DefensePractice, PracticeForm].map(c => markup(c, rt)).join('')
    for (const label of ['备用弹种', '轮值换防', '分波预案', '战例重演', '编队对练', '标准演习', '开始对练']) expect(html).toContain(label)
    expect(html).not.toMatch(/undefined|NaN|\{p\d+\}|ui\.scienceDefense/)
    const slots = (value: string) => (value.match(/\{[^{}]+\}/g) ?? []).sort()
    const ids = Object.keys(L10N).filter(id => id.startsWith('ui.scienceDefense.'))
    expect(ids).toEqual(expect.arrayContaining(Array.from({ length: 45 }, (_, i) => `ui.scienceDefense.${String(i + 1).padStart(3, '0')}`)))
    for (const id of ids) {
      const row = L10N[id]!
      expect(row.enDeferred, id).toBeUndefined()
      expect(row.zh, id).toMatch(/\p{Script=Han}/u)
      expect(row.en.replace(/\{[^{}]+\}/g, ''), id).toMatch(/[A-Za-z]/)
      expect(row.en, id).not.toMatch(/\p{Script=Han}|ui\.scienceDefense\./u)
      expect(slots(row.en), id).toEqual(slots(row.zh))
      expect(l10nEntryText(row, 'zh'), id).toBe(row.zh)
      expect(l10nEntryText(row, 'en'), id).toBe(row.en)
    }
  })
})
