import type { BattleState } from '../state'
import type { BattleBalance, DamageType } from '../types'
import type { UnitSpec, WeaponSpec } from './model'
import { ceilFinalQuantity } from '../quantity'
import { beamPowerVsTargetOf } from './beam'
import { battleAmmoAvailable, battleWeaponAmmoCost, consumeBattleAmmo } from './combatAmmo'
import { dronePoolKey, isFoeEngageable } from './combatDrones'
import { applyDamage, applyDamageExact, clamp, finalizeHitDamage, hitChance, isAlive, playerBlindDamageMul,
  playerWeaponInRange, typeLayerMult } from './combatMath'
import { volleyDamageShareOf, volleyGunCountOf } from './combatVolley'
import { foeResistsNow } from './damage'
import { meJammerNetOf } from './foeRange'
import { WEB_BREAK_DIST_M } from './player/factors'
import { isMyUnitStealthed } from './targeting'
import { autonomousStation, stationRoleTarget } from './stationFirePlan'
import { shipVolley } from './fireControl'

function unlocked(unit: UnitSpec): boolean {
  return !(unit.lockTargetChance || unit.lockedDmgBonus || unit.lockOwnTargetChance)
}

function loadout(b: BattleState, unit: UnitSpec, w: WeaponSpec, wi: number, ignoreRange = false) {
  if (w.disabled || w.repairDrone || !ignoreRange && !playerWeaponInRange(b.distanceM, w)) return
  if (w.src === 'base' && isMyUnitStealthed(b, unit.tag)) return
  if (w.src === 'drone') {
    const pool = b.dronePools?.[dronePoolKey(unit.tag, wi)]
    if (!pool?.alive || pool.launched === false || pool.inHangar) return
  }
  const type = w.kind === 'gun' ? Object.keys(w.shotsByType ?? {})[0] as DamageType | undefined
    : w.kind === 'beam' ? 'plasma' : w.fixedType ?? 'kinetic'
  if (!type) return
  const cost = w.kind === 'fixed' ? 0 : battleWeaponAmmoCost(b, unit.tag, wi, type, w)
  if (cost > 0 && battleAmmoAvailable(b, unit.tag, type) < cost) return
  const damage = w.kind === 'gun' ? w.shotsByType?.[type] ?? 0
    : w.kind === 'beam' ? Math.max(1, ceilFinalQuantity((w.shotDmg ?? 0) * beamPowerVsTargetOf(b.distanceM, w, false)))
      : w.shotDmg ?? 0
  if (damage > 0) return { wi, type, cost, damage }
}

function remaining(b: BattleState, foe: UnitSpec): number {
  const hp = b.units[foe.tag].hp
  return hp.s + hp.a + hp.h
}

function wounded(b: BattleState, foe: UnitSpec): boolean {
  const max = b.units[foe.tag].hpMax ?? foe.hp
  return remaining(b, foe) < max.s + max.a + max.h
}

function previewResists(b: BattleState, foe: UnitSpec) {
  if (!foe.foeStandbyShield && !foe.foeCoatingArmor) return foeResistsNow(b, foe)
  const snapshot = {
    startedAtGameMs: b.startedAtGameMs, lastTickGameMs: b.lastTickGameMs,
    foeBlinks: b.foeBlinks, foeAcidLayers: b.foeAcidLayers,
    foeStandbyTick: { ...b.foeStandbyTick }, foeCoatingLayers: { ...b.foeCoatingLayers },
  }
  return foeResistsNow(snapshot, foe)
}

export function secondaryVolleyHit(w: WeaponSpec, damage: number, count: number, gun: number, mul: number) {
  const pct = w.secondaryDamagePct ?? 0
  if (!(pct > 0)) return
  const total = Math.max(1, ceilFinalQuantity(damage * pct))
  return { type: w.secondaryDamageType ?? 'kinetic', dmg: ceilFinalQuantity(volleyDamageShareOf(total, count, gun) * mul) }
}

