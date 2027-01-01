import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { buildSimContext } from '../../data/src/context'
import { L10N } from '../../data/src/l10n/table'
import { PLAYER_STATION_TEXT_IDS } from '../../data/src/playerStationText'
import { simulateOffline } from '../src/simulation'
import { createInitialState } from '../src/state'
import { addShipToFleet } from '../src/fleetBook'
import { loadSaveFile, serializeSaveFile } from '../src/save'
import { cleanPlayerStationGame, createPlayerStationGame } from '../src/playerStation/gameSave'
import { PlayerStationGameRuntime } from '../src/playerStation/gameRuntime'
import { ALL_STATION_RESEARCH } from '../src/playerStation/research'
import { POPULATION_RECEIVE_MS } from '../src/playerStation/population'
import { stationProsperity } from '../src/playerStation/prosperity'
import { afterTraffic, endSiege, trackIncursion, waveConsequences } from '../src/playerStation/siegePort'
import { stationEffects } from '../src/playerStation/adjacency'
import { dockNext, dockRequests, dockView } from '../src/playerStation/dock'
import { cleanDamage, damageBlocking, damageHeld, damageNext, damageView, hitStation, newDamage,
  reconcileDamage } from '../src/playerStation/siegeDamage'
import type { PlayerFacilityKind } from '../src/playerStation/types'

const ctx = buildSimContext(), minute = 60_000, hour = 60 * minute
const light = { light: true, heavy: false }, heavy = { light: false, heavy: true }, both = { light: true, heavy: true }
const kit = 'repairkit-civ'
const supplies = { 'part-cable': 400, 'part-circuit': 500, 'part-coolant': 600, 'part-armor-plate': 400, 'part-lens': 100, [kit]: 5 }

function station(...extra: PlayerFacilityKind[]) {
  const state = createInitialState({ nowWallMs: 0, seed: 20261224 })
  state.exploredGalaxies = [...ctx.galaxies.keys()]
  const g = state.playerStation = createPlayerStationGame()
  g.discovered = g.active = g.station.built = g.development.expanded = true
  const cells: PlayerFacilityKind[] = ['power', 'life-support', 'service', ...extra]
  g.station.cells = cells.map((kind, cellIndex) => ({ cellIndex, kind, enabled: true }))
  g.station.clockMs = g.crew.clockMs = g.security.clockMs = hour
  for (const p of ALL_STATION_RESEARCH) {
    const progress = { progressMs: p.durationMs, completed: true }
    if (p.id === g.research.projectId) Object.assign(g.research, progress)
    else if (!['station-dispatch', 'station-grid', 'station-habitat'].includes(p.id)) g.research.archives[p.id] = progress
  }
  for (const p of g.population.people.slice(0, 6)) Object.assign(p, { status: 'resident', receiveMs: POPULATION_RECEIVE_MS })
  for (const id of ctx.items.keys()) state.warehouse.items[id] = 2_000_000
  return new PlayerStationGameRuntime(state, ctx)
}
function located(rt: PlayerStationGameRuntime) {
  const f = rt.g.frontier
  f.serial = 3
  Object.assign(f.director, { sequence: 3, through: 3, scoutAt: hour + 40 * minute, lastAction: 2, repeats: 1 })
  f.director.bases[1].position = { source: 1, action: 2, trip: { id: 'v3', route: 'harbor', kind: 'cargo' }, at: hour }
}
function reload(rt: PlayerStationGameRuntime) {
  const { state } = loadSaveFile(serializeSaveFile(rt.state, 0))
  expect(state.playerStation).toEqual(rt.g)
  return new PlayerStationGameRuntime(state, ctx)
}
function make(rt: PlayerStationGameRuntime, slot = 0) {
  rt.g.training.qualifications[slot] = 'engineer'
  expect(rt.command('manufacturing', { kind: 'assign', cellIndex: 3, slot, personIndex: slot,
    blueprintId: 'bp-part-circuit', batches: 100 })).toEqual({ ok: true })
}
function repair(rt: PlayerStationGameRuntime, cellIndex: number) {
  return rt.command('siege', { kind: 'damage-repair', cellIndex })
}
const authorize = (rt: PlayerStationGameRuntime) => rt.command('siege', { kind: 'damage-authorize' })

