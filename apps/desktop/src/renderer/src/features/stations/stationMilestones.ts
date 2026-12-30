import type { PlayerStationGame } from '../../../../../../../packages/core/src/playerStation/gameTypes'
import { researchCompleted } from '../../../../../../../packages/core/src/playerStation/research'

type StationTab = 'construction' | 'population' | 'production' | 'research' | 'crew' | 'security'
type SectionNames = {
  construction: 'deck' | 'logistics' | 'plan' | 'watch' | 'development'
  population: 'reception' | 'staffing' | 'residents' | 'training' | 'academy'
  production: 'refinery' | 'mining' | 'manufacturing' | 'dock'
  research: 'lab' | 'catalog' | 'mastery' | 'supplyLab' | 'field' | 'assistance'
  crew: 'roster' | 'create' | 'bulk' | 'seats' | 'training' | 'talent' | 'skills' | 'career' | 'selection'
  security: 'defense' | 'intel' | 'fleet' | 'recovery' | 'spoils' | 'routes'
}
type SectionOf<T extends StationTab> = SectionNames[T]
type StationSection = SectionOf<StationTab>

type Sections = { [Tab in StationTab]: Record<SectionOf<Tab>, boolean> }

export function stationMilestones(game: PlayerStationGame) {
  const { station, population, development, campaign, history, research, crew, security, frontier, siege } = game
  const built = station.built
  const full = built && (development.expanded || campaign.independent)
  const facilities = new Set(station.cells.map(cell => cell.kind))
  const resident = population.people.some(person => person.status === 'resident')
  const settled = campaign.achieved.includes('settlement')
  const staffed = resident || settled
  const receiving = !!(staffed || population.trip || population.plan || game.sourceShips?.length ||
    population.people.some(person => person.status !== 'dormant') ||
    facilities.has('life-support') && facilities.has('service'))
  const scienceStarted = !!(research.assignment || research.parallel || research.parallels?.length || research.progressMs || research.completed ||
    research.queue.length || Object.keys(research.archives).length || game.field?.posts.length)
  const lab = facilities.has('research') || scienceStarted
  const teams = !!crew.teams.length || history.crewGrowthPeak > 0
  const training = facilities.has('training')
  const recruitment = settled || teams || training || researchCompleted(research, 'station-training') || facilities.has('selection')
  const damage = !!(siege.rescue.batch || siege.damage.light.length || development.damaged.length)
  const alert = !!(siege.closed || siege.war.phase !== 'idle' || damage || security.raid ||
    frontier.director.active || frontier.disruption || frontier.blockade || siege.spoils.batches.includes('pending'))
  const routes = !!(game.trade || game.association || game.contract || researchCompleted(research, 'station-dispatch'))
  const defense = !!(alert || teams || facilities.has('warning') || routes || security.guard || security.mission ||
    security.mission2 || security.reports.length || frontier.reports.length || siege.incidents || siege.spoils.batches.length)
  const sections: Sections = {
    construction: {
      deck: true, logistics: true, plan: true, watch: built && (staffed || alert || receiving),
      development: built && (staffed || scienceStarted || development.projects.length > 0),
    },
    population: {
      reception: receiving, staffing: staffed || !!population.staffing, residents: receiving && (staffed || !!population.trip),
      training: staffed || !!game.training.active || !!game.training.additional?.length || !!game.training.queue.length, academy: training,
    },
    production: {
      refinery: facilities.has('refinery') || !!game.refining.runs.length || history.refiningPeak > 0,
      mining: staffed || !!game.mining.runs.length,
      manufacturing: facilities.has('manufacturing') || !!game.manufacturing.runs.length || history.manufacturingPeak > 0,
      dock: facilities.has('shipyard') || facilities.has('berth') || !!game.dock?.runs.length,
    },
    research: {
      lab, catalog: lab, mastery: scienceStarted, supplyLab: scienceStarted, field: scienceStarted, assistance: scienceStarted,
    },
    crew: {
      create: recruitment, bulk: teams || training, roster: teams, seats: teams || training, training: teams,
      talent: teams, skills: teams, career: teams, selection: facilities.has('selection') || crew.teams.some(team => !!team.selection),
    },
    security: {
      defense, intel: defense, fleet: defense, recovery: defense, spoils: defense, routes: defense,
    },
  }
  const allows = (tab: StationTab, section?: string) => {
    const options: Record<string, boolean> = sections[tab]
    if (section && !Object.hasOwn(options, section)) return false
    if (tab !== 'construction' && !built) return false
    return full || (section ? options[section] : Object.values(options).some(Boolean))
  }
  const resolve = (tab: StationTab, key: string): { tab: StationTab; section: StationSection } => {
    if (allows(tab, key)) return { tab, section: key as StationSection }
    const first = Object.keys(sections[tab]).find(section => allows(tab, section))
    return first ? { tab, section: first as StationSection } : { tab: 'construction', section: 'deck' }
  }
  return { allows, resolve, facilities, resident, settled, scienceStarted, alert, damage, full }
}

export type StationMilestones = ReturnType<typeof stationMilestones>

export function stationRequirement(tab: StationTab, key: string, built: boolean) {
  if (!built) return 'ui.stationLesson.047'
  if (tab === 'population') return key === 'academy' ? 'ui.stationLesson.039'
    : key === 'reception' ? 'ui.stationLesson.034' : 'ui.stationLesson.040'
  if (tab === 'production') return key === 'manufacturing' ? 'ui.stationLesson.044'
    : key === 'refinery' ? 'ui.stationLesson.043' : key === 'dock' ? 'ui.stationLesson.045' : 'ui.stationLesson.035'
  if (tab === 'research') return key === 'lab' || key === 'catalog' ? 'ui.stationLesson.036' : 'ui.stationLesson.041'
  if (tab === 'crew') return key === 'selection' ? 'ui.stationLesson.046'
    : key === 'create' ? 'ui.stationLesson.037' : 'ui.stationLesson.042'
  return tab === 'security' ? 'ui.stationLesson.038' : 'ui.stationLesson.033'
}
