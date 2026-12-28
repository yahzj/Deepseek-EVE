import type { PlayerFacilityKind } from './types'
import { ANCIENT_STATION_GALAXY_ID } from './discovery'

export const PLAYER_STATION_SITE_ID = 'site-player-home'
export const PLAYER_STATION_GALAXY_ID = ANCIENT_STATION_GALAXY_ID
/** 经船长授权的可调测试基准，非发布平衡。 */
export const PLAYER_STATION_BODY_MS = 120 * 60_000
export const PLAYER_STATION_BODY_BILL: Readonly<Record<string, number>> = {
  'min-tritanium': 1_250_000, 'part-frame': 75_000, 'part-armor-plate': 46_500,
  'part-cable': 37_500, 'part-circuit': 37_500, 'part-coolant': 37_500,
  'part-gyro': 6_250, 'part-lens': 6_250,
}
export const BODY_TRIP_LIMIT = Object.values(PLAYER_STATION_BODY_BILL).reduce((a, b) => a + b, 0)
export const STATION_OUTPUT = [0,26,40,70,106] as const
export const STATION_BEDS = [0,7,11,26,53] as const
export const STATION_LIFE_DRAW = [0,6,8,11,14] as const
export const SELECTION_POWER = 2
const trainingBuild = {
  durationMs: 90 * 60_000, engineers: 1,
  bill: { 'min-tritanium': 50_000, 'part-frame': 4_000, 'part-armor-plate': 2_000, 'part-cable': 3_000, 'part-circuit': 6_000, 'part-coolant': 4_000, 'part-lens': 2_000 },
} as const

export function selectionMaxLevel(cellCount: number) {
  return cellCount >= 25 ? 3 : cellCount >= 16 ? 2 : 0
}

export function facilityFitsStation(kind: PlayerFacilityKind, cellCount: number) {
  return kind !== 'selection' || selectionMaxLevel(cellCount) > 0
}

export const PLAYER_FACILITIES: Readonly<Record<PlayerFacilityKind, {
  nameId: string; descriptionId: string; durationMs: number; power: number; capacity: number;
  engineers?: number; workPower?: number; bill: Readonly<Record<string, number>>
}>> = {
  power: { nameId: 'ui.playerStation.power', descriptionId: 'ui.playerStation.powerDescription', durationMs: 45 * 60_000, power: 0, capacity: STATION_OUTPUT[1],
    bill: { 'min-tritanium': 100_000, 'part-frame': 2_000, 'part-armor-plate': 2_000, 'part-cable': 4_000, 'part-circuit': 2_000, 'part-coolant': 4_000 } },
  'life-support': { nameId: 'ui.playerStation.life', descriptionId: 'ui.playerStation.lifeDescription', durationMs: 60 * 60_000, power: STATION_LIFE_DRAW[1], capacity: STATION_BEDS[1],
    bill: { 'min-tritanium': 100_000, 'part-frame': 3_000, 'part-armor-plate': 4_000, 'part-cable': 2_000, 'part-circuit': 4_000, 'part-coolant': 6_000 } },
  service: { nameId: 'ui.playerStation.service', descriptionId: 'ui.playerStation.serviceDescription', durationMs: 30 * 60_000, power: 2, capacity: 0,
    bill: { 'min-tritanium': 50_000, 'part-frame': 2_000, 'part-armor-plate': 1_000, 'part-cable': 2_000, 'part-circuit': 5_000, 'part-coolant': 1_000, 'part-lens': 1_000 } },
  refinery: { nameId: 'ui.playerStation.refinery', descriptionId: 'ui.playerStation.refineryDescription', durationMs: 60 * 60_000,
    power: 1, workPower: 6, capacity: 0, engineers: 1,
    bill: { 'min-tritanium': 150_000, 'part-frame': 4_000, 'part-armor-plate': 4_000, 'part-cable': 3_000, 'part-circuit': 2_000, 'part-coolant': 8_000, 'part-gyro': 1_000 } },
  research: { nameId: 'ui.playerStation.research', descriptionId: 'ui.playerStation.researchDescription', durationMs: 90 * 60_000,
    power: 1, workPower: 4, capacity: 0, engineers: 1,
    bill: { 'min-tritanium': 50_000, 'part-frame': 3_000, 'part-armor-plate': 2_000, 'part-cable': 3_000, 'part-circuit': 8_000, 'part-coolant': 5_000, 'part-gyro': 1_000, 'part-lens': 2_000 } },
  manufacturing: { nameId: 'ui.playerStation.manufacturing', descriptionId: 'ui.playerStation.manufacturingDescription', durationMs: 90 * 60_000,
    power: 1, workPower: 5, capacity: 0, engineers: 1,
    bill: { 'min-tritanium': 150_000, 'part-frame': 6_000, 'part-armor-plate': 3_000, 'part-cable': 4_000, 'part-circuit': 4_000, 'part-coolant': 6_000, 'part-gyro': 2_000 } },
  training: { nameId: 'ui.playerStation.trainingFacility', descriptionId: 'ui.playerStation.trainingDescription',
    power: 1, workPower: 5, capacity: 0, ...trainingBuild },
  warning: { nameId: 'ui.playerStation.warning', descriptionId: 'ui.playerStation.warningDescription', durationMs: 60 * 60_000,
    power: 2, capacity: 0, engineers: 1,
    bill: { 'min-tritanium': 50_000, 'part-frame': 3_000, 'part-cable': 4_000, 'part-circuit': 5_000, 'part-coolant': 2_000, 'part-lens': 3_000 } },
  shipyard: { nameId: 'ui.playerStation.shipyard', descriptionId: 'ui.playerStation.shipyardDescription', durationMs: 150 * 60_000,
    power: 2, workPower: 12, capacity: 1, engineers: 1,
    bill: { 'min-tritanium': 300_000, 'part-frame': 18_000, 'part-armor-plate': 12_000, 'part-cable': 8_000, 'part-circuit': 6_000, 'part-coolant': 16_000, 'part-gyro': 4_000 } },
  berth: { nameId: 'ui.playerStation.berth', descriptionId: 'ui.playerStation.berthDescription', durationMs: 90 * 60_000,
    power: 1, workPower: 4, capacity: 1, engineers: 1,
    bill: { 'min-tritanium': 120_000, 'part-frame': 6_000, 'part-armor-plate': 5_000, 'part-cable': 4_000, 'part-circuit': 3_000, 'part-coolant': 6_000 } },
  selection: { nameId: 'ui.playerStation.selection', descriptionId: 'ui.playerStation.selectionDescription',
    power: SELECTION_POWER, capacity: 1, ...trainingBuild },
}
