import { describe, expect, it } from 'vitest'
import {
  cleanPirates, clearPirateSource, newPirates, nextPirateAt, PIRATE_SCALE, PIRATE_WAVES, settlePirateWave, updatePirates,
  type PirateDirector, type PirateKind, type PirateLoot, type PirateOutcome, type PirateScene, type PirateTrip,
} from '../src/playerStation/pirateDirector'
import { INTEL_MS, JOINT_MS, RETURN_MS, RISK_MS, SCOUT_MS } from '../src/playerStation/pirateDirectorIntel'
import { SHIPS, STOCK } from '../src/playerStation/pirateDirectorFleet'

const all = [false, false, false]
const minute = 60_000
const scene = (...trips: PirateTrip[]): PirateScene => ({ trips })
const trip = (id: number, kind: PirateKind = 'mine', route = 'ore-x'): PirateTrip =>
  ({ id: 'v' + id, kind, route, loaded: kind !== 'mission', returning: kind === 'mission' })
function copy(d: PirateDirector, now: number) {
  const raw = JSON.parse(JSON.stringify(d))
  const cleaned = cleanPirates(raw, now, d.bases.map(b => b.cleared))
  expect(cleaned).toEqual(d)
  return cleaned
}
function conserved(d: PirateDirector) {
  for (const [i, b] of d.bases.entries()) {
    const forces = d.active?.forces.filter(f => f.source === i) ?? []
    expect(b.ships + b.destroyed + forces.reduce((n, f) => n + f.ships, 0)).toBe(SHIPS[i])
    for (const [id, count] of Object.entries(STOCK[i])) {
      const cargo = forces.reduce((n, f) => n + (f.stock[id] ?? 0), 0)
      expect((b.stock[id] ?? 0) + (b.captured[id] ?? 0) + (b.lost[id] ?? 0) + cargo).toBe(count)
    }
  }
}
type Result = Partial<Omit<PirateOutcome, 'id' | 'wave'>>
function campaign(cleared = all) {
  let d = newPirates(cleared)
  let now = 0
  let visible: PirateScene = scene()
  const check = () => {
    conserved(d)
    d = copy(d, now)
  }
  const tick = (at: number, next = visible) => {
    expect(at).toBeGreaterThanOrEqual(now)
    now = at
    visible = next
    const ready = updatePirates(d, now, next)
    check()
    return ready
  }
  const due = () => nextPirateAt(d, now)
  const start = (at: number, next: PirateScene, action: number) => {
    expect(tick(at, next)).toBeUndefined()
    expect(d.active?.action).toBe(action)
    expect(d.active?.phase).toBe('approach')
    expect(due() - now).toBeGreaterThanOrEqual(20_000)
    expect(due() - now).toBeLessThanOrEqual(40_000)
  }
  const wave = (result: Result = {}) => {
    const e = tick(due())!
    expect(e.phase).toBe('battle')
    expect(due()).toBe(Infinity)
    const outcome = { id: e.id, wave: e.wave, intercepted: false, won: false, destroyed: 0, ...result }
    const loot = settlePirateWave(d, now, outcome)
    expect(settlePirateWave(d, now, outcome)).toEqual({})
    check()
    return loot
  }
  const back = () => {
    expect(d.active?.phase).toBe('return')
    expect(tick(due(), scene())).toBeUndefined()
    expect(d.active).toBeUndefined()
  }
  const action = (at: number, next: PirateScene, which: number, result: Result = {}) => {
    start(at, next, which)
    const loot = wave(result)
    back()
    return loot
  }
  const warn = (first: PirateTrip = trip(1)) => {
    tick(0, scene(first))
    expect(d.active?.phase).toBe('warning')
    expect(d.active?.issued).toEqual({})
    expect(due()).toBe(RETURN_MS)
    tick(due(), scene())
  }
  return { get d() { return d }, get now() { return now }, tick, due, start, wave, back, action, warn, check }
}
function learn(kind: PirateKind = 'mine', route = 'ore-x') {
  const sim = campaign()
  sim.warn(trip(1, kind, route))
  sim.action(SCOUT_MS, scene(trip(2, kind, route)), 0)
  sim.action(2 * SCOUT_MS, scene(trip(3, kind, route)), 1)
  return sim
}
function mapped() {
  const sim = learn()
  sim.action(3 * SCOUT_MS, scene(trip(4, 'mission', 'local')), 2)
  return sim
}
const outbound = (n: number) => scene({ ...trip(n, 'mission', 'local'), returning: false })
function prepared() {
  const sim = mapped()
  sim.action(4 * SCOUT_MS, outbound(5), 3)
  sim.action(5 * SCOUT_MS, outbound(6), 3)
  expect(sim.d.bases[1].defenses).toHaveLength(2)
  return sim
}

