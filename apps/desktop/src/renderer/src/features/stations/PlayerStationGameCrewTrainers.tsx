import { useState } from 'react'
import { MACHINE_PRICES as prices } from '../../../../../../../packages/core/src/playerStation/crewRetraining'
import { CREW_CHOICE_EVENTS, CREW_EVENTS } from '../../../../../../../packages/core/src/playerStation/crewContent'
import type { PlayerStationGameRuntime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import type { PlayerStationText } from './PlayerStationPanel'
import type { StationGameCommand } from './PlayerStationGameSupport'
import { categoryName, CrewRewardDetail, skillCost } from './PlayerStationGameCrewTraining'
import { StationChoiceModal, type StationChoiceOption } from './StationChoiceModal'

type View = ReturnType<PlayerStationGameRuntime['crewView']>
type Team = View['teams'][number]
type Props = { view: View; team?: Team; text: PlayerStationText; onCommand: StationGameCommand }

export function CrewTrainers({ view, team, text, onCommand }: Props) {
  const [selected, setSelected] = useState('')
  const [stockOnly, setStockOnly] = useState(false)
  const [choiceOpen, setChoiceOpen] = useState(false)
  const { inventory, drives, training } = view.retraining
  const stock = (id: string) => inventory[id] ?? 0
  const skills = view.skills.filter(skill => prices[skill.cost] && (!stockOnly || stock(skill.id)))
  const skill = skills.find(s => s.id === selected) ?? skills.find(s => stock(s.id)) ?? skills[0]
  const price = skill && prices[skill.cost]
  const name = skill && text(skill.nameId)
  const block = skill && team?.machineBlocks[skill.id]
  const canUse = !!team && !!skill && training && stock(skill.id) > 0 && !block
  const skillChoices: StationChoiceOption[] = skills.map(entry => ({
    id: entry.id,
    title: text(entry.nameId),
    detail: text('ui.playerStationGame.crew.trainer.option', { p1: categoryName(text, entry.category), p2: prices[entry.cost], p3: stock(entry.id) }),
    searchText: `${categoryName(text, entry.category)} ${text(entry.nameId)}`,
    selected: skill?.id === entry.id,
  }))
  const exchange = () => {
    if (skill && training && drives >= price && window.confirm(text('ui.playerStationGame.crew.trainer.exchangeConfirm', { p1: price, p2: name })))
      onCommand('crew', { kind: 'exchange', skillId: skill.id })
  }
  const teach = () => {
    if (team && canUse && window.confirm(text('ui.playerStationGame.crew.trainer.teachConfirm',
      { p1: team.name, p2: name, p3: skillCost(team, skill, text) })))
      onCommand('crew', { kind: 'teach', teamId: team.id, skillId: skill.id })
  }
  return <details open className="app-player-station-disclosure app-player-station-crew-service">
    <summary>{text('ui.playerStationGame.crew.trainer.title')} · {text('ui.playerStationGame.crew.trainer.drives', { p1: drives })}
      <span className="app-dim">{text('ui.playerStationGame.crew.trainer.stock', { p1: Object.values(inventory).reduce((n, v) => n + v, 0) })}</span>
    </summary>
    <div className="app-player-station-crew-section">
      <span className="app-dim">{text('ui.playerStationGame.crew.trainer.explain')}</span>
      {!training && <span className="is-missing">{text('ui.playerStationGame.crew.trainer.training')}</span>}
      <select hidden aria-hidden="true" tabIndex={-1} value={skill?.id ?? ''} onChange={event => setSelected(event.target.value)}>
        {skills.map(entry => <option key={entry.id} value={entry.id}>{text(entry.nameId)}</option>)}
      </select>
      <div className="app-player-station-actions">
        <div className="app-player-station-field">{text('ui.playerStationGame.crew.trainer.skill')}
          <button type="button" className="app-btn app-station-choice-trigger" disabled={!skill} onClick={() => setChoiceOpen(true)}>
            {skill ? `${text(skill.nameId)} · ${categoryName(text, skill.category)}` : text('ui.playerStationGame.crew.trainer.empty')}
          </button>
        </div>
        <label className="app-player-station-toggle"><input type="checkbox" checked={stockOnly}
          onChange={e => setStockOnly(e.target.checked)} />{text('ui.playerStationGame.crew.trainer.inStock')}</label>
      </div>
      {!skill ? <span className="app-dim">{text('ui.playerStationGame.crew.trainer.empty')}</span> : <>
        <div className="app-player-station-actions">
          <strong>{text('ui.playerStationGame.crew.trainer.option', { p1: name, p2: price, p3: stock(skill.id) })}</strong>
          <button type="button" className="app-btn" disabled={!training || drives < price}
            onClick={exchange}>{text('ui.playerStationGame.crew.trainer.exchange')}</button>
          {drives < price && <span className="is-missing">{text('ui.playerStationGame.crew.trainer.needDrives', { p1: price - drives })}</span>}
        </div>
        {!team ? <>
          <span>{text(skill.descId)}</span>
          <span className="app-dim">{text('ui.playerStationGame.crew.trainer.noTeam')}</span>
        </> : <div className="app-player-station-project">
          <div className="app-player-station-actions">
            <strong>{text('ui.playerStationGame.crew.trainer.team', { p1: team.name })}</strong>
            <span>{text('ui.playerStationGame.crew.trainer.points', { p1: team.pointsAvailable, p2: team.specialtyPoints })}</span>
          </div>
          <CrewRewardDetail team={team} item={skill} text={text} />
          <div className="app-player-station-actions">
            <button type="button" className="app-btn is-primary" disabled={!canUse}
              onClick={teach}>{text('ui.playerStationGame.crew.trainer.teach')}</button>
            {block && block !== 'training' && <span className="is-missing">{text(block === 'points'
              ? 'ui.playerStationGame.crew.trainer.pointsMissing' : `ui.playerStationGame.crew.trainer.${block}`)}</span>}
            {!stock(skill.id) && <span className="app-dim">{text('ui.playerStationGame.crew.trainer.none')}</span>}
          </div>
        </div>}
      </>}
    </div>
    {choiceOpen && <StationChoiceModal text={text} title={text('ui.playerStationGame.crew.trainer.skill')} options={skillChoices}
      onClose={() => setChoiceOpen(false)} onSelect={id => { setSelected(id); setChoiceOpen(false) }} />}
  </details>
}

export function CrewRetired({ view, text, focus }: Pick<Props, 'view' | 'text'> & { focus: (id: string) => void }) {
  const [id, setId] = useState('')
  const { history } = view.retraining
  const record = history.find(entry => entry.id === id) ?? history.at(-1)
  if (!record) return null
  const caption = (entry: typeof history[number], index: number) => text('ui.playerStationGame.crew.retire.record',
    { p1: history.length - index, p2: entry.name, p3: entry.growth, p4: entry.drives })
  const successor = view.teams.find(team => team.id === record.successor)
  const pending = CREW_CHOICE_EVENTS.find(event => event.id === record.pendingId)
  return <details className="app-player-station-disclosure app-player-station-crew-service">
    <summary>{text('ui.playerStationGame.crew.retire.history', { p1: history.length })}</summary>
    <div className="app-player-station-crew-section">
      <label className="app-player-station-field">{text('ui.playerStationGame.crew.roster')}
        <select value={record.id} onChange={e => setId(e.target.value)}>
          {[...history].reverse().map((entry, index) => <option value={entry.id} key={entry.id}>{caption(entry, index)}</option>)}
        </select>
      </label>
      {successor && <div className="app-player-station-actions">
        <button type="button" className="app-btn" onClick={() => focus(successor.id)}>
          {text('ui.playerStationGame.crew.retire.successor', { p1: successor.name })}
        </button>
      </div>}
      <span className="app-dim">{text('ui.playerStationGame.crew.retire.records')}</span>
      {pending && <span className="app-dim">{text('ui.playerStationGame.crew.retire.unanswered', { p1: text(pending.nameId) })}</span>}
      {[...record.log].reverse().map(row => {
        const ordinary = CREW_EVENTS.find(e => e.id === row.eventId)
        const choice = CREW_CHOICE_EVENTS.find(e => e.id === row.eventId)
        const event = ordinary ?? choice
        if (!event) return null
        const reward = ordinary?.result ?? (row.choice === undefined ? undefined : choice?.options[row.choice])
        const item = reward && (reward.kind === 'skill' ? view.skills : view.traits).find(e => e.id === reward.id)
        return <div key={row.eventId}>
          <strong>{text(event.nameId)}</strong>{item && <> · {text(item.nameId)}</>}
          <p className="app-player-station-notice">{text(event.descId)}</p>
        </div>
      })}
    </div>
  </details>
}
