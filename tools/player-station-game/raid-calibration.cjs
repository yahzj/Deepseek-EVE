// 本机平衡实验，独立合成仓库和阵容。分批参数与结果生成见 docs/design/station-raid-calibration-20261224.md。
'use strict'
require('tsx/cjs')
const assert=require('node:assert/strict'), fs=require('node:fs'), path=require('node:path')
const out=path.resolve(__dirname,'../_ui-artifacts/raid-calibration-20261224')
fs.mkdirSync(out,{recursive:true})
const core='../../packages/core/src/', ps=core+'playerStation/'
const advancePath=require.resolve(core+'combat/advance.ts')
const realAdvance=require(advancePath)
let trace
// 观察器只读引擎结果。战斗推进、弹药回库、无人机损耗均由正式站防入口执行。
require.cache[advancePath].exports={...realAdvance,advanceBattleFor(...args){
  const r=realAdvance.advanceBattleFor(...args)
  trace=args[2]
  return r
}}
const {buildSimContext}=require('../../packages/data/src/index.ts')
const ctx=buildSimContext(), cardId='ano-pirate-post', base=ctx.anomalies.get(cardId)
const {sustainFixture,SUSTAIN_PROFILES,supplyPrice,SUPPLY_IDS}=require('../enemy-formation-sustain.ts')
const {addShipToFleet}=require(core+'fleetBook.ts')
const {stationSecurityResolve,stationSecurityBudget,stationCrewShip}=require(ps+'gameShips.ts')
const {createStationCrew,stationCrewCommand,advanceStationCrew,markCrewDuty,crewTeamBonuses,cleanStationCrew}=require(ps+'crew.ts')
const {crewTalentOptions}=require(ps+'crewTraining.ts')
const {learnBlock}=require(ps+'crewAbilities.ts')
const pirate=require('../../packages/data/src/combat/ships/piratesScavengers.ts')
const hulls=['SKIFF','CORVETTE','SNIPER','WARLORD'].map(id=>pirate['FOE_SHIP_PIRATE_'+id])
const supply=Object.fromEntries(SUPPLY_IDS.map(id=>[id,supplyPrice(ctx,id)]))
const profiles=Object.fromEntries(SUSTAIN_PROFILES.map(p=>[p.id,{...p,rangeEwModules:1}]))
for(const n of [1,2,3,4,6]) profiles['g'+n]={id:'g'+n,fleet:Array(n).fill('sh-hammerhead')}
const cache=new Map()
function fixture(id,type,offset=0){
  const key=[id,type,offset].join('-')
  if(cache.has(key))return cache.get(key)
  // 邓氏鱼没有标价。仅装配夹具要校验资产为正，在副本填占位价，不用于引擎或收益。
  const setup=id==='flag'?{...ctx,ships:new Map(ctx.ships).set('sh-dunkleosteus',{...ctx.ships.get('sh-dunkleosteus'),priceIsk:1})}:ctx
  const {state,roster,budget}=sustainFixture(setup,profiles[id],1)
  if(profiles[id].weapon){
    const {fitModule,unfitAt,cpuOverloadText}=require(core+'equipment.ts')
    const replacement=profiles[id].weapon
    for(const shipId of roster.slice(profiles[id].start??0,(profiles[id].start??0)+(profiles[id].laserShips??roster.length))) {
      for(let i=0;i<5;i++){
        assert(unfitAt(state,'high',i,shipId,ctx))
        state.moduleBay[replacement]=(state.moduleBay[replacement]??0)+1
        const r=fitModule(state,replacement,ctx,{shipId,rack:'high',index:i})
        assert(r.ok,JSON.stringify(r))
      }
      assert.equal(cpuOverloadText(state,ctx,shipId),null)
    }
  }
  state.shipId=addShipToFleet(state,'sh-falconet')
  const crew=createStationCrew()
  crew.sequence=offset
  const yes=()=>true
  const h={ready:yes,trainingReady:yes,teamAvailable:yes,trainingOnline:yes,serviceOnline:yes,personAvailable:yes,claimShip:yes,releaseShip(){},professional:yes,
    residents:()=>Array.from({length:60},(_,i)=>i),ship:uid=>stationCrewShip(state,ctx,uid),selectionCells:()=>[{cellIndex:2,level:3,factor:1,online:true}]}
  const run=a=>{const r=stationCrewCommand(crew,h,a);assert(r.ok,JSON.stringify([a,r]))}
  const growth=type===99?72:Math.max(0,type)
  for(const uid of roster){
    const tags=h.ship(uid).trainingTags
    const [attribute,course]=tags.includes('damage-control')?['engineering','damage-control']:tags.includes('electronic')?['fireControl','electronic']:
      state.fleet[uid].defId==='sh-sentinel'?['command','drones']:['fireControl','fire-control']
    const match=t=>t.path==='specialist'&&t.quality===0&&t.attribute===attribute
    while(!crewTalentOptions('crew-'+(crew.sequence+1)).some(match)){crew.sequence++;assert(crew.sequence<offset+5000)}
    run({kind:'create',shipId:uid,tier:type<0?h.ship(uid).tier:3})
    const t=crew.teams.at(-1), teamId=t.id
    advanceStationCrew(crew,h,1800000)
    if(type===99){
      run({kind:'select',teamId,target:{attribute,path:'specialist',quality:3}})
      advanceStationCrew(crew,h,30*86400000)
      assert.equal(t.talent.quality,3)
    }else run({kind:'talent',teamId,choice:crewTalentOptions(teamId).findIndex(match)})
    if(growth){
      run({kind:'plan',teamId,course})
      for(let k=0;t.growth<growth;k++){
        assert(k<100,JSON.stringify([t.growth,t.activity,course,t.qualificationMs]))
        advanceStationCrew(crew,h,600000)
        if(t.pending)run({kind:'reply',teamId,choice:0})
        for(const skillId of [...t.opportunities])if(!learnBlock(t,skillId))run({kind:'learn',teamId,skillId})
      }
      if(t.planned)run({kind:'idle',teamId})
    }
    assert.equal(t.growth,growth)
  }
  assert.equal(cleanStationCrew(crew,h).teams.length,roster.length)
  for(const t of crew.teams)assert(markCrewDuty(crew,t.id,'guard'))
  state.playerStation={active:true,crew,shipLocks:Object.fromEntries(roster.map(u=>[u,'security'])),security:{guard:{shipIds:roster,teamIds:crew.teams.map(t=>t.id)}}}
  const test=stationSecurityBudget(state,ctx,roster,'guard')
  assert(test.ok,JSON.stringify(test))
  const bonuses=Object.fromEntries(crew.teams.map(t=>[t.shipId,crewTeamBonuses(t)]))
  const f={state,roster,budget,bonuses}
  cache.set(key,f)
  return f
}
function card(waves,hp,dmg,split,evasion){
  const ships=[],size=waves.map(w=>w.reduce((s,n)=>s+n,0)),total=size.reduce((s,n)=>s+n,0)
  waves.forEach((w,wave)=>w.forEach((count,i)=>{if(count)ships.push({ship:evasion?{...hulls[i],evasion:evasion[i]}:hulls[i],count,wave,hpMul:hp,dmgMul:dmg,...(split?{split}:{})})}))
  ctx.anomalies.set(cardId,{...base,foeFormation:undefined,ships,waves:size.map(units=>({units,hpShare:units/total}))})
}
function trial(f,seed){
  trace=null
  f.state.rng={seed,count:0}
  const r=stationSecurityResolve(f.state,ctx,f.roster,cardId,f.bonuses,{owned:'guard'})
  assert(trace?.crew, '未接入舰员或追踪器')
  return r
}
if(!process.argv[2]){
  console.log(supply,hulls.map(h=>[h.id,h.hp,h.shotDmg]))
  for(const type of [0,24,48,72,99]){
    const f=fixture('mixed',type)
    console.log(type,f.state.playerStation.crew.teams.map(t=>[t.talent.quality,t.skills.length,t.traits.length]))
    card([[3,3,3,1],[2,5,4,1]],1,1)
    const r=trial(f,3)
    console.log(r.outcome,r.durationMs,r.ammoUsed)
    if(!type)console.log(Object.keys(trace),Object.values(trace.units).map(u=>[u.tag,u.side,u.hp.h]).slice(-20))
  }
}