describe('海盗侦察和返航', () => {
  it('仅首航预警，不靠时间空刷或靠同一航次跳级', () => {
    const sim = campaign()
    const one = scene(trip(1))
    sim.tick(0, one)
    expect(sim.d.bases[0].ships).toBe(5)
    sim.tick(RETURN_MS - 1)
    expect(sim.d.bases[0].sightings).toEqual([])
    sim.tick(RETURN_MS)
    expect(sim.d.bases[0].sightings[0]).toMatchObject({ at: RETURN_MS, source: 0, trip: { id: 'v1', loaded: false } })
    expect(sim.d.bases[0].stock).toEqual(STOCK[0])
    sim.tick(SCOUT_MS - 1, scene(trip(2)))
    expect(sim.d.active).toBeUndefined()
    sim.tick(SCOUT_MS, one)
    sim.tick(60 * minute, scene())
    sim.tick(INTEL_MS + RETURN_MS, one)
    expect(sim.d.active).toBeUndefined()
    expect(sim.d.sequence).toBe(1)
    expect(sim.d.bases[0].sightings).toEqual([])
  })

  it('接近时才装货仍算这一趟，接力和测绘须由任务舰回报', () => {
    const s = campaign()
    s.warn()
    s.start(SCOUT_MS, scene({ ...trip(2), loaded: false }), 1)
    s.tick(s.now + 1000, scene(trip(2)))
    s.wave({ intercepted: true, destroyed: 1, reported: true })
    s.back()
    expect(s.d.bases[1].relay).toBeUndefined()
    s.action(2 * SCOUT_MS, scene(trip(3)), 0)
    s.start(3 * SCOUT_MS, scene(trip(4)), 1)
    s.wave()
    s.tick(s.due() - 1)
    expect(s.d.bases[1].relay).toBeUndefined()
    s.back()
    expect(s.d.bases[1].relay?.trip.id).toBe('v4')
    s.action(4 * SCOUT_MS, scene(trip(5, 'mission')), 2, { reported: false })
    expect(s.d.bases[1].position).toBeUndefined()
    s.action(5 * SCOUT_MS, scene(trip(6, 'mission')), 2, { destroyed: 3, reported: true })
    expect(s.d.bases[1].position).toBeUndefined()
    s.action(6 * SCOUT_MS, scene(trip(7, 'mission')), 0)
    s.action(7 * SCOUT_MS, scene(trip(8, 'mission')), 2)
    expect(s.d.bases[1].position?.trip.id).toBe('v8')
    expect(s.d.bases[2].position?.trip.id).toBe('v8')
    expect(s.d.bases[0].position).toBeUndefined()
  })

  it('单船连续同线会从目击进入截航、测绘、火力试探与联合行动', () => {
    const s = learn()
    s.action(3 * SCOUT_MS, scene(trip(4)), 4)
    s.action(3 * SCOUT_MS + 10 * minute, scene(trip(5)), 2)
    s.action(4 * SCOUT_MS + 10 * minute, scene(trip(6)), 3)
    s.action(5 * SCOUT_MS + 10 * minute, scene(trip(7)), 3)
    s.start(3 * SCOUT_MS + RISK_MS, { ...scene(trip(8)), berth: true }, 12)
    expect(s.d.active?.source).toBe(2)
    expect(s.d.active?.forces.reduce((n, f) => n + f.ships, 0)).toBe(14)
    for (let i = 0; i < 3; i++) s.wave()
    s.back()
    const before = s.d.bases[1].position
    s.tick(s.now + INTEL_MS)
    expect(s.d.bases[1].position).toEqual(before)
    expect(s.d.bases[1].defenses).toEqual([])
    expect(s.d.bases[1].sightings).toEqual([])
  })

  it('只打两趟有货证据相符的线，临近时停航、改道或换船都撤回', () => {
    const s = learn()
    s.tick(s.now + 1, scene(trip(4, 'mine', 'ore-b')))
    expect(s.d.active).toBeUndefined()
    s.tick(s.now + 1, scene({ ...trip(4), loaded: false }))
    expect(s.d.active).toBeUndefined()
    s.start(s.now + 1, scene(trip(4)), 4)
    const stock = s.d.bases[0].stock['part-frame']
    s.tick(s.now + 1, scene(trip(4, 'mine', 'ore-b'), trip(5)))
    expect(s.d.active?.phase).toBe('return')
    expect(s.d.bases[0].stock['part-frame']).toBe(stock)
    s.back()
    expect(s.d.bases[0].stock).toEqual(STOCK[0])
    expect(s.d.bases[0].captured).toEqual({})
    expect(s.d.bases[0].sightings.some(r => r.trip.id === 'v4')).toBe(false)
  })

  it('连续截住侦察艇只能耗掉真实出动的船，不能凭护卫拿到更深情报', () => {
    const s = campaign()
    s.warn()
    for (let i = 1; i <= 24; i++) {
      s.tick(i * SCOUT_MS, scene(trip(i + 1)))
      if (!s.d.active) continue
      expect(s.d.active.action).toBe(0)
      s.wave({ intercepted: true, destroyed: 1, won: true })
      s.back()
    }
    expect(s.d.bases[0].ships).toBe(0)
    expect(s.d.bases[0].captured).toEqual({ 'part-circuit': 24 })
    expect(s.d.bases.every(b => !b.position && !b.defenses.length)).toBe(true)
    s.tick(s.now + 48 * 3_600_000, scene())
    expect(s.d.bases[0].ships).toBe(0)
  })
})

