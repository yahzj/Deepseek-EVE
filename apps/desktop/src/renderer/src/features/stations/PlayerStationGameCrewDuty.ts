import type { CrewTeam } from '../../../../../../../packages/core/src/playerStation/crew'
import type { PlayerStationGameRuntime as Runtime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import type { PlayerStationText } from './PlayerStationPanel'
import { siegeClock } from './StationSiegeSummary'

const assignments = {
  population: 'ui.stationReturn.014', mining: 'ui.stationReturn.015', dock: 'ui.stationReturn.016',
  trade: 'ui.stationReturn.017', training: 'ui.stationReturn.018', security: 'ui.stationReturn.019',
}

export function dutyStatus(runtime: Runtime, team: CrewTeam, text: PlayerStationText) {
  const { g } = runtime, id = team.shipId
  if (team.archived || team.selection) return
  if (!id) return text('ui.playerStationGame.crew.unbound')
  if (id === runtime.state.shipId) return text('ui.playerStationGame.security.flagship')
  if (Object.hasOwn(g.siege.disabled, id)) return text('ui.stationReturn.020')
  if (team.activity === 'guard') return text(g.security.guard?.paused ? 'ui.stationReturn.021' : 'ui.playerStationGame.status.guard')
  if (team.activity === 'mission') {
    const mission = [g.security.mission, g.security.mission2].find(m => m?.teamIds.includes(team.id))
    return text(mission?.phase === 'returning' ? 'ui.stationReturn.022' : 'ui.playerStationGame.status.mission')
  }
  const lock = g.shipLocks[id]
  if (lock && lock !== 'training') return text(assignments[lock])
  if (g.sourceShips?.includes(id)) return text('ui.stationReturn.023')
  if (team.activity === 'qualifying') return text('ui.playerStationGame.status.qualifying')
  if (!runtime.securityDutyHost().team(team.id)?.available) return text('ui.playerStationGame.status.ship')
  if (team.planned && team.paused) return text('ui.stationReturn.025')
  if (lock === 'training') return text(assignments.training)
  if (team.planned) return text('ui.stationReturn.024')
}

export function queueStatus(team: ReturnType<Runtime['crewView']>['teams'][number], eta: number | undefined, text: PlayerStationText) {
  if (!team.queuePosition) return
  const position = text('ui.stationReturn.026', { p1: team.queuePosition })
  const time = eta === undefined ? text('ui.stationReturn.027') : text('ui.stationReturn.028', { p1: siegeClock(text, eta) })
  return [team.career.yieldedAtMs !== undefined && text('ui.stationCrewShift.002'), position, time].filter(Boolean).join(' · ')
}

export function dutyChanges(teams: readonly CrewTeam[], ids: readonly string[], text: PlayerStationText) {
  const groups = new Map<string, string[]>()
  for (const team of teams) {
    if (!team.planned || !ids.includes(team.id)) continue
    const key = team.paused ? 'ui.stationCrewShift.007'
      : team.activity === 'training' ? 'ui.stationCrewShift.005' : 'ui.stationCrewShift.006'
    const names = groups.get(key) ?? []
    names.push(team.name)
    groups.set(key, names)
  }
  return Array.from(groups, ([key, names]) => text(key, { p1: names.join(' / ') }))
}

export function confirmDuty(teams: readonly CrewTeam[], ids: readonly string[], guard: boolean, text: PlayerStationText) {
  const planned = teams.filter(team => team.planned && ids.includes(team.id))
  if (planned.length) {
    const message = guard
      ? [...dutyChanges(planned, ids, text), text('ui.stationCrewShift.008', {
          p1: teams.filter(team => ids.includes(team.id)).map(team => team.name).join(' / '),
        })].join('\n')
      : text('ui.stationReturn.030', { p1: planned.map(team => team.name).join(' / ') })
    if (!window.confirm(message)) return
  }
  return planned.flatMap(team => team.activity === 'training' && team.shipId ? [team.shipId] : [])
}
