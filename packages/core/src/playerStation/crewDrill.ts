import { createInitialState, type GameState } from '../state'
import type { SimContext } from '../types'
import { addShipToFleet } from '../fleetBook'
import { adjustDroneLoad, fitModule } from '../equipment'
import { createPlayerSpec } from '../combat/player/create'
import { preloadRepairFor } from '../combat/combatRepair'
import type { CrewTeam } from './crew'
import type { CrewSkillCategory } from './crewContent'
import { stationBattleCrew } from './crewBattle'
import { activeMasteries } from './crewCareer'
import { drillBattle, type DrillOutcome } from './crewDrillBattle'

export const CREW_DRILLS = [
  { id: 'finish', category: 'gunnery', skillId: 'target-reading', alternate: false,
    title: 'ui.stationDrills.001', scene: 'ui.stationDrills.002', lesson: 'ui.stationDrills.003', equipment: 'ui.stationDrills.043' },
  { id: 'miss', category: 'gunnery', skillId: 'target-reading', alternate: true,
    title: 'ui.stationDrills.004', scene: 'ui.stationDrills.005', lesson: 'ui.stationDrills.006', equipment: 'ui.stationDrills.043' },
  { id: 'escape', category: 'maneuver', skillId: 'evasive-routing', alternate: false,
    title: 'ui.stationDrills.007', scene: 'ui.stationDrills.008', lesson: 'ui.stationDrills.009', equipment: 'ui.stationDrills.044' },
  { id: 'reach', category: 'maneuver', skillId: 'evasive-routing', alternate: true,
    title: 'ui.stationDrills.010', scene: 'ui.stationDrills.011', lesson: 'ui.stationDrills.012', equipment: 'ui.stationDrills.044' },
  { id: 'conserve', category: 'damage-control', skillId: 'bulkhead-watch', alternate: false,
    title: 'ui.stationDrills.013', scene: 'ui.stationDrills.014', lesson: 'ui.stationDrills.015', equipment: 'ui.stationDrills.045' },
  { id: 'rescue', category: 'damage-control', skillId: 'bulkhead-watch', alternate: true,
    title: 'ui.stationDrills.016', scene: 'ui.stationDrills.017', lesson: 'ui.stationDrills.018', equipment: 'ui.stationDrills.045' },
  { id: 'repair', category: 'drones', skillId: 'drone-coordination', alternate: false,
    title: 'ui.stationDrills.019', scene: 'ui.stationDrills.020', lesson: 'ui.stationDrills.021', equipment: 'ui.stationDrills.046' },
  { id: 'intercept', category: 'drones', skillId: 'drone-coordination', alternate: true,
    title: 'ui.stationDrills.022', scene: 'ui.stationDrills.023', lesson: 'ui.stationDrills.024', equipment: 'ui.stationDrills.046' },
  { id: 'trace', category: 'electronic', skillId: 'signal-reading', alternate: false,
    title: 'ui.stationDrills.025', scene: 'ui.stationDrills.026', lesson: 'ui.stationDrills.027', equipment: 'ui.stationDrills.047' },
  { id: 'noise', category: 'electronic', skillId: 'signal-reading', alternate: true,
    title: 'ui.stationDrills.028', scene: 'ui.stationDrills.029', lesson: 'ui.stationDrills.030', equipment: 'ui.stationDrills.047' },
  { id: 'share', category: 'logistics', skillId: 'surplus-routing', alternate: false,
    title: 'ui.stationDrills.031', scene: 'ui.stationDrills.032', lesson: 'ui.stationDrills.033', equipment: 'ui.stationDrills.048' },
  { id: 'shortfall', category: 'logistics', skillId: 'surplus-routing', alternate: true,
    title: 'ui.stationDrills.034', scene: 'ui.stationDrills.035', lesson: 'ui.stationDrills.036', equipment: 'ui.stationDrills.048' },
  { id: 'respond', category: 'formation', skillId: 'shared-timing', alternate: false,
    title: 'ui.stationDrills.037', scene: 'ui.stationDrills.038', lesson: 'ui.stationDrills.039', equipment: 'ui.stationDrills.049' },
  { id: 'independent', category: 'formation', skillId: 'shared-timing', alternate: true,
    title: 'ui.stationDrills.040', scene: 'ui.stationDrills.041', lesson: 'ui.stationDrills.042', equipment: 'ui.stationDrills.049' },
] as const satisfies readonly {
  id: string; category: CrewSkillCategory; skillId: string; alternate: boolean
  title: string; scene: string; lesson: string; equipment: string
}[]

export type CrewDrill = typeof CREW_DRILLS[number]
export type DrillLoadout = 'current' | 'practice'
export type DrillFailure = 'team' | 'ship' | 'setup' | 'weapon' | 'pair' | 'repair' | 'free' | 'drones'
export type CrewDrillResult =
  | { ok: false; reason: DrillFailure }
  | { ok: true; loadout: DrillLoadout; equipped: string[]; enabled: boolean; current: DrillOutcome; comparison: DrillOutcome }

