import { TASK_FIND_HUMANS } from '@whale/core'
import type { GameEngine } from '../game/engine'
import { tr } from '../i18n/locale'
import { pt } from '../ui/planetText'
import { planetaryEnabled } from '../game/debugFlag'
import { stationPreparation } from '../../../../../../packages/core/src/playerStation/gameRuntime'
import { MaterialBill } from '../features/stations/PlayerStationDetails'
import { stationText } from '../features/stations/PlayerStationGameSupport'
import { openPlayerStation, stationGuide } from './StationGuide'

export function ImportantTasks({ engine }: { engine: GameEngine }) {
  const state = engine.state
  const findTask = state.importantTasks[TASK_FIND_HUMANS]
  const findHumanOn = findTask !== undefined && findTask.done !== true
  // ⟪文案调整 2026-12-23⟫ 与星图共用发现条件，兼容已经全图的旧档。
  const { discovered, enabled, accessible, complete, settled, explored, total, hint } = stationGuide(state, engine.ctx)
  const prepare = enabled && !discovered && total > 0 && explored >= total / 2
  const goal = !discovered ? tr('ui.ImportantTasks.004')
    : accessible && settled && !state.playerStation?.campaign.independent ? tr('ui.playerStation.126') : hint
  const status = discovered
    ? accessible && !settled ? tr('ui.ImportantTasks.006') : tr('ui.ImportantTasks.011')
    : enabled ? tr('ui.ImportantTasks.007') : hint

  return (
    <div className="app-imp-quests">
      {planetaryEnabled() && state.planetary?.runtimeVersion === 1 && state.planetary.humans ? <div className="app-imp-card is-perm">
        <div className="app-imp-card-title">{tr('core.planet.003')}</div>
        <div className="app-imp-card-body">{tr('core.planet.002')}</div>
        <div className="app-imp-card-state">{pt(state.importantTasks['human-home']?.done ? 'completed' : 'stage.settlement')}</div>
      </div> : null}
      {!findTask && discovered ? (
        <div className="app-imp-card is-perm">
          <div className="app-imp-card-title">{tr('ui.playerStation.002')}</div>
          <div className="app-imp-card-body">{hint}</div>
          {accessible && <>
            <div className="app-imp-card-state">{tr('ui.stationGuide.006')}</div>
            <div className="app-player-station-actions">
              <button type="button" className="app-btn is-primary" onClick={openPlayerStation}>{tr('ui.playerStation.004')}</button>
            </div>
          </>}
        </div>
      ) : findHumanOn || discovered ? (
        <div className={accessible && settled ? 'app-imp-card is-done' : 'app-imp-card is-perm'}>
          <div className="app-imp-card-title">{tr("ui.ImportantTasks.001")}</div>
          <div className="app-imp-card-body">
            {settled ? tr('ui.playerStation.614') : discovered ? tr("ui.ImportantTasks.009") : tr("ui.ImportantTasks.002")}
          </div>
          <div className="app-imp-card-goal">
            <span className="app-imp-goal-key">{tr("ui.ImportantTasks.003")}</span> {goal}
            <span className="app-dim">
              {tr("ui.ImportantTasks.005")} {explored}/{total} {tr("ui.FirstTasks.004")}{complete ? tr('ui.ImportantTasks.008') : ''}）
            </span>
          </div>
          <div className="app-imp-card-state">{status}</div>
          {prepare && <details style={{ overflowX: 'auto' }}>
            <summary>{tr('ui.playerStation.611')}</summary>
            <MaterialBill rows={stationPreparation(state, engine.ctx)} facility text={stationText} />
          </details>}
          {accessible && <div className="app-player-station-actions">
            <button type="button" className="app-btn" data-station-task-map
              onClick={() => window.dispatchEvent(new CustomEvent('whale-open-player-station', { detail: { map: true } }))}>
              {tr('ui.playerStation.612')}</button>
            <button type="button" className="app-btn is-primary" data-station-task-entry
              onClick={openPlayerStation}>{tr('ui.playerStation.004')}</button>
          </div>}
        </div>
      ) : null}
    </div>
  )
}
