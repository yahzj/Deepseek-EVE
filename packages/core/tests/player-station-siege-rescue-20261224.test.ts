import { describe, expect, it, vi } from 'vitest'
import { addModule, fitModule } from '../src/equipment'
import { cargoUnitM3, freeCargoM3Of } from '../src/inventory'
import { travelLegMs } from '../src/travel'
import { buildSimContext } from '@whale/data'
import { createInitialState } from '../src/state'
import { simulateOffline } from '../src/simulation'
import { loadSaveFile, serializeSaveFile } from '../src/save'
import { addShipToFleet } from '../src/fleetBook'
import { PlayerStationGameRuntime as Runtime } from '../src/playerStation/gameRuntime'
import { createPlayerStationGame, cleanPlayerStationGame } from '../src/playerStation/gameSave'
import { stationProsperity } from '../src/playerStation/prosperity'
import { ALL_STATION_RESEARCH } from '../src/playerStation/research'
import { stationCrewCommand, CREW_QUALIFICATION_MS } from '../src/playerStation/crew'
import { advanceStationPopulation, createStationPopulation, reconcileStationPopulation, stationPopulationCommand,
  stationPopulationView } from '../src/playerStation/population'
import type { PopulationHost } from '../src/playerStation/populationTypes'
import { takeCaptives, reconcileRescue, rescueNext, missingPeople, rescueCommand, rescueView,
  cleanRescue, rescueResidents } from '../src/playerStation/siegeRescue'

const ctx = buildSimContext(), minute = 60_000
function station(count = 20, multi = false) {
  const state = createInitialState({ nowWallMs: 0, seed: 20261224 })
  state.exploredGalaxies = [...ctx.galaxies.keys()]
  const g = state.playerStation = createPlayerStationGame()
  g.active = g.discovered = g.station.built = true
  const tech = ALL_STATION_RESEARCH.find(p => p.id === 'station-manufacturing')!
  g.research.archives[tech.id] = { completed: true, progressMs: tech.durationMs }
  const cells = multi
    ? ['power', 'power', 'service', 'manufacturing', 'manufacturing', 'life-support', 'life-support', 'life-support', 'life-support', 'life-support'] as const
    : ['power', 'power', 'service', 'manufacturing', 'refinery', 'life-support', 'life-support', 'life-support'] as const
  if (multi) {
    g.development.expanded = true
    g.development.levels = { 0: 4, 1: 4, 3: 3, 4: 3, 5: 4, 6: 4, 7: 4, 8: 4, 9: 4 }
  }
  g.station.cells = cells.map((kind, cellIndex) => ({ kind, cellIndex, enabled: true }))
  for (let i = 0; i < count; i++) g.population.people[i] = { status: 'resident', receiveMs: 2 * minute }
  g.training.qualifications[0] = 'engineer'
  if (multi) g.training.qualifications.fill('engineer', 0, Math.min(6, count))
  const rt = new Runtime(state, ctx)
  const blueprintId = 'bp-part-circuit'
  for (const id of Object.keys(rt.manufacturingHost.recipe(blueprintId)!.input)) state.warehouse.items[id] = 100000
  for (let i = 0; i < (multi ? 6 : 1); i++) {
    expect(rt.command('manufacturing', { kind: 'assign', cellIndex: 3 + Math.floor(i / 3), slot: i % 3,
      personIndex: i, blueprintId, batches: 10 })).toMatchObject({ ok: true })
  }
  state.warehouse.items['repairkit-civ'] = 16
  expect(rt.ready()).toBe(true)
  return rt
}

function loss(rt: Runtime, landed = 2, warning = false, residents = rescueResidents(rt.g)) {
  const { g } = rt
  takeCaptives(rt, { landed, warning, residents, source: 1 })
  if (g.siege.rescue.batch && !g.siege.closed) {
    g.siege.closed = true
    g.siege.incidents++
    g.siege.incident = { at: g.security.clockMs, kind: 'raid', captives: missingPeople(g).length, damage: 0, source: 1 }
  }
  return missingPeople(g)
}