describe('行动、战果和有限军需', () => {
  it('三仓价值、兵力、编制与实测倍率', () => {
    const prices: PirateLoot = { 'part-circuit': 95, 'part-frame': 145, 'part-armor-plate': 250, 'part-lens': 190 }
    const d = newPirates(all)
    expect(d.bases.map(b => Object.entries(b.stock).reduce((n, [id, amount]) => n + prices[id] * amount, 0))).toEqual([30_000, 90_000, 180_000])
    expect(d.bases.map(b => b.ships)).toEqual([6, 12, 18])
    expect(PIRATE_WAVES.map(row => row.reduce<number>((n, c) => n + c, 0))).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 8, 10, 12, 12, 14, 18, 24, 36])
    expect(PIRATE_SCALE).toEqual([1, 1, 1, 1.25, 1.5, 1.5, 1.5, 1.5, 1.85, 1.85, 2, 2, 2, 2, 2, 2])
  })

  it.each([
    ['mine', 4, 24], ['cargo', 5, 40], ['pickup', 6, 48], ['liner', 7, 64],
  ] as const)('截航 %s 按目标、航线与实际缴获结算', (kind, action, amount) => {
    const s = learn(kind, 'harbor')
    const at = s.now + 1
    const loot = s.action(at, scene(trip(4, kind, 'harbor')), action, { won: true, intercepted: true })
    expect(loot).toEqual({ 'part-frame': amount })
    expect(s.d.riskAt).toBe(at + RISK_MS)
    s.tick(s.now + 1, scene(trip(5, kind, 'harbor')))
    expect(s.d.active).toBeUndefined()
  })

  it.each([
    [8, { warning: true }, { 'part-lens': 40, 'part-circuit': 40 }],
    [9, { berth: true, exposed: true }, { 'part-armor-plate': 56 }],
    [10, { production: true }, { 'part-armor-plate': 80 }],
    [11, {}, { 'part-armor-plate': 96 }],
  ] as const)('近站行动 %i 要有真实目标', (action, details, loot) => {
    const s = mapped()
    const t = trip(5, 'mission')
    s.tick(s.now + 1, scene({ ...t, returning: false }))
    expect(s.d.active).toBeUndefined()
    const next = { ...details, ...scene({ ...t, returning: action === 11 }) }
    expect(s.action(s.now + 1, next, action, { won: true, intercepted: true })).toEqual(loot)
  })

  it('已开战才撤走目标，仍结清当波，未截任务船只获打捞余数', () => {
    const s = learn()
    s.start(s.now + 1, scene(trip(4)), 4)
    const { id, wave } = s.tick(s.due())!
    s.tick(s.now + 2000, scene())
    expect(s.d.active?.phase).toBe('battle')
    const result = { id, wave, won: true, intercepted: false, destroyed: 2 }
    expect(settlePirateWave(s.d, s.now, { ...result, id: 0 })).toEqual({})
    expect(settlePirateWave(s.d, s.now, result)).toEqual({ 'part-frame': 10 })
    s.back()
    expect(s.d.bases[0].ships).toBe(4)
    expect(s.d.bases[0].stock['part-frame']).toBe(130)
    expect(s.d.bases[0].captured).toEqual({ 'part-frame': 10 })
  })

  it('只截任务艇、未控制战场，按件向下取整，战损和退回各一次', () => {
    const s = learn('pickup', 'source')
    expect(s.action(s.now + 1, scene(trip(4, 'pickup', 'source')), 6, { intercepted: true, destroyed: 2 }))
      .toEqual({ 'part-frame': 28 })
    const b = s.d.bases[1]
    expect(b.lost).toEqual({ 'part-frame': 5 })
    expect(b.ships).toBe(10)
    expect(b.stock['part-frame']).toBe(STOCK[1]['part-frame'] - 33)
    expect(b.sightings.some(r => r.trip.id === 'v4')).toBe(false)
  })
})


