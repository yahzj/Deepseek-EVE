import { describe, expect, it } from 'vitest'
import { buildSimContext } from '@whale/data'
import { createInitialState } from '../src/state'
import { addShipToFleet } from '../src/fleetBook'
import { addModule, fitModule } from '../src/equipment'
import { CREW_QUALIFICATION_MS, stationCrewCommand } from '../src/playerStation/crew'
import { PlayerStationGameRuntime as Runtime } from '../src/playerStation/gameRuntime'
import { cleanPlayerStationGame, createPlayerStationGame } from '../src/playerStation/gameSave'
import { noteJointReturn, warNext, warView } from '../src/playerStation/siegeWar'

const ctx = buildSimContext()
const minute = 60_000, hour = 60 * minute

function station() {
  const state = createInitialState({ nowWallMs: 0, seed: 20261224 })
  state.exploredGalaxies = [...ctx.galaxies.keys()]
  const g = state.playerStation = createPlayerStationGame()
  g.active = g.discovered = g.station.built = true
  g.research.archives['station-warning'] = { completed: true, progressMs: hour }
  g.research.archives['station-power-2'] = { completed: true, progressMs: 2 * hour }
  g.research.archives['station-life-2'] = { completed: true, progressMs: 2 * hour }
  g.development.levels = { 0: 2, 1: 2, 4: 2, 5: 2, 6: 2, 7: 2 }
  const cells = ['power', 'power', 'service', 'warning', 'life-support', 'life-support', 'life-support', 'life-support'] as const
  g.station.cells = cells.map((kind, cellIndex) => ({ kind, cellIndex, enabled: true }))
  for (let i = 0; i < 40; i++) g.population.people[i] = { status: 'resident', receiveMs: 2 * minute }
  const rt = new Runtime(state, ctx)
  expect(rt.ready()).toBe(true)
  rt.advance(6 * hour)
  const d = g.frontier.director
  g.security.sequence = g.rewardedReportId = g.frontier.cutId = 1
  g.frontier.serial = 6
  Object.assign(d, { sequence: 6, through: 6, scoutAt: 6 * hour, lastAction: 3, repeats: 2 })
  for (const base of d.bases.slice(1)) {
    base.position = { action: 2, source: 1, at: 3 * hour, trip: { id: 'v4', kind: 'mission', route: 'local' } }
    base.defenses = [4, 5].map(i => ({
      source: 1, at: i * hour, action: 3, trip: { id: 'v' + (i + 1), kind: 'mission', route: 'local' },
    }))
  }
  return rt
}

function mobilized() {
  const rt = station(), { g } = rt
  Object.assign(g.frontier.director, {
    sequence: 7, lastCut: 1, lastRisk: 15, lastJoint: 15, lastAction: 15, riskAt: 7 * hour, jointAt: 11 * hour, repeats: 1,
  })
  noteJointReturn(g)
  return new Runtime(rt.state, { ...ctx, stationSiegeSimulation: true })
}

function reload(rt: Runtime, context = rt.ctx) {
  const state = structuredClone(rt.state)
  state.playerStation = cleanPlayerStationGame(JSON.parse(JSON.stringify(rt.g)))
  const next = new Runtime(state, context)
  next.validateContext()
  return next
}

