import { describe, expect, it } from 'vitest'
import { buildSimContext } from '../../data/src/context'
import { gameFixture } from '../../../tools/player-station-game/fixture'
import { stationBackupName, stationBackupStamp, stationBackupTime } from '../../../apps/desktop/src/shared/stationBackup'
import { cleanVerification } from '../src/playerStation/handoverRecord'
import { PlayerStationGameRuntime as Runtime } from '../src/playerStation/gameRuntime'
import { ALL_STATION_RESEARCH } from '../src/playerStation/research'
import { stationCampaignView } from '../src/playerStation/campaign'
import { newFrontier } from '../src/playerStation/frontierSave'
import { confirmDrill, defensePlan, handoverView, prepareDrill, rememberDrill, interruptWatch } from '../src/playerStation/handover'
import { newAssociation } from '../src/playerStation/associationModel'
import { advanceStationMail } from '../src/comms'
import { loadSaveFile, serializeSaveFile } from '../src/save'

const ctx = { ...buildSimContext(), stationPreview: true }
const reload = (rt: Runtime) => new Runtime(loadSaveFile(serializeSaveFile(rt.state)).state, ctx)
const ready = (rt: Runtime) => stationCampaignView(rt.g.campaign, rt.campaignHost).canDeclare
const report = { passed: true, deployed: 744, destroyed: 741, spent: { 'ammo-kinetic-l': 700 } }
function station() {
  const { state } = gameFixture('crew'), g = state.playerStation!
  g.development.expanded = g.development.outer = true
  for (const project of ALL_STATION_RESEARCH) {
    const completed = { progressMs: project.durationMs, completed: true }
    if (project.id === g.research.projectId) Object.assign(g.research, completed)
    else g.research.archives[project.id] = completed
  }
  for (let i = 9; i < 16; i++) g.station.cells.push({ kind: 'life-support', cellIndex: i, enabled: true })
  for (const c of g.station.cells) if (c.kind === 'power' || c.kind === 'life-support') g.development.levels[c.cellIndex] = 4
  for (const p of g.population.people.slice(0, 202)) Object.assign(p, { status: 'resident', receiveMs: 120000 })
  g.training.qualifications.fill('engineer', 0, 202)
  for (const id of ctx.items.keys()) if (/^(min|part)-/.test(id)) state.warehouse.items[id] = 100000
  state.warehouse.items['ammo-kinetic-l'] = 100000
  state.learnedRecipes = ['bp-repairkit-civ']
  const team = g.crew.teams[0]
  g.security.sources.forEach(s => { s.cleared = true })
  g.frontier = newFrontier([true, true, true])
  g.history.refiningPeak = g.history.manufacturingPeak = 1
  g.association = { ...newAssociation(), contacted: true, delivered: 100, escorted: true, maintenance: 5,
    partner: true, callsign: '启明号', route: { durationMs: 60000, capacityM3: 7000 },
    teamIds: [team.id], teamNames: [team.name], producer: 101 }
  const rt = new Runtime(state, ctx)
  expect(rt.command('security', { kind: 'guard', teamIds: [team.id] })).toEqual({ ok: true })
  expect(rt.command('siege', { kind: 'orders', orders: { ...g.siege.orders, auto: true } })).toEqual({ ok: true })
  expect(handoverView(rt)).toMatchObject({ canDrill: true, life: true, production: true, association: true, defense: false })
  return rt
}

