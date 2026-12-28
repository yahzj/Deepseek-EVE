import { describe, expect, it } from 'vitest'
import { buildSimContext } from '../../data/src/context'
import { createInitialState } from '../src/state'
import { ensureMarket } from '../src/market/initialize'
import { newAssociation } from '../src/playerStation/associationModel'
import { newFrontier } from '../src/playerStation/frontierSave'
import { createPlayerStationGame, cleanPlayerStationGame } from '../src/playerStation/gameSave'
import { PlayerStationGameRuntime as Runtime } from '../src/playerStation/gameRuntime'
import { POPULATION_RECEIVE_MS } from '../src/playerStation/population'
import { ALL_STATION_RESEARCH } from '../src/playerStation/research'

import { researchProgress, scienceTiming, cleanStationResearch } from '../src/playerStation/research'
import { EXPERIMENT_RESEARCH, MASTERY_RESEARCH, SCIENCE_BILLS, groupsNeeded } from '../src/playerStation/scienceCatalog'
import { scienceChanges, scienceSnapshot } from '../src/playerStation/scienceReport'
import { GRADUATION_SKILLS, assisting } from '../src/playerStation/scienceSupport'
import { masteryGain } from '../src/playerStation/masteryRate'
import { estimateScience, supplyWindow } from '../src/playerStation/scienceRuntime'
import { stationBackupStamp, stationBackupName } from '../../../apps/desktop/src/shared/stationBackup'
import { advanceGame } from '../src/engine'
import { stationManufacturingItems } from '../src/playerStation/gameRecipes'
import { trainingLevelProgress } from '../src/skills/training'
const hour = 3600000, kit = 'repairkit-civ', metal = 'min-tritanium', ctx = buildSimContext()
const order = { kind: 'create', industry: 'manufacturing', recipe: 'bp-' + kit }

