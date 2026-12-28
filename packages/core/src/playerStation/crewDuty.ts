import type { GameState } from '../state'
import type { SimContext } from '../types'
import { COMBAT_MAX_SHIPS } from '../combat/command/rules'
import { compareTraining } from './crewCareer'
import { CREW_QUALIFICATION_MS, markCrewDuty, type CrewTeam } from './crew'
import { stationSecurityBudget, stationShipAvailable } from './gameShips'
import type { PlayerStationGame } from './gameTypes'
import { stationSecurityCommand, type StationSecurityAction, type StationSecurityHost } from './security'

function inTraining(g: PlayerStationGame, team: CrewTeam) {
  return team.activity === 'training' && team.planned && !!team.shipId && g.shipLocks[team.shipId] === 'training'
}

export function trainingDutySelection(teams: readonly CrewTeam[], available: ReadonlySet<string>,
  selected: readonly string[], reserved: readonly string[]) {
  const candidates = teams.filter(t => t.planned && !t.paused && (t.activity === 'training' || t.activity === 'idle')
    && available.has(t.id) && !selected.includes(t.id) && !reserved.includes(t.id))
    .sort((a, b) => Number(b.activity === 'training') - Number(a.activity === 'training') || compareTraining(a, b))
  const added = candidates.slice(0, Math.max(0, COMBAT_MAX_SHIPS - selected.length))
  return { teamIds: [...selected, ...added.map(t => t.id)], added: added.length, candidates: candidates.length }
}

export function dutyTeam(g: PlayerStationGame, state: GameState, ctx: SimContext, id: string, allowTraining = false) {
  const team = g.crew.teams.find(t => t.id === id)
  if (!team?.shipId) return undefined
  const shipId = team.shipId
  const available = !team.archived && !team.selection && team.qualificationMs === CREW_QUALIFICATION_MS
    && (!team.paused || team.planned) && !g.sourceShips?.includes(shipId)
    && (team.activity === 'idle' ? !g.shipLocks[shipId] : allowTraining && inTraining(g, team))
    && stationShipAvailable(state, ctx, shipId, true)
  return { shipId, memberIds: team.members, available }
}

/** 预览仅在副本上排除本次选中团队的培训锁，实战仍须持有完整防卫编制。 */
export function dutyBudget(state: GameState, ctx: SimContext, ids: readonly string[]) {
  const g = state.playerStation
  if (!g || !ids.some(id => g.shipLocks[id] === 'training')) return stationSecurityBudget(state, ctx, ids)
  const shipLocks = { ...g.shipLocks }
  for (const team of g.crew.teams) {
    if (team.shipId && ids.includes(team.shipId) && inTraining(g, team)) delete shipLocks[team.shipId]
  }
  return stationSecurityBudget({ ...state, playerStation: { ...g, shipLocks } }, ctx, ids)
}

export function crewDutyCommand(g: PlayerStationGame, host: StationSecurityHost, action: StationSecurityAction & { trainingShipIds?: readonly string[] }) {
  const interrupted: { team: CrewTeam; shipId: string; seat: CrewTeam['seat'] }[] = []
  let claimed: readonly string[] = []
  const result = stationSecurityCommand(g.security, {
    ...host,
    claimTeams(ids) {
      // 名单、指挥和物资预检通过后才让席。两支联合编队共用同一次占船。
      const authorized = action.trainingShipIds === undefined ? [] : action.trainingShipIds
      if (!Array.isArray(authorized) || authorized.length > ids.length || new Set(authorized).size !== authorized.length) return false
      const selected = g.crew.teams.filter(team => ids.includes(team.id) && inTraining(g, team))
      if (selected.length !== authorized.length || selected.some(team => !authorized.includes(team.shipId!))) return false
      for (const team of selected) {
        interrupted.push({ team, shipId: team.shipId!, seat: team.seat })
        delete g.shipLocks[team.shipId!]
        delete team.seat
        team.activity = 'idle'
      }
      if (!host.claimTeams(ids)) return false
      claimed = ids
      return true
    },
  }, action)
  if (!result.ok) {
    for (const { team, shipId, seat } of interrupted) {
      team.activity = 'training'
      if (seat) team.seat = seat
      g.shipLocks[shipId] = 'training'
    }
    return result
  }
  for (const id of claimed) {
    if (!markCrewDuty(g.crew, id, action.kind === 'guard' ? 'guard' : 'mission')) throw new Error('Invalid station duty transfer')
  }
  return result
}
