export type JourneyState = 'done' | 'active' | 'todo'

export type DuelStockCase =
  | 'owned'
  | 'open-new'
  | 'open-bid'
  | 'listed-buy'
  | 'listed-pending'
  | 'failed'
  | 'waiting'

export type DuelStart =
  | { kind: 'topUp'; missing: number }
  | { kind: 'small'; hasStake: boolean }
  | { kind: 'quick'; cost: number }

export function duelStart(
  cash: number, available: number, pendingBuy: boolean, wholeCost: number, smallStake: number,
): DuelStart | null {
  if (available >= 1 || pendingBuy || !Number.isFinite(cash) || !Number.isFinite(available)) return null
  if (smallStake > 0 && available >= smallStake) return { kind: 'small', hasStake: true }
  if (Number.isSafeInteger(wholeCost) && wholeCost > 0 && cash >= wholeCost) {
    return { kind: 'quick', cost: wholeCost }
  }
  if (!(smallStake > 0)) return null
  return cash >= 10 ? { kind: 'small', hasStake: false } : { kind: 'topUp', missing: 10 - Math.floor(cash) }
}

export interface DuelJourneyInput {
  cash: number
  frozen: number
  hasAnyHolding: boolean
  available: number
  pendingBuy: boolean
  activeBid: boolean
  phase: 'loading' | 'open' | 'listed' | 'failed' | 'disabled'
  halted: boolean
  reviewed: boolean
  queued: boolean
  needsDeposit?: boolean
}

export interface DuelJourneyModel {
  fund: JourneyState
  stock: JourneyState
  stockCase: DuelStockCase
  board: JourneyState
  match: JourneyState
}

export function duelJourney(input: DuelJourneyInput): DuelJourneyModel {
  if (input.queued) {
    return { fund: 'done', stock: 'done', stockCase: 'owned', board: 'done', match: 'active' }
  }
  if (input.needsDeposit) return { fund: 'active', stock: 'todo', stockCase: 'waiting', board: 'todo', match: 'todo' }
  const owned = input.available > 0
  const funded =
    input.cash > 0 || input.frozen > 0 || input.hasAnyHolding || input.activeBid || input.pendingBuy
  const fund: JourneyState = funded ? 'done' : 'active'
  if (owned) {
    const reviewed = input.reviewed
    return {
      fund: 'done',
      stock: 'done',
      stockCase: 'owned',
      board: reviewed ? 'done' : 'active',
      match: reviewed ? 'active' : 'todo',
    }
  }
  if (!funded) {
    return { fund: 'active', stock: 'todo', stockCase: 'waiting', board: 'todo', match: 'todo' }
  }
  let stockCase: DuelStockCase = 'waiting'
  if (input.phase === 'open') stockCase = input.activeBid ? 'open-bid' : 'open-new'
  else if (input.phase === 'failed') stockCase = 'failed'
  else if (input.phase === 'listed') {
    stockCase = input.halted ? 'waiting' : input.pendingBuy ? 'listed-pending' : 'listed-buy'
  }
  return { fund, stock: stockCase === 'waiting' ? 'todo' : 'active', stockCase, board: 'todo', match: 'todo' }
}

export interface OfferJourneyInput {
  cash: number
  floorPrice: number
  phase: 'open' | 'listed'
  activeBid: boolean
  allocated: number
}

export interface OfferJourneyModel {
  fund: JourneyState
  apply: JourneyState
  allot: JourneyState
  duel: JourneyState
  allocated: boolean
}

export function offerJourney(input: OfferJourneyInput): OfferJourneyModel {
  const listed = input.phase === 'listed'
  const funded = listed || input.activeBid || input.cash >= input.floorPrice
  const fund: JourneyState = funded ? 'done' : 'active'
  const apply: JourneyState = listed || input.activeBid ? 'done' : funded ? 'active' : 'todo'
  const allot: JourneyState = listed ? 'done' : input.activeBid ? 'active' : 'todo'
  const duel: JourneyState = listed ? 'active' : 'todo'
  return { fund, apply, allot, duel, allocated: input.allocated > 0 }
}
