import { COMBAT_MAX_SHIPS } from '../combat/command/rules'
import { advanceWork, workRemaining } from './adjacency'
import { STATION_MAX_PEOPLE } from './stationLimits'
import { resultOf } from './securitySave'
import {
  SECURITY_SLOTS, SECURITY_TEMPLATES, SECURITY_WORK_MS, STATION_SECURITY_ESCORT_BILL, STATION_SECURITY_ESCORT_REWARD,
  STATION_SECURITY_RAID_MS, STATION_SECURITY_REPORT_LIMIT, STATION_SECURITY_TRAVEL_MS,
  identity, integer, missionKind, sourceId,
  type Deployment, type SecuritySlot, type StationSecurity, type StationSecurityAction, type StationSecurityHost,
  type StationSecurityMission, type StationSecurityReason, type StationSecurityReport, type StationSecuritySourceId,
} from './securityModel'

export * from './securityModel'
export { cleanStationSecurity } from './securitySave'

const fail = (reason: StationSecurityReason) => ({ ok: false as const, reason })
const success = { ok: true } as const
const active = (state: StationSecurity, id: StationSecuritySourceId) => state.sources.some(s => s.id === id && !s.cleared)
const reserved = (state: StationSecurity, id: string) => SECURITY_SLOTS.some(slot => {
  const m = state[slot]
  return m && m.kind !== 'escort' && (m.sourceId === id || m.routeGalaxyId === id) && m.phase !== 'returning'
})
export function report(state: StationSecurity, entry: Omit<StationSecurityReport, 'id' | 'clockMs'>): void {
  state.reports.push({ ...entry, id: ++state.sequence, clockMs: state.clockMs })
  if (state.reports.length > STATION_SECURITY_REPORT_LIMIT) state.reports.shift()
}
function distinct(host: StationSecurityHost, entries: (Deployment | undefined)[]) {
  const teams = new Set<string>(), ships = new Set<string>(), members = new Set<number>()
  for (const entry of entries) if (entry) {
    for (const [i, id] of entry.teamIds.entries()) {
      const team = host.team(id), ship = entry.shipIds[i]!
      if (!team || team.shipId !== ship || teams.has(id) || ships.has(ship)) return false
      teams.add(id); ships.add(ship)
      for (const index of team.memberIds ?? []) {
        if (!integer(index, STATION_MAX_PEOPLE - 1) || members.has(index)) return false
        members.add(index)
      }
    }
  }
  return true
}
function budgetReason(budget: ReturnType<NonNullable<StationSecurityHost['budget']>> | undefined): StationSecurityReason | undefined {
  if (!budget || budget.ok) return
  if (budget.errorId === 'core.command.003') return 'command-limit'
  if (budget.errorId === 'core.command.004') return 'command-standing'
  if (budget.errorId === 'core.command.005') return 'command-points'
  return 'teams'
}

