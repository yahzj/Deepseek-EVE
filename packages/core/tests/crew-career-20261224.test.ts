import { describe, expect, it } from 'vitest'
import { createStationCrew, advanceStationCrew, stationCrewCommand, stationCrewView, crewTickMs,
  crewTrainingMs, stationCrewNextEventMs, markCrewDuty, cleanStationCrew, applyCrewReport,
  type StationCrew, type StationCrewHost, type StationCrewAction } from '../src/playerStation/crew'
import { CREW_COURSES, type CrewCourse } from '../src/playerStation/crewContent'
import { stationBattleCrew, settlePlayerBattleCrew } from '../src/playerStation/crewBattle'
import { noteCrewMastery } from '../src/playerStation/crewBattleEvents'
import { cleanBattleCrew } from '../src/combat/save/crew'
import { gameFixture } from '../../../tools/player-station-game/fixture'
import { serializeSaveFile, loadSaveFile } from '../src/save'
import { stationBackupStamp, stationBackupName, stationBackupTime } from '../../../apps/desktop/src/shared/stationBackup'
import { PlayerStationGameRuntime } from '../src/playerStation/gameRuntime'
import { buildSimContext } from '../../data/src/index'
import { addShipToFleet } from '../src/fleetBook'
import { addModule, fitModule } from '../src/equipment'
import type { BattleState, GameState } from '../src/state'
import type { StationSecurityReport } from '../src/playerStation/securityModel'

const minute = 60_000, hour = 60 * minute
const host: StationCrewHost = {
  residents: () => Array.from({length: 120}, (_, i) => i), personAvailable: () => true, ready: () => true,
  ship: () => ({ tier: 1, home: true, available: true, trainingTags: Object.keys(CREW_COURSES) }),
  claimShip: () => true, releaseShip: () => {}, teamAvailable: () => true, trainingReady: () => true,
  serviceOnline: () => true, trainingOnline: () => true,
}
const read = (s: StationCrew, h = host) => cleanStationCrew(JSON.parse(JSON.stringify(s)), h)
function run(s: StationCrew, a: StationCrewAction, h = host) {
  const result = stationCrewCommand(s, h, a)
  if (!result.ok) throw Error(JSON.stringify([a, result]))
  return result.teamId!
}
function create(s: StationCrew) {
  const id = run(s,{kind:'create',shipId:'ship-' + s.sequence,tier:3})
  advanceStationCrew(s,host,30*minute)
  return s.teams.find(t => t.id === id)!
}
function train(s: StationCrew, teamId: string, course: CrewCourse, target = 72) {
  const from = s.teams.find(t => t.id === teamId)!.growth
  run(s, {kind:'plan',teamId,course,target})
  advanceStationCrew(s,host,crewTrainingMs(from, target))
}
const report = (teamId:string, shipId:string, extra: Partial<StationSecurityReport> = {}):StationSecurityReport =>
  ({ id:1, clockMs:0, kind:'escort', teamIds:[teamId], shipIds:[shipId], outcome:'victory',
    durationMs:20*minute, ammoUsed:{}, reward:{}, experience:20, materialRisk:false, ...extra })
function voyages(s:StationCrew, n:number, extra:Partial<StationSecurityReport> = {}) {
  const t = s.teams[0]
  expect(markCrewDuty(s,t.id,'mission')).toBe(true)
  for (let i=0; i<n; i++) applyCrewReport(s,report(t.id,t.shipId!,{id:i+1,...extra}),host)
  expect(markCrewDuty(s,t.id,'idle')).toBe(true)
}

