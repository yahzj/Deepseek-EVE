import { describe, expect, it, vi } from 'vitest'
import { buildSimContext } from '@whale/data'
import { createInitialState, haltActivityForSwitch, HOME_GALAXY_ID, shipLockedReason, type GameState } from '../src/state'
import { addShipToFleet } from '../src/fleetBook'
import { advanceGame } from '../src/engine'
import { simulateOffline } from '../src/simulation'
import { loadSaveFile, serializeSaveFile, SaveError } from '../src/save'
import { PlayerStationGameRuntime } from '../src/playerStation/gameRuntime'
import { BODY_TRIP_LIMIT, PLAYER_STATION_BODY_BILL as bill, PLAYER_STATION_GALAXY_ID } from '../src/playerStation/rules'
import { returnBodyFleet, startBodyFleet, stopBodyFleet } from '../src/playerStation/bodyFleet'
import { commandBudgetOf } from '../src/combat/command/rules'
import { applyActivityGate, gateMainActivityHandoff, haltCurrentActivity, mainActivityOf } from '../src/activityGate'
import { shipActuallyDocked } from '../src/shipActionPolicy'
import { changeShip, lockShip } from '../src/shipyard'
import { freeCargoM3Of, unloadCargoOfShipToWarehouse, unloadShipCargo } from '../src/inventory'
import { startMining } from '../src/mining'
import { shortestTravelMinutes, travelLegMs } from '../src/travel'
import { cancelSiteDeliverTrip, startSiteDeliverTrip } from '../src/location'
import { UNDOCK_MS } from '../src/departure'
import { collectExposures } from '../src/encounters/presence'
import { spawnIndustrialEncounter } from '../src/encounters/industrial'
import { retreatEncounterBattle } from '../src/encounters/commands'
import { settleEncounterBattle } from '../src/encounters/outcome'
import { constructionExposure } from '../src/encounters/travelExposure'

const data = buildSimContext()
const metal = 'min-tritanium'
const reload = (s: GameState) => loadSaveFile(serializeSaveFile(s, 0)).state
const flight = (s: GameState) => s.transit.delivery!.construction!
const remaining = (s: GameState) => s.transit.finishAtGameMs - s.gameMs
const launch = (rt: PlayerStationGameRuntime, repeat = false) => rt.command('delivery', { target: 'body', fleet: true, repeat })
function setup(models = ['sh-falconet', 'whale-king'], port: string | null = null) {
  const ctx = { ...data, balance: structuredClone(data.balance), stationPreview: true }
  ctx.balance.events.enabled = false
  const s = createInitialState({ nowWallMs: 0, seed: 20261228 })
  s.exploredGalaxies = [...ctx.galaxies.keys()]
  s.fleet = {}
  const ids = models.map(model => addShipToFleet(s, model))
  s.shipId = ids[0]
  s.preparationSquads = { combat: [...ids] }
  s.standingsEarned = { dsi: 100 }
  for (const id of ['fleet-command-basic', 'fleet-command-coordination', 'fleet-command-integration']) s.skills.trained[id] = 5
  if (port) {
    s.dockedSite = port
    s.stationSites[port] = { stage: ctx.stations.get(port)!.tiers.length, delivered: {} }
  }
  s.warehouse.items = { ...bill }
  const rt = new PlayerStationGameRuntime(s, ctx)
  expect(rt.command('activate', {}).ok).toBe(true)
  expect(rt.command('station', { kind: 'approve' }).ok).toBe(true)
  return { s, ctx, rt, ids }
}

function engage(rt: PlayerStationGameRuntime) {
  const { state, ctx } = rt
  const card = [...ctx.anomalies.values()].find(a => !a.hidden && a.region !== 'inv' && (ctx.galaxies.get(a.galaxyId)?.security ?? 1) < 0)!
  expect(spawnIndustrialEncounter(state, ctx, { galaxyId: card.galaxyId, shipId: state.shipId, kind: '停留' })).toBe(true)
  expect(state.encounter.pirate?.activity).toBe('hauling')
  expect(state.encounter.pirate?.fleet.shipIds).toEqual(state.combatEscort?.shipIds)
  return state.encounter.battle!
}

