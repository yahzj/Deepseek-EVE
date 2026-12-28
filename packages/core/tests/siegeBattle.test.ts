import { describe, expect, it } from 'vitest'
import { buildSimContext } from '../../data/src/context'
import { DEFENSIVE_MIX_PROFILE, sustainFixture } from '../../../tools/enemy-formation-sustain'
import { addShipToFleet } from '../src/fleetBook'
import { enumerateShipUnits } from '../src/combat/foeCard'
import { startFleetBattleFor } from '../src/combat/startFleet'
import { advanceStationCrew, CREW_QUALIFICATION_MS, crewTrainingMs, markCrewDuty, stationCrewCommand } from '../src/playerStation/crew'
import { createPlayerStationGame } from '../src/playerStation/gameSave'
import { stationCrewShip, stationSecurityResolve } from '../src/playerStation/gameShips'
import { pirateBattle, pirateStepMs, settlePirateTarget } from '../src/playerStation/pirateBattle'
import { cleanSiegeEvidence, resultOf } from '../src/playerStation/securitySave'
import { siegeBattleResult, siegePack, unopposedSiege, type SiegeEncounter } from '../src/playerStation/siegeBattle'
import { captureSiegeFleet, restoreSiegeFleet } from '../src/playerStation/siegeBattleFleet'

const ctx = buildSimContext(), source = 'ano-abandoned-platform', ammo = 'ammo-kinetic-l'
const options = { owned: 'guard', reinforced: false, supplyCut: false } as const
const final = (wave: number): SiegeEncounter => ({ line: 'final', round: 0, wave, scale: 1.85 })
const rescue = (count: number): SiegeEncounter => ({ line: 'rescue', round: 0, wave: 0, count, scale: 1 })

function station(line?: 'trade' | 'supply' | 'near', count = 6, train = false) {
  const fleet = Array<string>(line === 'trade' ? 5 : line === 'supply' ? 3 : line === 'near' ? 4 : count).fill('sh-hammerhead')
  if (line === 'supply') fleet.push('sh-sentinel')
  if (line === 'supply' || line === 'near') fleet.push('sh-wh-g-destroyer')
  if (line) fleet.push('sh-wh-d-frigate')
  const { state, roster } = sustainFixture(ctx, { ...DEFENSIVE_MIX_PROFILE, fleet, rangeEwModules: 1 }, 20261224)
  state.shipId = addShipToFleet(state, 'sh-falconet')
  const g = state.playerStation = createPlayerStationGame()
  g.active = true
  const yes = () => true
  const host = { ready: yes, trainingReady: yes, professional: yes, trainingOnline: yes, serviceOnline: yes,
    teamAvailable: yes, personAvailable: yes, claimShip: yes, releaseShip() {},
    ship: (id: string) => stationCrewShip(state, ctx, id), residents: () => Array.from({ length: 40 }, (_, i) => i) }
  for (const shipId of roster) {
    expect(stationCrewCommand(g.crew, host, { kind: 'create', tier: 3, shipId }).ok).toBe(true)
    advanceStationCrew(g.crew, host, CREW_QUALIFICATION_MS)
  }
  for (const t of g.crew.teams) {
    if (train) {
      const tags = host.ship(t.shipId!)!.trainingTags
      const course = tags.includes('damage-control') ? 'damage-control' : tags.includes('electronic') ? 'electronic'
        : state.fleet[t.shipId!].defId === 'sh-sentinel' ? 'drones' : 'fire-control'
      expect(stationCrewCommand(g.crew, host, { kind: 'plan', teamId: t.id, course, target: 48 }).ok).toBe(true)
      advanceStationCrew(g.crew, host, crewTrainingMs(0, 48))
      expect(t.growth).toBe(48)
    }
    expect(markCrewDuty(g.crew, t.id, 'guard')).toBe(true)
    g.shipLocks[t.shipId!] = 'security'
  }
  g.security.guard = { paused: false, teamIds: g.crew.teams.map(t => t.id), shipIds: roster }
  state.warehouse.items = { [ammo]: 96_000, 'repairkit-mil': 6, 'drone-scout': 24, 'drone-assault': 16 }
  const fight = (siege: SiegeEncounter) => stationSecurityResolve(state, ctx, roster, source, {}, { ...options, siege })
  const open = (siege: SiegeEncounter, ids = roster) => {
    const e = pirateBattle(state, ctx, source, { ...options, siege })
    const snapshot = { ...structuredClone(state), playerStation: undefined, shipId: ids[0] }
    const b = startFleetBattleFor(snapshot, e.ctx, ids, source, 0)!
    return { b, e }
  }
  return { state, roster, fight, open }
}