function fixture(people = 22) {
  const state = createInitialState({ nowWallMs: 0, seed: 20261227 })
  state.exploredGalaxies = [...ctx.galaxies.keys()]
  state.learnedRecipes = [order.recipe]
  ensureMarket(state, ctx)
  const g = state.playerStation = createPlayerStationGame()
  g.discovered = g.active = g.station.built = g.development.expanded = true
  g.station.cells = (['power', 'life-support', 'service', 'manufacturing', 'refinery', 'power','research'] as const)
    .map((kind, cellIndex) => ({ cellIndex, kind, enabled: true }))
  g.development.levels = { 0: 2, 1: 3, 3: 2, 4: 2 }
  g.development.outer = true
  g.development.levels[6]=2
  g.training.qualifications.fill('researcher',0,2)
  for (const p of g.population.people.slice(0, people)) Object.assign(p, { status: 'resident', receiveMs: POPULATION_RECEIVE_MS })
  for (const project of ALL_STATION_RESEARCH) {
    const done = { progressMs: project.durationMs, completed: true }
    if (project.id === g.research.projectId) Object.assign(g.research, done)
    else g.research.archives[project.id] = done
  }
  g.history.refiningPeak = 1
  g.crew.sequence = 1
  g.association = { ...newAssociation(), contacted: true, callsign: '测量船', delivered: 100,
    route: { durationMs: 60000, capacityM3: 160 }, escorted: true, teamIds: ['crew-1'], teamNames: ['一队'],
    maintenance: 5, partner: true, producer: 0 }
  g.security.sources.forEach(s => { s.cleared = true })
  g.frontier = newFrontier([true, true, true])
  state.warehouse.items = { [metal]: 1000000, 'min-pyerite': 1000000, 'min-mexallon': 1000000 }
  for(const bill of Object.values(SCIENCE_BILLS))for(const id in bill)state.warehouse.items[id]=3e6
  return new Runtime(state,ctx)
}
const fire='mastery-fire', mine='mastery-mining', pill='synaptic-accelerant'
function plan(r:Runtime,projects=[fire],level=1,more:Record<string,unknown>={}){
  return r.command('research',{kind:'plan',projects,level,personIndex:0,cellIndex:6,supply:{kind:'stock',reserve:{}},...more})
}
const timings=(r:Runtime)=>scienceTiming(r.g.research,r.researchHost)
function graduate(r:Runtime) {
  for(const id of GRADUATION_SKILLS)r.state.skills.trained[id]=5
}
function authorize(r: Runtime, user:string, left=1, keep=0) {
  expect(r.command('research',{kind:'dose',user,left,keep})).toMatchObject({ok:true})
}
describe('station long research and learning assistance',()=>{
  it('keeps the original projects, charges every experiment exactly once at all five rates',()=>{
    expect(ALL_STATION_RESEARCH).toHaveLength(19)
    expect(EXPERIMENT_RESEARCH).toHaveLength(18)
    expect(MASTERY_RESEARCH).toHaveLength(6)
    for(const p of MASTERY_RESEARCH) {
      expect(groupsNeeded(p.id,0,3000*hour)).toBe(20844)
      expect(groupsNeeded(p.id,1,12*hour)).toBe(11)
    }
    expect([0,6,12,72,300,1200,3000].map(h=>masteryGain(h*hour))).toEqual([0,2.5,5,9,12,14,15.5])
    const r=fixture()
    expect(plan(r)).toMatchObject({ok:true})
    const before=scienceSnapshot(r.g)
    r.advance(15*hour)
    const report=scienceChanges(before,r.g)
    expect(report?.stages).toEqual([[fire,1]])
    expect(report?.spent).toContainEqual({id:'part-lens',amount:360})
    expect(r.g.research.assignment).toBeUndefined()
    expect(plan(r,[fire],2)).toMatchObject({ok:true})
    r.advance(60*hour)
    expect(r.g.research.progressMs).toBe(72*hour)
    expect(r.g.research.program?.spent['part-lens']).toBe((12+120)*30)
  })
  it('does not charge an interrupted group twice across reassignment or restored progress',()=>{
    const r=fixture(), s=r.g.research
    expect(plan(r,[mine])).toMatchObject({ok:true})
    r.advance(1)
    expect(s.program?.spent).toEqual(SCIENCE_BILLS.mining)
    expect(r.command('research',{kind:'pause'})).toMatchObject({ok:true})
    r.advance(hour)
    expect(s.program?.spent).toEqual(SCIENCE_BILLS.mining)
    r.g.research=cleanStationResearch(JSON.parse(JSON.stringify(s)))
    expect(r.command('research',{kind:'release'})).toMatchObject({ok:true})
    expect(plan(r,[mine],1,{personIndex:1})).toMatchObject({ok:true})
    r.advance(1000)
    expect(r.g.research.program?.spent).toEqual(SCIENCE_BILLS.mining)
    expect(cleanPlayerStationGame(JSON.parse(JSON.stringify(r.g)))?.research).toEqual(r.g.research)
  })
  it('combines protected inventory and allocates a final group to one seat only',()=>{
    const r=fixture()
    r.state.warehouse.items['part-circuit']=150
    expect(plan(r,[fire],1,{supply:{kind:'stock',reserve:{'part-circuit':50}}})).toMatchObject({ok:true})
    expect(plan(r,['station-tutor'],1,{second:true,personIndex:1})).toMatchObject({ok:true})
    const before=scienceSnapshot(r.g)
    r.advance(1000)
    expect(r.state.warehouse.items['part-circuit']).toBe(50)
    expect(r.g.research.program?.spent).toEqual(SCIENCE_BILLS.fire)
    expect(scienceChanges(before,r.g)?.first).toEqual({id:'station-tutor',amount:1000})
    r.state.warehouse.items['part-circuit']+=100
    r.advance(1)
    expect(r.g.research.archives['station-tutor']?.progressMs).toBeGreaterThan(0)
    expect(r.state.warehouse.items['part-circuit']).toBe(50)
  })
  it('rotates directions at milestones and releases the chair at the target',()=>{
    const r=fixture(), s=r.g.research
    expect(plan(r,[fire,mine],2)).toMatchObject({ok:true})
    r.advance(12*hour)
    expect(s.projectId).toBe(mine)
    expect(s.queue).toEqual([fire])
    r.advance(140*hour)
    for(const id of [fire,mine] as const)expect(researchProgress(s,id).progressMs).toBe(72*hour)
    expect(s.assignment).toBeUndefined()
    expect(s.program?.goals).toEqual({})
  })
  it('only covers a blocked authorized plan and returns on restock',()=>{
    const r=fixture(), s=r.g.research
    r.state.warehouse.items['part-gyro']=0
    expect(plan(r,['station-tutor'])).toMatchObject({ok:true})
    expect(plan(r,[mine],1,{cover:true})).toMatchObject({ok:true})
    r.advance(1000)
    expect(s.progressMs).toBe(0)
    const ms=researchProgress(s,mine).progressMs
    expect(ms).toBeGreaterThan(0)
    r.command('research',{kind:'pause'})
    r.advance(hour)
    expect(researchProgress(s,mine).progressMs).toBe(ms)
    r.command('research',{kind:'resume'})
    r.state.warehouse.items['part-gyro']=20
    r.advance(2000)
    expect(s.progressMs).toBeGreaterThan(0)
    expect(researchProgress(s,mine).progressMs).toBe(ms)
    expect(s.queue).toEqual([mine])
  })
  it('keeps stock-only legacy saves opt-in with a distinct backup and rejects unauthorized versions',()=>{
    const r=fixture()
    delete r.g.scienceVersion
    const file=JSON.stringify({state:r.state,savedAtWallMs:2156})
    expect(stationBackupStamp(file)).toBe(2156)
    expect(stationBackupName(2156,0,file)).toBe('save-station-science-2156.json')
    const g=cleanPlayerStationGame(JSON.parse(file).state.playerStation)!
    expect(g.scienceVersion).toBe(1)
    expect(g.research.program).toBeUndefined()
    plan(r)
    expect(()=>cleanPlayerStationGame(r.g)).toThrow()
  })
  it('requires the entire formal curriculum and does not award the assistance twice',()=>{
    const r=fixture()
    expect(GRADUATION_SKILLS).toHaveLength(118)
    graduate(r)
    expect(assisting(r.state,ctx)).toBe(true)
    r.state.skills.trained[GRADUATION_SKILLS[6]]=4
    expect(assisting(r.state,ctx)).toBe(false)
    graduate(r)
    plan(r)
    expect(timings(r).seats[0].assisted).toBe(0.25)
    plan(r,[mine],1,{personIndex:1,second:true})
    expect(timings(r).seats.map(row=>row.assisted)).toEqual([0.125,0.125])
    r.state.warehouse.items['part-lens']=0
    expect(timings(r).seats.map(row=>row.assisted)).toEqual([0,0.25])
  })
  it('does not use pills while blocked, doubles each contribution separately and respects inventory',()=>{
    const r=fixture()
    graduate(r)
    r.state.warehouse.items[pill]=3
    authorize(r,'pilot',2,1)
    authorize(r,'0',2,1)
    plan(r,[fire],3)
    r.state.warehouse.items['part-lens']=0
    advanceGame(r.state,1000,ctx)
    expect(r.state.warehouse.items[pill]).toBe(3)
    r.state.warehouse.items['part-lens']=1e6
    const row=timings(r).seats[0]
    expect(row.assisted).toBe(0.5)
    expect(row.boosted).toBe(true)
    advanceGame(r.state,5000,ctx)
    expect(r.state.warehouse.items[pill]).toBe(1)
    expect(r.g.research.progressMs).toBeCloseTo(Math.floor(5000/row.factor),0)
    expect(r.g.research.program?.drugMs[0]).toBe(24*hour-5000)
    expect(r.state.skillBoostUntilMs).toBe(r.state.gameMs+24*hour-5000)
    expect(supplyWindow(r,10000).demand).toEqual({})
    expect(cleanPlayerStationGame(JSON.parse(JSON.stringify(r.g)))?.research).toEqual(r.g.research)
  })
})