function reload(rt: Runtime) {
  const copy = structuredClone(rt.state)
  copy.playerStation = cleanPlayerStationGame(JSON.parse(JSON.stringify(rt.g)))
  const loaded = new Runtime(copy, ctx)
  loaded.validateContext()
  return loaded
}

function quote(rt: Runtime) {
  const { takenAt, pending } = rescueView(rt)
  return { kind: 'rescue-guild', takenAt, count: pending }
}

function crew(rt: Runtime, hull = 'sh-falconet') {
  const shipId = addShipToFleet(rt.state, hull)
  expect(stationCrewCommand(rt.g.crew, rt.crewHost, { kind: 'create', shipId }).ok).toBe(true)
  const team = rt.g.crew.teams.at(-1)!
  Object.assign(team, { activity: 'idle', qualificationMs: CREW_QUALIFICATION_MS })
  return { shipId, teamIds: [team.id] }
}

describe('登陆艇撤离与暂离人口', () => {
  it.each([[6, 0], [19, 0], [20, 1], [39, 1], [40, 2], [48, 2], [79, 3], [80, 4], [180, 4], [220, 4]])(
    '战前驻站 %i 人，两艇至多带走 %i 人', (count, n) => {
      const rt = station(count, true)
      rt.g.manufacturing.runs.reverse()
      expect(loss(rt)).toEqual([0, 1, 3, 4].slice(0, n))
      expect(loss(rt)).toEqual([0, 1, 3, 4].slice(0, n))
      expect(stationProsperity(rt).residents).toBe(count - n)
      expect(rt.populationView().residents).toBe(count)
      expect(cleanRescue(rt.g.siege.rescue, rt.g)).toEqual(rt.g.siege.rescue)
    })

  it('每艇只进一个工作地块，先疏散两人，不抓暂停和缺料的人员', () => {
    expect(loss(station(80, true), 0)).toEqual([])
    expect(loss(station(80, true), 1)).toEqual([0, 1])
    expect(loss(station(80, true), 2, true)).toEqual([2, 5])
    expect(loss(station(80, true), 2, false, 20)).toEqual([0])
    const rt = station(80, true)
    rt.g.manufacturing.runs[0].paused = true
    expect(loss(rt, 2, true)).toEqual([5])
    const starved = station()
    starved.state.warehouse.items = {}
    expect(loss(starved)).toEqual([])
  })

  it('保留原编号、床位、技能、工时和班后离岗要求，不能再次指派', () => {
    const rt = station()
    const post = { work: 'manufacturing', cellIndex: 3, slot: 0 }
    expect(rt.command('population', { ...post, kind: 'handover', mode: 'after' }).ok).toBe(true)
    rt.advance(1001)
    const { g } = rt, before = rt.populationView(), progressMs = g.manufacturing.runs[0].progressMs
    expect(progressMs).toBeGreaterThan(0)
    expect(loss(rt)).toEqual([0])
    expect(rt.populationView()).toMatchObject({ freeBeds: before.freeBeds, missing: [0], jobs: {
      staffing: { planned: { engineer: 1 }, current: { engineer: 0 } }, idle: { engineer: 0 } } })
    expect(rt.manufacturingHost.residents()).not.toContain(0)
    expect(rt.command('manufacturing', { kind: 'takeover', cellIndex: 3, personIndex: 0 })).toMatchObject({ ok: false, reason: 'person' })
    rt.advance(20 * minute)
    expect(g.manufacturing.runs[0]).toMatchObject({ waitingFor: 0, progressMs })
    const loaded = reload(rt)
    expect(loaded.command('siege', quote(loaded))).toMatchObject({ ok: true })
    loaded.advance(60 * minute)
    expect(missingPeople(loaded.g)).toEqual([])
    expect(loaded.g.manufacturing.runs[0]).toMatchObject({ personIndex: 0, progressMs })
    expect(loaded.g.population.handovers).toMatchObject([{ ...post, personIndex: 0, stage: 'after' }])
    expect(stationProsperity(loaded).residents).toBe(20)
    expect(reload(loaded).g.training.qualifications[0]).toBe('engineer')
  })

  it('接班人沿用原工作进度，原操作者回站后待命', () => {
    const rt = station()
    rt.g.training.qualifications[1] = 'engineer'
    rt.advance(999)
    const { progressMs } = rt.g.manufacturing.runs[0]
    expect(loss(rt)).toEqual([0])
    expect(rt.command('manufacturing', { kind: 'takeover', cellIndex: 3, personIndex: 1 }).ok).toBe(true)
    expect(rescueCommand(rt, quote(rt))).toEqual({ ok: true })
    rt.g.security.clockMs += 60 * minute
    reconcileRescue(rt)
    expect(rt.g.manufacturing.runs[0]).toMatchObject({ personIndex: 1, progressMs })
    expect(rt.personFree(0, 'jobs')).toBe(true)
  })

  it('精炼保留已做工时，暂停的制造工和未安置居民不会被带走', () => {
    const rt = station()
    rt.g.training.qualifications[1] = 'engineer'
    rt.g.manufacturing.runs[0].paused = true
    rt.state.warehouse.items['ore-veldspar'] = 10000
    expect(rt.command('refining', { kind: 'assign', cellIndex: 4, personIndex: 1, itemId: 'ore-veldspar', batches: 5 }).ok).toBe(true)
    rt.advance(701)
    const line = rt.g.refining.runs[0]
    const progress = { progressMs: line.progressMs, remainder: line.remainder }
    expect(progress.progressMs).toBeGreaterThan(0)
    expect(loss(rt)).toEqual([1])
    const loaded = reload(rt)
    expect(loaded.g.refining.runs[0].waitingFor).toBe(1)
    expect(loaded.command('siege', quote(loaded)).ok).toBe(true)
    loaded.advance(60 * minute)
    expect(loaded.g.refining.runs[0]).toMatchObject({ ...progress, personIndex: 1 })
    expect(loaded.g.manufacturing.runs[0].paused).toBe(true)
    const inTransit = station()
    inTransit.g.population.people[19] = { status: 'protected', receiveMs: 0 }
    expect(loss(inTransit, 1, false, 20)).toEqual([])
  })

  it('战前外派不计入驻站人口，战斗中归队不扩大损失上限', () => {
    const rt = station()
    crew(rt)
    const team = rt.g.crew.teams[0]
    team.activity = 'mission'
    const present = rescueResidents(rt.g)
    expect(present).toBe(19)
    team.activity = 'idle'
    expect(loss(rt, 1, false, present)).toEqual([])
  })
})

