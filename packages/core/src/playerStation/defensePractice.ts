import { startFleetBattleFor } from '../combat/startFleet'
import { sparFleets } from '../combat/spar'
import { stationBattleCrew } from './crewBattle'
import type { PlayerStationGameRuntime as Runtime } from './gameRuntime'
import { securitySnapshot, stationGuardSupplies, stationSecurityResolve } from './gameShips'
import { researchCompleted } from './research'
import { stationSecurityPreview } from './security'
import { recentWaves, wavePositions, type ReplayWave } from './defenseModel'
import { waveScale, waveSizes } from './siegeWarModel'
import { PIRATE_WAVES } from './pirateDirectorFleet'

export type PracticeGroup = { key: string; teamIds: string[]; shipIds: string[] }
type CaseSource = 'battle' | 'drill' | 'saved' | 'sample'
export type PracticeCase = { key: string; total: number } & (
  { source: CaseSource; order: ReplayWave } |
  { source: 'raid'; action: number; wave: number; sourceId: string; at: number })

export function practiceGroups(rt: Runtime) {
  const { g } = rt, { security, siege } = g
  const rows: PracticeGroup[] = []
  if (!g.active || !g.station.built || siege.critical || !researchCompleted(g.research, 'station-replay')) return rows
  const guard = security.guard
  if (guard && !guard.legacyHold && !security.raid && g.frontier.battle?.post !== 'guard'
    && !guard.shipIds.some(id => Object.hasOwn(siege.disabled, id))
    && rt.securityHost.budget?.(guard.shipIds, 'guard').ok) {
    rows.push({ key: 'guard', teamIds: [...guard.teamIds], shipIds: [...guard.shipIds] })
  }
  function add(key: string, ids: string[], expected?: string[]) {
    const result = stationSecurityPreview(security, rt.securityHost, ids)
    if (!result.ok || expected && (expected.length !== result.entry.shipIds.length ||
      expected.some((id, i) => result.entry.shipIds[i] !== id))) return
    rows.push({ key, teamIds: result.entry.teamIds, shipIds: result.entry.shipIds })
  }
  for (const t of security.templates ?? []) add('slot-' + t.slot, t.teamIds, t.shipIds)
  if (siege.orders.reserve.length) add('reserve', siege.orders.reserve)
  for (const t of g.crew.teams) if (!t.archived && t.activity === 'idle') add('team-' + t.id, [t.id])
  return rows
}

const samples = (['near', 'final'] as const).flatMap(line => wavePositions(line).map(p =>
  ({ ...p, scale: waveScale(p.line, p.round, 3) })))

export function practiceCases(rt: Runtime) {
  const { g } = rt, rows: PracticeCase[] = []
  if (!g.active || !g.station.built || !researchCompleted(g.research, 'station-replay')) return rows
  function add(source: CaseSource, list?: ReplayWave[]) {
    for (const order of list ?? []) rows.push({ source, order: { ...order },
      key: [source, order.line, order.round, order.wave, order.scale].join('/'), total: waveSizes(order.line)[order.wave] })
  }
  add('drill', recentWaves(g))
  add('saved', g.siege.drillWaves)
  add('battle', g.siege.battleWaves)
  for (const r of g.frontier.reports) {
    const wave = r.waves - 1, sourceId = g.security.sources[r.source]?.id
    if (sourceId && ['victory', 'defeat', 'intercepted'].includes(r.outcome) && PIRATE_WAVES[r.action]?.[wave] === r.ships)
      rows.push({ key: 'raid/' + r.id, source: 'raid', sourceId, wave, action: r.action, at: r.at, total: r.ships })
  }
  add('sample', samples)
  return rows
}

function practiceCopy(rt: Runtime, group: PracticeGroup) {
  const state = structuredClone(rt.state)
  delete state.workBoost
  state.rng = { seed: 1, count: 0 }
  const { shipIds } = group
  const { need, plans } = stationGuardSupplies(state, rt.ctx, shipIds)
  // 在补发演习弹前锁定逐舰预装，避免补给后抢走另一舰已经选中的弹种。
  for (const id of shipIds) {
    const ship = state.fleet[id]
    ship.ammoPref = { ...ship.ammoPref, ...plans[id] }
  }
  for (const [id, n] of Object.entries(need)) state.warehouse.items[id] = Math.max(n, state.warehouse.items[id] ?? 0)
  return state
}

export function replayWave(rt: Runtime, groupKey: string, caseKey: string) {
  const group = practiceGroups(rt).find(row => row.key === groupKey)
  const sample = practiceCases(rt).find(row => row.key === caseKey)
  if (!group || !sample) return
  const state = practiceCopy(rt, group)
  const source = sample.source === 'raid' ? sample.sourceId : 'ano-abandoned-platform'
  const owned = group.key === 'guard' ? 'guard' : undefined
  const options = sample.source === 'raid' ? { pirate: { action: sample.action, wave: sample.wave } } : { siege: sample.order }
  const result = stationSecurityResolve(state, rt.ctx, group.shipIds, source, {},
    { ...options, owned, reinforced: false, supplyCut: false })
  if (result.missing) return
  const ammo = Object.entries(result.ammoUsed ?? {}).reduce((n, [id, count]) => n + (rt.ctx.items.get(id)?.kind === 'ammo' ? count : 0), 0)
  return { outcome: result.outcome, destroyed: result.destroyed ?? 0, durationMs: result.durationMs, total: sample.total,
    ammo, events: result.crewEvents ?? [], targets: result.siege?.targets ?? [], disabled: result.siege?.disabled ?? [] }
}

function sparSide(rt: Runtime, group: PracticeGroup) {
  const { shipIds } = group, { ctx } = rt
  const copy = practiceCopy(rt, group)
  const crew = stationBattleCrew(copy, shipIds)
  const { plans, missing } = stationGuardSupplies(copy, ctx, shipIds, crew)
  if (Object.keys(missing).length) return
  const state = securitySnapshot(copy, ctx, shipIds, plans)
  const battle = startFleetBattleFor(state, ctx, shipIds, 'ano-abandoned-platform', 0, undefined, undefined,
    undefined, false, 1, undefined, crew)
  if (battle?.myFleet?.length === shipIds.length) return { state, battle }
}

export function sparGroups(rt: Runtime, leftKey: string, rightKey: string) {
  if (!researchCompleted(rt.g.research, 'station-spar')) return
  const groups = practiceGroups(rt)
  const left = groups.find(g => g.key === leftKey), right = groups.find(g => g.key === rightKey)
  if (!left || !right || left.shipIds.some(id => right.shipIds.includes(id))) return
  const a = sparSide(rt, left), b = sparSide(rt, right)
  if (a && b) return sparFleets(rt.ctx, a, b)
}
