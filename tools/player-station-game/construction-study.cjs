'use strict'
require('tsx/cjs')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const P='../../packages/core/src/', ps=P+'playerStation/',ctx=require('../../packages/data/src/context.ts').buildSimContext(),{createInitialState}=require(P+'state.ts'),s=createInitialState({nowWallMs:0,seed:7}),b=require(P+'manufacturing.ts'),r=require(ps+'rules.ts'),d=require(ps+'development.ts'),{POPULATION_REVIVAL_BILL:rev}=require(ps+'population.ts');
const { playerStationBill, playerStationPower } = require(ps+'runtime.ts')
const { stationProsperity, STATION_ROUTE_PROSPERITY, STATION_INDEPENDENCE_PROSPERITY } = require(ps+'prosperity.ts')
const { STATION_RESEARCH_CATALOG, STATION_ADVANCED_RESEARCH } = require(ps+'research.ts')
const ops=process.argv.includes('--operations')
const out = path.resolve(__dirname, ops?'../_ui-artifacts/station-operations-20261224/economy':'../_ui-artifacts/station-cost-20261224')
const H = 3600000
const val = (bill, key = 'baseSellPriceIsk') => Object.entries(bill).reduce((n,[id,q])=>n+ctx.items.get(id)[key]*q,0)
const add = (target, x, factor=1) => {
  for (const [id, n] of Object.entries(x)) {
    const q = Math.round(n * factor)
    assert(Math.abs(q-n*factor)<1e-7,id)
    target[id] = (target[id]??0) + q
  }
  return target
}
const skillIds = [ctx.balance.manufacturing.timeSkillId,'industry-integration','batch-production','parts-line','part-forming','part-forming-integration','materials','component-standardization']
function make(bill, m, left={}) {
  for (const id of skillIds) s.skills.trained[id]=m
  const raw={}, jobs=[]
  for(const [id,n] of Object.entries(bill)) {
    if(id.startsWith('min-')) { add(raw,{[id]:n}); continue }
    const bp=b.blueprintProducingItem(ctx,id)
    const qty=b.findBuildable(ctx,bp.id).outputUnits, need=n-(left[id]??0)
    const batches=Math.max(0,Math.ceil(need/qty))
    left[id]=qty*batches-need
    const materials={}
    for(const part of bp.materials) {
      assert(part.itemId.startsWith('min-'))
      materials[part.itemId] = b.matNeedCount(s,part.count,bp.id)*batches
    }
    add(raw,materials)
    jobs.push({id,n,batches,materials,h:b.calcBuildDurationMs(s,ctx,bp)*batches/H})
  }
  return {raw,rawValue:val(raw),jobs,h:jobs.reduce((n,j)=>n+j.h,0)}
}
function ledger(e,m,shift,repay=true) {
  const cells=[], state=d.createStationDevelopment(), stages=[], left={}, sum={}, allTech=new Set()
  const host={engineeringLevel:()=>e, state:()=>state,facility:i=>cells.find(c=>c.cellIndex===i)?.kind,
    adjacency:()=>({active:allTech.has('station-dispatch')}), cellCount:()=>state.outer?25:state.expanded?16:9,
    workingCells:()=>cells.flatMap(c=>Array(state.levels[c.cellIndex]??1).fill(c.cellIndex)),
    facilityState:i=>({level:state.levels[i]??1})}
  let total=0, people=0, phase
  function record(name, spec, factor=0) {
    const base=add({},spec.bill)
    if(factor) add(base,r.PLAYER_STATION_BODY_BILL,factor)
    const bill=playerStationBill(host,base)
    const h=spec.durationMs/H
    add(phase.bill,bill)
    phase.construction+=h
    phase.items.push({name,bill,h,value:val(bill)})
  }
  function build(i,kind) {
    assert(i<host.cellCount()&&!host.facility(i)&&r.facilityFitsStation(kind,host.cellCount()))
    record(i+' '+kind,r.PLAYER_FACILITIES[kind])
    cells.push({kind,cellIndex:i,enabled:true})
  }
  function up(i,goal) {
    const f=host.facility(i)
    assert(f && d.maxLevel(f,state)>=goal)
    while((state.levels[i]??1)<goal){
      const kind=f==='power'?'power-upgrade':f==='life-support'?'life-upgrade':'install'
      const spec=d.developmentSpec(kind,i,host)
      assert(allTech.has(spec.technology),spec.technology)
      record(i+' '+f+' '+((state.levels[i]??1)+1),spec)
      state.levels[i]=(state.levels[i]??1)+1
    }
  }
  function expand() {
    const spec=d.developmentSpec('expand',undefined,host)
    assert(allTech.has(spec.technology))
    record('扩建',spec,repay?shift*(state.expanded?0.75:0.25):0)
    if(state.expanded) state.outer=true
    else state.expanded=true
  }
  function stage(name,pop,techs,fn) {
    phase={name,pop,newResidents:pop-people,items:[],bill:{},construction:0,research:0,techs}
    for(const n of techs) {
      const t=[...STATION_RESEARCH_CATALOG,...STATION_ADVANCED_RESEARCH].find(t=>t.id==='station-'+n)
      assert(t&&!allTech.has(t.id)&&(t.requirements??[]).every(id=>allTech.has(id)),n)
      if(n==='truss'||n==='shipyard')assert(state.expanded)
      allTech.add(t.id)
      phase.research+=t.durationMs/H
    }
    fn()
    const power=playerStationPower({built:true,cells,projects:[]},[],host)
    assert(power.populationCapacity>=pop&&power.supply>=power.demand,name)
    if(pop>people)add(phase.bill,rev,pop-people)
    people=pop
    add(sum,phase.bill)
    total+=val(phase.bill)
    stages.push({...phase,value:val(phase.bill),total,volume:val(phase.bill,'unitM3'),...make(phase.bill,m,left),
      beds:power.populationCapacity,byCell:power.capacityByCell,power:[power.supply,power.demand],buildings:cells.length,
      levels:cells.map(c=>[c.cellIndex,c.kind,state.levels[c.cellIndex]??1])})
  }
  stage('主体',0,[],()=>record('主体',{bill:r.PLAYER_STATION_BODY_BILL,durationMs:r.PLAYER_STATION_BODY_MS},-shift))
  stage('首批安置',1,[],()=>{build(0,'power'); build(1,'life-support'); build(4,'service')})
  stage('基础工业',12,['manufacturing','training','power-2','life-2','warning','dispatch','expansion-1'],()=>{
    build(6,'power'); build(2,'research'); build(3,'refinery'); build(5,'manufacturing'); build(7,'training')
    build(8,'warning'); up(0,2); up(1,2)
  })
  stage('首次扩建',20,[],()=>{expand(); build(13,'life-support'); up(13,2)})
  stage('中圈运营',100,['grid','habitat','equipment','simulation','berth','shipyard'],()=>{
    up(0,3);up(6,3); build(14,'life-support');build(15,'life-support')
    for(const i of [1,13,14,15]) up(i,3)
    up(3,2); up(5,2);build(9,'shipyard');build(10,'berth');build(11,'selection');build(12,'training');up(11,2)
  })
  stage('外圈建成',118,['truss'],()=>expand())
  stage('自守规模',180,['supplies','observation','routing','joint'],()=>{
    build(16,'power');up(16,3)
    for(const i of [1,13,14]) up(i,4)
    up(2,2);up(7,2);up(12,2);up(3,3);up(5,3)
  })
  stage('长线储备',220,['refit'],()=>{
    up(15,4);build(17,'berth');build(18,'manufacturing');up(18,3);up(11,3)
  })
  assert.equal(allTech.size,STATION_RESEARCH_CATALOG.length+STATION_ADVANCED_RESEARCH.length)
  const full=make(sum,m)
  assert(Math.abs(full.h-stages.reduce((a,k)=>a+k.h,0))<1e-6)
  return {e,m,shift,repay,stages,sum,total,full}
}
if (require.main !== module) {
  module.exports={ctx,ledger,add,make,val}
  return
}
const cases = []
for(const e of [0,1,2,3,4,5]) {
  const current=ledger(e,e,0), planned=ledger(e,e,0.4)
  cases.push(current,planned)
  assert.deepEqual(current.sum,planned.sum)
}
const ref=cases[0].stages
assert.equal(ref[1].total,58520250)
assert(Math.abs(ref[0].h+ref[1].h-46.92)<0.01)
if (process.argv.includes("--tables")) for (const test of cases.filter(t=>t.e===3)) console.table(test.stages.map(z=>({name:z.name,delta:z.value,total:z.total,raw:z.rawValue,h:+z.h.toFixed(2),vol:Math.round(z.volume),beds:z.beds,power:z.power.join('/'),build:z.construction,R:z.research})))
fs.mkdirSync(out,{recursive:true})