describe('主控建站运输', () => {
  it('原港真实离港，按最慢舰航程逐舰装卸，空载护航同样占用，跨两端点精确开工', () => {
    const { s, ctx, rt, ids } = setup(['sh-falconet', 'whale-king', 'sh-shrike'], 'site-redring')
    const origin = ctx.stations.get(s.dockedSite!)!.galaxyId
    const minutes = shortestTravelMinutes(ctx, origin, PLAYER_STATION_GALAXY_ID)
    const times = ids.map(id => travelLegMs(s, ctx, minutes, id))
    expect(Math.max(...times)).toBeGreaterThan(Math.min(...times))
    rt.g.station.bodyMaterials = { ...bill, [metal]: bill[metal] - 91 }
    s.fleet[ids[1]].cargo = { [metal]: 41, 'min-pyerite': 7 }
    expect(launch(rt, true)).toEqual({ ok: true })
    expect(s.stationSupply).toBeUndefined()
    expect(s.transit.legMs).toBe(Math.max(...times))
    expect(remaining(s)).toBe(UNDOCK_MS + Math.max(...times))
    expect(s.departure).toMatchObject({ kind: 'siteDeliver', fromGalaxy: origin, fromSite: 'site-redring' })
    expect(s.combatEscort?.shipIds).toEqual(ids)
    expect(flight(s).loads).toEqual([
      { shipId: ids[0], cargo: { [metal]: 50 }, loaded: { [metal]: 50 } },
      { shipId: ids[1], cargo: { [metal]: 41 }, loaded: {} },
      { shipId: ids[2], cargo: {}, loaded: {} },
    ])
    expect(s.warehouse.items[metal]).toBe(bill[metal] - 50)
    expect(s.fleet[ids[0]].cargo).toEqual({ [metal]: 50 })
    expect(rt.supplyView().incoming).toEqual({ [metal]: 91 })
    expect(collectExposures(s, ctx)).toEqual([])
    advanceGame(s, UNDOCK_MS - 1, ctx)
    const mid = reload(s)
    expect(mid.transit).toEqual(s.transit)
    expect(mid.departure).toEqual(s.departure)
    advanceGame(mid, remaining(mid) - 1, ctx)
    expect(mid.playerStation!.station.project).toBeUndefined()
    expect(mid.departure).toBeUndefined()
    advanceGame(mid, 1, ctx)
    expect(mid.playerStation!.station.project).toMatchObject({ kind: 'body', progressMs: 0 })
    expect(flight(mid)).toMatchObject({ trips: 1, repeat: false })
    expect(mid.transit.delivery?.phase).toBe('to-station')
    expect(mid.transit.toGalaxy).toBe(origin)
    expect(mid.fleet[ids[1]].cargo).toEqual({ 'min-pyerite': 7 })
    const back = reload(reload(mid))
    advanceGame(back, remaining(back) - 1, ctx)
    for (const id of ids) expect(shipActuallyDocked(back, ctx, id)).toBe(false)
    advanceGame(back, 1, ctx)
    expect(back.transit.delivery).toBeNull()
    expect(back.combatEscort).toBeUndefined()
    expect(back.dockedSite).toBe('site-redring')
    expect(back.fleet[ids[1]].cargo).toEqual({ 'min-pyerite': 7 })
    for (const id of ids) expect(shipActuallyDocked(back, ctx, id)).toBe(true)
  })

  it('出航前拒绝未建港、已占用舰、预算不足、野外和仓库提交失败，失败不留快照', () => {
    const { s, ctx, rt, ids } = setup()
    const before = structuredClone(s.warehouse)
    const blocked = () => {
      expect(startBodyFleet(rt, true).ok).toBe(false)
      expect(s.transit.active).toBe(false)
      expect(s.combatEscort).toBeUndefined()
      expect(s.warehouse).toEqual(before)
    }
    s.dockedSite = 'site-cinder'
    s.stationSites[s.dockedSite] = { stage: 1, delivered: {} }
    blocked()
    s.dockedSite = null
    s.awayGalaxy = HOME_GALAXY_ID
    blocked()
    s.awayGalaxy = null
    s.standingsEarned = { dsi: 0 }
    expect(commandBudgetOf(s, ctx, ids).ok).toBe(false)
    blocked()
    s.standingsEarned = { dsi: 100 }
    s.shipReturns[ids[1]] = { beltId: null, legMs: 100, phaseAccMs: 0 }
    blocked()
    delete s.shipReturns[ids[1]]
    vi.spyOn(rt.host, 'take').mockReturnValueOnce(false)
    blocked()
    expect(rt.command('delivery', { target: 'body', shipId: ids[1] }).ok).toBe(true)
    expect(launch(rt).ok).toBe(false)
    expect(s.combatEscort).toBeUndefined()
  })

  it('飞行期间拒绝活动切换、直接停工、换驾驶、卸货、重复派出和副船借用', () => {
    const { s, ctx, rt, ids } = setup()
    const spare = addShipToFleet(s, 'sh-falconet')
    expect(launch(rt).ok).toBe(true)
    advanceGame(s, UNDOCK_MS + 1000, ctx)
    const before = structuredClone(s.transit)
    expect(mainActivityOf(s)).toBe('siteDeliver')
    expect(gateMainActivityHandoff(s).action).toBe('reject')
    for (const next of ['mining', 'standby', 'expedition', 'siteDeliver', 'hauling', 'manufacturing', 'lab', 'wormholeScan'] as const)
      expect(applyActivityGate(s, next, ctx)?.ok).toBe(false)
    expect(haltCurrentActivity(s, ctx)).toBeNull()
    haltActivityForSwitch(s, 'siteDeliver')
    expect(startMining(s, [...ctx.belts.keys()][0], ctx).ok).toBe(false)
    expect(changeShip(s, spare, ctx).ok).toBe(false)
    expect(launch(rt).ok).toBe(false)
    expect(rt.command('delivery', { target: 'body', shipId: ids[1] }).ok).toBe(false)
    expect(startSiteDeliverTrip(s, ctx, 'site-redring').ok).toBe(false)
    for (const id of ids) {
      expect(shipLockedReason(s, id)).not.toBeNull()
      expect(unloadShipCargo(s, ctx, id)).toBe(0)
      expect(unloadCargoOfShipToWarehouse(s, ctx, id)).toBe(0)
    }
    expect(s.transit).toEqual(before)
    expect(s.combatEscort?.shipIds).toEqual(ids)
  })

  it('停止续趟只影响下一趟，重复出发重查库存，大步、离线及读档不多扣料', () => {
    const { s, ctx, rt } = setup(['sh-falconet'])
    expect(launch(rt, true).ok).toBe(true)
    const amount = flight(s).loads[0].cargo[metal]
    const round = remaining(s) + s.transit.legMs
    const offline = reload(s)
    simulateOffline(offline, 0, round + 100, ctx, round + 100)
    advanceGame(s, round - 1, ctx)
    expect(flight(s).trips).toBe(1)
    expect(s.transit.delivery?.phase).toBe('to-station')
    const back = reload(s)
    const drained = reload(s)
    drained.warehouse.items = {}
    advanceGame(drained, 1, ctx)
    expect(drained.transit.delivery).toBeNull()
    drained.warehouse.items = { ...bill }
    advanceGame(drained, round, ctx)
    expect(drained.transit.active).toBe(false)
    advanceGame(back, 101, ctx)
    expect(back.transit).toEqual(offline.transit)
    expect(back.warehouse.items).toEqual(offline.warehouse.items)
    expect(back.playerStation!.station).toEqual(offline.playerStation!.station)
    expect(flight(back)).toMatchObject({ repeat: true, trips: 1 })
    expect(back.departure?.progressMs).toBe(100)
    expect(new PlayerStationGameRuntime(back, ctx).command('delivery-stop', { fleet: true }).ok).toBe(true)
    expect(stopBodyFleet(back)).toBe(false)
    const end = reload(back)
    advanceGame(end, round * 2, ctx)
    expect(end.transit.active).toBe(false)
    expect(end.playerStation!.station.bodyMaterials).toEqual({ [metal]: 2 * amount })
    expect(end.warehouse.items[metal]).toBe(bill[metal] - 2 * amount)
  })

  it('中途折返仅飞已走距离，回到原港才退自动装载部分，旧取消入口不能瞬移', () => {
    const { s, ctx, rt, ids } = setup(undefined, 'site-cinder')
    s.fleet[ids[0]].cargo[metal] = 99
    expect(launch(rt, true).ok).toBe(true)
    const delta = Math.floor(s.transit.legMs / 4)
    advanceGame(s, UNDOCK_MS + delta, ctx)
    expect(cancelSiteDeliverTrip(s, ctx).ok).toBe(true)
    expect(remaining(s)).toBe(delta)
    expect(rt.supplyView().incoming).toEqual({})
    expect(s.transit.delivery!.phase).toBe('to-station')
    const back = reload(s)
    expect(returnBodyFleet(back, ctx).ok).toBe(true)
    advanceGame(back, delta - 1, ctx)
    expect(back.warehouse.items[metal]).toBeLessThan(bill[metal])
    expect(back.combatEscort?.shipIds).toEqual(ids)
    advanceGame(back, 1, ctx)
    expect(back.dockedSite).toBe('site-cinder')
    expect(back.warehouse.items).toEqual(bill)
    expect(back.fleet[ids[0]].cargo).toEqual({ [metal]: 99 })
    expect(back.playerStation!.station.bodyMaterials).toEqual({})
    expect(returnBodyFleet(back, ctx).ok).toBe(false)
  })
})

