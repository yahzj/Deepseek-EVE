import type { PlayerStationGameRuntime as Runtime } from './gameRuntime'
import type { PlayerStationGame } from './gameTypes'
import { workRemaining } from './adjacency'
import { REVIEW_RESEARCH, isReview, isMastery } from './scienceCatalog'
import { researchCompleted, researchParallelLines, researchProgress, stationResearchCommand, yieldIdleReview } from './research'
import { stationMapComplete } from './discovery'
import { playerStationPower } from './runtime'
import { PLAYER_FACILITIES } from './rules'
import { ATLAS_INTERVALS, type ReviewRotation } from './sciencePlan'

export const ATLAS_COUNT = 20
export const ATLAS_FEE = 30000
export const ATLAS_MS = REVIEW_RESEARCH[0].durationMs
export interface AtlasContract {
  period: number
  observedAt: number
  done: number
  paused: boolean
  waiting?: true
  idle?: true
  rotation?: ReviewRotation
  last?: 'atlas-a' | 'atlas-b'
}

function atlasEligible(g: PlayerStationGame) {
  return g.active && g.station.built && g.development.expanded && !!g.association?.contacted
    && researchCompleted(g.research, 'station-atlas')
}

export function atlasOffer(rt: Runtime) {
  const { g } = rt, last = g.field?.atlas
  if (!atlasEligible(g) || !stationMapComplete(rt.state, rt.ctx)
    || last && (last.done < ATLAS_COUNT || g.station.clockMs <= last.observedAt)) return
  return (last?.period ?? 0) + 1
}

export function validAtlasHours(hours:unknown):hours is 0|ReviewRotation['hours'] {
  return hours===0||ATLAS_INTERVALS.some(value=>value===hours)
}

export function newAtlas(period: number, observedAt: number, hours:0|ReviewRotation['hours']=0): AtlasContract {
  return { period, observedAt, done: 0, paused: false, waiting: true,
    ...(hours ? { rotation:{hours,workedMs:0} } : {}) }
}

function dedicated(g:PlayerStationGame) {
  const s=g.research
  return s.assignment && isReview(s.projectId) || researchParallelLines(s).some(line => isReview(line.projectId)) || s.queue.some(isReview)
}

export function atlasRotation(g:PlayerStationGame) {
  const a=g.field?.atlas
  if(a?.waiting && a.rotation && g.research.assignment && !dedicated(g) && reviewReady(g,'atlas-a'))return a.rotation
}

export function stopAtlasSchedule(a:AtlasContract) {
  delete a.waiting
  delete a.idle
  delete a.rotation
}

type Slot = number | string
function pageId(slot: Slot) {
  return typeof slot === 'number' ? REVIEW_RESEARCH[slot]?.id : REVIEW_RESEARCH.find(p => p.id === slot)?.id
}

export function reviewReady(g: PlayerStationGame, slot: Slot) {
  const a = g.field?.atlas, id = pageId(slot)
  return !!id && !!a && !a.paused && a.done < ATLAS_COUNT && (!a.last || a.last === id)
    && atlasEligible(g)
}

export function atlasPage(g: PlayerStationGame, slot: Slot) {
  const id = pageId(slot)
  if (id) return researchProgress(g.research, id)
}

export function atlasRemaining(g: PlayerStationGame, slot: Slot, factor = 1) {
  const page = atlasPage(g, slot)
  return page && reviewReady(g, slot) ? workRemaining(page, ATLAS_MS, factor) : Infinity
}

type AtlasStart = {block:'power'|'busy'|'person'|'lab'} |
  {block?:undefined;second:boolean;cellIndex:number;personIndex:number}
export function atlasStart(rt:Runtime):AtlasStart {
  const {g}=rt, s=g.research
  const occupied=!!s.assignment || !!s.queue.length || !s.completed &&
    (!!s.program?.goals[s.projectId] || !isMastery(s.projectId) && !!(s.progressMs || s.remainder))
  if(!rt.ready())return {block:'power'}
  if(occupied && (!s.assignment || s.parallel))return {block:'busy'}
  const personIndex = rt.researchHost.researchers().find(i => rt.personFree(i, 'field'))
  if (personIndex === undefined) return {block:occupied?'busy':'person'}
  const power = playerStationPower(g.station, g.station.projects, rt.host)
  const spare = power.supply - power.runningDemand - power.constructionRequested + (rt.host.fieldPower?.() ?? 0)
  const busy = rt.host.workingCells?.() ?? []
  const def = PLAYER_FACILITIES.research
  const second=!!s.assignment
  const lab = g.station.cells.find(c => c.kind === 'research' && rt.researchHost.facilityAvailable(c.cellIndex)
    && (!second || (rt.researchHost.slots?.(c.cellIndex)??1)>=2)
    && power.onlineCells.has(c.cellIndex) && !rt.researchHost.damageHeld?.(c.cellIndex, second?1:0)
    && spare >= def.workPower! - (busy.includes(c.cellIndex) ? 0 : def.power))
  if(!lab)return {block:occupied?'busy':'lab'}
  return {second,cellIndex:lab.cellIndex,personIndex}
}

/** 已签约的星图只调度站内居民，主控舰队的活动不受影响。 */
export function assignWaitingAtlas(rt: Runtime) {
  const { g } = rt, a = g.field?.atlas, s = g.research
  if(a?.idle) {
    if(!s.assignment)return stopAtlasSchedule(a)
    if(s.projectId==='atlas-a' && !s.queue.length)return
    yieldIdleReview(s)
    delete a.idle
    a.waiting=true
  }
  if (!a?.waiting) return
  if (dedicated(g)) {
    stopAtlasSchedule(a)
    return
  }
  if (s.assignment || !reviewReady(g,'atlas-a')) return
  const start=atlasStart(rt)
  if (!start.block && stationResearchCommand(s,rt.researchHost,{kind:'assign',projectId:'atlas-a',
    cellIndex:start.cellIndex,personIndex:start.personIndex}).ok){
    delete a.waiting
    a.idle=true
  }
}

export function reviewComplete(rt: Runtime, slot: Slot) {
  const { g } = rt, id = pageId(slot), page = atlasPage(g, slot)
  if (!id || !page || !reviewReady(g, id) || page.progressMs !== ATLAS_MS || page.completed) return false
  const a = g.field!.atlas!
  const balance = rt.state.wallet.isk + ATLAS_FEE
  if (!Number.isFinite(balance) || balance > Number.MAX_SAFE_INTEGER) throw new Error('Station atlas balance overflow')
  rt.state.wallet.isk = balance
  page.progressMs = 0
  delete page.remainder
  a.done++
  if(a.rotation)a.rotation.workedMs=0
  if(a.done===ATLAS_COUNT)stopAtlasSchedule(a)
  if (a.done === ATLAS_COUNT - 1) {
    const other = id === 'atlas-a' ? 'atlas-b' : 'atlas-a'
    const busy = g.research.assignment && g.research.projectId === other || researchParallelLines(g.research).some(line => line.projectId === other)
    a.last = busy ? other : id
    if (!busy) {
      const rest = researchProgress(g.research, other)
      page.progressMs = rest.progressMs
      if (rest.remainder) page.remainder = rest.remainder
      rest.progressMs = 0
      delete rest.remainder
    }
  } else delete a.last
  if (a.done >= ATLAS_COUNT - 1) {
    g.research.queue = g.research.queue.filter(key => !isReview(key) || key === a.last)
    const goals = g.research.program?.goals
    if (goals) for (const p of REVIEW_RESEARCH) if (p.id !== a.last) delete goals[p.id]
  }
  return true
}