const { buyAtMarket } = require(P+'market/trading.ts')
const { advanceMarket } = require(P+'market/advance.ts')
const { marketGoodOf } = require(P+'market/access.ts')
const { addShipToFleet } = require(P+'fleetBook.ts')
const { cargoCapacityM3Of } = require(P+'inventory.ts')
const { PlayerStationGameRuntime } = require(ps+'gameRuntime.ts')
const {profiles,stock,keys}=require('./construction-inputs.json')
function miningSample(p) {
  return {rec:stock[p.id].map((v,i)=>({hour:i+1,stock:Object.fromEntries(keys.map((k,j)=>[k,v[j]]))}))}
}
const body0={...r.PLAYER_STATION_BODY_BILL}
const rnd = x=>+x.toFixed(3)
const fresh=()=>{
  const game=createInitialState({seed:20261121,nowWallMs:0})
  game.modeChosen=true;game.onboarding.step=99;game.exploredGalaxies=[...ctx.galaxies.keys()]
  return game
}
function shop(bill,interval) {
  const game=fresh(), current={...bill}, details=[]
  game.wallet.isk=200000000
  for(let time=0;time<500;time+=interval) {
    if(time) {game.gameMs+=interval*H;advanceMarket(game,interval*H,ctx)}
    for(const id of Object.keys(current)){
      if(!current[id]) continue
      const result=buyAtMarket(game,ctx,marketGoodOf(ctx,'item',id).key,current[id])
      assert(!result.blocked||result.blocked==='no-stock',id)
      current[id]-=result.bought
      if(result.bought) details.push({time,id,n:result.bought,cost:result.total})
    }
    if(!Object.values(current).some(Boolean))return {time,paid:200000000-game.wallet.isk,visits:new Set(details.map(row=>row.time)).size}
  }
  throw Error('缺货')
}
function transit(test,p,ship) {
  const game=fresh()
  Object.assign(game.skills.trained,p.trained,{'station-engineering':test.e})
  const shipId=addShipToFleet(game,ship),cap=cargoCapacityM3Of(game,ctx,shipId)
  const rt=new PlayerStationGameRuntime(game,ctx)
  Object.assign(game.warehouse.items,test.stages[0].bill)
  const dispatch=(kind,a)=>{const res=rt.command(kind,a);assert(res.ok,JSON.stringify({kind,a,res}))}
  try {
    Object.assign(r.PLAYER_STATION_BODY_BILL,add({},body0,1-test.shift))
    dispatch('activate',{});dispatch('station',{kind:'approve'})
    dispatch('delivery',{shipId,target:'body',repeat:true})
    while(!rt.g.station.built) {
      const dt=rt.nextEventMs()
      assert(dt>0&&Number.isFinite(dt))
      rt.advance(dt)
    }
    return {ship,cap,trips:game.stationSupply.trips,withBody:rt.g.station.clockMs/H}
  } finally {Object.assign(r.PLAYER_STATION_BODY_BILL,body0)}
}
function basicStats(test,p) {
  const [body,utilities]=test.stages,first=add({...body.bill},utilities.bill)
  const raw=add({...body.raw},utilities.raw)
  const sample=miningSample(p)
  const extract=bill=>sample.rec.find(row=>Object.entries(bill).every(([id,q])=>row.stock[id]>=q))?.hour
  const pilot=jobs=>jobs.reduce((n,j)=>n+Math.round(j.h*H/j.batches*(1-p.lv*0.05))*j.batches/H,0)
  const fromStock=[0,0.25,0.5].map(share=>{
    const bill=Object.fromEntries(Object.entries(first).map(([id,v])=>[id,v-Math.floor(v*share)]))
    const resource=make(bill,test.m)
    return {share,bill,ore:extract(resource.raw),line:rnd(pilot(resource.jobs)),raw:resource.raw,charge:rnd(val(first)-val(bill))}
  })
  const ships=[...new Set(['whale',p.main,'whale-king'])].map(id=>transit(test,p,id))
  const orders=ops||process.argv.includes('--one')?[]:[0.25,8].map(cadence=>({cadence,...shop(first,cadence)}))
  return {profile:p.id,skill:test.e,shift:test.shift,first,billValue:val(first),raw,bodyOre:extract(body.raw),bodyLine:rnd(pilot(body.jobs)),ships,fromStock,orders}
}
const opening=profiles.flatMap(p=>cases.filter(t=>t.e===p.lv).map(t=>basicStats(t,p)))

