import { describe, expect, it } from 'vitest'
import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { L10N, l10nEntryText } from '../../data/src/l10n/table'
import { buildSimContext } from '../../data/src/context'
import { createInitialState } from '../src/state'
import { PlayerStationGameRuntime as Runtime } from '../src/playerStation/gameRuntime'
import { createPlayerStationGame, cleanPlayerStationGame } from '../src/playerStation/gameSave'
import { ALL_STATION_RESEARCH, cleanStationResearch, researchCompleted, researchProgress } from '../src/playerStation/research'
import { EXPERIMENT_RESEARCH, SCIENCE_BILLS } from '../src/playerStation/scienceCatalog'
import { HOUR } from '../src/playerStation/masteryRate'
import { newFrontier } from '../src/playerStation/frontierSave'
import { POPULATION_RECEIVE_MS } from '../src/playerStation/population'
import { ATLAS_FEE, atlasPage, atlasRemaining, atlasStart } from '../src/playerStation/fieldService'
import { scienceTiming } from '../src/playerStation/research'
import { serializeSaveFile, loadSaveFile } from '../src/save'
import { offlineCapMsOf, simulateOffline } from '../src/simulation'

const ctx=buildSimContext(), seat={cellIndex:3,personIndex:0}
function station(second=false) {
  const state=createInitialState({nowWallMs:0,seed:20261227})
  state.modeChosen=true
  state.onboarding.step=99
  state.exploredGalaxies=[...ctx.galaxies.keys()]
  const g=state.playerStation=createPlayerStationGame()
  g.active=g.discovered=g.station.built=g.development.expanded=true
  g.station.cells=(['power','life-support','service','research','power'] as const)
    .map((kind,cellIndex)=>({kind,cellIndex,enabled:true}))
  g.development.levels={0:3,1:3}
  if(second){g.development.outer=true;g.development.levels[3]=2}
  for(const p of [...ALL_STATION_RESEARCH,...EXPERIMENT_RESEARCH.filter(x=>x.id==='station-atlas')]){
    const done={completed:true,progressMs:p.durationMs}
    if(p.id===g.research.projectId)Object.assign(g.research,done)
    else g.research.archives[p.id]=done
  }
  g.history.refiningPeak=1
  g.population.people.slice(0,12).forEach(p=>Object.assign(p,{status:'resident',receiveMs:POPULATION_RECEIVE_MS}))
  g.training.qualifications.fill('researcher',0,2)
  g.security.sources.forEach(s=>{s.cleared=true})
  g.frontier=newFrontier([true,true,true])
  g.crew.sequence=1
  g.association={version:1,contacted:true,callsign:'环港',delivered:100,escorted:true,maintenance:5,
    partner:true,route:{durationMs:60000,capacityM3:80},teamIds:['crew-1'],teamNames:['守夜'],producer:10}
  state.wallet.isk=0
  for(const bill of Object.values(SCIENCE_BILLS))for(const id in bill)state.warehouse.items[id]=300000
  return new Runtime(state,ctx)
}

function reload(rt:Runtime) {
  const state=structuredClone(rt.state)
  state.playerStation=cleanPlayerStationGame(JSON.parse(JSON.stringify(rt.g)))!
  const next=new Runtime(state,ctx)
  next.validateContext()
  return next
}
function plan(rt:Runtime,id:string,level=1,extra={}) {
  expect(rt.command('research',{kind:'plan',projects:[id],level,...seat,supply:{kind:'stock',reserve:{}},...extra})).toEqual({ok:true})
}

