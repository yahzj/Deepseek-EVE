import * as stationCrewNames from '../../../apps/desktop/src/renderer/src/features/stations/stationCrewNames'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import * as crewActions from '../src/playerStation/crew'
import * as estimates from '../src/playerStation/crewSeatEstimate'
import { describe, expect, it } from 'vitest'
import { buildSimContext } from '@whale/data'
import { createInitialState } from '../src/state'
import { advanceGame } from '../src/engine'
import { commandBudgetOf } from '../src/combat/command/rules'
import { retreatBattle } from '../src/expedition/retreat'
import { startExpeditionArrived } from './helpers/command-arrived'
import { injectCommandFleetAllShipsFixture } from '../../../tools/command-fleet-all-ships-fixture'
import { stationStaffing } from '../src/playerStation/residentJobs'
import { addShipToFleet } from '../src/fleetBook'
import { addModule, fitModule } from '../src/equipment'
import { createPlayerStationGame } from '../src/playerStation/gameSave'
import { PlayerStationGameRuntime } from '../src/playerStation/gameRuntime'
import { ALL_STATION_RESEARCH } from '../src/playerStation/research'
import { loadSaveFile, serializeSaveFile } from '../src/save'
import {
  advanceStationCrew, applyCrewReport, awardCrewExperience, awardPlayerCrewExperience, cleanStationCrew, createStationCrew,
  crewBusyPeople, crewCombatProfile, crewEventCandidates, crewForShip, crewTeamBonuses, crewTickMs, crewTrainingMs,
  markCrewDuty, pointCost, recordCrewBattle, stationCrewCommand, stationCrewNextEventMs, stationCrewSeats, stationCrewView,
  CREW_QUALIFICATION_MS, CREW_TICK_MS, type CrewSeat, type CrewTeam, type CrewTier, type StationCrewAction,
  type StationCrewHost,
} from '../src/playerStation/crew'
import { CREW_CHOICE_EVENTS, CREW_COURSES, CREW_EVENTS, CREW_SKILLS, CREW_TRAITS, type CrewCourse } from '../src/playerStation/crewContent'
import { CREW_BATTLE_SKILLS, recordCrewBattleEvents } from '../src/playerStation/crewBattleEvents'
import { STATION_MAX_PEOPLE } from '../src/playerStation/stationLimits'

const minute = 60_000
function world(count = 4, people = STATION_MAX_PEOPLE) {
  const state = createStationCrew()
  const residents = Array.from({ length: people }, (_, i) => i)
  const seats: CrewSeat[] = Array.from({ length: count }, (_, i) => ({ cellIndex: 5 + Math.floor(i / 2), slot: i % 2, online: true }))
  const locked = new Set<string>(), away = new Set<string>(), workers = new Set<number>()
  const rates = new Map<number, number>()
  const config = { flagship: '', professional: true, tags: Object.keys(CREW_COURSES) }
  const host: StationCrewHost = {
    residents: () => residents, personAvailable: i => !workers.has(i),
    ship: id => ({ tier: 1, trainingTags: config.tags, home: !away.has(id), flagship: config.flagship === id,
      available: config.flagship !== id && !locked.has(id) && !away.has(id), crewAvailable: !locked.has(id) && !away.has(id) }),
    claimShip: id => { if (locked.has(id)) return false; locked.add(id); return true },
    releaseShip: id => { locked.delete(id) }, ready: () => true, trainingReady: () => true,
    seats: () => seats, teamAvailable: () => true, professional: () => config.professional,
    factor: (cell, work) => { if (work !== 'qualification') throw Error(work); return rates.get(cell) ?? 1 },
  }
  const command = (action: StationCrewAction) => stationCrewCommand(state, host, action)
  const create = (tier: CrewTier = 1) => {
    const created = command({ kind: 'create', shipId: 's' + state.sequence, tier })
    if (!created.ok) throw Error(created.reason)
    return state.teams[state.teams.length - 1]
  }
  const plan = (team: CrewTeam, course: CrewCourse) => command({ kind: 'plan', teamId: team.id, course })
  const roundtrip = () => cleanStationCrew(JSON.parse(JSON.stringify(state)), host)
  const advance = (minutes: number) => advanceStationCrew(state, host, minutes * minute)
  return { state, host, config, workers, rates, locked, away, seats, command, create, plan, roundtrip, advance }
}

