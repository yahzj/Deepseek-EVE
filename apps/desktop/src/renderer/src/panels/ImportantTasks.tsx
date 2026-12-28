import { TASK_FIND_HUMANS } from '@whale/core'
import { ancientStationDiscovered, stationMapComplete } from '../../../../../../packages/core/src/playerStation/discovery'
import type { GameEngine } from '../game/engine'
import { tr } from '../i18n/locale'
import { pt } from '../ui/planetText'
import { planetaryEnabled, stationPreviewEnabled } from '../game/debugFlag'
import { stationPreparation } from '../../../../../../packages/core/src/playerStation/gameRuntime'
import { MaterialBill } from '../features/stations/PlayerStationDetails'
import { stationText } from '../features/stations/PlayerStationGameSupport'

export function ImportantTasks({ engine }: { engine: GameEngine }) {
  const state = engine.state
  const findTask = state.importantTasks[TASK_FIND_HUMANS]
  const findHumanOn = findTask !== undefined && findTask.done !== true
  const galaxyTotal = engine.ctx.galaxies.size
  const exploredN = [...engine.ctx.galaxies.keys()].filter((g) => state.exploredGalaxies.includes(g)).length
  // ⟪文案调整 2026-12-23⟫ 与星图共用发现条件，兼容已经全图的旧档。
  const discovered = ancientStationDiscovered(state, engine.ctx)
  const preview = stationPreviewEnabled()
  const accessible = preview && stationMapComplete(state, engine.ctx)
  const settled = state.playerStation?.population.people.some(person => person.status === 'resident')
  const independent = state.playerStation?.campaign.independent
  const prepare = preview && !discovered && galaxyTotal > 0 && exploredN >= galaxyTotal / 2

  return (
    <div className="app-imp-quests">
      {planetaryEnabled() && state.planetary?.runtimeVersion === 1 && state.planetary.humans ? <div className="app-imp-card is-perm">
        <div className="app-imp-card-title">{tr('core.planet.003')}</div>
        <div className="app-imp-card-body">{tr('core.planet.002')}</div>
        <div className="app-imp-card-state">{pt(state.importantTasks['human-home']?.done ? 'completed' : 'stage.settlement')}</div>
      </div> : null}
      {findHumanOn || (accessible && findTask) ? (
        <div className={accessible && settled ? 'app-imp-card is-done' : 'app-imp-card is-perm'}>
          <div className="app-imp-card-title">{tr("ui.ImportantTasks.001")}</div>
          <div className="app-imp-card-body">
            {accessible && settled ? tr('ui.playerStation.614') : discovered ? tr("ui.ImportantTasks.009") : tr("ui.ImportantTasks.002")}
          </div>
          <div className="app-imp-card-goal">
            <span className="app-imp-goal-key">{tr("ui.ImportantTasks.003")}</span> {accessible
              ? independent ? tr('ui.playerStation.615') : settled ? tr('ui.playerStation.126') : tr('ui.playerStation.613')
              : discovered ? tr("ui.ImportantTasks.010") : tr("ui.ImportantTasks.004")}
            <span className="app-dim">
              {tr("ui.ImportantTasks.005")} {exploredN}/{galaxyTotal} {tr("ui.FirstTasks.004")}{galaxyTotal > 0 && exploredN === galaxyTotal ? tr('ui.ImportantTasks.008') : ''}）
            </span>
          </div>
          <div className="app-imp-card-state">
            {discovered ? tr("ui.ImportantTasks.011") : tr("ui.ImportantTasks.007")}
          </div>
          {prepare && <details style={{ overflowX: 'auto' }}>
            <summary>{tr('ui.playerStation.611')}</summary>
            <MaterialBill rows={stationPreparation(state, engine.ctx)} facility text={stationText} />
          </details>}
          {accessible && <div className="app-player-station-actions">
            <button type="button" className="app-btn" data-station-task-map
              onClick={() => window.dispatchEvent(new CustomEvent('whale-open-player-station', { detail: { map: true } }))}>
              {tr('ui.playerStation.612')}</button>
            <button type="button" className="app-btn is-primary" data-station-task-entry
              onClick={() => window.dispatchEvent(new Event('whale-open-player-station'))}>{tr('ui.playerStation.004')}</button>
          </div>}
        </div>
      ) : null}
    </div>
  )
}