describe('科研排程统一检查前置',()=>{
  it('#034 先排航线管制再排被动观测，手动调序也不倒置',()=>{
    const rt=station(),s=rt.g.research
    delete s.archives['station-observation']
    delete s.archives['station-routing']
    delete s.archives['station-joint']
    expect(rt.command('research',{kind:'assign',projectId:'station-battery',...seat}).ok).toBe(true)
    for(const projectId of ['station-routing','station-observation'])
      expect(rt.command('research',{kind:'enqueue',projectId}).ok).toBe(true)
    expect(s.queue).toEqual(['station-observation','station-routing'])
    rt.command('research',{kind:'move',fromIndex:0,toIndex:1})
    expect(s.queue).toEqual(['station-observation','station-routing'])
    rt.advance(12*HOUR)
    expect(researchCompleted(s,'station-routing')).toBe(true)
  })
  it('#073 训练分析和火控共用专业模拟，不挪走旧前置',()=>{
    const rt=station(),s=rt.g.research
    delete s.archives['station-simulation']
    delete s.archives['station-joint']
    plan(rt,'station-battery')
    plan(rt,'station-tutor')
    plan(rt,'station-calibrate')
    plan(rt,'mastery-fire')
    expect(s.queue).toEqual(['station-simulation','station-tutor','station-calibrate','station-joint','mastery-fire'])
    rt.advance(16*HOUR)
    expect(researchCompleted(s,'station-tutor')).toBe(true)
    expect(s.projectId).toBe('station-calibrate')
  })
  it('读档修复卡住的主席，保留暂停、前置进度和余数，重复读档不再变动',()=>{
    const rt=station(),s=rt.g.research
    delete s.archives['station-routing']
    delete s.archives['station-joint']
    s.archives['station-observation']={progressMs:10001,remainder:123,completed:false}
    s.archives[s.projectId]={completed:true,progressMs:s.progressMs}
    Object.assign(s,{projectId:'station-routing',completed:false,progressMs:0,
      queue:['station-observation'],assignment:{...seat,paused:true}})
    delete rt.g.recoveryVersion
    const copy=reload(rt),fixed=copy.g.research
    expect(fixed).toMatchObject({projectId:'station-observation',progressMs:10001,remainder:123,
      assignment:{...seat,paused:true},queue:['station-routing']})
    expect(cleanStationResearch(fixed)).toEqual(fixed)
    copy.advance(HOUR)
    expect(fixed.progressMs).toBe(10001)
    copy.command('research',{kind:'resume'})
    copy.advance(5*HOUR)
    expect(researchCompleted(fixed,'station-routing')).toBe(true)
  })
  it('第二席在做的前置不重复，插队不覆盖已投料项目及原库存保护',()=>{
    const rt=station(true),s=rt.g.research
    delete s.archives['station-simulation']
    delete s.archives['station-joint']
    expect(rt.command('research',{kind:'parallel',...seat,personIndex:1,projectId:'station-simulation'}).ok).toBe(true)
    plan(rt,'station-battery',1,{supply:{kind:'parts',reserve:{'part-circuit':5}}})
    rt.advance(1001)
    const spent={...s.program!.spent}
    plan(rt,'station-rescue-power')
    plan(rt,'station-tutor',1,{insert:true})
    expect(s.queue).toEqual(['station-battery','station-rescue-power'])
    expect(s.program!.goals['station-battery'].supply.reserve).toEqual({'part-circuit':5})
    expect(researchProgress(s,'station-battery').progressMs).toBeGreaterThan(0)
    expect(s.program!.spent).toEqual(spent)
    rt.advance(10*HOUR)
    expect(researchCompleted(s,'station-tutor')).toBe(true)
  })
})