describe('station clock and war integration', () => {
  it('records a successful action 15 report after the real raid has closed the port', () => {
    const rt = station()
    rt.advance(0)
    expect(rt.g.frontier.director.active?.action).toBe(15)
    rt.advance(2 * minute)
    expect(rt.g.frontier.director.active?.phase).toBe('return')
    expect(rt.g.siege.closed).toBe(true)
    expect(warView(rt).joint).toBe(false)
    const returning = reload(rt)
    returning.advance(5 * minute)
    const restored = reload(returning)
    expect(restored.g.frontier.director.active).toBeUndefined()
    expect(restored.g.siege.closed).toBe(true)
    expect(warView(restored)).toMatchObject({ phase: 'idle', joint: true, strategic: true, located: true, reports: 2 })
    expect(warNext(restored)).toBe(Infinity)
  })

  it('preserves the pre-battle clock and charges no supplies over 64 effective hours without authorization', () => {
    const rt = mobilized(), { g } = rt
    const stock = structuredClone(rt.state.warehouse.items)
    rt.advance(30 * minute - 1)
    expect(warNext(rt)).toBe(1)
    expect(g.siege.critical).toBe(false)
    const saved = reload(rt)
    saved.advance(1)
    expect(saved.g.siege).toMatchObject({ critical: false, closed: true, incidents: 1, spent: {}, engaged: 0,
      war: { outcome: 'defeat', deployed: 0, destroyed: 0, landed: 2, heavy: true, light: true } })
    const incident = structuredClone(saved.g.siege.incident)
    expect(warNext(saved)).toBe(24 * hour)
    saved.advance(64 * hour)
    const restored = reload(saved)
    expect(restored.g.siege.incident).toEqual(incident)
    expect(restored.g.siege.incidents).toBe(1)
    expect(restored.state.warehouse.items).toEqual(stock)
    expect(warNext(restored)).toBe(Infinity)
  })

  it('holds the real station guard and reloads an in-progress encounter without charging its ammunition twice', () => {
    const rt = mobilized(), { state, g } = rt
    for (const skill of ctx.skills.values()) state.skills.trained[skill.id] = 5
    const shipId = addShipToFleet(state, 'sh-hammerhead')
    expect(stationCrewCommand(g.crew, rt.crewHost, { kind: 'create', shipId }).ok).toBe(true)
    const team = g.crew.teams.at(-1)!
    Object.assign(team, { activity: 'idle', qualificationMs: CREW_QUALIFICATION_MS })
    addModule(state, 'mod-turret-kin-1', 3)
    for (let i = 0; i < 3; i++) expect(fitModule(state, 'mod-turret-kin-1', ctx, { shipId }).ok).toBe(true)
    state.warehouse.items['ammo-kinetic-l'] = 5000
    expect(rt.command('security', { kind: 'guard', teamIds: [team.id] })).toMatchObject({ ok: true })
    expect(rt.command('siege', { kind: 'orders', orders: { ...g.siege.orders, auto: true } })).toMatchObject({ ok: true })
    const alternate=reload(rt)
    alternate.state.rng.seed=12345
    alternate.state.rng.count+=777
    rt.advance(30 * minute)
    // 离线时市场和矿船推进的顺序与在线不同，攻城战果不能跟着全局随机数变化。
    alternate.advance(30 * minute)
    expect(alternate.g.siege).toEqual(g.siege)
    expect(g.siege).toMatchObject({ critical: true, engaged: 1, war: { phase: 'front', deployed: 8, destroyed: 0 } })
    expect(g.siege.war.fronts[0].fight?.shipIds).toEqual([shipId])
    const ammo = state.warehouse.items['ammo-kinetic-l']
    expect(ammo).toBeLessThan(5000)
    const elapsed = warNext(rt)
    const loaded = reload(rt, ctx)
    expect(loaded.command('security', { kind: 'unguard' }).ok).toBe(false)
    loaded.advance(elapsed - 1)
    expect(loaded.state.warehouse.items['ammo-kinetic-l']).toBe(ammo)
    loaded.advance(1)
    rt.advance(elapsed)
    expect(loaded.g.siege).toEqual(rt.g.siege)
    expect(loaded.state.warehouse.items).toEqual(rt.state.warehouse.items)
    expect(reload(loaded).g.siege).toEqual(loaded.g.siege)
    loaded.advance(64 * hour)
    rt.advance(64 * hour)
    expect(loaded.g.siege).toEqual(rt.g.siege)
    expect(reload(loaded).g.siege.war).toMatchObject({ phase: 'idle', sequence: 1 })
  })
})
