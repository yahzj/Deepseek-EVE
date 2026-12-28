import type { GameState } from './state'
import { HOME_GALAXY_ID } from './state'
import { manualSlotOf } from './activityGate'
import { battleShipIdsOf } from './combat/command/roster'
import { PLAYER_STATION_BODY_BILL as bill, PLAYER_STATION_GALAXY_ID, PLAYER_STATION_SITE_ID } from './playerStation/rules'
import type { BodyLoad } from './playerStation/bodyCargo'
import type { BodyFleetTransit } from './playerStation/bodyFleet'
import { asRaw } from './saveBattleClean'

type Raw = Record<string, unknown>
const maxTrips = Object.values(bill).reduce((a, b) => a + b, 0)
const positive = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n > 0
const identity = (id: unknown): id is string => typeof id === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.:#-]{0,127}$/.test(id)
  && id !== 'constructor' && id !== 'prototype'
function invalid(reason: string): never { throw new Error('Invalid construction fleet: ' + reason) }

function record(value: unknown, allowed?: string): Raw {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
    allowed && Object.keys(value).some(key => !allowed.split(' ').includes(key))) invalid('fields')
  return value as Raw
}

function manifest(value: unknown, limit: Raw): Record<string, number> {
  const result: Record<string, number> = {}
  for (const [id, n] of Object.entries(record(value))) {
    const available = limit[id]
    if (!Object.hasOwn(bill, id) || !positive(n) || !positive(available) || n > available || n > bill[id]) invalid('cargo')
    result[id] = n
  }
  return result
}

function restoreLoads(state: GameState, src: Raw, value: unknown, busy: ReadonlySet<string>, inbound: boolean): BodyLoad[] {
  const escort = state.combatEscort
  const saved = asRaw(src.combatEscort).shipIds
  if (!escort || escort.leaderShipId !== state.shipId || escort.shipIds[0] !== state.shipId || src.shipId !== state.shipId ||
    !Array.isArray(saved) || saved.length !== escort.shipIds.length || !Array.isArray(value) || value.length !== saved.length) invalid('sortie')
  const fleet = record(src.fleet), total: Record<string, number> = {}
  const g = state.playerStation!
  const loads = value.map((raw, index) => {
    const row = record(raw, 'shipId cargo loaded'), id = row.shipId
    if (!identity(id) || saved[index] !== id || escort.shipIds[index] !== id || busy.has(id) || g.shipLocks[id] ||
      Object.hasOwn(g.siege.disabled, id) || !Object.hasOwn(fleet, id) || !state.fleet[id]) invalid('ship')
    const ship = record(fleet[id])
    if (!identity(state.fleet[id].defId) || ship.defId !== undefined && ship.defId !== state.fleet[id].defId || typeof ship.durability !== 'number' ||
      ship.durability <= 0 || ship.durability > 1) invalid('hull')
    const cargo = manifest(row.cargo, record(ship.cargo)), loaded = manifest(row.loaded, cargo)
    for (const [key, n] of Object.entries(cargo)) {
      if (!(state.fleet[id].cargo[key] >= n)) invalid('hold')
      total[key] = (total[key] ?? 0) + n
      if (total[key] > bill[key]) invalid('total')
    }
    return { shipId: id, cargo, loaded }
  })
  if (state.transit.delivery!.phase === 'to-site' && !Object.keys(total).length) invalid('empty trip')
  if (inbound) for (const leg of g.bodyFlights ?? []) {
    if (leg.phase === 'return' || leg.cancelled) continue
    for (const [id, n] of Object.entries(leg.cargo)) {
      total[id] = (total[id] ?? 0) + n
      if (total[id] > bill[id]) invalid('overcommitted')
    }
  }
  return loads
}

function checkEncounter(state: GameState, src: Raw) {
  const enc = state.encounter
  if (enc.active !== (asRaw(src.encounter).active === true)) invalid('encounter')
  if (!enc.active) return
  const ids = state.combatEscort!.shipIds
  const same = (list: readonly string[]) => list.length === ids.length && list.every((id, i) => id === ids[i])
  if (enc.shipId !== state.shipId || !enc.pirate && !enc.automatic ||
    enc.pirate && (enc.pirate.activity !== 'hauling' || !same(enc.pirate.fleet.shipIds)) ||
    enc.battle && !same(battleShipIdsOf(enc.battle, state.shipId)) ||
    !enc.battle && (!enc.automatic || asRaw(src.encounter).battle != null)) invalid('battle roster')
}

