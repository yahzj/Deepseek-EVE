import { describe, expect, it } from 'vitest'
import { buildSimContext } from '../../data/src'
import { gameFixture } from '../../../tools/player-station-game/fixture'
import { stationBackupName, stationBackupStamp, stationBackupTime } from '../../../apps/desktop/src/shared/stationBackup'
import { PlayerStationGameRuntime } from '../src/playerStation/gameRuntime'
import { cleanFrontier } from '../src/playerStation/frontierSave'
import { frontierView } from '../src/playerStation/frontier'
import { flightHeld, delayFlight } from '../src/playerStation/frontierRoutes'
import { loadSaveFile, serializeSaveFile } from '../src/save'

const ctx = buildSimContext(), hour = 3_600_000
const reload = (rt: PlayerStationGameRuntime) =>
  new PlayerStationGameRuntime(loadSaveFile(serializeSaveFile(rt.state)).state, ctx)

function traffic(crew = false) {
  const seed = gameFixture(crew ? 'crew' : 'ready')
  if (!('minerId' in seed) || !seed.minerId) throw new Error('合成档缺矿船')
  const { state, minerId } = seed
  const game = state.playerStation!
  game.training.qualifications[1] = 'engineer'
  game.training.qualifications[2] = 'engineer'
  const rt = new PlayerStationGameRuntime(state, ctx)
  const belt = rt.belts().find(b => rt.miningHost.params(minerId, b.id))
  expect(rt.command('mining', { kind: 'assign', shipId: minerId, personIndex: 1, beltId: belt!.id })).toEqual({ ok: true })
  return rt
}