describe('攻城战实战与跨波舰况', () => {
  it('三线 36 群加决战 8 波共 2040 艘，任务船占原有名额，集结点仅三波', () => {
    const { state } = station()
    const original = structuredClone(ctx.anomalies.get(source))
    let deployed = 0, relays = 0
    const wave = (siege: SiegeEncounter) => {
      const e = pirateBattle(state, ctx, source, { ...options, siege })
      const units = enumerateShipUnits(e.card, 0)
      expect(new Set(units.map(u => u.tag)).size).toBe(units.length)
      expect(e.card.waves).toEqual([{ units: units.length, hpShare: 1 }])
      for (const t of e.targets) expect(units.find(u => u.tag === t.tag)?.slot.ship.id).toBe('foe-pirate-' + t.hull)
      expect(units.every(u => u.slot.hpMul === siege.scale && u.slot.dmgMul === siege.scale)).toBe(true)
      return e
    }
    for (const line of ['trade', 'supply', 'near'] as const) for (let round = 0; round < 12; round++) {
      for (const [i, count] of [8,10,12,12,12].entries()) {
        const e = wave({ line, round, wave: i, scale: [1.7,1.85,2][Math.floor(round / 4)] })
        expect(e.card.waves![0].units).toBe(count)
        if (e.target?.role === 'relay') relays++
        deployed += e.card.waves![0].units
      }
    }
    expect(relays).toBe(9)
    for (let i = 0; i < 8; i++) deployed += wave(final(i)).card.waves![0].units
    expect(deployed).toBe(2040)
    for (let i = 0; i < 3; i++) {
      const e = wave({ line: 'strike', wave: i, round: 0, scale: 2 })
      expect(e.card.waves![0].units).toBe(12)
      expect(e.target?.role === 'relay').toBe(i === 2)
    }
    for (const invalid of [rescue(0), rescue(3), final(8), final(-1), { ...final(0), scale: Infinity }])
      expect(() => siegePack(invalid)).toThrow()
    expect(ctx.anomalies.get(source)).toEqual(original)
  })

  it('无人接敌只认有专门任务的波次，普通劫掠与联合登陆的艇数不同', () => {
    const raid = (action: number, wave = 0) => unopposedSiege({ action, wave })
    expect(raid(9).landed).toBe(1)
    expect(raid(10).light).toBe(true)
    expect([0,1,2].map(w => raid(14, w).landed)).toEqual([0,2,0])
    expect([0,1,2,3].map(w => raid(15, w).light)).toEqual([true,true,false,false])
    for (const i of [0,1,2,3,4,5,6,7,8,11,12,13]) expect(raid(i)).toMatchObject({ landed: 0, light: false, heavy: false })
    for (let i = 0; i < 8; i++) {
      const evidence = unopposedSiege(final(i))
      expect(evidence).toMatchObject({ landed: i === 3 ? 2 : 0, light: i === 5, heavy: i === 6, flagship: false, relay: false })
      expect(cleanSiegeEvidence(evidence)).toEqual(evidence)
    }
  })

  it('两艘登陆艇分别结算，被击沉的艇不带人，撤离的艇不算击破', () => {
    const { open } = station()
    for (const kill of [0,1]) {
      const { b, e } = open(final(3))
      const dead = e.targets[kill], escaped = e.targets[1 - kill]
      b.units[dead.tag].hp = { s: 0, a: 0, h: 0 }
      b.units[dead.tag].downAtMs = 30_000
      b.lastTickGameMs = 59_990
      expect(pirateStepMs(b, e)).toBe(10)
      settlePirateTarget(b, e)
      expect(siegeBattleResult(b, e.targets, 59_990).siege.landed).toBe(0)
      b.lastTickGameMs += 10
      settlePirateTarget(b, e)
      expect(b.units[escaped.tag]).toBeUndefined()
      expect(enumerateShipUnits(e.card, 0).every(u => b.units[u.tag])).toBe(true)
      const { siege } = siegeBattleResult(b, e.targets, 60_000)
      expect(siege.landed).toBe(1)
      expect(siege.targets[kill].killedMs).toBe(30_000)
      expect(siege.targets[1 - kill].completedMs).toBe(60_000)
    }
  })

  it('日常战报按真实任务舰生死记录抢人、破坏、双艇登陆与反扑', () => {
    const { state, roster } = station()
    for (const [action, wave, roles] of [[9, 0, ['lander']], [10, 0, ['saboteur']],
      [14, 1, ['lander','lander']], [15, 1, ['saboteur']]] as const) {
      const r = stationSecurityResolve(state, ctx, roster, source, {}, { ...options, pirate: { action, wave } })
      expect(r.siege!.targets.map(t => t.role)).toEqual(roles)
      expect(r.siege!.targets.every(t => t.killedMs !== undefined)).toBe(true)
      expect(r.siege).toMatchObject({ landed: 0, light: false, heavy: false })
      expect(resultOf(r)).toEqual(r)
    }
  }, 15_000)

  it('攻城舰接近后三十秒轻伤、六十秒重创，干扰舰先撤离不影响攻城舰', () => {
    const { open } = station()
    for (const ms of [59_990, 60_010, 90_000]) {
      const { b, e } = open(final(6)), main = e.targets[0]
      b.lastTickGameMs = 30_000
      settlePirateTarget(b, e)
      expect(b.units[e.targets[1].tag]).toBeUndefined()
      b.lastTickGameMs = ms
      if (ms < 90_000) {
        b.units[main.tag].hp = { s: 0, a: 0, h: 0 }
        b.units[main.tag].downAtMs = ms
      }
      settlePirateTarget(b, e)
      const { siege } = siegeBattleResult(b, e.targets, ms)
      expect(siege).toMatchObject({ light: ms === 60_010, heavy: ms === 90_000, landed: 0 })
      expect(cleanSiegeEvidence(siege)).toEqual(siege)
    }
  })

  it('手动交距保留，存读后舰况跟随船只换序，装甲和结构旧伤不重复扣军修', () => {
    const { open, roster, fight, state } = station('near')
    state.fleetRange = { shipIds: roster, desireM: 2000 }
    const { b } = open(rescue(1))
    expect(b.myDesireM).toBe(2000)
    const first = fight(rescue(1))
    const previous = cleanSiegeEvidence(JSON.parse(JSON.stringify(first.siege)))
    const old = previous.fleet[0]
    old.a = Math.floor(old.a / 2)
    old.h = Math.floor(old.h / 2)
    old.dcUsed = true
    old.weapons[0] = 150
    old.credits = { '0:kinetic': .25 }
    const reversed = open(final(1), [...roster].reverse()).b
    restoreSiegeFleet(state, ctx, reversed, previous.fleet)
    expect(captureSiegeFleet(reversed).at(-1)).toEqual(old)
    const second = fight({ ...rescue(1), previous })
    expect(second.siege!.fleet[0]).toMatchObject({ a: old.a, h: old.h, dcUsed: true })
    expect(second.ammoUsed!['repairkit-mil']).toBeUndefined()
    expect(resultOf(JSON.parse(JSON.stringify(second)))).toEqual(second)
    old.shipId = 'another-ship'
    expect(() => fight({ ...rescue(1), previous })).toThrow()
  })

  it('只按真实波间空档恢复冷却和未破的护盾，长离线也不额外修复装甲或结构', () => {
    const { state, open, fight } = station()
    state.playerStation!.security.clockMs = 120_000
    const r = fight(rescue(1))
    expect(r.siege!.endAt).toBe(120_000 + r.durationMs)
    const saved = cleanSiegeEvidence(r.siege).fleet
    const cap = open(final(0)).b.units.player.hpMax!.s
    Object.assign(saved[0], { s: cap / 4, a: 7, h: 1 })
    saved[0].weapons[0] = 2000
    saved[1].s = 0
    for (const gap of [0, 1000, 64 * 3_600_000]) {
      const next = open(final(0)).b
      restoreSiegeFleet(state, ctx, next, saved, gap)
      const [first, second] = captureSiegeFleet(next)
      expect(first).toMatchObject({ a: 7, h: 1 })
      expect(first.weapons[0]).toBe(Math.max(0, 2000 - gap))
      expect(second.s).toBe(0)
      if (gap === 1000) {
        expect(first.s).toBeGreaterThan(cap / 4)
        expect(first.s).toBeLessThan(cap)
      } else expect(first.s).toBe(gap ? cap : cap / 4)
    }
  })

  it('损失的机群跨波保留，没有补给时不会免费补回', () => {
    const { open, state } = station()
    const { b } = open(final(0))
    const [key, pool] = Object.entries(b.dronePools!)[0]
    Object.assign(pool, { s: 0, a: 0, h: 0, alive: false })
    const saved = captureSiegeFleet(b)
    expect(saved[0].drones).toHaveLength(1)
    delete state.warehouse.items[pool.artId!]
    const next = open(final(1)).b
    restoreSiegeFleet(state, ctx, next, saved)
    expect(next.dronePools![key]).toMatchObject({ alive: false, h: 0 })
    const bad = { ...unopposedSiege(rescue(1)), fleet: saved }
    expect(cleanSiegeEvidence(bad)).toEqual(bad)
    saved[0].drones!.push(saved[0].drones![0])
    expect(() => cleanSiegeEvidence(bad)).toThrow()
  })

  it('实战击退中继及旗舰即止，追击和营救只按实际舰数出战', () => {
    const { fight, state } = station()
    const before = structuredClone(state)
    const relay = fight({ line: 'strike', round: 0, wave: 2, scale: 2 })
    expect(relay).toMatchObject({ outcome: 'victory', siege: { relay: true, flagship: false } })
    for (const line of ['chase','rescue'] as const) for (const count of [1,2]) {
      expect(fight({ ...rescue(count), line })).toMatchObject({ outcome: 'victory', destroyed: count, reward: {} })
    }
    const boss = fight(final(7))
    expect(boss).toMatchObject({ outcome: 'victory', siege: { flagship: true, relay: false } })
    expect(Math.min(relay.destroyed!, boss.destroyed!)).toBeLessThan(12)
    for (const r of [relay, boss]) {
      expect(r.destroyed).toBeGreaterThan(0)
      expect(r.destroyed).toBeLessThanOrEqual(12)
      expect(r.ammoUsed![ammo]).toBeGreaterThan(0)
      expect(r.siege!.targets[0].hitMs).toBeLessThanOrEqual(r.siege!.targets[0].killedMs!)
      expect(r.durationMs - r.siege!.targets[0].killedMs!).toBeLessThan(100)
      expect(resultOf(r)).toEqual(r)
    }
    expect(state).toEqual(before)
  })

  it('成长 48 的三支六舰队共仓打完 188 波，逐波存读保留舰况和实耗', () => {
    const stock: Record<string, number> = { [ammo]: 96_000, 'repairkit-mil': 6, 'drone-scout': 24, 'drone-assault': 16 }
    const fleets = (['near', 'trade', 'supply'] as const).map(line => {
      const { state, fight } = station(line, 6, true)
      state.warehouse.items = stock
      return { line, fight, clock: state.playerStation!.security, previous: undefined as SiegeEncounter['previous'] }
    })
    let deployed = 0, destroyed = 0, spent = 0
    for (let n = 0; n < 68; n++) for (const unit of fleets) {
      if (n >= 60 && unit.line !== 'near') continue
      const round = Math.floor(n / 5)
      const order = n < 60 ? { line: unit.line, round, wave: n % 5, scale: [1.7,1.85,2][Math.floor(round / 4)] } : final(n - 60)
      unit.clock.clockMs = Math.max(unit.clock.clockMs, Math.min(12, round) * 15 * 60_000)
      const r = unit.fight({ ...order, previous: unit.previous })
      const restored = resultOf(JSON.parse(JSON.stringify(r)))
      expect(restored).toEqual(r)
      expect(r.outcome).toBe('victory')
      expect(r.siege!.disabled).toEqual([])
      expect(r.siege!.landed).toBe(0)
      expect(r.siege!.heavy || r.siege!.light).toBe(false)
      for (const [id, n] of Object.entries(r.ammoUsed!)) {
        expect(stock[id]).toBeGreaterThanOrEqual(n)
        stock[id] -= n
      }
      deployed += siegePack(order).reduce((sum, count) => sum + count, 0)
      destroyed += r.destroyed!
      spent += r.ammoUsed![ammo]!
      unit.previous = restored.siege
      unit.clock.clockMs += r.durationMs
    }
    expect(fleets[0].previous!.flagship).toBe(true)
    expect(deployed).toBe(2040)
    expect(destroyed).toBeLessThan(deployed)
    expect(spent).toBeGreaterThan(0)
    expect(stock[ammo]).toBe(96_000 - spent)
  }, 120_000)

  it('失能时仍等待幸存任务艇完成撤离，缺弹不交战，战间记录拒绝伪造成果和失能舰复活', () => {
    const { state, roster, fight, open } = station(undefined, 1)
    const id = roster[0]
    state.fleetRange = { shipIds: roster, desireM: 500 }
    const previous = unopposedSiege(final(2))
    previous.fleet = captureSiegeFleet(open(final(2)).b)
    Object.assign(previous.fleet[0], { s: 0, a: 0, h: 1 })
    const result = fight({ ...final(3), previous }), e = result.siege!
    expect(result.outcome).toBe('defeat')
    expect(e.disabled).toEqual([id])
    expect(e.landed).toBeGreaterThan(0)
    expect(result.durationMs).toBeGreaterThanOrEqual(60_000)
    expect(() => fight({ ...final(4), previous: e })).toThrow()
    expect(resultOf(result)).toEqual(result)
    for (const bad of [{ ...e, landed: 3 }, { ...e, disabled: [] }, { ...e, relay: true }, { ...e, heavy: true },
      { ...e, fleet: [...e.fleet, ...e.fleet] }, { ...e, fleet: [{ ...e.fleet[0], a: -1 }] }, { ...e, targets: [] }])
      expect(() => cleanSiegeEvidence(bad)).toThrow()
    expect(() => resultOf({ ...result, durationMs: 1 })).toThrow()
    state.warehouse.items = {}
    const short = fight(final(3))
    expect(short).toMatchObject({ outcome: 'defeat', ammoUsed: {}, destroyed: 0 })
    expect(short.missing![ammo]).toBeGreaterThan(0)
    expect(short.siege).toBeUndefined()
  })
})