const packs={1:[1,0,0,0],2:[1,1,0,0],3:[1,1,1,0],4:[1,2,1,0],5:[2,2,1,0],6:[2,2,2,0],7:[2,3,2,0],8:[2,3,2,1],9:[2,4,2,1],10:[2,4,3,1],12:[2,5,4,1]}
const line=[8,10,12,12,12].map(n=>packs[n])
const final=[[4,6,2,0],[0,8,4,0],[4,6,0,2],[6,6,0,0],[2,6,4,0],[0,6,5,1],[0,6,4,2],[0,9,0,3]]
function play(f,seed) {
  const r=trial(f,seed), rows=Object.values(trace.units), ships=trace.myFleet.map(e=>trace.units[e.tag]??rows.find(u=>u.tag===e.tag))
  const dead=ships.filter(u=>u.hp.h<=0).length
  const cost=Object.entries(r.ammoUsed).reduce((s,[k,n])=>s+supply[k]*n,0)
  assert(Number.isFinite(cost))
  return [+(r.outcome==='victory'),dead,Math.round(r.durationMs/100)/10,cost,Object.entries(r.ammoUsed).filter(([id])=>id.startsWith('ammo-')).reduce((s,[k,n])=>s+n,0),r.ammoUsed['repairkit-mil']??0,r.ammoUsed['drone-scout']??0,r.ammoUsed['drone-assault']??0,rows.filter(u=>u.side==='foe'&&u.hp.h<=0).length,trace.waveIdx??0]
}
if(process.argv[2]==='sweep') {
  const start=Date.now()
  for (const [id,waves] of [['g1',[packs[4]]],['g2',[packs[8]]],['g3',[packs[12]]],['g3',[packs[8],packs[8],packs[10],packs[10]]],['guns',line],['mixed',line],['drones',line],['mixed',final],['g6',final]]){
    for(const x of [.5,1,1.5,2,3,4]){
      card(waves,x,x)
      console.log(id,waves.length,x,[0,48,99].map(n=>play(fixture(id,n),17317).slice(0,6).join('/')).join(' '))
    }
    console.log(Date.now()-start)
  }
}

