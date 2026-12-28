import { cargoUnitM3, freeCargoM3Of, removeCargoOfShip } from '../inventory'
import type { PlayerStationGameRuntime } from './gameRuntime'
import { receivePlayerStationMaterials } from './runtime'

type Cargo = Record<string, number>
export interface BodyLoad {
  shipId: string
  cargo: Cargo
  loaded: Cargo
}

function sum(into: Cargo, cargo: Cargo) {
  for (const [id, n] of Object.entries(cargo)) into[id] = (into[id] ?? 0) + n
}

export function bodyIncoming({ state, g }: PlayerStationGameRuntime): Cargo {
  const inbound: Cargo = {}
  for (const leg of g.bodyFlights ?? []) {
    if (leg.phase !== 'return' && !leg.cancelled) sum(inbound, leg.cargo)
  }
  const delivery = state.transit.delivery
  if (state.transit.active && delivery?.phase === 'to-site' && delivery.construction && !delivery.construction.returnRequested) {
    for (const load of delivery.construction.loads) sum(inbound, load.cargo)
  }
  return inbound
}

export function planBodyLoad(rt: PlayerStationGameRuntime, ids: readonly string[], fleet: boolean):
  { ok: true; loads: BodyLoad[] } | { ok: false; reason: string } {
  const { state, ctx, host } = rt
  const body = rt.g.station
  if (!body.bodyApproved || body.project || body.built || body.bodyPaused) return { ok: false, reason: 'invalid-action' }
  if (!ids.length || new Set(ids).size !== ids.length || ids.some(id => !state.fleet[id])) return { ok: false, reason: 'ship' }

  const inbound = bodyIncoming(rt)
  const rows = rt.view().bill.map(({ itemId: id, remaining }) => ({
    id, need: Math.max(0, remaining - (inbound[id] ?? 0)), stock: host.available(id),
    unit: Math.max(0.001, cargoUnitM3(state, ctx.items.get(id)) || 1),
  }))
  if (!rows.some(row => row.need > 0)) return { ok: false, reason: 'waiting' }
  const loads: BodyLoad[] = ids.map(shipId => ({ shipId, cargo: {}, loaded: {} }))
  // 先清点全队自带的建材，避免先给旗舰补上僚舰已经带齐的部分。
  if (fleet) for (const load of loads) {
    const hold = state.fleet[load.shipId]!.cargo
    for (const row of rows) {
      const n = Math.min(row.need, hold[row.id] ?? 0)
      if (n <= 0) continue
      load.cargo[row.id] = n
      row.need -= n
    }
  }
  for (const load of loads) {
    let free = freeCargoM3Of(state, ctx, load.shipId)
    for (const row of rows) {
      const n = Math.min(row.need, row.stock, Math.floor((free + 1e-9) / row.unit))
      if (n <= 0) continue
      load.loaded[row.id] = n
      load.cargo[row.id] = (load.cargo[row.id] ?? 0) + n
      row.need -= n
      row.stock -= n
      free -= n * row.unit
    }
  }
  const carrying = loads.filter(load => Object.keys(load.cargo).length > 0)
  if (!carrying.length) return { ok: false, reason: rows.some(row => row.need > 0 && row.stock > 0) ? 'capacity' : 'materials' }
  return { ok: true, loads: fleet ? loads : carrying }
}

export function commitBodyLoad(rt: PlayerStationGameRuntime, loads: BodyLoad[], fleet: boolean): boolean {
  const total: Cargo = {}
  for (const load of loads) sum(total, load.loaded)
  if (!rt.host.take(total)) return false
  if (fleet) for (const load of loads) sum(rt.state.fleet[load.shipId]!.cargo, load.loaded)
  return true
}

function checkHolds(rt: PlayerStationGameRuntime, loads: BodyLoad[]) {
  for (const { shipId, cargo } of loads) {
    const ship = rt.state.fleet[shipId]
    if (!ship || Object.entries(cargo).some(([id, n]) => (ship.cargo[id] ?? 0) < n)) {
      throw new Error('Invalid construction hold')
    }
  }
}

function removeFromHold(rt: PlayerStationGameRuntime, load: BodyLoad, cargo: Cargo) {
  for (const [id, n] of Object.entries(cargo)) {
    if (removeCargoOfShip(rt.state, load.shipId, id, n) !== n) throw new Error('Invalid construction hold')
  }
}

export function unloadBodyFleet(rt: PlayerStationGameRuntime, loads: BodyLoad[]): void {
  checkHolds(rt, loads)
  for (const fromWarehouse of [false, true]) for (const load of loads) {
    const batch: Cargo = {}
    for (const [id, n] of Object.entries(load.cargo)) {
      const stocked = load.loaded[id] ?? 0
      const count = fromWarehouse ? stocked : n - stocked
      if (count > 0) batch[id] = count
    }
    if (!Object.keys(batch).length) continue
    const { accepted } = receivePlayerStationMaterials(rt.g.station, rt.host, batch)
    removeFromHold(rt, load, accepted)
    for (const [id, n] of Object.entries(accepted)) {
      if (!(load.cargo[id] -= n)) delete load.cargo[id]
      if (fromWarehouse && !(load.loaded[id] -= n)) delete load.loaded[id]
    }
  }
}

export function refundBodyFleet(rt: PlayerStationGameRuntime, loads: BodyLoad[]): void {
  checkHolds(rt, loads)
  const refund: Cargo = {}
  for (const load of loads) sum(refund, load.loaded)
  rt.host.give(refund)
  for (const load of loads) {
    removeFromHold(rt, load, load.loaded)
    load.loaded = {}
  }
}
