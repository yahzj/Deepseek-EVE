// 2026-12-24 自主防卫设计验证。读取 raid-calibration.cjs 新批次。只在内存中试删一条，不改变任何游戏订单。
'use strict'
require('tsx/cjs')
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const root=path.join(__dirname,'../_ui-artifacts/raid-calibration-20261224')
const read=f=>fs.readFileSync(path.join(root,f),'utf8'), json=f=>JSON.parse(read(f))
const save=(f,h,rows)=>fs.writeFileSync(path.join(root,f),'\ufeff'+[h,...rows.map(r=>r.join(','))].join('\r\n')+'\r\n')
const sum=a=>a.reduce((s,v)=>s+v,0),avg=a=>+(sum(a)/a.length).toFixed(2)
const result=[],all=[]
for(const mode of ['dodge','screen','lead','distance']){
  const config=json(mode+'.json')
  for(let w=0;w<config.workers;w++){
    const groups=read(mode+'-'+w+'.jsonl').trim().split('\n').filter(Boolean).map(s=>JSON.parse(s))
    for(const {label,id,rows} of groups){
      const evasion=config.defs[label][4]
      const wins=sum(rows.map(r=>r[1])),intact=rows.filter(r=>r[1]&&!r[2]).length
      result.push([mode,label,id,...evasion,rows.length,wins,intact,...[3,4,5,9].map(j=>avg(rows.map(r=>r[j])))])
      for(const r of rows)all.push([mode,label,id,...r])
    }
  }
}
assert.equal(all.length,1134)
const aim=json('aim.json')
assert.equal(aim.length,47)
for(const id of ['rear','hybrid','g6','laser','missile']){
  const a=aim.slice(2).filter(x=>x.id===id)
  const prices={'ammo-kinetic-l':7,'ammo-plasma-l':9,'ammo-explosive-l':8}
  const costs=a.map(x=>sum(Object.entries(x.ammo).map(([k,n])=>prices[k]*n)))
  assert(costs.every(Number.isFinite))
  result.push(['aim','common',id,.75,.22,.22,.22,a.length,a.filter(x=>x.outcome==='victory').length,'',avg(a.map(x=>x.ms/1000)),avg(costs),avg(a.map(x=>sum(Object.values(x.ammo)))),''])
}
save('evasion.csv','series,target,team,skiff,corvette,sniper,warlord,n,win,intact,seconds,cost,ammo,kills',result.sort())
save('evasion-battles.csv','series,target,team,seed,win,disabled,seconds,cost,ammo,kit,scout,assault,kills,lastWave',all)
const routes=[]
for(const key of ['empty','near','full','scouts']){
  const group=[]
  for(let i=0;i<4;i++){
    const x=json('independent-'+key+'-'+i+'.json'),stock=x.stock['ammo-kinetic-l']
    assert.equal(x.start+(x.init-x.ore)*2.5-x.spent,stock)
    assert(x.ore>=0&&stock>=0)
    const row=[key,i,+x.won,x.kills,x.lost,x.start,x.spent,x.init-x.ore,x.afterBattle,stock,x.kit,x.logs.filter(l=>!l.low).length]
    routes.push(row);group.push(row)
  }
  console.log(key,group.map(r=>r[2]),group[0].map((_,j)=>j>2?avg(group.map(r=>r[j])):'').slice(3))
}
save('autonomy.csv','scenario,run,won,kills,disabled,initialAmmo,ammoUsed,tritaniumUsed,ammoAfterBattle,ammoAfter30min,kits,battles',routes)
const ctx=require('../../packages/data/src/index.ts').buildSimContext()
const {shipDamageEffects,shipDamageHullResistOf,SHIP_DAMAGE_DEFS,cleanShipDamage}=require('../../packages/core/src/shipDamage.ts')
const {plugBlockReasonOf}=require('../../packages/core/src/plugs.ts')
const mg=ctx.modules.get('plug-pirate-damage-management').damageManagement
const ids=SHIP_DAMAGE_DEFS.map(d=>d.id)
let cases=0
function check(a){
  for(const m of [undefined,mg])for(const [index,kind] of a.entries()){
    const b=cleanShipDamage(a)
    assert.equal(b.splice(index,1)[0],kind)
    assert.equal(b.length,a.length-1)
    const before=shipDamageEffects(a,m),after=shipDamageEffects(b,m)
    for(const key of ids)assert(Math.abs(after[key]*(key!==kind?1:m?0.99:0.95)-before[key])<1e-9)
    const diff=shipDamageHullResistOf(a,m)-shipDamageHullResistOf(b,m)
    assert(Math.abs(diff-(!m||a.length>10?0:.03))<1e-9)
    for(const plugs of [[],['plug-cpu-core']]){
      const s={fleet:{x:{damagePlugs:b,plugs}}}
      assert.equal(plugBlockReasonOf(s,'x')?.textId,b.length?'core.shipRecovery.003':plugs.length?'core.plug.007':undefined)
    }
    cases++
  }
}
function enumerate(a){if(a.length)check(a);if(a.length<3)for(const id of ids)enumerate([...a,id])}
enumerate([])
check(Array.from({length:24},(_,i)=>ids[i%6]))
console.log('matches',all.length,'distance',aim.length,'campaign encounters',sum(routes.map(r=>r.at(-1))),'damage previews',cases)
fs.writeFileSync(path.join(root,'damage-preview.json'),JSON.stringify({cases,example:[['shield','shield'],['shield'],[]].map(d=>({d,unmanaged:shipDamageEffects(d).shield,managed:shipDamageEffects(d,mg).shield,resist:shipDamageHullResistOf(d,mg)}))},null,2))
