'use strict'
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const {ctx,ledger,add,make,val} = require('./construction-study.cjs')
const P='../../packages/core/src/',ps=P+'playerStation/'
const {createInitialState}=require(P+'state.ts')
const {offlineCapMsOf}=require(P+'simulation.ts')
const {playerStationBill}=require(ps+'runtime.ts')
const {PLAYER_STATION_BODY_BILL:body}=require(ps+'rules.ts')
const {buyAtMarket}=require(P+'market/trading.ts')
const {advanceMarket}=require(P+'market/advance.ts')
const {marketGoodOf}=require(P+'market/access.ts')
const {CREW_QUALIFICATION_MS}=require(ps+'crew.ts')
const {crewTickMs}=require(ps+'crewCareer.ts')
const {keys,stock}=require('./construction-inputs.json')
const H=3600000
const out=path.resolve(__dirname,process.argv.includes('--operations')?'../_ui-artifacts/station-operations-20261224/economy':'../_ui-artifacts/station-month-20261224')
fs.mkdirSync(out,{recursive:true})
const save=(k,v)=>fs.writeFileSync(path.join(out,k+'.json'),JSON.stringify(v,null,2))
const fix=v=>+v.toFixed(2)
const scale=(bill,p)=>Object.fromEntries(Object.entries(bill).map(([k,v])=>[k,Math.floor(v*p)]))
const fits=(have,need)=>Object.entries(need).every(([k,v])=>(have[k]??0)>=v)
const game=()=>{const state=createInitialState({nowWallMs:0,seed:20261121})
  state.modeChosen=true;state.onboarding.step=99;state.exploredGalaxies=[...ctx.galaxies.keys()]
  return state}
const inventory={}
function quote(e){
  const t=ledger(e,e,0), goods={},stages=[],spares={}
  const host={engineeringLevel:()=>e}
  for(const [i,z] of t.stages.entries()){
    const bill={...z.bill}
    if(i===3||i===5){
      const orig=z.items[0]
      assert.equal(orig.name,'扩建')
      const upgrade=playerStationBill(host,scale(body,i===3?3:10))
      assert.deepEqual(orig.bill,upgrade)
      assert.equal(val(upgrade),(i===3?15:50)*1e7*(100-8*e)/100)
    }
    add(goods,bill)
    const built=make(bill,e,spares)
    stages.push({i,name:z.name,bill,cumulative:{...goods},value:val(bill),total:val(goods),raw:built.raw,line:built.h*(1-e*.05)})
  }
  const big=make(stages[6].cumulative,e)
  assert.equal(stages[6].total,t.stages[6].total)
  assert.equal(stages[7].total,t.stages[7].total)
  const production={}
  for(const id of ['L','M','H']){
    const rates=keys.map((k,i)=>stock[id].at(-1)[i]/stock[id].length)
    const need=keys.map((k,i)=>big.raw[k]/rates[i])
    production[id]={h:Math.max(...need),limit:keys[need.indexOf(Math.max(...need))]}
  }
  return {e,stages,production,line:big.h*(1-e*.05),raw:big.raw}
}
const sets=[0,2,3,4,5].map(quote)
function shopping(e,step,share=1,seed=20261121){
  const sample=sets.find(x=>x.e===e)
  const state=game(),buy={},paidByGood={},reached={},stocks={}
  state.rng=createInitialState({nowWallMs:0,seed}).rng
  const max=2000000000
  state.wallet.isk=max
  const first=sample.stages[1].cumulative
  const opening=scale(first,0.25)
  const requirements=sample.stages.map(k=>scale(add({...k.cumulative},opening,-1),share))
  const total=requirements[6]
  for(let hour=0;hour<=1600;hour+=step){
    if(hour){state.gameMs+=step*H;advanceMarket(state,step*H,ctx)}
    let act=false
    for(const [id,n] of Object.entries(total)){
      const request=n-(buy[id]??0)
      if(!request)continue
      const result=buyAtMarket(state,ctx,marketGoodOf(ctx,'item',id).key,request)
      assert(!result.blocked||result.blocked==='no-stock',id+' '+result.blocked)
      if(result.bought){
        buy[id]=(buy[id]??0)+result.bought
        paidByGood[id]=(paidByGood[id]??0)+result.total
        act=true
      }
    }
    if(act&&[0,24,48,72,168,336,504,720].includes(hour))stocks[hour]={spent:max-state.wallet.isk,buy:{...buy}}
    for(const i of [1,3,4,5,6])if(reached[i]===undefined&&fits(buy,requirements[i]))reached[i]=hour
    if(reached[6]!==undefined){
      assert.equal(Object.values(paidByGood).reduce((a,n)=>a+n,0),max-state.wallet.isk)
      return {e,step,share,seed,hour,reached,paid:max-state.wallet.isk,paidByGood,stocks,opening:val(opening),ordered:val(total)}
    }
  }
  throw Error(JSON.stringify({e,step,share,buy,total}))
}
if(process.argv.includes('--market')){
  save('quotes',sets)
  for(const x of sets)console.log(x.e,x.stages.map(y=>fix(y.total/10000)),fix(x.line),x.production)
  const tests=[]
  for(const args of [[3,1],[3,8],[3,12],[3,8,0.5],[4,8],[5,4]]){
    const t=shopping(...args)
    console.log(args,t.hour,t.reached,t.paid)
    tests.push(t);save('market',tests)
  }
}

