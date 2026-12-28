import { describe,it,expect } from 'vitest'
import { buildSimContext } from '../../data/src'
import { createInitialState } from '../src/state'
import { cleanPlayerStationGame,createPlayerStationGame } from '../src/playerStation/gameSave'
import { PlayerStationGameRuntime } from '../src/playerStation/gameRuntime'
import { STATION_EFFECTS, stationNeighbours, stationOrder, workFactor, advanceWork,workRemaining } from '../src/playerStation/adjacency'
import { ALL_STATION_RESEARCH } from '../src/playerStation/research'
import { PLAYER_FACILITIES } from '../src/playerStation/rules'
import { playerStationPower } from '../src/playerStation/runtime'
import type { PlayerFacilityKind } from '../src/playerStation/types'
import { gameFixture } from '../../../tools/player-station-game/fixture'
import { stationGrowthJourney } from '../../../tools/player-station-game/growthJourney'
import { POPULATION_REVIVAL_BILL } from '../src/playerStation/population'
import { loadSaveFile, serializeSaveFile } from '../src/save'

const ctx=buildSimContext()
const min=60_000
function world(){
  const state=createInitialState({nowWallMs:0,seed:1234})
  state.exploredGalaxies=[...ctx.galaxies.keys()]
  const g=state.playerStation=createPlayerStationGame()
  g.active=g.discovered=g.station.built=true
  for(const id of ctx.items.keys())state.warehouse.items[id]=50_000_000
  const r=new PlayerStationGameRuntime(state,ctx)
  return {state,g,r,run:(d:string,v:unknown)=>expect(r.command(d,v),JSON.stringify(v)).toMatchObject({ok:true})}
}
const cell=(kind:PlayerFacilityKind,cellIndex:number)=>({kind,cellIndex,enabled:true})
const setup=(n:number)=>Array.from({length:n},(_,i)=>i)
describe('站体与交班 · 终局运行时',()=>{
  it('接人船带料后再派专船不多装，扩容后的第七人采矿可存取',()=>{
    const {state}=stationGrowthJourney(0,'six')
    const r=new PlayerStationGameRuntime(state,ctx)
    const ship=(def:string)=>Object.keys(state.fleet).find(id=>id!==state.shipId&&state.fleet[id].defId===def)!
    const miner=ship('sandcat')
    const dormant=r.populationView().dormant
    for(const [id,n] of Object.entries(POPULATION_REVIVAL_BILL))state.warehouse.items[id]=(dormant+1)*n
    expect(r.command('population',{kind:'start',shipId:miner,count:1}).ok).toBe(true)
    expect(r.command('delivery',{target:'source',shipId:ship('whale-king')}).ok).toBe(true)
    for(const [id,n] of Object.entries(POPULATION_REVIVAL_BILL)){
      expect((r.g.delivery!.cargo[id]??0)+(r.g.population.trip!.cargo[id]??0)).toBe(dormant*n)
    }
    r.advance(60*min)
    expect(r.populationView().residents).toBe(7)
    const belt=r.belts().find(b=>r.miningHost.params(miner,b.id))!
    expect(r.command('mining',{kind:'assign',shipId:miner,personIndex:6,beltId:belt.id}).ok).toBe(true)
    const saved=loadSaveFile(serializeSaveFile(state)).state.playerStation!
    expect(saved.mining.runs[0].personIndex).toBe(6)
    expect(saved.shipLocks[miner]).toBe('mining')
  })
  it('旧版只填休眠舱，反复迁移保留居民、课程、保护队列和船锁，拒绝新档截断与错配',()=>{
    const g=gameFixture('source').state.playerStation!
    g.version=1;g.population.people.length=g.training.qualifications.length=6
    const old=structuredClone(g)
    const next=cleanPlayerStationGame(g)!
    expect(g).toEqual(old)
    expect(next.version).toBe(2)
    expect(next.population.people).toHaveLength(300)
    expect(next.population.people.slice(0,6)).toEqual(g.population.people)
    expect(next.population.people.slice(6).every(p=>p.status==='dormant')).toBe(true)
    expect(next.shipLocks).toEqual(g.shipLocks)
    expect(cleanPlayerStationGame(next)).toEqual(next)
    next.population.people.pop()
    expect(()=>cleanPlayerStationGame(next)).toThrow()
    g.training.qualifications.push(null)
    expect(()=>cleanPlayerStationGame(g)).toThrow()
  })
  it('十一类设施的工时与生活容量，角、边、内部枚举 14026 种。失电只移去该边，不重复累积',()=>{
    const {g}=world()
    g.development.expanded=g.development.outer=true
    g.research.archives['station-dispatch']={completed:true,progressMs:120*min}
    let count=0
    expect(setup(25).reduce((n,i)=>n+stationNeighbours(i,25).length,0)).toBe(80)
    for(const k of Object.keys(STATION_EFFECTS) as PlayerFacilityKind[]){
      const edges=STATION_EFFECTS[k]
      const sources=[...new Set<PlayerFacilityKind>(edges.map(e=>e[0]))]
      expect(sources).toHaveLength(k==='life-support'?3:2)
      expect(edges).toHaveLength(k==='life-support'?4:2)
      const radix=sources.length+1
      for(const i of setup(25)){
        const neighbours=stationNeighbours(i,25)
        for(const code of setup(radix**neighbours.length)){
          count++
          const kinds=neighbours.map((_,j)=>sources[Math.floor(code/radix**j)%radix])
          g.station.cells=[cell(k,i),...neighbours.flatMap((n,j)=>kinds[j]?[cell(kinds[j],n)]:[])]
          const online=new Set([i,...neighbours])
          for(const [source,work] of edges){
            const applies=(v:PlayerFacilityKind|undefined)=>work==='capacity'?v==='life-support'||v==='service'
              :work==='selection'?v==='training'||v==='research'
              :v===source||v===edges[0][0]&&['equipment','heavyShip','defenseResearch'].includes(work)
            const n=kinds.filter(applies).length
            const expected=(count:number)=>(10+(work==='capacity'?count:-count))/10
            const f=()=>workFactor(g,i,work,online)
            if(f()!==expected(n))throw Error(k+work)
            for(const [j,id] of neighbours.entries()){
              online.delete(id)
              if(f()!==expected(n-Number(applies(kinds[j]))))throw Error('edge '+work)
              online.add(id)
            }
          }
        }
      }
    }
    expect(count).toBe(14026)
  })
  it('速度变更前后的毫秒级工时和离线分段一致',()=>{
    for(const f of [1,.9,.8,.7,.6]){
      const a={progressMs:0},b={progressMs:0}
      expect(workRemaining(a,60*min,f)).toBe(60*min*f)
      advanceWork(a,8111,f)
      for(let i=0;i<8111;i++)advanceWork(b,1,f)
      advanceWork(b,999,.8);advanceWork(a,999,.8)
      expect(a).toEqual(b)
    }
  })
  it('施工预排不预支，暂停重读后顺次开工，不替玩家接人',()=>{
    const {r,g,state,run}=world()
    g.station.built=false
    run('station',{kind:'approve'})
    const before={...state.warehouse.items}
    for(const [cellIndex,facility] of ['power','life-support','service'].entries())run('plan',{kind:'add',cellIndex,facility})
    run('plan',{kind:'pause'})
    expect(state.warehouse.items).toEqual(before)
    g.station.built=true;g.station.bodyApproved=false
    r.advance(min)
    expect(g.station.projects).toHaveLength(0)
    expect(cleanPlayerStationGame(g)).toEqual(g)
    run('plan',{kind:'resume'})
    r.advance(135*min)
    expect(g.station.cells.map(c=>c.kind)).toEqual(['power','life-support','service'])
    expect(r.ready()).toBe(true)
    expect(g.population.plan).toBeUndefined()
    expect(state.warehouse.items['min-tritanium']).toBe(before['min-tritanium']-250000)
  })
  it('九格挤满电源，停机、原位改建、取消、重读再建，最后保留9个唯一实体',()=>{
    const {r,g,run,state}=world()
    g.station.cells=setup(9).map(i=>cell('power',i))
    const action={kind:'replace',facility:'life-support',cellIndex:2}
    expect(r.command('station',action).ok).toBe(false)
    run('station',{kind:'toggle',cellIndex:2})
    const stock={...state.warehouse.items}
    run('station',action)
    expect(cleanPlayerStationGame(g)).toEqual(g)
    run('station',{kind:'cancel',cellIndex:2})
    expect(state.warehouse.items).toEqual(stock)
    run('station',action)
    r.advance(60*min)
    expect(g.station.cells).toHaveLength(9)
    expect(g.station.cells.find(c=>c.cellIndex===2)?.kind).toBe('life-support')
    expect(cleanPlayerStationGame(g)).toEqual(g)
  })
  it('依次扩建、装第二研究位、平行科研并在换位后重读，故障时保留原进度',()=>{
    const {r,g,run}=world()
    g.station.cells=(['power','life-support','service','research','power'] as const).map(cell)
    g.population.people.slice(0,4).forEach(p=>{p.status='resident';p.receiveMs=120000})
    g.training.qualifications.splice(0,4,'engineer','engineer','researcher','researcher')
    const learn=(projectId:string)=>{
      run('research',{kind:'assign',cellIndex:3,personIndex:2,projectId})
      r.advance(ALL_STATION_RESEARCH.find(p=>p.id===projectId)!.durationMs)
    }
    const order=[1,0,...setup(9).slice(2)]
    run('development',{kind:'layout',order})
    learn('station-expansion-1')
    expect(r.command('research',{kind:'assign',cellIndex:3,personIndex:2,projectId:'station-truss'}).ok).toBe(false)
    for(const size of [16,25]){
      if(size===25)learn('station-truss')
      run('development',{kind:'expand'})
      r.advance(g.development.projects[0].durationMs)
      expect(r.view().cellCount).toBe(size)
      expect(g.development.layout?.slice(0,9)).toEqual(order)
    }
    expect(r.command('development',{kind:'expand'}).ok).toBe(false)
    run('development',{kind:'install',cellIndex:3})
    r.advance(45*min)
    for(const [kind,personIndex,projectId] of [['assign',2,'station-power-2'],['parallel',3,'station-life-2']])run('research',{kind,cellIndex:3,personIndex,projectId})
    r.advance(min)
    run('station',{kind:'toggle',cellIndex:3})
    r.advance(min)
    expect(g.research.progressMs).toBe(min * 11 / 10)
    expect(g.research.archives['station-life-2']?.progressMs).toBe(min * 11 / 10)
    run('development',{kind:'layout',order:setup(25).reverse()})
    expect(cleanPlayerStationGame(g)).toEqual(g)
    expect(r.command('development',{kind:'layout',order:setup(25).fill(0)}).ok).toBe(false)
    run('station',{kind:'toggle',cellIndex:3})
    r.advance(121*min)
    expect(g.research.parallel).toBeUndefined()
    expect(g.research.completed).toBe(true)
    expect(cleanPlayerStationGame(g)).toEqual(g)
  })
  it('19座设施承载220居民和10个在途名额，单座生活舱或电源失效不影响并行工作',()=>{
    const {r,g}=world()
    const k:PlayerFacilityKind[]=['power','power','power',...Array(6).fill('life-support'),'service','refinery','manufacturing','manufacturing','research','training','training','shipyard','berth','warning']
    g.station.cells=k.map(cell)
    g.development.outer=g.development.expanded=true
    const jobs=[10,10,10,11,11,11,12,12,12,13,13,14,14,15,15,16,17]
    for(let i=0;i<9;i++)g.development.levels[i]=4
    expect(Object.keys(PLAYER_FACILITIES)).toHaveLength(11)
    expect(new Set(stationOrder(25))).toHaveLength(25)
    for(let i=0;i<9;i++){
      g.development.damaged=[i]
      const power=playerStationPower(g.station,[],{...r.host,workingCells:()=>jobs,externalConstructionPower:()=>4})
      expect(power.populationCapacity).toBeGreaterThanOrEqual(230)
      expect(power.supply).toBeGreaterThanOrEqual(power.demand)
      expect(power.onlineCells.size).toBe(18)
    }
  })
})