const first={
  follow:[[[1,0,0,0]],1,1],relay:[[[2,0,0,0]],1,1],survey:[[[1,2,0,0]],1,1],test:[[[1,2,1,0]],1.25,1.25],
  mine:[[packs[5]],1.5,1.5],freight:[[packs[6]],1.5,1.5],rescue:[[packs[7]],1.5,1.5],shuttle:[[packs[8]],1.5,1.5],
  jam:[[[1,4,3,0]],1.85,1.85],abduct:[[[4,3,2,1]],1.85,1.85],factory:[[[2,6,3,1]],2,2],ambush:[[[1,5,5,1]],2,2],
  trick:[[packs[4],packs[6],packs[4]],2,2],blockA:[[packs[8]],2,2],blockB:[[packs[10]],2,2],
  land:[[packs[6],packs[8],packs[10]],2,2],retort:[[packs[8],packs[8],packs[10],packs[10]],2,2]
}
const {Worker,workerData,isMainThread}=require('node:worker_threads')
function experiment(which,jobs,workers){
  if(!isMainThread){
    const dest=path.join(out,which+'-'+workerData+'.jsonl')
    fs.writeFileSync(dest,'')
    let k=0
    for(const [label,def,ids,types,count,offset=0] of jobs){
      card(...def)
      for(const id of ids)for(const type of types){
        if(k++%workers!==workerData)continue
        const rows=[]
        for(let i=0;i<count;i++){
          const seed=(0x49ea299+Math.imul(0x9e3779b1,i+offset))>>>0
          const f=fixture(id,type,(i%3)*1000)
          if(which==='distance')f.state.fleetRange={shipIds:[...f.roster],desireM:5171}
          rows.push([seed,...play(f,seed)])
        }
        fs.appendFileSync(dest,JSON.stringify({label,id,type,rows})+'\n')
      }
    }
    return
  }
  const t=Date.now()
  fs.writeFileSync(path.join(out,which+'.json'),JSON.stringify({supply,profiles,defs:Object.fromEntries(jobs.map(([name,def])=>[name,def])),workers}))
  let left=workers
  for(let i=0;i<workers;i++){
    new Worker(__filename,{workerData:i,argv:[which]}).on('exit',code=>{
      if(code)process.exitCode=1
      if(!--left)console.log(which,(Date.now()-t)/1000,'s')
    })
  }
}
if(process.argv[2]==='early'){
  const jobs=Object.entries(first).map(([key,d],i)=>[key,d,i<4?['g1']:i<8?['g1','g2']:i<12?['g2','g3']:i===13||i===14?['g2','g3']:['g3','g4','mixed'],[0,24,48,72,99],12])
  experiment('early',jobs,8)
}

