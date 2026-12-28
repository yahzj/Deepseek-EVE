import type { BattleState, DronePoolEntry, GameState } from '../state'
import { droneReviveNoteLoss, resolveDroneRevive } from '../droneRevive'
import type { SimContext } from '../types'
import type { UnitSpec } from './model'
import type { SparHit } from './playerFire'
import { battleSupport } from './advance'
import { combatRates } from './fireControl'
import { buildMyUnitSpecs } from './fleetSpecs'
import { applyDamageExact, isAlive } from './combatMath'
import { applyPlayerUnitDamage } from './damage'
import { dronePoolOwner } from './combatDrones'
import { battleOpenM } from './foes/tactics'
import { playerRangeEwOf, rangeEwContestOf } from './rangeEw'
import { stepBattle } from './step'
import { BATTLE_STEP_MS } from './constants'

export interface SparFleet { state: GameState; battle: BattleState }

function prepare(ctx: SimContext, { state, battle }: SparFleet) {
  for (const [tag, unit] of Object.entries(battle.units)) if (unit.side === 'foe') delete battle.units[tag]
  delete battle.foeDronePools
  delete battle.foeRepairPulses
  delete battle.foeRepair
  delete battle.meFoeRangeDebuff
  const entries = battle.myFleet!
  const drones = Object.entries(battle.dronePools ?? {}).map(([key, own]) => {
    const i = entries.findIndex(e => e.tag === dronePoolOwner(key))
    return { key, own, target: targetTag(i), mirror: { ...own } as DronePoolEntry }
  })
  const ew = playerRangeEwOf(state, ctx, entries.map(e => e.shipId))
  const hits: Parameters<SparHit>[] = []
  const record: SparHit = (...args) => { hits.push(args) }
  return { state, battle, entries, drones, ew, hits, record, damage: 0, units: [] as UnitSpec[], targets: [] as UnitSpec[],
    rates: combatRates(state, battle), support: battleSupport(state, ctx, battle, state.shipId),
    alive: () => entries.filter(e => isAlive(battle, e.tag)).length }
}

type Side = ReturnType<typeof prepare>
const targetTag = (i: number) => 'spar-' + i

// 玩家武器按反击窗口拦截已出舱的无人机，不借用海盗的自动防空炮。
function syncDrones(owner: Side, opponent: Side, ctx: SimContext) {
  if (!owner.drones.length) return
  const { battle } = opponent
  resolveDroneRevive(owner.state, ctx, owner.battle, owner.state.gameMs)
  const at = owner.battle.droneHitAt?.foe
  if (at !== undefined) battle.droneHitAt = { ...battle.droneHitAt, me: at }
  const initialize = !battle.foeDronePools
  const pools = battle.foeDronePools ??= {}
  for (const { own, mirror, target } of owner.drones) {
    if (initialize) (pools[target] ??= []).push(mirror)
    mirror.s = own.s
    mirror.a = own.a
    mirror.h = own.h
    mirror.alive = own.alive
    mirror.inHangar = own.inHangar || own.launched === false
  }
}

function rebuild(a: Side, b: Side, ctx: SimContext) {
  const live = (side: Side) => side.ew.filter((_, i) => isAlive(side.battle, side.entries[i].tag))
  a.battle.rangeEw = rangeEwContestOf(live(a), b.ew.flatMap((row, i) =>
    isAlive(b.battle, b.entries[i].tag) ? [{ ...row, id: targetTag(i) }] : []))
  a.units = buildMyUnitSpecs(a.state, ctx, a.battle, a.state.shipId, null)
  b.targets = a.units.map((unit, i) => {
    const tag = targetTag(i)
    b.battle.units[tag] = { ...a.battle.units[unit.tag], side: 'foe', tag, weapons: [] }
    return { ...unit, tag, side: 'foe', shieldRegenCap: 0 }
  })
}

function fire(a: Side, b: Side, ctx: SimContext, open: number, dt: number) {
  const { battle } = a
  for (const [i, unit] of b.units.entries()) {
    const target = battle.units[a.targets[i].tag]
    target.hp = b.battle.units[unit.tag].hp
  }
  stepBattle(a.state, battle, a.units, a.targets, b.battle.myDesireM, open, ctx.balance.battle, dt,
    null, true, 'random', 1, undefined, a.rates, a.record)
}

function receive(side: Side, attacker: Side, dt: number) {
  const { battle, state } = side
  for (const { key, own, mirror } of side.drones) {
    if (!own.alive || mirror.inHangar) continue
    own.s = mirror.s
    own.a = mirror.a
    own.h = mirror.h
    if (!mirror.alive) {
      own.alive = false
      droneReviveNoteLoss(state, battle, key, state.gameMs + dt)
    }
  }
  for (const [target, raw, type, secondary] of attacker.hits) {
    const unit = side.units[attacker.targets.indexOf(target)]
    const { hp } = battle.units[unit.tag]
    if (!isAlive(battle, unit.tag)) continue
    attacker.damage += applyPlayerUnitDamage(state, battle, unit.tag, unit, raw, type, (amount, protection) => {
      const main = applyDamageExact(hp, unit.resists, amount, type, 1, protection).hp
      return secondary ? applyDamageExact(main, unit.resists, secondary.dmg, secondary.type, 1, protection).hp : main
    })
  }
  attacker.hits.length = 0
  state.gameMs = battle.lastTickGameMs += dt
  side.support.repair(side.units)
  side.support.shields(side.units)
}

function summary(side: Side) {
  const { battle } = side
  return { able: side.alive(), total: side.entries.length, damage: side.damage, shots: battle.stats.meShots,
    events: battle.crew?.events ?? [], ammo: Object.values(battle.expeditionAmmo?.loaded ?? {}).reduce((n, v) => n + v, 0)
      - Object.values(battle.expeditionAmmo?.stock ?? {}).reduce((n, v) => n + v, 0) }
}

export function sparFleets(ctx: SimContext, left: SparFleet, right: SparFleet) {
  const a = prepare(ctx, left), b = prepare(ctx, right), bal = ctx.balance.battle
  rebuild(a, b, ctx)
  rebuild(b, a, ctx)
  const open = battleOpenM(a.units[0], [...a.units, ...b.units], bal)
  a.battle.distanceM = b.battle.distanceM = open
  // 两边都用己方的开火、弹仓与舰员。先收齐同一拍的命中，再各自承担伤害，避免先结算方白得一轮。
  while (a.state.gameMs < bal.maxBattleMs && a.alive() && b.alive()) {
    const count = a.alive() + b.alive()
    const dt = Math.min(BATTLE_STEP_MS, bal.maxBattleMs - a.state.gameMs)
    syncDrones(a, b, ctx)
    syncDrones(b, a, ctx)
    fire(a, b, ctx, open, dt)
    fire(b, a, ctx, open, dt)
    a.battle.distanceM = b.battle.distanceM = (a.battle.distanceM + b.battle.distanceM) / 2
    receive(a, b, dt)
    receive(b, a, dt)
    if (count !== a.alive() + b.alive()) {
      rebuild(a, b, ctx)
      rebuild(b, a, ctx)
    }
  }
  return { durationMs: a.state.gameMs, left: summary(a), right: summary(b) }
}
