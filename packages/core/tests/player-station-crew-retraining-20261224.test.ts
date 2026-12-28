import { describe, expect, it } from 'vitest'
import { advanceStationCrew, awardPlayerCrewExperience, cleanStationCrew, createStationCrew, crewCombatProfile, crewTrainingMs, markCrewDuty,
  stationCrewCommand, stationCrewNextEventMs, stationCrewView, type StationCrew, type StationCrewHost, type StationCrewAction } from '../src/playerStation/crew'
import { CREW_COURSES, CREW_SKILLS, type CrewCourse } from '../src/playerStation/crewContent'
import { type CrewTalent } from '../src/playerStation/crewTraining'
import { CREW_SELECTION_MS, crewTalentOptions } from '../src/playerStation/crewSelection'
import { selectionChanges, selectionSnapshot } from '../src/playerStation/crewRetraining'
import { gameFixture } from '../../../tools/player-station-game/fixture'
import { buildSimContext } from '../../data/src/index'
import { PlayerStationGameRuntime } from '../src/playerStation/gameRuntime'
import { loadSaveFile, serializeSaveFile } from '../src/save'
import { ALL_STATION_RESEARCH } from '../src/playerStation/research'

const min = 60_000, round = CREW_SELECTION_MS
const cells = [{ cellIndex: 7, level: 3, online: true, factor: 0.8 }]
const host: StationCrewHost = {
  residents: () => [0,1,2,3,4,5,6,7,8], personAvailable: () => true, ready: () => true,
  ship: () => ({ tier: 1, home: true, available: true, trainingTags: Object.keys(CREW_COURSES) as CrewCourse[] }),
  claimShip: () => true, releaseShip: () => {}, teamAvailable: () => true, trainingReady: () => true,
  selectionCells: () => cells, serviceOnline: () => true,
}
const target: CrewTalent = {attribute:'command', path:'specialist', quality:3}
const read = (s: StationCrew) => cleanStationCrew(JSON.parse(JSON.stringify(s)), host)
const view = (s: StationCrew) => stationCrewView(s, host)
const run = (s: StationCrew, a: StationCrewAction) => {
  const result = stationCrewCommand(s, host, a)
  if (!result.ok) throw Error(JSON.stringify([a,result]))
  return result.teamId!
}
function reject(s: StationCrew, a: StationCrewAction, h = host) {
  const before = structuredClone(s)
  expect(stationCrewCommand(s,h,a).ok).toBe(false)
  expect(s).toEqual(before)
}
function create(s: StationCrew, shipId: string, n: number) {
  const teamId = run(s,{kind:'create',shipId, tier:3})
  advanceStationCrew(s,host,round)
  if (n) awardPlayerCrewExperience(s,[shipId],crewTrainingMs(0, n) / min)
  return teamId
}
const reset = (teamId: string) => ({ kind:'reorganize', teamId, confirm:true } as const)