function checkRoute(state: GameState, src: Raw, run: BodyFleetTransit) {
  const t = state.transit, out = t.delivery!.phase === 'to-site'
  const raw = asRaw(src.transit), port = run.originSiteId, galaxy = run.originGalaxy
  if (!identity(galaxy) || !state.exploredGalaxies.includes(galaxy) || !state.exploredGalaxies.includes(PLAYER_STATION_GALAXY_ID) ||
    (port === null ? galaxy !== HOME_GALAXY_ID : !identity(port) || galaxy === HOME_GALAXY_ID ||
      !(state.stationSites[port]?.stage > 0))) invalid('origin')
  const local = !out && t.fromGalaxy === galaxy && run.returnRequested
  if (src.dockedSite !== null || state.awayGalaxy !== t.fromGalaxy ||
    t.fromGalaxy !== (out || local ? galaxy : PLAYER_STATION_GALAXY_ID) || t.toGalaxy !== (out ? PLAYER_STATION_GALAXY_ID : galaxy) ||
    !positive(raw.legMs) || !positive(raw.finishAtGameMs) || !positive(run.fullLegMs) || run.fullLegMs > 8 * 24 * 60 * 60_000 ||
    t.legMs > run.fullLegMs || out && t.legMs !== run.fullLegMs || state.gameMs !== src.gameMs) invalid('route')
  const dep = state.departure
  if (src.departure !== undefined) {
    const snapshot = record(src.departure, 'kind shipId fromGalaxy fromSite toGalaxy undockMs gateMs progressMs')
    if (!out || !dep || dep.kind !== 'siteDeliver' || dep.shipId !== state.shipId ||
      dep.fromGalaxy !== galaxy || dep.fromSite !== port || dep.toGalaxy !== PLAYER_STATION_GALAXY_ID ||
      !dep.undockMs || dep.gateMs !== 0 || dep.progressMs >= dep.undockMs ||
      snapshot.undockMs !== dep.undockMs || snapshot.gateMs !== dep.gateMs || snapshot.progressMs !== dep.progressMs) invalid('departure')
  }
  const remaining = t.finishAtGameMs - state.gameMs
  if (remaining <= 0 || (dep ? remaining !== t.legMs + dep.undockMs - dep.progressMs : remaining > t.legMs)) invalid('clock')
}

export function restoreBodyFleet(state: GameState, src: Raw, busy: ReadonlySet<string>) {
  const raw = asRaw(asRaw(src.transit).delivery)
  if (raw.siteId !== PLAYER_STATION_SITE_ID && raw.construction === undefined) return
  const t = state.transit, d = t.delivery, g = state.playerStation
  if (!g?.active || !t.active || d?.siteId !== PLAYER_STATION_SITE_ID || raw.loaded !== undefined) invalid('delivery')
  if (state.mining.active || state.salvaging.active || state.hauling.active || state.expedition.active ||
    state.standby.active || state.wormholeScan?.active || state.wormhole.run || state.sideTasks.deliver ||
    state.pendingStationActivity || state.pendingActivityReturn || manualSlotOf(state)) invalid('activity')
  const v = record(raw.construction, 'loads repeat trips originSiteId originGalaxy fullLegMs returnRequested')
  const { repeat, trips, originSiteId, originGalaxy, fullLegMs, returnRequested } = v
  const out = d.phase === 'to-site'
  if (typeof repeat !== 'boolean' || typeof trips !== 'number' || !Number.isSafeInteger(trips) || trips < 0 || trips > maxTrips ||
    originSiteId !== null && !identity(originSiteId) || !identity(originGalaxy) || !positive(fullLegMs) ||
    returnRequested !== undefined && returnRequested !== true || returnRequested && (repeat || out && !state.encounter.active) ||
    !out && !returnRequested && !trips || repeat && (g.station.bodyPaused || !g.station.bodyApproved && !g.station.built) ||
    out && !returnRequested && !g.station.bodyApproved && !g.station.built) invalid('status')
  const loads = restoreLoads(state, src, v.loads, busy, out && !returnRequested)
  const run: BodyFleetTransit = { loads, repeat, trips, originSiteId, originGalaxy, fullLegMs, ...(returnRequested ? { returnRequested } : {}) }
  checkEncounter(state, src)
  checkRoute(state, src, run)
  d.construction = run
}
