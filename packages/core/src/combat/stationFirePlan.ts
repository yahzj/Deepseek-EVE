import type { BattleState } from '../state'
import type { BattleBalance, DamageType } from '../types'
import type { UnitSpec, WeaponSpec } from './model'
import { battleAmmoAvailable, battleWeaponAmmoCost } from './combatAmmo'
import { dronePoolKey } from './combatDrones'
import { clamp, distFactor, isAlive, playerWeaponInRange } from './combatMath'
import { isMyUnitStealthed } from './targeting'

export function autonomousStation(b: BattleState): boolean {
  return b.crew?.source === 'station' && !!b.crew.autoRange && !b.wormhole && !b.ended
}

function usable(b: BattleState, ship: UnitSpec, w: WeaponSpec, i: number): boolean {
  if (w.disabled || w.repairDrone || w.maxRangeM <= 0 || w.src === 'base' && isMyUnitStealthed(b, ship.tag)) return false
  if (w.src === 'drone') {
    const pool = b.dronePools?.[dronePoolKey(ship.tag, i)]
    return !!pool?.alive && !pool.inHangar
  }
  if (w.kind === 'fixed') return true
  const type = w.kind === 'beam' ? 'plasma' : Object.keys(w.shotsByType ?? {})[0] as DamageType | undefined
  return !!type && battleAmmoAvailable(b, ship.tag, type) >= battleWeaponAmmoCost(b, ship.tag, i, type, w)
}

type Battery = { tag: string; min: number; max: number; mid: number; power: number; weapon?: WeaponSpec }

function mainBattery(b: BattleState, ship: UnitSpec, bal: BattleBalance): Battery | undefined {
  const groups: Battery[] = []
  ship.weapons.forEach((w, i) => {
    if (!usable(b, ship, w, i)) return
    const damage = w.kind === 'gun' ? Object.values(w.shotsByType ?? {})[0] : w.shotDmg
    if (!damage || damage <= 0) return
    const min = Math.max(bal.minDistanceM, Math.ceil(w.minRangeM)), max = Math.floor(w.maxRangeM)
    if (max < min) return
    const mid = clamp(min, max, Math.round(w.minRangeM + (w.maxRangeM - w.minRangeM) * bal.desireBandMid))
    // 炮组已按整轮给出伤害，无人机按单架列出。
    const power = damage / Math.max(1, w.reloadMs)
    const same = groups.find(g => g.min === min && g.max === max && g.weapon?.src === w.src)
    if (same) same.power += power
    else groups.push({ tag: ship.tag, min, max, mid, power, weapon: w })
  })
  if (groups.length) return groups.sort((a, c) => c.power - a.power || c.max - a.max)[0]
  const web = ship.myCaptureWeb
  if (web && web.rangeM >= bal.minDistanceM) return { tag: ship.tag, min: bal.minDistanceM, max: web.rangeM,
    mid: Math.max(bal.minDistanceM, Math.round(web.rangeM * bal.desireBandMid)), power: 0 }
}

export function stationEngagementPlan(b: BattleState, units: readonly UnitSpec[], bal: BattleBalance) {
  const batteries = units.filter(u => isAlive(b, u.tag)).map(u => mainBattery(b, u, bal))
    .filter((g): g is Battery => !!g)
  if (!batteries.length) return
  const distances = new Set(batteries.flatMap(g => [g.min, g.mid, g.max]))
  const inside = (g: Battery, d: number) => d >= g.min && d <= g.max
  let desireM = 0, best = -1, bestPower = -1
  for (const d of distances) {
    let coverage = 0, power = 0
    for (const g of batteries) {
      if (!inside(g, d)) continue
      coverage++
      // 中距内保留机动余地。不得不在衰减带交战时再按可用火力取舍。
      power += g.power * (g.weapon ? distFactor(Math.max(d, g.mid), g.weapon) : 1) * Math.min(1, g.mid / Math.max(1, d))
    }
    power = Math.round(power * 1e9)
    if (coverage > best || coverage === best && (power > bestPower || power === bestPower && d > desireM)) {
      best = coverage
      bestPower = power
      desireM = d
    }
  }
  return { desireM, uncovered: batteries.filter(g => !inside(g, desireM)).map(g => g.tag) }
}

export function stationRoleTarget(b: BattleState, fleet: readonly UnitSpec[], alive: UnitSpec[],
  w: WeaponSpec, type: DamageType, ordinary: UnitSpec): UnitSpec | undefined {
  if (!autonomousStation(b) || w.canHitDrones || w.allFoes || w.src === 'drone' || w.kind === 'fixed'
    || alive.length < 2 || b.foeCharges?.[ordinary.tag]?.on) return
  const laser = w.kind === 'beam'
  if (!laser && type !== 'kinetic' && type !== 'explosive') return
  const swift = alive.reduce((best, f) => f.evasion > best.evasion ? f : best)
  const slow = alive.reduce((best, f) => f.evasion < best.evasion ? f : best)
  if (swift.evasion - slow.evasion < .15) return
  const partner = fleet.some(u => isAlive(b, u.tag) && u.weapons.some((other, i) =>
    other.kind === (laser ? 'gun' : 'beam') && !other.canHitDrones && !other.allFoes
    && other.src !== 'drone' && playerWeaponInRange(b.distanceM, other) && usable(b, u, other, i)))
  if (!partner) return
  if (laser) return swift.evasion - ordinary.evasion >= .15 ? swift : undefined
  const suitable = (f: UnitSpec) => {
    const hp = b.units[f.tag].hp
    return type === 'kinetic' ? hp.s > 0 : hp.s <= 0 && hp.a > 0
  }
  if (suitable(ordinary) && swift.evasion - ordinary.evasion >= .15) return
  return alive.find(f => f !== ordinary && suitable(f) && f.evasion <= ordinary.evasion && swift.evasion - f.evasion >= .15)
}
