import type { BattleState, GameState } from '../state'
import type { AnomalyDef, FoeShipSlot, SimContext } from '../types'
import { isAlive } from '../combat/combatMath'
import { enumerateShipUnits } from '../combat/foeCard'
import { foeKillCount } from '../combat/foes/reinforcements'
import { autonomousStation } from '../combat/stationFirePlan'
import { BATTLE_ARRIVAL_FLY_MS } from '../combat/combatFx'
import { BATTLE_VOLLEY_WINDOW_MS } from '../combat/constants'
import { PIRATE_SCALE, PIRATE_WAVES, SHIPS } from './pirateDirectorFleet'
import { STATION_SECURITY_SOURCES, type SecurityBattleOptions } from './securityModel'
import { siegePack, siegeTasks, type ActiveTarget, type PiratePack as Pack, type PirateTask as Task } from './siegeBattle'

const hulls = ['skiff', 'corvette', 'sniper', 'warlord'] as const

const standard: Record<number, Pack> = {
  1: [1, 0, 0, 0], 2: [1, 1, 0, 0], 3: [1, 1, 1, 0], 4: [1, 2, 1, 0],
  5: [2, 2, 1, 0], 6: [2, 2, 2, 0], 7: [2, 3, 2, 0], 8: [2, 3, 2, 1],
  9: [2, 4, 2, 1], 10: [2, 4, 3, 1], 12: [2, 5, 4, 1],
}
const special: Partial<Record<number, Pack>> = {
  1: [2, 0, 0, 0], 2: [1, 2, 0, 0], 8: [1, 4, 3, 0],
  9: [4, 3, 2, 1], 10: [2, 6, 3, 1], 11: [1, 5, 5, 1],
}

const scout: Task = { hull: 'skiff', withdrawMs: 30_000 }
const jammer: Task = { hull: 'corvette', withdrawMs: 30_000 }
const heavy: Task = { hull: 'warlord' }
const leader: Task = { ...heavy, breakOnKill: true }
const tasks: readonly (readonly (Task | undefined)[])[] = [
  [scout], [scout], [scout], [{ ...scout, breakOnKill: true }],
  [{ hull: 'corvette' }], [{ hull: 'sniper', breakOnKill: true }], [{ hull: 'corvette' }], [heavy],
  [jammer], [], [], [{ hull: 'sniper' }],
  [scout, { hull: 'corvette' }, scout], [{ hull: 'corvette' }, heavy],
  [jammer, undefined, scout], [undefined, undefined, leader, leader],
]

function slots(ctx: SimContext, pack: Pack, scale: number, wave: number, task?: Task, second?: Task): FoeShipSlot[] {
  const ships: FoeShipSlot[] = []
  let tail: FoeShipSlot | undefined
  for (const [i, count] of pack.entries()) {
    if (!count) continue
    const ship = ctx.foeShips?.get('foe-pirate-' + hulls[i])
    if (!ship) throw new Error('Missing station pirate ship')
    const slot = { ship, wave, hpMul: scale, dmgMul: scale }
    const main = task?.hull === hulls[i]
    if (main) ships.unshift({ ...slot, count: 1 })
    const extra = second?.hull === hulls[i]
    if (extra) tail = { ...slot, count: 1, escort: true }
    const rest = count - Number(main) - Number(extra)
    if (rest < 0) throw new Error('Invalid pirate objectives')
    if (rest) ships.push({ ...slot, count: rest, escort: !!task })
  }
  if (tail) ships.push(tail)
  return ships
}

function garrison(state: GameState, sourceId: string, owned: SecurityBattleOptions['owned']) {
  const index = STATION_SECURITY_SOURCES.findIndex(s => s.id === sourceId)
  const g = state.playerStation
  const available = g?.frontier?.director.bases[index]?.ships ?? SHIPS[index]
  if (!Number.isInteger(available) || available < 0 || available > SHIPS[index]) throw new Error('Invalid pirate garrison')
  const { outer, last, scale } = [
    { outer: 3, last: 6, scale: 1 },
    { outer: 6, last: 6, scale: 1.5 },
    { outer: 8, last: 10, scale: 2 },
  ][index]
  const mission = owned !== 'guard' && g?.security[owned]
  const cutoff = mission && mission.stage === 'cutoff' && mission.sourceId === sourceId
  const size = cutoff ? Math.min(outer, Math.ceil(available / 2)) : available
  return { sizes: size > last ? [size - last, last] : size ? [size] : [], scale }
}

export interface PirateBattle {
  ctx: SimContext
  card: AnomalyDef
  target?: ActiveTarget
  targets: ActiveTarget[]
}

