import type { BattleState, GameState } from '../state'
import type { SimContext } from '../types'
import type { UnitSpec } from './model'
import { isAlive } from './combatMath'
import { allFittedModules } from '../fitted'
import { moduleAllowedOnShip } from '../shipFitting'
import { fleetDefOf, shipDisplayName } from '../instances'

export interface RangeEwPart {
  id: string
  name: string
  base: number
  extra: number
  equipment: number
  equipmentMul: number
  total: number
}
export interface RangeEwContest {
  me: RangeEwPart[]
  foe: RangeEwPart[]
  meStrength: number
  foeStrength: number
  net: number
  meCut: number
  foeCut: number
  simulationTotals?: Readonly<{ me?: number; foe?: number }>
}
export function rangeEwBattleSummaryOf(battle: BattleState): RangeEwContest | undefined {
  if (battle.rangeEwVersion !== 1 || !battle.rangeEw) return undefined
  return { ...battle.rangeEw, me: battle.rangeEw.me.map(row => ({ ...row })),
    foe: battle.rangeEw.foe.map(row => ({ ...row })) }
}

export function rangeEwBaseOf(tier: number | undefined): number {
  return [5, 10, 15, 20, 30][Math.max(0, Math.min(4, Math.floor(tier ?? 1) - 1))] ?? 5
}

export function rangeEwCutOf(strength: number): number {
  if (!(strength > 0) || !Number.isFinite(strength)) return 0
  const ratio = 120 / strength
  return .6 / (1 + ratio * ratio)
}

export function playerRangeEwOf(state: GameState, ctx: SimContext, ids: readonly string[]): RangeEwPart[] {
  return [...new Set(ids)].flatMap(id => {
    const ship = fleetDefOf(state, ctx, id), entry = state.fleet[id]
    if (!ship || !entry) return []
    const base = rangeEwBaseOf(ship.tier), extra = ship.rangeEwBonus ?? 0
    const equipmentMul = 1 + (ship.rangeEwEquipmentBonusPct ?? 0)
    const equipment = allFittedModules(entry.fitted, ctx).filter(mod => moduleAllowedOnShip(ship, mod))
      .reduce((sum, mod) => sum + Math.max(0, mod.rangeEwStrength ?? 0), 0)
    return [{ id, name: shipDisplayName(state, ctx, id), base, extra, equipment, equipmentMul,
      total: base + extra + equipment * equipmentMul }]
  })
}

export function foeRangeEwOf(spec: UnitSpec): RangeEwPart {
  const base = rangeEwBaseOf(spec.hullClassTier), extra = spec.rangeEwBonus ?? 0
  const equipment = spec.rangeEwStrength ?? 0, equipmentMul = 1 + (spec.rangeEwEquipmentBonusPct ?? 0)
  return { id: spec.tag, name: spec.name, base, extra, equipment, equipmentMul,
    total: base + extra + equipment * equipmentMul }
}

export function rangeEwContestOf(me: RangeEwPart[], foe: RangeEwPart[], simulationTotals?: RangeEwContest['simulationTotals']): RangeEwContest {
  const meStrength = me.length && simulationTotals?.me !== undefined ? simulationTotals.me : me.reduce((sum, row) => sum + row.total, 0)
  const foeStrength = foe.length && simulationTotals?.foe !== undefined ? simulationTotals.foe : foe.reduce((sum, row) => sum + row.total, 0)
  const net = meStrength - foeStrength
  return { me, foe, meStrength, foeStrength, net, meCut: rangeEwCutOf(-net), foeCut: rangeEwCutOf(net), ...(simulationTotals ? { simulationTotals } : {}) }
}

const simulationTotals = new WeakMap<SimContext, { me?: number; foe?: number }>()

export function setRangeEwSimulationTotals(ctx: SimContext, totals: { me?: number; foe?: number }): void {
  simulationTotals.set(ctx, { ...totals })
}

function inRangeEw(battle: BattleState, tag: string): boolean {
  const unit = battle.units[tag]
  return !!unit && isAlive(battle, tag)
    && (unit.enteredAtMs === undefined || unit.enteredAtMs <= battle.lastTickGameMs)
}

export function battleRangeEwOf(state: GameState, ctx: SimContext, battle: BattleState,
  foes: readonly UnitSpec[], leader = state.shipId): RangeEwContest {
  const roster = battle.myFleet ?? [{ tag: 'player', shipId: leader }]
  return rangeEwContestOf(
    playerRangeEwOf(state, ctx, roster.filter(row => inRangeEw(battle, row.tag)).map(row => row.shipId)),
    foes.filter(row => inRangeEw(battle, row.tag)).map(foeRangeEwOf), simulationTotals.get(ctx),
  )
}

export function syncRangeEw(state: GameState, ctx: SimContext, battle: BattleState,
  foes: readonly UnitSpec[], leader = state.shipId): RangeEwContest {
  const view = battleRangeEwOf(state, ctx, battle, foes, leader)
  battle.rangeEw = view
  if (view.foeCut > 0) battle.meFoeRangeDebuff = view.foeCut
  else delete battle.meFoeRangeDebuff
  return view
}

// 仅限一次同步推进：装配与舰体规格固定，逐拍核对入场、沉没和复活，换波或支援变更立即重算。
export function rangeEwForAdvance(state: GameState, ctx: SimContext, battle: BattleState, leader: string) {
  const roster = battle.myFleet ?? [{ tag: 'player', shipId: leader }]
  let previous: readonly UnitSpec[] | undefined
  let participants: { tag: string }[] = []
  const active: boolean[] = []
  return (foes: readonly UnitSpec[]) => {
    let changed = previous !== foes
    if (changed) {
      previous = foes
      participants = [...roster, ...foes]
    }
    for (let i = 0; i < participants.length; i++) {
      const present = inRangeEw(battle, participants[i]!.tag)
      if (active[i] !== present) changed = true
      active[i] = present
    }
    if (changed) syncRangeEw(state, ctx, battle, foes, leader)
  }
}
