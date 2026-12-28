import type { PirateBase, PirateDetachment, PirateEvent, PirateLoot, PirateOutcome, PirateSource } from './pirateDirector'

export const PIRATE_WAVES = [[1], [2], [3], [4], [5], [6], [7], [8], [8], [10], [12], [12], [4, 6, 4], [8, 10], [6, 8, 10], [8, 8, 10, 10]] as const
export const PIRATE_SCALE = [1, 1, 1, 1.25, 1.5, 1.5, 1.5, 1.5, 1.85, 1.85, 2, 2, 2, 2, 2, 2] as const
export const SHIPS = [6, 12, 18] as const
export const STOCK: readonly PirateLoot[] = [
  { 'part-circuit': 60, 'part-frame': 140, 'part-armor-plate': 16 },
  { 'part-circuit': 124, 'part-frame': 156, 'part-lens': 40, 'part-armor-plate': 192 },
  { 'part-circuit': 64, 'part-frame': 96, 'part-armor-plate': 640 },
]
const armor = [[56], [80], [96], [35, 50, 35], [72, 88], [48, 64, 80], [56, 56, 72, 72]]
export function manifest(action: number, wave: number): PirateLoot {
  if (action < 4) return { 'part-circuit': [4, 8, 12, 20][action] }
  if (action < 8) return { 'part-frame': [24, 40, 48, 64][action - 4] }
  if (action === 8) return { 'part-lens': 40, 'part-circuit': 40 }
  return { 'part-armor-plate': armor[action - 9][wave] }
}

type Group = [PirateSource, number]
const joint: Group[][][] = [
  [[[1, 4]], [[2, 6]], [[1, 2], [2, 2]]],
  [[[0, 4], [1, 4]], [[1, 2], [2, 8]]],
  [[[1, 6]], [[2, 8]], [[1, 2], [2, 8]]],
  [[[0, 6], [1, 2]], [[1, 8]], [[1, 2], [2, 8]], [[2, 10]]],
]
export function formation(action: number, source: PirateSource): PirateDetachment[] {
  if (action < 12) return [{ source, wave: 0, ships: PIRATE_WAVES[action][0], stock: {} }]
  return joint[action - 12].flatMap((groups, wave) =>
    groups.map(([origin, ships]) => ({ source: origin, wave, ships, stock: {} })))
}
function move(from: PirateLoot, to: PirateLoot, item: string, count: number) {
  if (!count) return
  from[item] -= count
  if (from[item] === 0) delete from[item]
  to[item] = (to[item] ?? 0) + count
}
export function reserve(bases: PirateBase[], action: number, source: PirateSource, warning: boolean) {
  const forces = formation(action, source)
  const issued: PirateLoot = {}
  const needed = [0, 0, 0]
  for (const f of forces) {
    needed[f.source] += f.ships
    if (bases[f.source].cleared || bases[f.source].ships < needed[f.source]) return
  }
  if (!warning) {
    const stores = bases.map(b => ({ ...b.stock }))
    for (const [wave, size] of PIRATE_WAVES[action].entries()) {
      const units = forces.filter(f => f.wave === wave)
      for (const [item, count] of Object.entries(manifest(action, wave))) {
        let left = count
        for (const f of units) {
          const share = Math.ceil(count * f.ships / size)
          const available = Math.min(left, share, stores[f.source][item] ?? 0)
          move(stores[f.source], f.stock, item, available)
          left -= available
        }
        for (const f of units) {
          const extra = Math.min(left, stores[f.source][item] ?? 0)
          move(stores[f.source], f.stock, item, extra)
          left -= extra
        }
        if (left < count) issued[item] = (issued[item] ?? 0) + count - left
      }
    }
    const supplied = forces.filter(f => Object.keys(f.stock).length)
    if (needed.some((n, source) => n && !supplied.some(f => f.source === source))) return
    if (PIRATE_WAVES[action].some((_, wave) => !supplied.some(f => f.wave === wave))) return
    bases.forEach((b, i) => { b.stock = stores[i] })
  }
  bases.forEach((b, i) => { b.ships -= needed[i] })
  return { forces, issued }
}

export function resolveCargo(bases: PirateBase[], event: PirateEvent, result: PirateOutcome) {
  const units = event.forces.filter(f => f.wave === event.wave)
  const reward: PirateLoot = {}
  let kills = result.destroyed
  for (const f of units) {
    const n = Math.min(kills, f.ships)
    bases[f.source].destroyed += n
    f.ships -= n
    kills -= n
  }
  const size = PIRATE_WAVES[event.action][event.wave]
  for (const [item, total] of Object.entries(event.issued)) {
    const remaining = event.forces.reduce((sum, f) => sum + (f.wave >= event.wave ? f.stock[item] ?? 0 : 0), 0)
    const count = units.reduce((sum, f) => sum + (f.stock[item] ?? 0), 0)
    // 跨波沿用同一批货的取整余数，双线全截时两队合计仍为 96 块。
    const previous = event.skippedMine ? 0 : total - remaining
    const aboard = Math.floor((previous + count) * 3 / 5) - Math.floor(previous * 3 / 5)
    const field = count - aboard
    let taken = (result.intercepted ? aboard : 0) + (result.won ? field : 0)
    if (taken) reward[item] = taken
    let lost = result.won ? 0 : Math.floor(field * result.destroyed / size)
    for (const f of units) {
      const b = bases[f.source]
      const n = Math.min(taken, f.stock[item] ?? 0)
      move(f.stock, b.captured, item, n)
      taken -= n
      const waste = Math.min(lost, f.stock[item] ?? 0)
      move(f.stock, b.lost, item, waste)
      lost -= waste
      if (!f.ships) move(f.stock, b.lost, item, f.stock[item] ?? 0)
    }
  }
  return reward
}

export function dock(bases: PirateBase[], event: PirateEvent) {
  for (const f of event.forces) {
    const b = bases[f.source]
    if (b.cleared) b.destroyed += f.ships
    else b.ships += f.ships
    for (const [id, n] of Object.entries(f.stock)) move(f.stock, b.cleared ? b.lost : b.stock, id, n)
  }
}