describe('station supplies across player and researcher boundaries',()=>{
  it('starts sharing immediately after graduation, including an automatic final dose',()=>{
    function pending(){
      const r=fixture()
      graduate(r)
      const skillId=GRADUATION_SKILLS[0], def=ctx.skills.get(skillId)!
      r.state.skills.trained[skillId]=4
      r.state.skills.progressVersion=1
      const timing=trainingLevelProgress(r.state,def,5,0)
      r.state.skills.queue=[{skillId,targetLevel:5,progressMs:timing.totalWorkMs-10000*timing.workPerMs}]
      r.state.warehouse.items[pill]=3
      r.state.boostAutoRenew=true
      plan(r,[mine])
      return r
    }
    const a=pending(), b=pending()
    advanceGame(a.state,30000,ctx)
    for(let i=0;i<30;i++)advanceGame(b.state,1000,ctx)
    expect(a.state.skills.queue).toHaveLength(0)
    expect(a.state.warehouse.items[pill]).toBe(2)
    expect(a.g.research.progressMs).toBe(b.g.research.progressMs)
    expect(timings(a).seats[0].assisted).toBe(.5)
    expect(a.g.research.program?.used).toBe(0)
  })
  it('retains the issued dose through retraining and cancels unused authorizations',()=>{
    const r=fixture()
    r.state.warehouse.items[pill]=3
    authorize(r,'0',2)
    plan(r)
    r.advance(2000)
    expect(r.command('research',{kind:'release'}).ok).toBe(true)
    expect(r.command('training',{kind:'retrain',course:'engineer',personIndex:0}).ok).toBe(true)
    r.advance(2*hour)
    expect(r.g.training.qualifications[0]).toBe('engineer')
    expect(r.g.research.program?.doses['0']).toBeUndefined()
    expect(r.g.research.program?.drugMs[0]).toBe(22*hour-2000)
    expect(cleanPlayerStationGame(JSON.parse(JSON.stringify(r.g)))?.research).toEqual(r.g.research)
  })
  it('quotes only the boosted hours remaining and never consumes future renewals for a preview',()=>{
    const r=fixture()
    plan(r,[mine],3)
    r.g.research.program!.drugMs[0]=hour
    const used=supplyWindow(r,4*hour)
    expect(used.demand['part-frame']).toBe(Math.ceil(5/r.factor(6,'research'))*80)
    expect(r.g.research.program!.drugMs[0]).toBe(hour)
  })
  it('requires the corresponding technology and blueprints for advanced station production',()=>{
    const r=fixture()
    const ids=['bp-ammo-kinetic-2','bp-drone-scout','bp-ammo-explosive']
    const items=()=>stationManufacturingItems(r.state,ctx).map(p=>p.blueprintId).filter(id=>ids.includes(id)).sort()
    r.state.learnedRecipes=[...ids]
    expect(items()).toEqual([])
    expect(plan(r,['station-mk2']).ok).toBe(true)
    expect([r.g.research.projectId,...r.g.research.queue]).toEqual(['station-ammo','station-drones','station-mk2'])
    r.advance(60*hour)
    expect(items()).toEqual([...ids].sort())
    r.state.learnedRecipes=[]
    expect(items()).toEqual([])
  })
})

