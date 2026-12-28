import type { ReactNode } from 'react'
import { BookOpen } from 'lucide-react'
import { crewTalentFactors } from '../../../../../../../packages/core/src/combat/crewTalent'
import { skillPayment, talentBonus } from '../../../../../../../packages/core/src/playerStation/crewTraining'
import { CREW_BONUS_CAP, CREW_QUALIFICATION_MS, pointCost } from '../../../../../../../packages/core/src/playerStation/crew'
import type { CrewAttribute, CrewSkill, CrewSkillCategory } from '../../../../../../../packages/core/src/playerStation/crewContent'
import type { PlayerStationGameRuntime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import type { PlayerStationText } from './PlayerStationPanel'
import { stationGameLabel, type StationGameCommand } from './PlayerStationGameSupport'

type View = ReturnType<PlayerStationGameRuntime['crewView']>
type Team = View['teams'][number]
type Talent = NonNullable<Team['talent']>
type Trait = View['traits'][number]
type Props = { team: Team; text: PlayerStationText; onCommand: StationGameCommand }
const directions: Record<CrewAttribute, [CrewSkillCategory, CrewSkillCategory]> = {
  fireControl: ['gunnery', 'electronic'], piloting: ['maneuver', 'formation'],
  engineering: ['damage-control', 'logistics'], command: ['drones', 'formation'],
}
export const categoryName = (text: PlayerStationText, category: CrewSkillCategory) => text(`ui.playerStationGame.crew.category.${category}`)
const role = (text: PlayerStationText, key: CrewAttribute) => text(`ui.playerStationGame.crew.talent.role.${key}`)
const trade = (text: PlayerStationText, key: CrewAttribute) => text(`ui.playerStationGame.crew.talent.trade.${key}`)
export function talentName(text: PlayerStationText, talent: Talent) {
  return text(`ui.playerStationGame.crew.talent.${talent.path}`, { p1: stationGameLabel(text, talent.attribute) })
    + ' · ' + text(`ui.playerStationGame.crew.talent.quality.${talent.quality}`)
}

function candidates(team: Team): readonly Talent[] {
  if (team.talent || team.archived || team.activity === 'qualifying' || team.qualificationMs < CREW_QUALIFICATION_MS) return []
  return team.talentOptions ?? []
}

export function CrewRosterTalent({ team, text }: Pick<Props, 'team' | 'text'>) {
  const first = candidates(team)[0]
  if (team.talent) return <span>{talentName(text, team.talent)}</span>
  if (team.growth > 0 && first) return <span>{text('ui.playerStationGame.crew.talent.pending')}</span>
  return first ? <span>{text('ui.playerStationGame.crew.talent.default')} · {talentName(text, first)}</span> : null
}

const fullGrowth = 72
const percent = (value: number) => Math.round(value * 10000) / 100

function fullTrade(text: PlayerStationText, talent: Talent) {
  if (!talent.quality) return text('ui.playerStationGame.crew.talent.ordinary')
  if (talent.path === 'versatile') return text('ui.playerStationGame.crew.talent.steady')
  if (talent.attribute === 'piloting') return trade(text, talent.attribute)
  const { amount, period } = crewTalentFactors({ ...talent, growth: fullGrowth })
  return text(`ui.playerStationGame.crew.talent.full.${talent.attribute}`, {
    p1: percent(Math.abs(amount - 1)), p2: percent(Math.abs(period - 1)),
  })
}

function specialtyFocus(text: PlayerStationText, attribute: CrewAttribute) {
  const [first, second] = directions[attribute]
  return text('ui.playerStationGame.crew.talent.focus', { p1: categoryName(text, first), p2: categoryName(text, second) })
}

export function TalentInfo({ talent, text, current }: { talent: Talent; text: PlayerStationText; current?: number }) {
  const { attribute, path } = talent
  return <>
    <span>{role(text, attribute)}{current !== undefined && <> · {text('ui.playerStationGame.crew.talent.current', {
      p1: percent(current) })}</>} · {text('ui.playerStationGame.crew.talent.full', { p1: percent(talentBonus(talent, fullGrowth)) })}</span>
    <span>{fullTrade(text, talent)}</span>
    <span className="app-dim">{path === 'specialist'
      ? specialtyFocus(text, attribute)
      : text('ui.playerStationGame.crew.talent.extra', { p1: stationGameLabel(text, attribute) })}</span>
  </>
}

export function CrewTraining({ team, text, onCommand, children }: Props & { children?: ReactNode }) {
  const { talent } = team
  const talentOptions = candidates(team)
  const canChoose = !team.archived && !team.occupied && team.activity === 'idle' && !team.planned
  const canReroll = canChoose && team.growth === 0 && !team.progressMs && !talent && talentOptions.length > 0
  const rerollBlocked = !team.shipId || team.talentDraw?.round === 0xffffffff
  return <>
    <h4 className="app-player-station-label">{text('ui.playerStationGame.crew.talent.title')}
      {talent && <> · {talentName(text, talent)}</>}</h4>
    {talent ? <TalentInfo text={text} talent={talent} current={team.talentBonus} /> : <>
      {team.activity === 'qualifying' && <span className="app-dim">{text('ui.playerStationGame.crew.talent.qualifying')}</span>}
      {talentOptions.length > 0 && <>
        {!canChoose && <span className="app-dim">{text('ui.playerStationGame.crew.talent.wait')}</span>}
        <span>{text(team.growth === 0 ? 'ui.playerStationGame.crew.talent.auto' : 'ui.playerStationGame.crew.talent.manual')}</span>
        {canReroll && <span className="app-dim">{text('ui.playerStationGame.crew.talent.rerollHint')}</span>}
        <div className="app-player-station-crew-options">{([0, 1, 2] as const).map(choice => {
          const option = talentOptions[choice]
          if (!option) return null
          const name = talentName(text, option)
          return <section className="app-player-station-crew-option" key={choice}>
            <strong>{name}
              {choice === 0 && talentOptions.length === 3 && <> · {text('ui.playerStationGame.crew.talent.retained')}</>}
              {choice === 0 && team.growth === 0 && <> · {text('ui.playerStationGame.crew.talent.default')}</>}
            </strong>
            <TalentInfo text={text} talent={option} />
            <div className="app-player-station-actions">
              <button type="button" className="app-btn" disabled={!canChoose} onClick={() => {
                if (canChoose && window.confirm(text('ui.playerStationGame.crew.talent.confirm', { p1: team.name, p2: name })))
                  onCommand('crew', { kind: 'talent', teamId: team.id, choice })
              }}>{text('ui.playerStationGame.crew.talent.choose', { p1: name })}</button>
              {canReroll && <button type="button" className="app-btn" disabled={rerollBlocked}
                aria-label={text('ui.playerStationGame.crew.talent.retain', { p1: name })}
                title={!team.shipId ? text('ui.playerStationGame.crew.blocked.ship') : text('ui.playerStationGame.crew.talent.retain', { p1: name })}
                onClick={() => {
                  if (!rerollBlocked && window.confirm(text('ui.playerStationGame.crew.talent.rerollConfirm')))
                    onCommand('crew', { kind: 'reroll', teamId: team.id, choice })
                }}>{text('ui.playerStationGame.crew.talent.reroll')}</button>}
            </div>
          </section>
        })}</div>
      </>}
    </>}
    <details>
      <summary>{text('ui.playerStationGame.crew.talent.compare')}</summary>
      <p className="app-player-station-notice">{text('ui.playerStationGame.crew.talent.scope')}{text('ui.playerStationGame.crew.talent.steady')}</p>
      {(Object.keys(directions) as CrewAttribute[]).map(key => <p key={key} className="app-player-station-notice">
        <strong>{stationGameLabel(text, key)} · {role(text, key)}</strong>{trade(text, key)}
        <span className="app-dim">{specialtyFocus(text, key)}</span>
      </p>)}
      <p className="app-player-station-notice">{text('ui.playerStationGame.crew.talent.fallback')}{text('ui.playerStationGame.crew.talent.pilotFallback')}</p>
      <span className="app-dim">{text('ui.playerStationGame.crew.talent.steps')}</span>
    </details>
    <dl className="app-player-station-stats">{(Object.keys(team.effectiveAttributes) as CrewAttribute[]).map(key => <div key={key}>
      <dt>{stationGameLabel(text, key)}</dt><dd>{team.effectiveAttributes[key]}
        {team.talentAttributes[key] > 0 && <span className="app-dim"> · {text('ui.playerStationGame.crew.talent.included', { p1: team.talentAttributes[key] })}</span>}
      </dd>
    </div>)}</dl>
    <span>{text('ui.playerStationGame.crew.points.progress', { p1: team.growth, p2: team.potential })}</span>
    {children}
    <h4 className="app-player-station-label">{text('ui.playerStationGame.crew.bonus.title')}</h4>
    <div className="app-player-station-actions">
      <span>{text('ui.playerStationGame.crew.bonus.direct', { p1: percent(team.directDamagePct) })}</span>
      <span>{text('ui.playerStationGame.crew.bonus.drones', { p1: percent(team.bonuses.damagePct) })}</span>
      <span>{text('ui.playerStationGame.crew.bonus.defense', { p1: percent(team.bonuses.defensePct) })}</span>
    </div>
    <div className="app-dim">
      <p className="app-player-station-notice">{text('ui.playerStationGame.crew.bonus.source')}</p>
      <p className="app-player-station-notice">{text('ui.playerStationGame.crew.bonus.scaling')}</p>
      <p className="app-player-station-notice">{text('ui.playerStationGame.crew.bonus.limit', { p1: percent(CREW_BONUS_CAP) })}</p>
    </div>
  </>
}

export function skillCost(team: Team, skill: CrewSkill, text: PlayerStationText) {
  const cost = team.skillCosts[skill.id] ?? skillPayment(team, skill.id, pointCost(team, skill.id))
  if (!cost.specialty) return text('ui.playerStationGame.crew.points.generalCost', { p1: cost.general })
  if (!cost.general) return text('ui.playerStationGame.crew.points.specialtyCost', { p1: cost.specialty })
  return text('ui.playerStationGame.crew.points.cost', { p1: cost.general, p2: cost.specialty })
}

function traitDescription(item: Trait, text: PlayerStationText) {
  const desc = text(item.descId)
  if (item.id === 'compare-logs' || item.id === 'failure-file') return desc + text('ui.playerStationGame.crew.trait.discovery')
  if (item.kind !== 'behavior') return desc
  return desc + text(`ui.playerStationGame.crew.habit.${item.behavior ?? item.id}`)
}

export function CrewRewardDetail({ team, item, text }: Pick<Props, 'team' | 'text'> & { item: CrewSkill | Trait }) {
  if (!('cost' in item)) return <>
    <span>{traitDescription(item, text)}</span>
    {item.kind === 'behavior' && <span className="app-dim">{text('ui.playerStationGame.crew.trait.rule')}</span>}
  </>
  return <>
    <span>{text(item.descId)}</span>
    <span>{!team.opportunities.includes(item.id) && <>{categoryName(text, item.category)} · </>}{skillCost(team, item, text)}</span>
    <span className="app-dim">{Object.entries(item.requires).map(([key, n]) => text('ui.playerStationGame.crew.requirement',
      { p1: stationGameLabel(text, key), p2: team.effectiveAttributes[key as CrewAttribute], p3: n })).join(' · ')}</span>
  </>
}

export function CrewStudy({ team, view, text, onCommand, itemId, onPick }: Props & {
  view: View
  itemId?: string
  onPick?: (id: string) => void
}) {
  const catalog = view.skills.filter(skill => team.skills.includes(skill.id) || team.opportunities.includes(skill.id))
  const earned = team.traits.map(id => view.traits.find(trait => trait.id === id)).filter((entry): entry is Trait => !!entry)
  const selected = [...catalog, ...earned].find(item => item.id === itemId)
    ?? catalog.find(skill => team.learnable.includes(skill.id)) ?? catalog[0] ?? earned[0]
  const skills = catalog.filter(skill => !onPick || skill === selected)
  const traits = earned.filter(trait => !onPick || trait === selected)
  return <>
    {onPick && selected ? <label className="app-player-station-field">
      {text('ui.playerStationGame.crew.study.title')}
      <select value={selected.id} onChange={event => onPick(event.target.value)}>
        {catalog.length > 0 && <optgroup label={text('ui.playerStationGame.crew.study.title')}>
          {catalog.map(skill => <option key={skill.id} value={skill.id}>{text(skill.nameId)} · {text(team.skills.includes(skill.id)
            ? 'ui.playerStationGame.crew.study.learned' : team.learnable.includes(skill.id)
              ? 'ui.playerStationGame.crew.study.ready' : 'ui.playerStationGame.crew.opportunities')}</option>)}
        </optgroup>}
        {earned.length > 0 && <optgroup label={text('ui.playerStationGame.crew.traits')}>
          {earned.map(trait => <option key={trait.id} value={trait.id}>{text(trait.nameId)}</option>)}
        </optgroup>}
      </select>
    </label> : <h4 className="app-player-station-label">{text('ui.playerStationGame.crew.study.title')}</h4>}
    <div className="app-player-station-actions">
      <strong>{text('ui.playerStationGame.crew.points.general', { p1: team.pointsAvailable, p2: team.earnedPoints, p3: team.pointPotential })}</strong>
      <strong>{text('ui.playerStationGame.crew.points.specialty', { p1: team.specialtyPoints, p2: team.specialtyEarned })}</strong>
    </div>
    <span className="app-dim">{text('ui.playerStationGame.crew.points.earned', { p1: team.spentPoints })}</span>
    {!!skills.length && <span className="app-dim">{text('ui.playerStationGame.crew.study.automatic')}{text('ui.playerStationGame.crew.study.targeting')}</span>}
    {!team.opportunities.length && <span className="app-dim">{text('ui.playerStationGame.crew.noOpportunity')}</span>}
    {Array.from(new Set(skills.map(skill => skill.category)), category => <section key={category} className="app-player-station-project">
      <h5 className="app-player-station-label">{categoryName(text, category)}</h5>
      {skills.filter(skill => skill.category === category).map(skill => {
        const learned = team.skills.includes(skill.id)
        const ready = team.learnable.includes(skill.id)
        return <div key={skill.id} className="app-player-station-crew-entry">
          <div>
            <strong>{text(skill.nameId)}</strong> · {text(learned ? 'ui.playerStationGame.crew.study.learned'
              : ready ? 'ui.playerStationGame.crew.study.ready' : 'ui.playerStationGame.crew.opportunities')}
            {learned ? <span>{text(skill.descId)}</span> : <CrewRewardDetail team={team} item={skill} text={text} />}
        {team.skillMagnitudes[skill.id] !== undefined && team.skillMagnitudes[skill.id] !== 1 &&
          <span className="app-dim">{text('ui.playerStationGame.crew.study.strength', { p1: percent(team.skillMagnitudes[skill.id]) })}</span>}
          </div>
          {!learned && <button type="button" className="app-btn" disabled={!ready}
            aria-label={text('ui.playerStationGame.crew.learn') + ' ' + text(skill.nameId)}
            onClick={() => onCommand('crew', { kind: 'learn', teamId: team.id, skillId: skill.id })}>
            <BookOpen size={14} aria-hidden="true" />{text('ui.playerStationGame.crew.learn')}</button>}
        </div>
      })}
    </section>)}
    {(!onPick || traits.length > 0 || !earned.length) && <h4 className="app-player-station-label">{text('ui.playerStationGame.crew.traits')}</h4>}
    {!earned.length && <span className="app-dim">{text('ui.playerStationGame.none')}</span>}
    {(['behavior', 'learning', 'numeric'] as const).map(kind => {
      const group = traits.filter(item => item.kind === kind)
      return group.length > 0 && <section key={kind} className="app-player-station-project">
        <h5 className="app-player-station-label">{text(`ui.playerStationGame.crew.trait.${kind}`)}</h5>
        {kind === 'behavior' && <span className="app-dim">{text('ui.playerStationGame.crew.trait.rule')}</span>}
        {group.map(item => {
          const active = team.activeHabits.includes(item.id)
          const description = traitDescription(item, text)
          return <div key={item.id}>
            <strong title={description}>{text(item.nameId)}</strong>
            {kind === 'behavior' && <span className={active ? 'app-player-station-crew-active' : 'app-dim'}> · {text(active
              ? 'ui.playerStationGame.crew.trait.active' : 'ui.playerStationGame.crew.trait.inactive')}</span>}
            <p className="app-player-station-notice">{description}</p>
          </div>
        })}
      </section>
    })}
  </>
}
