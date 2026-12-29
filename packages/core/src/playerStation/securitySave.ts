import { COMBAT_MAX_SHIPS, LEGACY_SPECIAL_MAX_SHIPS } from '../combat/command/rules'
import { validRemainder } from './adjacency'
import { cleanCrewBattleEvents, type CrewBattleEvent } from './crewBattleEvents'
import { STATION_MAX_CELLS, STATION_MAX_PEOPLE } from './stationLimits'
import { POPULATION_SOURCE_COUNT } from './residentCapacity'
import { siegeEvidence, type SiegeEvidence, type SiegeMark } from './siegeBattle'
import type { SiegeShip } from './siegeBattleFleet'
import {
  SECURITY_SLOTS, SECURITY_TEMPLATES, SECURITY_WORK_MS, SECURITY_REASONS, STATION_SECURITY_JOB_MS,
  STATION_SECURITY_RAID_MS, STATION_SECURITY_REPORT_LIMIT, STATION_SECURITY_SOURCES, STATION_SECURITY_TRAVEL_MS,
  createStationSecurity, identity, integer, minimumSecurityOperationMs, missionKind, sourceId, type Deployment, type StationSecurity, type StationSecurityHost,
  type LegacySecurityHold, type StationSecurityMission, type StationSecurityReason, type StationSecurityReport, type StationSecurityResult, type StationSecuritySourceId,
} from './securityModel'

const invalid = (): never => { throw new Error('Invalid station security snapshot') }
const reasons: readonly string[] = SECURITY_REASONS
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)
  && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)
