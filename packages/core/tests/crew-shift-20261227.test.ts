import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildSimContext } from '@whale/data'
import { L10N, l10nEntryText } from '../../data/src/l10n/table'
import { PLAYER_STATION_TEXT_IDS } from '../../data/src/playerStationText'
import { COMMAND_SKILLS, COMBAT_MAX_SHIPS } from '../src/combat/command/rules'
import { addModule, fitModule } from '../src/equipment'
import { addShipToFleet } from '../src/fleetBook'
import { workRemaining } from '../src/playerStation/adjacency'
import { cleanStationCrew, CREW_QUALIFICATION_MS, crewTrainingMs } from '../src/playerStation/crew'
import { trainingDutySelection } from '../src/playerStation/crewDuty'
import { crewSeatEstimates } from '../src/playerStation/crewSeatEstimate'
import { PlayerStationGameRuntime } from '../src/playerStation/gameRuntime'
import { cleanPlayerStationGame, createPlayerStationGame } from '../src/playerStation/gameSave'
import { POPULATION_RECEIVE_MS } from '../src/playerStation/population'
import { ALL_STATION_RESEARCH } from '../src/playerStation/research'
import { loadSaveFile, serializeSaveFile } from '../src/save'
import { createInitialState } from '../src/state'

function text(id: string, params: Record<string, string | number> = {}) {
  const entry = L10N[PLAYER_STATION_TEXT_IDS[id] ?? id]
  if (!entry) throw Error(id)
  return l10nEntryText(entry, 'zh').replace(/\{(p\d+)\}/g, (_, key) => {
    if (!(key in params)) throw Error(id + ' ' + key)
    return String(params[key])
  })
}
vi.mock('../../../apps/desktop/src/renderer/src/i18n/locale', () => ({ tr: text, isEn: () => false }))
const ui = '../../../apps/desktop/src/renderer/src/features/stations/'
const { confirmDuty, dutyChanges } = await import(/* @vite-ignore */ ui + 'PlayerStationGameCrewDuty.ts')
afterEach(() => vi.unstubAllGlobals())

const ctx = buildSimContext(), minute = 60_000
function fixture(seats = 1) {
  const state = createInitialState({ nowWallMs: 0, seed: 20261227 })
  state.exploredGalaxies = [...ctx.galaxies.keys()]
  state.standingsEarned = { dsi: 100 }
  for (const skill of COMMAND_SKILLS) state.skills.trained[skill.id] = 5
  const g = state.playerStation = createPlayerStationGame()
  g.discovered = g.active = g.station.built = true
  g.station.cells = (['power', 'life-support', 'service'] as const).map((kind, cellIndex) => ({ cellIndex, kind, enabled: true }))
  for (let i = 0; i < seats; i++) g.station.cells.push({ cellIndex: 3 + i, kind: 'training', enabled: true })
  for (const p of ALL_STATION_RESEARCH) {
    if (['station-training', 'station-warning', 'station-simulation', 'station-observation', 'station-joint'].includes(p.id))
      g.research.archives[p.id] = { progressMs: p.durationMs, completed: true }
  }
  return new PlayerStationGameRuntime(state, ctx)
}

function recruit(rt: PlayerStationGameRuntime, tier = 1) {
  const shipId = addShipToFleet(rt.state, tier === 3 ? 'sh-humpback' : tier === 2 ? 'sh-hammerhead' : 'sh-falconet')
  addModule(rt.state, 'mod-turret-kin-1')
  expect(fitModule(rt.state, 'mod-turret-kin-1', ctx, { shipId }).ok).toBe(true)
  const count = rt.g.crew.teams.reduce((n, t) => n + t.members.length, 0)
  for (let i = count; i < count + tier; i++) rt.g.population.people[i] = { status: 'resident', receiveMs: POPULATION_RECEIVE_MS }
  expect(rt.command('crew', { kind: 'create', shipId, tier }).ok).toBe(true)
  return rt.g.crew.teams.at(-1)!
}

function reload(rt: PlayerStationGameRuntime) {
  const state = loadSaveFile(serializeSaveFile(rt.state, 0)).state
  expect(state.playerStation).toEqual(rt.g)
  const back = new PlayerStationGameRuntime(state, ctx)
  back.validateContext()
  return back
}