describe('工会代接、供电与存档', () => {
  it('离线七天只推进可结算的时间，委托差一毫秒时跨存档接续且只扣一次', () => {
    const rt = station()
    loss(rt)
    expect(rt.command('siege', quote(rt)).ok).toBe(true)
    simulateOffline(rt.state, 0, 7 * 24 * 60 * minute, ctx, 60 * minute - 1)
    expect(rescueNext(rt)).toBe(1)
    expect(missingPeople(rt.g)).toEqual([0])
    const { state } = loadSaveFile(serializeSaveFile(rt.state, 0))
    const back = new Runtime(state, ctx)
    expect(back.g.siege.rescue).toEqual(rt.g.siege.rescue)
    back.advance(1)
    expect(rescueNext(back)).toBe(Infinity)
    expect(back.g.siege.rescue.last).toEqual({ kind: 'guild', count: 1, at: 60 * minute })
    expect(back.state.warehouse.items['repairkit-civ']).toBe(12)
    expect(back.g.siege.incidents).toBe(1)
  })

  it('委托前复核人数与物料，断电仍能接回，恢复保障后才重新安置', () => {
    const rt = station()
    loss(rt)
    const offer = quote(rt), power = rt.g.station.cells.filter(c => c.kind === 'power')
    power.forEach(c => { c.enabled = false })
    rt.state.warehouse.items['repairkit-civ'] = 3
    expect(rescueCommand(rt, offer)).toEqual({ ok: false, reason: 'supplies' })
    rt.state.warehouse.items['repairkit-civ'] = 4
    expect(rescueCommand(rt, { ...offer, count: 2 }).ok).toBe(false)
    expect(rt.command('siege', offer).ok).toBe(true)
    expect(rescueCommand(rt, offer)).toEqual({ ok: false, reason: 'busy' })
    expect(rt.state.warehouse.items['repairkit-civ']).toBe(0)
    rt.advance(60 * minute - 1)
    expect(rescueNext(rt)).toBe(1)
    const loaded = reload(rt)
    loaded.advance(1)
    expect(rescueView(loaded)).toMatchObject({ pending: 0, sheltered: 1, missing: [0] })
    expect(rescueNext(loaded)).toBe(Infinity)
    expect(stationProsperity(loaded).residents).toBe(19)
    const back = reload(loaded)
    for (const c of back.g.station.cells) c.enabled = true
    reconcileRescue(back)
    expect(rescueView(back)).toMatchObject({ missing: [], last: { kind: 'guild', count: 1 } })
    expect(back.g.shipLocks).toEqual({})
    expect(back.state.warehouse.items['repairkit-civ']).toBe(0)
  })

  it('拒绝重复身份、已上岗居民、重复去向和伪造运输时限', () => {
    const rt = station()
    expect(cleanRescue(undefined, rt.g)).toEqual({})
    loss(rt)
    const b = rt.g.siege.rescue.batch!, w = b.workers[0]
    for (const patch of [{ workers: [w, w] }, { workers: [{ ...w, id: 20 }] }, { guards: 3 },
      { sheltered: [0], guild: { people: [0], endAt: 60 * minute } }, { guild: { people: [0], endAt: 1 } }])
      expect(() => cleanRescue({ batch: { ...b, ...patch } }, rt.g)).toThrow()
  })
})

