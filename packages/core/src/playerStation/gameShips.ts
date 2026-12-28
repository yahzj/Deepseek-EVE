import { shipLockedReason, type GameState } from '../state'
import { hashSeed } from '../rng'
import type { DamageType, SimContext } from '../types'
import { fleetDefOf } from '../instances'
import { shipActuallyDocked, shipOperationBlockReason } from '../shipActionPolicy'
import { takeDroneUnit } from '../equipment'
import { crewTrainingTags } from './crewEquipment'
import { startFleetBattleFor } from '../combat/startFleet'
import { buildMyUnitSpecs } from '../combat/fleetSpecs'
import { stationEngagementPlan } from '../combat/stationFirePlan'
import { advanceBattleFor } from '../combat/advance'
import { copyFireControl } from '../combat/fireControl'
import { ammoLoadTotals, loadAmmoTier, refundBattleAmmo } from '../combat/combatAmmo'
import { createPlayerSpec } from '../combat/player/create'
import { applyCrewSpec } from '../combat/crewEffects'
import { refundRepairKitsAll } from '../combat/combatRepair'
import { waveGapTotalMs } from '../combat/combatMath'
import { commandBudgetOf, type CommandBudgetView } from '../combat/command/rules'
import { stationBattleCrew } from './crewBattle'
import { pirateBattle, pirateBattleResult, pirateStepMs, settlePirateTarget } from './pirateBattle'
import { siegeBattleResult } from './siegeBattle'
import { restoreSiegeFleet } from './siegeBattleFleet'
import { researchCompleted } from './research'
import { POPULATION_SOURCE_COUNT } from './residentCapacity'
import { checkedLegacyHold } from './securitySave'
import { STATION_SECURITY_SOURCES, STATION_SECURITY_JOB_MS, STATION_SECURITY_TRAVEL_MS,
  type Deployment, type SecurityBattleOptions, type StationSecurityResult } from './securityModel'
import { CREW_BONUS_CAP, type StationCrewShip } from './crew'

export interface StationSecurityBonus { damagePct: number; defensePct: number }

export function stationShipAvailable(state: GameState, ctx: SimContext, uid: string, ignoreStationLock = false): boolean {
  const ship = state.fleet[uid]
  if (!ship || uid === state.shipId || !(ship.durability > 0) || !fleetDefOf(state, ctx, uid)) return false
  const station = state.playerStation
  if (!ignoreStationLock && station?.shipLocks[uid]) return false
  // 原门禁可能接入玩家站锁；去掉本站账再查实体忙碌，避免互相递归。
  const physical = { ...state, playerStation: undefined }
  return !shipOperationBlockReason(physical, ctx, uid, 'configure') && !shipLockedReason(physical, uid)
    && shipActuallyDocked(physical, ctx, uid)
}

export function stationCrewShip(state: GameState, ctx: SimContext, uid: string): StationCrewShip | undefined {
  const def = fleetDefOf(state, ctx, uid), ship = state.fleet[uid]
  if (!def || !ship) return undefined
  const physical = { ...state, playerStation: undefined }
  const trainingTags = crewTrainingTags(state, ctx, uid)
  const flagship = uid === state.shipId
  const home = !state.playerStation?.sourceShips?.includes(uid) && shipActuallyDocked(physical, ctx, uid)
  const crewAvailable = home && ship.durability > 0 && !shipOperationBlockReason(state, ctx, uid, 'configure') && !shipLockedReason(state, uid)
  // 正式舰种以 tier 表示：T1护卫/T2驱逐/T3巡洋/T4战列/T5泰坦。
  return { tier: def.tier >= 4 ? 3 : def.tier >= 3 ? 2 : 1, trainingTags,
    available: !flagship && crewAvailable, home, flagship, crewAvailable }
}

export function stationSecurityBudget(state: GameState, ctx: SimContext, shipIds: readonly string[],
  owned?: SecurityBattleOptions['owned']): CommandBudgetView {
  const station = state.playerStation
  const current = owned && station?.security[owned]
  const ownLocks = !!current && current.shipIds.length === shipIds.length && current.teamIds.length === shipIds.length && current.shipIds.every((id, i) =>
    id === shipIds[i] && station!.shipLocks[id] === 'security'
    && station!.crew.teams.some(team => team.id === current.teamIds[i] && team.shipId === id && !team.archived
      && team.activity === (owned === 'guard' ? 'guard' : 'mission')))
  const budget = commandBudgetOf(ownLocks ? { ...state, playerStation: undefined } : state, ctx, shipIds)
  // 指挥门槛不能遮住实体冲突，尤其是旧编制进入恢复流程时。
  if (!budget.ok && !commandShortfall(budget)) return budget
  if ((owned && !ownLocks) || shipIds.some(id => station?.sourceShips?.includes(id) || !stationShipAvailable(state, ctx, id, ownLocks))) {
    return { ...budget, ok: false, errorId: 'core.playerStationGame.001' }
  }
  return budget
}