describe('舰员服役与轮训',()=>{
  it('六段工时精确跨界，72 格后不再抽普通成长事件，连续和离线读档分段一致',()=>{
    const s = createStationCrew(), t = create(s)
    run(s,{kind:'plan',teamId:t.id,course:'damage-control',rotate:true,target:72})
    const once = read(s)
    advanceStationCrew(once,host,296*hour)
    expect(once.teams[0]).toMatchObject({growth:72,earnedPoints:18,planned:false,activity:'idle'})
    let split=s
    for (const [idx,total] of [2,8,44,104,188,296].entries()) {
      expect(crewTickMs(idx*12)).toBe([10,30,180,300,420,540][idx]*minute)
      advanceStationCrew(split,host,(total+.5)*hour-split.clockMs-1)
      expect(split.teams[0].growth).toBe(idx*12+11)
      expect(stationCrewNextEventMs(split,host)).toBe(1)
      split=read(split)
      advanceStationCrew(split,host,1)
      expect(split.teams[0].growth).toBe((idx+1)*12)
    }
    expect(split).toEqual(once)
    const prev=structuredClone(split.teams[0])
    advanceStationCrew(split,host,300*hour)
    expect(split.teams[0]).toEqual(prev)
  })
  it('30 队四席自动轮训，不因队列顺序饥饿，目标到达释放席位',()=>{
    const h = {...host, seats:()=>Array.from({length:4},(_,i)=>({cellIndex:Math.floor(i/2),slot:i%2,online:true}))}
    const s=createStationCrew()
    for(let i=0;i<30;i++) run(s,{kind:'create',shipId:'s'+i,tier:3},h)
    advanceStationCrew(s,h,4*hour)
    const order=s.teams.map(t=>t.id)
    const cmd={kind:'batch' as const,teamIds:order,course:'fire-control' as const,rotate:true,target:12}
    expect(stationCrewCommand(s,h,{...cmd,target:39}).ok).toBe(false)
    expect(s.teams.every(t=>!t.planned)).toBe(true)
    run(s,cmd,h)
    advanceStationCrew(s,h,8*40*minute)
    expect(Math.min(...s.teams.map(t=>t.growth))).toBe(4)
    expect(s.teams.map(t=>t.id)).toEqual(order)
    const offline=read(s,h)
    advanceStationCrew(s,h,16*hour)
    for(let i=0;i<16;i++)advanceStationCrew(offline,h,hour)
    expect(read(offline,h)).toEqual(s)
    expect(s.teams.every(t=>t.growth===12&&!t.planned&&!t.seat)).toBe(true)
  })
  it('护航沿用已配维修设备的损管课程，出勤占用时间不可重复抵扣，未完成的任务不授进阶',()=>{
    const s=createStationCrew(),t=create(s)
    train(s,t.id,'damage-control',12)
    voyages(s,3)
    expect(t.attributes).toEqual({engineering:10,command:4,piloting:0,fireControl:0})
    expect(t.career?.sorties).toBe(3)
    voyages(s,1,{outcome:'defeat',experience:5})
    expect(read(s).teams[0]).toMatchObject({progressMs:5*minute,tickCourse:'damage-control'})
    for(const r of [{drill:true},{kind:'returned' as const},{experience:0},{shipIds:['missing']}]) voyages(s,1,r)
    expect(t.career?.sorties).toBe(3)
    expect(t.progressMs).toBe(5*minute)
    expect(stationCrewView(s,host).teams[0].career.limit).toBe(0)
  })
  it('满练旧队可补实战，保存进阶开关，防止重复选取和伪造上限，重组保留人口和船',()=>{
    let s=createStationCrew()
    const id=create(s).id
    train(s,id,'damage-control')
    expect(s.teams[0].career?.mastered ?? []).toEqual([])
    s=read(s)
    const t=s.teams[0], skillId='bulkhead-watch'
    run(s,{kind:'learn',teamId:id,skillId})
    const a={kind:'master',teamId:id,skillId} as const
    const before=structuredClone(t)
    voyages(s,2)
    expect(stationCrewCommand(s,host,a).ok).toBe(false)
    voyages(s,1)
    run(s,a)
    expect(stationCrewCommand(s,host,a).ok).toBe(false)
    expect(t.earnedPoints).toBe(18)
    expect(t.skills).toEqual(before.skills)
    expect(t.traits).toEqual(before.traits)
    expect(t.eventCount).toBe(before.eventCount)
    const profile=()=>stationBattleCrew({playerStation:{crew:s}} as GameState,[t.shipId!])!.byTag.player
    expect(profile().masteries).toEqual([skillId])
    run(s,{kind:'masterToggle',teamId:id,skillId,enabled:false})
    expect(profile().masteries).toBeUndefined()
    run(s,{kind:'masterToggle',teamId:id,skillId,enabled:true})
    voyages(s,3)
    expect(stationCrewView(s,host).teams[0].career.limit).toBe(2)
    voyages(s,6)
    expect(stationCrewView(s,host).teams[0].career.limit).toBe(3)
    expect(read(s)).toEqual(s)
    const bad=structuredClone(s)
    bad.teams[0].career!.sorties=1
    expect(()=>read(bad)).toThrow()
    run(s,{kind:'reorganize',teamId:id,confirm:true})
    expect(s.teams[0]).toMatchObject({members:t.members,shipId:t.shipId,growth:0,skills:[]})
    expect(s.teams[0].career).toBeUndefined()
  })
  it('进阶有实绩才能带教，教学占用一次普通机会，不复制老队的能力',()=>{
    const s=createStationCrew(), t=create(s), student=create(s), skillId='surplus-routing'
    train(s,t.id,'damage-control')
    run(s,{kind:'learn',teamId:t.id,skillId})
    voyages(s,3)
    run(s,{kind:'master',teamId:t.id,skillId})
    const teach={kind:'mentor',teamId:student.id,teacherId:t.id,skillId} as const
    expect(stationCrewCommand(s,host,teach).ok).toBe(false)
    const ev={teamId:t.id,shipId:t.shipId!,targetShipId:t.shipId!,skillId,count:1,masteryCount:1,amount:120,atMs:1}
    voyages(s,1,{battleMs:3000,crewEvents:[ev]})
    run(s,teach)
    run(s,{kind:'mentor',teamId:student.id})
    expect(student.career?.mentoring).toBeUndefined()
    run(s,teach)
    train(s,student.id,'damage-control',24)
    expect(student.opportunities).toContain(skillId)
    expect(student.skills).toEqual([])
    expect(student.earnedPoints).toBe(6)
    expect(student.career?.mastered).toEqual([])
    expect(stationCrewCommand(s,host,teach).ok).toBe(false)
    expect(read(s)).toEqual(s)
  })
  it('随玩家作战快照保留进阶，战斗报告幂等，撤离与无交火短局不计',()=>{
    const s=createStationCrew(), t=create(s), id=t.id, shipId=t.shipId!,skillId='target-reading'
    train(s,id,'fire-control')
    run(s,{kind:'learn',teamId:id,skillId})
    voyages(s,3)
    const a={kind:'master' as const,teamId:id,skillId}
    expect(stationCrewCommand(s,host,a).ok).toBe(false)
    const state={playerStation:{crew:s,shipLocks:{},history:{crewGrowthPeak:0}},fleet:{[shipId]:{}}} as unknown as GameState
    const fight=()=>({crew:{...stationBattleCrew(state,[shipId])!,source:'player'},stats:{foeShots:2,meDmg:5},
      startedAtGameMs:0,lastTickGameMs:10000,ended:'me',units:{player:{side:'me',hp:{h:1}}}} as unknown as BattleState)
    const retreat=fight(); retreat.ended=null
    settlePlayerBattleCrew(state,retreat)
    const short=fight(); short.stats.foeShots=0
    settlePlayerBattleCrew(state,short)
    expect(t.career?.sorties).toBe(3)
    const first=fight()
    settlePlayerBattleCrew(state,first);settlePlayerBattleCrew(state,first)
    expect(t.career?.sorties).toBe(4)
    run(s,a)
    const next=fight()
    noteCrewMastery(next,'player',skillId)
    next.crew=cleanBattleCrew(next.crew,next)
    expect(next.crew?.events[0]?.masteryCount).toBe(1)
    expect(next.crew?.byTag.player.masteries).toEqual([skillId])
    settlePlayerBattleCrew(state,next)
    expect(t.career?.proven).toEqual([skillId])
    expect(read(s)).toEqual(s)
  })
  it('跨职责只按本格有效工时最多的来源结算，换课和重读不改变归属',()=>{
    const s=createStationCrew(), t=create(s)
    run(s,{kind:'plan',teamId:t.id,course:'fire-control'})
    advanceStationCrew(s,host,minute)
    run(s,{kind:'plan',teamId:t.id,course:'damage-control'})
    advanceStationCrew(s,host,6*minute)
    run(s,{kind:'plan',teamId:t.id,course:'fire-control'})
    const next=read(s)
    advanceStationCrew(next,host,3*minute)
    expect(read(next).teams[0]).toMatchObject({growth:1,attributes:{engineering:1,fireControl:0}})
    expect(next.teams[0].tickWork).toBeUndefined()
    t.tickWork![1].ms++
    expect(()=>read(s)).toThrow()
  })
  it('旧整档不补发经历，完整序列化保留轮训状态和跨越十分钟的单格进度',()=>{
    const {state}=gameFixture('crew')
    const now=Date.now()
    const g=state.playerStation!
    const t=g.crew.teams[0]
    const ctx = buildSimContext(), tierThreeShip = addShipToFleet(state, 'sh-humpback')
    addModule(state, 'mod-turret-kin-1', 1)
    expect(fitModule(state, 'mod-turret-kin-1', ctx, { shipId: tierThreeShip }).ok).toBe(true)
    t.shipId = tierThreeShip
    t.tier = 3
    t.members = [0, 1, 2]
    t.potential = 72
    expect(t.career).toBeUndefined()
    const load=()=>loadSaveFile(serializeSaveFile(state,now)).state.playerStation!.crew
    expect(load()).toEqual(g.crew)
    const prev=JSON.parse(serializeSaveFile(state,now))
    delete prev.state.playerStation.crew.careerVersion
    const old=JSON.stringify(prev)
    expect(stationBackupStamp(old)).toBe(prev.savedAtWallMs)
    const name=stationBackupName(prev.savedAtWallMs,0,old)
    expect(name).toContain('station-crew-')
    expect(stationBackupTime(name)).toBe(prev.savedAtWallMs)
    const restored=loadSaveFile(old).state
    expect(restored.playerStation!.crew).toEqual(g.crew)
    expect(stationBackupStamp(serializeSaveFile(restored,now))).toBeUndefined()
    voyages(g.crew,3,{battleMs:6000})
    run(g.crew,{kind:'learn',teamId:t.id,skillId:'target-reading'})
    run(g.crew,{kind:'master',teamId:t.id,skillId:'target-reading'})
    expect(load()).toEqual(g.crew)
    const runtime=new PlayerStationGameRuntime(state,ctx)
    runtime.advance(30*minute)
    const beforeProgress = t.progressMs
    const planResult = runtime.command('crew',{kind:'plan',course:'fire-control',teamId:t.id,target:48,rotate:true})
    expect(planResult.ok).toBe(true)
    runtime.advance(45*minute)
    expect(t.progressMs).toBe(beforeProgress + 45*minute)
    expect(load()).toEqual(g.crew)
  })
  it('一半旧格在新制仍是一半，保留全部旧队内容且只迁移一次',()=>{
    const s=createStationCrew(), t=create(s)
    train(s,t.id,'fire-control',48)
    delete t.career
    delete s.careerVersion
    t.progressMs=5*minute
    t.tickTag='fire-control'
    const r=read(s)
    expect(r.teams[0].progressMs).toBe(3.5*hour)
    expect(t.progressMs).toBe(5*minute)
    expect(read(r)).toEqual(r)
    expect(r.teams[0].traits).toEqual(t.traits)
    expect(r.teams[0].opportunities).toEqual(t.opportunities)
    expect(r.teams[0].career).toBeUndefined()
  })
})
