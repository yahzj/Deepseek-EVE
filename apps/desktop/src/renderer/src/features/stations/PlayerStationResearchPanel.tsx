import { useStationTarget } from './PlayerStationGameSupport'
import { useState } from 'react'
import { FlaskConical, Pause, Play, UserMinus, Plus, ArrowUp, X } from 'lucide-react'
import type { StationResearchAction, stationResearchView } from '../../../../../../../packages/core/src/playerStation/index'
import type { PlayerStationText } from './PlayerStationPanel'
import { STATION_NUMBER as NUMBER } from './PlayerStationDetails'

import { StudyControls } from './StationScience'
import { isReview, isMastery, scienceProject } from '../../../../../../../packages/core/src/playerStation/scienceCatalog'
import { scienceTiming, researchSequence, stationResearchCategory } from '../../../../../../../packages/core/src/playerStation/research'
import { workRemaining } from '../../../../../../../packages/core/src/playerStation/adjacency'
import type { PlayerStationGameRuntime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import type { StationTab } from './PlayerStationGamePage'
import { researchDestination, scienceText } from './StationResearchGuide'
import { StationChoiceModal, type StationChoiceOption } from './StationChoiceModal'
import { StationResearchProjectModal } from './StationResearchProjectModal'

interface ResearchPanelProps {
  view: ReturnType<typeof stationResearchView>
  facilities: readonly number[]
  people: readonly { index: number; available: boolean }[]
  text: PlayerStationText
  runtime?: PlayerStationGameRuntime
  onNavigate?(tab: StationTab, target?: undefined, anchor?: string): void
  onCommand(action: StationResearchAction): void
  catalogMode?: boolean
}

type ResearchView = ResearchPanelProps['view']
type Project = ResearchView['catalog'][number] | ResearchView['advanced'][number]

export function PlayerStationResearchPanel({ view, facilities, people, text, onCommand, runtime, onNavigate, catalogMode = false }: ResearchPanelProps) {
  const target=useStationTarget()
  const [cell, setCell] = useState<number | undefined>(target?.cellIndex)
  const [person, setPerson] = useState<number>()
  const projects: Project[] = [...view.catalog, ...view.advanced]
  const [selection, select] = useState<Project['id'] | undefined>(() => projects.find(p => p.id === target?.projectId)?.id)
  const [modalProjectId, setModalProjectId] = useState<Project['id'] | undefined>()
  const [researchCategory, setResearchCategory] = useState('basic')
  const [researchQuery, setResearchQuery] = useState('')
  const [choiceModal, setChoiceModal] = useState<'facility' | 'person' | null>(null)
  const advanced=view.advanced.filter(p=>!isMastery(p.id)&&!isReview(p.id))
  const choices:Project[]=[...view.catalog,...advanced]
  const selected = choices.find(p => p.id === selection) ?? choices.find(p => p.id === view.projectId) ?? choices.find(p=>!p.completed) ?? choices[0]
  const paid=!!scienceProject(selected.id)
  const seats=runtime?.researchHost.science?scienceTiming(runtime.g.research,runtime.researchHost).seats:[]
  const projectId = selected.id
  const name = (id: string) => scienceText(text,id)
  const host = runtime?.researchHost
  const slots = (index: number) => host?.slots?.(index) ?? 1
  const parallels = view.parallel ? [view.parallel, ...(view.parallels ?? [])] : (view.parallels ?? [])
  const doubleLab = facilities.find(index => slots(index) > 1)
  const free = people.filter(p => p.available && p.index !== view.assignment?.personIndex && !parallels.some(line => line.personIndex === p.index))
  const selectedCell = cell !== undefined && facilities.includes(cell) ? cell
    : (view.assignment && doubleLab !== undefined ? doubleLab : facilities[0])
  const selectedPerson = free.find(p => p.index === person)?.index ?? free[0]?.index
  const facilityChoices: StationChoiceOption[] = facilities.map(index => ({ id: String(index), title: text('ui.playerStation.cell', { p1: index + 1 }),
    detail: text('ui.playerStationGame.science.slots', { p1: slots(index) }), selected: selectedCell === index }))
  const personChoices: StationChoiceOption[] = people.map(entry => ({ id: String(entry.index),
    title: text('ui.playerStation.populationNumber', { p1: entry.index + 1 }),
    detail: entry.available ? text('ui.playerStation.shipIdle') : text('ui.playerStation.refining.occupied'), disabled: !entry.available,
    selected: selectedPerson === entry.index }))
  const needs = (p: Project) => 'needs' in p ? p.needs : []
  const gate=(id:string)=>!scienceProject(id)?text(`ui.playerStationGame.science.gate.${id}`):
    isReview(id)?text('ui.stationScience.114'):id==='station-calibrate'&&runtime?.g.development.expanded?text('ui.stationScience.115'):text('ui.stationScience.069')
  const pending = (p: Project) => needs(p).map(id => id === 'operation' ? gate(p.id) : name(id)).join(' · ')
  const sequence=runtime?researchSequence(runtime.g.research,projectId):[]
  const prior=view.assignment && !sequence.includes(view.projectId)
  const queued = view.queue.includes(projectId)
  const parallel = parallels.some(line => line.projectId === projectId)
  const canWork = !selected.completed && !parallel && !needs(selected).length && selectedCell !== undefined && selectedPerson !== undefined
  const usedSlots = (index: number) => Number(view.assignment?.cellIndex === index) + parallels.filter(line => line.cellIndex === index).length
  const canParallel = canWork && !queued && projectId !== view.projectId && selectedCell !== undefined && usedSlots(selectedCell) < slots(selectedCell)
  const dock = projectId === 'station-refit' || (projectId === 'station-shipyard' || projectId === 'station-berth') &&
    runtime?.g.station.cells.some(c => 'station-' + c.kind === projectId)
  const destination = dock ? 'production' : researchDestination(projectId)
  const anchor = dock ? 'dock' : destination === 'production' ? 'manufacturing'
    : ['station-truss','station-power-2','station-life-2','station-expansion-1','station-grid'].includes(projectId) ? 'development' : undefined
  const project = (id: string) => projects.find(p => p.id === id)!
  const openProject = (p: Project) => {
    select(p.id)
    setModalProjectId(p.id)
  }
  const remaining = (p: Project, index?: number) => {
    const defense = stationResearchCategory(p.id) === 'defense'
    const row=seats.find(task=>task.id===p.id)
    const factor = index === undefined ? 1 : host?.factor?.(index, defense ? 'defenseResearch' : 'research') ?? 1
    const research = runtime?.g.research
    const job = research?.projectId === p.id ? research : research?.archives[p.id] ?? p
    if(row)return text('ui.stationScience.139',{p1:Math.ceil(workRemaining(job,row.target,row.factor)/60000)})
    return text('ui.playerStationGame.science.estimate', { p1: Math.ceil(workRemaining(job, p.durationMs, factor) / 60_000),
      p2: Math.round((1 - factor) * 100) })
  }
  const total=(p:Project)=>seats.find(task=>task.id===p.id)?.target??p.durationMs
  const progress = (p: Project, index?: number) => <>
    <progress value={p.progressMs} max={total(p)} aria-label={name(p.id)} />
    <span className="app-dim">{text('ui.playerStation.science.minutes', { p1: NUMBER.format(p.progressMs / 60_000), p2: total(p) / 60_000 })}
      {!p.completed && <> · {remaining(p,index)}</>}</span>
  </>
  function workbench(p: Project, assignment: NonNullable<ResearchView['assignment'] | ResearchView['parallel']>, second = false) {
    if (!assignment) return null
    const { personIndex, cellIndex, paused } = assignment
    const slot = 'slot' in assignment ? assignment.slot : undefined
    const row=seats.find(task=>task.second===second&&task.id===p.id&&!task.alternate)
    const substitute=seats.find(task=>task.second===second&&task.alternate)
    const blocked = row?.rotation ? row.block : !second ? view.blocked : paused ? 'paused' : needs(p).length ? 'project'
      : host && (!host.facilityAvailable(cellIndex) || (slot ?? (second ? 1 : 0)) >= slots(cellIndex)) ? 'facility'
      : host && (!host.personAvailable(personIndex) || !host.researchers().includes(personIndex)) ? 'person'
      : host && !host.powered(cellIndex) ? 'power' : undefined
    return <div className="app-player-station-project">
      <div className="app-player-station-project-head">
        <strong>{text(second ? 'ui.playerStationGame.science.second' : 'ui.playerStationGame.science.first')} · {name(p.id)}</strong>
        <span data-research-status={second ? 'parallel' : 'primary'} className={blocked || row?.missing ? 'is-missing' : 'app-dim'}>
          {row?.missing?text('ui.stationScience.080',{p1:runtime!.host.itemName(row.missing)}):blocked === 'project' ? pending(p) : text(`ui.playerStation.science.status.${blocked ?? 'running'}`)}</span>
      </div>
      {progress(p,cellIndex)}
      {row?.rotation&&<span>{text('ui.fieldService.053',{p1:name(view.projectId)})}</span>}
      {substitute&&<span>{text('ui.stationScience.112',{p1:personIndex+1,p2:name(substitute.id)})}</span>}
      <div className="app-player-station-project-head">
        <span>{text('ui.playerStation.cell', { p1: cellIndex + 1 })} · {text('ui.playerStation.populationNumber', { p1: personIndex + 1 })}</span>
        <div className="app-player-station-actions">
          <button type="button" className="app-btn" onClick={() => onCommand({ kind: second ? paused ? 'parallel-resume' : 'parallel-pause' : paused ? 'resume' : 'pause', ...(second ? { projectId: p.id } : {}) })}>
            {paused ? <Play size={14} aria-hidden="true" /> : <Pause size={14} aria-hidden="true" />}{text(paused ? 'ui.playerStation.resume' : 'ui.playerStation.pause')}
          </button>
          <button type="button" className="app-btn is-warn" onClick={() => onCommand({ kind: second ? 'parallel-release' : 'release', ...(second ? { projectId: p.id } : {}) })}>
            <UserMinus size={14} aria-hidden="true" />{text('ui.playerStation.science.release')}
          </button>
        </div>
      </div>
    </div>
  }
  const status = (p: Project) => p.completed ? text('ui.playerStation.science.status.completed')
    : parallels.some(line => line.projectId === p.id) ? text('ui.playerStationGame.science.second') : view.assignment && view.projectId === p.id
      ? text('ui.playerStationGame.science.first') : view.queue.includes(p.id) ? text('ui.playerStationGame.science.queued')
        : needs(p).length ? text('ui.playerStationGame.science.locked') : text('ui.playerStation.minutes', { p1: p.durationMs / 60_000 })
  const categories = [
    { label: text('ui.playerStationGame.science.basic'), rows: view.catalog },
    { label: text('ui.playerStationGame.science.engineering'), rows: advanced.filter(row => stationResearchCategory(row.id) === 'engineering') },
    { label: text('ui.playerStationGame.science.industry'), rows: advanced.filter(row => stationResearchCategory(row.id) === 'industry') },
    { label: text('ui.playerStationGame.science.defense'), rows: advanced.filter(row => stationResearchCategory(row.id) === 'defense') },
  ]
  const categoryRows = categories.find(group => group.label === researchCategory)?.rows ?? categories[0].rows
  const shownRows = categoryRows.filter(project => !researchQuery.trim() || name(project.id).toLocaleLowerCase().includes(researchQuery.trim().toLocaleLowerCase()))
  return <section className="app-player-station app-player-station-research" aria-label={text('ui.playerStation.science.title')}>
    <header className="app-player-station-head">
      <h3 className="app-player-station-title"><FlaskConical size={17} aria-hidden="true" />{text('ui.playerStation.science.title')}</h3>
      <span className="app-dim">{text('ui.playerStationGame.science.summary', { p1: view.catalog.filter(p => p.completed).length, p2: view.catalog.length,
        p3: advanced.filter(p => p.completed).length, p4: advanced.length })}</span>
    </header>
    {view.assignment && workbench(project(seats.find(row=>row.rotation)?.id??view.projectId), view.assignment)}
    {parallels.map(line => workbench(project(line.projectId), line, true))}
    {!catalogMode && <>
      <div className="app-tasktabs wh-research-tree-tabs" role="tablist">
        {categories.map(group => <button key={group.label} type="button" role="tab"
          aria-selected={researchCategory === group.label} className={`app-tasktab${researchCategory === group.label ? ' is-active' : ''}`}
          onClick={() => setResearchCategory(group.label)}>{group.label} <span className="app-dim">{group.rows.length}</span></button>)}
      </div>
      <input className="app-head-search" type="search" value={researchQuery} placeholder={text('ui.SkillsPage.004')}
        onChange={event => setResearchQuery(event.target.value)} />
      <div className="wh-research-tree" role="list">
        {shownRows.map(p => <button key={p.id} type="button" data-research-target={p.id}
          className={`wh-research-node${selection === p.id ? ' is-selected' : ''}${p.completed ? ' is-complete' : ''}`}
          aria-pressed={selection === p.id} onClick={() => openProject(p)}>
          <span className="app-player-station-project-head"><strong>{name(p.id)}</strong><span>{status(p)}</span></span>
          <span className="app-dim">{pending(p) || scienceText(text, p.id, 'result')}</span>
          {progress(p)}
        </button>)}
        {!shownRows.length && <span className="app-dim">{text('ui.playerStationGame.noShip')}</span>}
      </div>
    </>}
    <div className="app-player-station-project">
      <div className="app-player-station-actions">
        {!paid&&<button type="button" className="app-btn" disabled={selected.completed || queued || projectId === view.projectId || parallel}
          onClick={() => onCommand({ kind: 'enqueue', projectId })}><Plus size={14} aria-hidden="true" />{text('ui.playerStation.science.enqueue')}</button>}
      </div>
      {!paid&&sequence.length>1&&<details data-station-sequence="">
        <summary>{text('ui.stationWorks.018',{p1:sequence.length})}</summary>
        <p>{sequence.map(name).join(' → ')}</p>
        <p className="app-dim">{text(!view.assignment?'ui.stationWorks.019':prior?'ui.stationWorks.020':'ui.stationWorks.021')}</p>
        <button className="app-btn is-small" type="button" onClick={()=>{onCommand({kind:'sequence',projectId});openProject(project(prior?view.projectId:sequence[0]))}}>
          {text('ui.stationWorks.022')}
        </button>
      </details>}
      <div className="app-player-station-project-head">
        <strong>{name(projectId)}</strong>
        {onNavigate && <button type="button" className="app-btn is-small" onClick={() => onNavigate(destination,undefined,anchor)}>
          {text('ui.playerStationGame.science.visit',{ p1: text(`ui.playerStationGame.tab.${destination}`) })}</button>}
      </div>
      <p className="app-player-station-notice app-dim">{scienceText(text,projectId,'result')}</p>
      {'requirements' in selected && selected.requirements.length > 0 && <div className="app-player-station-actions">
        {text('ui.playerStationGame.science.prerequisites')}
        {selected.requirements.map(id => <button type="button" className="app-btn is-small" key={id} onClick={() => openProject(project(id))}>
          {name(id)} · {status(project(id))}</button>)}
      </div>}
      {!!needs(selected).length && <span role="status" className="is-missing">{text('ui.playerStationGame.science.needs', { p1: pending(selected) })}</span>}
      {!(view.assignment && projectId === view.projectId) && !parallel && progress(selected,selectedCell)}
    </div>
    {runtime&&paid&&!selected.completed&&<StudyControls key={projectId} ids={[projectId]} runtime={runtime} cellIndex={selectedCell}
      personIndex={selectedPerson} text={text} onCommand={onCommand}/>}
    <div className="app-player-station-project">
      <div className="app-player-station-actions">
        <label className="app-player-station-field">{text('ui.playerStation.science.facility')}
          <button type="button" className="app-btn app-station-choice-trigger" onClick={() => setChoiceModal('facility')} disabled={!facilities.length}>
            {selectedCell === undefined ? text('ui.playerStation.science.noFacility') : text('ui.playerStation.cell', { p1: selectedCell + 1 })}</button>
        </label>
        <label className="app-player-station-field">{text('ui.playerStation.science.person')}
          <button type="button" className="app-btn app-station-choice-trigger" onClick={() => setChoiceModal('person')} disabled={!people.length}>
            {selectedPerson === undefined ? text('ui.playerStation.science.noPerson') : text('ui.playerStation.populationNumber', { p1: selectedPerson + 1 })}</button>
        </label>
        {!paid && !view.assignment && <button type="button" className="app-btn is-primary" disabled={!canWork}
          onClick={() => selectedCell !== undefined && selectedPerson !== undefined && onCommand({ kind: 'assign', cellIndex: selectedCell, personIndex: selectedPerson, projectId })}>
          <Play size={14} aria-hidden="true" />{text('ui.playerStation.science.assign')}
        </button>}
        {!paid && <button type="button" className="app-btn" disabled={!canParallel}
          onClick={() => selectedCell !== undefined && selectedPerson !== undefined && onCommand({ kind: 'parallel', cellIndex: selectedCell, personIndex: selectedPerson, projectId })}>
          <Play size={14} aria-hidden="true" />{text('ui.playerStationGame.science.parallel')}
        </button>}
      </div>
      {!!runtime?.g.field?.posts.length&&<span className="app-dim">{text('ui.stationScience.131')}</span>}
      {!parallels.length && <span className="app-dim">{text(doubleLab === undefined ? 'ui.playerStationGame.science.install'
        : 'ui.playerStationGame.science.parallelHelp')}</span>}
    </div>
    {view.queue.length > 0 && <>
      <strong>{text('ui.playerStationGame.science.queue')}</strong>
      <ol>{view.queue.map((id, index) => <li key={id} className="app-player-station-project-head">
        <button type="button" className="app-btn" disabled={isMastery(id)||isReview(id)} onClick={() => openProject(project(id))}>{index + 1} · {name(id)}</button>
        {!!needs(project(id)).length && <span className="is-missing">{pending(project(id))}</span>}
        <div className="app-player-station-actions">
          <button type="button" className="app-btn" aria-label={text('ui.playerStation.science.move')} title={text('ui.playerStation.science.move')} disabled={index === 0}
            onClick={() => onCommand({ kind: 'move', fromIndex: index, toIndex: index - 1 })}><ArrowUp size={14} aria-hidden="true" /></button>
          <button type="button" className="app-btn" aria-label={text('ui.playerStation.science.remove')} title={text('ui.playerStation.science.remove')}
            onClick={() => onCommand({ kind: 'remove', index })}><X size={14} aria-hidden="true" /></button>
        </div>
      </li>)}</ol>
    </>}
    <details className="app-player-station-project">
      <summary>{text('ui.playerStationGame.science.catalog')}</summary>
      {categories.map(group => <div key={group.label} className="app-player-station-project">
        <strong>{group.label}</strong>
        {group.rows.map(p => <div className="app-player-station-project-head" key={p.id}>
          <button type="button" className="app-btn is-small" data-research-catalog={p.id} onClick={() => openProject(p)}>{name(p.id)} · {status(p)}</button>
          <span className="app-dim">{pending(p) || scienceText(text,p.id,'result')}</span>
        </div>)}
      </div>)}
    </details>
    {choiceModal === 'facility' && <StationChoiceModal text={text} title={text('ui.playerStation.science.facility')} options={facilityChoices}
      onClose={() => setChoiceModal(null)} onSelect={id => { setCell(Number(id)); setChoiceModal(null) }} />}
    {choiceModal === 'person' && <StationChoiceModal text={text} title={text('ui.playerStation.science.person')} options={personChoices}
      onClose={() => setChoiceModal(null)} onSelect={id => { setPerson(Number(id)); setChoiceModal(null) }} />}
    {modalProjectId && project(modalProjectId) && (() => {
      const modalProject = project(modalProjectId)
      const modalPaid = !!scienceProject(modalProject.id)
      const modalQueued = view.queue.includes(modalProject.id)
      const modalParallel = parallels.some(line => line.projectId === modalProject.id)
      const modalDuration = remaining(modalProject, selectedCell)
      return <StationResearchProjectModal text={text} title={name(modalProject.id)}
        category={stationResearchCategory(modalProject.id)} status={status(modalProject)} duration={modalDuration}
        description={scienceText(text, modalProject.id, 'result')}
        requirements={needs(modalProject).length ? pending(modalProject) : undefined}
        onClose={() => setModalProjectId(undefined)}
        onQueue={!modalPaid ? () => { onCommand({ kind: 'enqueue', projectId: modalProject.id }); setModalProjectId(undefined) } : undefined}
        queueDisabled={modalProject.completed || modalQueued || modalProject.id === view.projectId || modalParallel}
        onNavigate={onNavigate ? () => {
          setModalProjectId(undefined)
          onNavigate(destination, undefined, anchor)
        } : undefined}
        >
        {modalPaid && runtime && !modalProject.completed && <StudyControls key={modalProject.id} ids={[modalProject.id]} runtime={runtime}
          cellIndex={selectedCell} personIndex={selectedPerson} text={text} onCommand={onCommand} />}
      </StationResearchProjectModal>
    })()}
  </section>
}
