import * as stationCrewNames from '../../../apps/desktop/src/renderer/src/features/stations/stationCrewNames'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { PLAYER_STATION_TEXT_IDS } from '../../data/src/playerStationText'
import { L10N, l10nEntryText } from '../../data/src/l10n/table'
import * as crew from '../src/playerStation/crew'
import * as estimates from '../src/playerStation/crewSeatEstimate'
import * as content from '../src/playerStation/crewContent'
import * as retraining from '../src/playerStation/crewRetraining'
import * as selection from '../src/playerStation/crewSelection'
import * as training from '../src/playerStation/crewTraining'
import { crewTalentFactors } from '../src/combat/crewTalent'

type Props = Record<string, unknown>
const stationUi = '../../../apps/desktop/src/renderer/src/features/stations/'
const duty = await import(/* @vite-ignore */ stationUi + 'PlayerStationGameCrewDuty.ts')
type Control = { label: string; disabled?: boolean; onClick(): void; onChange(e: { target: Props }): void }
const modules = ['Training', 'Selection', 'Reorganize', 'Trainers', ''].map(suffix => {
  const name = 'PlayerStationGameCrew' + suffix
  const file = new URL('../../../apps/desktop/src/renderer/src/features/stations/' + name + '.tsx', import.meta.url)
  return { name, code: ts.transpileModule(readFileSync(file, 'utf8'), { fileName: name + '.tsx',
    compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS },
  }).outputText }
})
function text(key: string, args: Record<string, string | number> = {}) {
  const entry = L10N[PLAYER_STATION_TEXT_IDS[key] ?? key]
  if (!entry) throw Error(key)
  return l10nEntryText(entry, 'zh').replace(/\{(p\d+)\}/g, (_, token) => {
    if (!(token in args)) throw Error(key + ' ' + token)
    return String(args[token])
  })
}
const label = (id: string, args?: Record<string, string | number>) => text('ui.playerStationGame.crew.' + id, args)
function fixture() {
  const state = crew.createStationCrew()
  const online = { service: true, training: true, selection: true }
  const host: crew.StationCrewHost = {
    residents: () => [0, 1, 2, 3, 4, 5], personAvailable: () => true, ready: () => true, trainingReady: () => true,
    serviceOnline: () => online.service, trainingOnline: () => online.training,
    selectionCells: () => [{ cellIndex: 7, level: 2, factor: .8, online: online.selection }],
    claimShip: () => true, releaseShip: () => {}, teamAvailable: () => true,
    ship: () => ({ tier: 1, home: true, available: true, crewAvailable: true, trainingTags: ['fire-control'] }),
  }
  const send = (action: crew.StationCrewAction) => {
    const result = crew.stationCrewCommand(state, host, structuredClone(action))
    expect(result).toMatchObject({ ok: true })
    return result
  }
  send({ kind: 'create', tier: 3, shipId: 's1', name: 'A' })
  const team = state.teams[0]
  const view = () => {
    const v = crew.stationCrewView(state, host)
    return { ...v, teams: v.teams.map(t => ({ ...t, shipAvailable: !!t.shipId })) }
  }
  const runtime = { crewView: view, crewHost: host, state: {}, g: { crew: state, security: {}, shipLocks: {}, siege: { disabled: {} } },
    securityDutyHost: () => ({ team: (id: string) => ({ available: host.teamAvailable(id) }) }),
    shipsView: () => ['s1', 's2'].map(id => ({ ...host.ship(id), name: id, id })) }
  const advance = (ms: number) => crew.advanceStationCrew(state, host, ms)
  const dialog = { ok: true, last: '', confirm(message: string) { dialog.last = message; return dialog.ok } }
  const buttons: Control[] = [], inputs: Control[] = [], selects: Control[] = []
  const actions: crew.StationCrewAction[] = [], focused: string[] = []
  const hooks = new Map<string, unknown>()
  let scope = '', cursor = 0
  const useState = (init: unknown) => {
    const key = scope + ':' + cursor++
    if (!hooks.has(key)) hooks.set(key, typeof init === 'function' ? init() : init)
    return [hooks.get(key), (v: unknown) => hooks.set(key, typeof v === 'function' ? v(hooks.get(key)) : v)]
  }
  function jsx(type: unknown, props: Props, key?: string): string {
    if (typeof type === 'function') {
      const previous = scope, index = cursor
      scope = type.name + (key ?? '')
      cursor = 0
      const rendered = type(props)
      scope = previous
      cursor = index
      return rendered ?? ''
    }
    const label = [props.children].flat(Infinity).filter(v => typeof v === 'string' || typeof v === 'number').join('')
    const items = type === 'button' ? buttons : type === 'select' ? selects : type === 'input' ? inputs : null
    items?.push({ ...props, label } as Control)
    return label
  }
  const ui: Record<string, (props: Props) => string> = {}
  for (const { code } of modules) runInNewContext(code, { exports: ui, window: dialog, require: (name: string) => {
    if (name === 'react') return { useState }
    if (name === 'react-dom') return { createPortal: (value: unknown) => value }
    if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx }
    if (name === './StationChoiceModal') return { StationChoiceModal: () => null }
    if (name === 'lucide-react' || name.endsWith('/crewBattleEvents')) return {}
    if (name === './PlayerStationGameCrewDuty') return duty
    if (name.endsWith('/crewSeatEstimate')) return estimates
    if (name.startsWith('./PlayerStationGameCrew')) return ui
    if (name.endsWith('/crewTraining')) return training
    if (name.endsWith('/crewContent')) return content
    if (name.endsWith('/crewRetraining')) return retraining
    if (name.endsWith('/crewSelection')) return selection
    if (name.endsWith('/crewTalent')) return { crewTalentFactors }
    if (name.endsWith('/crew')) return { ...crew, crewRecruitmentLimit: () => 6 }
    if (name.endsWith('/roster')) return { combatRosterOf: () => [] }
    if (name === './stationCrewNames') return stationCrewNames
    if (name.endsWith('/PlayerStationGameSupport')) return { stationGameLabel: (_: unknown, key: string) => text('ui.playerStationGame.status.' + key) }
    throw Error(name)
  } })
  function render(component = 'PlayerStationGameCrew', extra: Props = {}) {
    inputs.length = selects.length = buttons.length = 0
    const v = view()
    return jsx(ui[component], { runtime, text, team: v.teams[0], view: v, shipName: 's1',
      focus: (id: string) => focused.push(id),
      onCommand: (domain: string, action: crew.StationCrewAction) => {
        expect(domain).toBe('crew')
        actions.push(action)
        return send(action)
      }, ...extra })
  }
  const button = (id: string) => {
    const result = buttons.find(b => b.label === label(id))
    if (!result) throw Error(id)
    return result
  }
  const click = (id: string) => {
    const b = button(id)
    expect(b.disabled).toBeFalsy()
    b.onClick()
  }
  return { render, buttons, inputs, selects, button, click, dialog, focused, actions, advance, team, view, state, online, send }
}