function fields(value: unknown, keys: string): asserts value is Record<string, unknown> {
  if (!record(value) || Object.keys(value).some(key => !keys.split(' ').includes(key))) throw new Error('Invalid station security snapshot')
}
function bill(value: unknown): Record<string, number> {
  if (!record(value) || Object.keys(value).length > 64) throw new Error('Invalid security bill')
  const copy: Record<string, number> = {}
  for (const [id, n] of Object.entries(value)) {
    if (!identity(id) || ['__proto__', 'constructor', 'prototype'].includes(id) || !integer(n, 1_000_000_000)) throw new Error('Invalid security bill')
    if (n > 0) copy[id] = n
  }
  return copy
}
function list(raw: unknown, min = 1): string[] {
  if (!Array.isArray(raw) || raw.length < min || raw.length > COMBAT_MAX_SHIPS || !Array.from(raw).every(identity)
    || new Set(raw).size !== raw.length) return invalid()
  return [...raw]
}
function events(raw: unknown, duration: number): CrewBattleEvent[] {
  const rows = cleanCrewBattleEvents(raw)
  if (!Array.isArray(raw) || rows.length !== raw.length || rows.some(e => e.atMs > duration)) return invalid()
  for (const row of raw) fields(row, 'skillId teamId shipId targetShipId atMs amount count masteryCount')
  return rows
}
function checkEvents(rows: CrewBattleEvent[] | undefined, entry: Pick<Deployment, 'teamIds' | 'shipIds'>) {
  if (rows?.some(e => entry.shipIds[entry.teamIds.indexOf(e.teamId)] !== e.shipId || !entry.shipIds.includes(e.targetShipId))) invalid()
}
const finiteHp = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1_000_000_000
function siegeShip(raw: unknown): SiegeShip {
  fields(raw, 'shipId s a h weapons drones credits dcUsed supplyHeld guidanceMs cover')
  if (!identity(raw.shipId) || !finiteHp(raw.s) || !finiteHp(raw.a) || !finiteHp(raw.h) || !raw.h && (raw.s || raw.a)
    || !Array.isArray(raw.weapons) || raw.weapons.length > 128 || !Array.from(raw.weapons).every(finiteHp)
    || raw.dcUsed !== undefined && raw.dcUsed !== true || raw.supplyHeld !== undefined && raw.supplyHeld !== true) return invalid()
  const saved: SiegeShip = { shipId: raw.shipId, s: raw.s, a: raw.a, h: raw.h, weapons: [...raw.weapons] }
  if (raw.drones !== undefined) {
    if (!Array.isArray(raw.drones) || raw.drones.length > saved.weapons.length) return invalid()
    const seen = new Set<number>()
    saved.drones = []
    for (const d of raw.drones) {
      fields(d, 'index artId s a h')
      if (!integer(d.index, saved.weapons.length - 1) || seen.has(d.index) || !identity(d.artId)
        || !finiteHp(d.s) || !finiteHp(d.a) || !finiteHp(d.h) || !d.h && (d.s || d.a)) return invalid()
      seen.add(d.index)
      saved.drones.push({ index: d.index, artId: d.artId, s: d.s, a: d.a, h: d.h })
    }
  }
  if (raw.credits !== undefined) {
    if (!record(raw.credits) || Object.keys(raw.credits).length > saved.weapons.length) return invalid()
    saved.credits = {}
    for (const [key, n] of Object.entries(raw.credits)) {
      if (!/^(0|[1-9]\d{0,2}):(kinetic|explosive|plasma)$/.test(key) || Number(key.split(':')[0]) >= saved.weapons.length
        || !finiteHp(n) || n === 0 || n >= 1) return invalid()
      saved.credits[key] = n
    }
  }
  if (raw.dcUsed) saved.dcUsed = true
  if (raw.supplyHeld) saved.supplyHeld = true
  if (raw.guidanceMs !== undefined) {
    if (!integer(raw.guidanceMs, 100 * SECURITY_WORK_MS)) return invalid()
    saved.guidanceMs = raw.guidanceMs
  }
  if (raw.cover !== undefined) {
    fields(raw.cover, 'target elapsedMs')
    if (!identity(raw.cover.target) || raw.cover.target === saved.shipId || !integer(raw.cover.elapsedMs, 100 * SECURITY_WORK_MS)) return invalid()
    saved.cover = { target: raw.cover.target, elapsedMs: raw.cover.elapsedMs }
  }
  return saved
}
function siegeMark(raw: unknown): SiegeMark {
  fields(raw, 'role hitMs killedMs completedMs')
  const { role, hitMs, killedMs, completedMs } = raw
  if (role !== 'lander' && role !== 'pickup' && role !== 'saboteur' && role !== 'siege' && role !== 'jammer' && role !== 'flagship' && role !== 'relay') return invalid()
  if (hitMs !== undefined && !integer(hitMs, SECURITY_WORK_MS) || killedMs !== undefined && !integer(killedMs, SECURITY_WORK_MS)
    || completedMs !== undefined && !integer(completedMs, SECURITY_WORK_MS)) return invalid()
  const deadline = role === 'jammer' ? 30_000 : role === 'siege' ? 90_000
    : role === 'lander' || role === 'saboteur' ? 60_000 : undefined
  if (hitMs !== undefined && hitMs > (killedMs ?? completedMs ?? SECURITY_WORK_MS)
    || killedMs !== undefined && deadline !== undefined && killedMs > deadline) return invalid()
  const partial = role === 'siege' && killedMs !== undefined && killedMs > 60_000
  if (completedMs !== (partial ? 60_000 : killedMs === undefined ? deadline : undefined)) return invalid()
  return { role, ...(hitMs !== undefined && { hitMs }), ...(killedMs !== undefined && { killedMs }),
    ...(completedMs !== undefined && { completedMs }) }
}
export function cleanSiegeEvidence(value: unknown): SiegeEvidence {
  fields(value, 'landed light heavy flagship relay disabled fleet targets endAt')
  if (!Array.isArray(value.fleet) || value.fleet.length > COMBAT_MAX_SHIPS ||
    !Array.isArray(value.targets) || value.targets.length > 2) return invalid()
  const fleet = Array.from(value.fleet, siegeShip), targets = Array.from(value.targets, siegeMark)
  const ids = new Set(fleet.map(s => s.shipId))
  if (ids.size !== fleet.length || fleet.filter(s => s.cover).length > 1 || fleet.some(s => s.cover && !ids.has(s.cover.target))
    || targets.length === 2 && !['lander,lander', 'pickup,pickup', 'jammer,jammer', 'siege,jammer'].includes(targets.map(t => t.role).join(','))) return invalid()
  const evidence = siegeEvidence(fleet, targets), disabled = list(value.disabled, 0)
  if (value.endAt !== undefined) {
    if (!integer(value.endAt)) return invalid()
    evidence.endAt = value.endAt
  }
  if (disabled.length !== evidence.disabled.length || disabled.some((id, i) => id !== evidence.disabled[i])
    || value.landed !== evidence.landed || value.light !== evidence.light || value.heavy !== evidence.heavy
    || value.flagship !== evidence.flagship || value.relay !== evidence.relay) return invalid()
  return evidence
}
export function resultOf(value: unknown): StationSecurityResult {
  fields(value, 'outcome durationMs ammoUsed reward crewEvents missing objective destroyed siege')
  if (value.objective !== undefined && typeof value.objective !== 'boolean' || value.destroyed !== undefined && !integer(value.destroyed, 36)) return invalid()
  if ((value.outcome !== 'victory' && value.outcome !== 'defeat') || !integer(value.durationMs, SECURITY_WORK_MS) || value.durationMs < 1) return invalid()
  const siege = value.siege === undefined ? undefined : cleanSiegeEvidence(value.siege)
  const duration = value.durationMs
  if (siege && (!siege.fleet.length || value.missing || !integer(value.destroyed, 12)
    || siege.targets.filter(t => t.killedMs !== undefined).length > value.destroyed
    || siege.targets.length && value.objective !== undefined && value.objective !== (siege.targets[0].killedMs !== undefined)
    || siege.targets.some(t => Math.max(t.hitMs ?? 0, t.killedMs ?? 0, t.completedMs ?? 0) > duration))) return invalid()
  return { outcome: value.outcome, durationMs: value.durationMs, ammoUsed: bill(value.ammoUsed ?? {}), reward: bill(value.reward),
    ...(siege && { siege }),
    ...(value.objective !== undefined ? { objective: value.objective } : {}),
    ...(value.destroyed !== undefined ? { destroyed: value.destroyed } : {}),
    ...(value.crewEvents !== undefined ? { crewEvents: events(value.crewEvents, value.durationMs) } : {}),
    ...(value.missing !== undefined ? { missing: bill(value.missing) } : {}) }
}