for (const key of ['mixed','logistics','ewar','drones']){
  const p=profiles[key]
  profiles[key+'6']={...p,id:key+'6',fleet:['sh-hammerhead',...p.fleet],defensiveSupport:true}
}
function waveLine(laneNo,round){
  const v=[
    [[3,3,2,0],[2,4,4,0],[4,4,3,1],[2,6,3,1],[2,5,4,1]],
    [[4,3,1,0],[3,5,2,0],[3,6,2,1],[4,4,4,0],[2,6,3,1]],
    [[2,4,2,0],[2,5,3,0],[2,7,3,0],[2,6,3,1],[1,6,4,1]]][laneNo]
  // 同段四组区分为先导、截击、狙击掩护、指挥群
  if(round%4===1){v[0][0]--;v[0][1]++;v[3][0]--;v[3][1]++}
  if(round%4===2){v[1][1]--;v[1][2]++;v[4][1]--;v[4][2]++}
  if(round%4===3){v[4][1]--;v[4][3]++}
  return v
}
const full=['guns','logistics','ewar','mixed','drones','g6','logistics6','ewar6','mixed6','drones6']
if(process.argv[2]==='late'){
  const jobs=[
    ['line',[line,2,2],full,[0,48,99],9,100],
    ['gate',[final,1.85,1.85],full,[0,48,99],9,100],
    ['hard',[final,2.25,2.25],['guns','g6','mixed6','drones6'],[0,48,99],9,100]]
  experiment('late',jobs,7)
}

