import type { PlayerStationGameRuntime as Runtime } from './gameRuntime'
import { advanceWork, workRemaining } from './adjacency'
import { PLAYER_FACILITIES, STATION_LIFE_DRAW } from './rules'
import { emergencySupply, playerStationPower } from './runtime'
import { researchCompleted } from './research'

// 储量以电力 × 毫秒计。一块电池可让一级生命维持和服务中心撑过一轮服务中心建设。
export const BATTERY_CAPACITY = (STATION_LIFE_DRAW[1] + PLAYER_FACILITIES.service.power) * PLAYER_FACILITIES.service.durationMs
const repairDraw = 4

export function batteryView(rt: Runtime) {
  const { g } = rt
  if (!g.active || !g.station.built || !researchCompleted(g.research, 'station-battery')) return
  const rescue = researchCompleted(g.research, 'station-rescue-power')
  const cells = g.station.cells.flatMap(({ kind, enabled, cellIndex }) => {
    if (kind !== 'power' || g.station.projects.some(p => p.cellIndex === cellIndex)) return []
    const battery = g.development.batteries?.[cellIndex]
    return [{ cellIndex, enabled, installed: !!battery, charge: battery?.charge ?? 0,
      rescue: rescue && !!battery?.rescue, damaged: g.development.damaged.includes(cellIndex) }]
  })
  const active = cells.filter(c => c.enabled && c.installed)
  const charge = active.reduce((n, c) => n + c.charge, 0)
  const authorized = active.reduce((n, c) => n + (c.rescue ? c.charge : 0), 0)
  const room = active.reduce((n, c) => n + (c.damaged ? 0 : BATTERY_CAPACITY - c.charge), 0)
  const power = playerStationPower(g.station, g.station.projects, rt.host)
  const residents = g.population.people.filter(p => p.status !== 'dormant').length
  const supply = emergencySupply(g.station, rt.host, residents, power)
  const lifePower = charge >= supply.draw ? supply.draw : 0
  const repair = authorized >= repairDraw && charge >= lifePower + repairDraw && power.supply < power.demand + repairDraw
    ? g.development.projects.find(p => p.kind === 'repair' && !p.paused
      && g.station.cells.some(c => c.cellIndex === p.cellIndex && ['power', 'life-support', 'service'].includes(c.kind)))
    : undefined
  const repairPower = repair ? repairDraw : 0
  const rate = lifePower || repairPower ? -lifePower - repairPower : room ? Math.max(0, power.supply - power.demand) : 0
  const remainingMs = rate < 0 ? Math.min(Math.floor(charge / -rate), repair ? Math.floor(authorized / repairDraw) : Infinity)
    : rate > 0 ? Math.ceil(room / rate) : Infinity
  return { cells, rescue, rate, remainingMs, repairPower, lifePower, repairCell: repair?.cellIndex,
    supported: lifePower ? supply.capacity : 0, service: supply.service, residents, charge, capacity: active.length * BATTERY_CAPACITY }
}

export function batteryReception(rt: Runtime) {
  const { g } = rt
  const capacity = playerStationPower(g.station, g.station.projects, rt.host).populationCapacity
  if (rt.ready()) return { ready: true, capacity }
  const reserve = g.population.trip?.people.length && g.development.batteries ? batteryView(rt) : undefined
  if (reserve?.service && reserve.supported && reserve.supported >= reserve.residents)
    return { ready: true, capacity: reserve.supported }
  return { ready: false, capacity }
}

export function assistedRepairMs(baseMs: number, cell: number, reserve: ReturnType<typeof batteryView>) {
  if (reserve?.repairCell !== cell) return baseMs
  return baseMs - Math.min(Math.floor(baseMs / 2), reserve.remainingMs)
}

export function batteryNext(rt: Runtime) {
  const view = batteryView(rt)
  if (view?.repairCell === undefined) return view?.remainingMs ?? Infinity
  const job = rt.g.development.projects.find(p => p.kind === 'repair' && p.cellIndex === view.repairCell)!
  const ms = workRemaining(job, job.durationMs, rt.factor(view.repairCell, 'repair'))
  return Math.min(view.remainingMs, assistedRepairMs(ms, view.repairCell, view))
}

export function advanceBattery(rt: Runtime, step: number) {
  if (!step || !rt.g.development.batteries) return
  if (!Number.isSafeInteger(step) || step < 0) throw new Error('Invalid battery elapsed time')
  const view = batteryView(rt)
  if (!view?.rate) return
  const { batteries, projects } = rt.g.development
  const active = view.cells.filter(c => c.enabled && c.installed)
  if (view.rate > 0) {
    let energy = Math.min(step, view.remainingMs) * view.rate
    for (const cell of active) {
      if (cell.damaged) continue
      const amount = Math.min(energy, BATTERY_CAPACITY - cell.charge)
      batteries[cell.cellIndex].charge += amount
      energy -= amount
    }
    return
  }
  const elapsed = Math.min(step, view.remainingMs)
  function drain(energy: number, repair: boolean) {
    for (const cell of active) {
      if (repair && !cell.rescue) continue
      const battery = batteries![cell.cellIndex]
      const amount = Math.min(energy, battery.charge)
      energy -= amount
      battery.charge -= amount
      if (!energy) break
    }
  }
  if (view.repairCell !== undefined) {
    const job = projects.find(p => p.kind === 'repair' && p.cellIndex === view.repairCell)!
    const factor = rt.factor(view.repairCell, 'repair')
    const extra = Math.min(elapsed, Math.floor(workRemaining(job, job.durationMs, factor) / 2))
    advanceWork(job, extra, factor)
    drain(elapsed * view.repairPower, true)
  }
  active.sort((a, b) => Number(a.rescue) - Number(b.rescue))
  drain(elapsed * view.lifePower, false)
}