function details(raw: Record<string, unknown>, missionId: number | undefined) {
  const { stage, jointId, route, routeGalaxyId, drill, supplyCut, reinforced } = raw
  const result: Pick<StationSecurityMission, 'route' | 'routeGalaxyId' | 'stage' | 'jointId' | 'drill' | 'supplyCut' | 'reinforced' | 'interdict'> = {}
  if (routeGalaxyId !== undefined) {
    if (!identity(routeGalaxyId) || raw.kind !== 'clear' && raw.kind !== 'returned' || raw.sourceId !== undefined
      || stage !== undefined || jointId !== undefined || route !== undefined || drill !== undefined || supplyCut !== undefined || reinforced !== undefined) return invalid()
    result.routeGalaxyId = routeGalaxyId
  }
  if (raw.interdict !== undefined) {
    if (raw.interdict !== true || raw.kind !== 'patrol' && raw.kind !== 'returned' || raw.sourceId !== 'ano-pirate-post'
      || raw.oldOrder || raw.result || route || stage || drill || reinforced || !missionId) return invalid()
    result.interdict = true
  }
  if (route !== undefined) {
    if ((route !== 'local' && route !== 'harbor') || (raw.kind !== 'escort' && raw.kind !== 'returned')) return invalid()
    result.route = route
  }
  if (stage !== undefined) {
    if ((stage !== 'cutoff' && stage !== 'assault') || !missionId || !integer(jointId) || jointId === 0
      || missionId !== jointId + (stage === 'assault' ? 1 : 0) || (raw.kind !== 'clear' && raw.kind !== 'returned')) return invalid()
    result.stage = stage; result.jointId = jointId
  } else if (jointId !== undefined || drill !== undefined) return invalid()
  if (drill !== undefined) {
    if (drill !== true) return invalid()
    result.drill = true
  }
  if (supplyCut !== undefined) {
    if (stage !== 'assault' || typeof supplyCut !== 'boolean') return invalid()
    result.supplyCut = supplyCut
  }
  if (reinforced !== undefined) {
    if (reinforced !== true || supplyCut || !sourceId(raw.sourceId) || raw.sourceId === 'ano-abandoned-platform') return invalid()
    result.reinforced = true
  }
  return result
}