// 战役是外部调度器。每线各有一套实船夹具，独立命名空间，共享有限账本。
// 不将失能舰带回下一轮，按该线退出计。末波单独检验守备的接战资格。
const routes=[
 ['新人五舰',0,['guns','drones','mixed']],
 ['熟练五舰',48,['guns','drones','mixed']],
 ['熟练六舰',48,['ewar6','drones6','mixed6']],
 ['满练六舰',72,['ewar6','drones6','mixed6']],
 ['卓越六舰',99,['ewar6','drones6','mixed6']],
 ['截断增援',48,['ewar6','drones6','mixed6'],true],
 ['收缩近防',48,['ewar6','drones6','mixed6'],false,true],
 ['熟练纯炮',48,['g6','g6','g6']],
]
function campaign(idx,series){
  const [name,type,ids,cut,home]=routes[idx],stop=[!!home,!!home,false],logs=[]
  const forces=ids.map((id,i)=>fixture(id,type,series*10000+1000*i))
  const reserve={'ammo-kinetic-l':96000,'repairkit-mil':6,'drone-scout':24,'drone-assault':16}
  const stock={...reserve}
  const attempt=(lane,round,waves,x)=>{
    if(stop[lane])return
    const f=forces[lane], seed=(0x7ac1066+Math.imul(0x9e3779b1,round*3+lane+series*40))>>>0
    f.state.warehouse.items={...stock}
    card(waves,x,x)
    const [win,dead,seconds,cost,ammo,kit,scout,assault,kills,wave]=play(f,seed)
    logs.push({lane,round,seed,x,win,dead,seconds,cost,ammo,kit,scout,assault,kills,wave})
    for(const [i,key] of Object.keys(stock).entries()){stock[key]-=[ammo,kit,scout,assault][i];assert(stock[key]>=0)}
    if(!win||dead||stock['ammo-kinetic-l']<4800)stop[lane]=true
  }
  if(cut) {
    attempt(1,-1,first.retort[0],2)
    if(logs[0].win)stop[1]=true
  }
  for(let j=0;j<12&&!stop[2];j++){
    for(const i of [2,0,1])attempt(i,j,waveLine(i,j),[1.7,1.85,2][Math.floor(j/4)])
  }
  attempt(2,12,final,home?2.25:1.85)
  return {name,type,ids,series,stop,reserve,stock,logs}
}
if(process.argv[2]==='campaign'){
  if(isMainThread){
    for(let i=0;i<4;i++)new Worker(__filename,{workerData:i,argv:['campaign']}).on('exit',code=>{if(code)process.exitCode=1})
  }else{
    for(let i=0;i<routes.length;i++)fs.writeFileSync(path.join(out,'route-'+workerData+'-'+i+'.json'),JSON.stringify(campaign(i,workerData)))
  }
}

profiles.mako={id:'mako',fleet:['sh-mako']}
profiles.escort={id:'escort',fleet:['sh-mako','sh-mako']}
profiles.heavy={id:'heavy',fleet:Array(4).fill('sh-megalodon')}
profiles.flag={id:'flag',fleet:['sh-dunkleosteus',...Array(4).fill('sh-hammerhead')]}
if(process.argv[2]==='check') {
  for(const id of ['mako','escort','heavy','flag']){
    const f=fixture(id,48)
    console.log(id,f.budget.cost,f.state.playerStation.crew.teams.map(t=>t.members.length))
  }
}

if(process.argv[2]==='more'){
  const jobs=[
    ...['test','mine','freight','rescue','shuttle'].map(label=>[label,first[label],['mako','escort','g1'],[-1,48],12,220]),
    ...['factory','ambush'].map(label=>[label,first[label],['g3','g4'],[-1,48],18,220]),
    ['line',[line,2,2],['heavy','flag'],[0,48,99],9,100],
    ['gate',[final,1.85,1.85],['heavy','flag'],[0,48,99],9,100],
    ['hard',[final,2.25,2.25],['heavy','flag'],[48],9,100]]
  experiment('more',jobs,4)
}

profiles.laser={...profiles.g6,id:'laser',weapon:'mod-laser-2'}
profiles.missile={...profiles.g6,id:'missile',weapon:'mod-missile-2'}
if(process.argv[2]==='arms'){
  const ids=['laser','missile']
  const jobs=[['line',[line,2,2],ids,[0,48,99],9,100],['gate',[final,1.85,1.85],ids,[0,48,99],9,100],['hard',[final,2.25,2.25],ids,[48],9,100]]
  experiment('arms',jobs,4)
}

if(process.argv[2]==='layers'){
  const ids=['g6','laser','missile']
  experiment('layers',[['shields',[line,2,2,{s:.7,a:.15,h:.15}],ids,[48],9,100],['plates',[line,2,2,{s:.15,a:.7,h:.15}],ids,[48],9,100]],3)
}

