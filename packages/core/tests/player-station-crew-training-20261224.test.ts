import { describe, expect, it } from 'vitest'
import type { BattleState, GameState } from '../src/state'
import { advanceStationCrew, awardCrewExperience, awardPlayerCrewExperience, cleanStationCrew, createStationCrew,
  crewCombatProfile, crewTeamBonuses, crewTickMs, crewTrainingMs, markCrewDuty, stationCrewCommand, stationCrewView,
  type StationCrew, type StationCrewHost } from '../src/playerStation/crew'
import { CREW_COURSES, CREW_SKILLS, type CrewCourse } from '../src/playerStation/crewContent'
import { activeHabits, crewTalentOptions, effectiveAttributes, specialtyAvailable, talentBonus, traitFilter,
  traitKind, type CrewTalent } from '../src/playerStation/crewTraining'
import { noteCrewAction, recordCrewBattleEvents } from '../src/playerStation/crewBattleEvents'
import { playerBattleCrew } from '../src/playerStation/crewBattle'
import { cleanBattleCrew } from '../src/combat/save/crew'
import { applyCrewSpec } from '../src/combat/crewEffects'
import type { UnitSpec } from '../src/combat/model'

const courses = Object.keys(CREW_COURSES) as CrewCourse[]
const host: StationCrewHost = {
  residents: () => [0,1,2], personAvailable: () => true, ready: () => true,
  ship: () => ({ tier: 3, home: true, available: true, trainingTags: courses }),
  claimShip: () => true, releaseShip: () => {}, teamAvailable: () => true, trainingReady: () => true,
}
const minutes = 60_000
const read = (s: StationCrew) => cleanStationCrew(JSON.parse(JSON.stringify(s)), host)
const view = (s: StationCrew) => stationCrewView(s, host).teams[0]
function make(n = 1, ready = true) {
  const s = createStationCrew()
  s.sequence = n - 1
  if (!stationCrewCommand(s, host, { kind: 'create', shipId: 'sim', tier: 3 }).ok) throw Error('create')
  if (ready) advanceStationCrew(s, host, 30 * minutes)
  return s
}
function picked(path: CrewTalent['path'], attribute: CrewTalent['attribute']) {
  for (let i = 1; i <= 100; i++) {
    const first = crewTalentOptions('crew-' + i)[0]
    if (first.attribute !== attribute || first.path !== path) continue
    const s = make(i)
    expect(stationCrewCommand(s, host, { kind: 'talent', teamId: s.teams[0].id, choice: 0 }).ok).toBe(true)
    return s
  }
  throw Error('sample')
}

