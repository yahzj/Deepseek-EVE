import type { AssociationRoute } from './associationModel'
import type { TimedStationWork } from './adjacency'

export const CONTRACT_BOX_M3 = 40
export const CONTRACT_BATCH_MAX = 16
export const CONTRACT_CYCLE_MS = 4 * 3600000
export const CONTRACT_SELF_FEE = 30000
export const CONTRACT_TYPES = {
  normal: { inspect: 1, assemble: 1, fee: 30000 },
  large: { inspect: 2, assemble: 4, fee: 90000 },
}
export const CONTRACT_ITEMS = { 'part-circuit': 100, 'part-coolant': 100, 'repairkit-civ': 5 }
export const CONTRACT_MINERALS = ['min-tritanium', 'min-pyerite', 'min-mexallon'] as const

export type ContractType = keyof typeof CONTRACT_TYPES
export type ContractStep = 'inspect' | 'parts' | 'assemble'
export interface ContractBatch {
  inspect: number
  parts: number
  assemble: number
  reports?: number
  calibration?: TimedStationWork[]
  kit?: { input: Record<string, number>; cycleMs: number }
}
export interface StationContract {
  version: 1
  type: ContractType
  trips: number
  self: boolean
  reserve: Record<string, number>
  paused: boolean
  stopping: boolean
  base: number
  batches: ContractBatch[]
  runs: number
  leg?: { phase: 'inbound' | 'returning' | 'recall' | 'diverted'; remainingMs: number }
}

export function contractCapacity(route: AssociationRoute, trips: number) {
  const units = Math.max(1, Math.min(CONTRACT_BATCH_MAX, Math.floor(route.capacityM3 / CONTRACT_BOX_M3)))
  const span = Math.ceil(CONTRACT_BOX_M3 / route.capacityM3)
  const groups = Math.floor(trips / span)
  const slots = groups < 4 ? 1 : 2
  return { units, span, slots, limit: Math.max(0, groups - slots) }
}

// 每组先送货，再带走早两组送来的成品。小舱在整箱到齐时入站，整箱交回才结账。
export function contractSchedule(c: StationContract, route: AssociationRoute) {
  const { units, span, slots, limit } = contractCapacity(route, c.trips)
  const count = c.stopping ? c.batches.length : limit
  const offset = Math.min(slots, count)
  const group = Math.floor(c.runs / span)
  const returning = c.leg?.phase === 'returning' || c.leg?.phase === 'diverted'
  const received = Math.min(count, Math.floor((c.runs + Number(returning)) / span))
  const paid = Math.max(0, group - offset)
  return { units, span, limit, count, group, received, paid, returning,
    incoming: group < count, outgoing: group - offset, finished: paid === count }
}

export function contractKey(c: StationContract, index: number, step: ContractStep) {
  return 'c' + (c.base + index + 1) + step
}

export function availableAssembly(type: ContractType, batch: ContractBatch) {
  const spec = CONTRACT_TYPES[type]
  const inspected = Math.floor(batch.inspect / spec.inspect)
  return Math.min(inspected, batch.kit ? batch.parts : inspected) * spec.assemble - batch.assemble
}

export function contractFee(type: ContractType, batch: ContractBatch) {
  return CONTRACT_TYPES[type].fee + (batch.kit ? CONTRACT_SELF_FEE : 0)
}

export function calibrationMs(type: ContractType) {
  return (type === 'normal' ? 45 : 90) * 60000
}

export const fieldTech = (type: ContractType) => type === 'large' ? 'station-link' : 'station-calibrate'

export function calibrationFee(type: ContractType) {
  return CONTRACT_TYPES[type].fee / 10
}

export function contractPayment(type: ContractType, batch: ContractBatch, units: number) {
  return units * contractFee(type, batch) + (batch.reports ?? 0) * calibrationFee(type)
}

export function shipped(c: StationContract, plan: ReturnType<typeof contractSchedule>, index: number) {
  return index < plan.outgoing || index === plan.outgoing && (plan.returning || c.runs % plan.span !== 0)
}
