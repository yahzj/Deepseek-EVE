import { PlayerStationGameRuntime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import { playerStationCommand, playerStationPower } from '../../../../../../../packages/core/src/playerStation/runtime'
import { developmentPower, stationDevelopmentCommand } from '../../../../../../../packages/core/src/playerStation/development'
import { PLAYER_FACILITIES, STATION_LIFE_DRAW } from '../../../../../../../packages/core/src/playerStation/rules'
import type { PlayerFacilityKind } from '../../../../../../../packages/core/src/playerStation/types'
import type { PlannedWork } from '../../../../../../../packages/core/src/playerStation/plannedWorks'

type Scenario = PlannedWork | { kind: 'toggle'; cellIndex: number } | { kind: 'work'; cellIndex: number }
type Runtime = PlayerStationGameRuntime

function readPower(rt: Runtime) {
  const { station, development } = rt.g
  const power = playerStationPower(station, station.projects, rt.host)
  const working = rt.host.workingCells?.() ?? []
  const jobs = developmentPower(development, rt.developmentHost).running
  const draw = station.cells.reduce((sum, cell) => {
    if (!power.onlineCells.has(cell.cellIndex)) return sum
    const def = PLAYER_FACILITIES[cell.kind]
    const n = working.filter(i => i === cell.cellIndex).length
    if (cell.kind === 'life-support') return sum + STATION_LIFE_DRAW[development.levels[cell.cellIndex] ?? 1]
    return sum + (n && def.workPower ? def.workPower * n : def.power)
  }, power.constructionDemand)
  return { ...power, jobs, draw }
}

export function projectPower(rt: Runtime, action: Scenario) {
  const g = rt.g
  const station = { ...g.station, cells: g.station.cells.map(cell => ({ ...cell })), projects: [...g.station.projects] }
  const development = { ...g.development, projects: [...g.development.projects] }
  const next = new PlayerStationGameRuntime({ ...rt.state, playerStation: { ...g, station, development } }, rt.ctx)
  const before = readPower(rt)
  const index = action.cellIndex
  let failure: string | undefined
  // 仅假定备料齐全，其余开工门槛仍走正式命令。预演不执行宿主扣料或经营预排。
  if (action.kind === 'work') {
    const working = [...(next.host.workingCells?.() ?? []), action.cellIndex]
    next.host.workingCells = () => working
  } else if (action.kind === 'toggle' || action.kind === 'build') {
    const result = playerStationCommand(station, { ...next.host, take: () => true }, action.kind === 'toggle'
      ? { kind: 'toggle', cellIndex: action.cellIndex }
      : { kind: station.cells.some(c => c.cellIndex === index) ? 'replace' : 'build', facility: action.facility, cellIndex: action.cellIndex })
    if (!result.ok) failure = result.reason
  } else {
    const result = stationDevelopmentCommand(development, { ...next.developmentHost, take: () => true },
      action.kind === 'expand' ? { kind: 'expand' } : { kind: action.kind, cellIndex: action.cellIndex })
    if (!result.ok) failure = result.reason
  }
  const after = readPower(next)
  const lost = station.cells.filter(c => c.enabled && before.onlineCells.has(c.cellIndex) && !after.onlineCells.has(c.cellIndex))
  const restored = station.cells.filter(c => c.cellIndex !== index && !before.onlineCells.has(c.cellIndex) && after.onlineCells.has(c.cellIndex))
  const builds = g.station.projects.filter(p => before.powered.has(p) && !after.powered.has(p))
  const upgrades = g.development.projects.filter((_, i) => before.jobs.has(i) && !after.jobs.has(i))
  const offline = index !== undefined && (action.kind === 'work' || action.kind === 'toggle')
    && station.cells.some(c => c.cellIndex === index && c.enabled) && !after.onlineCells.has(index)
  return { failure, offline, lost, restored, builds, upgrades, stoppedReception: before.receptionReady && !after.receptionReady,
    demand: after.demand, supply: after.supply, draw: after.draw, delta: after.draw - before.draw,
    free: after.supply - after.draw, capacity: after.populationCapacity }
}

export function jobLoad(rt: Runtime, index: number, kind: PlayerFacilityKind) {
  const def = PLAYER_FACILITIES[kind]
  if (!def.workPower) return undefined
  const n = (rt.host.workingCells?.() ?? []).filter(id => id === index).length
  const slots = rt.g.development.levels[index] ?? 1
  return { standby: def.power, extra: def.workPower - def.power, more: n < slots }
}