describe('主控建站存档与交付边界', () => {
  it('兼容旧船没有 defId、执勤中加收藏锁、连续重载，回原港时只退余料', () => {
    const { s, rt, ctx, ids } = setup(['sh-falconet', 'whale-king', 'sh-falconet'])
    for (const id of ids) delete s.fleet[id].defId
    rt.g.station.bodyMaterials = { ...bill, [metal]: bill[metal] - 160_000 }
    s.fleet[ids[1]].cargo[metal] = 42
    expect(launch(rt, true).ok).toBe(true)
    for (const id of ids) expect(lockShip(s, id, true, ctx).ok).toBe(true)
    const mid = reload(s)
    expect(mid.fleet[ids[2]].defId).toBe('sh-falconet')
    expect(mid.shipLocks).toEqual(s.shipLocks)
    mid.skills.trained['station-engineering'] = 1
    advanceGame(mid, remaining(mid), ctx)
    expect(mid.playerStation!.station.project!.spent[metal]).toBe(1_150_000)
    expect(flight(mid).loads.reduce((n, l) => n + (l.loaded[metal] ?? 0), 0)).toBe(100_000)
    expect(mid.warehouse.items[metal]).toBe(bill[metal] - 160_000 + 42)
    const copy = reload(reload(mid))
    advanceGame(copy, remaining(copy), ctx)
    expect(copy.warehouse.items[metal]).toBe(bill[metal] - 60_000 + 42)
    for (const id of ids) expect(copy.fleet[id].cargo).toEqual({})
    expect(copy.shipLocks).toEqual(s.shipLocks)
    expect(reload(copy).warehouse.items).toEqual(copy.warehouse.items)
  })

  it('离港中撤回不走整条航路，不提前退货或多次退货', () => {
    const { s, rt, ctx } = setup(undefined, 'site-redring')
    expect(launch(rt, true).ok).toBe(true)
    advanceGame(s, 800, ctx)
    expect(rt.command('delivery-return', {}).ok).toBe(true)
    expect(s.departure).toBeUndefined()
    expect(collectExposures(s, ctx)).toEqual([])
    const back = reload(s)
    expect(remaining(back)).toBe(800)
    expect(shipActuallyDocked(back, ctx)).toBe(false)
    advanceGame(back, 800, ctx)
    expect(back.dockedSite).toBe('site-redring')
    expect(back.warehouse.items).toEqual(bill)
    expect(back.playerStation!.station.bodyMaterials).toEqual({})
    expect(cancelSiteDeliverTrip(back, ctx).ok).toBe(false)
  })

  it('损坏货单、实物缺失、快照被裁、出航与原港冲突、其他实体任务重叠均拒读', () => {
    const { s, ctx, rt, ids } = setup(undefined, 'site-redring')
    expect(launch(rt, true).ok).toBe(true)
    advanceGame(s, 200, ctx)
    const corrupt: Record<string, (x: GameState) => void> = {
      missing: x => { delete x.transit.delivery!.construction },
      stale: x => { x.transit.active = false },
      site: x => { x.transit.delivery!.siteId = 'site-redring' },
      phase: x => { x.transit.delivery!.phase = 'to-station' },
      legacy: x => { x.transit.delivery!.loaded = { [metal]: 1 } },
      ship: x => { delete x.fleet[ids[1]] },
      leader: x => { x.shipId = ids[1] },
      pilot: x => { delete x.fleet[x.shipId] },
      negative: x => { flight(x).loads[0].cargo[metal] = -1 },
      fabricated: x => { flight(x).loads[0].cargo.other = 1 },
      fractional: x => { flight(x).loads[0].loaded[metal] = 1.1 },
      missingHold: x => { x.fleet[ids[1]].cargo = {} },
      duplicate: x => { flight(x).loads[1] = flight(x).loads[0] },
      absentEscort: x => { delete x.combatEscort },
      occupied: x => { x.aiAssignments[ids[1]] = { coreType: 'basic', startedAtGameMs: 0, task: { kind: 'standby', galaxyId: HOME_GALAXY_ID, phase: 'stand', finishAtGameMs: 0, outMs: 1 } } },
      otherReturn: x => { x.shipReturns[ids[0]] = { beltId: null, legMs: 100, phaseAccMs: 0 } },
      crop: x => { x.combatEscort!.shipIds.push('') },
      missingRow: x => { flight(x).loads.pop() },
      falseRefund: x => { flight(x).loads[1].loaded[metal]++ },
      missingDeparture: x => { delete x.departure },
      fakeDeparture: x => { x.departure!.fromGalaxy = HOME_GALAXY_ID },
      progress: x => { x.departure!.progressMs++ },
      pending: x => { flight(x).returnRequested = true },
      origin: x => { flight(x).originSiteId = null },
      port: x => { delete x.stationSites['site-redring'] },
      duration: x => { x.transit.legMs++ },
      repeated: x => { flight(x).trips = -1 },
      excessiveTrips: x => { flight(x).trips = BODY_TRIP_LIMIT + 1 },
      plan: x => { delete x.playerStation },
    }
    for (const [key, damage] of Object.entries(corrupt)) {
      const copy = structuredClone(s)
      damage(copy)
      expect(() => reload(copy), key).toThrow(SaveError)
    }
    advanceGame(s, remaining(s), ctx)
    const back = reload(s)
    back.transit.toGalaxy = HOME_GALAXY_ID
    expect(() => reload(back)).toThrow(SaveError)
    const altered = reload(s)
    altered.stationSites['site-redring'].stage = 1
    expect(() => advanceGame(altered, 1, ctx)).toThrow('Invalid construction sortie')
    const wrong = reload(s)
    wrong.stationSites['site-cinder'] = { stage: 3, delivered: {} }
    flight(wrong).originSiteId = 'site-cinder'
    expect(() => advanceGame(wrong, 1, ctx)).toThrow('Invalid construction sortie')
  })

  it('两种运力共用缺口，撤回后可重新委派，同一船、超量在途或战斗快照冲突拒读', () => {
    const { s, rt, ctx, ids } = setup(['sh-falconet', 'sh-shrike'])
    const aux = addShipToFleet(s, 'whale-king')
    const extra = addShipToFleet(s, 'sh-falconet')
    const need = ids.reduce((sum, id) => sum + Math.floor(freeCargoM3Of(s, ctx, id) / ctx.items.get(metal)!.unitM3!), 15)
    rt.g.station.bodyMaterials = { ...bill, [metal]: bill[metal] - need }
    expect(launch(rt, true).ok).toBe(true)
    const onBoard = rt.supplyView().incoming[metal]
    expect(rt.command('delivery', { target: 'body', shipId: aux }).ok).toBe(true)
    expect(rt.g.bodyFlights![0].cargo[metal]).toBe(need - onBoard)
    expect(rt.supplyView().incoming).toEqual({ [metal]: need })
    expect(rt.command('delivery', { target: 'body', shipId: extra })).toMatchObject({ ok: false, reason: 'waiting' })
    const collision = reload(s)
    collision.playerStation!.bodyFlights![0].shipId = ids[1]
    delete collision.playerStation!.shipLocks[aux]
    collision.playerStation!.shipLocks[ids[1]] = 'population'
    expect(() => reload(collision)).toThrow(SaveError)
    const tooMuch = reload(s)
    tooMuch.playerStation!.bodyFlights![0].cargo[metal] = bill[metal]
    expect(() => reload(tooMuch)).toThrow(SaveError)
    advanceGame(s, UNDOCK_MS + 50, ctx)
    engage(rt)
    const bad = reload(s)
    bad.encounter.pirate!.fleet.shipIds = [extra]
    expect(() => reload(bad)).toThrow(SaveError)
    expect(returnBodyFleet(s, ctx).ok).toBe(true)
    expect(rt.supplyView().incoming).toEqual({ [metal]: need - onBoard })
    expect(rt.command('delivery', { target: 'body', shipId: extra }).ok).toBe(true)
    expect(reload(s).playerStation!.bodyFlights).toHaveLength(2)
  })
})