function dual() {
  const s = prepared()
  s.action(6 * SCOUT_MS, scene(trip(7, 'cargo', 'harbor')), 0)
  s.action(7 * SCOUT_MS, scene(trip(8, 'cargo', 'harbor')), 1)
  s.start(8 * SCOUT_MS, scene(trip(9), trip(10, 'cargo', 'harbor')), 13)
  return s
}

describe('联合行动与清源', () => {
  it('矿线先撤不影响尚在通行的商路，情报归到真正返航的一波', () => {
    const s = dual()
    const commercial = scene(trip(10, 'cargo', 'harbor'))
    s.tick(s.now + 1, commercial)
    expect(s.d.active?.wave).toBe(1)
    expect(s.wave({ won: true, reported: true })).toEqual({ 'part-armor-plate': 36 })
    s.back()
    expect(s.d.bases[1].defenses.at(-1)?.trip.id).toBe('v10')
    expect(s.d.bases[0].stock).toEqual(STOCK[0])
  })

  it('双线逐个校验不同航次，72 和 88 的货只结算各自的一次', () => {
    const s = dual()
    expect(s.d.active?.second?.id).toBe('v10')
    expect(s.d.active?.issued).toEqual({ 'part-armor-plate': 160 })
    expect(s.wave({ intercepted: true })).toEqual({ 'part-armor-plate': 43 })
    expect(s.d.active?.wave).toBe(1)
    s.tick(s.now, scene(trip(10, 'cargo', 'harbor')))
    expect(s.wave({ intercepted: true })).toEqual({ 'part-armor-plate': 53 })
    s.back()
    const other = dual()
    expect(other.wave({ intercepted: true, won: true })).toEqual({ 'part-armor-plate': 72 })
    other.tick(other.due(), scene(trip(9)))
    expect(other.d.active?.phase).toBe('return')
    other.back()
    expect(other.d.bases.reduce((sum, b) => sum + (b.captured['part-armor-plate'] ?? 0), 0)).toBe(72)
  })

  it('佯攻、登陆共用六小时联合间隔，占用两小时风险名额', () => {
    const s = prepared()
    const at = s.now + 1
    s.start(at, { ...scene(trip(7)), berth: true }, 12)
    for (let w = 0; w < 3; w++) s.wave()
    s.back()
    expect(s.d.riskAt).toBe(at + RISK_MS)
    expect(s.d.jointAt).toBe(at + JOINT_MS)
    s.action(at + RISK_MS, { ...scene({ ...trip(8, 'mission'), returning: false }), berth: true, exposed: true }, 9)
    s.start(at + JOINT_MS, { ...scene(trip(9)), berth: true, exposed: true }, 14)
    let total = 0
    for (let w = 0; w < 3; w++) total += s.wave({ won: true, intercepted: true })['part-armor-plate']
    expect(total).toBe(192)
    s.back()
  })

  it('实际切断补给的凭据可以提前到达，反扑不会重放，头目退场取消未发波', () => {
    const s = mapped()
    s.tick(s.now + 1, { trips: [], cutId: 17 })
    expect(s.d.active).toBeUndefined()
    s.action(4 * SCOUT_MS, outbound(5), 3)
    s.action(5 * SCOUT_MS, outbound(6), 3)
    s.start(s.now + 1, scene(), 15)
    expect(s.d.active?.cutId).toBe(17)
    expect(s.d.bases.map(b => b.ships)).toEqual([0, 0, 0])
    expect(s.d.active?.issued).toEqual({ 'part-armor-plate': 256 })
    let total = 0
    for (let w = 0; w < 3; w++) total += s.wave({ won: true, intercepted: true, leaderDefeated: w === 2 })['part-armor-plate']
    expect(total).toBe(184)
    expect(s.d.active?.phase).toBe('return')
    s.back()
    expect(s.d.bases.map(b => b.ships)).toEqual(SHIPS)
    expect(s.d.bases.reduce((n, b) => n + (b.captured['part-armor-plate'] ?? 0), 0)).toBe(total)
    s.tick(s.d.jointAt, { trips: [], cutId: 17 })
    expect(s.d.active).toBeUndefined()
    expect(s.d.pendingCut).toBe(0)
  })

  it('三处出动共用原仓，全程满额按四波结清，不凭清剿复制已发货物', () => {
    const s = prepared()
    s.start(s.now + 1, { trips: [], cutId: 37 }, 15)
    let total = 0
    for (let i = 0; i < 4; i++) {
      total += s.wave({ won: true, intercepted: true, destroyed: PIRATE_WAVES[15][i] })['part-armor-plate']
    }
    expect(total).toBe(256)
    s.back()
    expect(s.d.bases.map(b => b.ships)).toEqual([0, 0, 0])
    for (const i of [1, 2, 0]) {
      total += clearPirateSource(s.d, i)['part-armor-plate'] ?? 0
      expect(clearPirateSource(s.d, i)).toEqual({})
      s.check()
    }
    expect(total).toBe(STOCK.reduce((n, b) => n + b['part-armor-plate'], 0))
    s.tick(50 * JOINT_MS, { ...scene(trip(8)), cutId: 38, berth: true })
    expect(s.d.active).toBeUndefined()
    expect(s.due()).toBe(Infinity)
  })

  it('战损后不补兵，反扑编制缺一艘也不能借用', () => {
    const s = prepared()
    s.action(s.now + 1, scene(trip(7)), 4, { intercepted: true, destroyed: 1 })
    s.tick(s.d.riskAt, { trips: [], cutId: 30 })
    expect(s.d.active).toBeUndefined()
    expect(s.d.bases[0].ships).toBe(5)
  })

  it('来源被清只兑现驻仓。已开战的那波仍可获战果，其余编队随货撤回', () => {
    const s = prepared()
    s.start(s.now + 1, { trips: [], cutId: 57 }, 15)
    const e = s.tick(s.due())!
    const stock = { ...s.d.bases[1].stock }
    expect(clearPirateSource(s.d, 1)).toEqual(stock)
    s.check()
    expect(settlePirateWave(s.d, s.now, { id: e.id, wave: 0, destroyed: 8, intercepted: true, won: true }))
      .toEqual({ 'part-armor-plate': 56 })
    expect(s.d.active?.phase).toBe('return')
    s.back()
    expect(s.d.bases[1].cleared).toBe(true)
    expect(s.d.bases[1].stock).toEqual({})
    expect(s.d.bases[1].ships).toBe(0)
    expect(s.d.bases[2].stock).toEqual(STOCK[2])
    expect(s.d.bases[2].ships).toBe(18)
    s.tick(s.d.jointAt, { ...scene(trip(8, 'mission')), cutId: 70, production: true })
    expect(s.d.active?.action).toBeLessThan(4)
  })

  it('接近中清掉重装，未接战的联合行动撤销，幸存来源未发实物照数回仓', () => {
    const s = prepared()
    s.start(s.now + 1, { ...scene(trip(7)), berth: true }, 12)
    const loot = clearPirateSource(s.d, 2)
    expect(loot['part-armor-plate']).toBeLessThan(STOCK[2]['part-armor-plate'])
    expect(s.d.active?.phase).toBe('return')
    s.check()
    s.back()
    expect(s.d.bases[1].stock).toEqual(STOCK[1])
    expect(s.d.bases[2].lost['part-armor-plate'] + loot['part-armor-plate']).toBe(STOCK[2]['part-armor-plate'])
  })

  it('已清旧档不发奖励，缺港时其他来源仍可独立发现航迹', () => {
    const s = campaign([true, false, false])
    expect(clearPirateSource(s.d, 0)).toEqual({})
    s.warn()
    expect(s.d.bases[1].sightings).toHaveLength(1)
    s.tick(SCOUT_MS, scene(trip(2)))
    expect(s.d.active?.source).toBe(1)
    const safe = campaign([true, true, true])
    safe.tick(0, scene(trip(1)))
    expect(safe.d.active).toBeUndefined()
    expect(safe.due()).toBe(Infinity)
  })
})