describe('station research handoff and forecast',()=>{
  it('forecasts the first shortage across a rate change and a dose expiry',()=>{
    const r=fixture()
    plan(r,[mine],2)
    r.g.research.program!.drugMs[0]=hour
    r.state.warehouse.items['part-frame']=14*80
    const planBill=estimateScience(r,[mine],2,6,{kind:'stock',reserve:{}},10*hour,0)
    expect(planBill.shortage).toBe('part-frame')
    expect(planBill.total['part-frame']).toBe(132*80)
    expect(planBill.support/hour).toBeCloseTo(13*r.factor(6,'research')-1,5)
    r.advance(10*hour)
    expect(r.g.research.program!.spent).toEqual(planBill.stock)
  })
  it('honors a pending chart contract after the requested mastery milestone',()=>{
    const r=fixture()
    r.g.research.archives['station-atlas']={completed:true,progressMs:6*hour}
    plan(r,[fire])
    expect(r.command('field',{kind:'atlas',period:1}).ok).toBe(true)
    r.advance(hour)
    expect(r.g.research.projectId).toBe(fire)
    r.advance(11*hour)
    expect(researchProgress(r.g.research,fire).progressMs).toBe(12*hour)
    expect(r.g.research.projectId).toBe('atlas-a')
    expect(cleanPlayerStationGame(r.g)?.research.projectId).toBe('atlas-a')
  })
})
