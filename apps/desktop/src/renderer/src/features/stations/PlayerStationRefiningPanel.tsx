import { Factory } from 'lucide-react'
import type { StationRefiningAction, StationRefiningHost, stationRefiningView } from '../../../../../../../packages/core/src/playerStation/refining'
import type { PlayerStationText } from './PlayerStationPanel'
import type { PlayerStationGameRuntime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import type { StationGameCommand } from './PlayerStationGameSupport'
import { StationIndustryPanel } from './StationIndustryPanel'

interface RefiningPanelProps {
  runtime?: PlayerStationGameRuntime
  onOrder?: StationGameCommand
  view: ReturnType<typeof stationRefiningView>
  host: StationRefiningHost
  facilities: readonly number[]
  people: readonly { index: number; available: boolean }[]
  recipes: readonly { id: string; name: string; batchUnits: number; cycleMs: number }[]
  text: PlayerStationText
  itemName(id: string): string
  onCommand(action: StationRefiningAction): void
}

export function PlayerStationRefiningPanel({ view, host, facilities, people, recipes, text, itemName, onCommand, runtime, onOrder }: RefiningPanelProps) {
  return <section className="app-player-station app-player-station-refining" aria-label={text('ui.playerStation.refining.title')}>
    <header className="app-player-station-head">
      <h3 className="app-player-station-title"><Factory size={17} aria-hidden="true" />{text('ui.playerStation.refining.title')}</h3>
      <span className="app-dim">{text('ui.playerStation.refining.facilityCount', { p1: facilities.length })}</span>
    </header>
    <StationIndustryPanel refining runtime={runtime} onOrder={onOrder} view={view} host={host} facilities={facilities} people={people} recipes={recipes}
      recipe={id => {
        const spec = recipes.find(entry => entry.id === id)
        return spec && { cycleMs: spec.cycleMs, input: { [id]: spec.batchUnits }, output: host.output(id, spec.batchUnits) }
      }}
      text={text} itemName={itemName} onControl={onCommand} onAssign={({ id, ...order }) => onCommand({ ...order, itemId: id })} />
  </section>
}