describe('主控建站遭遇与战损', () => {
  it('离港后按实际经过的航段暴露，战斗冻结时钟，获胜接续原程', () => {
    const { s, rt, ctx } = setup()
    expect(launch(rt, true).ok).toBe(true)
    const end = remaining(s)
    expect(constructionExposure(s, ctx)).toBeNull()
    advanceGame(s, UNDOCK_MS, ctx)
    const zones: string[] = []
    while (s.transit.delivery?.phase === 'to-site') {
      const hop = constructionExposure(s, ctx)!
      zones.push(hop.galaxyId)
      const exposed = collectExposures(s, ctx).map(e => e.galaxyId)
      const sec = ctx.galaxies.get(hop.galaxyId)!.security ?? 1
      expect(exposed).toEqual(sec <= ctx.balance.encounter.lowSecMax ? [hop.galaxyId] : [])
      if (exposed.length) break
      advanceGame(s, hop.remainingMs, ctx)
    }
    expect(zones.length).toBeGreaterThan(0)
    expect(collectExposures(s, ctx)).toHaveLength(1)
    const galaxy = collectExposures(s, ctx)[0].galaxyId
    ctx.balance.events.enabled = true
    ctx.balance.encounter.ambushChanceAtZero = 1
    ctx.balance.encounter.industrial.frequency.maximumChance = 1
    s.industrialProtection!.entryRemainingMs = 0
    s.events.nextAtGameMs = s.gameMs + 17
    const online = reload(s)
    advanceGame(online, 16, ctx)
    expect(online.encounter.active).toBe(false)
    advanceGame(online, 1, ctx)
    advanceGame(s, 17, ctx, { offline: true })
    expect(s.encounter.galaxyId).toBe(galaxy)
    expect(s.encounter.pirate?.activity).toBe('hauling')
    expect(s.encounter.pirate).toEqual(online.encounter.pirate)
    expect(s.encounter.battle?.myFleet?.map(row => row.shipId)).toEqual(s.combatEscort?.shipIds)
    ctx.balance.events.enabled = false
    const before = remaining(s)
    advanceGame(s, 7_500, ctx, { freezeBattle: true })
    expect(remaining(s)).toBe(before)
    const copy = reload(s)
    expect(copy.encounter.pirate).toEqual(s.encounter.pirate)
    copy.encounter.battle!.ended = 'me'
    settleEncounterBattle(copy, ctx, copy.encounter)
    expect(remaining(copy)).toBe(before)
    expect(flight(copy).repeat).toBe(true)
    advanceGame(copy, before, ctx)
    expect(copy.gameMs).toBe(end + 7_500)
    expect(copy.transit.delivery!.phase).toBe('to-station')
    expect(flight(copy).trips).toBe(1)
  })

  it('战中取消工程立即释放承诺，胜利后折返，重批工程不吞原货', () => {
    const { s, ctx, rt, ids } = setup()
    s.fleet[ids[1]].cargo[metal] = 17
    expect(launch(rt, true).ok).toBe(true)
    advanceGame(s, UNDOCK_MS + 3_200, ctx)
    engage(rt)
    expect(rt.command('station', { kind: 'cancel' }).ok).toBe(true)
    expect(flight(s)).toMatchObject({ returnRequested: true, repeat: false })
    expect(rt.command('station', { kind: 'approve' }).ok).toBe(true)
    expect(rt.supplyView().incoming).toEqual({})
    expect(s.transit.delivery?.phase).toBe('to-site')
    const copy = reload(reload(s))
    copy.encounter.battle!.ended = 'me'
    advanceGame(copy, 1, ctx)
    expect(copy.transit.delivery?.phase).toBe('to-station')
    expect(remaining(copy)).toBe(3_200)
    expect(copy.combatEscort?.shipIds).toEqual(ids)
    advanceGame(copy, 3_200, ctx)
    expect(copy.playerStation!.station.bodyMaterials).toEqual({})
    expect(copy.fleet[ids[1]].cargo).toEqual({ [metal]: 17 })
    expect(copy.warehouse.items).toEqual(bill)
    expect(copy.transit.active).toBe(false)
  })

  it.each([0, 1])('第 %i 艘战沉，幸存舰收队回出发副站，沉船货物全损', index => {
    const { s, ctx, rt, ids } = setup(undefined, 'site-cinder')
    expect(launch(rt, true).ok).toBe(true)
    const lost = structuredClone(flight(s).loads[index])
    const survivor = ids[1 - index]
    const outbound = s.transit.legMs
    advanceGame(s, UNDOCK_MS + Math.floor(outbound / 2), ctx)
    const battle = engage(rt)
    const tag = battle.myFleet!.find(row => row.shipId === lost.shipId)!.tag
    battle.units[tag]!.hp = { s: 0, a: 0, h: 0 }
    battle.ended = 'me'
    settleEncounterBattle(s, ctx, s.encounter)
    expect(s.fleet[lost.shipId]).toBeUndefined()
    expect(s.shipId).toBe(survivor)
    expect(flight(s).repeat).toBe(false)
    expect(flight(s).loads.map(l => l.shipId)).toEqual([survivor])
    expect(s.combatEscort).toMatchObject({ leaderShipId: survivor, shipIds: [survivor] })
    expect(s.transit.delivery!.phase).toBe('to-station')
    expect(s.transit.toGalaxy).toBe('galaxy-cinder')
    expect(rt.supplyView().incoming).toEqual({})
    const saved = reload(s)
    advanceGame(saved, remaining(saved) - 1, ctx)
    expect(shipActuallyDocked(saved, ctx)).toBe(false)
    advanceGame(saved, 1, ctx)
    expect(saved.dockedSite).toBe('site-cinder')
    expect(saved.playerStation!.station.bodyMaterials).toEqual({})
    for (const [id, n] of Object.entries(bill)) expect(saved.warehouse.items[id] ?? 0).toBe(n - (lost.loaded[id] ?? 0))
    expect(saved.fleet[survivor].cargo).toEqual({})
  })

  it.each([['sh-falconet'], ['sh-falconet', 'sh-shrike']].map(ids => [ids] as const))('全灭 %j 时不选正在运输的副船接任主控', models => {
    const { s, rt, ctx, ids } = setup([...models])
    const busy = addShipToFleet(s, 'sh-falconet')
    const idle = addShipToFleet(s, 'sh-shrike')
    expect(rt.command('delivery', { target: 'body', shipId: busy }).ok).toBe(true)
    expect(launch(rt, true).ok).toBe(true)
    const warehouse = structuredClone(s.warehouse.items)
    advanceGame(s, UNDOCK_MS + 10, ctx)
    const battle = engage(rt)
    for (const unit of Object.values(battle.units)) if (unit.side === 'me') unit.hp = { s: 0, a: 0, h: 0 }
    battle.ended = 'foe'
    settleEncounterBattle(s, ctx, s.encounter)
    expect(s.shipId).toBe(idle)
    for (const id of ids) expect(s.fleet[id]).toBeUndefined()
    expect(s.transit.active).toBe(false)
    expect(s.transit.delivery).toBeNull()
    expect(s.combatEscort).toBeUndefined()
    expect(s.warehouse.items).toEqual(warehouse)
    expect(reload(s).playerStation!.bodyFlights![0].shipId).toBe(busy)
  })

  it('返程期间遇袭不重置已走航程，手动撤退不再续趟', () => {
    const { s, ctx, rt } = setup(undefined, 'site-redring')
    expect(launch(rt, true).ok).toBe(true)
    advanceGame(s, remaining(s) + 1_000, ctx)
    expect(s.transit.delivery!.phase).toBe('to-station')
    const before = remaining(s)
    engage(rt)
    expect(retreatEncounterBattle(s, ctx).ok).toBe(true)
    expect(remaining(s)).toBe(before)
    expect(flight(s).repeat).toBe(false)
    const copy = reload(s)
    advanceGame(copy, before, ctx)
    expect(copy.dockedSite).toBe('site-redring')
    expect(copy.combatEscort).toBeUndefined()
  })
})
