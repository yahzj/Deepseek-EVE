import { describe, it, expect } from 'vitest'
import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { buildSimContext } from '../../data/src/context'
import { L10N, l10nEntryText } from '../../data/src/l10n/table'
import { PLAYER_STATION_TEXT_IDS } from '../../data/src/playerStationText'
import { createInitialState } from '../src/state'
import { addShipToFleet } from '../src/fleetBook'
import { addModule, fitModule } from '../src/equipment'
import { PlayerStationGameRuntime as Runtime } from '../src/playerStation/gameRuntime'
import { createPlayerStationGame, cleanPlayerStationGame } from '../src/playerStation/gameSave'
import { ALL_STATION_RESEARCH, EXPERIMENT_RESEARCH, scienceTiming } from '../src/playerStation/research'
import { newFrontier } from '../src/playerStation/frontierSave'
import { POPULATION_RECEIVE_MS } from '../src/playerStation/population'
import { atlasRemaining, atlasPage, reviewComplete, reviewReady, fieldNext, fieldPlan } from '../src/playerStation/fieldService'
import { contractFee, contractPayment, contractSchedule } from '../src/playerStation/contractModel'
import { completeContract } from '../src/playerStation/contract'
import { workshopChanges, workshopSnapshot } from '../src/playerStation/workshopReport'
import { stationCrewNextEventMs, awardCrewExperience, markCrewDuty } from '../src/playerStation/crew'
import { newProgram } from '../src/playerStation/sciencePlan'
import { loadSaveFile, serializeSaveFile } from '../src/save'

const ctx = buildSimContext(), minute = 60000, hour = 60 * minute, lab = 3
function station(researchers = 2, outer = true, units = 2) {
  const state = createInitialState({ nowWallMs: 0, name: '环港', seed: 20261227 })
  const g = state.playerStation = createPlayerStationGame()
  state.modeChosen = true
  state.onboarding.step = 99
  state.exploredGalaxies = [...ctx.galaxies.keys()]
  g.active = g.discovered = g.station.built = g.development.expanded = true
  if (outer) g.development.outer = true
  g.station.cells = (['power','life-support','service','research','training','manufacturing','refinery','power'] as const)
    .map((kind, cellIndex) => ({ kind, cellIndex, enabled: true }))
  g.development.levels = { 0: 3, 1: 3 }
  if (outer) g.development.levels[3] = 2
  for (const p of [...ALL_STATION_RESEARCH, ...EXPERIMENT_RESEARCH.filter(x =>
    ['station-atlas','station-calibrate','station-link','station-tutor'].includes(x.id))]) {
    const done = { completed: true, progressMs: p.durationMs }
    if (p.id === g.research.projectId) Object.assign(g.research, done)
    else g.research.archives[p.id] = done
  }
  g.history.refiningPeak = g.history.manufacturingPeak = 1
  g.population.people.slice(0, 12).forEach(p => Object.assign(p, { status: 'resident', receiveMs: POPULATION_RECEIVE_MS }))
  g.training.qualifications.fill('researcher', 0, researchers)
  g.training.qualifications.fill('engineer', researchers, 12)
  g.security.sources.forEach(s => { s.cleared = true })
  g.frontier = newFrontier([true, true, true])
  g.crew.sequence = 1
  g.association = { version: 1, contacted: true, callsign: '环港', delivered: 100, escorted: true, maintenance: 5,
    partner: true, route: { durationMs: minute, capacityM3: 40 * units }, teamIds: ['crew-1'], teamNames: ['守夜'], producer: 10 }
  state.wallet.isk = 0
  state.learnedRecipes = ['bp-repairkit-civ']
  state.warehouse.items = { 'min-tritanium': 1000000, 'min-pyerite': 1000000, 'min-mexallon': 1000000 }
  return new Runtime(state, ctx)
}

function reload(rt: Runtime) {
  const state = structuredClone(rt.state)
  state.playerStation = cleanPlayerStationGame(JSON.parse(JSON.stringify(rt.g)))!
  const next = new Runtime(state, ctx)
  next.validateContext()
  expect(next.g.field).toEqual(rt.g.field)
  return next
}

