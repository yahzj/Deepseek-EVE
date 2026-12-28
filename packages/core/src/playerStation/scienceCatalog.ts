import { HOUR, MASTERY_HOURS, MASTERY_KEYS, MASTERY_GROUPS, masteryStage, masteryId, type MasteryKey } from './masteryRate'

const routes = [
  ['engineering','station-grid','refine','station-battery','station-rescue-power','station-transfer'],
  ['engineering','station-berth','cargo','station-kit','station-double-berth','station-twin-yard'],
  ['industry','station-supplies','make','station-ammo','station-drones','station-mk2'],
  ['industry','station-dispatch','salvage','station-atlas','station-calibrate','station-link'],
  ['defense','station-simulation','fire','station-tutor','station-replay','station-spar'],
  ['defense','station-routing','fire','station-fallback','station-relief','station-waves'],
] as const

export const EXPERIMENT_RESEARCH = routes.flatMap(([category, prior, material, first, second, third]) =>
  [first, second, third].map((id, index) => ({
    category, id, material, durationMs: [6,18,36][index]*HOUR, requirements: [
      [prior, first, second][index] as string,
      ...(id === 'station-twin-yard' ? ['station-shipyard'] : id === 'station-waves' ? ['station-joint'] : []),
    ],
  })))
const unlock = ['station-joint','station-manufacturing','station-routing','station-berth','station-supplies','station-equipment']
export const MASTERY_RESEARCH = MASTERY_KEYS.map((key,i) => ({
  id: masteryId(key), durationMs: 3000*HOUR, requirements: [unlock[i]], material: key,
  category: key === 'fire' ? 'defense' as const : 'industry' as const,
}))
export const REVIEW_RESEARCH = (['atlas-a','atlas-b'] as const).map(id => ({
  id, durationMs: 12*HOUR, requirements: ['station-atlas'], category: 'industry' as const,
}))
export const SCIENCE_CATALOG = [...EXPERIMENT_RESEARCH, ...MASTERY_RESEARCH, ...REVIEW_RESEARCH]
export type ScienceId = typeof SCIENCE_CATALOG[number]['id']
const byId = new Map<string,typeof SCIENCE_CATALOG[number]>(SCIENCE_CATALOG.map(def => [def.id,def]))
export const scienceProject = (id:string) => byId.get(id)
export const isReview = (id:string) => id === 'atlas-a' || id === 'atlas-b'
export const isMastery = (id:string) => id.startsWith('mastery-') && byId.has(id)

export type ScienceBill = Record<string, number>
export const SCIENCE_BILLS: Record<MasteryKey, ScienceBill> = {
  fire: { 'part-circuit':100,'part-lens':30,'part-gyro':20 },
  mining: { 'part-frame':80,'part-coolant':80,'part-cable':30 },
  cargo: { 'part-armor-plate':50,'part-frame':70,'part-cable':20 },
  salvage: { 'part-circuit':100,'part-cable':50,'part-frame':50 },
  refine: { 'part-coolant':100,'part-armor-plate':30,'part-circuit':60 },
  make: { 'part-gyro':10,'part-cable':60,'part-frame':80 },
}
export function experiment(id:string, ms:number) {
  const def = byId.get(id)
  if (!def || !('material' in def) || ms >= def.durationMs) return
  const level = isMastery(id) ? masteryStage(ms) : 0
  const size = HOUR / MASTERY_GROUPS[level]
  return { bill: SCIENCE_BILLS[def.material], size, until: (Math.floor(ms/size)+1)*size }
}
export function groupsNeeded(id:string, start:number, end:number) {
  let total=0
  for (let t=start;t<end;) {
    const group=experiment(id,t)
    if (!group) break
    const stop = isMastery(id) ? Math.min(end,MASTERY_HOURS[masteryStage(t)+1]*HOUR) : end
    total += Math.ceil(stop/group.size)-Math.ceil(t/group.size)
    t=stop
  }
  return total
}
export function addScienceBill(target:ScienceBill,id:string,from:number,to:number) {
  const bill = experiment(id,from)?.bill
  if (!bill) return target
  const count=groupsNeeded(id,from,to)
  for(const item in bill) if(count) target[item]=(target[item]??0)+bill[item]*count
  return target
}
