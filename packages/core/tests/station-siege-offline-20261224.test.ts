import { describe, expect, it } from 'vitest'
import { buildSimContext } from '../../data/src'
import { gameFixture } from '../../../tools/player-station-game/fixture'
import { stationBackupName, stationBackupStamp } from '../../../apps/desktop/src/shared/stationBackup'
import { PlayerStationGameRuntime as Runtime } from '../src/playerStation/gameRuntime'
import { ALL_STATION_RESEARCH } from '../src/playerStation/research'
import { jointReady } from '../src/playerStation/pirateDirectorIntel'
import { siegeView } from '../src/playerStation/siegeHost'
import { simulateOffline } from '../src/simulation'
import { addShipToFleet } from '../src/fleetBook'
import { ensureMarket } from '../src/market/initialize'
import { loadSaveFile, serializeSaveFile } from '../src/save'

const live = { ...buildSimContext(), stationPreview: true }, hour = 3_600_000
const ctx = { ...live, stationSiegeSimulation: true }
const reload = (rt:Runtime) => new Runtime(loadSaveFile(serializeSaveFile(rt.state)).state,ctx)

// 仅在开始前准备站级、人员和存货。之后走真实的货运侦察、巡逻封锁、联合回报和攻城调度。
function counterattack(context = live) {
  const seed=gameFixture('crew')
  if(!('minerId' in seed)||!seed.minerId)throw new Error('Missing miner')
  const {state,minerId}=seed, g=state.playerStation!
  g.development.expanded=g.development.outer=true
  for(const project of ALL_STATION_RESEARCH){
    const completed={progressMs:project.durationMs,completed:true}
    if(project.id===g.research.projectId)Object.assign(g.research,completed)
    else g.research.archives[project.id]=completed
  }
  g.history.refiningPeak=1
  for(const cell of g.station.cells)if(cell.kind==='warning')cell.enabled=false
  for(let i=9;i<13;i++)g.station.cells.push({kind:'life-support',cellIndex:i,enabled:true})
  for(const c of g.station.cells){
    if(c.kind==='power')g.development.levels[c.cellIndex]=3
    if(c.kind==='life-support')g.development.levels[c.cellIndex]=4
  }
  for(const p of g.population.people.slice(0,80))Object.assign(p,{status:'resident',receiveMs:120000})
  g.training.qualifications.fill('engineer', 0, 80)
  for(const id of ctx.items.keys())if(/^(min|part)-/.test(id))state.warehouse.items[id]=100000
  Object.assign(state.warehouse.items,{'ammo-kinetic-l':50000,'repairkit-civ':100})
  const rt=new Runtime(state,context)
  const patrol={kind:'start',missionKind:'patrol',sourceId:'ano-pirate-post',teamIds:[g.crew.teams[0].id]}
  expect(rt.command('mining',{kind:'assign',shipId:minerId,personIndex:6,beltId:rt.belts()[0].id}).ok).toBe(true)
  expect(rt.command('security',patrol).ok).toBe(true)
  const d=g.frontier.director
  for(let i=0;i<180&&!jointReady(d);i++)rt.advance(300000)
  expect(jointReady(d)).toBe(true)
  expect(rt.command('mining',{kind:'stop',shipId:minerId}).ok).toBe(true)
  rt.advance(900000)
  expect(rt.command('security',{...patrol,interdict:true}).ok).toBe(true)
  return rt
}

function exposure() {
  const rt=counterattack(ctx), g=rt.g
  for(let i=0;i<1000&&g.siege.war.phase==='idle';i++)rt.advance(rt.nextEventMs())
  expect(g.siege.war.phase).toBe('warning')
  expect(g.siege.war.nextAt-g.security.clockMs).toBe(hour/2)
  rt.advance(hour/2-60000)
  expect(rt.command('manufacturing',{kind:'assign',personIndex:5,cellIndex:5,blueprintId:'bp-part-circuit',batches:99}).ok).toBe(true)
  return reload(rt)
}