describe('考核、天赋与成长账目', () => {
  it('两项候选方向不同，八方向近似等量，四档独立抽取，品质只随普通成长兑现', () => {
    const levels = [0,0,0,0], directions = new Map<string, number>()
    let duplicate = 0, topPairs = 0
    for (let i = 1; i <= 10_000; i++) {
      const pair = crewTalentOptions('crew-' + i)
      if (pair[0].attribute === pair[1].attribute && pair[0].path === pair[1].path) duplicate++
      if (pair.every(t => t.quality === 3)) topPairs++
      for (const t of pair) {
        levels[t.quality]++
        const key = t.attribute + t.path
        directions.set(key, 1 + (directions.get(key) ?? 0))
      }
    }
    expect(duplicate).toBe(0)
    expect(directions.size).toBe(8)
    for (const count of directions.values()) expect(Math.abs(count - 2500)).toBeLessThan(200)
    levels.forEach((n, i) => expect(Math.abs(n / 20000 - [.5,.3,.15,.05][i])).toBeLessThan(.015))
    expect(topPairs).toBeGreaterThan(0)
    const t = { attribute: 'engineering', path: 'specialist', quality: 3 } as const
    expect([0,24,48,72,100].map(g => talentBonus(t,g))).toEqual([0,1/12,1/6,.25,.25])
  })
  it('考核前不透露天赋，保留一项再考核，离线读回不重抽、无免费成长、服役后锁定', () => {
    let s = make(1, false)
    const teamId = s.teams[0].id
    expect(view(s).talentOptions).toBeUndefined()
    expect(stationCrewCommand(s,host,{ kind:'reroll',teamId,choice:0 }).ok).toBe(false)
    advanceStationCrew(s,host,30*minutes)
    const keep = view(s).talentOptions![1]
    expect(stationCrewCommand(s,host,{ kind:'reroll',teamId,choice:1 }).ok).toBe(true)
    advanceStationCrew(s,host,30*minutes-1)
    s = read(s)
    expect(view(s).talentOptions).toBeUndefined()
    advanceStationCrew(s,host,1)
    const choices = view(s).talentOptions!
    expect(choices).toEqual([keep,...crewTalentOptions(teamId,1)])
    expect(stationCrewCommand(s,host,{ kind:'reroll',teamId,choice:2 }).ok).toBe(true)
    advanceStationCrew(s,host,30*minutes)
    expect(view(read(s)).talentOptions![0]).toEqual(choices[2])
    expect(s.teams[0].growth).toBe(0)
    awardPlayerCrewExperience(s,['sim'],1)
    expect(read(s).teams[0].talent).toEqual(choices[2])
    expect(stationCrewCommand(s,host,{ kind:'reroll',teamId,choice:0 }).ok).toBe(false)
    const invalid = structuredClone(s)
    invalid.teams[0].talentDraw!.keptRound = 2
    expect(() => read(invalid)).toThrow()
  })
  it('专精先抵同方向点数，兼修只补属性，跨读档和分段训练不重发', () => {
    for (const path of ['specialist','versatile'] as const) {
      const s = picked(path, 'fireControl'), t = s.teams[0], teamId = t.id
      awardPlayerCrewExperience(s,['sim'],120)
      expect(specialtyAvailable(t)).toBe(path === 'specialist' ? 1 : 0)
      expect(stationCrewCommand(s,host,{ kind:'learn', teamId, skillId:'target-reading' }).ok).toBe(true)
      expect(t.spentPoints).toBe(path === 'specialist' ? 0 : 1)
      const split = read(s)
      awardPlayerCrewExperience(s,['sim'],crewTrainingMs(12, 72) / minutes)
      for (let growth = 12; growth < 72; growth++) awardPlayerCrewExperience(split,['sim'],crewTickMs(growth) / minutes)
      expect(read(split)).toEqual(read(s))
      expect(t.earnedPoints).toBe(18)
      expect(specialtyAvailable(t)).toBe(path === 'specialist' ? 2 : 0)
      expect(Object.values(effectiveAttributes(t)).reduce((n,v) => n+v,0)).toBe(path === 'specialist' ? 72 : 84)
      if (path === 'versatile') t.talentStudy!.push('command')
      else t.specialtySpent = 4
      expect(() => read(s)).toThrow()
    }
  })
  it('旧队不替玩家选天赋，学过的技能、待答与已花点数都保留，不借此洗掉旧队', () => {
    const s = make(), t = s.teams[0]
    awardPlayerCrewExperience(s,['sim'],40)
    expect(stationCrewCommand(s,host,{kind:'learn',teamId:t.id,skillId:'target-reading'}).ok).toBe(true)
    delete t.talent
    if (t.guidance?.basic) {
      t.eventCount++; s.eventsTotal++
      delete t.guidance
      delete t.log
    }
    const old = read(s)
    awardPlayerCrewExperience(old,['sim'],crewTrainingMs(4, 72) / minutes)
    const before = read(old).teams[0]
    expect(before.talent).toBeUndefined()
    expect(stationCrewCommand(old,host,{kind:'reroll',teamId:t.id,choice:1}).ok).toBe(false)
    expect(stationCrewCommand(old,host,{kind:'talent',teamId:t.id,choice:1}).ok).toBe(true)
    const next = read(old).teams[0]
    for (const key of ['skills','traits','spentPoints','pending','rng','eventCount'] as const) expect(next[key]).toEqual(before[key])
    expect(stationCrewCommand(old,host,{kind:'talent',teamId:t.id,choice:0}).ok).toBe(false)
  })
})