function commandShortfall(budget: CommandBudgetView) {
  return budget.errorId === 'core.command.004' || budget.errorId === 'core.command.005'
}

export function validateStationSecurityFleets(state: GameState, ctx: SimContext): void {
  const g = state.playerStation
  if (!g) return
  const { security } = g
  if ((security.mission2 || security.mission?.stage) && !researchCompleted(g.research, 'station-joint')) {
    throw new Error('Invalid station joint command')
  }
  const assigned = new Set<string>(), members = new Set<number>()
  const inherited: { entry: Deployment; eligible: boolean }[] = []
  for (const slot of ['guard', 'mission', 'mission2'] as const) {
    const entry = security[slot]
    if (!entry) continue
    const budget = stationSecurityBudget(state, ctx, entry.shipIds, slot)
    const hold = entry.legacyHold
    if (!budget.ok && (!hold || !commandShortfall(budget))) throw new Error('Invalid station security command budget')
    if (hold) {
      if (slot === 'mission2') throw new Error('Invalid inherited station deployment')
      checkedLegacyHold(hold, entry, slot === 'mission' ? security.mission : undefined, slot === 'guard' ? security.raid : undefined)
      inherited.push({ entry, eligible: budget.ok })
    }
    if ('cellIndex' in entry && entry.cellIndex !== undefined && !g.station.cells.some(c => c.cellIndex === entry.cellIndex && c.kind === 'warning')) {
      throw new Error('Invalid station security array')
    }
    for (const id of entry.teamIds) {
      const team = g.crew.teams.find(t => t.id === id)
      if (!team || assigned.has(id)) throw new Error('Invalid station security assignment')
      assigned.add(id)
      for (const member of team.members) {
        if (members.has(member) || hold && member >= POPULATION_SOURCE_COUNT) throw new Error('Invalid station security crew')
        members.add(member)
      }
    }
  }
  // 读档时还没有上下文。两队和守备的所有实体校验通过后才解除临时暂停。
  for (const { entry, eligible } of inherited) {
    if (eligible && !(entry === security.mission && security.mission.result)) {
      if (entry.legacyHold!.resume) entry.paused = false
      delete entry.legacyHold
    } else delete entry.legacyHold!.resume
  }
}

export function stationGuardSupplies(state: GameState, ctx: SimContext, shipIds: readonly string[],
  crew = stationBattleCrew(state, shipIds)) {
  const snapshot = { ...state, shipId: shipIds[0], resupplyFromWarehouse: true,
    warehouse: { ...state.warehouse, items: { ...state.warehouse.items } } }
  const need: Record<string, number> = {}, missing: Record<string, number> = {}, damaged: string[] = []
  const plans: Record<string, Partial<Record<DamageType, string>>> = {}
  const g = state.playerStation
  const controlled = g && researchCompleted(g.research, 'station-fallback')
  for (const [i, id] of shipIds.entries()) {
    const ship = snapshot.fleet[id], spec = createPlayerSpec(snapshot, ctx, id)
    if (!ship || !spec) throw new Error('Invalid station guard ship')
    if ((ship.armorPct ?? 1) < 1 || ship.durability < 1) damaged.push(id)
    spec.tag = i === 0 ? 'player' : 'ally-' + i
    applyCrewSpec(crew ?? undefined, spec, id, true)
    const totals = ammoLoadTotals(spec, ctx.balance.battle, snapshot)
    const plan = plans[id] = {} as Partial<Record<DamageType, string>>
    for (const [key, quantity] of Object.entries(totals)) {
      const type = key as DamageType
      const backup = controlled ? g.siege.fallback?.[id]?.[type] ?? null : undefined
      const row = loadAmmoTier(snapshot, ctx, id, type, quantity, backup)
      plan[type] = row.id
      need[row.id] = (need[row.id] ?? 0) + quantity
      if (row.loaded < quantity) missing[row.id] = (missing[row.id] ?? 0) + quantity - row.loaded
    }
  }
  return { need, missing, damaged, plans }
}

