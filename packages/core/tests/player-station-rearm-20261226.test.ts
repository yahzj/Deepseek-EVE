import { describe, expect, it } from 'vitest'
import { buildSimContext } from '../../data/src/context'
import { DEFENSIVE_MIX_PROFILE, supplyPrice, sustainFixture } from '../../../tools/enemy-formation-sustain'
import { addShipToFleet } from '../src/fleetBook'
import { fitModule, unfitAt } from '../src/equipment'
import { advanceStationCrew, CREW_QUALIFICATION_MS, crewTrainingMs, stationCrewCommand } from '../src/playerStation/crew'
import { createPlayerStationGame } from '../src/playerStation/gameSave'
import { PlayerStationGameRuntime } from '../src/playerStation/gameRuntime'
import { newAssociation, TRIAL_UNITS } from '../src/playerStation/associationModel'
import { ALL_STATION_RESEARCH } from '../src/playerStation/research'
import { reconcileWar, warNext } from '../src/playerStation/siegeWar'
import { spoilsSettlement } from '../src/playerStation/siegeSpoils'
import { handoverView } from '../src/playerStation/handover'

const ctx = { ...buildSimContext(), stationSiegeSimulation: true }
const stock = 96_000
const price = (items: Record<string, number>) => Object.entries(items)
  .reduce((sum, [id, n]) => sum + supplyPrice(ctx, id) * n, 0)

interface Sample {
  budget: number
  lines?: 1 | 2 | 3
  support?: boolean
  weapon?: string
  ammo?: string
}

function guard({ budget, lines = 1, support = false, weapon = 'mod-turret-kin-2', ammo = 'ammo-kinetic-l' }: Sample) {
  const fleet = support ? ['sh-hammerhead', 'sh-sentinel', 'sh-wh-g-destroyer'] : Array<string>(6).fill('sh-hammerhead')
  if (lines > 1 && !support) fleet[5] = 'sh-wh-d-frigate'
  const { state, roster } = sustainFixture(ctx, { ...DEFENSIVE_MIX_PROFILE, fleet, rangeEwModules: 1 }, 20261224)
  state.shipId = addShipToFleet(state, 'sh-falconet')
  const g = state.playerStation = createPlayerStationGame()
  g.discovered = g.active = g.station.built = true
  g.station.cells = (['power', 'life-support', 'life-support', 'service', 'training', 'warning'] as const)
    .map((kind, cellIndex) => ({ kind, cellIndex, enabled: true }))
  g.development.levels = { 0: 4, 1: 4, 2: 4 }
  for (const project of ALL_STATION_RESEARCH) {
    const done = { completed: true, progressMs: project.durationMs }
    if (g.research.projectId === project.id) Object.assign(g.research, done)
    else g.research.archives[project.id] = done
  }
  for (const person of g.population.people.slice(0, 60)) Object.assign(person, { status: 'resident', receiveMs: 120_000 })
  g.training.qualifications.fill('engineer', 0, 60)
  const rt = new PlayerStationGameRuntime(state, ctx)
  const host = rt.crewHost
  expect(rt.ready()).toBe(true)
  for (let squad = 0; squad < lines; squad++) for (const source of roster) {
    const shipId = squad ? addShipToFleet(state, state.fleet[source].defId!) : source
    if (squad) state.fleet[shipId] = structuredClone(state.fleet[source])
    if (!squad && weapon !== 'mod-turret-kin-2') {
      for (const index of state.fleet[shipId].fitted.high.keys()) {
        expect(unfitAt(state, 'high', index, shipId, ctx)).toBe(true)
        state.moduleBay[weapon] = (state.moduleBay[weapon] ?? 0) + 1
        expect(fitModule(state, weapon, ctx, { shipId, rack: 'high', index }).ok).toBe(true)
      }
    }
    expect(stationCrewCommand(g.crew, host, { kind: 'create', tier: host.ship(shipId)!.tier, shipId }).ok).toBe(true)
    advanceStationCrew(g.crew, host, CREW_QUALIFICATION_MS)
    const team = g.crew.teams.at(-1)!
    const tags = host.ship(shipId)!.trainingTags
    const course = tags.includes('damage-control') ? 'damage-control' : tags.includes('electronic') ? 'electronic'
      : state.fleet[shipId].defId === 'sh-sentinel' ? 'drones' : 'fire-control'
    expect(stationCrewCommand(g.crew, host, { kind: 'plan', teamId: team.id, course, target: team.potential }).ok).toBe(true)
    advanceStationCrew(g.crew, host, crewTrainingMs(0, team.potential))
    expect(team.growth).toBe(team.potential)
  }
  state.warehouse.items = { [ammo]: stock, 'repairkit-mil': 60, 'drone-scout': 24, 'drone-assault': 16 }
  const ids = g.crew.teams.map(t => t.id)
  expect(rt.command('security', { kind: 'guard', teamIds: ids.slice(0, roster.length) })).toMatchObject({ ok: true })
  if (lines === 3) {
    g.association = { ...newAssociation(), contacted: true, delivered: TRIAL_UNITS,
      route: { durationMs: 600_000, capacityM3: 100 }, handover: { reserve: 0, stock: 0 } }
  }
  const orders = { ...g.siege.orders, auto: true, budget, expensive: support,
    supply: ids.slice(roster.length, 2 * roster.length), trade: ids.slice(2 * roster.length) }
  expect(rt.command('siege', { kind: 'orders', orders })).toMatchObject({ ok: true })
  Object.assign(g.siege.war, { phase: 'warning', sequence: 1, nextAt: 30 * 60_000, strike: lines === 2 })
  return rt
}