describe('特性分配与职责平衡', () => {
  it('同类修正合计后递减，高于原截断线时仍有收益，负面效果不被忽略', () => {
    const t = picked('specialist','fireControl').teams[0]
    t.skills = ['target-reading','bulkhead-watch']
    t.attributes.command = 6
    const factor = (id = 'target-reading') => crewCombatProfile(t).effects[id].magnitude
    t.traits = ['decisive']
    expect(factor()).toBeCloseTo(1.2)
    t.traits.push('soft-target')
    const first = factor()
    expect(first).toBeGreaterThan(1.2)
    expect(factor('bulkhead-watch')).toBeLessThan(1)
    t.traits.push('crossfire')
    expect(factor()).toBeGreaterThan(first)
    expect(factor()).toBeLessThan(1.4)
  })
  it('各条路径首点能用，机会不会占用通讯的名额或绕过属性门槛', () => {
    const categories = new Set<string>()
    let capped = 0
    for (const route of [...courses, 'battle', 'guard', 'escort'] as const) for (let i=1;i<=16;i++) {
      const s = make(i), t = s.teams[0]
      const runTo = (growth: number) => {
        const n = crewTrainingMs(t.growth, growth) / minutes
        if (route === 'battle') awardPlayerCrewExperience(s,['sim'],n)
        else if (route === 'guard' || route === 'escort') {
          markCrewDuty(s,t.id,route === 'guard' ? 'guard' : 'mission')
          awardCrewExperience(s,t.id,n,route)
        } else {
          if (!t.planned) stationCrewCommand(s,host,{kind:'plan',teamId:t.id,course:route})
          advanceStationCrew(s,host,n*minutes)
        }
      }
      runTo(4)
      expect(view(s).learnable.length,route).toBeGreaterThan(0)
      runTo(12)
      expect(view(s).learnable.some(id => CREW_SKILLS.some(k => k.id === id && k.cost === 2)),route).toBe(true)
      runTo(72)
      expect(t.growth).toBe(72)
      for (const skillId of view(s).learnable) {
        if (stationCrewCommand(s,host,{kind:'learn',teamId:t.id,skillId}).ok)
          categories.add(CREW_SKILLS.find(k => k.id === skillId)!.category)
      }
      expect(read(s)).toEqual(s)
      const count = (type: string) => t.traits.filter(id => traitKind(id) === type).length
      expect(count('numeric')).toBeLessThanOrEqual(6)
      expect(count('behavior')).toBeLessThanOrEqual(2)
      expect(count('learning')).toBeLessThanOrEqual(1)
      expect(activeHabits(t)).toHaveLength(count('behavior'))
      const profile = crewCombatProfile(t)
      for (const value of Object.values(profile.effects)) expect(value.magnitude).toBeLessThanOrEqual(1.4)
      if (Math.max(profile.damagePct, profile.defensePct) === .15) capped++
    }
    expect(categories.size).toBe(7)
    expect(capped).toBeLessThan(15)
  }, 20000)
  it('待答留出同类名额，旧队存在多种同轴偏好时先保留最早形成的决定', () => {
    const t = picked('specialist','engineering').teams[0]
    t.traits = ['soft-target']
    t.pending = { eventId:'test', options:[{kind:'trait',id:'protect-new'},{kind:'trait',id:'compare-logs'}] }
    expect(traitFilter(t)({kind:'trait',id:'drone-lanes'})).toBe(false)
    expect(traitFilter(t)({kind:'trait',id:'failure-file'})).toBe(false)
    delete t.pending
    expect(traitFilter(t)({kind:'trait',id:'crossfire'})).toBe(false)
    expect(traitFilter(t)({kind:'trait',id:'drone-lanes'})).toBe(true)
    t.traits.push('crossfire','drone-lanes','protect-new')
    expect(activeHabits(t)).toEqual(['soft-target','drone-lanes'])
  })
  it('机群火力不外溢到普通炮，守备动作不带到出击，首用和次数跨战斗读写一致', () => {
    const s = make(), t = s.teams[0]
    t.skills = ['drone-observation','watch-battery','field-stowage']
    t.traits = ['crossfire']
    const g = { shipId:'sim', aiAssignments:{}, playerStation:{ active:true, crew:s, shipLocks:{} } } as unknown as GameState
    const crew = playerBattleCrew(g,['sim'])!
    expect(crew.byTag.player.actions).toEqual(['drone-observation'])
    const unit = {tag:'player',weapons:[{src:'base',shotDmg:1000},{src:'drone',shotDmg:1000}]} as UnitSpec
    applyCrewSpec(crew,unit,'sim')
    expect(unit.weapons[0].shotDmg).toBe(1000)
    expect(unit.weapons[1].shotDmg).toBeCloseTo(1000*(1+crewTeamBonuses(t).damagePct))
    const b = {crew,startedAtGameMs:100,lastTickGameMs:700,units:{player:{side:'me'}}} as unknown as BattleState
    noteCrewAction(b,'player','drone-observation')
    noteCrewAction(b,'player','crossfire')
    b.crew = cleanBattleCrew(JSON.parse(JSON.stringify(crew)),b)
    expect(b.crew).toEqual(crew)
    b.lastTickGameMs += 1000
    noteCrewAction(b,'player','drone-observation')
    recordCrewBattleEvents(s,b.crew!.events)
    expect(t.battleEvents).toHaveLength(2)
    expect(t.battleEvents![0]).toMatchObject({atMs:600,count:2})
    expect(cleanBattleCrew({...crew,byTag:{player:{...crew.byTag.player,directDamagePct:1}}},b)).toBeUndefined()
    markCrewDuty(s,t.id,'guard')
    expect(crewCombatProfile(t).skills).toEqual(['drone-observation','watch-battery'])
  })
})