function room(rt: Runtime, shipId: string, remaining: number) {
  const ore = 'ore-veldspar'
  const count = Math.floor((freeCargoM3Of(rt.state, ctx, shipId) - remaining) / cargoUnitM3(rt.state, ctx.items.get(ore)))
  rt.state.fleet[shipId].cargo[ore] = count
}

function armed(rt: Runtime) {
  for (const skill of ctx.skills.values()) rt.state.skills.trained[skill.id] = 5
  const team = crew(rt, 'sh-hammerhead')
  addModule(rt.state, 'mod-turret-kin-1', 3)
  for (let i = 0; i < 3; i++)
    expect(fitModule(rt.state, 'mod-turret-kin-1', ctx, { shipId: team.shipId }).ok).toBe(true)
  rt.state.warehouse.items['ammo-kinetic-l'] = 5000
  return team
}

describe('追击与营救共用真实编队', () => {
  it('只在封港后自动追击，跨航程、交战与实际返航读档，返航结束释放船锁', () => {
    const rt = station(), { shipId, teamIds } = armed(rt)
    rt.g.siege.orders.rescue = teamIds
    takeCaptives(rt, { landed: 1, warning: false, residents: 20, source: 1 })
    reconcileRescue(rt)
    expect(rt.g.siege.assigned.rescue).toBeUndefined()
    loss(rt)
    expect(rt.command('siege', { kind: 'orders', orders: rt.g.siege.orders })).toEqual({ ok: true })
    expect(rt.g.siege.assigned.rescue).toBe('mission')
    expect(rt.g.rewardedReportId).toBe(rt.g.security.sequence)
    expect(rt.g.shipLocks[shipId]).toBe('security')
    expect(rescueCommand(rt, quote(rt))).toEqual({ ok: false, reason: 'busy' })
    const leg = travelLegMs(rt.state, ctx, 5, shipId)
    expect(rescueNext(rt)).toBe(leg)
    expect(() => cleanRescue({}, rt.g)).toThrow()
    const out = reload(rt)
    out.advance(leg - 1)
    expect(rescueNext(out)).toBe(1)
    out.advance(1)
    expect(rescueView(out)).toMatchObject({ phase: 'fighting', kind: 'chase' })
    expect(out.g.siege.engaged).toBe(1)
    const bad = structuredClone(out.g.siege.rescue)
    bad.batch!.trip!.result!.siege!.fleet[0].shipId = 'another-ship'
    expect(() => cleanRescue(bad, out.g)).toThrow()
    const battle = reload(out), ammo = battle.state.warehouse.items['ammo-kinetic-l']
    expect(ammo).toBeLessThan(5000)
    battle.advance(battle.g.siege.rescue.batch!.trip!.endAt - battle.g.security.clockMs)
    expect(rescueView(battle)).toMatchObject({ phase: 'returning', aboard: 1, remainingMs: leg, missing: [0] })
    const returning = reload(battle)
    returning.advance(leg)
    expect(returning.g.siege.rescue.last).toMatchObject({ kind: 'chase', count: 1 })
    expect(missingPeople(returning.g)).toEqual([])
    expect(returning.g.siege.assigned.rescue).toBeUndefined()
    expect(returning.g.shipLocks[shipId]).toBeUndefined()
    expect(returning.g.crew.teams[0].activity).toBe('idle')
    expect(returning.state.warehouse.items['ammo-kinetic-l']).toBe(ammo)
  })

  it('未授权或货舱不足不自动追，赶不上则等据点营救，64 小时也不会重复损失', () => {
    const rt = station(), { teamIds, shipId } = crew(rt)
    loss(rt)
    reconcileRescue(rt)
    expect(rescueNext(rt)).toBe(20 * minute)
    room(rt, shipId, 50)
    rt.g.siege.orders.rescue = teamIds
    reconcileRescue(rt)
    expect(rescueView(rt, teamIds)).toMatchObject({ reason: 'ship', chased: false })
    rt.g.security.clockMs = 20 * minute - 1
    rt.state.fleet[shipId].cargo = {}
    reconcileRescue(rt)
    expect(rescueView(rt, teamIds)).toMatchObject({ reason: 'requirements', chased: false })
    expect(rescueNext(rt)).toBe(1)
    rt.advance(64 * 60 * minute)
    expect(rescueNext(rt)).toBe(Infinity)
    expect(rescueView(rt, teamIds)).toMatchObject({ missing: [0], pending: 1, guards: 1, chased: false })
    expect(rt.g.siege.engaged).toBe(0)
    expect(rt.state.warehouse.items['repairkit-civ']).toBe(16)
    expect(rt.command('siege', { kind: 'rescue-dispatch', teamIds }).ok).toBe(true)
    expect(rescueView(rt).kind).toBe('rescue')
  })

  it('缺弹安全空返，成功返航前不重新出动，之后也不重复追击', () => {
    const rt = station(), { teamIds } = armed(rt)
    rt.state.warehouse.items['ammo-kinetic-l'] = 0
    rt.g.siege.orders.rescue = teamIds
    loss(rt)
    reconcileRescue(rt)
    const leg = rescueNext(rt)
    rt.advance(leg)
    expect(rescueView(rt)).toMatchObject({ phase: 'returning', aboard: 0 })
    rt.advance(leg)
    reconcileRescue(rt)
    expect(rescueView(rt)).toMatchObject({ chased: true, missing: [0], last: { kind: 'chase', count: 0 } })
    expect(rt.g.siege.assigned.rescue).toBeUndefined()
    expect(rt.g.siege.engaged).toBe(0)
  })

  it('营救战败后原处待救，队伍解除占用后可改委托工会', () => {
    const rt = station(), { teamIds, shipId } = crew(rt)
    loss(rt)
    rt.advance(20 * minute)
    expect(rt.command('siege', { kind: 'rescue-dispatch', teamIds }).ok).toBe(true)
    const outbound = reload(rt)
    outbound.advance(rescueNext(outbound))
    expect(outbound.g.siege.rescue.batch?.trip?.result?.outcome).toBe('defeat')
    const battle = reload(outbound)
    battle.advance(rescueNext(battle))
    expect(rescueView(battle)).toMatchObject({ phase: 'returning', guards: 1, aboard: 0 })
    const back = reload(battle)
    back.advance(rescueNext(back))
    expect(back.g.shipLocks[shipId]).toBeUndefined()
    expect(rescueView(back)).toMatchObject({ missing: [0], guards: 1, pending: 1, last: { kind: 'rescue', count: 0 } })
    expect(back.command('siege', quote(back)).ok).toBe(true)
    back.advance(60 * minute)
    expect(missingPeople(back.g)).toEqual([])
    expect(back.g.security.sources[1].cleared).toBe(false)
    expect(back.g.siege.wins).toBe(0)
  })

  it('清剿与追击同刻到达时，空舱各自接人，不重打或重复记人', () => {
    const rt = station(80, true), fast = crew(rt), clearing = crew(rt)
    loss(rt)
    room(rt, fast.shipId, 250)
    expect(rescueCommand(rt, { kind: 'rescue-dispatch', teamIds: fast.teamIds }).ok).toBe(true)
    const s = rt.g.security
    s.clockMs += rescueNext(rt)
    s.sources[1].cleared = true
    s.mission2 = { id: ++s.sequence, kind: 'clear', sourceId: s.sources[1].id, phase: 'returning', completed: true,
      paused: false, teamIds: clearing.teamIds, shipIds: [clearing.shipId], progressMs: 0, durationMs: 5 * minute, stopped: false }
    reconcileRescue(rt)
    const b = rt.g.siege.rescue.batch!
    expect(b.trip?.aboard).toEqual([0, 1])
    expect(b.clear?.people).toEqual([3, 4])
    expect(cleanRescue(rt.g.siege.rescue, rt.g)).toEqual(rt.g.siege.rescue)
    expect(rt.g.siege.engaged).toBe(0)
    s.clockMs += rescueNext(rt)
    delete s.mission2
    reconcileRescue(rt)
    expect(missingPeople(rt.g)).toEqual([])
    expect(stationProsperity(rt).residents).toBe(80)
    expect(rt.state.warehouse.items['repairkit-civ']).toBe(16)
  })

  it('据点已清可分趟接回，每趟按单舰完整的百立方米预留舱位', () => {
    const rt = station(80, true), { teamIds, shipId } = crew(rt)
    loss(rt)
    rt.g.security.sources[1].cleared = true
    room(rt, shipId, 250)
    reconcileRescue(rt)
    for (const missing of [[3, 4], []]) {
      const v = rescueView(rt, teamIds)
      expect(v).toMatchObject({ guards: 0, seats: 2 })
      expect(rescueCommand(rt, { kind: 'rescue-dispatch', teamIds }).ok).toBe(true)
      for (const phase of ['outbound', 'returning']) {
        expect(rescueView(rt)).toMatchObject({ phase, remainingMs: v.legMs })
        rt.g.security.clockMs += rescueNext(rt)
        reconcileRescue(rt)
      }
      expect(missingPeople(rt.g)).toEqual(missing)
    }
    expect(rt.g.siege.engaged).toBe(0)
  })

  it('清剿队只退还实际带走的人数，余下委托按期完成', () => {
    const rt = station(80, true), { shipId, teamIds } = crew(rt)
    loss(rt)
    expect(rescueCommand(rt, quote(rt)).ok).toBe(true)
    const s = rt.g.security
    room(rt, shipId, 150)
    s.sources[1].cleared = true
    s.mission = { id: ++s.sequence, kind: 'clear', sourceId: s.sources[1].id, phase: 'returning', completed: true,
      paused: false, teamIds, shipIds: [shipId], progressMs: 0, durationMs: 5 * minute, stopped: false }
    reconcileRescue(rt)
    reconcileRescue(rt)
    expect(rt.state.warehouse.items['repairkit-civ']).toBe(4)
    expect(rescueView(rt)).toMatchObject({ phase: 'guild', clearing: 1, pending: 0, missing: [0, 1, 3, 4] })
    expect(cleanRescue(rt.g.siege.rescue, rt.g)).toEqual(rt.g.siege.rescue)
    s.clockMs += 5 * minute
    delete s.mission
    reconcileRescue(rt)
    expect(missingPeople(rt.g)).toEqual([1, 3, 4])
    s.clockMs += 55 * minute
    reconcileRescue(rt)
    expect(missingPeople(rt.g)).toEqual([])
    expect(rt.state.warehouse.items['repairkit-civ']).toBe(4)
  })
})

