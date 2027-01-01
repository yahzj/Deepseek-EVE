import { memo, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import type { StationTab } from './PlayerStationGamePage'
import { StationTarget, stationText as text } from './PlayerStationGameSupport'
import type { StationGoalLocation } from './stationFinaleFacts'
import type { StationMilestones } from './stationMilestones'
import './stationSections.css'

const sections = {
  construction: {
    deck: 'ui.stationSections.001', watch: 'ui.playerStationGame.finale.attention', logistics: 'ui.stationSections.002',
    plan: 'ui.stationSections.003', development: 'ui.stationSections.004',
  },
  population: {
    reception: 'ui.stationSections.005', staffing: 'ui.playerStationGame.residents.plan', residents: 'ui.playerStationGame.residents.detail',
    academy: 'ui.stationSections.008',
  },
  production: {
    refinery: 'ui.stationSections.009', mining: 'ui.stationSections.010',
    manufacturing: 'ui.stationSections.011', dock: 'ui.stationSections.012',
  },
  research: { lab: 'ui.stationSections.013', catalog: 'ui.stationSections.014', mastery: 'ui.stationScience.053',
    supplyLab: 'ui.stationScience.136', field: 'ui.stationScience.054', assistance: 'ui.stationScience.055' },
  crew: {
    roster: 'ui.stationSections.015', create: 'ui.stationSections.016', bulk: 'ui.playerStationGame.crew.bulkCreate',
    seats: 'ui.stationSections.017', training: 'ui.stationSections.018', talent: 'ui.playerStationGame.crew.talent.title',
    skills: 'ui.stationSections.019', career: 'ui.stationSections.020', selection: 'ui.stationSections.021',
  },
  security: {
    defense: 'ui.stationSections.022', recovery: 'ui.stationSections.023', spoils: 'ui.stationSections.024',
    fleet: 'ui.stationSections.025', routes: 'ui.stationSections.026', intel: 'ui.stationSections.027',
  },
} as const satisfies Record<StationTab, Record<string, string>>

export type SectionOf<T extends StationTab> = keyof typeof sections[T]
type Choices = { [T in StationTab]: SectionOf<T> }
export type StationSection = Choices[StationTab]

export function sectionLabel(tab: StationTab, section: StationSection, built: boolean) {
  const labels: Record<string, string> = sections[tab]
  return text(section === 'deck' && !built ? 'ui.stationSections.033' : labels[section])
}

export function moveTab(event: KeyboardEvent<HTMLButtonElement>) {
  const buttons = Array.from(event.currentTarget.parentElement!.querySelectorAll<HTMLButtonElement>('[role="tab"]'))
  const i = buttons.indexOf(event.currentTarget)
  const next = event.key === 'ArrowRight' ? (i + 1) % buttons.length
    : event.key === 'ArrowLeft' ? (i + buttons.length - 1) % buttons.length
      : event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : undefined
  if (next === undefined) return
  event.preventDefault()
  buttons[next].focus()
  buttons[next].click()
}

export function StationSectionTabs({ id, tab, active, built, badges, select, milestones }: {
  id: string
  tab: StationTab
  active: StationSection
  built: boolean
  milestones: StationMilestones
  badges: Partial<Record<StationSection, number | string>>
  select: (key: StationSection) => void
}) {
  const options = Object.keys(sections[tab]) as StationSection[]
  return <div className="app-subtabs wh-station-sections" role="tablist" aria-labelledby={id + '-' + tab + '-tab'}>
    {options.map(key => {
      if (tab === 'crew' && key === 'create') return null
      if (!milestones.allows(tab, key)) return null
      const selected = active === key
      return <button type="button" role="tab" key={key} data-station-section={key}
        id={id + '-' + tab + '-' + key} aria-controls={id + '-' + tab + '-' + key + '-panel'}
        tabIndex={selected ? 0 : -1} aria-selected={selected} onKeyDown={moveTab}
        className={'app-subtab' + (selected ? ' is-active' : '')} data-badge={badges[key] || undefined}
        onClick={() => select(key)}>{sectionLabel(tab, key, built)}</button>
    })}
  </div>
}

type Navigation = { tab: StationTab; choices: Choices; target?: StationGoalLocation; focus?: boolean
  origin?: { tab: StationTab; section: StationSection }; restoring?: boolean }

// 这些面板只在首次挂载时读取 StationTarget。再次定位只切换目标下拉框，保留人员、物料和批次草稿。
function selectWork(root: HTMLElement, section: StationSection, target: StationGoalLocation) {
  const selects = Array.from(root.querySelectorAll<HTMLSelectElement>('.wh-station-pane:not([hidden]) select'))
  const choose = (control: HTMLSelectElement | undefined, value: string) => {
    if (!control || !Array.from(control.options).some(option => option.value === value)) return
    if (control.value !== value) {
      control.value = value
      control.dispatchEvent(new Event('change', { bubbles: true }))
    }
    return control
  }
  const cell = target.cellIndex
  if (section === 'lab') {
    const named = (key: string) => selects.find(select => select.getAttribute('aria-label') === text(key))
    const facility = cell !== undefined ? choose(named('ui.playerStation.science.facility'), String(cell)) : undefined
    if (target.projectId) return choose(named('ui.playerStation.science.target'), target.projectId)
    return facility
  }
  if (cell === undefined) return
  if (section === 'manufacturing' || section === 'refinery') {
    const address = target.sourceId ?? cell + '-0'
    const station = selects.find(select => select.matches('.app-player-station-project:not([data-industry-slot]) > .app-player-station-actions:first-child > label:first-child > select'))
    const control = choose(station, address)
    const job = target.sourceId && root.querySelector<HTMLElement>('.wh-station-pane:not([hidden]) [data-industry-slot]')
    return job || control
  }
  if (section === 'dock') {
    const site = selects.find(select => Array.from(select.options).some(option => option.value === String(cell))
      && select.parentElement?.firstChild?.textContent === text('ui.playerStationGame.dock.site'))
    return choose(site, String(cell))
  }
}

export function useStationSections(milestones: StationMilestones, onLocked: (tab: StationTab, key: string) => void, logisticsRequest = 0) {
  const [nav, navigate] = useState<Navigation>({
    tab: 'construction',
    choices: { construction: 'deck', population: 'reception', production: 'refinery', research: 'lab', crew: 'roster', security: 'defense' },
  })
  const { tab, section } = milestones.resolve(nav.tab, nav.choices[nav.tab])
  const valid = tab === nav.tab && section === nav.choices[tab]
  const target = valid ? nav.target : undefined
  const choices = valid ? nav.choices : { ...nav.choices, [tab]: section }
  useLayoutEffect(() => {
    if (!valid) navigate({ tab, choices, focus: true })
  }, [valid, tab, section])
  const panel = useRef<HTMLDivElement>(null)
  const scroll = useRef(new Map<string, number>())
  const open = (next: StationTab, key?: string, goal?: StationGoalLocation, focus = false, detour = false) => {
    if (!milestones.allows(next, key)) {
      onLocked(next, key ?? choices[next])
      return
    }
    const selected = milestones.resolve(next, key ?? choices[next]).section
    if (!focus && next === tab && selected === section) return
    scroll.current.set(tab + section, panel.current?.scrollTop ?? 0)
    const keep = next === 'security' && ['fleet', 'defense', 'recovery'].includes(selected)
    const origin = detour ? nav.origin ?? { tab, section } : keep ? nav.origin : undefined
    navigate({ tab: next, choices: { ...choices, [next]: selected }, target: goal, focus,
      origin: origin?.tab === next && origin.section === selected ? undefined : origin })
  }
  useLayoutEffect(() => {
    if (logisticsRequest) open('construction', 'logistics', undefined, true)
  }, [logisticsRequest])
  const back = nav.origin && milestones.allows(nav.origin.tab, nav.origin.section) ? (() => {
    const origin = nav.origin!
    scroll.current.set(tab + section, panel.current?.scrollTop ?? 0)
    navigate({ tab: origin.tab, choices: { ...choices, [origin.tab]: origin.section }, restoring: true })
  }) : undefined
  useLayoutEffect(() => {
    const root = panel.current
    if (!root) return
    const selected = root.parentElement?.querySelector<HTMLElement>('[data-station-section][aria-selected="true"]')
    selected?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    const expand = section === 'catalog' ? '.app-player-station-research > details'
      : section === 'residents' ? '.app-player-station-population > details:has(> .app-player-station-actions select)'
      : section === 'staffing' ? '.app-player-station-population > .wh-shift-people + details'
        : section === 'recovery' ? '[data-station-damage]'
          : section === 'plan' ? '.wh-planner' : section === 'routes' && nav.focus && target ? '[data-station-association]' : undefined
    if (expand) {
      const details = root.querySelector<HTMLDetailsElement>(expand)
      if (details) details.open = true
    }
    root.scrollTop = nav.focus ? 0 : scroll.current.get(tab + section) ?? 0
    if (nav.restoring) root.focus({ preventScroll: true })
    if (!nav.focus) return
    const cell = target?.cellIndex
    const selector = section === 'development' ? `[data-development-cell="${cell}"]`
      : section === 'deck' ? `.wh-square[data-cell="${cell}"]`
        : section === 'dock' ? `[data-dock-cell="${cell}"]`
          : section === 'seats' ? `[data-crew-seat="${cell}"]` : undefined
    const match = selector && cell !== undefined ? root.querySelector<HTMLElement>(selector + ':not(:disabled)') : null
    const field = target && selectWork(root, section, target)
    const destination = section === 'fleet' && target?.sourceId ? '[data-station-source]:enabled'
      : section === 'routes' && target ? '[data-station-association] > summary'
      : section === 'lab' ? '[data-research-target][aria-pressed="true"]'
          : tab === 'crew' && section !== 'seats' ? '[data-station-team]' : undefined
    const element = match ?? field ?? (destination && root.querySelector<HTMLElement>(destination)) ?? root
    if (element !== root && !element.hasAttribute('tabindex') && element.tabIndex < 0) element.tabIndex = -1
    element.focus({ preventScroll: true })
    if (element !== root) element.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [nav, section, tab, target])
  return { tab, section, choices, target, panel, open, back }
}

type PaneProps = { active: boolean; target?: StationGoalLocation; children: ReactNode }

// React 18 下保留已访问的表单，隐藏后不再随运行视图刷新。
const StationContent = memo(function StationContent({ active, target, children }: PaneProps) {
  return active ? <StationTarget.Provider value={target}>{children}</StationTarget.Provider> : null
}, (_, next) => !next.active)

export function StationPane(props: PaneProps) {
  return <div className="wh-station-pane" hidden={!props.active}><StationContent {...props} /></div>
}