describe('舰员队务与席位', () => {
  it('正式空间站舰船等级限制组队人数，T1 舰船不能带出三级编制', () => {
    const w = world(1, 3)
    w.host.strictShipTier = true
    expect(w.command({ kind: 'create', shipId: 's0', tier: 3 })).toEqual({ ok: false, reason: 'ship' })
    expect(w.command({ kind: 'create', shipId: 's0', tier: 1 })).toMatchObject({ ok: true })
    expect(w.state.teams[0].members).toHaveLength(1)
  })
  it('队务页按页勾选 60 队、跨页反选、按成员或编队过滤，出勤变化使旧选择失效', async () => {
    const dutyPath = '../../../apps/desktop/src/renderer/src/features/stations/PlayerStationGameCrewDuty.ts'
    const duty = await import(/* @vite-ignore */ dutyPath)
    const w = world(4, 180)
    const g = createPlayerStationGame()
    g.crew = w.state
    const ships = Array.from({ length: 60 }, (_, i) => ({ id: 's' + i, name: 'vessel-' + i }))
    const runtime = { g, state: { shipId: w.config.flagship }, crewHost: w.host, crewView: () => stationCrewView(w.state, w.host),
      securityDutyHost: () => ({ team: (id: string) => ({ available: w.host.teamAvailable(id) }) }),
      shipsView: () => ships.map(ship => ({ ...ship, ...w.host.ship(ship.id) })) }
    // 用实际 JSX 事件处理器驱动页码、勾选和提交。每个列表实例的钩子独立，命令交给正式队务。
    const file = new URL('../../../apps/desktop/src/renderer/src/features/stations/PlayerStationGameCrew.tsx', import.meta.url)
    const code = ts.transpileModule(readFileSync(file, 'utf8'), { fileName: 'PlayerStationGameCrew.tsx', compilerOptions: {
      target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS,
    } }).outputText
    type Props = Record<string, any>
    const slots = new Map<string, unknown>()
    let component = '', cursor = 0
    function useState(initial: unknown) {
      const key = component + cursor++
      if (!slots.has(key)) slots.set(key, initial)
      return [slots.get(key), (value: unknown) => slots.set(key, typeof value === 'function' ? value(slots.get(key)) : value)]
    }
    function jsx(type: string | ((props: Props) => unknown), props: Props, key = '') {
      if (typeof type !== 'function') return { type, props }
      const parent = component, outer = cursor
      component += '/' + type.name + key; cursor = 0
      const child = type(props)
      component = parent; cursor = outer
      return child
    }
    const scope: Props = { exports: {}, window: { confirm: () => true }, require: (name: string) => {
      if (name === 'react') return { useState }
    if (name === 'react-dom') return { createPortal: (value: unknown) => value }
      if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx }
      if (name.endsWith('/crew')) return crewActions
      if (name.endsWith('/crewSeatEstimate')) return estimates
      if (name === './PlayerStationGameCrewDuty') return duty
      if (name.endsWith('/crewContent')) return { CREW_COURSES }
      if (name.endsWith('/roster')) return { combatRosterOf: () => ships.slice(0, 12).map(ship => ship.id) }
      if (name === './stationCrewNames') return stationCrewNames
      if (name.endsWith('/PlayerStationGameSupport')) return { stationGameLabel: (_: unknown, id: string) => id }
      return {}
    } }
    runInNewContext(code, scope)
    const all = (node: Props): Props[] => !node ? [] : Array.isArray(node) ? node.flatMap(all)
      : node.props ? [node, ...all(node.props.children)] : []
    function render() {
      cursor = 0
      const tree = scope.exports.PlayerStationGameCrew({ runtime, text: (id: string, args?: Props) =>
        [id.split('.').pop(), ...Object.values(args ?? {})].join(' '),
      onCommand: (domain: string, action: StationCrewAction) => {
        expect(domain).toBe('crew')
        expect(w.command(action)).toMatchObject({ ok: true })
      } })
      return all(tree)
    }
    const picker = (key: string) => all(render().find(node => node.props['data-crew-picker'] === key)!)
    const button = (key: string, label: string) => picker(key).find(node => node.type === 'button' && [node.props.children].flat().join('') === label)!.props
    const click = (key: string, label: string) => {
      const el = button(key, label)
      expect(el.disabled).toBeFalsy()
      el.onClick()
    }
    const boxes = () => picker('plan').filter(node => node.props.type === 'checkbox')
    const input = (label: string, value: string, index = 0) => {
      const field = render().filter(node => node.type === 'label' && node.props.children[0] === label)[index]!
      all(field).find(node => node.props.onChange)!.props.onChange({ target: { value } })
    }
    input('applyTier', '1')
    click('create', 'chooseShips 60')
    click('create', 'newTeams 60')
    w.advance(450)
    expect(boxes()).toHaveLength(10)
    click('plan', 'selectPage')
    for (let page = 2; page <= 6; page++) click('plan', 'next')
    expect(button('plan', 'next').disabled).toBe(true)
    click('plan', 'selectPage')
    boxes()[9].props.onChange({ target: { checked: false } })
    expect(button('plan', 'batchPlan 19').disabled).toBe(false)
    w.away.add('s0')
    expect(button('plan', 'batchPlan 18').disabled).toBe(true)
    expect(picker('plan').some(node => node.props.children === 'stale')).toBe(true)
    click('plan', 'clear')
    click('plan', 'selectPage')
    click('plan', 'prev')
    boxes()[0].props.onChange({ target: { checked: true } })
    click('plan', 'batchPlan 11')
    expect(w.state.teams.filter(t => t.planned).map(t => t.shipId)).toEqual(['s40', ...ships.slice(50).map(s => s.id)])
    expect(w.locked.size).toBe(4)
    input('crewList', '60')
    expect(boxes()).toHaveLength(1)
    expect(boxes()[0].props['aria-label']).toBe('selectTeam numbered 60')
    input('crewList', '')
    input('template', 'combat')
    expect(button('plan', 'pickAll 11').disabled).toBe(false)
    click('plan', 'pickAll 11')
    click('plan', 'batchPlan 11')
    expect(w.state.teams.slice(0, 12).map(team => team.planned)).toEqual([false, ...Array(11).fill(true)])
    input('template', 'all')
    input('manage', 'archive')
    click('archive', 'pickAll 59')
    expect(picker('archive').some(node => node.props.children === 'release 59')).toBe(true)
    click('archive', 'archive · 59')
    expect(w.locked.size).toBe(0)
    expect(crewBusyPeople(w.state)).toEqual([0])
    input('manage', 'restore')
    click('restore', 'pickAll 59')
    w.workers.add(3)
    expect(w.command({ kind: 'bulk', operation: 'restore', bindings: w.state.teams.filter(team => team.archived).map((team, index) => ({ teamId: team.id, shipId: 's' + index })) }))
      .toMatchObject({ ok: false })
    w.workers.clear()
    click('restore', 'restore · 59')
    expect(new Set(crewBusyPeople(w.state)).size).toBe(60)
    expect(w.state.teams.map(t => t.shipId)).toEqual(ships.map(ship => ship.id))
  })
  it('300 人源池为岗位课与普通席留人，60 队跨档批量进修、暂停和复岗均不复制人口', () => {
    const w = world(), g = createPlayerStationGame()
    g.crew = w.state
    g.training.queue = Array(119).fill('engineer')
    g.academy.active = { cellIndex: 0, personIndex: 299, course: 'researcher', progressMs: 0, paused: false }
    w.workers.add(299)
    w.host.recruitLimit = () => crewActions.crewRecruitmentLimit(g)
    expect(w.host.recruitLimit()).toBe(180)
    const ships = Array.from({ length: 60 }, (_, i) => ({ shipId: 's' + i }))
    expect(w.command({ kind: 'bulk', operation: 'create', ships, tier: 1 }).ok).toBe(true)
    const teamIds = w.state.teams.map(team => team.id)
    const bulk = (operation: crewActions.CrewTeamOperation) => w.command({ kind: 'bulk', operation, teamIds })
    const check = (count: number) => {
      const people = crewBusyPeople(w.state)
      expect(people).toHaveLength(count)
      expect(new Set(people).size).toBe(count)
      expect(people).not.toContain(299)
      expect(w.host.recruitLimit!()).toBe(180 - count)
      expect(w.roundtrip()).toEqual(w.state)
    }
    for (const count of [60, 120, 180]) {
      check(count)
      expect(bulk('pause').ok).toBe(true)
      w.advance(60)
      expect(w.state.teams.every(team => !team.qualificationMs && team.paused)).toBe(true)
      expect(bulk('resume').ok).toBe(true)
      w.advance(450)
      expect(w.state.teams.every(team => team.activity === 'idle')).toBe(true)
      if (count < 180) expect(bulk('promote').ok).toBe(true)
    }
    expect(w.command({ kind: 'create', shipId: 'overflow' })).toEqual({ ok: false, reason: 'person' })
    expect(w.command({ kind: 'batch', teamIds, course: 'formation' }).ok).toBe(true)
    w.advance(11)
    check(180)
    expect(w.locked.size).toBe(4)
    const before = structuredClone(w.state)
    w.away.add('s59')
    expect(bulk('archive').ok).toBe(false)
    expect(w.state).toEqual(before)
    expect([...w.locked]).toEqual(['s0', 's1', 's2', 's3'])
    w.away.clear()
    expect(bulk('archive').ok).toBe(true)
    expect(w.locked.size).toBe(0)
    check(0)
    const bindings = teamIds.map((teamId, i) => ({ teamId, shipId: ships[i].shipId }))
    const restore = () => w.command({ kind: 'bulk', operation: 'restore', bindings })
    g.training.queue.push('engineer')
    expect(restore()).toEqual({ ok: false, reason: 'person' })
    g.training.queue.pop()
    bindings[59].shipId = 's0'
    expect(restore()).toEqual({ ok: false, reason: 'ship' })
    check(0)
    bindings[59].shipId = 's59'
    expect(restore().ok).toBe(true)
    check(180)
    expect(w.state.teams.map(team => [team.id, team.shipId, team.growth, team.progressMs, team.rng]))
      .toEqual(before.teams.map(team => [team.id, team.shipId, team.growth, team.progressMs, team.rng]))
    expect(w.state.teams.every(team => team.activity === 'idle' && !team.planned)).toBe(true)
  })
  it('守备、两支外派与轮训不能互抢，重复选队及错误命令整批无副作用', () => {
    const w = world()
    const teams = Array.from({ length: 9 }, () => w.create(3))
    w.advance(90)
    const teamIds = teams.slice(0, 5).map(team => team.id)
    const plan = (ids: string[]) => w.command({ kind: 'batch', teamIds: ids, course: 'maneuver' })
    for (const [i, team] of teams.slice(6).entries()) {
      expect(markCrewDuty(w.state, team.id, i ? 'mission' : 'guard')).toBe(true)
      expect(plan([...teamIds, team.id]).ok).toBe(false)
      expect(w.command({ kind: 'bulk', operation: 'archive', teamIds: [teams[0].id, team.id] }).ok).toBe(false)
      expect(w.locked.size).toBe(0)
    }
    expect(plan(teamIds).ok).toBe(true)
    const before = structuredClone(w.state)
    expect(plan([teams[5].id, teams[4].id]).ok).toBe(false)
    expect(w.command({ kind: 'bulk', operation: 'archive', teamIds: [...teamIds, teamIds[0]] }).ok).toBe(false)
    expect(w.command({ kind: 'bulk', operation: 'idle', teamIds: [] }).ok).toBe(false)
    expect(w.command({ kind: 'bulk', operation: 'disband', teamIds } as unknown as StationCrewAction).ok).toBe(false)
    expect(w.state).toEqual(before)
    expect(w.locked.size).toBe(4)
    for (const id of teamIds.slice(0, 4)) {
      expect(markCrewDuty(w.state, id, 'guard')).toBe(false)
      expect(markCrewDuty(w.state, id, 'mission')).toBe(false)
    }
    expect(w.command({ kind: 'bulk', operation: 'pause', teamIds }).ok).toBe(true)
    w.advance(20)
    expect(w.state.teams.every(t => !t.growth && !t.progressMs)).toBe(true)
    expect(w.locked.size).toBe(4)
    expect(w.command({ kind: 'bulk', operation: 'resume', teamIds }).ok).toBe(true)
    w.advance(10)
    expect(w.state.teams.map(t => t.growth)).toEqual([1, 1, 1, 1, 0, 0, 0, 0, 0])
    expect(w.command({ kind: 'bulk', operation: 'idle', teamIds }).ok).toBe(true)
    expect(w.locked.size).toBe(0)
    expect(w.state.teams.slice(6).map(t => t.activity)).toEqual(['guard', 'mission', 'mission'])
  })
  it('201 位居民批量配置 60 队，含旗舰的 12 艘实船全员出击、战中读档并只结算一次', () => {
    const ctx = buildSimContext(), state = createInitialState({ nowWallMs: 0, seed: 20261223 })
    injectCommandFleetAllShipsFixture(state)
    state.exploredGalaxies = [...ctx.galaxies.keys()]
    state.standingsEarned = { dsi: 60 }; state.standings.dsi = 60
    const combat = state.preparationSquads!.combat!
    expect(new Set(combat).size).toBe(12)
    expect(combat).toContain(state.shipId)
    const aux = Array.from({ length: 48 }, () => addShipToFleet(state, 'sh-falconet'))
    for (const shipId of aux) {
      addModule(state, 'mod-turret-kin-1', 1)
      expect(fitModule(state, 'mod-turret-kin-1', ctx, { shipId }).ok).toBe(true)
    }
    const g = state.playerStation = createPlayerStationGame()
    g.active = g.discovered = g.station.built = true
    g.station.cells = (['power', 'power', 'power', 'life-support', 'life-support', 'life-support', 'life-support',
      'life-support', 'life-support', 'service', 'training', 'training', 'warning'] as const)
      .map((kind, cellIndex) => ({ cellIndex, kind, enabled: true }))
    g.development.expanded = true; g.development.outer = true
    g.development.levels = { 0: 4, 1: 4, 2: 4, 3: 4, 4: 4, 5: 4, 6: 4, 7: 4, 8: 4, 10: 2, 11: 2 }
    for (const project of ALL_STATION_RESEARCH) {
      if (!['station-expansion-1', 'station-truss', 'station-training', 'station-simulation', 'station-life-2',
        'station-habitat', 'station-power-2', 'station-grid', 'station-warning', 'station-observation', 'station-joint'].includes(project.id)) continue
      const data = { progressMs: project.durationMs, completed: true }
      if (g.research.projectId === project.id) Object.assign(g.research, data)
      else g.research.archives[project.id] = data
    }
    g.population.people.slice(0, 201).forEach((person, i) => {
      person.status = 'resident'; person.receiveMs = 120_000
      if (i < 21) g.training.qualifications[i] = i < 19 ? 'engineer' : 'researcher'
    })
    const runtime = new PlayerStationGameRuntime(state, ctx)
    const ships = [...combat, ...aux].map(shipId => ({ shipId }))
    // 岗位队列仍会占用招募额度，但已有工程和科研资格的居民也可直接入队。
    expect(runtime.command('training', { kind: 'enqueue', course: 'engineer', count: 104 }).ok).toBe(true)
    expect(runtime.crewHost.recruitLimit?.()).toBe(175)
    expect(runtime.crewHost.residents().filter(i => runtime.crewHost.personAvailable(i))).toHaveLength(200)
    expect(runtime.crewHost.residents().filter(i => runtime.crewHost.personAvailable(i))).toContain(1)
    expect(runtime.command('crew', { kind: 'bulk', operation: 'create', tier: 3, ships: ships.slice(0, 59) }))
      .toMatchObject({ ok: false, reason: 'ship' })
    expect(g.crew.teams).toHaveLength(0)
    expect(runtime.command('training', { kind: 'remove', index: 0, count: 103 }).ok).toBe(true)
    expect(runtime.command('training', { kind: 'cancel' }).ok).toBe(true)
    const tierOf = (shipId: string) => runtime.crewHost.ship(shipId)!.tier
    const createByTier = (rows: { shipId: string }[]) => {
      for (const tier of [1, 2, 3] as const) {
        const group = rows.filter(row => tierOf(row.shipId) === tier)
        if (group.length) expect(runtime.command('crew', { kind: 'bulk', operation: 'create', tier, ships: group }))
          .toMatchObject({ ok: true })
      }
    }
    createByTier(ships.slice(0, 59))
    expect(g.crew.teams).toHaveLength(59)
    expect(runtime.command('crew', { kind: 'bulk', operation: 'create', tier: tierOf(ships[0].shipId), ships: [ships[0]] }))
      .toMatchObject({ ok: false, reason: 'ship' })
    expect(g.crew.sequence).toBe(59)
    expect(runtime.command('crew', { kind: 'create', tier: tierOf(ships[59].shipId), shipId: ships[59].shipId })).toMatchObject({ ok: true })
    const memberCount = g.crew.teams.reduce((sum, team) => sum + team.members.length, 0)
    expect(stationStaffing(g.population, runtime.populationHost)).toMatchObject({
      current: { engineer: 19, researcher: 2, ordinary: 180 }, crew: memberCount,
    })
    expect(crewBusyPeople(g.crew)).toEqual(Array.from({ length: memberCount }, (_, i) => i + 21))
    expect(runtime.crewView()).toMatchObject({ seatCount: 4, seatUsed: 4 })
    expect(runtime.crewView().teams.filter(t => t.queuePosition)).toHaveLength(56)
    expect(loadSaveFile(serializeSaveFile(state, 0)).state.playerStation?.crew).toEqual(g.crew)
    runtime.advance(450 * minute)
    expect(g.crew.teams.filter(team => team.activity === 'idle')).toHaveLength(60)
    const players = g.crew.teams.filter(team => combat.includes(team.shipId!))
    expect(new Set(players.flatMap(t => t.members)).size).toBe(players.reduce((sum, team) => sum + team.members.length, 0))
    const trainee = players.find(t => t.shipId !== state.shipId && runtime.crewHost.ship(t.shipId!)?.trainingTags.includes('fire-control'))!
    const spare = g.crew.teams[59]
    const plan = { kind: 'batch', course: 'fire-control', teamIds: [trainee.id] } as const
    expect(runtime.command('crew', plan)).toMatchObject({ ok: true })
    expect(commandBudgetOf(state, ctx, combat).ok).toBe(false)
    expect(startExpeditionArrived(state, 'ano-training', ctx).ok).toBe(false)
    expect(runtime.command('security', { kind: 'guard', teamIds: [trainee.id] }).ok).toBe(false)
    expect(runtime.command('crew', { kind: 'bulk', operation: 'idle', teamIds: [trainee.id] }).ok).toBe(true)
    expect(runtime.command('security', { kind: 'guard', teamIds: [trainee.id] })).toMatchObject({ ok: true })
    expect(runtime.command('crew', { ...plan, teamIds: [spare.id, trainee.id] }).ok).toBe(false)
    expect(spare.planned).toBe(false)
    expect(runtime.command('security', { kind: 'unguard' }).ok).toBe(true)
    expect(commandBudgetOf(state, ctx, combat)).toMatchObject({ ok: true, cost: 122, capacity: 125 })
    expect(startExpeditionArrived(state, 'ano-training', ctx)).toMatchObject({ ok: true })
    const battle = state.expedition.battle!
    expect(battle.myFleet).toHaveLength(12)
    const deployed = Object.values(battle.crew!.byTag)
    expect(deployed).toHaveLength(12)
    for (const team of players) expect(deployed.find(entry => entry.shipId === team.shipId)?.teamId).toBe(team.id)
    expect(battle.crew!.byTag.player.shipId).toBe(state.shipId)
    const back = loadSaveFile(serializeSaveFile(state, 0)).state
    expect(back.expedition.battle?.crew).toEqual(battle.crew)
    const after = new PlayerStationGameRuntime(back, ctx), roster = back.playerStation!.crew
    expect(after.crewView().teams.filter(t => t.occupied)).toHaveLength(12)
    expect(after.command('crew', { ...plan, teamIds: [spare.id, trainee.id] }).ok).toBe(false)
    expect(after.command('crew', { kind: 'bulk', operation: 'archive', teamIds: [spare.id, players[0].id] }).ok).toBe(false)
    expect(roster).toEqual(g.crew)
    advanceGame(back, 1000, ctx)
    const active = back.expedition.battle!
    const elapsed = active.lastTickGameMs - active.startedAtGameMs
    expect(elapsed).toBeGreaterThan(0)
    expect(retreatBattle(back, ctx)).toMatchObject({ ok: true })
    advanceGame(back, Math.max(1, back.expedition.finishAtGameMs - back.gameMs + 1), ctx)
    expect(back.expedition.active).toBe(false)
    expect(roster.teams.map(t => t.progressMs)).toEqual([...Array(12).fill(elapsed), ...Array(48).fill(0)])
    expect(after.crewView().teams.some(t => t.occupied)).toBe(false)
    expect(loadSaveFile(serializeSaveFile(back, 0)).state.playerStation?.crew).toEqual(roster)

    // 用同一场战中快照的原分支另排一守、两出、十二支后备，不改返航分支的成长对照组。
    const parallel = new PlayerStationGameRuntime(state, ctx)
    const group = (start: number) => parallel.g.crew.teams.slice(start, start + 12).map(t => t.id)
    expect(parallel.command('security', { kind: 'guard', teamIds: group(12) })).toMatchObject({ ok: true })
    for (const [i, target] of (['mission', 'mission2'] as const).entries()) {
      expect(parallel.command('security', { kind: 'start', missionKind: 'patrol', target, teamIds: group(24 + i * 12) }))
        .toMatchObject({ ok: true })
    }
    for (const start of [12, 24, 36]) {
      expect(parallel.command('crew', { ...plan, teamIds: [...group(48), group(start)[11]] }).ok).toBe(false)
      expect(parallel.g.crew.teams.slice(48).every(t => !t.planned)).toBe(true)
    }
    expect(parallel.command('crew', { ...plan, teamIds: group(48) }).ok).toBe(true)
    const loaded = loadSaveFile(serializeSaveFile(state, 0)).state
    const joint = new PlayerStationGameRuntime(loaded, ctx)
    const simultaneous = joint.crewView()
    expect(loaded.expedition.battle?.crew).toEqual(battle.crew)
    expect(simultaneous.teams.filter(t => t.occupied)).toHaveLength(48)
    expect(simultaneous.teams.filter(t => t.activity === 'guard')).toHaveLength(12)
    expect(simultaneous.teams.filter(t => t.activity === 'mission')).toHaveLength(24)
    expect(simultaneous.teams.filter(t => t.activity === 'training')).toHaveLength(4)
    expect(simultaneous.teams.filter(t => t.queuePosition)).toHaveLength(8)
    expect(new Set(simultaneous.teams.map(t => t.shipId)).size).toBe(60)
    expect(Object.keys(joint.g.shipLocks)).toHaveLength(40)
    expect(stationStaffing(joint.g.population, joint.populationHost).crew).toBe(memberCount)
    expect(new Set(crewBusyPeople(joint.g.crew)).size).toBe(memberCount)
  })
  it('正式宿主的旗舰、两座双席、普通课程、站内船锁和完整存档可往返', () => {
    const ctx = buildSimContext(), state = createInitialState({ nowWallMs: 0, seed: 20261223 })
    state.exploredGalaxies = [...ctx.galaxies.keys()]
    const aux = Array.from({ length: 3 }, () => addShipToFleet(state, 'sh-falconet'))
    for (const shipId of aux) {
      addModule(state, 'mod-turret-kin-1', 1)
      expect(fitModule(state, 'mod-turret-kin-1', ctx, { shipId }).ok).toBe(true)
    }
    const g = state.playerStation = createPlayerStationGame()
    g.active = g.discovered = g.station.built = true
    g.station.cells = (['power', 'life-support', 'service', 'training', 'training', 'power'] as const)
      .map((kind, cellIndex) => ({ cellIndex, kind, enabled: true }))
    g.development.expanded = true; g.development.outer = true
    g.development.levels = { 3: 2, 4: 2 }
    for (const project of ALL_STATION_RESEARCH) {
      if (!['station-expansion-1', 'station-truss', 'station-training', 'station-simulation'].includes(project.id)) continue
      const data = { progressMs: project.durationMs, completed: true }
      if (g.research.projectId === project.id) Object.assign(g.research, data)
      else g.research.archives[project.id] = data
    }
    g.population.people.slice(0, 5).forEach(person => { person.status = 'resident'; person.receiveMs = 120_000 })
    const runtime = new PlayerStationGameRuntime(state, ctx)
    const save = () => expect(loadSaveFile(serializeSaveFile(state, 0)).state.playerStation).toEqual(g)
    const crew = (action: StationCrewAction) => expect(runtime.command('crew', action)).toMatchObject({ ok: true })
    expect(runtime.command('academy', { kind: 'assign', cellIndex: 3, personIndex: 4, course: 'engineer' }).ok).toBe(true)
    for (const shipId of [state.shipId, ...aux]) crew({ kind: 'create', shipId })
    const [flagship, ...others] = g.crew.teams
    expect(runtime.crewView()).toMatchObject({ seatCount: 4, seatUsed: 4 })
    expect(flagship.seat).toEqual({ cellIndex: 3, slot: 1 })
    runtime.advance(30 * minute)
    expect(g.training.qualifications[4]).toBe('engineer')
    expect(others[2].seat).toEqual({ cellIndex: 3, slot: 0 })
    save()
    runtime.advance(30 * minute)
    expect(runtime.command('security', { kind: 'guard', teamIds: [flagship.id] }).ok).toBe(false)
    crew({ kind: 'batch', teamIds: others.map(team => team.id), course: 'fire-control' })
    runtime.advance(11 * minute)
    expect(Object.keys(g.shipLocks).sort()).toEqual([...aux].sort())
    expect(others.every(t => t.growth === 1 && t.progressMs === minute)).toBe(true)
    save()
    crew({ kind: 'archive', teamId: others[0].id })
    expect(g.shipLocks[aux[0]]).toBeUndefined()
    expect(new Set(crewBusyPeople(g.crew)).size).toBe(3)
    save()
    crew({ kind: 'restore', teamId: others[0].id, shipId: aux[0] })
    expect(others[0].progressMs).toBe(minute)
    save()
  })
  it('普通课只占本格第一席，同站四席分别停电、考核、排队、接续和读档', () => {
    const w = world()
    w.seats[0].academy = true
    w.rates.set(5, 0.9); w.rates.set(6, 0.6)
    const teams = Array.from({ length: 5 }, () => w.create())
    expect(stationCrewNextEventMs(w.state, w.host)).toBe(18 * minute)
    w.advance(10)
    w.seats[2].online = false
    w.advance(8)
    expect(teams.map(t => t.qualificationMs)).toEqual([20, 1000 / 60, 30, 0, 0].map(n => Math.round(n * minute)))
    expect(teams[3].seat).toEqual({ cellIndex: 6, slot: 1 })
    expect(w.roundtrip()).toEqual(w.state)
    w.seats[0].academy = false; w.seats[2].online = true
    w.advance(27)
    expect(teams.every(t => t.activity === 'idle')).toBe(true)
    expect(w.command({ kind: 'batch', teamIds: teams.map(team => team.id), course: 'electronic' }).ok).toBe(true)
    expect(w.locked.size).toBe(4)
    expect(stationCrewView(w.state, w.host).teams[4].queuePosition).toBe(1)
    w.advance(10)
    expect(teams.map(t => t.growth)).toEqual([1, 1, 1, 1, 0])
    w.command({ kind: 'pause', teamId: teams[0].id })
    w.advance(crewTrainingMs(1, 24) / minute)
    expect([...w.locked]).toEqual(['s0', 's4'])
    expect(w.roundtrip()).toEqual(w.state)
    const forged = structuredClone(w.state)
    forged.teams[4].seat = forged.teams[0].seat
    expect(() => cleanStationCrew(forged, w.host)).toThrow()
    w.seats[0].academy = true
    expect(w.roundtrip).toThrow()
  })
  it('相邻变化保留分数工时，整段与逐段同秒同结果，模拟不被加速', () => {
    const a = world(), b = world()
    for (const w of [a, b]) {
      w.create(); w.rates.set(5, 0.7)
      advanceStationCrew(w.state, w.host, 1)
      expect(w.roundtrip()).toEqual(w.state)
      w.rates.set(5, 0.9)
      expect(stationCrewNextEventMs(w.state, w.host)).toBe(27 * minute - 1)
    }
    a.advance(27)
    for (let i = 0; i < 27; i++) b.advance(1)
    expect(a.state).toEqual(b.state)
    expect(a.state.teams[0].qualificationMs).toBe(CREW_QUALIFICATION_MS)
    a.plan(a.state.teams[0], 'maneuver')
    expect(stationCrewNextEventMs(a.state, a.host)).toBe(CREW_TICK_MS)
  })
  it('60 支三级队占180人，四席各贴研究室用时405分钟，无重号、无抢占', () => {
    const w = world()
    w.rates.set(5, 0.9); w.rates.set(6, 0.9)
    const ids = Array.from({ length: 60 }, () => w.create(3).id)
    expect(new Set(crewBusyPeople(w.state)).size).toBe(180)
    w.advance(404)
    expect(stationCrewSeats(w.state, w.host).filter(s => s.team)).toHaveLength(4)
    w.advance(1)
    const before = structuredClone(w.state)
    expect(w.command({ kind: 'batch', teamIds: [...ids, ids[0]], course: 'formation' }).ok).toBe(false)
    w.away.add('s59')
    expect(w.command({ kind: 'batch', teamIds: ids, course: 'formation' }).ok).toBe(false)
    expect(w.state).toEqual(before)
    w.away.clear()
    expect(w.command({ kind: 'batch', teamIds: ids, course: 'formation' }).ok).toBe(true)
    expect(w.locked.size).toBe(4)
    expect(w.roundtrip()).toEqual(w.state)
    w.advance(ids.length / w.seats.length * crewTrainingMs(0, 72) / minute)
    expect(w.locked.size).toBe(0)
    expect(w.state.teams.every(t => t.growth === 72 && t.earnedPoints === 18)).toBe(true)
    expect(w.roundtrip()).toEqual(w.state)
  })
  it('全员入队后封存立即释放船和人，原队恢复前不可出勤、回信或复制居民', () => {
    const w = world(1, 3), team = w.create(3)
    w.advance(30); w.plan(team, 'damage-control'); w.advance(crewTrainingMs(0, 16) / minute)
    const before = structuredClone(team)
    expect(w.command({ kind: 'archive', teamId: team.id }).ok).toBe(true)
    expect(w.locked.size).toBe(0); expect(crewBusyPeople(w.state)).toEqual([])
    expect(crewCombatProfile(team).skills).toEqual([])
    expect(crewTeamBonuses(team)).toEqual({ damagePct: 0, defensePct: 0 })
    expect(markCrewDuty(w.state, team.id, 'guard')).toBe(false)
    expect(w.command({ kind: 'archive', teamId: team.id }).ok).toBe(false)
    expect(w.command({ kind: 'reply', teamId: team.id, choice: 0 }).ok).toBe(false)
    w.advance(900); awardPlayerCrewExperience(w.state, [], 80, [team.id])
    expect(w.roundtrip()).toEqual(w.state)
    const restore = () => w.command({ kind: 'restore', teamId: team.id, shipId: 's0' })
    w.workers.add(1)
    expect(restore().ok).toBe(false)
    w.workers.clear()
    const replacement = w.create()
    expect(restore().ok).toBe(false)
    w.command({ kind: 'archive', teamId: replacement.id })
    expect(restore().ok).toBe(true); expect(restore().ok).toBe(false)
    expect(team).toEqual({ ...before, activity: 'idle', planned: false, seat: undefined })
    expect(w.roundtrip()).toEqual(w.state)
  })
  it('资格期封存保留未完成工时，恢复后继续考核，旧档无席位标记仍可推进', () => {
    const w = world(), team = w.create()
    w.advance(7); w.command({ kind: 'archive', teamId: team.id }); w.advance(60)
    expect(w.roundtrip()).toEqual(w.state)
    w.command({ kind: 'restore', teamId: team.id, shipId: 's5' })
    expect(team.activity).toBe('qualifying')
    delete team.seat
    const old = w.roundtrip()
    advanceStationCrew(old, w.host, 23 * minute)
    expect(old.teams[0].activity).toBe('idle')
  })
  it('专业课看科研与装配，缺装备不能抢锁或吃进度', () => {
    const w = world(), team = w.create()
    w.advance(30); w.config.professional = false
    for (const course of ['maneuver', 'electronic', 'formation'] as const) expect(w.plan(team, course).ok).toBe(false)
    w.config.professional = true; w.config.tags = []
    w.plan(team, 'formation'); w.advance(10)
    expect(team.growth).toBe(0); expect(w.locked.size).toBe(0)
    w.config.tags = ['formation']; w.advance(30)
    expect(team.attributes).toMatchObject({ command: 2, piloting: 1 })
  })
  it('站内战报只计真实阵容，演练、空航与交火分开记，护航成长侧重操舰与指挥', () => {
    const w = world(), team = w.create(3), reserve = w.create()
    w.advance(30); w.plan(team, 'formation'); w.advance(120)
    expect(w.command({ kind: 'learn', teamId: team.id, skillId: 'crisis-cover' }).ok).toBe(true)
    w.command({ kind: 'idle', teamId: team.id })
    expect(markCrewDuty(w.state, team.id, 'mission')).toBe(true)
    const tickMs = crewTickMs(team.growth)
    const report = { id: 1, kind: 'escort' as const, clockMs: w.state.clockMs, teamIds: [team.id, reserve.id],
      shipIds: ['s0', 's1'], experience: tickMs / minute, durationMs: tickMs, ammoUsed: {}, reward: {}, materialRisk: false }
    const event = { skillId: 'crisis-cover' as const, teamId: team.id, shipId: 's0', targetShipId: 's2', atMs: 500, amount: 32, count: 1 }
    const before = structuredClone(team)
    applyCrewReport(w.state, { ...report, drill: true, battleMs: 3000, crewEvents: [event] })
    applyCrewReport(w.state, { ...report, shipIds: ['s9', 's1'] })
    expect(team).toEqual(before)
    applyCrewReport(w.state, report)
    expect(team.recent!.at(-1)?.tag).toBe('escort')
    expect(team.recent!.some(e => e.tag === 'battle')).toBe(false)
    const durationMs = crewTrainingMs(team.growth, team.growth + 2)
    applyCrewReport(w.state, { ...report, id: 2, experience: durationMs / minute, durationMs,
      battleMs: 3000, crewEvents: [event] })
    expect(team.attributes.piloting).toBe(before.attributes.piloting + 2)
    expect(team.attributes.command).toBe(before.attributes.command + 1)
    expect(team.recent!.some(e => e.tag === 'battle')).toBe(true)
    expect(team.battleEvents).toEqual([event]); expect(reserve.growth).toBe(0)
    expect(w.roundtrip()).toEqual(w.state)
  })
  it('旗舰配员、在途互斥、战沉与换船按真实参战者发放一次，模拟与驻防不叠加', () => {
    const w = world(); w.config.flagship = 's0'
    const flagship = w.create(), guard = w.create(), trainee = w.create()
    w.advance(30); w.plan(trainee, 'drones'); markCrewDuty(w.state, guard.id, 'guard')
    expect(w.plan(flagship, 'formation').ok).toBe(false)
    w.away.add('s0')
    for (const kind of ['archive', 'promote', 'disband'] as const) expect(w.command({ kind, teamId: flagship.id }).ok).toBe(false)
    expect(w.command({ kind: 'bind', teamId: flagship.id, shipId: 's5' }).ok).toBe(false)
    awardPlayerCrewExperience(w.state, ['s0', 's0', 's1', 's2'], 10 + 1 / minute)
    expect(flagship.growth).toBe(1); expect(flagship.progressMs).toBe(1)
    expect(guard.growth + trainee.growth).toBe(0)
    recordCrewBattle(w.state, ['s1'])
    expect(awardCrewExperience(w.state, guard.id, 10, 'guard')).toBe(true)
    expect(guard.recent!.map(e => e.tag)).toEqual(['battle', 'guard'])
    expect(crewForShip(w.state, 's2')).toBeUndefined()
    delete flagship.shipId
    awardPlayerCrewExperience(w.state, [], 10, [flagship.id, flagship.id])
    expect(flagship.growth).toBe(2)
    w.command({ kind: 'bind', teamId: flagship.id, shipId: 's5' })
    expect(crewForShip(w.state, 's5')).toBe(flagship)
    expect(flagship.recent!.at(-1)?.tag).toBe('refit')
    expect(w.roundtrip()).toEqual(w.state)
  })
})

