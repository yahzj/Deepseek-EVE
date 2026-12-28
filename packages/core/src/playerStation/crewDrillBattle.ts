import type { BattleRepairLedger, BattleState, GameState } from '../state'
import type { SimContext } from '../types'
import { createBattleState } from '../combat/foes/state'
import { applyCrewSpec } from '../combat/crewEffects'
import { crewManeuverRange } from '../combat/crewManeuver'
import { crewSpeedMulOf } from '../combat/crewTalent'
import { expireFoeWebs, fireFoeCaptureWeb } from '../combat/captureWebs'
import { combatSpeed, steerStep } from '../combat/movement'
import { WEB_BREAK_DIST_M } from '../combat/player/factors'
import { playerWeaponInRange } from '../combat/combatMath'
import { foeRangeEwOf, rangeEwContestOf } from '../combat/rangeEw'
import { applyMeJammerDebuff } from '../combat/foeRange'
import { firePlayerPhase } from '../combat/playerFire'
import { pulseRepairsFor } from '../combat/combatRepair'
import { buildDronePoolsFor } from '../combat/combatDrones'
import { initDroneLaunch } from '../combat/droneLaunch'
import type { UnitSpec, WeaponSpec } from '../combat/model'
import type { BattleCrew } from './crewBattle'
import type { CrewDrill } from './crewDrill'

type Shot = { weapon: string; target: number; hit: boolean; damage: number }
type Observation =
  | { kind: 'fire'; shots: Shot[]; damage: number; locked: boolean; immune: boolean; destroyed: boolean }
  | { kind: 'maneuver'; distance: number; reach: number; caught: boolean; released: boolean; firing: boolean; restored: boolean }
  | { kind: 'repair'; missing: number; repaired: number; aid: number; kits: number }
  | { kind: 'drones'; first: 'repair' | 'fighter' | 'none'; aid: number; support: number; damage: number; destroyed: boolean }
export type DrillOutcome = { observation: Observation; activations: number; masteries: number; otherSkills: string[] }

function participant(tag: string, side: UnitSpec['side'], weapons: WeaponSpec[] = []): UnitSpec {
  return { tag, side, weapons, name: tag, hp: { s: 0, a: 200, h: 200 }, resists: {}, evasion: 0,
    hitBonus: 0, scanResMm: 10, signatureM: 30, speedMps: 100, agility: .3, foeTactic: null }
}

function maneuver(state: GameState, ctx: SimContext, drill: CrewDrill, b: BattleState, me: UnitSpec, foe: UnitSpec): Observation {
  const bal = ctx.balance.battle
  const weapons = me.weapons.filter(w => w.src !== 'drone' && !w.disabled)
  const reach = Math.max(...weapons.map(w => w.maxRangeM))
  const start = Math.max(bal.minDistanceM, Math.min(WEB_BREAK_DIST_M - 10, reach - 250))
  b.distanceM = start
  b.myDesireM = Math.min(start, 2000)
  const web = foe.foeCaptureWeb!
  fireFoeCaptureWeb(state, b, foe, me)
  const caught = !!b.meWebDebuffs?.player
  const speed = combatSpeed(me.speedMps, me.agility, bal) * crewSpeedMulOf(me, b, bal)
  const pursuit = drill.alternate ? 20 : 0
  const foeDesire = drill.alternate ? 1000 : start
  const desired = () => crewManeuverRange(b, me, [foe], bal, speed, pursuit, foeDesire, .1, 12000)
  const course = desired()
  for (let step = 0; step < 600 && b.meWebDebuffs?.player; step++) {
    b.distanceM = Math.max(bal.minDistanceM, b.distanceM + steerStep(b.distanceM, course, speed, .1)
      + (pursuit ? steerStep(b.distanceM, foeDesire, pursuit, .1) : 0))
    b.lastTickGameMs += 100
    expireFoeWebs(state, b, [foe])
  }
  const released = caught && !b.meWebDebuffs?.player
  return { kind: 'maneuver', distance: Math.round(b.distanceM), reach: b.meWebDebuffs?.player ? Math.max(2, reach - web.rangeDownM) : reach,
    caught, released, restored: released && desired() === b.myDesireM,
    firing: (b.meWebDebuffs?.player ? me.weapons : weapons).some(w => w.src !== 'drone' && !w.disabled && playerWeaponInRange(b.distanceM, w)) }
}

function repairPulse(state: GameState, ctx: SimContext, drill: CrewDrill, b: BattleState, me: UnitSpec,
  ledger: BattleRepairLedger, ally: UnitSpec): Observation {
  const own = b.units.player.hp, recipient = b.units[ally.tag].hp
  own.s = 0
  recipient.a = drill.id === 'rescue' ? 40 : 160
  const before = recipient.a + recipient.h
  const gap = drill.id === 'shortfall' ? own.a + own.h - 1 : drill.id === 'share' ? 6 : 4
  const armor = Math.min(gap, own.a)
  own.a -= armor
  own.h -= Math.min(gap - armor, own.h - 1)
  const missing = me.hp.a + me.hp.h - own.a - own.h
  for (const u of ledger.units) if (!u.free) state.warehouse.items[u.kitId] = ledger.units.length + 1
  b.repairBy = { player: ledger }
  pulseRepairsFor(state, ctx, b, me, ledger)
  return { kind: 'repair', missing, repaired: missing - (me.hp.a + me.hp.h - own.a - own.h),
    aid: recipient.a + recipient.h - before, kits: ledger.kitsUsed }
}