export function stationSecurityPreview(state: StationSecurity, host: StationSecurityHost, ids: readonly string[]) {
  if (!Array.isArray(ids) || !ids.length || !Array.from(ids).every(identity)) return fail('teams')
  if (ids.length > COMBAT_MAX_SHIPS) return fail('command-limit')
  const teams = ids.map(id => host.team(id))
  if (teams.some(team => !team?.available || !identity(team.shipId))) return fail('teams')
  const entry = { teamIds: [...ids], shipIds: teams.map(team => team!.shipId), paused: false }
  if (!distinct(host, [state.guard, state.mission, state.mission2, entry])) return fail('teams')
  const budget = host.budget?.(entry.shipIds)
  const reason = budgetReason(budget)
  return reason ? fail(reason) : { ok: true as const, entry, budget }
}
function checkDuty(state: StationSecurity, host: StationSecurityHost, slot: SecuritySlot | 'guard') {
  const entry = state[slot]
  if (!entry || !distinct(host, [entry])) return 'teams'
  if (entry.legacyHold && !host.budget) return 'command-points'
  return budgetReason(host.budget?.(entry.shipIds, slot))
}
function returnHome(mission: StationSecurityMission, reason?: StationSecurityReason): void {
  if (mission.phase === 'returning') return
  const travel = mission.phase === 'outbound' ? Math.max(1, mission.progressMs) : STATION_SECURITY_TRAVEL_MS
  mission.phase = 'returning'; mission.progressMs = 0; mission.durationMs = travel
  delete mission.result; delete mission.onWatch; delete mission.oldOrder; delete mission.remainder; delete mission.elapsedMs
  if (mission.legacyHold) {
    mission.legacyHold.phase = 'returning'
    delete mission.legacyHold.resume
  }
  mission.paused = false
  if (reason) { mission.stopped = true; mission.reason = reason }
}
function launch(state: StationSecurity, entry: Deployment, kind: StationSecurityMission['kind'],
  source?: StationSecuritySourceId, routeGalaxyId?: string): StationSecurityMission {
  return { ...entry, id: ++state.sequence, kind, ...(source ? { sourceId: source } : {}),
    ...(routeGalaxyId ? { routeGalaxyId } : {}),
    phase: 'outbound', progressMs: 0, durationMs: STATION_SECURITY_TRAVEL_MS, stopped: false, completed: false }
}
function missionInfo(m: StationSecurityMission) {
  return { missionId: m.id, ...(m.interdict && { interdict:true as const }), teamIds: [...m.teamIds], shipIds: [...m.shipIds],
    ...(m.sourceId ? { sourceId: m.sourceId } : {}), ...(m.route ? { route: m.route } : {}),
    ...(m.routeGalaxyId ? { routeGalaxyId: m.routeGalaxyId } : {}),
    ...(m.stage ? { stage: m.stage, jointId: m.jointId } : {}), ...(m.drill ? { drill: true } : {}),
    ...(m.supplyCut !== undefined ? { supplyCut: m.supplyCut } : {}), ...(m.reinforced ? { reinforced: true } : {}) }
}
function spent(m: StationSecurityMission, host: StationSecurityHost) {
  const cost: Record<string, number> = { ...m.result?.ammoUsed }
  if ((!host.frontier || m.oldOrder) && m.kind === 'escort') for (const [id, n] of Object.entries(STATION_SECURITY_ESCORT_BILL)) cost[id] = (cost[id] ?? 0) + n
  return cost
}
function abort(state: StationSecurity, host: StationSecurityHost, m: StationSecurityMission, reason: StationSecurityReason, missing?: Record<string, number>) {
  if (m.phase === 'returning') return
  report(state, { ...missionInfo(m), kind: m.kind, durationMs: m.elapsedMs ?? m.progressMs,
    ammoUsed: spent(m, host), reward: {}, experience: 0, materialRisk: false, reason, ...(missing ? { missing } : {}) })
  returnHome(m, reason)
  const second = state.mission2
  if (m.stage === 'cutoff' && second?.jointId === m.id && second.supplyCut === undefined) abort(state, host, second, reason)
}
export function stationSecurityCommand(state: StationSecurity, host: StationSecurityHost,
  action: StationSecurityAction): { ok: true } | { ok: false; reason: StationSecurityReason } {
  if (!action || typeof action !== 'object') return fail('invalid-action')
  if (action.kind === 'delete-template' || action.kind === 'save-template') {
    if (!SECURITY_TEMPLATES.some(slot => slot === action.slot)) return fail('invalid-action')
    const templates = (state.templates ?? []).filter(t => t.slot !== action.slot)
    if (action.kind === 'save-template') {
      const preview = stationSecurityPreview(state, host, action.teamIds)
      if (!preview.ok) return preview
      templates.push({ slot: action.slot, teamIds: preview.entry.teamIds, shipIds: preview.entry.shipIds })
    }
    if (templates.length) state.templates = templates.sort((a, b) => a.slot - b.slot)
    else delete state.templates
    return success
  }
  if (action.kind === 'joint') {
    if (state.mission || state.mission2) return fail('busy')
    if (!host.ready()) return fail('facilities')
    if (host.jointReady?.() === false) return fail('joint-locked')
    if (!sourceId(action.sourceId)) return fail('source')
    const drill = state.sources.every(s => s.cleared)
    if (!drill && !active(state, action.sourceId)) return fail('cleared')
    const first = stationSecurityPreview(state, host, action.teamIds)
    if (!first.ok) return first
    const second = stationSecurityPreview(state, host, action.secondTeamIds)
    if (!second.ok) return second
    if (!distinct(host, [first.entry, second.entry]) || !host.claimTeams([...first.entry.teamIds, ...second.entry.teamIds])) return fail('teams')
    const lead = launch(state, first.entry, 'clear', action.sourceId)
    const common = { jointId: lead.id, ...(drill ? { drill: true } : {}) }
    state.mission = { ...lead, stage: 'cutoff', ...common }
    state.mission2 = { ...launch(state, second.entry, 'clear', action.sourceId), stage: 'assault', ...common }
    return success
  }
  if (action.kind === 'start' || action.kind === 'guard') {
    const slot = action.kind === 'start' ? action.target ?? 'mission' : 'guard'
    if (action.kind === 'start' && !SECURITY_SLOTS.some(id => id === slot)) return fail('invalid-action')
    if (state[slot]) return fail('busy')
    if (!host.ready()) return fail('facilities')
    if (slot === 'mission2' && host.jointReady?.() === false) return fail('joint-locked')
    let selected: StationSecuritySourceId | undefined
    if (action.kind === 'start') {
      if (!missionKind(action.missionKind)) return fail('invalid-action')
      if (action.routeGalaxyId !== undefined) {
        const routeMission = action.missionKind === 'clear' || action.missionKind === 'patrol'
        if (!routeMission || action.sourceId !== undefined || !identity(action.routeGalaxyId)
          || (action.missionKind === 'clear' ? !host.routeClearAvailable?.(action.routeGalaxyId) : !host.routePatrolAvailable?.(action.routeGalaxyId))
          || reserved(state, action.routeGalaxyId)) return fail('source')
        if (action.interdict || action.route !== undefined) return fail('invalid-action')
      }
      if (action.interdict !== undefined && (action.interdict !== true || !host.frontier || action.missionKind !== 'patrol'
        || action.sourceId !== 'ano-pirate-post' || !state.sources[1].surveyed)) return fail('source')
      if (action.missionKind === 'escort') {
        if (action.sourceId !== undefined || action.routeGalaxyId !== undefined || (action.route !== undefined && !['local', 'harbor'].includes(action.route))) return fail('source')
      } else {
        if (action.route !== undefined) return fail('invalid-action')
        if (action.routeGalaxyId === undefined) {
          selected = action.sourceId === undefined && action.missionKind === 'patrol' ? state.sources.find(s => !s.cleared && !reserved(state, s.id))?.id
            : sourceId(action.sourceId) ? action.sourceId : undefined
          if (!selected) return fail('source')
          if (!active(state, selected)) return fail('cleared')
          if (reserved(state, selected)) return fail('busy')
        }
      }
    }
    const preview = stationSecurityPreview(state, host, action.teamIds)
    if (!preview.ok) return preview
    const assigned = preview.entry
    const cost = !host.frontier && action.kind === 'start' && action.missionKind === 'escort' ? STATION_SECURITY_ESCORT_BILL : undefined
    if (cost && Object.entries(cost).some(([id, n]) => !(host.available(id) >= n))) return fail('supplies')
    const cellIndex = action.kind === 'start' && action.missionKind !== 'clear' ? host.warningCell?.() : undefined
    if (!host.claimTeams(assigned.teamIds)) return fail('teams')
    if (cost && !host.take(cost)) { host.releaseTeams(assigned.teamIds); return fail('supplies') }
    if (action.kind === 'guard') state.guard = assigned
    else {
      const mission = launch(state, assigned, action.missionKind, selected, action.routeGalaxyId)
      if (action.interdict) mission.interdict = true
      if (action.missionKind === 'escort') mission.route = action.route ?? 'local'
      if (cellIndex !== undefined) mission.cellIndex = cellIndex
      state[action.target ?? 'mission'] = mission
    }
    return success
  }
  if (action.kind === 'unguard') {
    if (!state.guard) return fail('unassigned')
    if (state.raid) return fail('busy')
    host.releaseTeams(state.guard.teamIds); delete state.guard
    return success
  }
  if (action.kind !== 'pause' && action.kind !== 'resume' && action.kind !== 'stop') return fail('invalid-action')
  const slot = action.target ?? 'mission'
  if (slot !== 'guard' && !SECURITY_SLOTS.includes(slot)) return fail('invalid-action')
  const entry = state[slot]
  if (!entry) return fail('unassigned')
  if (slot === 'guard' ? !!state.raid : state[slot]!.phase === 'returning') return fail('busy')
  if (action.kind === 'stop') {
    if (slot === 'guard') return fail('invalid-action')
    const mission = state[slot]!
    // 旧战果已经付过弹药，必须沿原作业结清，不能用中止覆盖。
    if (mission.legacyHold && mission.result) return fail('busy')
    if (mission.routeGalaxyId && mission.kind === 'patrol') host.routePatrolFailed?.(mission.routeGalaxyId, 'stopped')
    if (waiting(mission) && state.mission?.id === mission.jointId && state.mission) abort(state, host, state.mission, 'stopped')
    else abort(state, host, mission, 'stopped')
    return success
  }
  if (action.kind === 'resume') {
    const reason = checkDuty(state, host, slot)
    const settling = entry.legacyHold && slot !== 'guard' && state[slot]?.phase === 'operation'
    if (reason && !(settling && (reason === 'command-points' || reason === 'command-standing'))) return fail(reason)
    if (slot === 'guard' && Object.keys(host.guardSupplies?.(entry.shipIds).missing ?? {}).length) return fail('supplies')
    if (!reason && !(settling && state[slot]?.result)) delete entry.legacyHold
    if (slot !== 'guard') delete state[slot]!.reason
  }
  if (entry.legacyHold) delete entry.legacyHold.resume
  entry.paused = action.kind === 'pause'
  return success
}
function harassment(state: StationSecurity, id: StationSecuritySourceId, reason: StationSecurityReason, missing?: Record<string, number>) {
  for (const slot of SECURITY_SLOTS) {
    const mission = state[slot]
    if (!mission || mission.phase === 'returning' || waiting(mission)) continue
    if (id === 'ano-pirate-post' || (id === 'ano-harbor-escort' && mission.route === 'harbor')) {
      mission.paused = true; mission.reason = 'harassment'
    }
  }
  report(state, { kind: 'harassment', sourceId: id, teamIds: [], durationMs: 0, ammoUsed: {}, reward: {}, experience: 0,
    materialRisk: true, reason, ...(missing ? { missing } : {}) })
}
function waiting(m: StationSecurityMission) {
  return m.phase === 'outbound' && m.stage === 'assault' && m.supplyCut === undefined
}
function running(m: StationSecurityMission, host: StationSecurityHost) {
  return !host.held?.(m) && (m.phase === 'returning' || (!m.paused && !waiting(m) && host.ready()))
}
function battleRemaining(m: StationSecurityMission) {
  return Math.max(0, (m.result?.durationMs ?? 0) - m.progressMs)
}
function workSpeed(m: StationSecurityMission, host: StationSecurityHost) {
  if (m.phase !== 'operation' || m.kind === 'clear' || m.cellIndex === undefined || !host.warningOnline(m.cellIndex)) return 1
  return host.factor?.(m.cellIndex, m.kind) ?? 1
}
function remaining(m: StationSecurityMission, host: StationSecurityHost) {
  const battle = battleRemaining(m)
  return battle + workRemaining(m, m.durationMs - battle, workSpeed(m, host))
}
export function stationSecurityNextEventMs(state: StationSecurity, host: StationSecurityHost): number {
  let next = state.raid ? state.raid.result.durationMs - state.raid.progressMs
    : host.frontier ? Infinity : Math.min(...state.sources.filter(source => !source.cleared).map(source => Math.max(0, source.nextRaidMs - state.clockMs)))
  for (const slot of SECURITY_SLOTS) {
    const m = state[slot]
    if (m && running(m, host)) next = Math.min(next, battleRemaining(m) || remaining(m, host))
  }
  return next
}
function reinforced(state: StationSecurity, id: StationSecuritySourceId) {
  return id !== 'ano-abandoned-platform' && active(state, 'ano-abandoned-platform')
}
function missingStock(host: StationSecurityHost, cost: Record<string, number>) {
  return Object.fromEntries(Object.entries(cost).filter(([id, n]) => host.available(id) < n).map(([id, n]) => [id, n - host.available(id)]))
}
function arrive(state: StationSecurity, host: StationSecurityHost, slot: SecuritySlot, m: StationSecurityMission) {
  const reason = checkDuty(state, host, slot)
  if (reason) return abort(state, host, m, reason)
  if (host.frontier && !m.oldOrder && m.kind !== 'clear' && !m.routeGalaxyId) m.onWatch = true
  else if (m.route === 'harbor' && active(state, 'ano-harbor-escort')) m.sourceId = 'ano-harbor-escort'
  const combatSource = m.routeGalaxyId ? 'ano-pirate-post' as const : m.sourceId
  if (combatSource && !m.onWatch) {
    if (!m.routeGalaxyId && !m.drill && !active(state, combatSource)) return abort(state, host, m, 'cleared')
    if (m.routeGalaxyId) {
      const available = m.kind === 'patrol' ? host.routePatrolAvailable?.(m.routeGalaxyId, m.shipIds) : host.routeClearAvailable?.(m.routeGalaxyId)
      if (!available) {
        if (m.kind === 'patrol') host.routePatrolFailed?.(m.routeGalaxyId, 'stock')
        return abort(state, host, m, m.kind === 'patrol' ? 'supplies' : 'source')
      }
    }
    if (!m.routeGalaxyId && !m.supplyCut && reinforced(state, combatSource)) m.reinforced = true
    const result = resultOf(host.resolve([...m.teamIds], combatSource,
      { owned: slot, reinforced: !!m.reinforced, supplyCut: !!m.supplyCut,
        ...(m.routeGalaxyId ? { routeGalaxyId: m.routeGalaxyId } : {}),
        ...(host.frontier && m.kind === 'clear' && !m.drill ? { stronghold: true } : {}) }))
    if (result.missing || !host.take(result.ammoUsed!)) return abort(state, host, m, 'supplies', result.missing ?? missingStock(host, result.ammoUsed!))
    if(m.kind==='clear'&&!m.drill&&!m.routeGalaxyId&&result.destroyed)host.garrisonLoss?.(combatSource,result.destroyed)
    m.result = result
  }
  m.phase = 'operation'; m.progressMs = 0
  m.durationMs = m.kind === 'clear' || m.result?.outcome === 'defeat' ? m.result!.durationMs : SECURITY_WORK_MS
}
function missionBattle(m: StationSecurityMission) {
  const result = m.result
  if (!result) return
  // 空据点保留一次结算边界，不能把这 1 毫秒记入交战与舰员实绩。
  if (m.kind === 'clear' && !m.drill && result.outcome === 'victory' && result.destroyed === 0
    && result.durationMs === 1 && !result.crewEvents?.length && !Object.keys(result.ammoUsed ?? {}).length) return
  return result
}
function complete(state: StationSecurity, host: StationSecurityHost, m: StationSecurityMission) {
  const result = m.result
  const battle = missionBattle(m)
  const victory = !result || result.outcome === 'victory'
  const cutoff = m.stage === 'cutoff'
  const target = state.sources.find(s => s.id === m.sourceId)
  const reward = (!host.frontier || m.oldOrder) && victory && !m.drill && !cutoff ? m.kind === 'escort' ? { ...STATION_SECURITY_ESCORT_REWARD }
    : m.kind === 'clear' ? { ...result!.reward } : { 'part-circuit': 4 } : {}
  if (Object.keys(reward).length) host.settle({ reward: { ...reward } })
  if (victory && target && !m.drill) {
    if (m.kind === 'patrol') target.surveyed = true
    if (m.kind === 'clear' && !cutoff) target.cleared = true
  }
  if (victory && m.routeGalaxyId && !m.drill) {
    if (m.kind === 'patrol') host.routePatrolled?.(m.routeGalaxyId, result!)
    else host.routeCleared?.(m.routeGalaxyId, result!)
  } else if (!victory && m.routeGalaxyId && m.kind === 'patrol' && !m.drill) host.routePatrolFailed?.(m.routeGalaxyId, 'defeat')
  if (cutoff && state.mission2?.jointId === m.id && waiting(state.mission2)) state.mission2.supplyCut = victory
  report(state, { ...missionInfo(m), kind: m.kind, outcome: victory ? 'victory' : 'defeat',
    durationMs: m.elapsedMs ?? m.durationMs, ammoUsed: spent(m, host), reward, experience: m.drill ? 0 : victory ? 20 : 5,
    materialRisk: false, ...(!victory ? { reason: 'defeat' as const } : {}),
    ...(battle ? { battleMs: battle.durationMs } : {}), ...(battle?.crewEvents ? { crewEvents: battle.crewEvents } : {}) })
  m.completed = victory
  returnHome(m, victory ? undefined : 'defeat')
}
function missionBoundary(state: StationSecurity, host: StationSecurityHost, slot: SecuritySlot) {
  const m = state[slot]!
  if (m.phase === 'outbound') arrive(state, host, slot, m)
  else if (m.phase === 'operation') complete(state, host, m)
  else {
    report(state, { ...missionInfo(m), kind: 'returned', durationMs: m.durationMs, ammoUsed: {}, reward: {},
      experience: 0, materialRisk: false, ...(m.reason ? { reason: m.reason } : {}) })
    host.releaseTeams(m.teamIds); delete state[slot]
  }
}
function raidBoundary(state: StationSecurity) {
  const raid = state.raid!, guard = state.guard!
  report(state, { kind: 'raid', sourceId: raid.sourceId, teamIds: [...guard.teamIds], shipIds: [...guard.shipIds], outcome: raid.result.outcome,
    durationMs: raid.result.durationMs, battleMs: raid.result.durationMs, ammoUsed: { ...raid.result.ammoUsed },
    ...(raid.reinforced ? { reinforced: true } : {}), ...(raid.result.crewEvents ? { crewEvents: raid.result.crewEvents } : {}),
    reward: {}, experience: raid.result.outcome === 'victory' ? 10 : 3, materialRisk: false })
  if (raid.result.outcome === 'defeat') { guard.paused = true; harassment(state, raid.sourceId, 'defeat') }
  if (guard.legacyHold) {
    guard.paused = true
    guard.legacyHold.phase = 'guard'
    delete guard.legacyHold.sourceId
  }
  delete state.raid
}
function attack(state: StationSecurity, host: StationSecurityHost, id: StationSecuritySourceId) {
  const guard = state.guard
  if (!guard || guard.paused || !host.ready()) return harassment(state, id, guard?.paused ? 'paused' : !guard ? 'unassigned' : 'facilities')
  const reason = checkDuty(state, host, 'guard')
  if (reason) { guard.paused = true; return harassment(state, id, reason) }
  const support = reinforced(state, id)
  const result = resultOf(host.resolve([...guard.teamIds], id, { owned: 'guard', reinforced: support, supplyCut: false }))
  if (result.missing || !host.take(result.ammoUsed!)) {
    guard.paused = true
    return harassment(state, id, 'supplies', result.missing ?? missingStock(host, result.ammoUsed!))
  }
  state.raid = { sourceId: id, progressMs: 0, result, ...(support ? { reinforced: true } : {}) }
}