describe('舰员重组与选拔界面', () => {
  it('空白团队选拔不占培训席位，停选保留候选，解散可释放成员', () => {
    const f = fixture()
    f.online.service = f.online.training = false
    f.render('CrewSelection')
    f.selects[1].onChange({ target: { value: '3' } })
    f.render('CrewSelection')
    f.click('selection.start')
    expect(f.view().seatUsed).toBe(0)
    expect(f.view().retraining.cells[0].teamId).toBe(f.team.id)
    f.advance(1000)
    f.render('CrewSelection')
    f.selects[0].onChange({ target: { value: '7' } })
    f.render('CrewSelection')
    f.click('selection.change')
    expect(f.render('CrewSelection')).toContain('下轮条件')
    f.click('selection.stop')
    expect(f.render()).toContain(label('selection.stopped'))
    expect(f.view().retraining.cells[0].teamId).toBeUndefined()
    expect(f.buttons.some(b => b.label === label('plan'))).toBe(false)
    f.click('selection.resume')
    expect(f.team.selection?.progressMs).toBeGreaterThan(0)
    f.render()
    f.click('selection.stop')
    f.render()
    f.dialog.ok = false
    f.click('disband')
    expect(f.dialog.last).toContain('释放 3 单位人口')
    expect(crew.crewBusyPeople(f.state)).toHaveLength(3)
    f.dialog.ok = true
    f.click('disband')
    expect(crew.crewBusyPeople(f.state)).toEqual([])
  })
  it('停选后即使设施停运也可选任一保留项，未通过资格考核的团队仍须考核', () => {
    const f = fixture()
    f.send({ kind: 'select', teamId: f.team.id, target: { path: 'specialist', attribute: 'command', quality: 3 } })
    for (let i = 0; i < 20 && (f.team.selection?.best.length ?? 8) < 4; i++) f.advance(selection.CREW_SELECTION_MS * .8)
    f.render('CrewSelection')
    f.click('selection.stop')
    f.online.selection = false
    f.render('CrewSelection')
    expect(f.button('selection.resume').disabled).toBe(true)
    const chosen = f.team.selection!.best[3].talent
    f.buttons.filter(b => b.label.startsWith('选定「'))[3].onClick()
    expect(f.actions.at(-1)).toMatchObject({ kind: 'acceptSelection', choice: 3 })
    expect(f.team.talent).toEqual(chosen)
    expect(f.render()).toContain('天赋已选定，资格考核还需')
    expect(f.buttons.some(b => b.label === label('selection.start'))).toBe(false)
    f.advance(crew.CREW_QUALIFICATION_MS)
    expect(f.render()).not.toContain('天赋已选定，资格考核还需')
    expect(f.team.activity).toBe('idle')
  })
  it('确认列明原队损失、返还、替班和选拔，取消不执行，旧通讯只读', () => {
    const f = fixture()
    f.advance(crew.CREW_QUALIFICATION_MS)
    const event = content.CREW_CHOICE_EVENTS[0]
    Object.assign(f.team, { growth: 27, earnedPoints: 4, spentPoints: 1, skills: ['target-reading'],
      opportunities: ['evasive-routing'], traits: ['steady-watch'], log: [{ eventId: event.id, tag: 'battle', growth: 23 }],
      pending: { eventId: event.id, options: event.options } })
    const show = () => f.render('CrewReorganize')
    f.online.service = false
    expect(show()).toContain(label('retire.service'))
    f.online.service = true
    f.online.selection = false
    show()
    f.inputs[0].onChange({ target: { checked: true } })
    show()
    expect(f.button('retire.review').disabled).toBe(true)
    f.online.selection = true
    f.online.training = false
    show()
    f.click('retire.review')
    show()
    f.dialog.ok = false
    f.click('retire.submit')
    for (const loss of ['目标判读', '避险航线', text(event.nameId), label('retire.noRelief'), label('retire.relief'),
      label('retire.yield', { p1: 6 }), '通用点剩余 3', '附带自动选拔']) expect(f.dialog.last).toContain(loss)
    expect(f.actions).toHaveLength(0)
    f.dialog.ok = true
    f.click('retire.submit')
    expect(f.focused).toEqual(['crew-2'])
    expect(f.state.teams[0].selection).toBeDefined()
    expect(f.view().retraining.drives).toBe(6)
    expect(f.render('CrewRetired')).toContain(label('retire.unanswered', { p1: text(event.nameId) }))
    expect(f.buttons.map(b => b.label)).toEqual([label('retire.successor', { p1: 'A' })])
    f.buttons[0].onClick()
    expect(f.focused.at(-1)).toBe('crew-2')
    expect(f.actions).toHaveLength(1)
    f.send({ kind: 'disband', teamId: 'crew-2' })
    expect(f.render('CrewRetired')).toContain(text(event.nameId))
    expect(f.buttons).toHaveLength(0)
  })
  it('重组不附带选拔时只要求服务中心，零返还也明确展示，定位替换后的团队', () => {
    const f = fixture()
    f.advance(crew.CREW_QUALIFICATION_MS)
    f.send({ kind: 'create', tier: 1, shipId: 's2', name: 'B' })
    f.advance(crew.CREW_QUALIFICATION_MS)
    f.online.training = f.online.selection = false
    f.render()
    f.buttons.find(b => b.label.startsWith('B · '))!.onClick()
    f.render()
    f.click('retire.review')
    expect(f.render()).toContain(label('retire.withoutTarget'))
    f.click('retire.submit')
    expect(f.dialog.last).toContain(label('retire.yield', { p1: 0 }))
    expect(f.dialog.last).toContain(label('retire.reliefTeams', { p1: 1 }))
    expect(f.actions.at(-1)).toEqual({ kind: 'reorganize', teamId: 'crew-2', confirm: true })
    expect(f.state.teams[1].id).toBe('crew-3')
    expect(f.render()).toContain(label('trainer.team', { p1: 'B' }))
  })
  it('兑换独立于使用，按库存、属性、点数、已有机会和待答选项阻止重复消耗', () => {
    const f = fixture()
    const id = 'firing-solution'
    const show = () => f.render('CrewTrainers')
    f.advance(crew.CREW_QUALIFICATION_MS)
    f.team.growth = 48
    f.send({ kind: 'reorganize', teamId: f.team.id, confirm: true })
    f.online.service = false
    expect(show()).toContain(label('trainer.busy'))
    f.advance(crew.CREW_QUALIFICATION_MS)
    const team = f.state.teams[0]
    const three = content.CREW_SKILLS.find(s => s.cost === 3)!
    f.selects[0].onChange({ target: { value: three.id } })
    expect(show()).toContain(label('trainer.option', { p1: text(three.nameId), p2: 12, p3: 0 }))
    f.selects[0].onChange({ target: { value: id } })
    f.online.training = false
    expect(show()).toContain(label('trainer.training'))
    expect(f.button('trainer.exchange').disabled).toBe(true)
    f.online.training = true
    expect(show()).toContain(label('trainer.none'))
    f.click('trainer.exchange')
    expect(f.view().retraining.drives).toBe(6)
    expect(show()).toContain(label('trainer.attributes'))
    team.attributes.engineering = 2
    team.attributes.fireControl = 6
    expect(show()).toContain(label('trainer.pointsMissing'))
    team.earnedPoints = 2
    team.opportunities = [id]
    expect(show()).toContain(label('trainer.opportunity'))
    expect(f.button('trainer.teach').disabled).toBe(true)
    team.opportunities = []
    team.pending = { eventId: 'order', options: [{ kind: 'skill', id }, { kind: 'skill', id: three.id }] }
    expect(show()).toContain(label('trainer.pending'))
    expect(f.button('trainer.teach').disabled).toBe(true)
    delete team.pending
    expect(f.view().retraining.inventory[id]).toBe(1)
    show()
    f.click('trainer.teach')
    expect(team.spentPoints).toBe(2)
    expect(show()).toContain(label('trainer.known'))
    expect(f.view().retraining.inventory[id]).toBe(0)
    f.inputs[0].onChange({ target: { checked: true } })
    expect(show()).toContain(label('trainer.empty'))
  })
})