const {placeBuyOrder}=require(P+'market/orders.ts')
const {ensureMarket}=require(P+'market/initialize.ts')
function route({name,e,wallet,earning,buyShare,interval=12,ops=3,industry='M',capPrice=1.6,mine=.6,early=false}){
  const state=game(),{stages}=sets.find(x=>x.e===e)
  state.skills.trained['offline-ops']=ops
  const cap=offlineCapMsOf(state)/H
  const step=Math.min(interval,cap)
  const start=state.wallet.isk=wallet*0.8
  const opening=scale(stages[1].cumulative,.25)
  const ledgers=stages.slice(0,7).map(z=>{
    const net=add({...z.cumulative},opening,-1)
    const startKit=early?add({...stages[Math.min(2,z.i)].cumulative},opening,-1):{}
    const order=add(scale(add({...net},startKit,-1),buyShare),startKit)
    const rest=add({...net},order,-1)
    const jobs=make(rest,e)
    const series=stock[industry]
    const ore=keys.map((k,i)=>(jobs.raw[k]??0)*series.length/series.at(-1)[i])
    return {order,raw:jobs.raw,ore:Math.max(...ore),line:jobs.h*(1-.05*e)}
  })
  ensureMarket(state,ctx)
  const placed={},done={},trace=[], limits={}
  for(const id of Object.keys(ledgers.at(-1).order))limits[id]=Math.ceil(ctx.items.get(id).baseSellPriceIsk*capPrice)
  let count=0
  for(let t=0;t<2200;t+=step){
    if(t){state.gameMs+=step*H;advanceMarket(state,step*H,ctx);state.wallet.isk+=step*earning}
    for(const target of early?[ledgers.at(-1)]:ledgers){
      for(const [id,n] of Object.entries(target.order)){
        const qty=n-(placed[id]??0)
        if(qty<=0||state.wallet.isk<limits[id])continue
        const key=marketGoodOf(ctx,'item',id).key
        const amount=Math.min(qty,Math.floor(state.wallet.isk/limits[id]))
        if(early && amount<qty && amount*limits[id]<5000000)continue
        const entry=placeBuyOrder(state,ctx,key,limits[id],amount)
        assert(entry,id)
        count++
        placed[id]=(placed[id]??0)+amount
      }
    }
    for(const [i,z] of ledgers.entries()){
      if(done[i]===undefined&&fits(state.warehouse.items,z.order))done[i]=t
    }
    const escrow=state.orders.reduce((n,o)=>n+(o.escrowIsk??0),0)
    const paid=start+earning*t-state.wallet.isk-escrow
    if(t%120===0||done[6]!==undefined)trace.push({t,paid,escrow,remaining:state.orders.length})
    if(done[6]===undefined)continue
    const hours=[],availability=[]
    const visit=h=>Math.ceil(h/step)*step
    for(const [i,z] of ledgers.entries()){
      const hoursOre=z.ore/mine
      const lineStart=hours[2]??Infinity
      const hoursLine=Math.min(z.line/.25,lineStart+Math.max(0,z.line-lineStart*.25)/.7)
      const source=visit(Math.max(done[i],hoursOre,hoursLine))
      availability.push(source)
      const sites=[6,3*step+.3,2*step+10.5,4,3*step+24,6,3*step+12]
      const ready=visit(Math.max(source,hours.at(-1)??0)+sites[i])
      hours.push(ready)
    }
    assert.equal(escrow,0)
    return {name,e,wallet,start,earning,buyShare,interval,cap,step,industry,mine,capPrice,early,opening:val(opening),limits,count,done,paid,trace,
      estimates:ledgers.map(({ore,line})=>[fix(ore),fix(line)]),availability,days:hours.map(t=>fix(t*interval/step/24))}
  }
  throw Error(JSON.stringify({name,done,trace:trace.slice(-3),pending:state.orders.slice(0,3)}))
}
if(process.argv.includes('--orders')){
  const routes=[]
  for(const row of [
    ['标准混合',3,3,18,.4,12,3,'M'],
    ['标准全买',3,3,90,1,12,3,'M'],
    ['高储备全买',5,5,170,1,8,3,'H'],
    ['高储备混合',5,5,34,.60,8,3,'H'],
    ['低储备混合',3,2,18,.30,12,0,'M'],
  ]){
    const [name,e,budget,income,buyShare,interval,ops,industry]=row
    const item=route({name,e,wallet:budget*1e8,earning:income*1e4,buyShare,interval,ops,industry})
    console.log(name,item.paid,item.count,item.done,item.availability,item.days)
    routes.push(item);save('orders',routes)
  }
}