if (process.argv.includes('--tables')) for(const t of opening)console.log(t.profile,t.shift, t.fromStock.map(x=>[x.ore,x.line]),t.ships.map(x=>[x.cap,x.trips,rnd(x.withBody)]),t.orders.map(x=>[x.paid,x.time]))

for(const e of [0,1,2,3,4,5])cases.push(ledger(e,e,0.4,false))
function setup(freighter){
  const s=fresh()
  s.playerStation=require(ps+'gameSave.ts').createPlayerStationGame()
  const g=s.playerStation
  g.discovered=g.active=g.station.built=true
  const shipId=addShipToFleet(s,freighter)
  const ids=fixtures.flatMap(f=>f.roster.map(uid=>{
    const {defId,fitted,droneLoad}=f.state.fleet[uid]
    const id=addShipToFleet(s,defId)
    Object.assign(s.fleet[id],structuredClone({fitted,droneLoad}))
    return id
  }))
  const rt=new PlayerStationGameRuntime(s,ctx)
  const roles=ids.map(id=>{
    const tags=rt.crewHost.ship(id).trainingTags, hull=s.fleet[id].defId
    const [attribute,course]=tags.includes('damage-control')?['engineering','damage-control']:
      tags.includes('electronic')?['fireControl','electronic']:hull==='sh-sentinel'?['command','drones']:['fireControl','fire-control']
    assert(tags.includes(course),id)
    return {shipId:id,hull,attribute,course}
  })
  return {s,g,rt,shipId,roles}
}
const {researchCompleted,researchNeeds}=require(ps+'research.ts')
const {teamTalentOptions}=require(ps+'crewTraining.ts')
const {learnBlock}=require(ps+'crewAbilities.ts')
const {CREW_COURSES}=require(ps+'crewContent.ts')
const {sustainFixture,SUSTAIN_PROFILES}=require('../enemy-formation-sustain.ts')
const fixtures=[]
const forces=['ewar','drones','mixed'].map(id=>{
  const p=SUSTAIN_PROFILES.find(v=>v.id===id)
  const z=sustainFixture(ctx,{...p,fleet:['sh-hammerhead',...p.fleet],defensiveSupport:true,rangeEwModules:1},1)
  fixtures.push(z)
  return {id,ships:z.roster.map(k=>[z.state.fleet[k].defId,z.assetValues[k]]),total:Object.values(z.assetValues).reduce((x,y)=>x+y,0)}
})
const prepped=(bill,share)=>Object.fromEntries(Object.entries(bill).map(([id,q])=>[id,Math.floor(q*share)]))
const minus=(bill,used)=>add({...bill},used,-1)
function calendar(p,shift,share,visit,mine=0.60,useStation=true,stockOnly=false,repay=shift===0,manual=false) {
  const sample=miningSample(p)
  const start=opening.find(x=>x.profile===p.id&&x.shift===shift)
  const preset=opening.find(x=>x.profile===p.id&&x.shift===0.4)
  const stocked=prepped(preset.first,share)
  const want=make(minus(start.first,stocked),p.lv)
  const ore=sample.rec.find(row=>Object.entries(want.raw).every(([id,q])=>row.stock[id]>=q)).hour
  const line=want.h*(1-0.05*p.lv), supply=stockOnly?0:ore+line
  const manualSupply=Math.ceil(ore/Math.min(visit,8))+want.jobs.reduce((n,j)=>n+Math.ceil(j.h*(1-0.05*p.lv)/Math.min(visit,8)),0)
  const transitH=start.ships.find(z=>z.ship==='whale').withBody
  const cap=8, delta=Math.min(cap,visit)
  const returns=t=>Math.ceil(t/delta-1e-7)
  const launch=manual?manualSupply:returns(supply), offset=launch*visit+transitH
  const prep=launch*delta+transitH
  const test=cases.find(t=>t.e===p.lv&&t.shift===shift&&t.repay===repay)
  const {s:game,g,rt,shipId,roles}=setup('whale'),dev=g.development,st=g.station,pop=g.population
  const tech=g.research, qs=g.training.qualifications
  Object.assign(game.skills.trained,p.trained,{'station-engineering':test.e})
  for(const id of skillIds)game.skills.trained[id]=test.m
  game.warehouse.items={...test.stages[1].bill,'ore-veldspar':1000}
  const cell=i=>st.cells.find(c=>c.cellIndex===i), level=i=>d.stationSlots(dev,i)
  const queue=[], teams=[], log=[], marks={}, dates={}
  const label=(k,t)=>{if(!(k in dates)) {dates[k]=rnd(t); marks[k]=rnd(prep+st.clockMs/H)}}
  dates.供料=rnd(launch*visit);dates.主体=rnd(offset)
  const end=sample.rec.at(-1)
  const timeOre=bill=>Math.max(0,...Object.entries(bill).map(([id,q])=>q*end.hour/end.stock[id]))
  const raw={}, left={}
  let made=0
  const orders=[]
  for(const [i,z] of test.stages.entries()){
    if(i<1)continue
    const groups=[...z.items]
    if(i>1) groups.unshift({name:'居民 '+z.pop,bill:add({},rev,z.newResidents)})
    for(const a of groups){
      const [idx,f,lv]=a.name.split(' ')
      const install=!!lv, growth=idx==='扩建', residents=idx==='居民', cellIndex=Number(idx)
      const kind=growth?'expand':!install?'build':f==='power'?'power-upgrade':f==='life-support'?'life-upgrade':'install'
      const action=growth?{kind}:install?{kind,cellIndex}:{kind,cellIndex,facility:f}
      const required=make(a.bill,test.m,left)
      if(i>1){add(raw,required.raw);made+=required.h*(1-0.05*p.lv)}
      orders.push({a,i,ore:timeOre(raw),made,arrived:i===1})
      if(!residents)queue.push({action,i,order:orders.at(-1),cellIndex,from:install?Number(lv)-1:0,kind})
    }
  }
  const techList=test.stages.flatMap(z=>z.techs).map(k=>'station-'+k)
  const cmd=(kind,a)=>{
    const result=rt.command(kind,a)
    assert(result.ok,JSON.stringify([st.clockMs/H,kind,a,result]))
    return result
  }
  const completed=id=>researchCompleted(tech,id)
  const stageOk=i=>i===1||i===2||i===3||i===4&&dev.expanded||i===5&&dev.expanded||i>=6&&dev.outer
  const available=()=>orders.filter(x=>!x.arrived)
  let work=0, mining=0, turns=0, currentWall=offset, miningWait=0, fabricatingWait=0
  const staff=n=>{
    if(!cell(7))return
    const list=g.crew.teams
    while(list.length<18&&n>=6+3*(list.length+1)+3){
      const role=roles[list.length]
      const {teamId}=cmd('crew',{kind:'create',tier:3,shipId:role.shipId})
      teams.push({teamId,...role,created:rnd(currentWall)})
    }
    for(const [j,t] of list.entries()) {
      const rec=teams[j], teamId=t.id
      if(t.activity==='qualifying')continue
      if(!t.talent){
        const opts=teamTalentOptions(t)
        const choice=opts.findIndex(x=>x.attribute===rec.attribute&&x.path==='specialist')
        cmd('crew',{kind:'talent',teamId,choice:choice>=0?choice:Math.max(0,opts.findIndex(x=>x.quality===0))})
      }
      if(t.pending)cmd('crew',{kind:'reply',teamId,choice:0})
      for(const skillId of [...t.opportunities])if(!learnBlock(t,skillId))cmd('crew',{kind:'learn',teamId,skillId})
      if(t.growth>=48){
        if(t.planned)cmd('crew',{kind:'idle',teamId})
      }else if(!t.planned&&(!CREW_COURSES[rec.course].professional||completed('station-simulation'))){
        cmd('crew',{kind:'plan',teamId,course:rec.course})
      }
    }
  }
  function sampleState(){
    const {residents:n,total:score}=stationProsperity(rt)
    if(cell(5))label('首座组装机',currentWall)
    if(dev.expanded)label('4×4',currentWall)
    if(dev.outer)label('5×5',currentWall)
    for(const k of [1,12,20,54,100,118,180,220])if(n>=k)label('人口'+k,currentWall)
    for(const k of [STATION_ROUTE_PROSPERITY,STATION_INDEPENDENCE_PROSPERITY])if(score>=k)label('繁荣'+k,currentWall)
    for(const [i,t] of g.crew.teams.entries())if(t.growth>=48)teams[i].grown??=rnd(currentWall)
    for(const k of [6,18])if(g.crew.teams.filter(t=>t.growth>=48).length>=k)label('成长48×'+k,currentWall)
    if(techList.every(completed))label('科研19',currentWall)
    if(!st.projects.length&&!dev.projects.length){
      if(!queue.some(x=>x.i<=6))label('17座',currentWall)
      if(!queue.length)label('19座',currentWall)
    }
    if(dates.繁荣250&&dates['17座']&&dates['成长48×18']&&dates.科研19&&n>=180)label('自守准备',currentWall)
    if(dates.自守准备&&dates['19座']&&n>=220)label('储备完成',currentWall)
    return n
  }
  function progress(hours) {
    let rem=Math.round(hours*H)
    while(rem>0){
      const ms=Math.min(rem,rt.nextEventMs())
      assert(ms>0,'推进')
      if(cell(5)&&useStation) work+=ms/H*0.70*Math.min(2,level(5))
      else work+=ms/H*0.25
      mining+=ms/H*mine
      rt.advance(ms); rem-=ms
      currentWall+=ms/H
      sampleState()
    }
  }
  const request=(course,count)=>cmd('training',{kind:'enqueue',course,count})
  progress(returns(transitH)*delta-transitH)
  currentWall=(launch+returns(transitH))*visit
  request('engineer',1);request('researcher',1);request('engineer',3);request('researcher',1)
  for(let i=0;i<4000&&!dates.储备完成;i++){
    const n=sampleState()
    if(currentWall>1400)break
    if(rt.ready()&&!pop.plan&&!pop.trip&&n<220){
      const result=rt.command('population',{kind:'start',shipId,count:220-n})
      if(!result.ok)assert(['materials','capacity'].includes(result.reason),JSON.stringify(result))
    }
    if(cell(3)&&!g.history.refiningPeak&&!g.refining.runs.some(r=>r.personIndex!==undefined)){
      const personIndex=qs.findIndex((v,i)=>!v&&rt.personFree(i,'factory')&&i>=6)
      if(personIndex>=0)cmd('refining',{kind:'assign',cellIndex:3,personIndex,itemId:'ore-veldspar'})
    }
    if(g.history.refiningPeak&&g.refining.runs.some(r=>r.personIndex!==undefined))cmd('refining',{kind:'stop',cellIndex:3})
    if(cell(2)){
      if(!tech.assignment){
        const personIndex=qs.findIndex((v,i)=>v==='researcher'&&rt.personFree(i,'research'))
        const projectId=techList.find(id=>!completed(id)&&!researchNeeds(tech,id,rt.researchHost).length)
        if(personIndex>=0&&projectId)cmd('research',{kind:'assign',projectId,cellIndex:2,personIndex})
      }
      if(tech.assignment)for(const projectId of techList){
        if(!completed(projectId)&&!researchNeeds(tech,projectId,rt.researchHost).length&&projectId!==tech.projectId&&!tech.queue.includes(projectId))
          cmd('research',{kind:'enqueue',projectId})
      }
    }
    for(const order of available()){
      if(!stockOnly&&(mining<order.ore||work<order.made)){
        if(mining<order.ore)miningWait+=delta
        else fabricatingWait+=delta
        break
      }
      add(game.warehouse.items,order.a.bill)
      order.arrived=true
      log.push([rnd(currentWall),'到货',order.a.name])
    }
    for(const job of [...queue]){
      const {action,i,order,cellIndex,from,kind}=job
      if(!order.arrived||!stageOk(i)||kind==='expand'&&i===5&&!dev.expanded)continue
      if(from&&(!cell(cellIndex)||level(cellIndex)!==from))continue
      if(kind==='build'&&(cellIndex>=(dev.outer?25:dev.expanded?16:9)||!rt.host.unlocked(action.facility)))continue
      const domain=kind==='build'?'station':'development'
      const quoted=domain==='station'?order.a.bill:d.developmentBill(kind,action.cellIndex,rt.developmentHost)
      const result=rt.command(domain,action)
      if(!result.ok){
        assert(['engineer','power','research','busy','facility','locked','facilities','not-ready'].includes(result.reason),JSON.stringify([currentWall,action,result]))
        continue
      }
      if(kind==='expand'){
        const extra=minus(order.a.bill,quoted)
        for(const [k,v] of Object.entries(extra))assert(v>=0&&game.warehouse.items[k]>=v,k)
        add(game.warehouse.items,extra,-1)
      }else assert.deepEqual(quoted,order.a.bill)
      log.push([rnd(currentWall),'开工',order.a.name])
      queue.splice(queue.indexOf(job),1)
    }
    staff(n)
    const wall=currentWall
    progress(delta);turns++
    currentWall=wall+visit
  }
  assert(dates.储备完成,JSON.stringify([p.id,visit,dates,queue.slice(0,2),g.history,st.cells.length,tech.projectId,tech.queue]))
  assert.equal(new Set(g.crew.teams.flatMap(t=>t.members)).size,54)
  assert.equal(Math.max(...teams.map(t=>t.grown)),dates['成长48×18'])
  return {profile:p.id,shift,repay,manual,share,visit,mine,useStation,stockOnly,ore,line,transitH,stockValue:val(stocked),dates,marks,turns,miningWait,fabricatingWait,log,teams}
}
const runs=[]
const run=(index,shift,share,visit,...opt)=>{
  const z=calendar(profiles[index],shift,share,visit,...opt)
  runs.push(z)
  console.log([z.profile,shift,share,visit,...opt],Object.values(z.dates).length,['主体','人口1','首座组装机','4×4','人口100','5×5','繁荣250','成长48×18','自守准备','储备完成'].map(k=>z.dates[k]).join('/'))
}
if (ops) {
  for(const interval of [8,12,1]){
    run(1,0,0.25,interval)
    fs.writeFileSync(path.join(out,'runs.json'),JSON.stringify(runs,null,2))
  }
} else run(1,0.4,0.25,1)
if(!ops&&!process.argv.includes('--one')){
  run(1,0,0.25,1)
  for(const i of [0,2])run(i,0.4,0.25,1)
  for(const interval of [4,8,12])run(1,0.4,0.25,interval)
  for(const initial of [0,0.5])run(1,0.4,initial,1)
  run(1,0.4,0.25,1,0.6,false)
  run(1,0.4,0.25,1,0.4)
  run(1,0.4,0.25,1,0.75)
  run(1,0.4,0.25,1,0.6,true,false,true)
  run(1,0.4,0.25,12,0.4,true,false,false)
  for(const interval of [1,8,12])run(1,0.4,0.25,interval,0.6,true,false,false,true)
  run(1,0.4,0,1,0.6,true,true)
}

