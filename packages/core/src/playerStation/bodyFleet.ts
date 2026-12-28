import { applyActivityGate, mainActivityOf } from '../activityGate'
import { makeCombatSortie } from '../combat/command/roster'
import { commandBudgetOf } from '../combat/command/rules'
import { beginDeparture, cancelDeparture, departureOrigin } from '../departure'
import { shipActuallyDocked } from '../shipActionPolicy'
import { addLog, type GameState } from '../state'
import { shortestTravelMinutes, travelLegMs } from '../travel'
import type { SimContext } from '../types'
import { commitBodyLoad, planBodyLoad, refundBodyFleet, unloadBodyFleet, type BodyLoad } from './bodyCargo'
import { stationMapComplete } from './discovery'
import type { PlayerStationGameRuntime } from './gameRuntime'
import { PLAYER_STATION_GALAXY_ID, PLAYER_STATION_SITE_ID } from './rules'

export interface BodyFleetTransit {
  loads: BodyLoad[]
  repeat: boolean
  trips: number
  originSiteId: string | null
  originGalaxy: string
  fullLegMs: number
  returnRequested?: true
}

type Result = { ok: boolean; reason?: string }

export function validateBodyFleetContext(state: GameState, ctx: SimContext): void {
  const run = state.transit.delivery?.construction
  if (!run) return
  const port = run.originSiteId && ctx.stations.get(run.originSiteId)
  if (run.originSiteId && (!port || port.galaxyId !== run.originGalaxy || (state.stationSites[port.id]?.stage ?? 0) < port.tiers.length) ||
    !ctx.galaxies.has(run.originGalaxy) || !ctx.galaxies.has(PLAYER_STATION_GALAXY_ID) ||
    !commandBudgetOf(state, ctx, run.loads.map(load => load.shipId)).ok) throw new Error('Invalid construction sortie')
}

export function bodyFleetDurationMs(state: GameState, ctx: SimContext, ids: readonly string[], origin: string): number {
  const minutes = shortestTravelMinutes(ctx, origin, PLAYER_STATION_GALAXY_ID)
  if (!Number.isFinite(minutes)) return 0
  return Math.max(1, ...ids.map(id => travelLegMs(state, ctx, minutes, id)))
}

export function startBodyFleet(rt: PlayerStationGameRuntime, repeat: boolean): Result {
  const { state, ctx, g } = rt
  if (!g.active || g !== state.playerStation) return { ok: false, reason: 'inactive' }
  if (ctx.stationPreview === false || !stationMapComplete(state, ctx)) return { ok: false, reason: 'undiscovered' }
  if (state.transit.active || state.encounter.active || state.pendingStationActivity || state.pendingActivityReturn ||
    mainActivityOf(state) || !shipActuallyDocked(state, ctx)) return { ok: false, reason: 'busy' }

  const staged = { ...state }
  if (applyActivityGate(staged, 'siteDeliver', ctx) || !staged.combatEscort) return { ok: false, reason: 'ship' }
  const ids = staged.combatEscort.shipIds
  if (!(state.fleet[state.shipId].durability > 0) || Object.hasOwn(g.siege.disabled, state.shipId) ||
    ids.some(id => id !== state.shipId && !rt.shipFree(id))) return { ok: false, reason: 'ship' }
  const origin = departureOrigin(state, ctx)
  const legMs = bodyFleetDurationMs(state, ctx, ids, origin.galaxy)
  if (!legMs) return { ok: false, reason: 'ship' }
  const plan = planBodyLoad(rt, ids, true)
  if (!plan.ok) return plan
  if (!commitBodyLoad(rt, plan.loads, true)) return { ok: false, reason: 'materials' }

  const delay = beginDeparture(state, ctx, 'siteDeliver', PLAYER_STATION_GALAXY_ID, origin)
  state.combatEscort = staged.combatEscort
  state.awayGalaxy = origin.galaxy
  state.dockedSite = null
  state.transit = {
    active: true, fromGalaxy: origin.galaxy, toGalaxy: PLAYER_STATION_GALAXY_ID,
    legMs, finishAtGameMs: state.gameMs + delay + legMs,
    delivery: { siteId: PLAYER_STATION_SITE_ID, phase: 'to-site', construction: {
      loads: plan.loads, repeat, trips: 0, originSiteId: origin.site, originGalaxy: origin.galaxy, fullLegMs: legMs,
    } },
  }
  return { ok: true }
}

