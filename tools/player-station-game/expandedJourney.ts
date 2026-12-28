/** 从六人旅程继续，走正式命令清剿并扩大到 220 人。 */
import assert from 'node:assert/strict'
import { prepareClearFleet, stationGrowthJourney } from './growthJourney'
import { loadSaveFile, serializeSaveFile } from '../../packages/core/src/save'
import { PlayerStationGameRuntime } from '../../packages/core/src/playerStation/gameRuntime'
import { STATION_ADVANCED_RESEARCH } from '../../packages/core/src/playerStation/research'
import { STATION_GRID } from '../../packages/core/src/playerStation/adjacency'
import { PLAYER_FACILITIES } from '../../packages/core/src/playerStation/rules'
import { POPULATION_REVIVAL_BILL } from '../../packages/core/src/playerStation/population'

export function expandedJourney(now=0,report?:(name:string,save:string)=>void) {
  const {state,ctx}=stationGrowthJourney(now,'six')
  let r=new PlayerStationGameRuntime(state,ctx)
  const sets=[...Object.values(PLAYER_FACILITIES).map(f=>f.bill),POPULATION_REVIVAL_BILL]
  for(const bill of sets)for(const key of Object.keys(bill)) state.warehouse.items[key]=50_000_000
  const shipId=Object.keys(state.fleet).find(id=>state.fleet[id].defId==='whale-king')!
  const step=(d:string,a:unknown)=>{
    const result=r.command(d,a)
    assert(result.ok,d+' '+JSON.stringify(a)+' '+result.reason)
  }
  function save(name:string){
    const data=serializeSaveFile(r.state,now)
    const restored=loadSaveFile(data).state
    assert.deepEqual(JSON.parse(JSON.stringify(restored.playerStation)),JSON.parse(JSON.stringify(r.g)),name)
    r=new PlayerStationGameRuntime(restored,ctx)
    report?.(name,data)
  }
  function until(done:()=>boolean){
    for(let n=0;n<3000&&!done();n++){
      const ms=r.nextEventMs()
      assert(Number.isFinite(ms),'stalled '+JSON.stringify(r.g.population.plan))
      r.advance(ms)
    }
    assert(done())
  }
  function accept(target:number) {
    step('population',{kind:'start',count:target-r.populationView().residents,shipId})
    until(()=>r.populationView().residents===target&&!r.g.population.trip)
    save('residents-'+target)
  }
  function develop(kind:string,cellIndex?:number){
    step('development',{kind,cellIndex})
    until(()=>r.g.development.projects.length===0)
  }
  function build(facility:keyof typeof PLAYER_FACILITIES,cellIndex:number){
    step('station',{kind:'build',facility,cellIndex})
    until(()=>!r.g.station.projects.length)
  }
  accept(7);accept(10)
  for(const {id} of STATION_ADVANCED_RESEARCH){
    step('research',{kind:'assign',personIndex:2,cellIndex:4,projectId:id})
    until(()=>!r.g.research.assignment)
  }
  develop('expand')
  save('outer')
  for(const [kind,ids,level] of [['power',[0,5,6],4],['life-support',[1,7,8,12,13,14],4],['research',[4],2],
    ['refinery',[3],3],['manufacturing',[9,15],3],['training',[10,16],2],['shipyard',[17],1],['berth',[18],1]] as const){
    for(const i of ids){
      if(!r.g.station.cells.some(c=>c.cellIndex===i))build(kind,i)
      while((r.g.development.levels[i]??1)<level)develop(kind==='power'?'power-upgrade':kind==='life-support'?'life-upgrade':'install',i)
    }
  }
  // 容量稿的培训优先样例。物理坐标转成设施身份映射。
  const order=Array.from({length:25},(_,i)=>i)
  const layout=[1,10,4,16,7,0,8,2,12,5,19,13,11,14,20,21,9,3,15,22,23,17,6,18,24]
  STATION_GRID.flat().forEach((id,i)=>{order[id]=layout[i]})
  step('development',{kind:'layout',order})
  accept(11)
  const teamIds = prepareClearFleet(r, now)
  for (const source of r.g.security.sources) {
    step('security', { kind: 'start', missionKind: 'clear', sourceId: source.id, teamIds })
    until(() => !r.g.security.mission)
    assert(source.cleared, source.id)
  }
  accept(165);accept(201);accept(220)
  step('population',{kind:'start',count:10,shipId})
  until(()=>r.g.population.trip?.phase==='inbound')
  for(const i of [0,1]){
    step('station',{kind:'toggle',cellIndex:i})
    assert(r.ready());save('outage-'+i)
    step('station',{kind:'toggle',cellIndex:i})
  }
  until(()=>r.populationView().residents===230)
  save('home')
  return r
}
