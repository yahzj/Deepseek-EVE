import type { GameState, SimContext } from '@whale/core'
import { ancientStationDiscovered, stationMapComplete } from '../../../../../../packages/core/src/playerStation/discovery'
import { stationPreviewEnabled } from '../game/debugFlag'
import { tr } from '../i18n/locale'

export function stationGuide(state: GameState, ctx: SimContext) {
  const enabled = stationPreviewEnabled()
  const discovered = ancientStationDiscovered(state, ctx)
  const complete = stationMapComplete(state, ctx)
  const total = ctx.galaxies.size
  const explored = [...ctx.galaxies.keys()].filter(id => state.exploredGalaxies.includes(id)).length
  const game = state.playerStation
  const settled = game?.population.people.some(person => person.status === 'resident') ?? false
  function nextStep() {
    if (!enabled) return tr('ui.stationGuide.002')
    if (!complete) return total ? tr('ui.stationGuide.001', { p1: total - explored }) : tr('ui.playerStation.012')
    if (!game?.active) return tr('ui.stationGuide.003')
    if (!game.station.built) return game.station.bodyApproved ? tr('ui.stationGuide.004') : tr('ui.stationGuide.010')
    if (!settled) return tr('ui.stationGuide.005')
    return game.campaign.independent ? tr('ui.playerStation.615') : tr('ui.playerStation.614')
  }
  return { enabled, discovered, complete, accessible: enabled && complete, total, explored, settled, hint: nextStep() }
}

export function openPlayerStation() {
  window.dispatchEvent(new Event('whale-open-player-station'))
}

export function StationReplyAction({ state, ctx }: { state: GameState; ctx: SimContext }) {
  const guide = stationGuide(state, ctx)
  if (!guide.accessible) return <span className="app-dim">{guide.hint}</span>
  return (
    <button type="button" className="app-btn is-primary app-comms-goto" onClick={openPlayerStation}>
      <span className="app-comms-goto-text">{guide.settled ? guide.hint : tr('ui.stationGuide.005')}</span>
      <span className="app-comms-goto-label">{tr('ui.playerStation.004')}</span>
    </button>
  )
}