describe('整队退役和作战资料硬盘', () => {
  it.each([[0,0],[3,0],[4,1],[23,5],[24,6],[48,12],[72,18]])('按 %i 格结算一次，封存、复岗和重放均不发放', (growth, expected) => {
    let s = createStationCrew()
    const teamId = create(s,'one',growth)
    const old = s.teams[0]
    const skillId = view(s).teams[0].learnable[0]
    if (skillId) run(s,{kind:'learn',teamId,skillId})
    expect(view(s).teams[0].retireYield).toBe(expected)
    run(s,{kind:'archive',teamId})
    reject(s,reset(teamId))
    run(s,{kind:'restore',teamId,shipId:'one'})
    expect(view(s).retraining.drives).toBe(0)
    const id = run(s,reset(teamId))
    expect(id).not.toBe(teamId)
    s = read(s)
    expect(s.teams).toHaveLength(1)
    expect(s.teams[0]).toMatchObject({ id, members: old.members, shipId:'one', tier:3, potential:72, growth:0,
      activity:'qualifying', qualificationMs:0, skills:[], traits:[], opportunities:[], spentPoints:0, earnedPoints:0,
      eventCount:0, choiceCount:0, attributes:{ fireControl:0,piloting:0,engineering:0,command:0 } })
    for (const key of ['log','recent','pending','battleEvents','talent','guidance','talentStudy','machineSkills']) {
      expect(s.teams[0]).not.toHaveProperty(key)
    }
    reject(s,reset(teamId))
    reject(s,reset(id))
    expect(view(s).retraining.drives).toBe(expected)
    expect(view(s).retraining.history).toEqual([expect.objectContaining({ id:teamId, successor:id, log:old.log ?? [], growth })])
    run(s,{kind:'disband',teamId:id})
    expect(view(read(s)).retraining.drives).toBe(expected)
  })
  it('拒绝未确认、无效定向、离港、守备、排课、设施停机和跨队操作，旧存档默认无物资', () => {
    let s = createStationCrew()
    const teamId = create(s,'one',24)
    s = read(s)
    expect(s).not.toHaveProperty('retraining')
    const a = reset(teamId)
    reject(s,{ ...a, confirm:false } as unknown as StationCrewAction)
    reject(s,{ ...a, target:{ ...target, quality:4 } as unknown as CrewTalent })
    reject(s,{ ...a, target },{ ...host,selectionCells:()=>[] })
    reject(s,a,{ ...host,serviceOnline:()=>false })
    reject(s,a,{ ...host,ship:()=>undefined })
    reject(s,a,{ ...host,teamAvailable:()=>false })
    expect(markCrewDuty(s,teamId,'guard')).toBe(true)
    reject(s,a)
    expect(markCrewDuty(s,teamId,'idle')).toBe(true)
    run(s,{kind:'plan',teamId,course:'fire-control'})
    reject(s,a)
    run(s,{kind:'pause',teamId})
    reject(s,a)
    expect(view(s).retraining.drives).toBe(0)
  })
  it('两队合并余额，按原价兑换后指定第三队教学，保留普通事件总数和技能点来源', () => {
    let s = createStationCrew()
    const a = create(s,'a',24), b = create(s,'b',48), teamId = create(s,'c',48)
    run(s,reset(a))
    run(s,reset(b))
    s = read(s)
    const get = () => view(s).teams.find(t => t.id === teamId)!
    const skill = (cost: number) => CREW_SKILLS.find(k => k.cost === cost && !get().machineBlocks[k.id])!.id
    const medium = skill(2), advanced = skill(3)
    const initial = s.eventsTotal
    reject(s,{kind:'exchange',skillId:'target-reading'})
    reject(s,{kind:'exchange',skillId:advanced},{ ...host, trainingReady:()=>false })
    for (const [skillId, balance] of [[advanced,6],[medium,0]] as const) {
      reject(s,{kind:'teach',teamId,skillId})
      run(s,{kind:'exchange',skillId})
      s = read(s)
      expect(view(s).retraining.drives).toBe(balance)
      expect(view(s).retraining.inventory[skillId]).toBe(1)
      const learn = {kind:'teach',teamId,skillId} as const
      reject(s,learn,{...host,trainingReady:()=>false})
      reject(s,{...learn,teamId:s.teams[0].id})
      const before = get(), price = before.skillCosts[skillId]
      run(s,learn)
      s = read(s)
      reject(s,learn)
      expect(view(s).retraining.inventory[skillId]).toBe(0)
      expect(get().spentPoints - before.spentPoints).toBe(price.general)
      expect((get().specialtySpent ?? 0) - (before.specialtySpent ?? 0)).toBe(price.specialty)
      expect(crewCombatProfile(get()).skills).toContain(skillId)
      expect(s.eventsTotal).toBe(initial)
    }
    reject(s,{kind:'exchange',skillId:medium})
    expect(get().machineSkills).toEqual([advanced,medium])
    for (const corrupt of [
      (t: StationCrew) => t.retraining!.history.push(t.retraining!.history[0]),
      (t: StationCrew) => t.retraining!.purchased[advanced]++,
      (t: StationCrew) => t.retraining!.used[medium]--,
      (t: StationCrew) => delete t.teams[2].machineSkills,
      (t: StationCrew) => t.teams[2].machineSkills!.push(advanced),
      (t: StationCrew) => delete t.retraining,
    ]) {
      const bad = structuredClone(s)
      corrupt(bad)
      expect(()=>read(bad)).toThrow()
    }
  })
  it('属性不足、已有普通机会和已学技能不消耗机器或点数', () => {
    const s = createStationCrew()
    const a = create(s,'a',72), teamId = create(s,'b',24)
    run(s,reset(a))
    const b = view(s).teams[1]
    const skillId = b.learnable.find(id => CREW_SKILLS.find(k => k.id === id)!.cost === 2)!
    const missing = CREW_SKILLS.find(k => k.cost === 2 && b.machineBlocks[k.id] === 'attributes')!.id
    for (const id of [skillId,missing]) {
      run(s,{kind:'exchange',skillId:id})
      reject(s,{kind:'teach',teamId,skillId:id})
    }
    run(s,{kind:'learn',teamId,skillId})
    reject(s,{kind:'teach',teamId,skillId})
    expect(view(read(s)).retraining.inventory).toEqual({ [skillId]:1, [missing]:1 })
  })
})