if(process.argv.includes('--mixed')){
  const routes=[]
  for(const [e,budget,buyShare,industry,interval,ops] of [
    [3,3,.15,'M',12,3],[4,5,.35,'M',12,3],[5,5,.4,'H',8,3],[3,2,.07,'M',12,0],[3,3,.15,'M',8,3],
  ]){
    const item=route({name:'先买起步包',e,wallet:budget*1e8,earning:0,buyShare,interval,ops,industry,early:true})
    console.log(e,budget,item.paid,item.count,item.done,item.availability,item.days)
    routes.push(item);save('mixed',routes)
  }
}

const current=Array.from({length:6},(_,i)=>crewTickMs(i*12)/60000)
const curves={
  现行:current,
  甲:[10,30,120,240,360,480],
  旧版:Array(6).fill(10),
  丙:[10,30,180,360,420,480],
}
const seatCost=(curve,target)=>CREW_QUALIFICATION_MS/60000+curve.reduce((t,d,i)=>t+Math.max(0,Math.min(12,target-i*12))*d,0)
function queue({curve='现行',second=9,four=19,start=4,field=0.15,busy=.75,player=12,perDay=24,guard=18,elite=0}={}){
  const blocks=curves[curve]
  const teams=Array.from({length:guard+player},(_,i)=>({
    arrive:i>=guard?11:i<2?start:i<6?6:i<12?9:12,
    target:i>=guard?24:i<elite?72:48,player:i>=guard,first:i<6,i,growth:0,effort:0,
    work:CREW_QUALIFICATION_MS/60000,at:{}
  }))
  const times={}
  const minutes=perDay*60
  function priority(t){
    if(t.growth>=t.target)return 99
    if(t.growth>=48)return 6
    if(t.growth<12)return 0
    if(t.growth<24)return t.player?2:1
    return t.first?3:4
  }
  let seatsUsed=0,minutesOpen=0
  for(let n=start*minutes;n<=150*minutes;n++){
    const day=n/minutes
    const seats=day<second?1:day<four?2:4
    const ready=teams.filter(t=>day>=t.arrive&&t.growth<t.target)
    if(!ready.length&&teams.every(t=>t.growth>=t.target))break
    ready.sort((a,b)=>priority(a)-priority(b)||Math.floor(a.growth/4)-Math.floor(b.growth/4)||a.i-b.i)
    minutesOpen+=seats
    seatsUsed+=Math.min(seats,ready.length)
    for(const team of ready.slice(0,seats)){
      team.effort+=busy
      if(team.effort+1e-8<team.work)continue
      team.effort-=team.work
      if(!team.qualified)team.qualified=true
      else {
        team.growth++
        if([4,12,24,36,48,60,72].includes(team.growth))team.at[team.growth]=(n+1)/minutes
      }
      team.work=blocks[Math.floor(team.growth/12)]*(team.growth>=12?1-field:1)
    }
  }
  for(const [name,group,k] of [
    ['first12',teams.slice(0,1),12],['six24',teams.slice(0,6),24],['six48',teams.slice(0,6),48],
    ['guards24',teams.slice(0,guard),24],['player24',teams.slice(guard),24],['guards48',teams.slice(0,guard),48],
    ['elite72',teams.slice(0,elite),72]
  ])if(group.length){
    const day=Math.max(...group.map(t=>t.at[k]))
    assert(Number.isFinite(day),name)
    times[name]=fix(day)
  }
  return {curve,second,four,start,field,busy,player,guard,elite,perDay,times,load:seatsUsed/minutesOpen}
}
if(process.argv.includes('--crew')){
  const list=[]
  for(const curve of Object.keys(curves)){
    const costs=[4,12,24,36,48,60,72].map(g=>fix(seatCost(curves[curve],g)/60))
    console.log(curve,costs)
    for(const option of [{},{field:0},{field:.35},{four:12},{four:25},{busy:.9,four:12,field:.35},{busy:.6},{perDay:16},{player:0},{guard:6,player:0},{elite:6},{second:6,four:7,busy:1,field:0},
      {start:5,second:9,four:17},{start:5,second:9,four:17,guard:6,elite:6},
      {start:5,second:9,four:17,guard:6,player:0},{start:5,second:9,four:17,elite:6},
      {start:5,second:9,four:17,player:0},{start:5,second:9,four:17,field:0},{start:5,second:9,four:17,field:.35},
      {start:5,second:8,four:12},{start:5,second:12,four:26,perDay:16},{second:6,four:7,busy:.9,field:.35}
    ]){
      const x=queue({curve,...option})
      list.push(x)
      if(!Object.keys(option).length) console.log(x.times)
    }
  }
  save('crew',{curves,list})
}