function practiceShip(state: GameState, ctx: SimContext, drill: CrewDrill) {
  const shipId = addShipToFleet(state, 'sh-hammerhead')
  state.shipId = shipId
  const modules: Record<CrewSkillCategory, string[]> = {
    gunnery: ['mod-turret-kin-2', 'mod-turret-kin-1'],
    maneuver: ['mod-prop-1', drill.alternate ? 'mod-turret-kin-1' : 'mod-turret-kin-2'],
    'damage-control': ['mod-hullrep-1', 'mod-lair-armor-c'],
    drones: [],
    electronic: ['mod-turret-kin-1'],
    logistics: ['mod-hullrep-1'],
    formation: ['mod-turret-kin-2', 'mod-turret-kin-1'],
  }
  for (const id of modules[drill.category]) {
    state.moduleBay[id] = 1
    if (!fitModule(state, id, ctx, { shipId }).ok) return
  }
  if (drill.category === 'drones') {
    const pair = ['drone-scout', 'drone-repair-mil']
    for (const id of drill.alternate ? pair.reverse() : pair) {
      state.warehouse.items[id] = 1
      if (!adjustDroneLoad(state, ctx, id, 1, shipId).ok) return
    }
  }
  return shipId
}

function compareTeam(team: CrewTeam, drill: CrewDrill) {
  const other = structuredClone(team)
  const skill = drill.skillId
  const preview = (id: string) => {
    if (!other.skills.includes(id)) other.skills.push(id)
  }
  const omit = (id: string) => { other.skills = other.skills.filter(s => s !== id) }
  let enabled = team.skills.includes(skill)
  if (drill.id === 'intercept') {
    enabled = activeMasteries(team).includes(skill)
    preview(skill)
    const c = other.career ??= { sorties: 0, battles: 0, mastered: [], disabled: [], proven: [] }
    if (!c.mastered.includes(skill)) c.mastered.push(skill)
    c.disabled = enabled ? [...c.disabled, skill] : c.disabled.filter(id => id !== skill)
  } else if (drill.id === 'rescue') {
    enabled = enabled && team.skills.includes('surplus-routing')
    preview(skill)
    if (enabled) omit('surplus-routing')
    else preview('surplus-routing')
  } else if (enabled) omit(skill)
  else preview(skill)
  return { other, enabled }
}

export function runCrewDrill(state: GameState, ctx: SimContext, teamId: string, id: CrewDrill['id'],
  loadout: DrillLoadout = 'current'): CrewDrillResult {
  const drill = CREW_DRILLS.find(entry => entry.id === id)
  if (!drill) return { ok: false, reason: 'setup' }
  const station = state.playerStation
  const team = station?.crew.teams.find(entry => entry.id === teamId)
  if (!station || !team || team.archived || team.selection) return { ok: false, reason: 'team' }
  const copy = loadout === 'practice' ? createInitialState({ seed: 1, nowWallMs: 0 }) : structuredClone(state)
  const shipId = loadout === 'practice' ? practiceShip(copy, ctx, drill) : team.shipId
  if (!shipId || !copy.fleet[shipId]) return { ok: false, reason: loadout === 'practice' ? 'setup' : 'ship' }
  copy.shipId = shipId
  const ship = createPlayerSpec(copy, ctx, shipId)
  if (!ship) return { ok: false, reason: 'ship' }
  ship.tag = 'player'
  const guns = ship.weapons.filter(w => !w.disabled && w.src !== 'drone' && w.src !== 'base' && !w.allFoes)
  const drones = ship.weapons.filter(w => !w.disabled && w.src === 'drone')
  const repair = preloadRepairFor(copy, ctx, shipId, 5000)
  const units = repair?.units ?? []
  const paid = units.findIndex(u => !u.free && u.armorPerPulse + u.hullPerPulse > 0)
  let equipped: string[]
  switch (drill.category) {
    case 'damage-control':
    case 'logistics':
      if (paid < 0) return { ok: false, reason: 'repair' }
      if (drill.category === 'damage-control' && !units.slice(paid + 1).some(u => u.free))
        return { ok: false, reason: 'free' }
      equipped = units.map(u => ctx.modules.get(u.moduleId)!.name)
      break
    case 'drones':
      if (!drones.some(w => w.repairDrone) || !drones.some(w => !w.repairDrone && (w.shotDmg ?? 0) > 0))
        return { ok: false, reason: 'drones' }
      equipped = drones.map(w => w.label)
      break
    default:
      if (!guns.length) return { ok: false, reason: 'weapon' }
      if (drill.category === 'gunnery' && guns.filter(w => !w.canHitDrones).length < 2)
        return { ok: false, reason: 'pair' }
      equipped = guns.map(w => w.label)
  }
  const { other, enabled } = compareTeam(team, drill)
  const run = (subject: CrewTeam) => {
    const projected: CrewTeam = { ...subject, shipId, activity: 'idle' }
    const crew = stationBattleCrew({ ...copy, playerStation: { ...station, crew: { ...station.crew, teams: [projected] } } }, [shipId])!
    // Use a separate combat ledger per run, including supplies, log, clock and random stream.
    const arena = createInitialState({ seed: drill.id === 'miss' ? 32235 : 254, nowWallMs: 0 })
    arena.shipId = shipId
    arena.fleet[shipId] = structuredClone(copy.fleet[shipId])
    arena.resupplyFromWarehouse = true
    return drillBattle(arena, ctx, drill, structuredClone(ship), crew, structuredClone(repair))
  }
  return { ok: true, loadout, equipped: [...new Set(equipped)], enabled, current: run(team), comparison: run(other) }
}