describe('共享选拔中心，按实际供电工时推进', () => {
  it('二队共用一座，停选即让位，停电与失船保留轮次，手选不重复考核', () => {
    let s = createStationCrew()
    const a = run(s,{kind:'create',shipId:'a'})
    const b = run(s,{kind:'create',shipId:'b'})
    for (const teamId of [a,b]) run(s,{kind:'select',teamId,target})
    expect(view(s).seatUsed).toBe(0)
    expect(view(s).retraining.cells[0].teamId).toBe(a)
    expect(stationCrewNextEventMs(s,host)).toBe(24*min)
    advanceStationCrew(s,host,11*min+23)
    const progress = structuredClone(s.teams[0].selection)
    advanceStationCrew(s,{ ...host,selectionCells:()=>[] },600*min)
    s = read(s)
    expect(s.teams[0].selection).toEqual(progress)
    run(s,{kind:'stopSelection',teamId:a})
    expect(view(s).retraining.cells[0].teamId).toBe(b)
    advanceStationCrew(s,host,24*min)
    expect(s.teams[1].selection?.rounds).toBe(1)
    expect(s.teams[0].selection?.progressMs).toBe(progress?.progressMs)
    run(s,{kind:'acceptSelection',teamId:b,choice:0})
    expect(view(s).seatUsed).toBe(1)
    expect(view(s).teams[1].talent).toBeDefined()
    reject(s,{kind:'acceptSelection',teamId:b,choice:0})
    run(s,{kind:'select',teamId:a,target})
    delete s.teams[0].shipId
    s = read(s)
    advanceStationCrew(s,host,round)
    expect(s.teams[1].activity).toBe('idle')
    expect(s.teams[0].selection).toEqual(progress)
    run(s,{kind:'bind',teamId:a,shipId:'c'})
    advanceStationCrew(s,host,13*min-23)
    expect(s.teams[0].selection?.rounds).toBe(1)
    expect(read(s)).toEqual(s)
  })
  it('手选考核完成后改自动，保留本队最佳项，命中后不占二次考核席', () => {
    const s = createStationCrew(), teamId = create(s,'a',0)
    const chosen = view(s).teams[0].talentOptions![0]
    run(s,{kind:'select',teamId,target:chosen})
    expect(read(s).teams[0]).toMatchObject({ activity:'idle', talent:chosen, selectionResult:{rounds:0} })
    expect(view(s).seatUsed).toBe(0)
    reject(s,{kind:'select',teamId,target})
  })
  it('独立队列，跨轮进度和读档与连续推进一致，命中只转考核一次', () => {
    const h = { ...host,selectionCells:()=>[...cells,{...cells[0],cellIndex:15,level:2,factor:1}] }
    const s = createStationCrew()
    for (const key of ['a','b']) {
      const teamId = run(s,{kind:'create',shipId:key})
      const first = crewTalentOptions(teamId,1,{target,support:key === 'a' ? 2 : 1})
      const aim = first.find(c=>c.attribute !== target.attribute) ?? first[0]
      run(s,{kind:'select',teamId,target:{ ...aim,quality:0 }})
    }
    const offline = read(s)
    const start = selectionSnapshot(offline)
    expect(stationCrewView(s,h).retraining.cells.map(c=>c.teamId)).toEqual(['crew-1','crew-2'])
    advanceStationCrew(offline,h,720*min)
    let online = s
    for (const elapsed of [37731,24*min-37731,4*min,15*min,677*min]) {
      advanceStationCrew(online,h,elapsed)
      online = read(online)
    }
    expect(online).toEqual(read(offline))
    expect(selectionChanges(start,offline)).toEqual(offline.teams.map(t=>expect.objectContaining({
      name:t.name, talent:t.talent, rounds:t.selectionResult!.rounds, qualifying:false,
    })))
    expect(selectionChanges(selectionSnapshot(offline),read(offline))).toEqual([])
    for (const team of offline.teams) {
      expect(team.selectionResult?.rounds).toBeGreaterThan(0)
      expect(team.activity).toBe('idle')
      expect(team.growth).toBe(0)
    }
    expect(view(offline).retraining.drives).toBe(0)
  })
  it('真实整档保留未答通讯、锁定轮次、累计历史和挂起状态，复读不重领', () => {
    const {state} = gameFixture('crew')
    const g = state.playerStation!, ctx = buildSimContext(), now = Date.now()
    g.development.expanded = true
    g.research.progressMs = ALL_STATION_RESEARCH[0].durationMs
    g.research.completed = true
    g.history.refiningPeak = 1
    for (const p of ALL_STATION_RESEARCH.filter(p=>['station-dispatch','station-simulation'].includes(p.id))) {
      g.research.archives[p.id] = {progressMs:p.durationMs, completed:true}
    }
    g.station.cells.push({cellIndex:12,kind:'selection',enabled:true})
    const rt = new PlayerStationGameRuntime(state,ctx), old = g.crew.teams[0]
    const earned = Math.floor(old.growth/4), sent = g.crew.lastChoiceAtMs
    const result = rt.command('crew',{...reset(old.id),target:{ ...target, quality:0 }})
    expect(result.ok).toBe(true)
    expect(rt.crewView().teams[0].selectionView?.durationMs).toBe(27*min)
    rt.advance(7*min+13)
    const reload = () => loadSaveFile(serializeSaveFile(state,now)).state
    const partial = reload()
    expect(partial.playerStation).toEqual(g)
    const rt2 = new PlayerStationGameRuntime(partial,ctx)
    expect(rt2.command('crew',{kind:'reply',teamId:old.id,choice:0}).ok).toBe(false)
    expect(rt2.command('crew',reset(old.id)).ok).toBe(false)
    const h = rt2.crewView().retraining.history[0]
    expect(h.pendingId).toBe(old.pending!.eventId)
    expect(h.log).toEqual(old.log)
    expect(rt2.crewView().lastChoiceAtMs).toBe(sent)
    const id = result.teamId!
    expect(rt2.command('crew',{kind:'stopSelection',teamId:id}).ok).toBe(true)
    rt2.advance(3*round)
    expect(rt2.crewView().teams[0].selection).toMatchObject({rounds:0,stopped:true})
    expect(rt2.command('crew',{kind:'select',teamId:id,target:{ ...target,quality:0 }}).ok).toBe(true)
    rt2.advance(24*60*min)
    const loaded = loadSaveFile(serializeSaveFile(partial,now)).state
    expect(loaded.playerStation?.crew).toEqual(partial.playerStation!.crew)
    expect(rt2.crewView().retraining.drives).toBe(earned)
    expect(rt2.crewView().teams[0]).toMatchObject({id,activity:'idle',growth:0,talent:{attribute:target.attribute,path:target.path}})
  })
})