function field(rt: Runtime, kind: string, args: Record<string, unknown> = { enabled: true }) {
  expect(rt.command('field', { kind, ...args })).toEqual({ ok: true })
}
function atlas(rt: Runtime, both = false) {
  field(rt, 'atlas', { period: 1 })
  expect(rt.g.research.assignment?.personIndex).toBe(0)
  expect(rt.g.research.projectId).toBe('atlas-a')
  if (both) expect(rt.command('research', { kind: 'parallel', projectId: 'atlas-b', cellIndex: lab, personIndex: 1 }).ok).toBe(true)
  return atlasRemaining(rt.g, 0, rt.factor(lab, 'research'))
}
function sign(rt: Runtime, type: 'normal' | 'large' = 'normal', self = false, trips = 2) {
  field(rt, type)
  expect(rt.command('contract', { kind: 'sign', type, self, trips }).ok).toBe(true)
}
function training(rt: Runtime) {
  const shipId = addShipToFleet(rt.state, 'sh-humpback')
  addModule(rt.state, 'mod-turret-kin-1', 1)
  expect(fitModule(rt.state, 'mod-turret-kin-1', ctx, { shipId }).ok).toBe(true)
  const occupied = new Set(rt.g.crew.teams.flatMap(team => team.members))
  const availableEngineers = rt.crewHost.residents().filter(index => rt.g.training.qualifications[index] === 'engineer' && !occupied.has(index))
  const members = (availableEngineers.length >= 3 ? availableEngineers : rt.crewHost.residents().filter(index => !occupied.has(index))).slice(0, 3)
  expect(rt.command('crew', { kind: 'create', shipId, tier: 3, members }).ok).toBe(true)
  const team = rt.g.crew.teams.at(-1)!
  const exam = stationCrewNextEventMs(rt.g.crew, rt.crewHost)
  expect(team.activity).toBe('qualifying')
  expect(rt.g.field?.posts.some(p => p.kind === 'tutor')).toBeFalsy()
  rt.advance(exam)
  expect(rt.command('crew', { kind: 'plan', teamId: team.id, course: 'fire-control' }).ok).toBe(true)
  return team
}
const seat = { cellIndex: 4, slot: 0, enabled: true }