function canFinish(b: BattleState, foe: UnitSpec, w: WeaponSpec, damage: number, type: DamageType, includeSecondary = false,
  hits = Infinity): boolean {
  const rebirth = b.foeRebirths?.[foe.tag]
  if (foe.foeRebirthProtocol && (!rebirth || rebirth.lockUntilMs > b.lastTickGameMs)) return false
  const count = volleyGunCountOf(w), mul = playerBlindDamageMul(b.distanceM, w)
  const resists = previewResists(b, foe)
  let hp = b.units[foe.tag].hp
  for (let gun = 0; gun < Math.min(count, hits); ++gun) {
    const raw = ceilFinalQuantity(volleyDamageShareOf(damage, count, gun) * mul)
    const secondary = includeSecondary && raw > 0 && secondaryVolleyHit(w, damage, count, gun, mul)
    if (secondary && secondary.dmg > 0) {
      const main = applyDamageExact(hp, resists, raw, type).hp
      hp = finalizeHitDamage(hp, applyDamageExact(main, resists, secondary.dmg, secondary.type).hp).hp
    } else hp = applyDamage(hp, resists, raw, type).hp
    if (hp.s + hp.a + hp.h <= 0) return true
  }
  return false
}

type Shot = NonNullable<ReturnType<typeof loadout>>
interface Opening { order: number[]; light: number; target: UnitSpec; relief?: string; deferred?: boolean }
interface AimChange { foe: UnitSpec; id?: string; sourceTag: string; targetTag?: string; mastery?: boolean }

function readyShots(b: BattleState, unit: UnitSpec, fireRate: number): Shot[] {
  const cds = b.units[unit.tag].weapons, ready: Shot[] = []
  for (let wi = 0; wi < unit.weapons.length; wi++) {
    const w = unit.weapons[wi]
    if ((cds[wi] ?? 0) > 0 || w.src === 'drone' || w.allFoes || w.canHitDrones) continue
    const shot = loadout(b, unit, w, wi)
    if (shot) ready.push({ ...shot, damage: shipVolley(shot.damage, fireRate) })
  }
  return ready
}

function leadWith(unit: UnitSpec, first: number, light: number, target: UnitSpec): Opening {
  const order = unit.weapons.map((_, i) => i)
  order[first] = light
  order[light] = first
  return { order, light, target }
}

function supplied(b: BattleState, unit: UnitSpec, ready: Shot[], shot: Shot): boolean {
  return !shot.cost || ready.reduce((sum, r) => sum + (r.type === shot.type ? r.cost : 0), 0)
    <= battleAmmoAvailable(b, unit.tag, shot.type)
}

function interveningFire(b: BattleState, unit: UnitSpec, before: number): boolean {
  return unit.weapons.some((w, i) => i < before && !w.disabled && !w.repairDrone
    && (b.units[unit.tag].weapons[i] ?? 0) <= 0
    && (w.canHitDrones || (w.allFoes || w.src === 'drone') && playerWeaponInRange(b.distanceM, w)))
}

function finishableFoe(b: BattleState, alive: UnitSpec[], w: WeaponSpec, damage: number, type: DamageType,
  except: UnitSpec, deferred?: UnitSpec): UnitSpec | undefined {
  return alive.filter(f => f !== except && f !== deferred && wounded(b, f))
    .sort((a, c) => remaining(b, a) - remaining(b, c))
    .find(f => canFinish(b, f, w, damage, type, true))
}

export class CrewTargeting {
  private readonly breaks = new Map<string, UnitSpec>()
  private readonly shots = new Map<string, UnitSpec>()
  private readonly relayed = new Set<string>()
  private readonly readers: UnitSpec[]
  private signalAnswered = false

  constructor(private readonly b: BattleState, private readonly fleet: readonly UnitSpec[], private readonly foes: UnitSpec[],
    private readonly fireRate = 1) {
    this.readers = fleet.filter(u => {
      const p = this.profile(u)
      if (!p?.masteries?.includes('signal-reading') || !p.actions?.includes('signal-reading')
        || !isAlive(b, u.tag) || !unlocked(u)) return false
      const ready = u.weapons.filter((w, i) => w.src !== 'drone' && (b.units[u.tag].weapons[i] ?? 0) <= 0
        && loadout(b, u, w, i, true))
      return ready.some(w => !w.allFoes && !w.canHitDrones && b.distanceM > w.maxRangeM)
        && !ready.some(w => playerWeaponInRange(b.distanceM, w))
    })
  }