describe('封港中的接人计划', () => {
  function shipping() {
    let open = false, location: 'source' | 'home' = 'home'
    const state = createStationPopulation()
    const host: PopulationHost = {
      canDepart: () => open, reception: () => ({ ready: true, capacity: 6 }),
      sourceKnown: () => true, dispatchUnlocked: () => true, available: () => 500,
      ship: () => ({ available: true, auxiliary: true, location, freeM3: 100 }),
      claimShip: vi.fn(() => true), releaseShip: (_, to) => { location = to },
      take: vi.fn(() => true), give: vi.fn(),
    }
    return { state, host, port: (value: boolean) => { open = value }, source: () => { location = 'source' } }
  }

  it('不新发、不续运、不撤销，已出发的一趟可完成', () => {
    const { state, host, port } = shipping()
    expect(stationPopulationCommand(state, host, { kind: 'start', shipId: 'ship', count: 2 })).toEqual({ ok: false, reason: 'busy' })
    expect(stationPopulationView(state, host)).toMatchObject({ departureBlocked: true, plan: undefined })
    expect(host.claimShip).not.toHaveBeenCalled()
    port(true)
    expect(stationPopulationCommand(state, host, { kind: 'start', shipId: 'ship', count: 2 }).ok).toBe(true)
    advanceStationPopulation(state, host, 2 * minute)
    port(false)
    advanceStationPopulation(state, host, 64 * 60 * minute)
    expect(stationPopulationView(state, host)).toMatchObject({ residents: 1, plan: { remaining: 1 } })
    expect(host.take).toHaveBeenCalledTimes(1)
    port(true)
    advanceStationPopulation(state, host, 60 * minute)
    expect(stationPopulationView(state, host).residents).toBe(2)
    expect(host.take).toHaveBeenCalledTimes(2)
  })

  it('允许空船回站，不在封港时按缺口缩减计划，手动停止有效', () => {
    const { state, host, source } = shipping()
    source()
    state.plan = { byGap: true, shipId: 'ship', remaining: 3, stopped: false }
    reconcileStationPopulation(state, host)
    expect(state.trip?.phase).toBe('empty-home')
    advanceStationPopulation(state, host, 2 * minute)
    expect(state.trip).toBeUndefined()
    expect(state.plan?.remaining).toBe(3)
    expect(host.take).not.toHaveBeenCalled()
    expect(stationPopulationCommand(state, host, { kind: 'stop' })).toEqual({ ok: true })
    expect(state.plan).toBeUndefined()
  })
})
