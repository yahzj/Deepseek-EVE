import type { StationSecurityResult, SecuritySlot } from './securityModel'
import type { SiegeWar } from './siegeWar'
import type { SiegeSpoils } from './siegeSpoils'
import type { StationRescue } from './siegeRescue'
import type { StationDamage } from './siegeDamage'
import type { DamageType } from '../types'
import type { WavePlan, ReplayWave } from './defenseModel'

export const extraRoles = ['trade','supply','rescue','reserve'] as const
export type ExtraRole = typeof extraRoles[number]
export type DefenceRole = ExtraRole | 'near'
export type SiegeOrders = Record<ExtraRole,string[]> & { auto:boolean; budget:number; expensive:boolean }
export type Evidence = NonNullable<StationSecurityResult['siege']>
export type PersonnelRisk = { residents:number; warning:boolean }
export type SiegeOutcome = { landed:number; light:boolean; heavy:boolean; defeat:boolean; tradeBlocked:boolean }
export type Incident = { kind:'siege'|'raid'; source:number; at:number; captives:number; damage:number }
export interface StationSiege {
  version:1
  war:SiegeWar
  rescue:StationRescue
  damage:StationDamage
  spoils:SiegeSpoils
  closed:boolean
  incident?:Incident
  incidents:number
  lastReopen?:number
  critical:boolean
  orders:SiegeOrders
  fallback?: Record<string, Partial<Record<DamageType, string>>>
  wavePlan?: WavePlan
  battleWaves?: ReplayWave[]
  drillWaves?: ReplayWave[]
  assigned:Partial<Record<ExtraRole,SecuritySlot>>
  previous:Partial<Record<DefenceRole,Evidence>>
  reserveFor?: 'near'|'supply'|'trade'
  disabled:Record<string,number>
  risk?:PersonnelRisk
  daily?:PersonnelRisk & { id:number; source:number; landed:number; strikes:number[] }
  spent:Record<string,number>
  missingStock:Record<string,number>
  remaining:number
  kits:number
  drones:number
  engaged:number
  wins:number
  destroyed:number
  suspendedTrade?:true
  suspendedAssociation?:true
}
export function defaultOrders():SiegeOrders {
  return {auto:false,expensive:false,budget:80_000,trade:[],supply:[],rescue:[],reserve:[]}
}