  private profile(unit: UnitSpec) {
    const p = this.b.crew?.byTag[unit.tag]
    return p?.teamId ? p : undefined
  }

  private normalOpening(b: BattleState, unit: UnitSpec, ready: Shot[]): Opening | undefined {
    if (ready.length < 2) return
    const targets = this.foes.filter(f => isFoeEngageable(b, f.tag) && wounded(b, f))
      .sort((a, c) => remaining(b, a) - remaining(b, c))
    if (!targets.length) return
    const first = ready[0].wi
    const sorted = [...ready].sort((a, c) => a.damage - c.damage)
    for (const shot of sorted) {
      if (shot.damage >= sorted[sorted.length - 1].damage) break
      if (!supplied(b, unit, ready, shot)) continue
      const target = targets.find(f => canFinish(b, f, unit.weapons[shot.wi], shot.damage, shot.type))
      if (target) return leadWith(unit, first, shot.wi, target)
    }
  }

  opening(unit: UnitSpec): Opening | undefined {
    const b = this.b, p = this.profile(unit)
    if (!p || !unlocked(unit) || unit.weapons.length < 2) return
    const reading = p.actions?.includes('target-reading')
    const relief = b.meWebDebuffs && p.actions?.includes('shared-timing') && p.masteries?.includes('shared-timing')
    if (!reading && !relief) return
    const ready = readyShots(b, unit, this.fireRate)
    if (ready.length < 2) return
    const normal = reading ? this.normalOpening(b, unit, ready) : undefined
    if (!relief) return normal
    const alive = this.foes.filter(f => isFoeEngageable(b, f.tag))
    const relay = alive.length > 1 && this.relay(unit, alive)
    if (!relay) return normal
    const first = ready[0], lead = ready.find(r => r.wi === normal?.light) ?? first
    if (!supplied(b, unit, ready, first)) return normal
    const light = ready.filter(r => r.damage < lead.damage && supplied(b, unit, ready, r))
      .sort((a, c) => a.damage - c.damage)
      .find(r => canFinish(b, relay.foe, unit.weapons[r.wi], r.damage, r.type))
    if (!light || interveningFire(b, unit, Math.max(lead.wi, light.wi))) return normal
    return { ...leadWith(unit, first.wi, light.wi, relay.foe), relief: relay.ally.tag }
  }

  record(unit: UnitSpec, target: UnitSpec, brokeShield: boolean): void {
    this.shots.set(unit.tag, target)
    if (brokeShield) this.breaks.set(unit.tag, target)
  }

  private webSource(tag: string, alive: UnitSpec[]) {
    const web = this.b.meWebDebuffs?.[tag]
    if (web && web.atMs <= this.b.lastTickGameMs && this.b.distanceM <= WEB_BREAK_DIST_M && isAlive(this.b, tag))
      return alive.find(f => f.tag === web.byTag)
  }

  private relay(unit: UnitSpec, alive: UnitSpec[], b = this.b) {
    if (!b.meWebDebuffs) return
    for (const ally of this.fleet) {
      if (ally === unit || this.relayed.has(ally.tag)) continue
      const source = this.webSource(ally.tag, alive)
      if (!source || ally.weapons.some((w, i) => loadout(b, ally, w, i))) continue
      const responder = this.fleet.find(u => u !== ally && isAlive(b, u.tag) && unlocked(u)
        && this.profile(u)?.actions?.includes('shared-timing')
        && (u === unit || u.weapons.some((w, i) => !w.allFoes && w.src !== 'drone' && loadout(b, u, w, i))))
      if (responder !== unit) continue
      return { foe: source, ally }
    }
  }

  private jammer(alive: UnitSpec[], strongest: boolean) {
    const b = this.b, ew = b.rangeEw
    if (meJammerNetOf(b, this.foes) <= 0) return
    let best: UnitSpec | undefined, power = 0
    if (b.rangeEwVersion === 1) {
      if (!ew || ew.simulationTotals?.foe !== undefined) return
      const live = ew.foe.filter(row => isAlive(b, row.id))
      if (live.reduce((sum, row) => sum + row.total, 0) <= ew.meStrength) return
      for (const row of live) {
        if (!(row.equipment > 0 || row.extra > 0) || row.total <= power) continue
        const foe = alive.find(f => f.tag === row.id)
        if (!foe) continue
        if (!strongest) return foe
        best = foe
        power = row.total
      }
    } else for (const foe of alive) {
      const pct = foe.foeRangeDebuffPct ?? 0
      if (pct <= power || pct >= 1) continue
      if (!strongest) return foe
      best = foe
      power = pct
    }
    return best
  }

