import type { DefenseProof } from './handover'
import { MASTERY_GAINS } from './masteryRate'
import { STATION_MAX_PEOPLE } from './stationLimits'
import { STATION_INDEPENDENCE_PROSPERITY } from './prosperity'
import { integer, identity } from './securityModel'

export interface Transfer extends Pick<DefenseProof, 'kind'|'deployed'|'destroyed'|'ammo'> {
  prosperity: number
  callsign: string
  peaceful: boolean
}

export interface Verification {
  version: 1
  watch?: { sequence: number; stock: Record<string,number> }
  battle?: DefenseProof
}

function invalid(): never { throw new Error('Invalid station handover record') }
function object(value:unknown, keys:string) {
  return !!value && typeof value==='object' && !Array.isArray(value)
    && Object.keys(value).every(k=>keys.split(' ').includes(k))
}
function bill(value:unknown) {
  return !!value && typeof value==='object' && !Array.isArray(value)
    && Object.entries(value).every(([id,n])=>identity(id)&&integer(n))
}
function outcome(p: Transfer | DefenseProof) {
  return integer(p.deployed,2040) && p.deployed>=744 && integer(p.destroyed,p.deployed) && integer(p.ammo)
}

export function cleanVerification(raw?: Verification): Verification {
  if (raw===undefined) return {version:1}
  if (!object(raw,'version watch battle') || raw.version!==1) return invalid()
  const { watch:w,battle:b }=raw
  if (w!==undefined && (!object(w,'sequence stock') || !integer(w.sequence) || !w.sequence || !bill(w.stock))) return invalid()
  if (b!==undefined && (!object(b,'kind deployed destroyed ammo spent plan fire') || b.kind!=='battle' || !outcome(b)
    || b.fire !== undefined && (!Number.isFinite(b.fire) || b.fire < 1 || b.fire > 1 + MASTERY_GAINS[5] / 100)
    || !bill(b.spent) || typeof b.plan!=='string' || !/^[0-9a-z]{1,7}-[0-9a-z]{1,7}$/.test(b.plan))) return invalid()
  return structuredClone(raw)
}

export function checkTransfer(t:Transfer, residents:number) {
  if (!object(t,'kind deployed destroyed ammo prosperity callsign peaceful') || !outcome(t)
    || !['drill','battle'].includes(t.kind) || typeof t.peaceful!=='boolean'
    || !integer(t.prosperity,STATION_MAX_PEOPLE+70) || t.prosperity<STATION_INDEPENDENCE_PROSPERITY
    || t.prosperity<residents || t.prosperity>residents+70 || typeof t.callsign!=='string' || !t.callsign.length) invalid()
}
