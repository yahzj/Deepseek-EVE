import { describe, expect, it } from 'vitest'
import { buildSimContext } from '../../data/src/index'
import { createInitialState } from '../src/state'
import { addShipToFleet } from '../src/fleetBook'
import { adjustDroneLoad, fitModule } from '../src/equipment'
import { createPlayerStationGame } from '../src/playerStation/gameSave'
import { stationCrewCommand, type StationCrewHost } from '../src/playerStation/crew'
import { CREW_DRILLS, runCrewDrill, type CrewDrill, type DrillLoadout } from '../src/playerStation/crewDrill'

const ctx = buildSimContext()
const host: StationCrewHost = {
  residents: () => [1, 2, 3], personAvailable: () => true, ready: () => true, trainingReady: () => true,
  ship: () => ({ tier: 1, available: true, home: true, trainingTags: ['fire-control'] }),
  claimShip: () => true, releaseShip: () => {}, teamAvailable: () => true,
}

function fixture() {
  const state = createInitialState({ seed: 35, nowWallMs: 0 })
  const shipId = state.shipId = addShipToFleet(state, 'sh-hammerhead')
  const g = state.playerStation = createPlayerStationGame()
  expect(stationCrewCommand(g.crew, host, { kind: 'create', name: 'A', shipId, tier: 3 }).ok).toBe(true)
  const team = g.crew.teams[0]
  const run = (id: CrewDrill['id'], source: DrillLoadout = 'current') => runCrewDrill(state, ctx, team.id, id, source)
  const report = (id: CrewDrill['id'], source: DrillLoadout = 'practice') => {
    const result = run(id, source)
    if (!result.ok) throw Error(id + ' ' + result.reason)
    return result
  }
  const fit = (...modules: string[]) => {
    for (const module of modules) {
      state.moduleBay[module] = 1
      expect(fitModule(state, module, ctx, { shipId }).ok).toBe(true)
    }
  }
  const load = (drone: string) => {
    state.warehouse.items[drone] = 1
    expect(adjustDroneLoad(state, ctx, drone, 1, shipId).ok).toBe(true)
  }
  return { state, team, fit, load, run, report }
}