  private watcher(unit: UnitSpec) {
    return this.fleet.find(u => u !== unit && isAlive(this.b, u.tag) && this.profile(u)?.actions?.includes('spectrum-watch'))
  }

  private priority(unit: UnitSpec, alive: UnitSpec[], watch: UnitSpec | undefined, b = this.b): AimChange | undefined {
    const { actions, habits } = this.profile(unit)!
    function aim(foe: UnitSpec, id: string, sourceTag = unit.tag, targetTag?: string): AimChange {
      return { foe, id, sourceTag, targetTag }
    }
    if (actions?.includes('shared-timing')) {
      const relay = this.relay(unit, alive, b)
      if (relay) return aim(relay.foe, 'shared-timing', unit.tag, relay.ally.tag)
    }
    const signal = actions?.includes('signal-reading') ? 'signal-reading' : habits?.includes('last-look') ? 'last-look' : undefined
    if (signal) {
      const source = this.webSource(unit.tag, alive)
      if (source) return aim(source, signal)
    }
    const ownWatch = actions?.includes('spectrum-watch')
    if (watch || ownWatch) {
      for (const ally of this.fleet) {
        if (ally === unit || !ownWatch && !this.profile(ally)?.actions?.includes('spectrum-watch')) continue
        const source = this.webSource(ally.tag, alive)
        if (source) return ownWatch ? aim(source, 'spectrum-watch', unit.tag, ally.tag)
          : aim(source, 'spectrum-watch', ally.tag, unit.tag)
      }
    }
    const strongest = !!actions?.includes('ghost-channel')
    if (strongest || signal || ownWatch || watch) {
      const source = this.jammer(alive, strongest)
      if (source) {
        if (strongest) return aim(source, 'ghost-channel')
        if (signal) return aim(source, signal)
        if (ownWatch) return aim(source, 'spectrum-watch')
        if (watch) return aim(source, 'spectrum-watch', watch.tag, unit.tag)
      }
    }
  }

  private nextFinisher(unit: UnitSpec, opening: Opening, alive: UnitSpec[]): UnitSpec | undefined {
    const start = this.fleet.indexOf(unit)
    if (start + 1 >= this.fleet.length) return
    const b = this.b, ledger = b.expeditionAmmo
    const preview = { ...b, ammo: { ...b.ammo }, expeditionAmmo: ledger && { ...ledger, stock: { ...ledger.stock } } }
    for (let i = start; i < this.fleet.length; i++) {
      const ally = this.fleet[i]
      if (!isAlive(b, ally.tag)) continue
      if (i > start && unlocked(ally) && this.profile(ally)?.actions?.includes('target-reading')
        && !this.priority(ally, alive, this.watcher(ally), preview)) {
        const ready = readyShots(preview, ally, this.fireRate)
        if (ready.length >= 2 && !interveningFire(preview, ally, ready[0].wi)
          && this.normalOpening(preview, ally, ready)?.target === opening.target) return ally
      }
      const pending = i === start ? opening.order.slice(opening.order.indexOf(opening.light) + 1) : ally.weapons.keys()
      for (const wi of pending) {
        const w = ally.weapons[wi]
        if (w.kind === 'fixed' || (b.units[ally.tag].weapons[wi] ?? 0) > 0) continue
        const shot = loadout(preview, ally, w, wi, w.canHitDrones)
        if (shot?.cost) consumeBattleAmmo(preview, ally.tag, shot.type, shot.cost)
      }
    }
  }