describe('严格随档校验', () => {
  it('长时间离线的定时推进与拆步读档一致，旧航次不重复消费', () => {
    const simulate = (reload: boolean) => {
      let d = newPirates(all)
      const scenes: PirateScene = { trips: [], warning: true, berth: true, production: true, exposed: true }
      let n = 0
      for (let i = 0; i < 256; i++) {
        const start = i * SCOUT_MS
        const cloud = { ...scenes, trips: [trip(++n), trip(++n, 'cargo', 'harbor')] }
        let now = start
        do {
          const event = updatePirates(d, now, cloud)
          if (event) {
            const result = { id: event.id, wave: event.wave, intercepted: false, won: false, destroyed: 0 }
            settlePirateWave(d, now, result)
          }
          if (reload) d = cleanPirates(JSON.parse(JSON.stringify(d)), now, all)
          now = nextPirateAt(d, now)
        } while (now < start + SCOUT_MS)
      }
      expect(d.through).toBeGreaterThan(0)
      expect(d.seen.length).toBeLessThanOrEqual(128)
      const old = d.sequence
      updatePirates(d, 260 * SCOUT_MS, scene(trip(1)))
      expect(d.sequence).toBe(old)
      conserved(d)
      return d
    }
    expect(simulate(true)).toEqual(simulate(false))
  })

  it('阶段、时钟、来源、在途数量和战果不能从坏档注入', () => {
    const s = prepared()
    s.start(s.now + 1, { trips: [], cutId: 68 }, 15)
    const reject = (change: (d: PirateDirector) => void) => {
      const edited = structuredClone(s.d)
      change(edited)
      expect(() => cleanPirates(edited, s.now, all)).toThrow(/Invalid pirate/)
    }
    reject(d => { d.active!.report = true })
    reject(d => { d.active!.id++ })
    reject(d => { d.active!.action = 16 })
    reject(d => { d.active!.wave = 4 })
    reject(d => { d.active!.source = 1 })
    reject(d => { d.active!.forces[0].ships-- })
    reject(d => { d.active!.forces[0].stock['part-armor-plate']++ })
    reject(d => { d.active!.issued['part-armor-plate']++ })
    reject(d => { d.active!.dueAt++ })
    reject(d => { d.active!.cutId = 67 })
    reject(d => { d.bases[2].cleared = true })
    reject(d => { d.bases[1].position!.action = 1 })
    reject(d => { d.bases[1].defenses[1].trip = d.bases[1].defenses[0].trip })
    reject(d => { d.bases[1].defenses[1].at = s.now + 1 })
    reject(d => { d.bases[0].lost['part-frame'] = -1 })
    reject(d => { d.bases[0].captured['part-frame'] = 0.1 })
    reject(d => { d.bases[1].stock['part-circuit'] = NaN })
    reject(d => { d.bases[2].stock['repairkit-civ'] = 1 })
    reject(d => { d.bases[0].ships++ })
    reject(d => { d.jointAt++ })
    reject(d => { d.pendingCut = 1 })
    reject(d => { d.seen.push('v1') })
    reject(d => { d.seen[0] = 'prototype' })
    expect(() => cleanPirates(s.d, s.now, [true, false, false])).toThrow()
    expect(() => cleanPirates({ ...s.d, extra: {} }, s.now, all)).toThrow()
    expect(() => cleanPirates(null, s.now, all)).toThrow()
  })
})
