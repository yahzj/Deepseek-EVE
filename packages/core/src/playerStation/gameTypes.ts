import type { PlayerStationState } from './types'
import type { PlayerStationPopulation } from './populationTypes'
import type { StationTraining } from './training'
import type { StationRefining } from './refining'
import type { StationMining } from './mining'
import type { StationResearch } from './research'
import type { StationDevelopment } from './development'
import type { StationAcademy } from './academy'
import type { StationManufacturing } from './manufacturing'
import type { StationCrew } from './crew'
import type { StationSecurity } from './security'
import type { StationCampaign } from './campaign'

export const PLAYER_STATION_SHIP_STOCK_MAX = 64

/** 正式第二阶段只存运行账，库存/真实舰船仍在GameState原位置。 */
export interface PlayerStationGame {
  version: 1 | 2
  workshopVersion?: 1
  scienceVersion?: 1
  recoveryVersion?: 1
  field?: import('./fieldService').StationField
  orders?: import('./residentOrders').ResidentOrders
  contract?: import('./contract').StationContract
  workshop?: import('./workshop').Workshop
  plan?: import('./buildingPlan').BuildingPlan
  dock?: import('./dock').StationDock
  trade?: import('./trade').StationTrade
  association?: import('./associationModel').StationAssociation
  frontier: import('./frontierModel').StationFrontier
  siege: import('./siegeModel').StationSiege
  discovered: boolean
  active: boolean
  station: PlayerStationState
  population: PlayerStationPopulation
  training: StationTraining
  refining: StationRefining
  mining: StationMining
  research: StationResearch
  development: StationDevelopment
  academy: StationAcademy
  manufacturing: StationManufacturing
  crew: StationCrew
  security: StationSecurity
  miningRoutes?: import('./miningRoutes').StationMiningRoutes
  campaign: StationCampaign
  /** 真实副船任务锁；训练、人口运输、采矿、守备及外派不得重复占用。 */
  shipLocks: Record<string, 'population' | 'mining' | 'training' | 'security' | 'dock' | 'trade'>
  bodyFlights?: import('./supply').BodyFlight[]
  /** 旧主体航单在读档校验后转入 bodyFlights，其余运输仍走单航单。 */
  delivery?: { shipId: string; target: 'body' | 'source' | 'recovery' | 'return'; cargo: Record<string, number>; progressMs: number; durationMs: number }
  /** 保护返送后停在来源站的实际副船，仍占船，真实空返或人口接续后离开。 */
  sourceShips?: string[]
  /** 从舰船仓库转入、供空间站舰员使用的真实副船。 */
  stationShips?: string[]
  rewardedReportId: number
  guardServiceMs: number
  history: { refiningPeak: number; manufacturingPeak: number; crewGrowthPeak: number; escortsReturned: number; defensesWon: number }
}