describe('建筑战损、停工和复原', () => {
  it('只认真实命中和在线设施，未侦明的生活保障不会被打瘫', () => {
    const rt = station('warning')
    const { g } = rt
    hitStation(rt, { light: false, heavy: false }, 2)
    hitStation(rt, both, 0)
    g.station.cells[3].enabled = false
    hitStation(rt, both, 2)
    expect(g.development.damaged).toEqual([])
    expect(g.siege.damage).toEqual(newDamage())
    g.station.cells[3].enabled = true
    hitStation(rt, both, 1)
    expect(g.development.damaged).toEqual([3])
    expect(g.siege.damage.light).toEqual([])
    expect(rt.warningView().online).toBe(false)
    expect(damageBlocking(rt)).toBe(false)
    expect(damageNext(rt)).toBe(Infinity)
  })

  it('只有一艘破坏艇完成任务时只伤一格，重复处理同一波不扩大损坏',()=>{
    const rt=station('warning','warning')
    const event=rt.g.frontier.director.active={id:3,action:15,phase:'battle',source:2,wave:0,startedAt:0,
      dueAt:2*hour,trip:{id:'v3',route:'harbor',kind:'cargo'},forces:[],issued:{}} as NonNullable<typeof rt.g.frontier.director.active>
    trackIncursion(rt,event)
    waveConsequences(rt,event)
    waveConsequences(rt,event)
    event.phase='return'
    afterTraffic(rt,false)
    expect(rt.g.siege.damage.light.map(d=>d.cellIndex)).toEqual([3])
    expect(rt.g.siege.incident?.damage).toBe(1)
  })

  it('联合袭站最多轻损两格，攻城先计重创，同一波不能重复命中', () => {
    const rt = station('manufacturing', 'warning', 'warning')
    make(rt)
    const { g } = rt
    g.frontier.director.active = { id: 3, action: 15, phase: 'battle', source: 2, wave: 0, startedAt: 0,
      dueAt: 2 * hour, trip: { id: 'v3', route: 'harbor', kind: 'cargo' }, forces: [], issued: {} }
    const event = g.frontier.director.active
    trackIncursion(rt, event)
    for (const wave of [0, 1, 2, 3]) {
      event.wave = wave
      waveConsequences(rt, event)
    }
    event.phase = 'return'
    afterTraffic(rt, false)
    expect(g.siege.incident).toMatchObject({ kind: 'raid', damage: 2 })
    expect(g.siege.damage.light.map(d => d.cellIndex)).toEqual([3, 4])
    expect(g.development.damaged).toEqual([])
    expect(rt.warningView().online).toBe(true)
    expect(rt.securityHost.warningOnline(4)).toBe(false)
    expect(rt.securityHost.warningCell?.()).toBe(5)
    expect(cleanDamage(g.siege.damage, g)).toEqual(g.siege.damage)

    const siege = station('manufacturing', 'warning', 'warning')
    make(siege)
    hitStation(siege, both, 2)
    hitStation(siege, both, 2)
    expect(siege.g.development.damaged).toEqual([3])
    expect(siege.g.siege.damage.light.map(d => d.cellIndex)).toEqual([4])
    reload(siege)
  })

  it('轻损中断一项在建安装，不影响新排的生产，十分钟后从原进度继续', () => {
    let rt = station('manufacturing')
    rt.g.training.qualifications[2] = 'engineer'
    expect(rt.command('development', { kind: 'install', cellIndex: 3 })).toEqual({ ok: true })
    rt.advance(minute)
    const job = structuredClone(rt.g.development.projects[0])
    hitStation(rt, light, 1)
    expect(rt.g.siege.damage.light[0]).toMatchObject({ cellIndex: 3, installation: true })
    make(rt)
    rt.advance(10 * minute - 1)
    expect(rt.g.manufacturing.runs[0].batchesDone).toBeGreaterThan(0)
    rt = reload(rt)
    rt.advance(1)
    expect(rt.g.development.projects).toEqual([job])
    rt.advance(minute)
    expect(rt.g.development.projects[0].progressMs).toBeGreaterThan(job.progressMs)
  })

  it('损管期间库存短暂达标不结单，恢复时按当时的共仓库存校验原订单', () => {
    let rt = station('manufacturing')
    rt.state.warehouse.items['part-circuit'] = 0
    rt.g.training.qualifications[0] = 'engineer'
    expect(rt.command('manufacturing', { kind: 'assign', cellIndex: 3, personIndex: 0,
      blueprintId: 'bp-part-circuit', target: 100 })).toEqual({ ok: true })
    rt.advance(1000)
    const before = rt.g.manufacturing.runs[0].progressMs
    hitStation(rt, light, 1)
    rt.host.give({ 'part-circuit': 100 })
    rt.advance(minute)
    expect(rt.g.manufacturing.runs[0]).toMatchObject({ progressMs: before, personIndex: 0 })
    rt = reload(rt)
    expect(rt.host.take({ 'part-circuit': 100 })).toBe(true)
    rt.advance(9 * minute + 1)
    expect(rt.g.manufacturing.runs[0].progressMs).toBeGreaterThan(before)
    hitStation(rt, light, 1)
    rt.host.give({ 'part-circuit': 100 })
    rt.advance(10 * minute)
    expect(rt.g.manufacturing.runs[0].targetReached).toBe(true)
    expect(rt.g.manufacturing.runs[0].personIndex).toBeUndefined()
    expect(rt.host.available('part-circuit')).toBe(100)
  })

  it('轻损停一条在用工位，第二条照常生产，跨档到期不补发，也不解除手停', () => {
    let rt = station('manufacturing')
    rt.g.development.levels[3] = 2
    make(rt, 0)
    make(rt, 1)
    rt.advance(1000)
    const before = rt.g.manufacturing.runs[0].progressMs
    const score = stationProsperity(rt)
    hitStation(rt, light, 1)
    expect(damageNext(rt)).toBe(10 * minute)
    expect(damageHeld(rt.g, 3, 0)).toBe(true)
    expect(damageHeld(rt.g, 3, 1)).toBe(false)
    expect(stationProsperity(rt)).toEqual(score)
    expect(rt.host.workingCells?.()).toEqual([3])
    rt.advance(10 * minute - 1)
    expect(rt.g.manufacturing.runs[0]).toMatchObject({ progressMs: before, batchesDone: 0, paused: false })
    expect(rt.g.manufacturing.runs[1].batchesDone).toBeGreaterThan(0)
    rt = reload(rt)
    expect(damageNext(rt)).toBe(1)
    expect(rt.command('manufacturing', { kind: 'pause', cellIndex: 3, slot: 0 })).toEqual({ ok: true })
    rt.advance(minute)
    expect(damageNext(rt)).toBe(Infinity)
    expect(rt.g.manufacturing.runs[0]).toMatchObject({ progressMs: before, batchesDone: 0, paused: true })
    expect(rt.command('manufacturing', { kind: 'resume', cellIndex: 3, slot: 0 })).toEqual({ ok: true })
    rt.advance(rt.manufacturingView().runs[0].remainingMs)
    expect(rt.g.manufacturing.runs[0].batchesDone).toBe(1)
  })

  it('一处重创和一处轻损分别恢复，断开邻接和繁荣，原等级、升级与生产投入均保留', () => {
    let rt = station('manufacturing', 'shipyard', 'warning')
    rt.g.development.outer = true
    rt.g.development.levels[3] = 2
    rt.g.training.qualifications[4] = rt.g.training.qualifications[5] = 'engineer'
    make(rt)
    expect(rt.command('development', { kind: 'install', cellIndex: 3 })).toEqual({ ok: true })
    rt.advance(3000)
    const job = structuredClone(rt.g.development.projects[0])
    const before = rt.g.manufacturing.runs[0].progressMs
    const score = stationProsperity(rt)
    const neighbours = () => stationEffects(rt.g, 4, new Set(rt.view().cells.filter(c => c.operational).map(c => c.cellIndex)))
    expect(neighbours()[0].ids).toEqual([3])
    hitStation(rt, both, 2)
    expect(rt.g.development.damaged).toEqual([3])
    expect(rt.g.siege.damage.light).toMatchObject([{ cellIndex: 5 }])
    expect(neighbours()[0].ids).toEqual([])
    expect(rt.warningView().online).toBe(false)
    expect(stationProsperity(rt).total).toBe(score.total - 3)
    const stock = rt.host.available(kit)
    expect(repair(rt, 3)).toEqual({ ok: true })
    expect(repair(rt, 3)).toEqual({ ok: false, reason: 'busy' })
    expect(rt.host.available(kit)).toBe(stock - 5)
    expect(rt.g.development.projects[1]).toMatchObject({ engineerIndices: [5], durationMs: 20 * minute })
    rt.advance(10 * minute)
    expect(rt.warningView().online).toBe(true)
    expect(rt.g.development.projects[0]).toEqual(job)
    rt = reload(rt)
    rt.advance(10 * minute)
    expect(rt.g.development.damaged).toEqual([])
    expect(rt.g.development.levels[3]).toBe(2)
    expect(neighbours()[0].ids).toEqual([3])
    expect(rt.g.development.projects).toEqual([job])
    expect(rt.g.manufacturing.runs[0].progressMs).toBe(before)
    expect(stationProsperity(rt)).toEqual(score)
    rt.advance(1000)
    expect(rt.g.development.projects[0].progressMs).toBeGreaterThan(job.progressMs)
    expect(rt.g.manufacturing.runs[0].progressMs).toBeGreaterThan(before)
  })

  it('已侦明电源重创后全站零电。无工人也能抢修，不足时不预扣，修复前后可读档', () => {
    let rt = station()
    located(rt)
    hitStation(rt, heavy, 2)
    expect(rt.view().power.supply).toBe(0)
    expect(damageBlocking(rt)).toBe(true)
    expect(damageView(rt).shelter).toBe(true)
    rt.state.warehouse.items['part-cable'] = 399
    const old = structuredClone(rt.state.warehouse.items)
    expect(repair(rt, 0)).toEqual({ ok: false, reason: 'supplies' })
    expect(rt.state.warehouse.items).toEqual(old)
    expect(damageView(rt).heavy[0].materials.find(m => m.id === 'part-cable')?.missing).toBe(1)
    rt.host.give({ 'part-cable': 1 })
    expect(repair(rt, 0)).toEqual({ ok: true })
    rt.advance(15 * minute - 1)
    rt = reload(rt)
    expect(rt.ready()).toBe(false)
    expect(rt.g.development.projects[0].engineerIndices).toEqual([])
    rt.advance(1)
    expect(rt.ready()).toBe(true)
    expect(damageBlocking(rt)).toBe(false)
    expect(rt.host.available('part-cable')).toBe(0)
    expect(rt.g.campaign.chronicle?.filter(e => e.kind === 'repair')).toHaveLength(1)
    reload(rt)
  })

  it('只授权一座的最大单项备料，预留、撤销、开工和余料各结算一次', () => {
    let rt = station('warning')
    const before = structuredClone(rt.state.warehouse.items)
    expect(authorize(rt)).toEqual({ ok: true })
    expect(rt.g.siege.damage.reserve).toEqual(supplies)
    for (const [id, n] of Object.entries(supplies)) expect(rt.host.available(id)).toBe(before[id] - n)
    expect(authorize(rt)).toEqual({ ok: false, reason: 'busy' })
    rt = reload(rt)
    expect(rt.command('siege', { kind: 'damage-cancel' })).toEqual({ ok: true })
    expect(rt.state.warehouse.items).toEqual(before)
    expect(rt.command('siege', { kind: 'damage-cancel' }).ok).toBe(false)
    expect(authorize(rt)).toEqual({ ok: true })
    hitStation(rt, heavy, 1)
    expect(rt.g.siege.damage.reserve).toBeUndefined()
    expect(rt.g.development.projects[0]).toMatchObject({ kind: 'repair', durationMs: 40 * minute, engineerIndices: [] })
    expect(rt.state.warehouse.items).toEqual({ ...before, [kit]: before[kit] - 5 })
    reconcileDamage(rt)
    rt.advance(40 * minute - 1)
    rt = reload(rt)
    expect(rt.warningView().online).toBe(false)
    rt.advance(1)
    expect(rt.warningView().online).toBe(true)
    expect(rt.host.available(kit)).toBe(before[kit] - 5)
    hitStation(rt, heavy, 1)
    rt.advance(64 * hour)
    expect(rt.g.development.damaged).toEqual([3])
    expect(rt.host.available(kit)).toBe(before[kit] - 5)
  })

  it('工人失踪与泊位受损分别阻塞同一工单，船锁和已装材料不释放', () => {
    const rt = station('berth', 'power', 'life-support', 'life-support', 'life-support', 'life-support', 'life-support')
    for (const p of rt.g.population.people.slice(6, 40)) Object.assign(p, { status: 'resident', receiveMs: POPULATION_RECEIVE_MS })
    const shipId = addShipToFleet(rt.state, 'sh-falconet')
    expect(rt.command('dock', { kind: 'restock', cellIndex: 3, shipId, itemId: 'ammo-kinetic-l', target: 100, limit: 30 })).toEqual({ ok: true })
    rt.advance(1)
    const run = rt.g.dock!.runs[0]
    const before = structuredClone(run)
    rt.g.siege.risk = { residents: 40, warning: false }
    endSiege(rt, { ...light, landed: 1, defeat: true, tradeBlocked: false })
    expect(rt.g.siege.closed).toBe(true)
    expect(rt.g.siege.incident).toMatchObject({ kind: 'siege', captives: 1, damage: 1 })
    expect(rt.g.siege.rescue.batch?.workers).toEqual([{ id: run.people[0], cell: 3, slot: 0, work: 'dock' }])
    expect(rt.g.siege.damage.light).toHaveLength(1)
    expect(dockNext(rt)).toBe(Infinity)
    reload(rt)
    rt.advance(10 * minute)
    hitStation(rt, both, 2)
    expect(rt.g.siege.damage.light).toEqual([])
    expect(rt.g.development.damaged).toEqual([])
    expect(dockRequests(rt.g)).toEqual([])
    expect(dockView(rt).runs[0].blocked).toBe('person')
    expect(run).toEqual(before)
    expect(rt.g.shipLocks[shipId]).toBe('dock')
    reload(rt)
    const takenAt = rt.g.siege.rescue.batch!.takenAt
    expect(rt.command('siege', { kind: 'rescue-guild', count: 1, takenAt })).toEqual({ ok: true })
    rt.advance(hour)
    expect(rt.g.siege.rescue.batch).toBeUndefined()
    expect(run).toEqual(before)
    rt.advance(dockNext(rt))
    expect(rt.g.shipLocks[shipId]).toBeUndefined()
    expect(rt.state.fleet[shipId].cargo['ammo-kinetic-l']).toBe(30)
  })

  it('旧档多处保障受损时先修电源，只扣本次所需，余料退回，后续修复要重新授权', () => {
    const rt = station('warning')
    rt.g.development.damaged = [2, 1, 0]
    const before = structuredClone(rt.state.warehouse.items)
    expect(authorize(rt)).toEqual({ ok: true })
    expect(rt.g.development.projects).toMatchObject([{ kind: 'repair', cellIndex: 0, durationMs: 15 * minute }])
    expect(rt.state.warehouse.items).toEqual({ ...before, 'part-cable': before['part-cable'] - 400,
      'part-circuit': before['part-circuit'] - 200, 'part-coolant': before['part-coolant'] - 400 })
    expect(repair(rt, 2)).toEqual({ ok: false, reason: 'busy' })
    rt.advance(hour)
    expect(rt.g.development.damaged).toEqual([2, 1])
    expect(authorize(rt)).toEqual({ ok: true })
    expect(rt.g.development.projects).toMatchObject([{ cellIndex: 1, durationMs: 20 * minute }])
    rt.advance(20 * minute)
    expect(damageBlocking(rt)).toBe(true)
    expect(rt.command('development', { kind: 'repair', cellIndex: 2 })).toEqual({ ok: true })
    rt.advance(10 * minute)
    expect(rt.ready()).toBe(true)
    expect(damageBlocking(rt)).toBe(false)
    expect(rt.host.available(kit)).toBe(before[kit])
    reload(rt)
  })

  it('授权后增建的设施缺料时不自动追加扣款，手动从建设页补齐后退回原预留', () => {
    let rt = station()
    const before = structuredClone(rt.state.warehouse.items)
    expect(authorize(rt)).toEqual({ ok: true })
    expect(rt.g.siege.damage.reserve?.[kit]).toBeUndefined()
    rt.g.station.cells.push({ cellIndex: 3, kind: 'warning', enabled: true })
    hitStation(rt, heavy, 1)
    rt.advance(hour)
    expect(rt.g.development.projects).toEqual([])
    expect(rt.host.available(kit)).toBe(before[kit])
    rt = reload(rt)
    expect(rt.command('development', { kind: 'repair', cellIndex: 3 })).toEqual({ ok: true })
    expect(rt.g.siege.damage.reserve).toBeUndefined()
    expect(rt.state.warehouse.items).toEqual({ ...before, [kit]: before[kit] - 5 })
    rt.advance(hour)
    expect(rt.g.development.damaged).toEqual([])
  })

  it('并行科研只停命中的一席，恢复前另一席仍推进', () => {
    const r = station('research')
    r.g.development.outer = true
    r.g.development.levels[3] = 2
    r.g.training.qualifications[0] = r.g.training.qualifications[1] = 'researcher'
    expect(r.command('research', { kind: 'assign', cellIndex: 3, personIndex: 0, projectId: 'station-grid' })).toEqual({ ok: true })
    expect(r.command('research', { kind: 'parallel', cellIndex: 3, personIndex: 1, projectId: 'station-habitat' })).toEqual({ ok: true })
    hitStation(r, light, 1)
    expect(r.host.workingCells?.()).toEqual([3])
    r.advance(10 * minute)
    expect(r.g.research.progressMs).toBe(0)
    expect(r.g.research.archives['station-habitat']?.progressMs).toBeGreaterThan(0)
    r.advance(minute)
    expect(r.g.research.progressMs).toBeGreaterThan(0)
    reload(r)
  })

  it('培训只停命中的一席，恢复前另一席仍推进', () => {
    const a = station('training')
    a.g.development.outer = true
    a.g.development.levels[3] = 2
    for (const seatIndex of [0, 1]) {
      expect(a.command('academy', { kind: 'assign', cellIndex: 3, seatIndex, personIndex: seatIndex, course: 'engineer' })).toEqual({ ok: true })
    }
    hitStation(a, light, 1)
    expect(a.host.workingCells?.()).toEqual([3])
    a.advance(10 * minute)
    expect(a.g.academy.active?.progressMs).toBe(0)
    expect(a.g.academy.additional?.[0].progressMs).toBeGreaterThan(0)
    a.advance(minute)
    expect(a.g.academy.active?.progressMs).toBeGreaterThan(0)
    reload(a)
  })

  it('团队考核占用的席位受损时不消耗作业电力，十分钟后继续考核', () => {
    let rt = station('training')
    const shipId = addShipToFleet(rt.state, 'sandcat')
    expect(rt.command('crew', { kind: 'create', shipId })).toMatchObject({ ok: true })
    rt.advance(1000)
    const team = rt.g.crew.teams[0]
    expect(team.seat).toEqual({ cellIndex: 3, slot: 0 })
    const elapsed = team.qualificationMs
    expect(elapsed).toBeGreaterThan(0)
    hitStation(rt, light, 1)
    expect(rt.crewView().seats[0].online).toBe(false)
    expect(rt.host.workingCells?.()).toEqual([])
    rt = reload(rt)
    rt.advance(10 * minute)
    expect(rt.g.crew.teams[0].qualificationMs).toBe(elapsed)
    rt.advance(1000)
    expect(rt.g.crew.teams[0].qualificationMs).toBeGreaterThan(elapsed)
  })

  it('材料保留量不可挪用，重创期间预排仍可读档，手停升级在修复后也不重开', () => {
    const rt = station('manufacturing')
    rt.g.training.qualifications[2] = 'engineer'
    rt.state.warehouse.items['min-tritanium'] = 0
    expect(rt.command('plan', { kind: 'schedule', work: 'install', cellIndex: 3, facility: 'manufacturing', level: 2 })).toEqual({ ok: true })
    rt.state.warehouse.items['part-circuit'] = 500
    expect(authorize(rt)).toEqual({ ok: false, reason: 'supplies' })
    expect(rt.host.available('part-circuit')).toBe(500)
    rt.state.warehouse.items['min-tritanium'] = rt.state.warehouse.items['part-circuit'] = 2_000_000
    expect(rt.command('plan', { kind: 'hold-works', enabled: true })).toEqual({ ok: true })
    make(rt)
    hitStation(rt, heavy, 1)
    expect(repair(rt, 3)).toEqual({ ok: true })
    rt.advance(minute)
    expect(rt.g.plan?.works).toHaveLength(1)
    const next = reload(rt)
    next.advance(19 * minute)
    expect(next.g.plan?.works).toHaveLength(1)
    expect(next.command('plan', { kind: 'hold-works', enabled: false })).toEqual({ ok: true })
    next.advance(minute)
    expect(next.g.development.projects[0].kind).toBe('install')
    expect(next.command('development', { kind: 'pause', projectIndex: 0 })).toEqual({ ok: true })
    const before = structuredClone(next.g.development.projects[0])
    hitStation(next, heavy, 1)
    expect(repair(next, 3)).toEqual({ ok: true })
    next.advance(41 * minute)
    expect(next.g.development.projects).toEqual([before])
    expect(next.g.development.damaged).toEqual([])
  })

  it('结算额度只剩五分钟时保留余下损管时间，无效离线时长不计入', () => {
    let rt = station('warning')
    hitStation(rt, light, 1)
    simulateOffline(rt.state, 0, 7 * 24 * hour, ctx, 5 * minute)
    expect(damageNext(rt)).toBe(5 * minute)
    rt = reload(rt)
    rt.advance(5 * minute - 1)
    expect(rt.warningView().online).toBe(false)
    expect(damageNext(rt)).toBe(1)
    rt.advance(1)
    expect(rt.warningView().online).toBe(true)
    expect(damageNext(rt)).toBe(Infinity)
  })

  it.each([8, 32, 64])('离开七天按 %i 小时上限结算，与中途读档和分段推进一致，备料只消费一次', hours => {
    const rt = station('warning')
    expect(authorize(rt)).toEqual({ ok: true })
    hitStation(rt, heavy, 1)
    const before = rt.host.available(kit)
    const start = rt.g.security.clockMs
    rt.advance(5 * minute)
    const other = reload(rt)
    simulateOffline(rt.state, 0, 7 * 24 * hour, ctx, hours * hour)
    other.advance(35 * minute - 1)
    expect(other.g.development.damaged).toEqual([3])
    other.advance(1)
    other.advance(hours * hour - 35 * minute)
    expect(rt.g.security.clockMs - start).toBe(hours * hour + 5 * minute)
    expect(rt.g.siege.damage).toEqual(other.g.siege.damage)
    expect(rt.g.development).toEqual(other.g.development)
    expect(rt.g.development.damaged).toEqual([])
    expect(rt.host.available(kit)).toBe(before)
    expect(rt.state.warehouse.items).toEqual(other.state.warehouse.items)
    expect(damageNext(rt)).toBe(Infinity)
  }, 30_000)

  it('安全页和地块明细显示实际缺口、应急维修和预计恢复时间', async () => {
    const path = '../../../apps/desktop/src/renderer/src/features/stations/StationDamage.tsx'
    const ui = await import(/* @vite-ignore */ path)
    const runtime = station()
    located(runtime)
    hitStation(runtime, heavy, 1)
    const text = (key: string, params: Record<string, string | number> = {}) => {
      const id = PLAYER_STATION_TEXT_IDS[key] ?? key
      return L10N[id].zh.replace(/\{(p\d+)\}/g, (_, slot) => {
        if (params[slot] === undefined) throw new Error(id + ' ' + slot)
        return String(params[slot])
      })
    }
    const props = { runtime, text, onCommand: () => {}, cellIndex: 0 }
    const render = (component: ComponentType<typeof props>) => renderToStaticMarkup(createElement(component, props))
    runtime.state.warehouse.items['part-cable'] = 383
    expect(render(ui.StationDamage)).toContain(text('ui.stationDamage.024'))
    const page = render(ui.StationDamageCell)
    expect(page).toContain(text('ui.stationDamage.009'))
    expect(page).toContain(text('ui.stationDamage.016', { p1: runtime.host.itemName('part-cable'), p2: 17 }))
    expect(page).toContain('disabled')
    runtime.host.give({ 'part-cable': 17 })
    expect(repair(runtime, 0)).toEqual({ ok: true })
    runtime.advance(2 * minute)
    expect(render(ui.StationDamage)).toContain(text('ui.stationDamage.012', { p1: 13 }))
  })

  it('旧档没有损管字段时为空，拒绝虚构备料、无效工位、重复命中和过期损管', () => {
    const rt = station('warning')
    const old = JSON.parse(JSON.stringify(rt.g))
    delete old.siege
    expect(cleanPlayerStationGame(old)!.siege.damage).toEqual(newDamage())
    hitStation(rt, light, 1)
    const d = rt.g.siege.damage, first = d.light[0]
    expect(cleanDamage(d, rt.g)).toEqual(d)
    for (const bad of [{ ...d, reserve: { [kit]: 6 } }, { ...d, reserve: { fake: 1 } }, { ...d, light: [first, first] },
      { ...d, light: [{ ...first, slot: 1 }] }, { ...d, light: [{ ...first, until: rt.g.security.clockMs }] },
      { ...d, light: [{ ...first, cellIndex: 12 }] }, { ...d, light: [{ ...first, cellIndex: 0 }] },
      { ...d, light: [{ ...first, installation: true }] }, { ...d, light: [] }, { ...d, last: { ...d.last, light: 3 } }]) {
      expect(() => cleanDamage(bad, rt.g)).toThrow()
    }
  })
})
