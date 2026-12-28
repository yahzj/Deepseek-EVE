import { type ScienceBill, scienceProject, isMastery } from './scienceCatalog'
import { HOUR } from './masteryRate'
import { STATION_MAX_PEOPLE } from './stationLimits'

export interface SupplyPolicy {
  kind: 'stock'|'parts'|'ore'
  reserve: ScienceBill
  offline?: boolean
}
export type StudyGoal = { level: number; supply: SupplyPolicy; cover?: boolean }
export const ATLAS_INTERVALS = [12,24] as const
export type ReviewRotation = { hours:typeof ATLAS_INTERVALS[number]; workedMs:number }
export function rotationRemaining(rotation:ReviewRotation) {
  return rotation.hours*HOUR-rotation.workedMs
}
export interface ScienceProgram {
  version: 1
  goals: Record<string, StudyGoal>
  doses: Record<string,{ left: number; keep: number }>
  drugMs: Record<string,number>
  used: number
  batches?: number
  spent: ScienceBill
  waits: Record<string,number>
}
export interface ScienceHost {
  expanded(): boolean
  available(id:string,reserve?:number): number
  take(bill:ScienceBill): boolean
  assist(): boolean
  pilotMs(): number
  pills(): number
  dose(pilot:boolean): void
  reviewReady(id:string): boolean
  reviewComplete(id:string): boolean
  rotation?(): ReviewRotation | undefined
  releaseRotation?(): void
}
export function newProgram():ScienceProgram {
  return { version:1, goals:{}, doses:{}, drugMs:{}, used:0, spent:{}, waits:{} }
}
const num = (v:unknown, max=Number.MAX_SAFE_INTEGER):v is number => Number.isSafeInteger(v) && (v as number)>=0 && (v as number)<=max
const plain=(v:unknown):v is Record<string,unknown> => !!v && typeof v==='object' && Object.getPrototypeOf(v)===Object.prototype
const person=(k:string)=>String(Number(k))===k && num(Number(k),STATION_MAX_PEOPLE-1)
const inventory=(v:unknown):v is ScienceBill => plain(v)&&Object.keys(v).length<=64&&Object.entries(v).every(([id,n])=>/^(min|part|ore|gas|ice)-[a-z0-9-]+$/.test(id)&&num(n))
export function validSupply(v:unknown):v is SupplyPolicy {
  return plain(v) && (v.kind==='stock'||v.kind==='parts'||v.kind==='ore') && inventory(v.reserve)
    && (v.offline===undefined || typeof v.offline==='boolean')
}
export function validDose(key:string,left:unknown,keep:unknown) {
  return (key==='pilot'||person(key)) && num(left,1000) && num(keep)
}
export function cleanProgram(raw:unknown) {
  const bad=():never=>{throw new Error('Invalid station science plan')}
  if(!plain(raw)||raw.version!==1||!plain(raw.goals)||!plain(raw.doses)||!plain(raw.drugMs)||!plain(raw.waits)
    ||!num(raw.used)||!inventory(raw.spent))return bad()
  const p=newProgram()
  p.used=raw.used
  if(raw.batches!==undefined){
    if(!num(raw.batches))return bad()
    p.batches=raw.batches
  }
  p.spent={...raw.spent}
  for(const [key,entry] of Object.entries(raw.goals)) {
    if(!scienceProject(key)||!plain(entry)||!num(entry.level,isMastery(key)?5:1)||!entry.level
      ||!validSupply(entry.supply)||entry.cover!==undefined&&typeof entry.cover!=='boolean')return bad()
    p.goals[key]={level:entry.level,supply:structuredClone(entry.supply),...(entry.cover?{cover:true}:{})}
  }
  for(const [key,dose] of Object.entries(raw.doses)){
    if(!plain(dose)||!validDose(key,dose.left,dose.keep)||!dose.left)return bad()
    p.doses[key]={left:Number(dose.left),keep:Number(dose.keep)}
  }
  for(const [key,ms] of Object.entries(raw.drugMs)){
    if(!person(key)||!num(ms,24*HOUR)||!ms)return bad()
    p.drugMs[key]=ms
  }
  for(const [key,ms] of Object.entries(raw.waits)){
    if(!scienceProject(key)||!num(ms))return bad()
    p.waits[key]=ms
  }
  return p
}