describe('free crew drills', () => {
  it('provides two distinct encounters for each of the seven duties, without any live ship or progression', () => {
    const { state, team, report, run } = fixture()
    expect(new Set(CREW_DRILLS.map(d => d.id)).size).toBe(14)
    const categories = new Set(CREW_DRILLS.map(d => d.category))
    expect(categories.size).toBe(7)
    for (const category of categories) {
      const pair = CREW_DRILLS.filter(d => d.category === category)
      expect(pair.map(d => d.alternate)).toEqual([false, true])
      expect(pair[0].scene).not.toBe(pair[1].scene)
    }
    delete team.shipId
    expect(run('finish')).toEqual({ ok: false, reason: 'ship' })
    const before = structuredClone(state)
    for (const { id } of CREW_DRILLS) {
      const result = report(id)
      expect(result.enabled, id).toBe(false)
      expect(result.equipped.length).toBeGreaterThan(0)
      expect(result.current.activations).toBe(0)
      expect(report(id)).toEqual(result)
    }
    expect(state).toStrictEqual(before)
    team.archived = true
    expect(run('escape', 'practice')).toEqual({ ok: false, reason: 'team' })
    expect(runCrewDrill(state, ctx, 'missing', 'escape')).toEqual({ ok: false, reason: 'team' })
  })

  it('changes opening order and keeps the heavy shot on the wounded ship if the opening misses', () => {
    const { report } = fixture()
    const { current, comparison, equipped } = report('finish')
    expect(current.observation).toMatchObject({ shots: [{ weapon: equipped[0], target: 1 }, { target: 1 }], destroyed: false })
    expect(comparison).toMatchObject({ activations: 1, observation: {
      shots: [{ weapon: equipped[1], target: 2, hit: true, damage: 3 }, { weapon: equipped[0], target: 1 }], destroyed: true,
    } })
    expect(report('miss').comparison.observation).toMatchObject({
      shots: [{ target: 2, hit: false, damage: 0 }, { target: 2, hit: true, damage: 3 }], destroyed: true,
    })
  })

  it('breaks the web and restores the distance order, but a short-range weapon loses its shot', () => {
    const { report } = fixture()
    for (const id of ['escape', 'reach'] as const) {
      const { current, comparison } = report(id)
      expect(current.observation).toMatchObject({ caught: true, released: false, firing: true })
      expect(comparison).toMatchObject({ activations: 1, observation: {
        caught: true, released: true, restored: true, firing: id === 'escape',
      } })
      const obs = comparison.observation
      if (obs.kind !== 'maneuver') throw Error(id)
      expect(obs.reach >= obs.distance).toBe(obs.firing)
    }
  })

  it('conserves a kit only when there is no urgent rescue requiring the surplus', () => {
    const { report, team } = fixture()
    const first = report('conserve')
    expect(first.current.observation).toMatchObject({ kits: 1, missing: 4, repaired: 4 })
    expect(first.comparison.observation).toMatchObject({ kits: 0, repaired: 4, aid: 0 })
    team.skills = ['bulkhead-watch']
    const rescue = report('rescue')
    expect(rescue.current.observation).toMatchObject({ kits: 0, repaired: 4, aid: 0 })
    expect(rescue.comparison.observation).toMatchObject({ kits: 1, repaired: 4, aid: 8 })
    team.skills.push('surplus-routing')
    expect(report('rescue').current).toEqual(rescue.comparison)
    expect(report('rescue').comparison).toEqual(rescue.current)
  })

  it('dispatches repair drones first unless mastery can rely on existing repair support', () => {
    const { report, team } = fixture()
    const repair = report('repair')
    expect(repair.current.observation).toMatchObject({ first: 'fighter', aid: 0 })
    expect(repair.comparison.observation).toMatchObject({ first: 'repair', aid: 20, damage: 0 })
    team.skills = ['drone-coordination']
    team.career = { sorties: 3, battles: 1, mastered: [...team.skills], disabled: [...team.skills], proven: [] }
    const trial = report('intercept')
    expect(trial.enabled).toBe(false)
    expect(trial.current.observation).toMatchObject({ first: 'repair', destroyed: false })
    expect(trial.comparison).toMatchObject({ masteries: 1, observation: {
      first: 'fighter', damage: 4, support: 20, aid: 0, destroyed: true,
    } })
    team.career.disabled = []
    const trained = report('intercept')
    expect(trained.enabled).toBe(true)
    expect(trained.current).toEqual(trial.comparison)
    expect(trained.comparison).toEqual(trial.current)
    expect(team.career.proven).toEqual([])
  })

  it('targets a known web source and does not invent one for anonymous interference', () => {
    const { report } = fixture()
    const trace = report('trace')
    expect(trace.current.observation).toMatchObject({ shots: [{ target: 1 }] })
    expect(trace.comparison).toMatchObject({ activations: 1, observation: { shots: [{ target: 2 }] } })
    expect(report('noise').comparison).toMatchObject({ activations: 0, observation: { shots: [{ target: 1 }] } })
  })

  it('redirects genuine repair overflow only after the owner is full', () => {
    const { report } = fixture()
    const share = report('share')
    expect(share.current.observation).toMatchObject({ kits: 1, repaired: 6, aid: 0 })
    expect(share.comparison.observation).toMatchObject({ kits: 1, repaired: 6, aid: 7 })
    const shortfall = report('shortfall')
    expect(shortfall.comparison).toEqual(shortfall.current)
    expect(shortfall.current.observation).toMatchObject({ repaired: 20, aid: 0 })
  })

  it('diverts only one group when another ship cannot fight back', () => {
    const { report } = fixture()
    expect(report('respond').comparison).toMatchObject({ activations: 1,
      observation: { shots: [{ target: 2 }, { target: 1 }], destroyed: true } })
    expect(report('independent').comparison).toMatchObject({ activations: 0,
      observation: { shots: [{ target: 1 }, { target: 1 }], destroyed: false } })
  })

  it('does not silently substitute practice modules for missing or unsuitable equipment', () => {
    const { run, fit, load, report, team } = fixture()
    expect(run('finish')).toEqual({ ok: false, reason: 'weapon' })
    fit('mod-turret-kin-2')
    expect(run('miss')).toEqual({ ok: false, reason: 'pair' })
    expect(report('reach', 'current').comparison.observation).toMatchObject({ firing: true })
    expect(report('reach').comparison.observation).toMatchObject({ firing: false })
    fit('mod-turret-kin-1')
    team.skills.push('target-reading')
    expect(run('finish')).toMatchObject({ enabled: true, current: { activations: 1 }, comparison: { activations: 0 } })
    expect(run('share')).toEqual({ ok: false, reason: 'repair' })
    fit('mod-hullrep-1')
    expect(run('conserve')).toEqual({ ok: false, reason: 'free' })
    load('drone-scout')
    expect(run('repair')).toEqual({ ok: false, reason: 'drones' })
  })

  it('keeps inventory, ammo, RNG, fleet, deployment, crew and log identical after every real-loadout comparison', () => {
    const { fit, load, report, state, team } = fixture()
    fit('mod-turret-kin-2', 'mod-turret-kin-1', 'mod-hullrep-1', 'mod-lair-armor-c')
    load('drone-scout')
    load('drone-repair-mil')
    team.skills = [...new Set(CREW_DRILLS.map(d => d.skillId))]
    team.career = { sorties: 6, battles: 3, mastered: ['drone-coordination'], disabled: [], proven: [] }
    team.activity = 'guard'
    state.warehouse.items = {}
    state.resupplyFromWarehouse = false
    const before = structuredClone(state)
    for (const { id } of CREW_DRILLS) {
      const result = report(id, 'current')
      expect(result.enabled, id).toBe(true)
      expect(result.loadout).toBe('current')
      expect(report(id, 'current')).toEqual(result)
    }
    expect(report('intercept', 'current').current.masteries).toBe(1)
    expect(report('share', 'current').current).toMatchObject({ activations: 0, otherSkills: ['bulkhead-watch'],
      observation: { kits: 0, aid: 0, repaired: 6 } })
    expect(report('rescue', 'current').current.observation).toMatchObject({ kits: 1, aid: 8 })
    expect(report('share').current.observation).toMatchObject({ kits: 1, aid: 7 })
    expect(state).toStrictEqual(before)
  })
})