describe('交班授权和当前站况', () => {
  it('只提高火控可保留演练结果，跨阶段、暂停、恢复和复核后都能交班', () => {
    const rt = station(), research = rt.g.research
    const fire = research.archives['mastery-fire'] = { progressMs: 72 * 3600000 - 2500, completed: false }
    const start = prepareDrill(rt)
    fire.progressMs += 4000
    expect(rememberDrill(rt, start, report)).toBe(true)
    fire.progressMs += 60000
    expect(ready(rt)).toBe(true)
    const guard = rt.g.security.guard!, ship = rt.state.fleet[guard.shipIds[0]]
    const saved = ship.fitted.high[0]
    ship.fitted.high[0] = saved ? null : 'mod-miner-1'
    expect(handoverView(rt)).toMatchObject({ defense: false })
    ship.fitted.high[0] = saved
    expect(ready(rt)).toBe(true)
    const team = rt.g.crew.teams[0]
    const original = team.members[0]
    team.members[0] = 111
    expect(ready(rt)).toBe(false)
    expect(confirmDrill(rt, start, report)).toBe('plan')
    team.members[0] = original
    const before = fire.progressMs
    fire.progressMs = 1
    expect(handoverView(rt)).toMatchObject({ defense: false, changed: 'fire' })
    expect(confirmDrill(rt, start, report)).toBe('fire')
    expect(rememberDrill(rt, start, report)).toBe(false)
    fire.progressMs = before
    expect(rt.command('declare', {})).toEqual({ ok: true })
  })

  it('战果带回实战火力基准。旧战果不能凭空追认，非法基准拒读', () => {
    const rt = station(), { g } = rt
    const v = g.campaign.verification!
    const start = prepareDrill(rt)
    const battle = { kind: 'battle' as const, plan: start.plan, fire: start.fire,
      ammo: 700, spent: report.spent, deployed: 744, destroyed: 741 }
    v.battle = cleanVerification({ version: 1, battle }).battle
    expect(ready(rt)).toBe(true)
    g.research.archives['mastery-fire'] = { progressMs: 1000, completed: false }
    expect(ready(rt)).toBe(true)
    delete v.battle!.fire
    expect(ready(rt)).toBe(false)
    for (const fire of [NaN, 0, -1, Infinity, 1.16])
      expect(() => cleanVerification({ version: 1, battle: { ...battle, fire } })).toThrow()
  })

  it('升级上一代科研存档时保留原件，升级后不再触发', () => {
    const rt = station()
    delete rt.g.recoveryVersion
    const file = serializeSaveFile(rt.state, 2468)
    const stamp = stationBackupStamp(file)!
    expect(stamp).toBe(JSON.parse(file).savedAtWallMs)
    expect(stationBackupTime(stationBackupName(stamp, 0, file))).toBe(stamp)
    const saved = reload(rt)
    expect(saved.g.recoveryVersion).toBe(1)
    expect(stationBackupStamp(serializeSaveFile(saved.state, 2469))).toBeUndefined()
    const bad = JSON.parse(file)
    bad.state.playerStation.recoveryVersion = 2
    expect(() => loadSaveFile(JSON.stringify(bad))).toThrow()
  })
  it('清剿档可在缺少纪事时交班，演练不写档，交班才留快照，原船与物资不变', () => {
    const rt = station(), { g, state } = rt
    expect(g.campaign.achieved.length).toBeLessThan(8)
    expect(ready(rt)).toBe(false)
    const before = structuredClone(state)
    expect(rememberDrill(rt, prepareDrill(rt), report)).toBe(true)
    expect(state).toEqual(before)
    expect(ready(rt)).toBe(true)
    expect(ready(reload(rt))).toBe(false)
    expect(rt.command('declare', {})).toEqual({ ok: true })
    expect(g.campaign.handover?.transfer).toMatchObject({ kind: 'drill', peaceful: true, ammo: 700, callsign: '启明号' })
    expect(state.warehouse).toEqual(before.warehouse)
    expect(state.fleet).toEqual(before.fleet)
    expect(g.security).toEqual(before.playerStation!.security)
    expect(g.crew).toEqual(before.playerStation!.crew)
    expect(g.siege).toEqual(before.playerStation!.siege)
    advanceStationMail(state, ctx)
    const copy = reload(rt), { campaign } = copy.g
    expect(campaign).toEqual(g.campaign)
    expect(state.commsDelivered?.['msg-station-independence']).toBeDefined()
    expect(copy.command('declare', {})).toEqual({ ok: false, reason: 'completed' })
    advanceStationMail(copy.state, ctx)
    expect(copy.state.commsDelivered).toEqual(state.commsDelivered)
    campaign.handover!.transfer!.prosperity = 249
    expect(() => reload(copy)).toThrow()
  })
  it('换防、撤权、封港、库存、供养和直接往来在最后一次确认时重验', () => {
    const rt = station(), { g } = rt, team = g.crew.teams[0]
    const plan = prepareDrill(rt)
    expect(rememberDrill(rt, plan, { ...report, passed: false })).toBe(false)
    expect(rememberDrill(rt, plan, { ...report, deployed: 1 })).toBe(false)
    expect(rememberDrill(rt, plan, report)).toBe(true)
    g.siege.orders.rescue = [team.id]
    expect(defensePlan(rt)).not.toBe(plan.plan)
    expect(handoverView(rt)).toMatchObject({ guard: false, drillBlock: 'busy', defense: false })
    g.siege.orders.rescue = []
    expect(ready(rt)).toBe(true)
    for (const [object, key, change] of [
      [g.siege.orders, 'auto', false], [g.siege, 'closed', true], [g.siege, 'remaining', 699],
      [rt.state.warehouse.items, 'ammo-kinetic-l', 0], [team, 'shipId', undefined],
      [g.association!, 'partner', false], [g.station.cells[2], 'enabled', false],
    ] as const) {
      const original = Reflect.get(object, key)
      Reflect.set(object, key, change)
      expect(ready(rt), key).toBe(false)
      Reflect.set(object, key, original)
      expect(ready(rt), key).toBe(true)
    }
    g.siege.orders.auto = false
    expect(rt.command('declare', {})).toEqual({ ok: false, reason: 'requirements' })
    expect(g.campaign.handover).toBeUndefined()
  })
  it('人工介入中断战役记录，旧档升级留副本，未见战果的档案拒绝实战证明', () => {
    const rt = station(), v = rt.g.campaign.verification!
    v.watch = { sequence: 1, stock: {} }
    interruptWatch(rt, 'siege', { kind: 'spoils-collect' })
    expect(v.watch).toBeDefined()
    interruptWatch(rt, 'security', { kind: 'guard' })
    expect(v.watch).toBeUndefined()
    delete rt.g.campaign.verification
    const original = serializeSaveFile(rt.state, 123456)
    expect(stationBackupStamp(original)).toBe(JSON.parse(original).savedAtWallMs)
    expect(stationBackupName(123456, 0, original)).toContain('save-station-handover-')
    const copy = reload(rt)
    expect(stationBackupStamp(serializeSaveFile(copy.state, 123456))).toBeUndefined()
    copy.g.campaign.verification!.battle = { kind: 'battle', plan: defensePlan(copy), ammo: 700, spent: report.spent, deployed: 744, destroyed: 741 }
    expect(() => reload(copy)).toThrow()
  })
})