describe('真实矿运、侦察与城防跨档联动', () => {
  it('首见不扣物资。不同载货航次推进情报，整段离线与多次读档的仓库、计时、账本相同', () => {
    const rt = traffic(), split = reload(rt)
    const initial = structuredClone(rt.state.warehouse.items)
    rt.advance(8 * hour)
    split.advance(30 * 60_000)
    expect(split.g.frontier.reports.map(r => r.outcome)).toEqual(['sighting'])
    expect(split.g.frontier.totals).toMatchObject({ loot: {}, spent: {} })
    const mid = reload(split)
    for (let i = 0; i < 90; i++) mid.advance(5 * 60_000)
    const back = reload(mid)
    expect(back.g.frontier).toEqual(rt.g.frontier)
    expect(back.g.mining).toEqual(rt.g.mining)
    expect(back.state.warehouse.items).toEqual(rt.state.warehouse.items)
    expect(back.g.frontier.reports.some(r => r.action === 4 && r.outcome === 'evaded')).toBe(true)
    expect(back.g.frontier.director.bases[1].position).toBeDefined()
    expect(back.g.frontier.totals.loot).toEqual({})
    expect(back.g.population.people.filter(p => p.status === 'resident')).toHaveLength(6)
    expect(back.g.station.cells).toHaveLength(9)
    for (const [id, qty] of Object.entries(initial)) expect(back.state.warehouse.items[id]).toBeGreaterThanOrEqual(qty)
  }, 30000)

  it('双线相隔一秒遇袭，各自避让五分钟，读档不会提前解锁先遇袭的航次', () => {
    const rt = traffic()
    const g = rt.g
    const mine = g.frontier.flights[0]
    expect(mine.key).toMatch(/^mine:/)
    delayFlight(g, mine.id)
    rt.advance(1000)
    const cargo = { id:'v' + (++g.frontier.serial), key:'trade:1', at:g.security.clockMs }
    g.frontier.flights.push(cargo)
    delayFlight(g, cargo.id)
    const back = reload(rt)
    expect(flightHeld(back.g, 'mine')).toBe(true)
    expect(flightHeld(back.g, 'trade')).toBe(true)
    expect(frontierView(back).delayMs).toBe(300000)
    back.advance(299999 - 1000)
    expect(flightHeld(back.g, 'mine')).toBe(true)
    back.advance(1)
    expect(flightHeld(back.g, 'mine')).toBe(false)
    expect(frontierView(back).delayMs).toBe(1000)
    back.advance(1000)
    expect(back.g.frontier.delays).toBeUndefined()
  })

  it('避让只冻结受袭岗位，读档后到点恢复工作，不扣第二份料', () => {
    const rt = traffic()
    Object.assign(rt.state.warehouse.items, { 'min-tritanium': 5000, 'min-pyerite': 5000, 'min-mexallon': 5000, 'min-isotope': 5000 })
    expect(rt.command('manufacturing', {kind:'assign', personIndex:2, cellIndex:5, blueprintId:'bp-part-circuit', batches:10}).ok).toBe(true)
    rt.g.frontier.disruption = { service: 'industry', until: rt.g.security.clockMs + 300000 }
    const mid = reload(rt)
    const runs = structuredClone(mid.g.manufacturing.runs)
    mid.advance(299999)
    expect(mid.g.manufacturing.runs).toEqual(runs)
    expect(frontierView(mid).delayMs).toBe(1)
    const back = reload(mid)
    back.advance(1001)
    expect(back.g.frontier.disruption).toBeUndefined()
    expect(back.g.manufacturing.runs[0].progressMs).toBeGreaterThan(0)
    expect(back.state.warehouse.items['min-tritanium']).toBe(rt.state.warehouse.items['min-tritanium'])
  })

  it('旧经营档升级前可定位原件，清掉的来源不补货、不再来袭、不补发接触', () => {
    const rt = traffic()
    const file = JSON.parse(serializeSaveFile(rt.state))
    const stamp = file.savedAtWallMs
    const station = file.state.playerStation
    delete station.frontier
    for (const source of station.security.sources) source.cleared = true
    const old = JSON.stringify(file)
    expect(stationBackupStamp(old)).toBe(stamp)
    const name = stationBackupName(stamp, 1, old)
    expect(name).toBe(`save-station-frontier-${stamp}-1.json`)
    expect(stationBackupTime(name)).toBe(stamp)
    const back = new PlayerStationGameRuntime(loadSaveFile(old).state, ctx)
    back.advance(9 * hour)
    expect(stationBackupStamp(serializeSaveFile(back.state))).toBeUndefined()
    expect(frontierView(back).secured).toBe(true)
    expect(back.g.frontier.director.bases.every(b => b.cleared && !b.ships && !Object.keys(b.stock).length)).toBe(true)
    expect(back.g.frontier.reports).toEqual([])
    expect(back.g.association?.contacted).toBeFalsy()
    expect(reload(back).g.frontier).toEqual(back.g.frontier)
  }, 20000)

  it('查明前哨后单独封锁，战前撤回不计，满编反扑四波只发生一次', () => {
    const rt = traffic(true)
    const patrol = { kind: 'start', missionKind: 'patrol', teamIds: [rt.g.crew.teams[0].id], sourceId: 'ano-pirate-post' }
    const seal = { ...patrol, interdict: true }
    expect(rt.command('security', seal).ok).toBe(false)
    expect(rt.command('security', patrol).ok).toBe(true)
    rt.advance(hour / 2)
    expect(rt.g.security.sources[1].surveyed).toBe(true)
    expect(rt.command('security', seal).ok).toBe(true)
    rt.advance(1000)
    expect(rt.command('security', { kind: 'stop' }).ok).toBe(true)
    rt.advance(6 * 60_000)
    expect(rt.g.frontier.cutId).toBe(0)
    expect(rt.command('security', seal).ok).toBe(true)
    rt.advance(hour / 4)
    const mid = reload(rt)
    expect(mid.g.security.mission?.interdict).toBe(true)
    mid.advance(hour / 2)
    expect(mid.g.frontier.cutId).toBeGreaterThan(0)
    expect(mid.command('security', seal).ok).toBe(false)
    const back = reload(mid)
    back.advance(8 * hour)
    const waves = back.g.frontier.reports.filter(r => r.action === 15)
    expect(waves.map(r => r.ships).reverse()).toEqual([8, 8, 10, 10])
    expect(back.g.frontier.totals.loot).toEqual({})
    expect(back.g.frontier.director.lastCut).toBe(back.g.frontier.cutId)
    expect(reload(back).g.frontier).toEqual(back.g.frontier)
  }, 30000)

  it('拒绝凭空增加军需、伪造航次或以超长故障锁住经营', () => {
    const { g } = traffic()
    const copy = () => structuredClone(g.frontier)
    const stock = copy()
    stock.director.bases[1].stock['part-lens']++
    const flight = copy()
    flight.flights[0].id = 'v999'
    const delay = copy()
    delay.disruption = { service: 'warning', until: g.security.clockMs + 300001 }
    for (const invalid of [stock, flight, delay]) expect(() => cleanFrontier(invalid, g.security)).toThrow()
  })
})