describe('攻城、封港与离线结算',()=>{
  it('实档规则保留 36 艘联合反扑，回报后和长离线均不动员攻城',()=>{
    const rt=counterattack(), {g,state}=rt
    for(let i=0;i<1000&&!g.siege.war.jointId;i++)rt.advance(rt.nextEventMs())
    expect(g.siege.war.jointId).toBeGreaterThan(0)
    expect(g.frontier.reports.filter(r=>r.action===15).map(r=>r.ships).reverse()).toEqual([8,8,10,10])
    expect(g.siege.war).toMatchObject({phase:'idle',sequence:0})
    simulateOffline(state,state.savedAtWallMs,state.savedAtWallMs+168*hour,live)
    expect(loadSaveFile(serializeSaveFile(state)).state.playerStation!.siege.war).toMatchObject({phase:'idle',sequence:0})
  })

  it('旧预警读档取消，保留截援设置，跨过原开战时间不产生战损、军需或封港',()=>{
    const old=exposure()
    expect(old.command('siege',{kind:'war-strike',enabled:true}).ok).toBe(true)
    const state=loadSaveFile(serializeSaveFile(old.state)).state
    const rt=new Runtime(state,live), z=rt.g.siege
    const spoils=structuredClone(z.spoils)
    rt.advance(0)
    expect(z.war).toMatchObject({phase:'idle',sequence:0,nextAt:0,strike:true})
    simulateOffline(state,state.savedAtWallMs,state.savedAtWallMs+168*hour,live)
    const saved=loadSaveFile(serializeSaveFile(state)).state.playerStation!.siege
    expect(saved).toMatchObject({critical:false,closed:false,incidents:0,engaged:0,spent:{},spoils,war:{phase:'idle',sequence:0}})
    expect(saved.war.outcome).toBeUndefined()
  })

  it.each([[0,0,8],[5,0,16],[0,5,24],[5,5,32],[5,5,64]])('离线七天，技能 %i / %i，实际 %i 小时，分段读档仍只结算一次',(ops,dispatch,hours)=>{
    const rt=exposure(), {state:s,g}=rt, start=g.security.clockMs
    s.skills.trained['offline-ops']=ops
    s.skills.trained['unattended-dispatch']=dispatch
    if(hours===64)s.ironman={on:true,seq:1}
    const other=reload(rt)
    simulateOffline(s,s.savedAtWallMs,s.savedAtWallMs+168*hour,ctx)
    expect(g.security.clockMs-start).toBe(hours*hour)
    expect(g.siege).toMatchObject({closed:true,incidents:1,engaged:0,spent:{},incident:{kind:'siege',captives:1,damage:1}})
    expect(g.siege.rescue.batch?.workers.map(w=>w.id)).toEqual([5])
    expect(g.development.damaged).toEqual([5])
    expect(s.warehouse.items['repairkit-civ']).toBe(100)
    other.advance(59999)
    expect(other.g.siege.closed).toBe(false)
    const back=reload(other)
    back.advance(1)
    expect(back.g.siege.closed).toBe(true)
    const rest=reload(back)
    rest.advance(hours*hour-60000)
    expect(reload(rt).g.siege).toEqual(rest.g.siege)
    expect(rest.g.manufacturing).toEqual(g.manufacturing)
    expect(rest.g.population).toEqual(g.population)
    rest.advance(72*hour)
    expect(rest.g.siege.incidents).toBe(1)
  },30000)
  it('同一队不可登记两次。失守时修理预授权只用一份，工会救援不重复扣款，威胁仍在须手动复航',()=>{
    let rt=exposure()
    const ids=rt.g.crew.teams.map(t=>t.id)
    expect(rt.command('siege',{kind:'orders',orders:{...rt.g.siege.orders,trade:ids,rescue:ids}}).ok).toBe(false)
    expect(rt.command('siege',{kind:'damage-authorize'}).ok).toBe(true)
    rt.advance(60000)
    const batch=rt.g.siege.rescue.batch!
    const rescue={kind:'rescue-guild',takenAt:batch.takenAt,count:batch.workers.length}
    expect(rt.command('siege',rescue).ok).toBe(true)
    rt=reload(rt)
    expect(rt.command('siege',rescue).ok).toBe(false)
    expect(rt.command('siege',{kind:'reopen'}).ok).toBe(false)
    rt.advance(hour)
    expect(rt.g.development.damaged).toEqual([])
    expect(rt.state.warehouse.items['repairkit-civ']).toBe(91)
    expect(rt.g.siege.rescue.batch).toBeUndefined()
    expect(siegeView(rt).blocking).toBe('guard')
    expect(rt.command('security',{kind:'guard',teamIds:ids}).ok).toBe(true)
    expect(rt.g.siege.closed).toBe(true)
    expect(rt.command('siege',{kind:'reopen'}).ok).toBe(true)
    rt=reload(rt)
    rt.advance(hour)
    expect(rt.g.siege.closed).toBe(false)
    expect(rt.g.siege.incidents).toBe(1)
  },30000)
  it('装货后封港，货物随船返仓。读档不重复卸货，订单不虚记成交',()=>{
    const rt=exposure(), s=rt.state, shipId=addShipToFleet(s,'whale-king')
    ensureMarket(s,ctx)
    const itemId='part-frame',before=s.warehouse.items[itemId]
    s.market.npcBuy[itemId]=[{qty:20,price:155,expiresAtGameMs:s.gameMs+hour}]
    const sale={kind:'start',order:'surplus',shipId,itemId,quantity:10,price:100,budget:3000,trips:1,reserve:0,risk:'open'}
    expect(rt.command('trade',sale)).toEqual({ok:true})
    expect(s.warehouse.items[itemId]).toBe(before-10)
    rt.advance(60000)
    expect(rt.g.siege.closed).toBe(true)
    expect(rt.g.trade?.leg?.phase).toBe('returning')
    const back=reload(rt)
    expect(back.g.shipLocks[shipId]).toBe('trade')
    back.advance(60000)
    expect(back.g.shipLocks[shipId]).toBeUndefined()
    expect(back.g.trade).toMatchObject({runs:0,filled:0,status:'waiting',reason:'risk'})
    expect(back.command('trade',{kind:'resume'}).ok).toBe(false)
    const last=reload(back)
    last.advance(24*hour)
    expect(last.state.warehouse.items[itemId]).toBe(before)
    expect(last.g.siege.incidents).toBe(1)
  },30000)
  it('旧档升级标记只出现一次，拒绝无主外派、超支与伪造封港',()=>{
    const {state}=gameFixture('ready')
    const file=JSON.parse(serializeSaveFile(state))
    delete file.state.playerStation.siege
    const original=JSON.stringify(file)
    expect(stationBackupStamp(original)).toEqual(file.savedAtWallMs)
    expect(stationBackupName(file.savedAtWallMs,0,original)).toContain('save-station-siege-')
    const next=serializeSaveFile(loadSaveFile(original).state)
    expect(stationBackupStamp(next)).toBeUndefined()
    for(const edit of [{closed:true},{assigned:{rescue:'mission'}},{remaining:1e9},{version:2},{war:undefined},{damage:undefined},{spoils:undefined},{rescue:undefined}]){
      const bad=JSON.parse(next)
      Object.assign(bad.state.playerStation.siege,edit)
      expect(()=>loadSaveFile(JSON.stringify(bad))).toThrow()
    }
  })
})