function fire(state: GameState, ctx: SimContext, drill: CrewDrill, b: BattleState, fleet: UnitSpec[], foes: UnitSpec[]): Observation {
  const [me, ally, casualty] = fleet
  if (drill.category === 'formation') fireFoeCaptureWeb(state, b, foes[1], ally)
  if (drill.id === 'trace') fireFoeCaptureWeb(state, b, foes[1], me)
  if (drill.id === 'noise') {
    b.rangeEwVersion = 1
    b.rangeEw = rangeEwContestOf([], foes.map(foeRangeEwOf), { foe: 80 })
    applyMeJammerDebuff(me, b.rangeEw.meCut)
  }
  if (drill.category === 'gunnery' || drill.category === 'formation')
    b.units[foes[1].tag].hp = { s: 0, a: 0, h: 3 }
  if (drill.category === 'drones') {
    b.units[casualty.tag].hp.a -= 60
    b.dronePools = {}
    for (const unit of fleet) {
      buildDronePoolsFor(ctx, unit, b.dronePools, 1, 1)
      for (const w of unit.weapons) if (w.repairDrone) state.warehouse.items[w.repairDrone.kitId] = 20
    }
    initDroneLaunch(b, fleet)
    if (drill.id === 'intercept') {
      b.units[foes[0].tag].hp = { s: 0, a: 0, h: 4 }
      b.dronePools[ally.tag + ':0'].launched = true
      b.droneLaunchBy![ally.tag].q = []
    }
  }
  const shots: Shot[] = []
  firePlayerPhase(state, b, fleet, foes, me, ctx.balance.battle, 100, null, { me: false, foe: false }, u => u, false,
    { layer: 'h', distanceM: b.distanceM, onShot: shot => {
      const fx = b.fx.at(-1)
      if (fx?.tag === me.tag) shots.push({ weapon: shot.weapon.label, target: fx.to === foes[1].tag ? 2 : 1,
        hit: shot.hit, damage: shot.damage })
    } })
  if (drill.category === 'drones') {
    const first = me.weapons.find((w, i) => w.src === 'drone' && b.dronePools?.['player:' + i]?.launched)
    const healed = (tag: string) => b.fx.filter(e => e.tag === tag && e.repair)
      .reduce((sum, e) => sum + e.repair!.armor + e.repair!.hull, 0)
    return { kind: 'drones', first: !first ? 'none' : first.repairDrone ? 'repair' : 'fighter',
      aid: healed(me.tag), support: healed(ally.tag), damage: b.stats.meDmg, destroyed: b.units[foes[0].tag].hp.h <= 0 }
  }
  return { kind: 'fire', shots, damage: b.stats.meDmg, destroyed: b.units[foes[1].tag].hp.h <= 0,
    immune: drill.id === 'trace' && !b.foeWebFired?.[foes[1].tag],
    locked: !!(me.lockTargetChance || me.lockedDmgBonus || me.lockOwnTargetChance) }
}

export function drillBattle(state: GameState, ctx: SimContext, drill: CrewDrill, me: UnitSpec,
  crew: BattleCrew, repair: BattleRepairLedger | null | undefined): DrillOutcome {
  applyCrewSpec(crew, me, state.shipId, true)
  crew.autoRange = true
  const ally = participant('ally-1', 'me')
  const casualty = participant('ally-2', 'me')
  const foes = [participant('target-1', 'foe'), participant('target-2', 'foe')]
  foes[1].foeCaptureWeb = { slowMul: .5, noThruster: true, noEvasion: true, rangeDownM: 200 }
  if (drill.id === 'independent') ally.weapons = [{
    label: ally.tag, kind: 'fixed', shotDmg: 10, minRangeM: 0, maxRangeM: 3000, hitRate: 1, falloff: 1, reloadMs: 1000,
  }]
  if (drill.id === 'intercept') ally.weapons = [structuredClone(me.weapons.find(w => !w.disabled && w.repairDrone)!)]
  const b = createBattleState(me, foes, 0, 1000, [ally, casualty])
  const fleet = [me, ally, casualty]
  b.myFleet = fleet.map(u => ({ tag: u.tag, shipId: u === me ? state.shipId : u.tag }))
  b.crew = crew
  b.distanceM = 1000
  b.ammo = { kin: 1000, exp: 1000, pla: 1000 }
  b.units.player.weapons = me.weapons.map(w =>
    drill.category === 'drones' ? w.src === 'drone' ? 0 : 1000 : w.src === 'drone' ? 1000 : 0)
  if (drill.id === 'intercept') b.units[ally.tag].weapons[0] = 0
  const observation = drill.category === 'maneuver' ? maneuver(state, ctx, drill, b, me, foes[1])
    : drill.category === 'damage-control' || drill.category === 'logistics'
      ? repairPulse(state, ctx, drill, b, me, repair!, ally)
      : fire(state, ctx, drill, b, fleet, foes)
  const actions = crew.events.filter(e => e.teamId === crew.byTag.player.teamId)
  const events = actions.filter(e => e.skillId === drill.skillId || drill.id === 'rescue' && e.skillId === 'surplus-routing')
  const otherSkills = [...new Set(actions.filter(e => !events.includes(e)).map(e => e.skillId))]
  return { observation, otherSkills, activations: events.reduce((n, e) => n + e.count, 0),
    masteries: events.reduce((n, e) => n + (e.masteryCount ?? 0), 0) }
}