export function stopBodyFleet(state: GameState): boolean {
  const run = state.transit.delivery?.construction
  if (!run?.repeat) return false
  run.repeat = false
  return true
}

function returnLeg(state: GameState, ctx: SimContext, run: BodyFleetTransit) {
  const t = state.transit
  const undocking = state.departure?.kind === 'siteDeliver' ? state.departure : undefined
  const returning = t.delivery!.phase === 'to-station'
  const remaining = t.finishAtGameMs - state.gameMs
  const fraction = (returning ? remaining : t.legMs - remaining) / run.fullLegMs
  // 折返只跑已走过的路。战损后以幸存舰的最慢航速重新折算剩余距离。
  const duration = bodyFleetDurationMs(state, ctx, run.loads.map(load => load.shipId), run.originGalaxy) || run.fullLegMs
  if (undocking) cancelDeparture(state, 'siteDeliver')
  const legMs = Math.max(1, undocking ? undocking.progressMs : Math.round(duration * fraction))
  run.fullLegMs = undocking ? legMs : duration
  t.fromGalaxy = undocking ? run.originGalaxy : PLAYER_STATION_GALAXY_ID
  t.toGalaxy = run.originGalaxy
  t.delivery!.phase = 'to-station'
  t.legMs = legMs
  t.finishAtGameMs = state.gameMs + legMs
  state.awayGalaxy = t.fromGalaxy
  state.dockedSite = null
}

export function returnBodyFleet(state: GameState, ctx: SimContext): Result {
  const d = state.transit.delivery
  const run = d?.construction
  if (!state.transit.active || !run) return { ok: false, reason: 'inactive' }
  run.repeat = false
  if (d.phase === 'to-site') {
    run.returnRequested = true
    if (!state.encounter.active) returnLeg(state, ctx, run)
  }
  return { ok: true }
}

function finish(state: GameState, site: string | null) {
  state.transit = { active: false, fromGalaxy: null, toGalaxy: null, legMs: 0, finishAtGameMs: 0, delivery: null }
  state.awayGalaxy = null
  state.dockedSite = site
  delete state.combatEscort
  cancelDeparture(state, 'siteDeliver')
}

export function settleBodyFleetEncounter(state: GameState, ctx: SimContext, ready: boolean): boolean {
  const d = state.transit.delivery
  const run = d?.construction
  if (!run) return false
  const survivors = run.loads.filter(load => state.fleet[load.shipId])
  if (!survivors.length) {
    finish(state, null)
    return true
  }
  const lost = survivors.length !== run.loads.length
  if (lost) {
    run.loads = survivors
    state.combatEscort = makeCombatSortie(survivors.map(load => load.shipId), state.shipId)
  }
  if (lost || !ready || run.returnRequested) {
    run.repeat = false
    if (d.phase === 'to-site') returnBodyFleet(state, ctx)
    else if (lost) returnLeg(state, ctx, run)
    if (lost || !ready) addLog(state, 'fleet', '', 'core.industrial.008')
  }
  return true
}

export function advanceBodyFleet(rt: PlayerStationGameRuntime): void {
  const { state, ctx } = rt
  const t = state.transit, d = t.delivery, run = d?.construction
  if (!t.active || !run || state.encounter.active || state.gameMs < t.finishAtGameMs) return
  if (d.phase === 'to-site') {
    if (!run.returnRequested) {
      unloadBodyFleet(rt, run.loads)
      run.trips++
    }
    if (rt.g.station.project || rt.g.station.built || rt.g.station.bodyPaused || !rt.g.station.bodyApproved) run.repeat = false
    returnLeg(state, ctx, run)
    return
  }

  refundBodyFleet(rt, run.loads)
  finish(state, run.originSiteId)
  if (run.repeat && startBodyFleet(rt, true).ok) state.transit.delivery!.construction!.trips = run.trips
}