export function securitySnapshot(state:GameState,ctx:SimContext,shipIds:readonly string[],
  plans: ReturnType<typeof stationGuardSupplies>['plans']) {
  const fleet: GameState['fleet'] = {}
  const supplyIds = new Set<string>()
  for (const def of [...ctx.modules.values(), ...ctx.items.values()]) {
    if (def.repairKit) supplyIds.add(def.repairKit)
    if ('hullSaveKit' in def && def.hullSaveKit) supplyIds.add(def.hullSaveKit)
  }
  for (const uid of shipIds) {
    const ship = state.fleet[uid]!
    // 船货不进入本站补给预算；保留非战斗货物，原船货一件也不移动或退款。
    const cargo = Object.fromEntries(Object.entries(ship.cargo).filter(([id]) =>
      !['ammo', 'kit', 'drone'].includes(ctx.items.get(id)?.kind ?? '') && !supplyIds.has(id)))
    fleet[uid] = { ...ship, cargo, fitted: { high: [...ship.fitted.high], mid: [...ship.fitted.mid], low: [...ship.fitted.low] },
      droneLoad: { ...ship.droneLoad }, ammoPref: { ...ship.ammoPref, ...plans[uid] }, plugs: [...(ship.plugs ?? [])], damagePlugs: [...(ship.damagePlugs ?? [])] }
  }
  const sim: GameState = { ...state, shipId: shipIds[0]!, fleet, gameMs: 0, rng: { ...state.rng },
    warehouse: { ...state.warehouse, items: { ...state.warehouse.items } }, logs: [],
    expedition: { ...state.expedition, lairTier: undefined, factionActive: undefined },
    wormhole: { ...state.wormhole, run: null }, playerStation: undefined, planetary: undefined,
    departure: undefined, resupplyFromWarehouse: true }
  copyFireControl(state, sim)
  return sim
}

export function stationRangePreview(state:GameState,ctx:SimContext,shipIds:readonly string[],sourceId:string) {
  if (!shipIds.length || new Set(shipIds).size!==shipIds.length || shipIds.some(id=>!state.fleet[id]) ||
    !STATION_SECURITY_SOURCES.some(s=>s.id===sourceId)) return
  const crew=stationBattleCrew(state,shipIds)
  const {missing,plans}=stationGuardSupplies(state,ctx,shipIds,crew)
  if(Object.keys(missing).length) return
  const sim=structuredClone(securitySnapshot(state,ctx,shipIds,plans))
  const b=startFleetBattleFor(sim,ctx,shipIds,sourceId,0,undefined,undefined,undefined,false,1,undefined,crew)
  if (!b || b.myFleet?.length!==shipIds.length) return
  const specs=buildMyUnitSpecs(sim,ctx,b,sim.shipId,sourceId)
  const auto=b.crew?.autoRange===true
  const plan=auto?stationEngagementPlan(b,specs,ctx.balance.battle):undefined
  const uncovered=b.myFleet.filter(x=>plan?.uncovered.includes(x.tag)).map(x=>x.shipId)
  return {auto,metres:Math.round(b.myDesireM),uncovered}
}

