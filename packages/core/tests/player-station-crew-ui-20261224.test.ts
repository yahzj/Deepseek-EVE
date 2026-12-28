import * as stationCrewNames from '../../../apps/desktop/src/renderer/src/features/stations/stationCrewNames'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { PLAYER_STATION_TEXT_IDS } from '../../data/src/playerStationText'
import { L10N, l10nEntryText } from '../../data/src/l10n/table'
import * as crew from '../src/playerStation/crew'
import * as training from '../src/playerStation/crewTraining'
import { crewTalentFactors } from '../src/combat/crewTalent'

const file = new URL('../../../apps/desktop/src/renderer/src/features/stations/PlayerStationGameCrewTraining.tsx', import.meta.url)
const code = ts.transpileModule(readFileSync(file, 'utf8'), { fileName: 'PlayerStationGameCrewTraining.tsx',
  compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS },
}).outputText

function text(key: string, args: Record<string, string | number> = {}) {
  const entry = L10N[PLAYER_STATION_TEXT_IDS[key]]
  if (!entry) throw Error(key)
  return l10nEntryText(entry, 'zh').replace(/\{(p\d+)\}/g, (_, token) => {
    if (!(token in args)) throw Error(key + ' ' + token)
    return String(args[token])
  })
}
const label = (id: string) => text('ui.playerStationGame.crew.' + id)
type Button = { children: string; disabled?: boolean; onClick: () => void; 'aria-label'?: string }
type Props = Record<string, unknown>
function fixture() {
  const state = crew.createStationCrew()
  const host: crew.StationCrewHost = {
    residents: () => [0, 1, 2], personAvailable: () => true, ready: () => true, trainingReady: () => true,
    claimShip: () => true, releaseShip: () => {}, teamAvailable: () => true,
    ship: () => ({ tier: 1, home: true, available: true, trainingTags: ['fire-control'] }),
  }
  const send = (action: crew.StationCrewAction) => expect(crew.stationCrewCommand(state, host, action).ok).toBe(true)
  send({ kind: 'create', tier: 3, shipId: 's1', name: 'A' })
  const buttons: Button[] = [], actions: crew.StationCrewAction[] = []
  const dialog = { confirm: (_message: string) => true }
  const advance = (ms: number) => crew.advanceStationCrew(state, host, ms)
  const reroll = () => buttons.filter(b => b.children === label('talent.reroll'))
  const choose = () => buttons.filter(b => b.children !== label('talent.reroll'))
  const jsx = (type: unknown, props: Props): string => {
    if (typeof type === 'function') return type(props)
    if (type === 'button') buttons.push(props as Button)
    return [props.children].flat(Infinity).filter(v => typeof v === 'string' || typeof v === 'number').join('')
  }
  const ui: Record<string, (props: Props) => string> = {}
  runInNewContext(code, { exports: ui, window: dialog, require: (name: string) => {
    if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx }
    if (name === 'lucide-react') return { BookOpen: 'svg' }
    if (name.endsWith('/crewTraining')) return training
    if (name.endsWith('/crewTalent')) return { crewTalentFactors }
    if (name.endsWith('/crew')) return crew
    if (name === './stationCrewNames') return stationCrewNames
    if (name.endsWith('/PlayerStationGameSupport')) return { stationGameLabel: (_: unknown, key: string) => text('ui.playerStationGame.status.' + key) }
    throw Error(name)
  } })
  function render(component = 'CrewTraining', extra: Props = {}) {
    buttons.length = 0
    const view = crew.stationCrewView(state, host)
    return ui[component]({ view, team: view.teams[0], text, onCommand: (domain: string, action: crew.StationCrewAction) => {
      expect(domain).toBe('crew')
      actions.push(action)
      send(action)
    }, ...extra })
  }
  return { render, buttons, dialog, actions, advance, reroll, choose, team: state.teams[0], view: () => crew.stationCrewView(state, host) }
}

