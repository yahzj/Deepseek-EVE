import type { PirateDirector } from './pirateDirector'
import type { SecurityBattleOptions, StationSecurityResult } from './securityModel'

export type FrontierRoute='mine'|'cargo'|'people'|'liner'|'sortie'
export type FrontierOutcome='sighting'|'intercepted'|'escaped'|'evaded'|'victory'|'defeat'|'cleared'|'cancelled'
export type FrontierItems=Record<string,number>
export interface FrontierRecord {
  id:number; at:number; source:number; action:number; route:FrontierRoute; outcome:FrontierOutcome
  ships:number; waves:number; intercepted:boolean; controlled:boolean
  loot:FrontierItems; spent:FrontierItems; missing?:FrontierItems
}
export interface FrontierView {
  warning:boolean; unsafe:boolean; secured:boolean; delayMs:number
  sources:{index:number;cleared:boolean;located:boolean;defence:number;stock:FrontierItems;ready:number}[]
  current?:{action:number;source:number;route:FrontierRoute;ships:number;wave:number;waves:number;remainingMs:number;phase:'outbound'|'fighting'|'returning'}
  reports:FrontierRecord[]
  totals:{won:number;avoided:number;lost:number;loot:FrontierItems;spent:FrontierItems}
}

export type FleetPost = SecurityBattleOptions['owned']
export type Flight = { key:string; id:string; at:number }
export interface StationFrontier {
  version:1
  director:PirateDirector
  flights:Flight[]
  serial:number
  nextReport:number
  cutId:number
  delays?: { until:number; id:string }[]
  disruption?: { until:number; service:'warning'|'berth'|'industry' }
  blockade?: { source:number; after:number }
  battle?: {
    id:number
    wave:number
    post:FleetPost
    end:number
    result:StationSecurityResult
  }
  firstPost?:FleetPost
  reports:FrontierRecord[]
  totals:FrontierView['totals']
}
export const FRONTIER_LIMIT=40
export const routeOf = {mine:'mine',cargo:'cargo',liner:'liner',pickup:'people',mission:'sortie'} as const
export function addItems(to: FrontierItems, items?: FrontierItems) {
  for(const [id,n] of Object.entries(items??{})){
    const value=(to[id]??0)+n
    if(!Number.isSafeInteger(value)||value<0) throw new Error('Invalid frontier inventory')
    if(value) to[id]=value
  }
}