  choose(unit: UnitSpec, wi: number, type: DamageType, ordinary: UnitSpec, opening: Opening | undefined,
    attacker: UnitSpec, bal: BattleBalance, hitMul: number, volleyDamage: number): AimChange | undefined {
    const b = this.b, w = unit.weapons[wi], profile = this.profile(unit)
    if (!unlocked(unit) || w.allFoes) return
    const actions = profile?.actions, habits = profile?.habits
    const watch = this.watcher(unit)
    const station = autonomousStation(b)
    if (!station && (!profile || !actions?.length && !habits?.length && !watch && !this.readers.length)) return
    const alive = this.foes.filter(f => isFoeEngageable(b, f.tag))
    if (alive.length < 2) return
    const assigned = (): AimChange | undefined => {
      if (!station) return
      const foe = stationRoleTarget(b, this.fleet, alive, w, type, ordinary)
      if (foe && !this.holdFocus(ordinary) && !canFinish(b, ordinary, w, volleyDamage, type, true)) return { foe, sourceTag: unit.tag }
    }
    if (!profile) return assigned()
    function changed(foe: UnitSpec, id: string): AimChange | undefined {
      if (foe.tag !== ordinary.tag) return { foe, id, sourceTag: unit.tag }
    }
    if (opening?.relief && opening.light === wi && this.webSource(opening.relief, alive) === opening.target) {
      this.relayed.add(opening.relief)
      return { foe: opening.target, id: 'shared-timing', sourceTag: unit.tag, targetTag: opening.relief, mastery: true }
    }
    const priority = this.priority(unit, alive, watch)
    if (priority) {
      if (priority.id === 'shared-timing') this.relayed.add(priority.targetTag!)
      return priority.foe.tag !== ordinary.tag ? priority : undefined
    }
    if (opening?.light === wi && !opening.relief && alive.includes(opening.target)) {
      const ally = profile.masteries?.includes('target-reading') && this.nextFinisher(unit, opening, alive)
      if (ally) {
        opening.deferred = true
        const foe = finishableFoe(b, alive, w, volleyDamage, type, opening.target)
          ?? (ordinary === opening.target ? alive.find(f => f !== opening.target)! : ordinary)
        return { foe, id: 'target-reading', sourceTag: unit.tag, targetTag: ally.tag, mastery: true }
      }
      return changed(opening.target, 'target-reading')
    }
    if (actions?.includes('firing-solution') || actions?.includes('wing-anchor')) {
      for (const [tag, target] of this.breaks) {
        const id = tag === unit.tag ? 'firing-solution' : 'wing-anchor'
        if (!alive.includes(target) || !actions.includes(id)) continue
        const hp = b.units[target.tag].hp
        if (hp.s > 0 || hp.a <= 0) continue
        if (tag === unit.tag && typeLayerMult(type, 'armor') * (1 - (previewResists(b, target).armor?.[type] ?? 0)) < 1) continue
        this.breaks.delete(tag)
        return changed(target, id)
      }
    }
    if (actions?.includes('watch-battery')) {
      const charging = alive.find(f => b.foeCharges?.[f.tag]?.on)
      if (charging) return changed(charging, 'watch-battery')
    }
    if (actions?.includes('formation-reading')) {
      const pinned = alive.find(f => {
        const tag = b.foeWebDebuffs?.[f.tag]?.byTag
        const ally = tag && this.fleet.find(u => u !== unit && u.tag === tag)
        return ally && isAlive(b, ally.tag) && ally.myCaptureWeb && b.distanceM <= ally.myCaptureWeb.breakM
          && b.myWebs?.[ally.tag]?.targetTag === f.tag
      })
      if (pinned) return changed(pinned, 'formation-reading')
    }
    if (habits?.includes('crossfire')) {
      for (const [tag, target] of this.shots) if (tag !== unit.tag && alive.includes(target)) return changed(target, 'crossfire')
    }
    if (habits?.includes('soft-target')) {
      const finish = (foe: UnitSpec) => canFinish(b, foe, w, volleyDamage, type)
      const soft = alive.filter(f => {
        const max = b.units[f.tag].hpMax ?? f.hp
        return f !== ordinary && remaining(b, f) * 10 <= max.s + max.a + max.h
      })
        .sort((a, c) => remaining(b, a) - remaining(b, c)).find(finish)
      if (soft && !finish(ordinary)) return changed(soft, 'soft-target')
    }
    if (actions?.includes('lead-bracket') && w.kind !== 'beam') {
      const chance = (f: UnitSpec) => clamp(0, 1, hitChance(w, attacker, f, b.distanceM, bal) * hitMul)
      const best = alive.reduce((pick, f) => chance(f) > chance(pick) ? f : pick, ordinary)
      if (chance(best) - chance(ordinary) >= .15 - Number.EPSILON) return changed(best, 'lead-bracket')
    }
    if (!this.signalAnswered && this.readers.length && !w.canHitDrones) {
      const reader = this.readers.find(u => u !== unit && !this.webSource(u.tag, alive))
      const foe = reader && (this.jammer(alive, false) ?? (station && b.meWebDebuffs && !b.foeCharges?.[ordinary.tag]?.on
        ? this.fleet.map(ally => ally === reader ? undefined : this.webSource(ally.tag, alive)).find(Boolean)
        : undefined))
      if (reader && foe) {
        this.signalAnswered = true
        return foe !== ordinary ? { foe, id: 'signal-reading', sourceTag: reader.tag, targetTag: unit.tag, mastery: true } : undefined
      }
    }
    if (station && !w.canHitDrones && actions?.includes('shared-timing') && profile.masteries?.includes('shared-timing')
      && typeLayerMult(type, 'armor') >= 1 && b.units[ordinary.tag].hp.s > 0 && !this.holdFocus(ordinary)) {
      for (const [tag, foe] of this.breaks) {
        if (tag === unit.tag || !isAlive(b, tag) || !alive.includes(foe) || b.units[foe.tag].hp.s > 0 || b.units[foe.tag].hp.a <= 0) continue
        if (canFinish(b, ordinary, w, volleyDamage, type, true) || foe.evasion > ordinary.evasion && w.kind !== 'beam') continue
        if (typeLayerMult(type, 'armor') < typeLayerMult(type, 'shield') && !canFinish(b, foe, w, volleyDamage, type, true)) continue
        this.breaks.delete(tag)
        return { foe, id: 'shared-timing', sourceTag: unit.tag, targetTag: tag, mastery: true }
      }
    }
    if (actions?.includes('target-reading') && profile.masteries?.includes('target-reading')
      && !w.canHitDrones && (w.kind === 'gun' || w.kind === 'beam')) {
      const foe = finishableFoe(b, alive, w, volleyDamage, type, ordinary, opening?.deferred ? opening.target : undefined)
      if (foe && !canFinish(b, ordinary, w, volleyDamage, type, true)
        && (!station || this.safeSwitch(foe, ordinary, w, type, volleyDamage, attacker, bal, hitMul)))
        return { foe, id: 'target-reading', sourceTag: unit.tag, mastery: true }
    }
    return assigned()
  }

