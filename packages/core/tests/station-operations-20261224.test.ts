import { describe,expect,it } from 'vitest'
import { buildSimContext } from '../../data/src'
import { createInitialState } from '../src/state'
import { loadSaveFile,serializeSaveFile } from '../src/save'
import { createPlayerStationGame,cleanPlayerStationGame } from '../src/playerStation/gameSave'
import { PlayerStationGameRuntime } from '../src/playerStation/gameRuntime'
import { developmentBill } from '../src/playerStation/development'
import { playerStationBill } from '../src/playerStation/runtime'
import { workAt,workSummary } from '../src/playerStation/plannedWorks'
import { stationBackupName,stationBackupStamp,stationBackupTime } from '../../../apps/desktop/src/shared/stationBackup'
import { PLAYER_FACILITIES } from '../src/playerStation/rules'
import { incomingEstimate,receptionEstimate } from '../src/playerStation/arrivalEstimate'
import { advanceStationPopulation,createStationPopulation,stationPopulationCommand,stationPopulationNextEventMs } from '../src/playerStation/population'
import { researchCompleted } from '../src/playerStation/research'

const minute=60000
const ctx=buildSimContext()
function setup(){
  const state=createInitialState({nowWallMs:1,seed:23})
  state.exploredGalaxies=[...ctx.galaxies.keys()]
  const g=state.playerStation=createPlayerStationGame()
  g.active=g.discovered=g.station.built=true
  g.station.cells=(['power','life-support','service','research'] as const).map((kind,cellIndex)=>({kind,cellIndex,enabled:true}))
  g.population.people.slice(0,4).forEach(p=>{p.status='resident';p.receiveMs=120000})
  g.training.qualifications.splice(0,4,'engineer','engineer','researcher','researcher')
  for(const id of ctx.items.keys()) state.warehouse.items[id]=50_000_000
  const r=new PlayerStationGameRuntime(state,ctx)
  const run=(domain:string,a:unknown)=>expect(r.command(domain,a),JSON.stringify(a)).toEqual({ok:true})
  const learn=(projectId:string,minutes:number)=>{
    run('research',{kind:'assign',cellIndex:3,personIndex:2,projectId})
    r.advance(minutes*minute)
  }
  return {state,r,g,run,learn}
}
function total(bill:Record<string,number>){
  return Object.entries(bill).reduce((v,[id,n])=>v+n*ctx.items.get(id)!.baseSellPriceIsk,0)
}
describe('两次扩建的费用与旧账',()=>{
  it('三档按主体估值的 1、3、10 倍，工程学逐项扣减',()=>{
    const {g,r}=setup()
    for(const level of [0,1,2,3,4,5]) {
      const host={...r.developmentHost,engineeringLevel:()=>level}
      const base=50_000_000*(100-8*level)/100
      g.development.expanded=false
      expect(total(playerStationBill(host))).toBe(base)
      expect(total(developmentBill('expand',undefined,host)!)).toBe(base*3)
      g.development.expanded=true
      expect(total(developmentBill('expand',undefined,host)!)).toBe(base*10)
    }
  })
  it.each([false,true])('旧档已开工扩建按原实耗退款并备份，已扩建 %s',expanded=>{
    const {state,g,r,run,learn}=setup()
    learn('station-expansion-1',60)
    if(expanded) {
      run('development',{kind:'expand'})
      r.advance(240*minute)
      learn('station-truss',240)
    }
    run('development',{kind:'expand'})
    r.advance((expanded?180:120)*minute)
    const p=g.development.projects[0]
    const bill={'min-tritanium':500000,'part-frame':30000,'part-armor-plate':20000,'part-cable':15000,
      'part-circuit':15000,'part-coolant':15000,'part-gyro':2500,'part-lens':2500}
    p.spent=Object.fromEntries(Object.entries(bill).map(([k,n])=>[k,n*(expanded?2:1)]))
    const old=JSON.parse(serializeSaveFile(state,123))
    delete old.state.playerStation.development.costVersion
    const raw=JSON.stringify(old)
    expect(stationBackupStamp(raw)).toBe(123)
    expect(stationBackupName(123,0,raw)).toBe('save-station-operations-123.json')
    expect(stationBackupTime(stationBackupName(123,1,raw))).toBe(123)
    const restored=loadSaveFile(raw).state
    const after=restored.playerStation!
    expect(after.development.projects[0]).toMatchObject({...p,legacyExpansion:true})
    expect(cleanPlayerStationGame(after)).toEqual(after)
    expect(stationBackupStamp(serializeSaveFile(restored,123))).toBeUndefined()
    const tampered=structuredClone(after)
    tampered.development.projects[0].spent['part-frame']++
    expect(()=>cleanPlayerStationGame(tampered)).toThrow()
    const live=new PlayerStationGameRuntime(restored,ctx)
    const before=restored.warehouse.items['part-frame']
    expect(live.command('development',{kind:'cancel',projectIndex:0}).ok).toBe(true)
    expect(live.command('development',{kind:'cancel',projectIndex:0}).ok).toBe(false)
    expect(restored.warehouse.items['part-frame']-before).toBe(expanded?30000:15000)
    expect(live.command('development',{kind:'expand'}).ok).toBe(true)
    expect(after.development.projects[0].spent).toEqual(developmentBill('expand',undefined,live.developmentHost))
  })
})
describe('研究和接人时间',()=>{
  it('前置研究排到目标前，保留手动暂停和原进度。开工后串起泊位和战损修复',()=>{
    const {r,g,run}=setup()
    run('research',{kind:'assign',cellIndex:3,personIndex:2,projectId:'station-warning'})
    r.advance(12*minute)
    const progress=g.research.progressMs
    expect(progress).toBe(12*minute*11/10)
    run('research',{kind:'pause'})
    run('research',{kind:'enqueue',projectId:'station-training'})
    run('research',{kind:'enqueue',projectId:'station-equipment'})
    run('research',{kind:'sequence',projectId:'station-refit'})
    expect(g.research.queue).toEqual(['station-manufacturing','station-berth','station-equipment','station-refit','station-training'])
    expect(g.research.assignment?.paused).toBe(true)
    r.advance(12*minute)
    expect(g.research.progressMs).toBe(progress)
    run('research',{kind:'resume'})
    r.advance((48+90+120+150+180)*minute)
    expect(researchCompleted(g.research,'station-refit')).toBe(true)
    expect(g.research.projectId).toBe('station-training')
    expect(cleanPlayerStationGame(g)).toEqual(g)
  })
  it('研究卡在缺前置时允许重新排序，无空转，无重复选择',()=>{
    const {g,r,run}=setup()
    run('research',{kind:'assign',cellIndex:3,personIndex:2,projectId:'station-expansion-1'})
    run('research',{kind:'enqueue',projectId:'station-refit'})
    r.advance(61*minute)
    expect(g.research.projectId).toBe('station-refit')
    expect(r.researchView().blocked).toBe('project')
    for(let i=0;i<2;i++) run('research',{kind:'sequence',projectId:'station-refit'})
    expect(g.research.projectId).toBe('station-warning')
    expect(g.research.queue).toEqual(['station-manufacturing','station-berth','station-equipment','station-refit'])
    expect(cleanPlayerStationGame(g)).toEqual(g)
  })
  it('首次单独接收、往返和分批安置的总时间与每个阶段的倒计时一致',()=>{
    const state=createStationPopulation()
    const host={sourceKnown:()=>true,reception:()=>({ready:true,capacity:8}),
      ship:()=>({available:true,auxiliary:true,location:'home' as const,freeM3:300}),
      claimShip:()=>true,releaseShip:()=>{},available:()=>1000000,take:()=>true,give:()=>{}}
    expect(stationPopulationCommand(state,host,{kind:'start',shipId:'unit',count:6}).ok).toBe(true)
    const predicted=receptionEstimate(6,3,true)!
    expect(predicted).toEqual({trips:3,ms:90*minute})
    let total=0
    for(const n of [1,3,2]) {
      let left=(6+n*12)*minute
      while(left){
        expect(incomingEstimate(state,state.trip!)).toBe(left)
        const step=Math.min(stationPopulationNextEventMs(state),minute/2)
        advanceStationPopulation(state,host,step)
        left-=step
        total+=step
      }
    }
    expect(total).toBe(predicted.ms)
    expect(state.plan).toBeUndefined()
    expect(state.people.filter(p=>p.status==='resident')).toHaveLength(6)
  })
})
describe('预排工程与条件接续',()=>{
  it('按科研、材料与工程师就绪顺序开工，离线贯通扩建、供电和生命维持',()=>{
    const {g,r,state,run,learn}=setup()
    learn('station-power-2',120)
    learn('station-life-2',120)
    run('plan',{kind:'schedule',work:'expand',level:2})
    run('plan',{kind:'schedule',work:'power-upgrade',facility:'power',cellIndex:0,level:2})
    run('plan',{kind:'schedule',work:'life-upgrade',facility:'life-support',cellIndex:1,level:2})
    const before=structuredClone(state.warehouse.items)
    expect(workSummary(g,r.host,r.developmentHost)[0].reason).toBe('research')
    expect(state.warehouse.items).toEqual(before)
    learn('station-expansion-1',60)
    expect(g.development.projects[0].kind).toBe('expand')
    expect(g.plan?.works).toHaveLength(2)
    const resumed=loadSaveFile(serializeSaveFile(state,123)).state
    const b=new PlayerStationGameRuntime(resumed,ctx)
    for (const m of [114,126,10,50,90]) b.advance(m*minute)
    r.advance(390*minute)
    expect(g.development.levels).toEqual({0:2,1:2})
    expect(g.plan?.works).toHaveLength(0)
    expect(cleanPlayerStationGame(g)).toEqual(g)
    expect(resumed.playerStation).toEqual(g)
    expect(resumed.warehouse.items).toEqual(state.warehouse.items)
  })
  it('预排暂停不占料，平行施工只付得起一座，部分补货不提前扣料',()=>{
    const {g,r,state,run}=setup()
    run('plan',{kind:'parallel',enabled:true})
    run('plan',{kind:'hold-works',enabled:true})
    const supply=PLAYER_FACILITIES.power.bill['part-frame']
    state.warehouse.items['part-frame']=supply
    const a=(cellIndex:number)=>({kind:'schedule',work:'build',cellIndex,facility:'power',level:1})
    run('plan',a(4));run('plan',a(5))
    expect(r.command('plan',a(5)).ok).toBe(false)
    run('plan',{...a(5),kind:'promote-work'})
    expect(state.warehouse.items['part-frame']).toBe(supply)
    run('plan',{kind:'hold-works',enabled:false})
    expect(g.station.projects.map(p=>p.cellIndex)).toEqual([5])
    expect(workSummary(g,r.host,r.developmentHost)[0].reason).toBe('materials')
    state.warehouse.items['part-frame']=supply-1
    r.advance(45*minute)
    expect(g.plan?.works).toHaveLength(1)
    expect(state.warehouse.items['part-frame']).toBe(supply-1)
    state.warehouse.items['part-frame']++
    r.advance(45*minute)
    expect(g.station.cells).toHaveLength(6)
    expect(state.warehouse.items['part-frame']).toBe(0)
    expect(cleanPlayerStationGame(g)).toEqual(g)
  })
  it('拒绝篡改预排。手动施工覆盖预排后再取消不会自行重新扣料',()=>{
    const {state,g,r,run}=setup()
    run('plan',{kind:'hold-works',enabled:true})
    const w=workAt(g,'build',5,'power')!
    run('plan',{...w,kind:'schedule',work:w.kind})
    const invalid=structuredClone(g)
    invalid.plan!.works![0].level=3
    expect(()=>cleanPlayerStationGame(invalid)).toThrow()
    const initial=structuredClone(state.warehouse.items)
    run('station',w)
    run('station',{kind:'cancel',cellIndex:5})
    run('plan',{kind:'hold-works',enabled:false})
    r.advance(minute)
    expect(g.station.projects).toEqual([])
    expect(initial).toEqual(state.warehouse.items)
  })
})