/** 同时刻先结任务，再结防守，最后处理来袭；大步和小步共用事件边界。 */
export function advanceStationSecurity(state: StationSecurity, host: StationSecurityHost, deltaMs: number): void {
  if (!integer(deltaMs) || !integer(state.clockMs + deltaMs + STATION_SECURITY_RAID_MS)) throw new Error('Invalid security elapsed time')
  const endMs = state.clockMs + deltaMs
  for (;;) {
    const step = Math.min(endMs - state.clockMs, stationSecurityNextEventMs(state, host))
    for (const slot of SECURITY_SLOTS) {
      const m = state[slot]
      if (!m || !running(m, host)) continue
      const factor = battleRemaining(m) ? 1 : workSpeed(m, host)
      if (m.elapsedMs !== undefined || factor !== 1) m.elapsedMs = (m.elapsedMs ?? m.progressMs) + step
      advanceWork(m, step, factor)
      state.exposure = Math.min(Number.MAX_SAFE_INTEGER, state.exposure + step)
    }
    if (state.raid) state.raid.progressMs += step
    state.clockMs += step
    for (const slot of SECURITY_SLOTS) {
      const m = state[slot]
      if (m && m.progressMs >= m.durationMs) missionBoundary(state, host, slot)
    }
    if (state.raid && state.raid.progressMs === state.raid.result.durationMs) raidBoundary(state)
    for (const source of state.sources) {
      if (state.raid || source.cleared || source.nextRaidMs > state.clockMs) continue
      const exposure = state.exposure - (source.checkedExposure ?? 0)
      source.checkedExposure = state.exposure
      source.nextRaidMs += (Math.floor((state.clockMs - source.nextRaidMs) / STATION_SECURITY_RAID_MS) + 1) * STATION_SECURITY_RAID_MS
      if (host.frontier || exposure < STATION_SECURITY_TRAVEL_MS) continue
      source.raids++
      attack(state, host, source.id)
    }
    if (state.clockMs === endMs && stationSecurityNextEventMs(state, host) > 0) break
  }
}
export function stationSecurityView(state: StationSecurity, host: StationSecurityHost) {
  const snapshot = structuredClone(state)
  const missions = SECURITY_SLOTS.flatMap(slot => {
    const m = snapshot[slot]
    if (!m) return []
    const held = m.legacyHold && m.phase === 'outbound' ? checkDuty(state, host, slot) : undefined
    const blocked = m.phase === 'returning' ? undefined : held ?? (m.paused ? m.reason ?? 'paused' : !host.ready() ? 'facilities' : undefined)
    return [{ ...m, slot, blocked, waiting: waiting(m), remainingMs: remaining(m, host), fighting: !!missionBattle(m) && battleRemaining(m) > 0 }]
  })
  const online = host.warningOnline()
  return { ...snapshot, sources: snapshot.sources.map(source => ({ ...source, reserved: reserved(state, source.id),
    remainingMs: !host.frontier && (online || source.surveyed) && !source.cleared ? Math.max(0, source.nextRaidMs - state.clockMs) : undefined })),
    guardBlocked: state.guard?.legacyHold ? checkDuty(state, host, 'guard') : undefined,
    guardSupplies: state.guard && !state.raid ? host.guardSupplies?.(state.guard.shipIds) : undefined,
    blocked: missions.find(m => m.slot === 'mission')?.blocked, missions, jointReady: host.jointReady?.() ?? true,
    missing: host.frontier ? {} : missingStock(host, STATION_SECURITY_ESCORT_BILL), ready: host.ready(), nextEventMs: stationSecurityNextEventMs(state, host) }
}