function legacyShape(entry: Deployment, mission?: StationSecurityMission, raid?: StationSecurity['raid']): LegacySecurityHold {
  if (entry.shipIds.length > LEGACY_SPECIAL_MAX_SHIPS || mission?.route || mission?.stage || mission?.cellIndex !== undefined
    || mission?.reinforced || mission?.result?.crewEvents || raid?.reinforced || raid?.result.crewEvents) return invalid()
  const source = mission?.sourceId ?? raid?.sourceId
  return { teamIds: [...entry.teamIds], shipIds: [...entry.shipIds], kind: mission?.kind ?? 'guard',
    phase: mission?.phase ?? (raid ? 'raid' : 'guard'), ...(mission && { missionId: mission.id }), ...(source && { sourceId: source }) }
}

// 宿主也使用同一组约束。旧账只可沿原阶段结清，不能转给另一队或补造交战阶段。
export function checkedLegacyHold(raw: unknown, entry: Deployment, mission?: StationSecurityMission, raid?: StationSecurity['raid']) {
  fields(raw, 'teamIds shipIds kind phase missionId sourceId resume')
  const hold = legacyShape(entry, mission, raid)
  const mustPause = hold.phase === 'outbound' || hold.phase === 'guard'
  const matches = (value: unknown, ids: string[]) => Array.isArray(value) && value.length === ids.length && ids.every((id, i) => id === value[i])
  if (entry.shipIds.length < 2 || !matches(raw.teamIds, hold.teamIds) || !matches(raw.shipIds, hold.shipIds)
    || raw.kind !== hold.kind || raw.phase !== hold.phase || raw.missionId !== hold.missionId || raw.sourceId !== hold.sourceId
    || mustPause && !entry.paused || raw.resume !== undefined && (!mustPause || raw.resume !== true)) return invalid()
  if (raw.resume) hold.resume = true
  return hold
}

// 安全子账在两版中都是 v1。只有整站版本为 1 时才迁移旧编制，首次核算前冻结新的出击。
function restoreLegacy(entry: Deployment, raw: unknown, old: boolean, mission?: StationSecurityMission, raid?: StationSecurity['raid']) {
  if (!old) {
    if (raw !== undefined) entry.legacyHold = checkedLegacyHold(raw, entry, mission, raid)
    return
  }
  if (raw !== undefined) return invalid()
  const hold = legacyShape(entry, mission, raid)
  if (entry.shipIds.length === 1) return
  if (!entry.paused && (hold.phase === 'outbound' || hold.phase === 'guard')) {
    hold.resume = true
    entry.paused = true
  }
  entry.legacyHold = hold
}