// 留出组不参与选倍率。普通满练和卓越满练分开，均走同一套课程。
if(process.argv[2]==='hold'){
  experiment('hold',[
    ['retort',first.retort,['g3','g4'],[0,24,48,72,99],36,500],
    ['gate',[final,1.85,1.85],['heavy','mixed6'],[0,24,48,72,99],36,500],
  ],10)
}

// 同敌阵、同种子，仅调整这次测试中海盗船的闪避。没有改变正式敌卡。
if(process.argv[2]==='dodge'){
  const jobs=[]
  for(const x of [22,40,55,65,75,85]){
    jobs.push(['uniform'+x,[line,2,2,undefined,Array(4).fill(x/100)],['g6','laser','missile'],[48],9,100])
  }
  for(const [id,waves,mul] of [['line',line,2],['gate',final,1.85]]){
    jobs.push([id+'Scout',[waves,mul,mul,undefined,[.65,.35,.22,.22]],['g6','laser','missile','mixed6','drones6'],[48],9,100])
  }
  experiment('dodge',jobs,8)
}

// 小队拦截和混合武器对照。仅改变试验用敌阵，常规组用于分离护盾比例的影响。
profiles.hybrid={...profiles.g6,id:'hybrid',weapon:'mod-laser-2',laserShips:2}
if(process.argv[2]==='screen'){
  const jobs=[]
  for(const x of [22,65,75,85]){
    for(const isShield of [false,true]){
      const v=[x/100,x/100,.22,.22]
      jobs.push([(isShield?'shield':'base')+x,[[[6,2,0,0]],1.85,1.85,isShield?{s:.7,a:.15,h:.15}:undefined,v],['g6','laser','missile','hybrid'],[48],18,430])
    }
  }
  jobs.push(['combined',[line,2,2,undefined,[.75,.22,.22,.22]],['g6','laser','missile','hybrid'],[48],9,100])
  experiment('screen',jobs,6)
}

profiles.rear={...profiles.hybrid,id:'rear',start:4}
if(process.argv[2]==='lead'){
  const jobs=[]
  for(const x of [22,75,85]){
    jobs.push(['small'+x,[[[6,2,0,0]],1.85,1.85,{s:.7,a:.15,h:.15},[x/100,x/100,.22,.22]],['hybrid','rear'],[48],18,430])
  }
  jobs.push(['large',[line,2,2,undefined,[.75,.22,.22,.22]],['hybrid','rear'],[48],9,100])
  experiment('lead',jobs,4)
}