describe('制作表、成长结果与通讯', () => {
  it('七类技能、八类特性、六组事件分别达标，奖励完整互异', () => {
    const counts = (list: string[]) => [...new Set(list)].map(id => list.filter(x => x === id).length)
    expect(counts(CREW_SKILLS.map(x => x.category))).toEqual([6, 5, 6, 5, 4, 5, 5])
    expect(counts(CREW_TRAITS.map(x => x.category))).toEqual(Array(8).fill(15))
    expect(counts(CREW_EVENTS.map(x => x.scene))).toEqual(Array(6).fill(20))
    expect(counts(CREW_CHOICE_EVENTS.map(x => x.scene))).toEqual(Array(6).fill(10))
    expect(new Set([...CREW_EVENTS, ...CREW_CHOICE_EVENTS, ...CREW_SKILLS, ...CREW_TRAITS].map(x => x.id)).size).toBe(336)
    expect(new Set(CREW_SKILLS.filter(s => s.trigger).map(s => s.id))).toEqual(new Set(CREW_BATTLE_SKILLS))
    const results = [...CREW_EVENTS.map(e => e.result), ...CREW_CHOICE_EVENTS.flatMap(e => e.options)]
    for (const kind of ['trait', 'skill'] as const) {
      expect(new Set(results.filter(x => x.kind === kind).map(x => x.id))).toEqual(new Set((kind === 'trait' ? CREW_TRAITS : CREW_SKILLS).map(e => e.id)))
    }
    for (const event of CREW_CHOICE_EVENTS) expect(event.options[0]).not.toEqual(event.options[1])
    for (const trait of CREW_TRAITS) {
      expect(Object.values(trait.effectMods).some(n => n > 0) || trait.learningDiscount > 0).toBe(true)
    }
  })
  it('所有技能都有可支付的门槛与实际收益，特性不改变裸舰，三轴无原参数时不生造概率或冷却', () => {
    const w = world(), team = w.create(3)
    w.advance(30)
    for (const course of ['fire-control', 'maneuver', 'damage-control', 'drones', 'electronic', 'formation'] as const) {
      w.plan(team, course); w.advance(crewTrainingMs(team.growth, team.growth + 12) / minute)
    }
    expect(team.earnedPoints).toBe(18)
    for (const skill of CREW_SKILLS) {
      const sample = structuredClone(team)
      sample.skills = []; sample.opportunities = [skill.id]; sample.traits = []
      const state = { ...w.state, teams: [sample] }
      expect(stationCrewCommand(state, w.host, { kind: 'learn', teamId: sample.id, skillId: skill.id }), skill.id).toEqual({ ok: true })
      expect(sample.spentPoints).toBe(skill.cost)
      if (skill.duty) markCrewDuty(state, sample.id, skill.duty)
      const profile = crewCombatProfile(sample)
      expect(profile.effects[skill.id]).toEqual({ magnitude: 1, probability: 1, cooldown: 1 })
      const base = crewTeamBonuses({ ...sample, skills: [] })
      if (skill.trigger) expect(profile.skills).toContain(skill.id)
      else expect(profile.damagePct + profile.defensePct, skill.id).toBeGreaterThan(base.damagePct + base.defensePct)
    }
    for (const trait of CREW_TRAITS) {
      const sample = { ...team, traits: [trait.id], skills: [] as string[] }
      expect(crewTeamBonuses(sample)).toEqual(crewTeamBonuses({ ...sample, traits: [] }))
      const improves = CREW_SKILLS.some(skill => {
        sample.skills = [skill.id]
        return pointCost(sample, skill.id) < skill.cost || crewCombatProfile(sample).effects[skill.id].magnitude > 1
      })
      expect(improves, trait.id).toBe(true)
    }
  })
  it('专业模拟获得战斗学习机会，扣点、战报、旧通讯与折扣不因保存或换船重置', () => {
    const w = world(), team = w.create(3)
    w.advance(30); w.plan(team, 'formation'); w.advance(120)
    expect(team.opportunities).toContain('crisis-cover')
    expect(w.command({ kind: 'learn', teamId: team.id, skillId: 'crisis-cover' }).ok).toBe(true)
    w.command({ kind: 'idle', teamId: team.id })
    recordCrewBattleEvents(w.state, [{ skillId: 'crisis-cover', teamId: team.id, shipId: 's0', targetShipId: 's1', atMs: 100, amount: 23, count: 1 }])
    w.command({ kind: 'bind', teamId: team.id, shipId: 's2' })
    const copy = w.roundtrip()
    expect(copy).toEqual(w.state)
    copy.teams[0].battleEvents![0].amount = 0
    expect(team.battleEvents![0].amount).toBe(23)
    expect(team.spentPoints).toBeGreaterThan(0)
    expect(crewCombatProfile(team).skills).toContain('crisis-cover')
    const discounted = { ...team, traits: ['drill-board'] }
    expect(pointCost(discounted, 'crisis-cover')).toBe(2)
    expect(pointCost(discounted, 'stable-guidance')).toBe(3)
    const effect = crewCombatProfile(discounted).effects['crisis-cover']
    expect(effect.magnitude).toBeCloseTo(1.14)
    expect(effect).toMatchObject({ probability: 1, cooldown: 1 })
  })
  it('按经历定向复现全部普通事件、全数二择及两个互斥分支，未回复继续成长', () => {
    const ordinary = new Set<string>(), choices = new Set<string>()
    const courseIds = Object.keys(CREW_COURSES) as CrewCourse[]
    for (const tag of [...courseIds, 'guard', 'mission', 'escort', 'battle', 'refit']) {
      const w = world(), team = w.create(3)
      w.advance(30)
      const grow = (source: string) => {
        const minutes = crewTickMs(team.growth) / minute
        if (Object.hasOwn(CREW_COURSES, source)) {
          w.plan(team, source as CrewCourse); w.advance(minutes)
          w.command({ kind: 'idle', teamId: team.id })
        } else if (source === 'battle') awardPlayerCrewExperience(w.state, [team.shipId!], minutes)
        else {
          if (source === 'refit') w.command({ kind: 'bind', teamId: team.id, shipId: team.shipId === 's0' ? 's1' : 's0' })
          markCrewDuty(w.state, team.id, source === 'guard' ? 'guard' : 'mission')
          awardCrewExperience(w.state, team.id, minutes, source === 'refit' ? 'mission' : source)
          markCrewDuty(w.state, team.id, 'idle')
        }
      }
      for (let cycle = 0; cycle < courseIds.length; cycle++) {
        const baseline = world(), original = baseline.create(3)
        baseline.advance(30)
        Object.assign(team, structuredClone(original))
        delete team.log; delete team.recent; delete team.pending
        delete team.talent; delete team.talentStudy; delete team.guidance; delete team.specialtySpent
        w.state.eventsTotal = 0; w.state.choicesTotal = 0; w.state.lastChoiceAtMs = null
        team.rng = (team.rng + Math.imul(cycle + 1, 2654435761)) >>> 0
        while (team.eventCount < 4) grow(courseIds[(cycle + 1) % courseIds.length])
        while (team.eventProgress < team.eventThreshold - 1) grow(tag)
        const saved = structuredClone(team)
        const candidates = crewEventCandidates(team, tag)
        for (let seed = 0; seed < 6000; seed++) {
          if (candidates.ordinary.every(e => ordinary.has(e.id)) && candidates.choices.every(e => choices.has(e.id))) break
          delete team.talentStudy; delete team.guidance
          Object.assign(team, structuredClone(saved)); delete team.pending
          w.state.eventsTotal = 4; w.state.choicesTotal = 0; w.state.lastChoiceAtMs = null
          team.rng = Math.imul(seed, 2654435761) >>> 0
          grow(tag)
          const entry = team.log!.at(-1)!
          if (!team.pending) {
            if (!ordinary.has(entry.eventId)) expect(w.roundtrip()).toEqual(w.state)
            ordinary.add(entry.eventId)
            continue
          }
          if (choices.has(entry.eventId)) continue
          choices.add(entry.eventId)
          const snapshot = w.roundtrip()
          for (const choice of [0, 1] as const) {
            const state = structuredClone(snapshot)
            const member = state.teams[0], pending = member.pending!
            if (choice === 0) { delete member.log; delete member.recent }
            awardPlayerCrewExperience(state, [member.shipId!], crewTrainingMs(member.growth, member.growth + 6) / minute)
            expect(member.pending).toEqual(pending)
            const reply = () => stationCrewCommand(state, w.host, { kind: 'reply', teamId: member.id, choice })
            expect(reply().ok).toBe(true); expect(reply().ok).toBe(false)
            const acquired = [...member.opportunities, ...member.traits]
            expect(acquired).toContain(pending.options[choice].id)
            expect(acquired).not.toContain(pending.options[1 - choice].id)
            expect(cleanStationCrew(state, w.host)).toEqual(state)
          }
        }
      }
    }
    expect(CREW_EVENTS.filter(e => !ordinary.has(e.id)).map(e => e.id)).toEqual([])
    expect(CREW_CHOICE_EVENTS.filter(e => !choices.has(e.id)).map(e => e.id)).toEqual([])
  }, 15000)
  it('固定序号自然培养覆盖率，按训练、实战、守备、护航、换船交替，待答不挤占普通奖励', () => {
    const seen = new Set<string>(), mail = new Set<string>()
    let total = 0, replies = 0
    for (let i = 0; i < 120; i++) {
      const w = world()
      w.state.sequence = i
      const team = w.create((1 + i % 3) as CrewTier)
      w.advance(30)
      for (let step = 0; step < team.potential; step += 4) {
        const minutes = crewTrainingMs(step, step + 4) / minute
        const course = Object.keys(CREW_COURSES)[(i + step / 4) % 6] as CrewCourse
        if (step % 12 === 0) {
          w.plan(team, course); w.advance(minutes); w.command({ kind: 'idle', teamId: team.id })
        } else if (step % 12 === 4) {
          w.command({ kind: 'bind', teamId: team.id, shipId: team.shipId === 's0' ? 's1' : 's0' })
          w.advance(minutes); awardPlayerCrewExperience(w.state, [team.shipId!], minutes)
        } else {
          const guard = (i + step / 4) % 2 === 0
          markCrewDuty(w.state, team.id, guard ? 'guard' : 'mission'); w.advance(minutes)
          awardCrewExperience(w.state, team.id, minutes, guard ? 'guard' : 'escort')
          markCrewDuty(w.state, team.id, 'idle')
        }
        if (team.pending && i % 4) w.command({ kind: 'reply', teamId: team.id, choice: (i % 2) as 0 | 1 })
      }
      expect(w.roundtrip()).toEqual(w.state)
      expect(team.growth).toBe(team.potential)
      expect(team.choiceCount * 5).toBeLessThanOrEqual(team.eventCount)
      total += team.eventCount; replies += team.choiceCount
      for (const record of team.log ?? []) (CREW_EVENTS.some(e => e.id === record.eventId) ? seen : mail).add(record.eventId)
    }
    console.info({ teams: 120, total, replies, ordinarySeen: seen.size, mailSeen: mail.size })
    expect(seen.size).toBeGreaterThan(80)
    expect(mail.size).toBeGreaterThan(10)
  })
})
