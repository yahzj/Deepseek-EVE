import { stationShape } from './adjacency'
import { stationSlots } from './development'
import type { PlayerStationGameRuntime } from './gameRuntime'
import { playerStationPower } from './runtime'
import { missingPeople } from './siegeRescueModel'
import type { PlayerFacilityKind } from './types'

export const STATION_ROUTE_PROSPERITY = 180
export const STATION_INDEPENDENCE_PROSPERITY = 250
export const STATION_BUILDING_PROSPERITY_CAP = 50
export const STATION_EXPANSION_PROSPERITY = 10

export function stationProsperity(rt: PlayerStationGameRuntime) {
  const { station, development, population } = rt.g
  const residents = population.people.filter(person => person.status === 'resident').length - missingPeople(rt.g).length
  const side = Math.sqrt(stationShape(development))
  const stationLevel = (side - 3) * STATION_EXPANSION_PROSPERITY
  const { onlineCells } = playerStationPower(station, station.projects, rt.host)
  const buildingSites = new Set(station.projects.map(project => project.cellIndex))
  const counted = new Set<number>()
  const kinds = new Set<PlayerFacilityKind>()
  let upgrades = 0
  for (const { kind, cellIndex, enabled } of station.cells) {
    if (!enabled || !onlineCells.has(cellIndex) || buildingSites.has(cellIndex) || counted.has(cellIndex)) continue
    counted.add(cellIndex)
    kinds.add(kind)
    upgrades += stationSlots(development, cellIndex) - 1
  }
  const buildings = Math.min(STATION_BUILDING_PROSPERITY_CAP, counted.size + kinds.size + upgrades)
  return {
    total: residents + buildings + stationLevel, residents, buildings, stationLevel,
    side, facilities: counted.size, kinds: kinds.size, upgrades,
  }
}