// 自主防务压力试验。战斗走真实引擎，产线和时间为外部离散账本。按整批投料，库存设置上限。
// 单一战役内不提供临时授权或免费替补，任何失能都会令该线后续停派。
function independent(series,scenario){
  const full=scenario!=='near'
  const ids=full?['ewar6','drones6','mixed6']:['mixed6']
  const forces=ids.map((id,i)=>fixture(id,48,series*10000+(full?i:2)*1000))
  const stock={'ammo-kinetic-l':full?18000:9600,'repairkit-mil':6,'drone-scout':24,'drone-assault':16}
  const key='ammo-kinetic-l',start=stock[key],stop=[false,false,false],logs=[]
  let ore=scenario==='empty'?0:full?28800:12000
  const init=ore
  function produce(seconds){
    const batches=Math.min(Math.floor(ore/48),Math.floor(seconds*1.1/10),Math.floor((start-stock[key])/120))
    ore-=48*batches
    stock[key]+=120*batches
  }
  const attempt=(lane,round,waves,mul)=>{
    if(stop[lane])return
    const f=forces[full?lane:0],seed=(0x7ac1066+Math.imul(0x9e3779b1,round*3+lane+series*40))>>>0
    if(stock[key]<4800){stop[lane]=true;logs.push({lane,round,low:true});return}
    f.state.warehouse.items={...stock}
    const dodge=scenario==='scouts'?[.75,.22,.22,.22]:undefined
    card(waves,mul,mul,undefined,dodge)
    const [win,dead,seconds,cost,ammo,kit,scout,assault,kills]=play(f,seed)
    const before=stock[key]
    for(const [i,k] of Object.keys(stock).entries()){stock[k]-=[ammo,kit,scout,assault][i];assert(stock[k]>=0)}
    logs.push({lane,round,seed,win,dead,seconds,cost,ammo,kit,scout,assault,kills,before,after:stock[key]})
    if(!win||dead)stop[lane]=true
  }
  for(let j=0;j<12&&!stop[2];j++){
    for(const i of full?[2,0,1]:[2])attempt(i,j,waveLine(i,j),[1.7,1.85,2][Math.floor(j/4)])
    produce(900)
  }
  attempt(2,12,final,(!full||stop[1])?2.25:1.85)
  const afterBattle=stock[key]
  produce(1800)
  const sum=k=>logs.reduce((a,r)=>a+(r[k]??0),0)
  assert.equal(start+120*(init-ore)/48,stock[key]+sum('ammo'))
  return {scenario,series,start,init,ore,stock,afterBattle,spent:sum('ammo'),lost:sum('dead'),kills:sum('kills'),kit:sum('kit'),
    low:logs.filter(l=>l.low).length,won:logs.some(l=>l.round===12&&l.win===1),logs}
}
if(process.argv[2]==='independent'){
  if(isMainThread){
    for(let i=0;i<8;i++)new Worker(__filename,{workerData:i,argv:['independent']}).on('exit',code=>{if(code)process.exitCode=1})
  }else{
    for(const scenario of workerData>=4?['scouts']:['empty','near','full']){
      const result=independent(workerData%4,scenario)
      fs.writeFileSync(path.join(out,'independent-'+scenario+'-'+result.series+'.json'),JSON.stringify(result))
    }
  }
}

if(process.argv[2]==='aim'){
  const result=[]
  card(line,2,2,undefined,[.75,.22,.22,.22])
  for(const id of ['rear','hybrid']){
    const f=fixture(id,48)
    const r=trial(f,0x49ea299+100)
    result.push({id,desire:trace.myDesireM,distance:trace.distanceM,ammo:r.ammoUsed,outcome:r.outcome,ms:r.durationMs})
  }
  for(const id of ['rear','hybrid','g6','laser','missile']){
    for(let i=0;i<9;i++){
      const f=fixture(id,48,(i%3)*1000)
      f.state.fleetRange={shipIds:[...f.roster],desireM:Math.round(result[0].desire)}
      const r=trial(f,(0x49ea299+Math.imul(0x9e3779b1,i+100))>>>0)
      result.push({id,i,desire:trace.myDesireM,distance:trace.distanceM,ammo:r.ammoUsed,outcome:r.outcome,ms:r.durationMs})
    }
  }
  fs.writeFileSync(path.join(out,'aim.json'),JSON.stringify(result))
  console.log(result.slice(0,2))
  for(const id of ['rear','hybrid','g6','laser','missile']){
    const a=result.slice(2).filter(t=>t.id===id)
    console.log(id,a.filter(t=>t.outcome==='victory').length,a.reduce((s,r)=>s+r.ms,0)/9000,a[0].ammo)
  }
}

if(process.argv[2]==='distance'){
  const jobs=[22,40,55,65].map(p=>['uniform'+p,[line,2,2,undefined,Array(4).fill(p/100)],['g6','laser','missile'],[48],9,100])
  // 每波只给快艇中一个高闪避任务位的保守近似，用其中一艘快艇，其余折至普通护卫。
  jobs.push(['swift',[line.map(([n,c,s,w])=>[1,c+n-1,s,w]),2,2,undefined,[.75,.22,.22,.22]],['g6','laser','missile','hybrid'],[48],9,100])
  experiment('distance',jobs,6)
}
