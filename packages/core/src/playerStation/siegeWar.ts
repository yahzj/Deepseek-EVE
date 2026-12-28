import type { StationSecurityResult } from './securityModel'

export type WarLine = 'trade' | 'supply' | 'near'
export type WarPhase = 'idle' | 'warning' | 'strike' | 'front' | 'final'
export type WarOutcome = 'cleared' | 'repelled' | 'held' | 'defeat'
export interface WarFight {
  endAt: number
  shipIds: string[]
  teamIds: string[]
  result: StationSecurityResult
}
export interface WarFront {
  line: WarLine
  wave: number
  state: 'ready' | 'fighting' | 'waiting' | 'cut' | 'lost'
  fight?: WarFight
  failed?: true
  relay?: true
}
export interface SiegeWar {
  phase: WarPhase
  resolved: boolean
  strike: boolean
  sequence: number
  nextAt: number
  cooldownUntil: number
  jointAt: number
  jointId: number
  startedAt: number
  roundAt: number
  round: number
  fronts: WarFront[]
  relays: number
  deployed: number
  destroyed: number
  landed: number
  light: boolean
  heavy: boolean
  tradeBlocked: boolean
  spent: number[]
  outcome?: WarOutcome
}
export interface WarView {
  drillOnly: boolean
  active: boolean
  phase: WarPhase
  resolved: boolean
  outcome?: WarOutcome
  remainingMs: number
  cooldownMs: number
  round: number
  rounds: number
  strike: boolean
  canSetStrike: boolean
  relays: number
  finalScale: number
  deployed: number
  destroyed: number
  tradeBlocked: boolean
  fronts: { line: WarLine; state: WarFront['state']; wave: number; waves: number; remainingMs: number }[]
  population: number
  located: boolean
  reports: number
  strategic: boolean
  joint: boolean
}

export { newWar, cleanWar } from './siegeWarSave'
export { warActive, warCommand, warNext, warView, reconcileWar, noteJointReturn } from './siegeWarRuntime'
