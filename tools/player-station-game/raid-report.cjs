// 读取 raid-calibration.cjs 各批次输出。离线查看器不联网。
'use strict'
const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict')
const out=path.resolve(__dirname,'../_ui-artifacts/raid-calibration-20261224')
const read=f=>fs.readFileSync(path.join(out,f),'utf8')
const save=(f,s)=>fs.writeFileSync(path.join(out,f),s)
const cards={
 follow:['矿带尾随',380],relay:['航道接力',760],survey:['远距测绘',1140],test:['火力试探',1900],
 mine:['矿带驱逐',3480],freight:['狙击货船',5800],rescue:['拦截接人船',6960],shuttle:['围堵班船',9280],
 jam:['干扰警戒',11400],abduct:['码头抢人',14000],factory:['破坏工场',20000],ambush:['伏击返航队',24000],
 trick:['佯攻换向',30000],blockA:['双线封锁 · 矿线',18000],blockB:['双线封锁 · 商路',22000],
 land:['登陆突袭',48000],retort:['据点反扑',64000],line:['攻城 · 54 艘基准群',32000],gate:['决战 · 常规',128000],hard:['决战 · 缺少截援',128000],shields:['54 艘 · 护盾七成',32000],plates:['54 艘 · 装甲七成',32000],retortCheck:['复核 · 据点反扑',64000],gateCheck:['复核 · 常规决战',128000]}
const fleets={laser:['六激光',120],missile:['六导弹',120],mako:['单驱逐',15],escort:['双驱逐',30],g1:['单炮巡',20],g2:['双炮巡',40],g3:['三炮巡',60],g4:['四炮巡',80],guns:['五炮巡',100],
 logistics:['四炮一勤',98],ewar:['四炮一电',92],mixed:['三炮勤电',90],drones:['两炮航勤电',94],g6:['六炮巡',120],logistics6:['五炮一勤',118],ewar6:['五炮一电',112],
 mixed6:['四炮勤电',110],drones6:['三炮航勤电',114],heavy:['四战列',120],flag:['邓氏鱼＋四炮',125]}
const stages={'-1':'最低编制','0':'刚考核','24':'成长 24','48':'成长 48','72':'普通满练','99':'卓越满练'}
const data=[],flat=[],defs={}
const order=(obj,key)=>Object.keys(obj).indexOf(key)
for(const mode of ['early','late','more','arms','layers','hold']){
 const config=JSON.parse(read(mode+'.json'))
 Object.assign(defs,config.defs)
 for(let j=0;j<config.workers;j++){
  for(const line of read(mode+'-'+j+'.jsonl').trim().split('\n').filter(Boolean)){
   const {label,id:i,type:t,rows:r}=JSON.parse(line)
   const l=mode==='hold'?label+'Check':label
   if(mode==='hold')defs[l]=config.defs[label]
   const [waves,x]=defs[l],total=waves.flat().reduce((s,n)=>s+n,0)
   assert(waves.every(w=>w.reduce((s,n)=>s+n,0)<=12))
   assert(fleets[i]&&cards[l]&&stages[t])
   for(const a of r){
    const [seed,w,d,sec,c,ammo,kit,scout,assault,kills,wave]=a
    assert.equal(c,ammo*(i==='laser'?9:i==='missile'?8:7)+kit*23100+scout*900+assault*2200)
    if(w)assert.equal(kills,total)
    assert(wave<waves.length)
    flat.push([mode,l,i,t,...a,w*cards[l][1]-c])
   }
   const prev=data.find(m=>m.l===l&&m.i===i&&m.t===t)
   if(prev)prev.r.push(...r)
   else data.push({l,i,t,total,x,r})
  }
 }
}
data.sort((a,b)=>order(cards,a.l)-order(cards,b.l)||order(fleets,a.i)-order(fleets,b.i)||a.t-b.t)
for(const m of data)assert.equal(new Set(m.r.map(a=>a[0])).size,m.r.length)
const routes=[]
for(let k=0;k<8;k++)for(let n=0;n<4;n++){
 const {name,series,ids,type,logs,stock,reserve}=JSON.parse(read('route-'+n+'-'+k+'.json'))
 const sum=key=>logs.reduce((s,x)=>s+x[key],0),earn=logs.reduce((s,x)=>s+x.win*(x.round===12?128000:32000),0)
 const end=logs.find(x=>x.round===12)
 for(const [index,id] of Object.keys(stock).entries())assert.equal(reserve[id]-stock[id],sum(['ammo','kit','scout','assault'][index]))
 const lanes=[0,1,2].map(i=>logs.filter(x=>x.lane===i&&x.round>=0&&x.round<12&&x.win).length)
 const seized=name==='截断增援'&&logs[0].win?352000:0
 routes.push({name,series,ids,type,lanes,n:logs.length,k:sum('kills'),d:sum('dead'),ammo:sum('ammo'),kit:sum('kit'),cost:sum('cost'),earn,seized,final:end?.win??-1,logs})
}
const csv=(name,h,rows)=>save(name,'\uFEFF'+[h,...rows.map(r=>r.join(','))].join('\r\n')+'\r\n')
csv('battles.csv','batch,action,fleet,growthCode,seed,win,disabled,second,usedValue,ammo,kit,scout,assault,kills,lastWaveIndex,proposalNet',flat)
csv('routes.csv','route,series,lane,round,seed,scale,win,disabled,second,usedValue,ammo,kit,scout,assault,kills,lastWaveIndex',routes.flatMap(r=>r.logs.map(x=>[r.name,r.series,x.lane,x.round,x.seed,x.x,x.win,x.dead,x.seconds,x.cost,x.ammo,x.kit,x.scout,x.assault,x.kills,x.wave])))
assert.equal(flat.length,4158)
assert.equal(routes.reduce((s,r)=>s+r.n,0),958)
assert(routes.filter(r=>r.name==='熟练六舰').every(r=>r.n===37&&r.k===2040&&!r.d))
assert(routes.filter(r=>r.name==='截断增援').every(r=>r.k===1428&&r.earn+r.seized===1280000))
assert(routes.filter(r=>r.name==='收缩近防').every(r=>r.k===744&&r.earn===512000))
const report={cards,stages,fleets,defs,data,routes}
save('report.json',JSON.stringify(report))
console.log('battles',flat.length,'groups',data.length,'campaigns',routes.length,'stanzas',routes.reduce((s,r)=>s+r.n,0))
const template=fs.readFileSync(path.join(__dirname,'raid-view.html'),'utf8')
save('海盗战役实测.html',template.replace('/*INLINE_DATA*/null',()=>JSON.stringify(report)))