describe('舰员培养界面', () => {
  it('考核完成前隐藏候选，占用时只能查看，待命确认后收起候选', () => {
    const f = fixture()
    f.advance(crew.CREW_QUALIFICATION_MS - 1)
    expect(f.render()).toContain(label('talent.qualifying'))
    expect(f.render('CrewRosterTalent')).toBeNull()
    expect(f.buttons).toHaveLength(0)
    f.advance(1)
    const team = f.view().teams[0]
    expect(f.render('CrewTraining', { team: { ...team, occupied: true } })).toContain(label('talent.default'))
    expect(f.buttons.map(b => b.disabled)).toEqual([true, true])
    f.render()
    expect(f.choose()).toHaveLength(2)
    expect(f.reroll()).toHaveLength(2)
    f.dialog.confirm = () => false
    f.choose()[1].onClick()
    expect(f.actions).toEqual([])
    f.dialog.confirm = () => true
    f.choose()[1].onClick()
    expect(f.actions).toEqual([{ kind: 'talent', teamId: f.team.id, choice: 1 }])
    const second = team.talentOptions![1]
    expect(f.team.talent).toEqual(second)
    expect(f.render()).toContain(label('talent.quality.' + second.quality))
    expect(f.buttons).toHaveLength(0)
  })

  it('再考核保留所选项，第三项可继续保留或正式选定，考核期间不显示新旧候选', () => {
    const f = fixture()
    f.advance(crew.CREW_QUALIFICATION_MS)
    const first = f.view().teams[0].talentOptions!
    f.render()
    f.dialog.confirm = message => { expect(message).toBe(label('talent.rerollConfirm')); return false }
    f.reroll()[1].onClick()
    expect(f.actions).toEqual([])
    f.dialog.confirm = () => true
    f.reroll()[1].onClick()
    expect(f.actions[0]).toEqual({ kind: 'reroll', teamId: f.team.id, choice: 1 })
    expect(f.view().seatUsed).toBe(1)
    f.advance(crew.CREW_QUALIFICATION_MS - 1)
    expect(f.view().teams[0].talentOptions).toBeUndefined()
    expect(f.render()).not.toContain(label('talent.default'))
    expect(f.buttons).toHaveLength(0)
    f.advance(1)
    const second = f.view().teams[0].talentOptions!
    expect(second).toHaveLength(3)
    expect(second[0]).toEqual(first[1])
    expect(f.render()).toContain(label('talent.retained'))
    expect(f.choose()).toHaveLength(3)
    expect(f.reroll()).toHaveLength(3)
    f.reroll()[2].onClick()
    expect(f.actions[1]).toEqual({ kind: 'reroll', teamId: f.team.id, choice: 2 })
    f.advance(crew.CREW_QUALIFICATION_MS)
    const third = f.view().teams[0].talentOptions!
    expect(third[0]).toEqual(second[2])
    f.render()
    f.choose()[2].onClick()
    expect(f.actions[2]).toEqual({ kind: 'talent', teamId: f.team.id, choice: 2 })
    expect(f.team.talent).toEqual(third[2])
    f.render()
    expect(f.buttons).toHaveLength(0)
  })

  it('缺少候选和封存时不显示选择，已排课、已积累经验或已有成长均不可重抽', () => {
    const f = fixture()
    f.advance(crew.CREW_QUALIFICATION_MS)
    const team = f.view().teams[0]
    for (const status of [{ talentOptions: undefined }, { archived: true }]) {
      f.render('CrewTraining', { team: { ...team, ...status } })
      expect(f.buttons).toHaveLength(0)
    }
    f.render('CrewTraining', { team: { ...team, planned: true } })
    expect(f.buttons.map(b => b.disabled)).toEqual([true, true])
    f.buttons[0].onClick()
    expect(f.actions).toEqual([])
    f.team.progressMs = 1
    f.render()
    expect(f.reroll()).toHaveLength(0)
    f.team.progressMs = 0
    f.team.growth = 1
    expect(f.render()).toContain(label('talent.manual'))
    expect(f.reroll()).toHaveLength(0)
    expect(f.choose()).toHaveLength(2)
    expect(f.render('CrewRosterTalent')).toContain(label('talent.pending'))
  })

  it('四种职责各档品质都能显示，满练专精给出单次和间隔，兼修按实值检查学习门槛', () => {
    const f = fixture()
    f.team.growth = 24
    for (const attribute of ['fireControl', 'engineering', 'command', 'piloting'] as const) {
      for (const quality of [0, 1, 2, 3] as const) {
        f.team.talent = { attribute, path: 'specialist', quality }
        expect(f.render()).toContain(label('talent.quality.' + quality))
      }
      const result = f.render()
      expect(result).toContain('8.33%')
      expect(result).toContain('25%')
      if (attribute === 'piloting') expect(result).toContain(label('talent.trade.piloting'))
      else expect(result).toContain(text('ui.playerStationGame.crew.talent.full.' + attribute,
        { p1: attribute === 'command' ? 5 : 35, p2: attribute === 'command' ? 24 : 8 }))
    }
    f.team.talent = { attribute: 'fireControl', path: 'versatile', quality: 2 }
    f.team.talentStudy = ['fireControl', 'fireControl']
    f.team.opportunities = ['target-reading']
    f.team.earnedPoints = 1
    expect(f.render()).toContain(text('ui.playerStationGame.crew.talent.included', { p1: 2 }))
    expect(f.render('CrewStudy')).toContain(text('ui.playerStationGame.crew.requirement',
      { p1: text('ui.playerStationGame.status.fireControl'), p2: 2, p3: 2 }))
  })

  it('七类技能保留简介，专精先抵扣，实际提交仍由可学列表控制', () => {
    const f = fixture()
    const skills = f.view().skills
    const chosen = skills.find(s => s.id === 'firing-solution')!
    f.team.activity = 'idle'
    f.team.talent = { attribute: 'fireControl', path: 'specialist', quality: 3 }
    f.team.growth = 12
    f.team.attributes = { fireControl: 8, engineering: 4, piloting: 0, command: 0 }
    f.team.earnedPoints = 3
    f.team.spentPoints = 2
    const preview = f.render('CrewRewardDetail', { item: chosen })
    expect(preview).toContain(label('category.' + chosen.category))
    expect(preview).toContain(text('ui.playerStationGame.crew.points.cost', { p1: 1, p2: 1 }))
    f.team.opportunities = [chosen.id, 'crisis-cover']
    f.team.skills = skills.filter(s => !f.team.opportunities.includes(s.id)).map(s => s.id)
    const result = f.render('CrewStudy')
    for (const skill of skills) {
      expect(result).toContain(label('category.' + skill.category))
      expect(result).toContain(text(skill.descId))
    }
    expect(result).toContain(text('ui.playerStationGame.crew.points.cost', { p1: 1, p2: 1 }))
    expect(f.buttons.map(b => b.disabled)).toEqual([false, true])
    f.buttons[0].onClick()
    expect(f.view().teams[0]).toMatchObject({ pointsAvailable: 0, specialtyPoints: 0, specialtyEarned: 1 })
  })

  it('行为和学习提示附在原描述后，旧特性按视图标示生效状态，不提供切换按钮', () => {
    const f = fixture()
    const all = f.view().traits
    const habits = all.filter(t => t.kind === 'behavior')
    expect(habits).toHaveLength(9)
    f.team.traits = [...habits.map(t => t.id), 'compare-logs', 'failure-file', all.find(t => t.kind === 'numeric')!.id]
    const result = f.render('CrewStudy')
    expect(f.buttons).toHaveLength(0)
    for (const item of habits) {
      const desc = text(item.descId) + label('habit.' + item.id)
      expect(result).toContain(desc)
      expect(f.render('CrewRewardDetail', { item })).toContain(desc)
    }
    expect(result).toContain(label('trait.active'))
    expect(result).toContain(label('trait.inactive'))
    expect(result.split(label('trait.discovery'))).toHaveLength(3)
  })
})