/** 只计算一次战斗；真实扣款与奖励由 StationSecurityHost 原子处理，不提交模拟战损。 */
export function stationSecurityResolve(state: GameState, ctx: SimContext, shipIds: readonly string[], sourceId: string,
  bonuses: Readonly<Record<string, StationSecurityBonus>> = {},
  options?: Omit<SecurityBattleOptions, 'owned'> & { owned?: SecurityBattleOptions['owned']; ammoLimit?: number }): StationSecurityResult {
  if (!stationSecurityBudget(state, ctx, shipIds, options?.owned).ok
    || !STATION_SECURITY_SOURCES.some(source => source.id === sourceId) || !ctx.anomalies.has(sourceId)) {
    throw new Error('Invalid station security deployment')
  }
  if (Object.keys(bonuses).some(id => !shipIds.includes(id)) || Object.values(bonuses).some(bonus =>
    ![bonus.damagePct, bonus.defensePct].every(n => Number.isFinite(n) && n >= 0 && n <= CREW_BONUS_CAP))) {
    throw new Error('Invalid station security bonus')
  }
  const encounter = options?.pirate || options?.stronghold || options?.siege
    ? pirateBattle(state, ctx, sourceId, { ...options, owned: options.owned ?? 'guard' }) : undefined
  if (encounter) {
    if (!encounter.card.ships?.length) return { outcome: 'victory', durationMs: 1, ammoUsed: {}, reward: {}, destroyed: 0 }
    ctx = encounter.ctx
  }
  const crew = stationBattleCrew(state, shipIds, bonuses)
  const { missing, plans, need } = stationGuardSupplies(state, ctx, shipIds, crew)
  // 不同弹种共用一次出动的预装限额。结算时仍按实际消耗扣款。
  let room = options?.ammoLimit
  if (room !== undefined) for (const [id, n] of Object.entries(need)) {
    if (n > room) missing[id] = Math.max(missing[id] ?? 0, n - room)
    room = Math.max(0, room - n)
  }
  if (Object.keys(missing).length) return { outcome: 'defeat', durationMs: 1, ammoUsed: {}, reward: {}, missing,
    ...(encounter ? { destroyed: 0 } : {}), ...(encounter?.target ? { objective: false } : {}) }
  const sim=securitySnapshot(state,ctx,shipIds,plans)
  if (options?.siege) {
    const { line, round, wave } = options.siege
    sim.rng.seed = hashSeed([sim.rng.seed, line, round, wave].join(':'))
  }
  const strengthMul = options?.siege ? 1 : options?.supplyCut ? 0.8 : options?.reinforced ? 1.15 : 1
  const battle = startFleetBattleFor(sim, ctx, shipIds, sourceId, 0, undefined, undefined,
    strengthMul === 1 ? undefined : { strengthMul }, false, 1, undefined, crew)
  if (!battle || battle.myFleet?.length !== shipIds.length) throw new Error('Station security battle could not start')
  const now = state.playerStation?.security.clockMs ?? 0
  const previous = options?.siege?.previous
  if (previous) restoreSiegeFleet(sim, ctx, battle, previous.fleet, Math.max(0, now - (previous.endAt ?? now)))
  for (const { tag } of battle.myFleet) {
    const rt = battle.units[tag]
    if (rt.hpMax) rt.hpMax = { ...rt.hpMax, a: rt.hp.a, h: rt.hp.h }
  }
  // 有限推进，保持原引擎逐拍建规格、命中、弹型回落、维修与多波时序。
  const limit = Math.min(STATION_SECURITY_JOB_MS - 2 * STATION_SECURITY_TRAVEL_MS,
    ctx.balance.battle.maxBattleMs + (options?.siege ? 0 : waveGapTotalMs(ctx.anomalies.get(sourceId), ctx.balance.battle) + 60_000))
  // 无任务时刻和战机补充队列的攻城波只建立一次战斗规格，仍由原引擎逐拍判定。
  const uninterrupted = options?.siege && !encounter?.target && !battle.droneRevive
  while (!battle.ended && sim.gameMs < limit) {
    sim.gameMs = uninterrupted ? limit : Math.min(limit, sim.gameMs + pirateStepMs(battle, encounter))
    advanceBattleFor(sim, ctx, battle, sim.shipId, sourceId)
    if (encounter?.target) settlePirateTarget(battle, encounter)
  }
  refundBattleAmmo(sim, battle)
  refundRepairKitsAll(sim, battle)
  for (const entry of battle.myFleet ?? []) {
    const ledger = battle.droneRevive?.[entry.tag]
    if (!ledger || ledger.printing) continue
    for (const [id, count] of Object.entries(ledger.v)) {
      for (let i = 0; i < count; i++) {
        if (takeDroneUnit(sim, entry.shipId, id) !== 'ware') throw new Error('Invalid station security drone budget')
      }
    }
  }
  const ammoUsed: Record<string, number> = {}
  for (const id of new Set([...Object.keys(state.warehouse.items), ...Object.keys(sim.warehouse.items)])) {
    const before = state.warehouse.items[id] ?? 0
    const used = before - (sim.warehouse.items[id] ?? 0)
    if (!Number.isSafeInteger(used) || used < 0 || used > before) throw new Error('Invalid station security supply budget')
    if (used > 0) ammoUsed[id] = used
  }
  const victory = battle.ended === 'me'
  const durationMs = Math.max(1, Math.min(limit, battle.lastTickGameMs - battle.startedAtGameMs))
  const evidence = encounter && (options?.siege || encounter.targets.some(t => t.role))
    ? siegeBattleResult(battle, encounter.targets, durationMs) : undefined
  if (evidence && options?.siege) evidence.siege.endAt = now + evidence.durationMs
  return { outcome: victory ? 'victory' : 'defeat',
    durationMs: evidence?.durationMs ?? durationMs, ammoUsed,
    ...(evidence && { siege: evidence.siege }),
    ...(encounter ? pirateBattleResult(battle, encounter) : {}),
    ...(battle.crew?.events.length ? { crewEvents: battle.crew.events } : {}),
    reward: !encounter && victory && ctx.items.has('part-circuit') ? { 'part-circuit': 20 } : {} }
}