  private safeSwitch(foe: UnitSpec, current: UnitSpec, w: WeaponSpec, type: DamageType, damage: number,
    attacker: UnitSpec, bal: BattleBalance, mul: number): boolean {
    const b = this.b
    if (this.holdFocus(current)) return false
    const exposed = (u: UnitSpec) => {
      const hp = b.units[u.tag].hp
      return typeLayerMult(type, hp.s > 0 ? 'shield' : hp.a > 0 ? 'armor' : 'hull')
    }
    if (exposed(current) > exposed(foe)) return false
    if (w.kind === 'beam') return true
    const chance = (target: UnitSpec) => clamp(0, 1, hitChance(w, attacker, target, b.distanceM, bal) * mul)
    const odds = chance(foe)
    if (odds < chance(current)) return false
    const guns = volleyGunCountOf(w)
    const hits = guns === 1 ? Math.round(odds) : Math.floor(guns * odds)
    return hits > 0 && canFinish(b, foe, w, damage, type, true, hits)
  }

  private holdFocus(target: UnitSpec): boolean {
    const b = this.b
    if (b.foeCharges?.[target.tag]?.on || b.foeWebDebuffs?.[target.tag] || target.foeFocusArray || target.foeSupportCall) return true
    for (const shot of this.shots.values()) if (shot === target) return true
    const since = b.lastTickGameMs - 1000
    return wounded(b, target) && b.fx.some(e => e.side === 'me' && e.to === target.tag && e.src !== 'drone'
      && !e.pd && e.hit && (e.dmg ?? 0) > 0 && e.atMs > since && e.atMs <= b.lastTickGameMs && isAlive(b, e.tag))
  }
}