// 从动员开始只推进战役时钟，避免生产或交易改变用于核账的共仓差额。
function replay(sample: Sample, firstGroup = false) {
  const rt = guard(sample)
  const { siege, security } = rt.g
  const before = { ...rt.state.warehouse.items }
  for (let step = 0; step < 220 && siege.war.phase !== 'idle'; step++) {
    security.clockMs += warNext(rt)
    reconcileWar(rt)
    if (firstGroup && siege.war.spent.length) break
  }
  if (!firstGroup) expect(siege.war.phase).toBe('idle')
  const spent = Object.fromEntries(Object.entries(before).map(([id, n]) =>
    [id, n - rt.host.available(id)] as const).filter(([, n]) => n > 0))
  const cost = price(spent)
  const view = spoilsSettlement(rt)
  expect(siege.spent).toEqual(spent)
  expect(siege.remaining).toBe(sample.budget - (spent[sample.ammo ?? 'ammo-kinetic-l'] ?? 0))
  expect(view.spentValue).toBe(cost)
  expect(view.securedValue).toBe(view.pending * 32_000)
  expect(view.netValue).toBe(price(view.pendingGoods) - cost)
  return { rt, siege, spent, view }
}

describe('防卫军需按实战共仓差额核算', () => {
  it('预装不足未出击，不扣料也不发军需', () => {
    const { siege, view } = replay({ budget: 1 })
    expect(siege).toMatchObject({ engaged: 0, spent: {}, remaining: 1 })
    expect(view).toMatchObject({ pending: 0, netValue: 0 })
  })

  it('失守也计入用掉的军修，不把未用的组件和机群额度算作损失', () => {
    const { spent, view } = replay({ budget: 31_000, support: true })
    expect(spent['repairkit-mil'] ?? 0).toBe(0)
    expect(view.pending).toBe(0)
    expect(view.netValue).toBeLessThan(0)
  }, 15_000)

  it('截援与近防共用一份实耗，截断增援时只结算已控制的批次', () => {
    const { view, siege } = replay({ budget: 57_000, lines: 2 }, true)
    expect(siege.war.strike).toBe(true)
    expect(view).toMatchObject({ supply: { pending: 1 }, trade: { pending: 0 }, pending: 1 })
  }, 15_000)

  it.each([
    ['mod-turret-kin-2', 'ammo-kinetic-l'],
    ['mod-missile-2', 'ammo-explosive-l'],
    ['mod-laser-2', 'ammo-plasma-l'],
    ['mod-turret-kin-2', 'ammo-kinetic-2'],
    ['mod-turret-kin-2', 'ammo-kinetic-3'],
  ])('%s 打完首群按实际装载的 %s 计价', (weapon, ammo) => {
    const { spent, view } = replay({ weapon, ammo, budget: 31_000 }, true)
    expect(spent[ammo]).toBeGreaterThan(0)
    expect(view.pending).toBe(1)
    if (ammo.endsWith('-l')) expect(view.netValue).toBeGreaterThan(0)
    else expect(view.netValue).toBeLessThan(0)
  }, 15_000)

  it('自主出击穿过战役中途重载，结算实耗并保留守备证明', () => {
    const rt = guard({ budget: 80_000, lines: 3 })
    rt.advance(30 * 60_000)
    expect(rt.g.campaign.verification?.watch).toMatchObject({ sequence: 1, stock: {} })
    const copy = new PlayerStationGameRuntime(structuredClone(rt.state), ctx)
    copy.advance(4 * 3_600_000)
    const proof = copy.g.campaign.verification?.battle
    expect(copy.g.campaign.verification?.watch).toBeUndefined()
    expect(proof).toMatchObject({ kind: 'battle', deployed: 2040, destroyed: copy.g.siege.destroyed,
      ammo: copy.g.siege.spent['ammo-kinetic-l'], spent: copy.g.siege.spent })
    expect(handoverView(copy).defense).toBe(true)
    copy.g.siege.orders.trade.reverse()
    expect(handoverView(copy).defense).toBe(false)
  }, 90_000)

  it('三线打满后等值补弹，保留实耗、额度与净收益，原材料无法再领', () => {
    const { rt, siege, view } = replay({ budget: 80_000, lines: 3 })
    expect(siege).toMatchObject({ engaged: 188, war: { deployed: 2040, outcome: 'repelled' } })
    expect(view).toMatchObject({ pending: 40, pendingValue: 1_280_000 })
    expect(view.netValue).toBeGreaterThan(0)
    const remaining = siege.remaining
    const before = price(rt.state.warehouse.items)
    expect(rt.command('siege', { kind: 'spoils-collect', ammo: 'ammo-kinetic-l' }).ok).toBe(true)
    expect(price(rt.state.warehouse.items) - before).toBe(1_280_000)
    expect(siege.remaining).toBe(remaining)
    expect(spoilsSettlement(rt)).toMatchObject({ pending: 0, collected: 40, netValue: view.netValue, spentValue: view.spentValue })
    expect(rt.command('siege', { kind: 'spoils-collect' }).ok).toBe(false)
  }, 120_000)
})