function hullStudy(){
  const {dockBlueprint,dockBill,shipDuration}=require(ps+'dockRecipes.ts')
  const game=fresh(),orders=[],total={}
  Object.assign(game.skills.trained,profiles[1].trained)
  for(const id of skillIds)game.skills.trained[id]=3
  for(const [id,n] of [['hammerhead',12],['sentinel',1],['wh-d-frigate',3],['wh-g-destroyer',2]]){
    const bp=dockBlueprint(ctx,'sbp-'+id)
    assert(bp,id)
    const bill=Object.fromEntries(dockBill(game,bp).map(x=>[x.itemId,x.need*n]))
    orders.push({id,n,bill,hours:shipDuration(game,ctx,bp)*n/H,book:bp.priceIsk,singleUse:!!bp.singleUse})
    add(total,bill)
  }
  return {orders,total,hours:orders.reduce((x,y)=>x+y.hours,0)}
}
const vessels=hullStudy()
if(!process.argv.includes('--one')){
  fs.writeFileSync(path.join(out,'costs.json'),JSON.stringify({skillIds,rev,cases},null,2))
  fs.writeFileSync(path.join(out,'opening.json'),JSON.stringify(opening,null,2))
  fs.writeFileSync(path.join(out,'calendar.json'),JSON.stringify({forces,vessels,runs},null,2))
}