function longCourse() {
  const rt = fixture(), first = recruit(rt, 3)
  rt.advance(CREW_QUALIFICATION_MS)
  expect(rt.command('crew', { kind: 'plan', teamId: first.id, course: 'fire-control', target: 48 }).ok).toBe(true)
  rt.advance(3 * minute)
  recruit(rt)
  recruit(rt)
  return rt
}

function training() {
  const rt = fixture(2)
  const teams = Array.from({ length: 5 }, () => recruit(rt))
  rt.advance(CREW_QUALIFICATION_MS * 3)
  const teamIds = teams.map(t => t.id)
  expect(rt.command('crew', { kind: 'batch', teamIds, course: 'fire-control', target: 12, rotate: true }).ok).toBe(true)
  rt.advance(3 * minute)
  expect(rt.command('crew', { kind: 'pause', teamId: teams[3].id }).ok).toBe(true)
  return rt
}

describe('培训席资格考核与守备排班', () => {
  it('单席长课只在第四格让位，两队依次考核后自动续训，九小时一次推进与跨读档相同', () => {
    const rt = longCourse(), [a,b,c] = rt.g.crew.teams
    const toBoundary = crewTrainingMs(0, 4) - a.progressMs
    const estimates = crewSeatEstimates(rt.crewView(), rt.crewHost)
    const exam = workRemaining({ progressMs: 0 }, CREW_QUALIFICATION_MS, rt.crewHost.factor?.(a.seat!.cellIndex, 'qualification'))
    expect([...estimates]).toEqual([[b.id, toBoundary], [c.id, toBoundary + exam]])
    rt.advance(toBoundary - 1)
    expect(a).toMatchObject({ activity: 'training', growth: 3 })
    expect(b.qualificationMs).toBe(0)
    rt.advance(1)
    expect(a).toMatchObject({ activity: 'idle', growth: 4, progressMs: 0, planned: true, paused: false, career: { target: 48 } })
    expect(rt.g.shipLocks[a.shipId!]).toBeUndefined()
    expect(b.seat).toBeDefined()
    expect(c.seat).toBeUndefined()
    rt.advance(exam + 1)
    expect(b.activity).toBe('idle')
    expect(c.qualificationMs).toBe(1)
    const back = reload(rt)
    back.advance(exam - 1)
    expect(back.g.crew.teams[0]).toMatchObject({ activity: 'training', course: 'fire-control', growth: 4, progressMs: 0 })
    expect(back.g.shipLocks[a.shipId!]).toBe('training')
    back.advance(540 * minute - toBoundary - 2 * exam)
    const once = longCourse()
    once.advance(540 * minute)
    expect(once.g.crew).toEqual(back.g.crew)
    expect(once.g.crew.teams.map(t => t.activity)).toEqual(['training', 'idle', 'idle'])
    expect(once.g.crew.teams[0].growth).toBeGreaterThan(4)
  })

  it('长课让位后仍先于更早建队的候训者，读档保序，不能伪造让位时刻', async () => {
    const rt = fixture(), earlier = recruit(rt), active = recruit(rt)
    rt.advance(2 * CREW_QUALIFICATION_MS)
    for (const t of [active, earlier])
      expect(rt.command('crew', { kind: 'plan', teamId: t.id, course: 'fire-control', target: 12 }).ok).toBe(true)
    const exam = recruit(rt)
    const before = crewSeatEstimates(rt.crewView(), rt.crewHost)
    rt.advance(crewTrainingMs(0, 4))
    expect(exam.seat).toBeDefined()
    expect(active.career?.yieldedAtMs).toBe(rt.g.crew.clockMs)
    const restored = reload(rt)
    const view = restored.crewView()
    expect(view.teams.map(t => t.queuePosition)).toEqual([2, 1, 0])
    expect(before.get(earlier.id)).toBe(crewTrainingMs(0, 4) + crewSeatEstimates(view, restored.crewHost).get(earlier.id)!)
    const { PlayerStationGameCrew } = await import(/* @vite-ignore */ ui + 'PlayerStationGameCrew.tsx')
    const html = renderToStaticMarkup(createElement(PlayerStationGameCrew, { runtime: restored, onCommand: vi.fn(), text }))
    expect(html).toContain(text('ui.stationCrewShift.002'))
    expect(html).not.toContain('ui.stationCrewShift')
    const invalid = structuredClone(restored.g.crew)
    invalid.teams[1].career!.yieldedAtMs = invalid.clockMs + 1
    expect(() => cleanStationCrew(invalid, restored.crewHost)).toThrow()
    restored.advance(view.teams[2].qualificationRemainingMs)
    expect(restored.g.crew.teams.map(t => t.activity)).toEqual(['idle', 'training', 'idle'])
    expect(restored.g.crew.teams[1].career?.yieldedAtMs).toBeUndefined()
    restored.advance(crewTrainingMs(4, 12))
    expect(restored.g.crew.teams[0].activity).toBe('training')
  })

  it('两席同时跨格只让出所需席位，手动暂停的资格队不抢位', () => {
    const rt = fixture(2), a = recruit(rt), b = recruit(rt)
    rt.advance(CREW_QUALIFICATION_MS)
    expect(rt.command('crew', { kind: 'batch', teamIds: [a.id, b.id], course: 'fire-control' }).ok).toBe(true)
    const paused = recruit(rt)
    expect(rt.command('crew', { kind: 'pause', teamId: paused.id }).ok).toBe(true)
    const waiting = recruit(rt)
    rt.advance(crewTrainingMs(0, 4))
    expect(paused.seat).toBeUndefined()
    expect(waiting.seat).toBeDefined()
    expect([a,b].filter(t => t.activity === 'training')).toHaveLength(1)
    expect([a,b].filter(t => t.career?.yieldedAtMs)).toHaveLength(1)
    reload(rt)
  })

  it('旧档不代开轮换，暂停的长课不被抢占，恢复后在下一处四格边界让席', () => {
    const rt = longCourse(), [active,b,c] = rt.g.crew.teams
    expect(rt.command('crew', { kind: 'pause', teamId: active.id }).ok).toBe(true)
    const legacy = structuredClone(rt.g)
    delete legacy.recoveryVersion
    const loaded = cleanPlayerStationGame(legacy)!
    expect(loaded.crew).toEqual(rt.g.crew)
    rt.state.playerStation = loaded
    const back = new PlayerStationGameRuntime(rt.state, ctx)
    back.advance(60 * minute)
    expect(back.g.crew.teams[0]).toMatchObject({ activity: 'training', paused: true, progressMs: 3 * minute })
    expect(back.g.crew.teams.slice(1)).toEqual([b,c])
    expect(back.command('crew', { kind: 'resume', teamId: active.id }).ok).toBe(true)
    back.advance(crewTrainingMs(0, 4) - 3 * minute)
    expect(back.g.crew.teams[0].career?.rotate).toBeUndefined()
    expect(back.g.crew.teams[1].seat).toBeDefined()
    expect(back.command('crew', { kind: 'idle', teamId: active.id }).ok).toBe(true)
    expect(back.g.crew.teams[0].career?.yieldedAtMs).toBeUndefined()
    back.advance(2 * CREW_QUALIFICATION_MS)
    expect(back.g.crew.teams[0]).toMatchObject({ activity: 'idle', planned: false, growth: 4 })
  })

  it('轮换长课的既有队尾顺序不被资格考核重置', () => {
    const rt = fixture(), first = recruit(rt), second = recruit(rt)
    rt.advance(2 * CREW_QUALIFICATION_MS)
    expect(rt.command('crew', { kind: 'batch', teamIds: [first.id, second.id], course: 'fire-control', rotate: true }).ok).toBe(true)
    const exam = recruit(rt)
    rt.advance(crewTrainingMs(0, 4))
    expect(exam.seat).toBeDefined()
    expect(first.career?.lastTurnMs).toBe(rt.g.crew.clockMs)
    expect(first.career?.yieldedAtMs).toBeUndefined()
    const back = reload(rt)
    back.advance(back.crewView().teams[2].qualificationRemainingMs)
    expect(back.g.crew.teams[1].activity).toBe('training')
    back.advance(crewTrainingMs(0, 4))
    expect(back.g.crew.teams[0]).toMatchObject({ activity: 'training', growth: 4, career: { rotate: true } })
  })

  it('一批选入在训与候训，排除另一编队、停课与不可用船。取消无副作用，解除后恢复原课', async () => {
    const rt = training(), { teams } = rt.g.crew, [a,b,c,d,e] = teams
    const host = rt.securityDutyHost()
    const available = new Set(teams.filter(t => host.team(t.id)?.available).map(t => t.id))
    const before = structuredClone(rt.g)
    const { PlayerStationGameSecurity } = await import(/* @vite-ignore */ ui + 'PlayerStationGameSecurity.tsx')
    const html = renderToStaticMarkup(createElement(PlayerStationGameSecurity, { runtime: rt, text, onCommand: vi.fn(), section: 'fleet' }))
    expect(html).toContain(text('ui.stationCrewShift.003', { p1: 4, p2: 4 }))
    expect(html).not.toMatch(/ui\.stationCrewShift|undefined|NaN/)
    available.delete(e.id)
    expect(trainingDutySelection(teams, available, [c.id], [b.id]).teamIds).toEqual([c.id, a.id])
    const { teamIds } = trainingDutySelection(teams, available, [], [])
    expect(teamIds).toEqual([a.id, b.id, c.id])
    teamIds.push(d.id)
    const changes = dutyChanges(teams, teamIds, text)
    expect(changes).toEqual([text('ui.stationCrewShift.005', { p1: a.name + ' / ' + b.name }),
      text('ui.stationCrewShift.006', { p1: c.name }), text('ui.stationCrewShift.007', { p1: d.name })])
    const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true)
    vi.stubGlobal('window', { confirm })
    expect(confirmDuty(teams, teamIds, true, text)).toBeUndefined()
    for (const line of changes) expect(confirm.mock.calls[0][0]).toContain(line)
    const trainingShipIds = confirmDuty(teams, teamIds, true, text)
    expect(trainingShipIds).toEqual([a.shipId, b.shipId])
    expect(rt.g).toEqual(before)
    expect(rt.command('security', { kind: 'guard', teamIds, trainingShipIds }).ok).toBe(true)
    expect(teams.map(t => t.activity)).toEqual(['guard','guard','guard','guard','training'])
    const restored = reload(rt)
    expect(restored.command('security', { kind: 'unguard' }).ok).toBe(true)
    const returned = restored.g.crew.teams
    expect(returned[0]).toMatchObject({ activity: 'training', progressMs: 3 * minute, career: { rotate: true, target: 12 } })
    expect(returned[1]).toMatchObject({ activity: 'idle', progressMs: 3 * minute, planned: true })
    expect(returned[3]).toMatchObject({ activity: 'idle', paused: true, planned: true })
  })

  it('超过船数上限会显示实际选入量，声望不足或授权已经失效不释放任何培训锁', () => {
    const rt = training(), { teams } = rt.g.crew
    const many = Array.from({ length: COMBAT_MAX_SHIPS + 2 }, (_, i) => ({ ...teams[2], id: 't' + i }))
    expect(trainingDutySelection(many, new Set(many.map(t => t.id)), [], [])).toMatchObject({
      added: COMBAT_MAX_SHIPS, candidates: many.length,
    })
    const teamIds = teams.slice(0, 3).map(t => t.id), trainingShipIds = teams.slice(0, 2).map(t => t.shipId!)
    const action = { kind: 'guard', teamIds, trainingShipIds }
    const before = structuredClone(rt.g)
    rt.state.standingsEarned = {}
    expect(rt.command('security', action)).toMatchObject({ ok: false, reason: 'command-standing' })
    expect(rt.g).toEqual(before)
    rt.state.standingsEarned = { dsi: 100 }
    rt.advance(crewTrainingMs(0, 4) - 3 * minute)
    const rotated = structuredClone(rt.g)
    expect(rt.command('security', action).ok).toBe(false)
    expect(rt.g).toEqual(rotated)
  })
})