describe('星图复核', () => {
  it('只接触协会即可签约，单席无车间也能从 19/20 续完，拒绝重签、重领和自动续期', () => {
    const rt = station(1, false), { g, state } = rt
    delete g.research.archives['station-link']
    delete g.research.archives['station-calibrate']
    delete g.association
    expect(rt.command('field', { kind: 'atlas', period: 1 }).ok).toBe(false)
    g.association = { version: 1, contacted: true, callsign: '环港', delivered: 0, escorted: false, maintenance: 0, partner: false }
    g.station.cells = g.station.cells.filter(c => c.kind !== 'manufacturing' && c.kind !== 'refinery')
    const stock = structuredClone(state.warehouse), explored = [...state.exploredGalaxies]
    const ms = atlas(rt)
    const before = workshopSnapshot(g)
    expect(g.field!.posts).toHaveLength(0)
    expect(rt.command('field', { kind: 'atlas', period: 1 }).ok).toBe(false)
    expect(reviewComplete(rt, 0)).toBe(false)
    rt.advance(19 * ms)
    expect(g.field?.atlas?.done).toBe(19)
    expect(reviewReady(g, 'atlas-a')).toBe(true)
    expect(reviewReady(g, 'atlas-b')).toBe(false)
    const next = reload(rt)
    next.advance(ms - 1)
    expect(next.state.wallet.isk).toBe(19 * 30000)
    next.advance(1)
    expect(next.g.research.assignment).toBeUndefined()
    expect(next.state.wallet.isk).toBe(600000)
    expect(workshopChanges(before, next.g)).toMatchObject({ reviews: 20, reviewIncome: 600000, income: 0 })
    expect(workshopChanges(workshopSnapshot(next.g), reload(next).g)).toBeUndefined()
    expect(reviewComplete(next, 0)).toBe(false)
    expect(next.g.shipLocks).toEqual({})
    expect(next.state.warehouse).toEqual(stock)
    expect(next.state.exploredGalaxies).toEqual(explored)
    const done = reload(next)
    done.advance(48 * hour)
    expect(done.state.wallet.isk).toBe(600000)
    expect(done.command('field', { kind: 'atlas', period: 1 }).ok).toBe(false)
    field(done, 'atlas', { period: 2 })
    expect(done.g.field?.atlas).toMatchObject({ period: 2, done: 0 })
  })

  it('双席同时交卷、暂停和读档，不消耗实验料或突触剂', () => {
    const rt = station(), { g } = rt
    g.research.program = newProgram()
    g.research.program.doses['0'] = { left: 1, keep: 0 }
    rt.state.warehouse.items['synaptic-accelerant'] = 2
    const ms = atlas(rt, true)
    expect(scienceTiming(g.research, rt.researchHost).seats.map(x => [x.assisted, x.boosted])).toEqual([[0,false],[0,false]])
    rt.advance(ms * 9 + 1001)
    expect(g.field?.atlas?.done).toBe(18)
    field(rt, 'atlas-pause', { period: 1, enabled: true })
    const before = structuredClone(g.research)
    rt.advance(72 * hour)
    expect(g.research).toEqual(before)
    const copy = reload(rt)
    field(copy, 'atlas-pause', { period: 1, enabled: false })
    copy.advance(ms - 1001)
    expect(copy.g.field?.atlas?.done).toBe(20)
    expect(copy.g.research.parallel).toBeUndefined()
    expect(copy.g.research.assignment).toBeUndefined()
    expect(copy.state.wallet.isk).toBe(600000)
    expect(copy.state.warehouse.items['synaptic-accelerant']).toBe(2)
    expect(copy.g.research.program?.spent).toEqual({})
  })

  it('双席转单席，尾单接过另一页的精确余量', () => {
    const rt = station(), ms = atlas(rt, true)
    rt.advance(ms * 9 + 12345)
    const prior = structuredClone(atlasPage(rt.g, 1))
    expect(rt.command('research', { kind: 'parallel-release' }).ok).toBe(true)
    rt.advance(ms - 12345)
    expect(rt.g.field?.atlas?.done).toBe(19)
    expect(atlasPage(rt.g, 0)).toMatchObject(prior!)
    expect(atlasPage(rt.g, 1)?.progressMs).toBe(0)
    const next = reload(rt)
    next.advance(ms - 12345)
    expect(next.state.wallet.isk).toBe(600000)
  })

  it('缺料和暂停不跳过原项目，研究完成再自动接手，主动释放不抢回', () => {
    const rt = station(1, false), { g } = rt
    expect(rt.command('research', { kind: 'assign', projectId: 'station-battery', cellIndex: lab, personIndex: 0 }).ok).toBe(true)
    field(rt, 'atlas', { period: 1 })
    rt.advance(12 * hour)
    expect(g.research).toMatchObject({ projectId: 'station-battery', progressMs: 0 })
    expect(g.field?.atlas?.waiting).toBe(true)
    expect(rt.command('research', { kind: 'pause' }).ok).toBe(true)
    Object.assign(rt.state.warehouse.items, { 'part-coolant': 600, 'part-armor-plate': 180, 'part-circuit': 360 })
    rt.advance(12 * hour)
    expect(g.research.projectId).toBe('station-battery')
    expect(rt.command('research', { kind: 'resume' }).ok).toBe(true)
    rt.advance(6 * hour)
    expect(g.research.projectId).toBe('atlas-a')
    expect(g.field?.atlas?.waiting).toBeUndefined()
    const progress = g.research.progressMs
    expect(progress).toBeGreaterThan(0)
    expect(rt.command('research', { kind: 'release' }).ok).toBe(true)
    rt.advance(12 * hour)
    expect(g.research.progressMs).toBe(progress)
    expect(rt.state.wallet.isk).toBe(0)
  })

  it('入账溢出回滚整段进度，恢复后同一份资料只付一次', () => {
    const rt = station(1), ms = atlas(rt)
    rt.advance(ms - 1)
    rt.state.wallet.isk = Number.MAX_SAFE_INTEGER
    const before = structuredClone(rt.g)
    expect(() => rt.advance(1)).toThrow(/atlas balance/)
    expect(rt.g).toEqual(before)
    rt.state.wallet.isk = 0
    rt.advance(1)
    expect(rt.state.wallet.isk).toBe(30000)
    expect(reviewComplete(rt, 0)).toBe(false)
  })
})