/** 只清洗本域；人员唯一性与其他岗位的船锁仍须宿主在整档装载事务中核对。 */
export function cleanStationSecurity(value: unknown, host?: Pick<StationSecurityHost, 'team'>, stationVersion: 1 | 2 = 2): StationSecurity {
  fields(value, 'version clockMs sequence sources guard mission mission2 templates raid reports exposure')
  const old = stationVersion === 1
  if (old && (value.mission2 !== undefined || value.templates !== undefined)) return invalid()
  if (value.version !== 1 || !integer(value.clockMs, Number.MAX_SAFE_INTEGER - STATION_SECURITY_RAID_MS) || !integer(value.sequence)
    || !integer(value.exposure) || value.exposure > 2 * value.clockMs || !Array.isArray(value.sources) || value.sources.length !== 3
    || !Array.isArray(value.reports) || value.reports.length > STATION_SECURITY_REPORT_LIMIT) return invalid()
  const state = createStationSecurity()
  state.clockMs = value.clockMs; state.sequence = value.sequence; state.exposure = value.exposure
  state.sources = value.sources.map((raw, index) => {
    fields(raw, 'id nameId cleared nextRaidMs raids surveyed checkedExposure')
    const source = STATION_SECURITY_SOURCES[index]!
    if (raw.id !== source.id || raw.nameId !== source.nameId || typeof raw.cleared !== 'boolean' || !integer(raw.nextRaidMs)
      || raw.nextRaidMs < STATION_SECURITY_RAID_MS || raw.nextRaidMs % STATION_SECURITY_RAID_MS !== 0 || !integer(raw.raids)
      || raw.raids > Math.floor(state.clockMs / STATION_SECURITY_RAID_MS) || raw.nextRaidMs > state.clockMs + STATION_SECURITY_RAID_MS) return invalid()
    if (raw.surveyed !== undefined && (old || raw.surveyed !== true)) return invalid()
    if (raw.checkedExposure !== undefined && (!integer(raw.checkedExposure, state.exposure)
      || raw.nextRaidMs === STATION_SECURITY_RAID_MS && raw.checkedExposure > 0)) return invalid()
    const checkedExposure = raw.checkedExposure ?? (raw.nextRaidMs > STATION_SECURITY_RAID_MS
      && raw.nextRaidMs > state.clockMs && !raw.cleared ? state.exposure : undefined)
    return { ...source, cleared: raw.cleared, nextRaidMs: raw.nextRaidMs, raids: raw.raids, ...(raw.surveyed ? { surveyed: true } : {}),
      ...(checkedExposure !== undefined ? { checkedExposure } : {}) }
  })
  if (value.templates !== undefined) {
    if (!Array.isArray(value.templates) || value.templates.length > SECURITY_TEMPLATES.length) return invalid()
    const slots = new Set<number>()
    state.templates = value.templates.map(raw => {
      fields(raw, 'slot teamIds shipIds')
      const teamIds = list(raw.teamIds), shipIds = list(raw.shipIds)
      if (!integer(raw.slot, SECURITY_TEMPLATES.length - 1) || slots.has(raw.slot) || teamIds.length !== shipIds.length) return invalid()
      slots.add(raw.slot)
      return { slot: raw.slot, teamIds, shipIds }
    })
  }
  const teams = new Set<string>(), ships = new Set<string>(), members = new Set<number>()
  const cleanDeployment = (raw: Record<string, unknown>): Deployment => {
    if (!Array.isArray(raw.teamIds) || raw.teamIds.length < 1 || raw.teamIds.length > COMBAT_MAX_SHIPS || !Array.isArray(raw.shipIds)
      || raw.shipIds.length !== raw.teamIds.length || typeof raw.paused !== 'boolean') return invalid()
    const limit = old || raw.legacyHold !== undefined ? POPULATION_SOURCE_COUNT : STATION_MAX_PEOPLE
    for (let i = 0; i < raw.teamIds.length; i++) {
      const id = raw.teamIds[i], ship = raw.shipIds[i]
      if (!identity(id) || !identity(ship) || teams.has(id) || ships.has(ship)) return invalid()
      const team = host?.team(id)
      if (host && team?.shipId !== ship) return invalid()
      for (const member of team?.memberIds ?? []) {
        if (!integer(member, limit - 1) || members.has(member)) return invalid()
        members.add(member)
      }
      teams.add(id); ships.add(ship)
    }
    return { teamIds: [...raw.teamIds] as string[], shipIds: [...raw.shipIds] as string[], paused: raw.paused }
  }
  if (value.guard !== undefined) {
    fields(value.guard, 'teamIds shipIds paused legacyHold'); state.guard = cleanDeployment(value.guard)
  }
  for (const slot of SECURITY_SLOTS) {
    const raw = value[slot]
    if (raw === undefined) continue
    fields(raw, 'teamIds shipIds paused id sourceId routeGalaxyId kind phase progressMs durationMs stopped reason result completed cellIndex remainder elapsedMs route stage jointId drill supplyCut reinforced legacyHold onWatch oldOrder interdict')
    if (!integer(raw.id, state.sequence) || raw.id < 1 || !missionKind(raw.kind) || !['outbound', 'operation', 'returning'].includes(String(raw.phase))
      || !integer(raw.durationMs, STATION_SECURITY_JOB_MS) || raw.durationMs < 1 || !integer(raw.progressMs, raw.durationMs - 1)
      || typeof raw.stopped !== 'boolean' || typeof raw.completed !== 'boolean' || (raw.reason !== undefined && !reasons.includes(String(raw.reason)))
      || (raw.kind === 'escort' ? raw.sourceId !== undefined && (raw.sourceId !== 'ano-harbor-escort' || raw.route !== 'harbor') : raw.routeGalaxyId === undefined && !sourceId(raw.sourceId))) return invalid()
    const phase = raw.phase as StationSecurityMission['phase']
    if ((raw.stopped || raw.completed) && phase !== 'returning') return invalid()
    if (raw.kind === 'escort' && raw.route && raw.completed && (raw.stopped || raw.reason !== undefined)) return invalid()
    if (raw.interdict && !state.sources[1].surveyed) return invalid()
    if (raw.oldOrder!==undefined&&(raw.oldOrder!==true||raw.onWatch||phase==='returning'||raw.kind!=='escort'&&phase!=='operation'))return invalid()
    if (raw.onWatch!==undefined && (raw.onWatch!==true||phase!=='operation'||raw.kind==='clear'||raw.result!==undefined||raw.kind==='escort'&&raw.sourceId))return invalid()
    if (!raw.onWatch && phase === 'operation' && raw.route === 'harbor' && !raw.sourceId && !state.sources[0].cleared) return invalid()
    if (phase === 'returning' && (raw.paused || raw.durationMs > STATION_SECURITY_TRAVEL_MS || raw.result !== undefined)) return invalid()
    if (phase === 'outbound' && (raw.durationMs !== STATION_SECURITY_TRAVEL_MS || raw.result !== undefined || raw.reinforced
      || raw.kind === 'escort' && raw.sourceId !== undefined)) return invalid()
    const result = raw.result === undefined ? undefined : resultOf(raw.result)
    if (result?.missing || phase === 'operation' && (((!!raw.sourceId || !!raw.routeGalaxyId) && !raw.onWatch) !== !!result || raw.durationMs !== (raw.kind === 'clear' || result?.outcome === 'defeat'
      ? result!.durationMs : SECURITY_WORK_MS))) return invalid()
    if (raw.kind !== 'escort' && phase !== 'returning' && !raw.drill && raw.sourceId !== undefined && state.sources.find(source => source.id === raw.sourceId)!.cleared) return invalid()
    if (raw.drill && state.sources.some(s => !s.cleared)) return invalid()
    if (raw.cellIndex !== undefined && (!integer(raw.cellIndex, STATION_MAX_CELLS - 1) || raw.kind === 'clear')) return invalid()
    if (!validRemainder(raw.remainder) || (raw.remainder !== undefined && raw.elapsedMs === undefined)) return invalid()
    if (raw.elapsedMs !== undefined && (!integer(raw.elapsedMs, raw.progressMs) || raw.cellIndex === undefined || phase !== 'operation'
      || raw.elapsedMs < minimumSecurityOperationMs(raw.progressMs, result?.durationMs))) return invalid()
    const mission: StationSecurityMission = { ...cleanDeployment(raw), ...details(raw, raw.id), ...(raw.oldOrder===true && {oldOrder:true as const}), ...(raw.onWatch===true && {onWatch:true as const}), id: raw.id, kind: raw.kind, phase,
      durationMs: raw.durationMs, progressMs: raw.progressMs, stopped: raw.stopped, completed: raw.completed,
      ...(sourceId(raw.sourceId) ? { sourceId: raw.sourceId } : {}),
      ...(raw.reason ? { reason: raw.reason as StationSecurityReason } : {}), ...(result ? { result } : {}) }
    if (raw.cellIndex !== undefined) mission.cellIndex = raw.cellIndex
    if (raw.elapsedMs !== undefined) mission.elapsedMs = raw.elapsedMs
    if (typeof raw.remainder === 'number') mission.remainder = raw.remainder
    if (mission.stage && mission.stage !== (slot === 'mission' ? 'cutoff' : 'assault')) return invalid()
    checkEvents(result?.crewEvents, mission)
    if (slot === 'mission') restoreLegacy(mission, raw.legacyHold, old, mission)
    else if (raw.legacyHold !== undefined) return invalid()
    state[slot] = mission
  }
  const a = state.mission, b = state.mission2
  if (a && b && (a.id === b.id || a.phase !== 'returning' && b.phase !== 'returning' && a.kind !== 'escort'
    && b.kind !== 'escort' && a.sourceId === b.sourceId && (a.stage !== 'cutoff' || a.jointId !== b.jointId))) return invalid()
  if (a?.stage === 'cutoff' && a.phase !== 'returning' && (!b || b.jointId !== a.id || b.sourceId !== a.sourceId
    || b.drill !== a.drill || b.phase !== 'outbound' || b.supplyCut !== undefined)) return invalid()
  if (b?.stage === 'assault' && b.phase !== 'returning' && b.supplyCut === undefined
    && (!a || a.phase === 'returning' || a.stage !== 'cutoff' || b.jointId !== a.id || b.phase !== 'outbound' || b.progressMs)) return invalid()
  if (a?.stage === 'cutoff' && a.id === b?.jointId && b.phase !== 'returning' && a.phase === 'returning'
    && (a.sourceId !== b.sourceId || a.drill !== b.drill || a.completed !== b.supplyCut)) return invalid()
  if (value.raid !== undefined) {
    const raw = value.raid
    fields(raw, 'sourceId progressMs result reinforced')
    const result = resultOf(raw.result)
    const source = state.sources.find(source => source.id === raw.sourceId)
    if (!state.guard || state.guard.paused || !sourceId(raw.sourceId) || !integer(raw.progressMs, result.durationMs - 1)
      || !source || source.raids < 1 || source.nextRaidMs <= state.clockMs) return invalid()
    if (result.missing || (raw.reinforced !== undefined && (raw.reinforced !== true || raw.sourceId === 'ano-abandoned-platform'))) return invalid()
    checkEvents(result.crewEvents, state.guard)
    state.raid = { sourceId: raw.sourceId, progressMs: raw.progressMs, result, ...(raw.reinforced ? { reinforced: true } : {}) }
  }
  if (state.guard && record(value.guard)) restoreLegacy(state.guard, value.guard.legacyHold, old, undefined, state.raid)
  if (!state.raid && state.sources.some(source => !source.cleared && source.nextRaidMs <= state.clockMs)) return invalid()
  let previous = 0, previousClock = 0
  const clearedReports = new Set<string>()
  state.reports = value.reports.map(raw => {
    fields(raw, 'id clockMs kind missionId sourceId teamIds outcome durationMs ammoUsed reward experience materialRisk reason shipIds crewEvents battleMs missing route routeGalaxyId jointId stage drill supplyCut reinforced interdict')
    if (!integer(raw.id, state.sequence) || raw.id <= previous || raw.id === a?.id || raw.id === b?.id || !integer(raw.clockMs, state.clockMs) || raw.clockMs < previousClock
      || !['patrol', 'clear', 'escort', 'raid', 'harassment', 'returned'].includes(String(raw.kind)) || !Array.isArray(raw.teamIds)
      || raw.teamIds.length > COMBAT_MAX_SHIPS || !Array.from(raw.teamIds).every(identity) || new Set(raw.teamIds).size !== raw.teamIds.length
      || (raw.sourceId !== undefined && !sourceId(raw.sourceId)) || (raw.missionId !== undefined && (!integer(raw.missionId, raw.id - 1) || raw.missionId < 1))
      || (raw.outcome !== undefined && raw.outcome !== 'victory' && raw.outcome !== 'defeat') || !integer(raw.durationMs, STATION_SECURITY_JOB_MS)
      || !integer(raw.experience, 20) || typeof raw.materialRisk !== 'boolean' || (raw.reason !== undefined && !reasons.includes(String(raw.reason)))) return invalid()
    const reward = bill(raw.reward), ammoUsed = bill(raw.ammoUsed)
    const extra = details(raw, raw.missionId as number | undefined)
    const shipIds = raw.shipIds === undefined ? undefined : list(raw.shipIds)
    if (shipIds && shipIds.length !== raw.teamIds.length) return invalid()
    if (raw.battleMs !== undefined && (!shipIds || !raw.outcome || raw.sourceId !== undefined && !sourceId(raw.sourceId)
      || raw.sourceId === undefined && raw.routeGalaxyId === undefined || !integer(raw.battleMs, raw.durationMs) || raw.battleMs < 1)) return invalid()
    const crewEvents = raw.crewEvents === undefined ? undefined : events(raw.crewEvents, raw.battleMs as number)
    if (crewEvents) {
      if (!shipIds || !raw.battleMs) return invalid()
      checkEvents(crewEvents, { teamIds: raw.teamIds as string[], shipIds })
    }
    if (raw.missing !== undefined && raw.reason !== 'supplies') return invalid()
    if ((extra.stage === 'cutoff' || extra.drill || extra.interdict) && Object.keys(reward).length) return invalid()
    if (raw.kind === 'harassment') {
      if (!sourceId(raw.sourceId) || raw.teamIds.length !== 0 || raw.missionId !== undefined || raw.outcome !== undefined
        || raw.durationMs !== 0 || raw.experience !== 0 || !raw.materialRisk || Object.keys(reward).length || Object.keys(ammoUsed).length) return invalid()
    } else {
      if (raw.teamIds.length === 0 || raw.materialRisk) return invalid()
      if (raw.kind === 'raid') {
        if (!sourceId(raw.sourceId) || raw.missionId !== undefined || !raw.outcome || Object.keys(reward).length
          || raw.experience !== (raw.outcome === 'victory' ? 10 : 3)) return invalid()
      } else {
        if (raw.missionId === undefined || (raw.kind === 'escort' ? raw.sourceId !== undefined && (raw.sourceId !== 'ano-harbor-escort' || raw.route !== 'harbor') : raw.kind !== 'returned' && raw.sourceId === undefined && raw.routeGalaxyId === undefined)) return invalid()
        if (raw.kind === 'returned') {
          if (raw.outcome !== undefined || raw.experience !== 0 || Object.keys(reward).length || Object.keys(ammoUsed).length) return invalid()
        } else if (raw.reason && raw.reason !== 'defeat') {
          if (raw.outcome !== undefined || raw.experience !== 0 || Object.keys(reward).length) return invalid()
        } else if (!raw.outcome || raw.experience !== (extra.drill ? 0 : raw.outcome === 'victory' ? 20 : 5)
          || (raw.outcome === 'defeat' && Object.keys(reward).length)) return invalid()
      }
    }
    if (raw.kind === 'clear' && raw.outcome === 'victory' && extra.stage !== 'cutoff' && !extra.drill && raw.routeGalaxyId === undefined) {
      if (clearedReports.has(String(raw.sourceId)) || !state.sources.find(source => source.id === raw.sourceId)!.cleared) return invalid()
      clearedReports.add(String(raw.sourceId))
    }
    previous = raw.id; previousClock = raw.clockMs
    return { id: raw.id, clockMs: raw.clockMs, kind: raw.kind as StationSecurityReport['kind'], teamIds: [...raw.teamIds], durationMs: raw.durationMs,
      ...extra, ...(shipIds ? { shipIds } : {}), ...(crewEvents ? { crewEvents } : {}),
      ...(raw.battleMs !== undefined ? { battleMs: raw.battleMs } : {}), ...(raw.missing !== undefined ? { missing: bill(raw.missing) } : {}),
      ammoUsed, reward, experience: raw.experience, materialRisk: raw.materialRisk,
      ...(raw.sourceId ? { sourceId: raw.sourceId as StationSecuritySourceId } : {}), ...(raw.missionId ? { missionId: raw.missionId as number } : {}),
      ...(raw.outcome ? { outcome: raw.outcome as 'victory' | 'defeat' } : {}), ...(raw.reason ? { reason: raw.reason as StationSecurityReason } : {}) }
  })
  if (b?.stage === 'assault' && b.supplyCut !== undefined) {
    const lead = state.reports.find(r => r.missionId === b.jointId && r.stage === 'cutoff' && r.kind === 'clear')
    if (lead && (lead.sourceId !== b.sourceId || lead.drill !== b.drill || (lead.outcome === 'victory') !== b.supplyCut)) return invalid()
    if (!lead && state.reports.length < STATION_SECURITY_REPORT_LIMIT) return invalid()
  }
  return state
}