export function pirateBattle(state: GameState, ctx: SimContext, sourceId: string, options: SecurityBattleOptions): PirateBattle {
  const source = ctx.anomalies.get(sourceId)
  if (!source || [options.pirate, options.stronghold, options.siege].filter(Boolean).length !== 1)
    throw new Error('Invalid station pirate battle')
  const ships: FoeShipSlot[] = []
  let sizes: number[], task: Task | undefined, second: Task | undefined
  if (options.siege) {
    const order = options.siege, pack = siegePack(order)
    const objectives = siegeTasks(order)
    task = objectives[0]
    second = objectives[1]
    sizes = [pack.reduce((sum, n) => sum + n, 0)]
    ships.push(...slots(ctx, pack, order.scale, 0, task, second))
    if (order.line === 'trade' || order.line === 'supply') {
      for (const slot of ships) slot.split = order.line === 'trade'
        ? { s: .7, a: .15, h: .15 } : { s: .15, a: .7, h: .15 }
    }
  } else if (options.pirate) {
    const { action, wave } = options.pirate
    const size = PIRATE_WAVES[action]?.[wave]
    if (!Number.isInteger(action) || !Number.isInteger(wave) || !size) throw new Error('Invalid station pirate wave')
    const objectives = siegeTasks(options.pirate)
    task = objectives[0] ?? tasks[action]?.[wave]
    if (!task) throw new Error('Missing station pirate objective')
    second = objectives[1]
    sizes = [size]
    ships.push(...slots(ctx, special[action] ?? standard[size], PIRATE_SCALE[action], 0, task, second))
    if (ships[0].escort || ships.reduce((n, s) => n + s.count!, 0) !== size) throw new Error('Invalid station pirate formation')
  } else {
    const defenders = garrison(state, sourceId, options.owned)
    sizes = defenders.sizes
    sizes.forEach((size, wave) => ships.push(...slots(ctx, standard[size], defenders.scale, wave)))
  }
  const total = sizes.reduce((n, size) => n + size, 0)
  const card = { ...source, foeFormation: undefined, ships, waves: sizes.map(units => ({ units, hpShare: units / total })) }
  const targets: ActiveTarget[] = []
  if (task) {
    const units = enumerateShipUnits(card, 0)
    targets.push({ ...task, tag: units[0].tag })
    if (second) targets.push({ ...second, tag: units.at(-1)!.tag })
  }
  return { ctx: { ...ctx, anomalies: new Map(ctx.anomalies).set(sourceId, card) }, card, target: targets[0], targets }
}

export function pirateStepMs(battle: BattleState, encounter?: PirateBattle): number {
  const live = encounter?.targets.filter(t => isAlive(battle, t.tag))
  if (!live?.length) return 1000
  const target = live[0]
  const elapsed = battle.lastTickGameMs - battle.startedAtGameMs
  const remaining = Math.min(...live.map(t => t.withdrawMs ?? Infinity)) - elapsed
  // 只延后对护卫的锁定。护卫照常移动和开火，任务舰破盾后交回常规选靶。
  const main = battle.units[target.tag]
  const opening = autonomousStation(battle) && main.hp.s > 0 && main.hp.a === main.hpMax?.a
  if (opening) for (const unit of Object.values(battle.units)) {
    if (unit.side === 'foe' && unit.tag !== target.tag) unit.enteredAtMs = battle.lastTickGameMs
  }
  return Math.min(remaining, opening ? BATTLE_ARRIVAL_FLY_MS : 1000, target.breakOnKill ? BATTLE_VOLLEY_WINDOW_MS : 1000)
}

export function settlePirateTarget(battle: BattleState, encounter: PirateBattle): void {
  const { targets, card } = encounter
  const elapsed = battle.lastTickGameMs - battle.startedAtGameMs
  // 任务舰只占首尾两格。先移走末尾，再撤主舰，余下护卫的标签和冷却不变。
  for (let i = targets.length - 1; i >= 0; i--) {
    const target = targets[i]
    if (!battle.units[target.tag]) continue
    if (target.role && target.hitMs === undefined) {
      const hit = battle.fx.find(f => f.side === 'me' && f.to === target.tag && f.hit && f.dmg)
      if (hit) target.hitMs = hit.atMs - battle.startedAtGameMs
    }
    if (battle.ended) continue
    if (!isAlive(battle, target.tag)) {
      if (target.breakOnKill) battle.ended = 'me'
      continue
    }
    if (!target.withdrawMs || elapsed < target.withdrawMs) continue
    target.escaped = true
    delete battle.units[target.tag]
    const index = i ? card.waves![0].units - 1 : 0
    card.ships = i ? card.ships!.slice(0, -1) : card.ships!.slice(1)
    battle.pdCd?.splice(index, 1)
    battle.pdFocus?.splice(index, 1)
    const escorts = enumerateShipUnits(card, 0)
    card.waves = [{ units: escorts.length, hpShare: 1 }]
    if (!escorts.some(u => isAlive(battle, u.tag))) battle.ended = escorts.length ? 'me' : 'foe'
  }
}

export function pirateBattleResult(battle: BattleState, encounter: PirateBattle) {
  const tag = encounter.target?.tag
  return { destroyed: foeKillCount(battle),
    ...(tag ? { objective: battle.units[tag]?.side === 'foe' && !isAlive(battle, tag) } : {}) }
}