describe('现场服务', () => {
  it.each(['normal','large'] as const)('仅按 %s 基础工费加一成，自制加价独立，返航与回站结算一致', type => {
    const rt = station(), { g } = rt
    sign(rt, type, true)
    rt.advance(minute - 1)
    expect(g.field?.posts).toHaveLength(0)
    rt.advance(1)
    const batch = g.contract!.batches[0]
    expect(batch.kit).toBeDefined()
    expect(g.field?.posts).toHaveLength(2)
    const ms = fieldNext(rt)
    expect(ms).toBe(Math.ceil((type === 'normal' ? 45 : 90) * minute / 1.1))
    rt.advance(ms - 1)
    expect(batch.reports).toBeUndefined()
    const copy = reload(rt), before = workshopSnapshot(copy.g)
    copy.advance(1)
    const b = copy.g.contract!.batches[0]
    expect(b.reports).toBe(2)
    expect(copy.state.wallet.isk).toBe(0)
    expect(copy.g.field?.posts).toHaveLength(0)
    const extra = type === 'normal' ? 3000 : 9000, base = type === 'normal' ? 30000 : 90000
    expect(contractFee(type, b)).toBe(base + 30000)
    expect(contractPayment(type, b, 2)).toBe((base + 30000 + extra) * 2)
    copy.advance(72 * hour)
    expect(copy.g.field?.fees).toBe(extra * 2)
    expect(copy.state.wallet.isk).toBe((base + 30000 + extra) * 2)
    expect(workshopChanges(before, copy.g)?.income).toBe(copy.state.wallet.isk)
    expect(workshopChanges(before, copy.g)?.fees).toBe(extra * 2)
    const done = reload(copy)
    done.advance(72 * hour)
    expect(done.state.wallet.isk).toBe(copy.state.wallet.isk)
  })

  it('提前发货只算已完成报告，未完不等报告，不能在返程补签', () => {
    const rt = station(1)
    sign(rt)
    rt.advance(minute)
    rt.advance(fieldNext(rt) + 1)
    expect(completeContract(rt, 'c1inspect', 2)).toBe(true)
    expect(completeContract(rt, 'c1assemble', 2)).toBe(true)
    rt.advance(minute)
    const b = rt.g.contract!.batches[0]
    expect(b.reports).toBe(1)
    expect(b.calibration).toBeUndefined()
    expect(fieldNext(rt)).toBe(Infinity)
    expect(rt.state.wallet.isk).toBe(0)
    const next = reload(rt)
    next.advance(minute)
    expect(next.state.wallet.isk).toBe(63000)
    expect(next.g.field?.fees).toBe(3000)
  })

  it('派驻不叠研究室，先到先做，断电和暂停留工，分段推进一致', () => {
    const rt = station(6, false, 4)
    rt.g.station.cells.push({ kind: 'research', cellIndex: 8, enabled: true })
    sign(rt, 'normal', false, 4)
    rt.advance(4 * minute)
    expect(rt.g.field?.posts.map(p => p.kind === 'contract' && p.batch)).toEqual([0,0])
    const prior = structuredClone(rt.g.contract!.batches)
    for (const c of rt.g.station.cells) if (c.kind === 'research') c.enabled = false
    rt.advance(hour)
    expect(rt.g.field?.posts).toEqual([])
    expect(rt.g.contract!.batches).toEqual(prior)
    for (const c of rt.g.station.cells) if (c.kind === 'research') c.enabled = true
    expect(rt.command('contract', { kind: 'pause' }).ok).toBe(true)
    rt.advance(hour)
    expect(rt.g.contract!.batches).toEqual(prior)
    expect(rt.command('contract', { kind: 'resume' }).ok).toBe(true)
    const copy = reload(rt)
    rt.advance(72 * hour)
    for (let i = 0; i < 72; i++) copy.advance(hour)
    expect(copy.g.field).toEqual(rt.g.field)
    expect(copy.g.contract).toEqual(rt.g.contract)
    expect(copy.state.wallet).toEqual(rt.state.wallet)
    expect(contractSchedule(copy.g.contract!, copy.g.association!.route!).finished).toBe(true)
  })

  it('只加速在训模拟，换班读档精确，实战与资格考核不冒领', () => {
    const rt = station(1)
    field(rt, 'tutor', seat)
    const team = training(rt)
    const before = workshopSnapshot(rt.g)
    expect(rt.g.field?.posts).toMatchObject([{ kind: 'tutor', teamId: team.id, personIndex: 0 }])
    expect(rt.crewView().teams[0].remainingMs).toBe(9 * minute)
    expect(rt.crewView().teams[0].milestones[0].remainingMs).toBe(108 * minute)
    rt.advance(1234)
    const copy = reload(rt)
    copy.advance(9 * minute - 1235)
    expect(copy.g.crew.teams[0].growth).toBe(0)
    copy.advance(1)
    expect(copy.g.crew.teams[0].growth).toBe(1)
    expect(copy.g.field!.savedMs).toBe(minute)
    expect(workshopChanges(before, copy.g)).toMatchObject({ savedMs: minute, income: 0 })
    expect(copy.g.crew.teams[0].career?.sorties ?? 0).toBe(0)
    field(copy, 'tutor', { ...seat, enabled: false })
    expect(copy.g.field?.posts).toHaveLength(0)
    expect(copy.crewView().teams[0].remainingMs).toBe(10 * minute)
    expect(awardCrewExperience(copy.g.crew, team.id, 1, 'mission')).toBe(false)
  })

  it('研究主席、设备、带教按授权互斥，优先带教可切换', () => {
    const rt = station(1)
    field(rt, 'tutor', seat)
    training(rt)
    sign(rt)
    rt.advance(minute)
    expect(rt.g.field!.posts[0].kind).toBe('contract')
    field(rt, 'training-first')
    expect(rt.g.field!.posts[0].kind).toBe('tutor')
    expect(rt.personFree(0, 'research')).toBe(false)
    atlas(rt)
    expect(rt.g.field!.posts).toHaveLength(0)
    expect(fieldPlan(rt).block).toBe('person')
    expect(rt.command('research', { kind: 'release' }).ok).toBe(true)
    expect(rt.g.field!.posts[0].kind).toBe('tutor')
  })

  it('只用产线启动后的余电，两个同级研究室仍受全站上限限制', () => {
    const rt = station(5, false, 6), { g } = rt
    delete g.development.levels[0]
    g.station.cells[7].enabled = false
    for (const cellIndex of [8,9,10]) g.station.cells.push({ cellIndex, kind: 'research', enabled: true })
    sign(rt)
    rt.advance(minute)
    expect(fieldPlan(rt)).toMatchObject({ block: 'power', capacity: 2 })
    expect(g.field!.posts).toHaveLength(1)
    expect(rt.view().power).toMatchObject({ supply: 26, demand: 26 })
    expect(g.workshop!.lanes[0].seat).toBeDefined()
    g.station.cells[7].enabled = true
    rt.advance(0)
    expect(g.field!.posts).toHaveLength(2)
    expect(new Set(g.field!.posts.map(p => p.personIndex)).size).toBe(2)
    const big = station(5, true, 6)
    sign(big)
    big.advance(minute)
    expect(big.g.field!.posts).toHaveLength(4)
  })

  it('第 37 至 40 格全程带教耗时 18 小时，资格、轮训和普通成长奖励沿用原结算', () => {
    const rt = station(1)
    field(rt, 'tutor', seat)
    const team = training(rt)
    rt.advance(44 * hour * 0.9)
    expect(team.growth).toBe(36)
    rt.advance(18 * hour - 1)
    expect(team.growth).toBe(39)
    rt.advance(1)
    expect(team).toMatchObject({ growth: 40, progressMs: 0, earnedPoints: 10 })
    expect(rt.g.field!.savedMs).toBe(64 * hour * 0.1)
  })

  it('带教跟随席位，原队转入服役只按实际时长计入成长', () => {
    const rt = station(1)
    field(rt, 'tutor', seat)
    const first = training(rt)
    rt.advance(90 * 1000)
    expect(first.progressMs).toBe(100000)
    expect(rt.command('crew', { kind: 'idle', teamId: first.id }).ok).toBe(true)
    expect(markCrewDuty(rt.g.crew, first.id, 'mission')).toBe(true)
    expect(awardCrewExperience(rt.g.crew, first.id, 1, 'mission')).toBe(true)
    expect(first.progressMs).toBe(160000)
    expect(markCrewDuty(rt.g.crew, first.id, 'idle')).toBe(true)
    const second = training(rt)
    expect(rt.g.field?.posts).toMatchObject([{ kind: 'tutor', teamId: second.id }])
    rt.advance(9 * minute)
    expect(second.growth).toBe(1)
    expect(first.progressMs).toBe(160000)
    expect(rt.g.field!.savedMs).toBe(70000)
  })

  it('拒绝无科技、越权席位、重复岗位、捏造工时和缺失的业务账', () => {
    const rt = station()
    expect(rt.command('field', { kind: 'tutor', ...seat, slot: 1 }).ok).toBe(false)
    expect(rt.command('field', { kind: 'atlas', period: 1, done: 20 }).ok).toBe(false)
    delete rt.g.research.archives['station-link']
    expect(rt.command('field', { kind: 'large', enabled: true }).ok).toBe(false)
    sign(rt)
    rt.advance(minute + 101)
    const broken = (change: (g: Runtime['g']) => void) => {
      const copy = structuredClone(rt.g)
      change(copy)
      expect(() => cleanPlayerStationGame(copy)).toThrow()
    }
    broken(g => { g.field!.posts[1].personIndex = 0 })
    broken(g => { g.field!.posts[1] = { ...g.field!.posts[0], personIndex: 1 } })
    broken(g => { g.contract!.batches[0].reports = 1 })
    broken(g => { g.contract!.batches[0].calibration![0].progressMs = 45 * minute })
    broken(g => { g.field!.fees = 3000 })
    broken(g => { delete g.field })
    atlas(rt)
    rt.advance(100)
    broken(g => { g.field!.atlas!.done = 19 })
    broken(g => { g.field!.atlas!.period = 2 })
    broken(g => { delete g.field!.atlas })
    broken(g => { g.field!.posts[0].personIndex = 0 })
  })

  it('正式存档往返保留两类服务进度，旧站不追发报酬', () => {
    const rt = station()
    sign(rt)
    atlas(rt)
    rt.advance(123456)
    const restored = loadSaveFile(serializeSaveFile(rt.state, 0)).state
    expect(restored.playerStation?.field).toEqual(rt.g.field)
    expect(restored.playerStation?.contract).toEqual(rt.g.contract)
    expect(restored.playerStation?.research).toEqual(rt.g.research)
    const old = station().g
    delete old.scienceVersion
    for (const x of EXPERIMENT_RESEARCH) delete old.research.archives[x.id]
    expect(cleanPlayerStationGame(old)?.field).toBeUndefined()
  })

  it('现场面板按状态展示授权、进度和实收，中文与参数齐全', async () => {
    const path = '../../../apps/desktop/src/renderer/src/features/stations/StationField.tsx'
    const { StationField } = await import(/* @vite-ignore */ path)
    const runtime = station(4)
    const text = (key: string, params: Record<string, number | string> = {}) => {
      const id = PLAYER_STATION_TEXT_IDS[key] ?? key
      return l10nEntryText(L10N[id], 'zh').replace(/\{(p\d+)\}/g, (_, k) => String(params[k]))
    }
    const props = { runtime, text, onCommand: () => {}, onResearch: () => {} }
    const panel = () => {
      const html = renderToStaticMarkup(createElement(StationField as ComponentType<typeof props>, props))
      expect(html).not.toMatch(/undefined|NaN|Infinity|\{p\d+\}|ui\.fieldService\./)
      return html
    }
    expect(panel()).toContain(text('ui.fieldService.006', { p1: 1 }))
    field(runtime, 'tutor', seat)
    training(runtime)
    sign(runtime)
    const ms = atlas(runtime, true)
    runtime.advance(minute + 1)
    expect(panel()).toContain('aria-label')
    field(runtime, 'atlas-pause', { period: 1, enabled: true })
    expect(panel()).toContain(text('ui.fieldService.009'))
    field(runtime, 'atlas-pause', { period: 1, enabled: false })
    runtime.advance(10 * ms)
    expect(panel()).toContain(text('ui.fieldService.006', { p1: 2 }))
  })
})
