import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildSimContext } from '@whale/data'
import { PLAYER_STATION_TEXT_IDS } from '../../data/src/playerStationText'
import { L10N, l10nEntryText } from '../../data/src/l10n/table'
import { COMMAND_SKILLS } from '../src/combat/command/rules'
import { addModule, fitModule } from '../src/equipment'
import { addShipToFleet } from '../src/fleetBook'
import { newAssociation } from '../src/playerStation/associationModel'
import { CREW_QUALIFICATION_MS } from '../src/playerStation/crew'
import { crewSeatEstimates } from '../src/playerStation/crewSeatEstimate'
import { frontierSettlement } from '../src/playerStation/frontierSettlement'
import { PlayerStationGameRuntime } from '../src/playerStation/gameRuntime'
import { createPlayerStationGame } from '../src/playerStation/gameSave'
import { POPULATION_RECEIVE_MS, POPULATION_REVIVAL_BILL } from '../src/playerStation/population'
import { ALL_STATION_RESEARCH } from '../src/playerStation/research'
import { cleanStationSecurity, STATION_SECURITY_TRAVEL_MS } from '../src/playerStation/security'
import { earnSpoils, spoilsSettlement } from '../src/playerStation/siegeSpoils'
import { createInitialState } from '../src/state'

function text(key: string, args: Record<string, string | number> = {}) {
  const entry = L10N[PLAYER_STATION_TEXT_IDS[key] ?? key]
  if (!entry) throw Error(key)
  return l10nEntryText(entry, 'zh').replace(/\{(p\d+)\}/g, (_, token) => {
    if (!(token in args)) throw Error(key + ' ' + token)
    return String(args[token])
  })
}
vi.mock('../../../apps/desktop/src/renderer/src/i18n/locale', () => ({ tr: text, isEn: () => false }))
const ui = '../../../apps/desktop/src/renderer/src/features/stations/'
const { portIssue, receptionIssue, disruptionIssue } = await import(/* @vite-ignore */ ui + 'StationReturn.tsx')
const { stalledTime, waitReason } = await import(/* @vite-ignore */ ui + 'StationShift.tsx')
const { confirmDuty, dutyStatus } = await import(/* @vite-ignore */ ui + 'PlayerStationGameCrewDuty.ts')
const { reportTime } = await import(/* @vite-ignore */ ui + 'StationSiegeSummary.tsx')
async function panel(name: string, runtime: PlayerStationGameRuntime, extra = {}) {
  const mod = await import(/* @vite-ignore */ ui + name + '.tsx')
  const props = { runtime, text, onCommand: vi.fn(), jump: vi.fn(), ...extra }
  return renderToStaticMarkup(createElement(mod[name] as ComponentType<typeof props>, props))
}

const ctx = buildSimContext(), minute = 60_000
function fixture(count: number, cruisers = false) {
  const state = createInitialState({ nowWallMs: 0, seed: 20261227 })
  state.exploredGalaxies = [...ctx.galaxies.keys()]
  state.standingsEarned = { dsi: 100 }
  for (const skill of cruisers ? ctx.skills.values() : COMMAND_SKILLS) state.skills.trained[skill.id] = 5
  const g = state.playerStation = createPlayerStationGame()
  g.discovered = g.active = g.station.built = true
  g.station.cells = (['power', 'power', 'life-support', 'life-support', 'life-support', 'service', 'training'] as const)
    .map((kind, cellIndex) => ({ cellIndex, kind, enabled: true }))
  g.development.levels[2] = 2
  for (const project of ALL_STATION_RESEARCH) {
    const progress = { progressMs: project.durationMs, completed: true }
    if (project.id === g.research.projectId) Object.assign(g.research, progress)
    else g.research.archives[project.id] = progress
  }
  g.history.refiningPeak = 1
  for (const p of g.population.people.slice(0, 23)) Object.assign(p, { status: 'resident', receiveMs: POPULATION_RECEIVE_MS })
  state.warehouse.items = { 'ammo-kinetic-l': 50_000 }
  const rt = new PlayerStationGameRuntime(state, ctx)
  for (let i = 0; i < count; i++) {
    const shipId = addShipToFleet(state, cruisers ? 'sh-hammerhead' : 'sh-falconet')
    const fit = cruisers ? [...Array(5).fill('mod-turret-kin-2'), 'mod-prop-2', 'mod-shield-ext-2', 'mod-armor-plate-2']
      : ['mod-turret-kin-1']
    for (const id of fit) {
      addModule(state, id)
      expect(fitModule(state, id, ctx, { shipId }).ok).toBe(true)
    }
    expect(rt.command('crew', { kind: 'create', shipId })).toMatchObject({ ok: true })
  }
  rt.advance(CREW_QUALIFICATION_MS * count)
  return rt
}

