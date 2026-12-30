import type { PlayerStationGame } from './gameTypes'
import type { PlayerStationGameRuntime } from './gameRuntime'
import type { ScienceOfflineStats } from './scienceOffline'
import { researchSupplyView } from './researchSupplyView'
import { ALL_STATION_RESEARCH, researchCompleted, researchProgress } from './research'
import { EXPERIMENT_RESEARCH, MASTERY_RESEARCH, type ScienceBill } from './scienceCatalog'
import { masteryStage } from './masteryRate'

export function scienceSnapshot(game?:PlayerStationGame) {
  const s=game?.research
  const stages:Record<string,number>={}
  if(s)for(const {id} of MASTERY_RESEARCH)stages[id]=masteryStage(researchProgress(s,id).progressMs)
  return {
    unlocked:s?[...ALL_STATION_RESEARCH,...EXPERIMENT_RESEARCH].filter(p=>researchCompleted(s,p.id)).map(p=>p.id):[],
    batches:s?.program?.batches??0, stages, spent:{...s?.program?.spent}, waits:{...s?.program?.waits}, used:s?.program?.used??0,
  }
}

function increase(after:ScienceBill,before:ScienceBill) {
  return Object.entries(after).flatMap(([id,total])=>{
    const amount=total-(before[id]??0)
    return amount>0?[{id,amount}]:[]
  })
}

export function scienceChanges(before:ReturnType<typeof scienceSnapshot>,game:PlayerStationGame,
  stats?: ScienceOfflineStats, runtime?: PlayerStationGameRuntime) {
  const after=scienceSnapshot(game)
  const unlocked=after.unlocked.filter(id=>!before.unlocked.includes(id))
  const stages=Object.entries(after.stages).filter(([id,stage])=>stage>(before.stages[id]??0))
  const spent=increase(after.spent,before.spent)
  const waits=increase(after.waits,before.waits)
  const idle=stats && waits.map(({id,amount})=>({id,amount:amount-(stats.covered[id]??0)})).filter(row=>row.amount>0)
  const alternate=stats && increase(stats.alternate,{})
  const supply=runtime && (game.research.assignment || game.research.parallel || game.research.parallels?.length) ? researchSupplyView(runtime) : undefined
  const gap=supply?.studies.some(row=>row.missing) ? supply : undefined
  const doses=Math.max(0,after.used-before.used)
  const batches=Math.max(0,after.batches-before.batches)
  if(unlocked.length||stages.length||spent.length||waits.length||doses||batches||alternate?.length||gap) {
    return {unlocked,stages,spent,first:waits[0],waits,idle,alternate,gap,doses,batches}
  }
}