function sign(rt:Runtime,hours?:number) {
  expect(rt.command('field',{kind:'atlas',period:1,hours})).toEqual({ok:true})
}
const remaining=(rt:Runtime)=>atlasRemaining(rt.g,0,rt.factor(3,'research'))
const current=(rt:Runtime)=>scienceTiming(rt.g.research,rt.researchHost).seats[0]
const field=(rt:Runtime,enabled:boolean)=>expect(rt.command('field',{kind:'atlas-pause',period:1,enabled}).ok).toBe(true)
function doubleAtlas(hours:number) {
  const rt=station(true)
  sign(rt,hours)
  expect(rt.command('research',{kind:'parallel',projectId:'atlas-b',personIndex:1,cellIndex:3})).toEqual({ok:true})
  return rt
}
function roundTrip(rt:Runtime) {
  return new Runtime(loadSaveFile(serializeSaveFile(rt.state,0)).state,ctx)
}
describe('自愿星图轮做',()=>{
  it.each([0,12,24])('双席星图排班 %i 小时，普通追加火控Ⅴ并读档后，48 小时只有第二席核对',hours=>{
    const rt=doubleAtlas(hours)
    plan(rt,'mastery-fire',5)
    const copy=roundTrip(rt), control=station(true)
    expect(copy.g.research).toEqual(rt.g.research)
    expect(copy.g.field).toEqual(rt.g.field)
    plan(control,'mastery-fire',5)
    control.advance(48*HOUR)
    copy.advance(48*HOUR)
    expect(copy.g.field?.atlas?.done).toBe(4)
    expect(copy.state.wallet.isk).toBe(4*ATLAS_FEE)
    expect(copy.g.research).toMatchObject({projectId:'mastery-fire',queue:[],assignment:seat,
      parallel:{projectId:'atlas-b',personIndex:1},progressMs:control.g.research.progressMs})
    expect(copy.g.research.progressMs).toBeGreaterThan(0)
    expect(copy.g.research.program).toEqual(control.g.research.program)
    expect(copy.state.warehouse.items).toEqual(control.state.warehouse.items)
    rt.advance(24*HOUR)
    const split=roundTrip(rt)
    split.advance(24*HOUR)
    expect(split.g.research).toEqual(copy.g.research)
    expect(split.g.field).toEqual(copy.g.field)
    expect(split.state.wallet.isk).toBe(copy.state.wallet.isk)
    expect(roundTrip(copy).g.research).toEqual(copy.g.research)
  })
  it('双席各自做到半份时读档再追加，主席归档，第二席继续原进度并接过尾单',()=>{
    const rt=doubleAtlas(12), duration=remaining(rt)
    rt.advance(HOUR+17)
    const copy=roundTrip(rt), prior={progressMs:rt.g.research.progressMs,remainder:rt.g.research.remainder}
    expect(copy.g.field?.atlas?.idle).toBe(true)
    plan(copy,'mastery-fire',5)
    expect(copy.g.research.projectId).toBe('mastery-fire')
    expect(atlasPage(copy.g,0)).toMatchObject(prior)
    expect(atlasPage(copy.g,1)).toEqual(atlasPage(rt.g,1))
    const resumed=roundTrip(copy)
    resumed.advance(19*duration-HOUR-17)
    expect(resumed.g.field?.atlas).toMatchObject({done:19,last:'atlas-b'})
    expect(atlasPage(resumed.g,1)).toMatchObject(prior)
    const last=roundTrip(resumed)
    last.advance(duration-HOUR-17)
    expect(last.state.wallet.isk).toBe(20*ATLAS_FEE)
    expect(last.g.research.parallel).toBeUndefined()
    expect(last.g.research.projectId).toBe('mastery-fire')
  })
  it('第二席释放后仍能让位，保留两份未完成进度和自选排班',()=>{
    const rt=doubleAtlas(24)
    rt.advance(HOUR+17)
    expect(rt.command('research',{kind:'parallel-release'}).ok).toBe(true)
    const copy=roundTrip(rt)
    plan(copy,'mastery-fire',5)
    const next=roundTrip(copy)
    expect(next.g.research.projectId).toBe('mastery-fire')
    expect(next.g.field?.atlas?.rotation?.hours).toBe(24)
    expect(atlasPage(next.g,1)).toEqual(atlasPage(rt.g,1))
    next.advance(HOUR)
    expect(next.g.research.parallel).toBeUndefined()
    expect(next.g.field?.atlas?.rotation?.workedMs).toBe(HOUR)
  })
  it('已丢失让位标记的双席旧档自动接回排队课题，不追发进度或报酬',()=>{
    const rt=doubleAtlas(0)
    rt.advance(HOUR+17)
    delete rt.g.field!.atlas!.idle
    rt.g.research.queue.push('mastery-fire')
    const copy=roundTrip(rt)
    expect(copy.g.research).toMatchObject({projectId:'mastery-fire',progressMs:0,queue:[],parallel:{projectId:'atlas-b'}})
    expect(atlasPage(copy.g,0)?.progressMs).toBe(rt.g.research.progressMs)
    expect(copy.state.wallet.isk).toBe(0)
    expect(roundTrip(copy).g.research).toEqual(copy.g.research)
  })
  it('双席星图暂停期间普通追加火控可开工，恢复后只有第二席续做',()=>{
    const rt=doubleAtlas(12)
    rt.advance(HOUR+17)
    const page={...atlasPage(rt.g,1)}
    field(rt,true)
    plan(rt,'mastery-fire',5)
    const copy=roundTrip(rt)
    copy.advance(13*HOUR)
    expect(copy.g.research.projectId).toBe('mastery-fire')
    expect(copy.g.research.progressMs).toBeGreaterThan(12*HOUR)
    expect(atlasPage(copy.g,1)).toEqual(page)
    field(copy,false)
    copy.advance(atlasRemaining(copy.g,1,copy.factor(3,'research')))
    expect(copy.state.wallet.isk).toBe(ATLAS_FEE)
    expect(atlasPage(copy.g,0)).toEqual(page)
    expect(roundTrip(copy).g.research).toEqual(copy.g.research)
  })
  it('正式离线只累计上限内的主课题时间，核对中保留补制和原库存保护',()=>{
    const rt=station()
    plan(rt,'mastery-fire',3,{supply:{kind:'parts',reserve:{'part-lens':17}}})
    sign(rt,12)
    const copy=reload(rt), cap=offlineCapMsOf(rt.state)
    for(let n=0;n<3;n++){
      simulateOffline(rt.state,n*72*HOUR,(n+1)*72*HOUR,ctx)
      copy.advance(cap)
      expect(rt.g.research).toEqual(copy.g.research)
      expect(rt.g.field?.atlas).toEqual(copy.g.field?.atlas)
      if(n===0)expect(rt.g.field?.atlas?.rotation?.workedMs).toBe(cap)
      if(n===1){
        expect(current(rt).rotation).toBe(true)
        expect(rt.g.orders?.supply?.reserve).toEqual({'part-lens':17})
      }
    }
    expect(rt.g.field?.atlas?.done).toBe(1)
    expect(rt.state.wallet.isk).toBe(ATLAS_FEE)
  },30000)
  it.each([0,12])('空档签约后追加课题时让出主席，保留星图半份和 %i 小时排班',hours=>{
    const rt=station()
    sign(rt,hours)
    rt.advance(HOUR)
    const done=atlasPage(rt.g,0)!.progressMs
    const copy=reload(rt)
    plan(copy,'mastery-fire',3)
    expect(current(copy).id).toBe('mastery-fire')
    expect(copy.g.research.queue).toEqual([])
    expect(copy.g.field?.atlas?.waiting).toBe(true)
    copy.advance(12*HOUR)
    expect(atlasPage(copy.g,0)!.progressMs).toBe(done)
    expect(current(copy).id).toBe(hours?'atlas-a':'mastery-fire')
  })
  it('旧合同和新合同默认等待，研究连续进行不会抢占主席',()=>{
    const rt=station()
    plan(rt,'mastery-fire',3)
    expect(atlasStart(rt).block).toBe('busy')
    sign(rt)
    delete rt.g.recoveryVersion
    const copy=reload(rt)
    copy.advance(48*HOUR)
    expect(copy.g.field?.atlas).toEqual({period:1,observedAt:0,done:0,paused:false,waiting:true})
    expect(current(copy).id).toBe('mastery-fire')
    expect(copy.g.research.progressMs).toBeGreaterThan(36*HOUR)
  })
  it.each([12,24])('%i 小时精确切换，核对一份回原课题，不重复投料或续药',hours=>{
    const rt=station()
    plan(rt,'mastery-fire',3)
    sign(rt,hours)
    rt.advance(hours*HOUR-1)
    expect(current(rt).id).toBe('mastery-fire')
    expect(scienceTiming(rt.g.research,rt.researchHost).next).toBe(1)
    rt.advance(1)
    expect(current(rt)).toMatchObject({id:'atlas-a',rotation:true,assisted:0,boosted:false})
    const s=rt.g.research, progress=s.progressMs, remainder=s.remainder, spent={...s.program!.spent}
    rt.state.warehouse.items['synaptic-accelerant']=1
    expect(rt.command('research',{kind:'dose',user:'0',left:1,keep:0}).ok).toBe(true)
    rt.advance(remaining(rt)-1)
    expect(rt.state.wallet.isk).toBe(0)
    expect(rt.state.warehouse.items['synaptic-accelerant']).toBe(1)
    rt.advance(1)
    expect(rt.state.wallet.isk).toBe(ATLAS_FEE)
    expect(rt.g.field?.atlas?.rotation?.workedMs).toBe(0)
    expect(s.progressMs).toBe(progress)
    expect(s.remainder).toBe(remainder)
    expect(current(rt).id).toBe('mastery-fire')
    expect(s.program!.spent).toEqual(spent)
    rt.advance(1)
    expect(s.program!.used).toBe(1)
    expect(s.program!.spent).toEqual(spent)
    expect(rt.g.field?.atlas?.rotation?.workedMs).toBe(1)
  })
  it('缺料、备选、断电、暂停、第二席工作不累计，实际主席研究才累计',()=>{
    const rt=station(true),s=rt.g.research
    plan(rt,'mastery-fire',3)
    plan(rt,'mastery-mining',2,{cover:true})
    plan(rt,'mastery-cargo',2,{second:true,personIndex:1})
    rt.state.warehouse.items['part-lens']=0
    sign(rt,12)
    rt.advance(13*HOUR)
    expect(researchProgress(s,'mastery-mining').progressMs).toBeGreaterThan(0)
    expect(researchProgress(s,'mastery-cargo').progressMs).toBeGreaterThan(0)
    rt.state.warehouse.items['part-lens']=300000
    s.assignment!.paused=true
    rt.advance(HOUR)
    s.assignment!.paused=false
    rt.g.station.cells[3].enabled=false
    rt.advance(HOUR)
    rt.g.station.cells[3].enabled=true
    expect(rt.g.field?.atlas?.rotation?.workedMs).toBe(0)
    rt.advance(HOUR)
    expect(rt.g.field?.atlas?.rotation?.workedMs).toBe(HOUR)
  })
  it('星图暂停立即归还主席，席位暂停保留半份进度，整档加载后接续',()=>{
    const rt=station()
    plan(rt,'mastery-fire',3)
    sign(rt,12)
    rt.advance(13*HOUR+17)
    const page={...atlasPage(rt.g,0)}, progress=rt.g.research.progressMs
    expect(page.progressMs).toBeGreaterThan(0)
    field(rt,true)
    rt.advance(HOUR)
    expect(rt.g.research.progressMs).toBeGreaterThan(progress)
    expect(atlasPage(rt.g,0)).toEqual(page)
    field(rt,false)
    expect(rt.command('research',{kind:'pause'}).ok).toBe(true)
    rt.advance(HOUR)
    const saved=loadSaveFile(serializeSaveFile(rt.state,0)).state
    const copy=new Runtime(saved,ctx)
    expect(atlasPage(copy.g,0)).toEqual(page)
    expect(copy.command('research',{kind:'resume'}).ok).toBe(true)
    copy.advance(remaining(copy))
    expect(copy.state.wallet.isk).toBe(ATLAS_FEE)
    expect(copy.g.field?.atlas?.done).toBe(1)
    expect(current(copy).id).toBe('mastery-fire')
  })
  it('第二席接手同一份，释放后不自行抢回',()=>{
    const rt=station(true)
    plan(rt,'mastery-fire',3)
    sign(rt,12)
    rt.advance(14*HOUR)
    const left=remaining(rt)
    expect(atlasStart(rt)).toMatchObject({second:true,personIndex:1})
    expect(rt.command('research',{kind:'parallel',projectId:'atlas-a',personIndex:1,cellIndex:3}).ok).toBe(true)
    expect(rt.g.field?.atlas?.rotation).toBeUndefined()
    expect(rt.g.field?.atlas?.waiting).toBeUndefined()
    expect(current(rt).id).toBe('mastery-fire')
    rt.advance(left)
    expect(rt.state.wallet.isk).toBe(ATLAS_FEE)
    expect(rt.command('research',{kind:'parallel-release'}).ok).toBe(true)
    rt.advance(30*HOUR)
    expect(rt.g.field?.atlas?.done).toBe(1)
    expect(atlasPage(rt.g,0)?.progressMs).toBe(0)
  })
  it('单段离线与跨日拆段存读一致，最后一份只付一次且不续期',()=>{
    const whole=station()
    plan(whole,'mastery-fire',5)
    sign(whole,12)
    let split=reload(whole)
    const span=12*HOUR+remaining(whole)
    whole.advance(20*span+HOUR)
    for(const ms of [10001,12*HOUR-10001,HOUR,span*3-HOUR,9*span,8*span-11*HOUR]){
      split.advance(ms)
      split=reload(split)
    }
    expect(split.g.station.clockMs).toBe(whole.g.station.clockMs)
    expect(split.g.research).toEqual(whole.g.research)
    expect(split.g.field?.atlas).toEqual(whole.g.field?.atlas)
    expect(split.g.field?.atlas).toEqual({period:1,observedAt:0,done:20,paused:false})
    expect(split.state.wallet.isk).toBe(ATLAS_FEE*20)
    expect(current(split).id).toBe('mastery-fire')
  })
  it('拒绝非法周期、过量计时和旧档伪造轮做，允许签后改排班',()=>{
    const rt=station()
    plan(rt,'mastery-fire',3)
    for(const hours of [1,6,13,-12,48,'12',null])expect(rt.command('field',{kind:'atlas',period:1,hours}).ok).toBe(false)
    sign(rt)
    expect(rt.command('field',{kind:'atlas-schedule',period:1,hours:12}).ok).toBe(true)
    rt.advance(HOUR)
    expect(rt.command('field',{kind:'atlas-schedule',period:1,hours:24}).ok).toBe(true)
    expect(rt.g.field?.atlas?.rotation).toEqual({hours:24,workedMs:HOUR})
    const bad=structuredClone(rt.g)
    delete bad.recoveryVersion
    expect(()=>cleanPlayerStationGame(bad)).toThrow()
    for(const workedMs of [-1,2.5,HOUR+1,25*HOUR]){
      const copy=structuredClone(rt.g)
      copy.field!.atlas!.rotation!.workedMs=workedMs
      expect(()=>cleanPlayerStationGame(copy)).toThrow()
    }
    expect(rt.command('field',{kind:'atlas-schedule',period:1,hours:0}).ok).toBe(true)
    rt.advance(14*HOUR)
    expect(current(rt).id).toBe('mastery-fire')
    expect(reload(rt).g.field?.atlas?.rotation).toBeUndefined()
  })
  it('第二席已在核对时不再轮做，手动释放不重派，等候和暂停不会预先扣料',()=>{
    const rt=station(true)
    plan(rt,'mastery-fire',3)
    sign(rt,12)
    field(rt,true)
    expect(rt.command('research',{kind:'pause'}).ok).toBe(true)
    rt.advance(13*HOUR)
    expect(rt.g.research.program!.spent).toEqual({})
    expect(rt.g.field?.atlas?.rotation?.workedMs).toBe(0)
    field(rt,false)
    expect(rt.command('research',{kind:'resume'}).ok).toBe(true)
    expect(rt.command('research',{kind:'parallel',projectId:'atlas-b',personIndex:1,cellIndex:3}).ok).toBe(true)
    rt.advance(14*HOUR)
    expect(current(rt).id).toBe('mastery-fire')
    expect(atlasPage(rt.g,0)?.progressMs).toBe(0)
    expect(rt.g.field?.atlas?.done).toBe(1)
    expect(rt.g.field?.atlas?.rotation).toBeUndefined()
    expect(rt.command('research',{kind:'parallel-release'}).ok).toBe(true)
    rt.advance(24*HOUR)
    expect(rt.g.field?.atlas?.done).toBe(1)
  })
  it('签约前展示开工条件、排班和默认选择，轮到主席时显示本份进度',async()=>{
    const path='../../../apps/desktop/src/renderer/src/features/stations/StationField.tsx'
    const {StationField}=await import(/* @vite-ignore */ path)
    const runtime=station()
    const text=(key:string,params:Record<string,string|number>={})=>l10nEntryText(L10N[key],'zh')
      .replace(/\{(p\d+)\}/g,(_,key)=>String(params[key]))
    const props={runtime,text,onCommand:()=>{},onResearch:()=>{}}
    const render=()=>renderToStaticMarkup(createElement(StationField as ComponentType<typeof props>,props))
    expect(render()).toContain(text('ui.fieldService.049'))
    plan(runtime,'mastery-fire',3)
    const before=render()
    expect(before).toContain(text('ui.fieldService.047'))
    expect(before).toMatch(/value="0" selected=""/)
    for(const p1 of [12,24])expect(before).toContain(text('ui.fieldService.046',{p1}))
    sign(runtime,12)
    runtime.advance(13*HOUR)
    const after=render()
    expect(after).toContain(text('ui.fieldService.051'))
    expect(after).toContain('<progress')
    expect(after).not.toMatch(/undefined|NaN|Infinity|\{p\d+\}|ui\.fieldService\./)
    const ui='../../../apps/desktop/src/renderer/src/features/stations/'
    const {PlayerStationResearchPanel}=await import(/* @vite-ignore */ ui+'PlayerStationResearchPanel.tsx')
    const {stationText}=await import(/* @vite-ignore */ ui+'PlayerStationGameSupport.ts')
    const panel=renderToStaticMarkup(createElement(PlayerStationResearchPanel,{
      runtime,text:stationText,facilities:[3],people:[],view:runtime.researchView(),onCommand:()=>{},
    }))
    expect(panel).toContain(text('ui.stationScience.049'))
    expect(panel).toContain(text('ui.fieldService.053',{p1:text('ui.stationScience.037')}))
    expect(panel).not.toMatch(/\{p\d+\}|ui\.fieldService\.|ui\.stationScience\./)
  })
})