afterEach(() => vi.unstubAllGlobals())
describe('回站处置', () => {
  it('#074 封港期间接人、试单与待办给出同一去处，手动复航后原船继续', async () => {
    const rt = fixture(1), { state, g } = rt
    const shipId = addShipToFleet(state, 'whale-king'), carrier = addShipToFleet(state, 'whale-king')
    for (const [id, n] of Object.entries(POPULATION_REVIVAL_BILL)) state.warehouse.items[id] = n * 2
    const plan = { shipId, remaining: 2, stopped: false }
    const trial = { shipId: carrier, reserve: 0, stock: 100 }
    g.population.plan = { ...plan }
    g.association = { ...newAssociation(), contacted: true, callsign: 'A', trial: { ...trial } }
    Object.assign(g.siege, { closed: true, incidents: 1, incident: { kind: 'raid', source: 2,
      at: g.security.clockMs, captives: 0, damage: 0 } })
    const orders = structuredClone(g.siege.orders)
    rt.advance(396 * minute)
    const port = portIssue(rt, text), view = rt.populationView()
    expect(port).toMatchObject({ target: 'defense', extra: 'fleet' })
    expect(port.message).toContain(text('ui.stationReturn.002'))
    expect(receptionIssue(view, text, port)).toBe(port)
    for (const html of [
      await panel('PlayerStationPopulationPanel', rt, { view, ships: rt.shipsView(), port }),
      await panel('StationTrade', rt),
      await panel('StationWatch', rt, { view: rt.view() }),
    ]) {
      expect(html).toContain(port.message)
      expect(html).toContain('data-station-jump="defense"')
      expect(html).not.toContain(text('ui.playerStation.338'))
    }
    expect(g.population.plan).toEqual(plan)
    expect(g.association.trial).toEqual(trial)
    expect(rt.command('siege', { kind: 'reopen' }).ok).toBe(false)
    const guard = g.crew.teams[0]
    expect(rt.command('security', { kind: 'guard', teamIds: [guard.id] })).toMatchObject({ ok: true })
    expect(rt.command('security', { kind: 'pause', target: 'guard' }).ok).toBe(true)
    expect(portIssue(rt, text).message).toContain(text('ui.stationReturn.005'))
    expect(dutyStatus(rt, guard, text)).toBe(text('ui.stationReturn.021'))
    expect(rt.command('security', { kind: 'resume', target: 'guard' }).ok).toBe(true)
    rt.advance(minute)
    expect(g.siege.closed).toBe(true)
    expect(portIssue(rt, text).message).toContain(text('ui.stationReturn.001'))
    expect(rt.command('siege', { kind: 'reopen' })).toMatchObject({ ok: true })
    rt.advance(1)
    expect(g.population.trip?.shipId).toBe(shipId)
    expect(g.association.trial?.leg?.shipId).toBe(carrier)
    expect(g.siege.orders).toEqual(orders)
  })

  it('开港后按实际障碍区分用料、船只和工位停工，临时干扰到时解除', async () => {
    const rt = fixture(1), { state, g } = rt
    const shipId = addShipToFleet(state, 'whale-king')
    g.population.plan = { shipId, remaining: 2, stopped: false }
    expect(receptionIssue(rt.populationView(), text)).toMatchObject({
      message: text('ui.playerStationGame.residents.waitSupply'), target: 'logistics',
    })
    g.shipLocks[shipId] = 'trade'
    expect(receptionIssue(rt.populationView(), text)).toMatchObject({
      message: text('ui.playerStation.338'), target: 'reception',
    })
    delete g.shipLocks[shipId]
    expect(waitReason({ blocked: 'paused' }, text)).toBe(text('ui.stationReturn.011'))
    expect(waitReason({ blocked: 'materials', deficits: [{ need: 20, stock: 28, reserve: 12 }] }, text))
      .toBe(text('ui.stationReturn.012'))
    expect(stalledTime(3786 * minute, text)).toBe('已停工 63 小时 6 分钟')
    g.frontier.disruption = { service: 'industry', until: g.security.clockMs + 5 * minute }
    const issue = disruptionIssue(rt, text, 'manufacturing')
    expect(disruptionIssue(rt, text, 'refinery')).toEqual(issue)
    expect(disruptionIssue(rt, text, 'dock')).toBeUndefined()
    expect(await panel('StationWatch', rt, { view: rt.view() })).toContain(issue.message)
    rt.advance(5 * minute)
    expect(disruptionIssue(rt, text)).toBeUndefined()
  })

  it('离线后仍看得到耗材不足与有限授权，查看不改变命令', async () => {
    const rt = fixture(1), { siege } = rt.g
    siege.remaining = 0
    siege.missingStock = { 'ammo-kinetic-l': 45 }
    const before = structuredClone(siege)
    const html = await panel('StationWatch', rt, { view: rt.view() })
    expect(html).toContain(text('ui.stationSiege.108'))
    expect(html).toContain(text('ui.stationSiege.113'))
    expect(html).toContain(text('ui.stationReturn.033'))
    expect(html).toContain(rt.host.itemName('ammo-kinetic-l') + ' × 45')
    expect(siege).toEqual(before)
  })

  it('轮训每四格让席，暂停不显示候补时间，批准后只解锁受训中的船', async () => {
    const rt = fixture(3), { g } = rt
    const [a, b, c] = g.crew.teams
    const teamIds = [a.id, b.id, c.id]
    expect(rt.command('crew', { kind: 'batch', teamIds, course: 'fire-control', target: 12, rotate: true })).toMatchObject({ ok: true })
    rt.advance(3 * minute)
    const estimates = () => crewSeatEstimates(rt.crewView(), rt.crewHost)
    expect([...estimates()]).toEqual([[b.id, 37 * minute], [c.id, 77 * minute]])
    const html = await panel('PlayerStationGameCrew', rt)
    expect(html).toContain('候补第 1 位')
    expect(html).toContain('预计 37 分钟后入席')
    expect(html).toContain(text('ui.stationReturn.024'))
    expect(dutyStatus(rt, { ...b, shipId: rt.state.shipId }, text)).toBe(text('ui.playerStationGame.security.flagship'))
    g.shipLocks[b.shipId!] = 'trade'
    expect(dutyStatus(rt, b, text)).toBe(text('ui.stationReturn.017'))
    delete g.shipLocks[b.shipId!]
    expect(rt.command('crew', { kind: 'pause', teamId: a.id }).ok).toBe(true)
    expect(estimates().size).toBe(0)
    expect(rt.command('crew', { kind: 'resume', teamId: a.id }).ok).toBe(true)
    const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true)
    vi.stubGlobal('window', { confirm })
    expect(confirmDuty(g.crew.teams, teamIds, false, text)).toBeUndefined()
    expect(g.shipLocks[a.shipId!]).toBe('training')
    const trainingShipIds = confirmDuty(g.crew.teams, teamIds, false, text)
    expect(trainingShipIds).toEqual([a.shipId])
    expect(rt.command('security', { kind: 'start', missionKind: 'patrol', teamIds, trainingShipIds })).toMatchObject({ ok: true })
    expect(rt.command('security', { kind: 'stop' }).ok).toBe(true)
    rt.advance(STATION_SECURITY_TRAVEL_MS)
    expect(a.planned).toBeTruthy()
    expect(a.progressMs).toBeGreaterThanOrEqual(3 * minute)
  })

  it('两处空据点给四队次出勤，重装实战另计，保存后仍区分交火和抵达', async () => {
    const rt = fixture(2, true), { g } = rt
    const teamIds = g.crew.teams.map(t => t.id)
    for (const i of [0, 1, 2]) {
      const base = g.frontier.director.bases[i]
      if (i < 2) {
        base.destroyed += base.ships
        base.ships = 0
      }
      expect(rt.command('security', { kind: 'start', missionKind: 'clear', sourceId: g.security.sources[i].id, teamIds })).toMatchObject({ ok: true })
      rt.advance(STATION_SECURITY_TRAVEL_MS)
      expect(rt.securityView().missions[0].fighting).toBe(i === 2)
      expect(g.security.mission!.result?.outcome).toBe('victory')
      rt.advance(STATION_SECURITY_TRAVEL_MS + g.security.mission!.durationMs)
      for (const team of g.crew.teams) expect(team.career).toMatchObject({ sorties: i + 1, battles: i === 2 ? 1 : 0 })
    }
    const clean = cleanStationSecurity(JSON.parse(JSON.stringify(g.security)))
    const reports = clean.reports.filter(r => r.kind === 'clear')
    expect(reports).toHaveLength(3)
    for (const r of reports.slice(0, 2)) {
      expect(r).toMatchObject({ durationMs: 1, outcome: 'victory' })
      expect(r.battleMs).toBeUndefined()
      expect(r.crewEvents).toBeUndefined()
    }
    expect(reports[2].battleMs).toBeGreaterThan(1)
    expect(Object.keys(g.frontier.totals.loot).length).toBeGreaterThan(0)
    const html = await panel('PlayerStationGameSecurity', rt, { section: 'intel' })
    expect(html.split(text('ui.stationReturn.032'))).toHaveLength(3)
  })

  it('沿线净值不混入攻城待领军需，缺价不报净额，站时和经过时间分别显示', async () => {
    const rt = fixture(1)
    const totals = rt.g.frontier.totals
    totals.loot = { 'part-circuit': 248 }
    totals.spent = { 'ammo-kinetic-l': 1790 }
    const value = 248 * ctx.marketGoods.get('part-circuit')!.basePrice
    const cost = 1790 * ctx.marketGoods.get('ammo-kinetic-l')!.basePrice
    expect(frontierSettlement(ctx, totals)).toEqual({ value, cost, net: value - cost })
    expect(frontierSettlement(ctx, { ...totals, spent: { unknown: 7 } }).net).toBeUndefined()
    earnSpoils(rt, 0)
    const military = spoilsSettlement(rt)
    const before = structuredClone(rt.state.warehouse)
    const html = await panel('StationSpoils', rt)
    expect(html).toContain(text('ui.stationReturn.039'))
    expect(html).toContain((value - cost).toLocaleString())
    expect(html).toContain(text('ui.stationSpoils.002', { p1: 1, p2: 0 }))
    expect(spoilsSettlement(rt)).toEqual(military)
    expect(rt.state.warehouse).toEqual(before)
    expect(reportTime(text, 3786 * minute, 3800 * minute)).toBe('站时 63 小时 6 分钟 · 14 分钟前')
  })
})
