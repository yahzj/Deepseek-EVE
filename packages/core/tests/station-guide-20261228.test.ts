import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildSimContext, L10N } from '@whale/data'
import { advanceStationMail, commsInbox } from '../src/comms'
import { publishFindHumans, TASK_FIND_HUMANS } from '../src/onboarding'
import { createPlayerStationGame } from '../src/playerStation/gameSave'
import { STATION_SOURCE_SIZE } from '../src/playerStation/stationLimits'
import { createInitialState } from '../src/state'

const ui = '../../../apps/desktop/src/renderer/src/'
const search = vi.hoisted(() => ({ tab: 'guide', query: '' }))
vi.mock('react', async original => {
  const react = await original<typeof import('react')>()
  return { ...react, useLayoutEffect: react.useEffect, useState: (value: unknown) =>
    react.useState(value === 'guide' ? search.tab : value === '' ? search.query : value) }
})
const { AncientStationCard } = await import(/* @vite-ignore */ ui + 'panels/AncientStationCard.tsx')
const { ImportantTasks } = await import(/* @vite-ignore */ ui + 'panels/ImportantTasks.tsx')
const { Handbook } = await import(/* @vite-ignore */ ui + 'panels/Handbook.tsx')
const { CommsPage } = await import(/* @vite-ignore */ ui + 'pages/CommsPage.tsx')
const { StationReplyAction } = await import(/* @vite-ignore */ ui + 'panels/StationGuide.tsx')
type TextParams = Record<string, string | number>
const locale: {
  tr(id: string, params?: TextParams): string
  textOf(id: string, language: 'zh' | 'en'): string
  interpolate(text: string, params?: TextParams): string
} = await import(/* @vite-ignore */ ui + 'i18n/locale.tsx')
let language: 'zh' | 'en'

function world() {
  const state = createInitialState({ nowWallMs: 0, seed: 20261228 })
  state.onboarding.step = 99
  const ctx = { ...buildSimContext(), stationPreview: true }
  const engine = {
    state, ctx, modules: [], ships: [], blueprints: [], shipBlueprints: [], skills: [], groups: [],
    wreckLogView: () => [], commsInboxView: () => commsInbox(state, ctx),
  }
  state.exploredGalaxies = [...ctx.galaxies.keys()]
  return {
    state, ctx,
    card: () => renderToStaticMarkup(createElement(AncientStationCard, { state, ctx })),
    tasks: () => renderToStaticMarkup(createElement(ImportantTasks, { engine })),
    mail: () => renderToStaticMarkup(createElement(CommsPage, { engine, onToast: vi.fn(), onGoto: vi.fn() })),
    handbook(tab: string, query: string) {
      Object.assign(search, { tab, query })
      const html = renderToStaticMarkup(createElement(Handbook, { engine, onClose: vi.fn() }))
      return html.split('class="app-hand-cards"')[1] ?? ''
    },
  }
}

describe('古代休眠站的发现和接收指引', () => {
  beforeEach(() => {
    vi.stubGlobal('location', new URL('https://game.bajibaji.party:7777/'))
    language = 'zh'
    vi.spyOn(locale, 'tr').mockImplementation((id, params) =>
      locale.interpolate(locale.textOf(id, language), params))
    Object.assign(search, { tab: 'guide', query: '' })
  })
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

  it.each(['zh', 'en'] as const)('未发现时两栏只检索探索方向和开放条件，全图后开放正文 · %s', lang => {
    language = lang
    const { state, ctx, handbook, card, tasks, mail } = world()
    const last = state.exploredGalaxies.pop()!
    const queries = lang === 'zh' ? ['古代休眠站', '古站', '接收站', '复苏'] : ['Ancient Hibernation Station', 'ancient station', 'Receiving Station', 'rEviVal']
    const details = lang === 'zh' ? ['穹顶墓园', '运送主体建材', '服务中心', '人口单位'] : ['Vault Necropolis', 'deliver frame materials', 'service center', 'population units']
    for (const tab of ['guide', 'rules']) {
      for (const query of queries) {
        const page = handbook(tab, query)
        expect(page).toContain(L10N['ui.stationGuide.012']![lang])
        expect(page).toContain(L10N['ui.stationGuide.001']![lang].replace('{p1}', '1'))
        expect(page).not.toMatch(/穹顶墓园|回讯|启动空间站|接回居民|来源总数|Vault Necropolis|Activate Station|welcome residents|population units/i)
        expect(page).not.toMatch(/完成方法未知|no actionable lead|ui\.stationGuide|\{p\d+\}/)
      }
      for (const query of details) expect(handbook(tab, query)).toBe('')
    }
    state.exploredGalaxies.push(last)
    for (const tab of ['guide', 'rules']) {
      for (const query of [...queries, ...details]) {
        const page = handbook(tab, query)
        expect(page).not.toContain(L10N['ui.stationGuide.012']![lang])
        expect(page).toContain(L10N['ui.Handbook.245']![lang])
        expect(page).toContain(L10N['ui.stationMail.001']![lang])
        expect(page).toContain(L10N['ui.playerStation.382']![lang])
        expect(page).toContain(lang === 'zh' ? '第一位居民安置后' : 'first resident settles in')
        expect(page).toContain(lang === 'zh' ? '古站的来源总数按人口单位统计' : 'counts population units')
      }
    }
    expect(handbook('rules', L10N['ui.Handbook.102']![lang])).toContain(L10N['ui.stationGuide.003']![lang])
    advanceStationMail(state, ctx)
    publishFindHumans(state)
    for (const render of [mail, tasks, card]) expect(render()).toContain(L10N['ui.playerStation.004']![lang])
    expect(mail()).toContain(L10N['ui.stationGuide.005']![lang])
    expect(tasks()).toContain(L10N['ui.ImportantTasks.006']![lang])
  })

  it.each(['zh', 'en'] as const)('已发现的旧档缺星也保留两栏详述，未发现的未开放入口只提示探索和开放条件 · %s', lang => {
    language = lang
    const { state, handbook } = world()
    state.exploredGalaxies.pop()
    const game = state.playerStation = createPlayerStationGame()
    game.discovered = true
    for (const tab of ['guide', 'rules']) {
      const page = handbook(tab, L10N['ui.playerStation.382']![lang])
      expect(page).toContain(L10N['ui.stationGuide.001']![lang].replace('{p1}', '1'))
      expect(page).toContain(L10N['ui.Handbook.105']![lang])
      expect(page).toContain(L10N['ui.stationGuide.008']![lang])
      expect(page).toContain(lang === 'zh' ? '第一位居民' : 'first resident')
    }
    game.discovered = false
    vi.stubGlobal('location', new URL('https://game.bajibaji.party/'))
    for (const tab of ['guide', 'rules']) {
      const page = handbook(tab, lang === 'zh' ? '古站' : 'ancient station')
      expect(page).toContain(L10N['ui.stationGuide.012']![lang])
      expect(page).toContain(L10N['ui.stationGuide.002']![lang])
      expect(page).not.toMatch(/穹顶墓园|来源总数|Vault Necropolis|population units/i)
    }
  })

  it('先全图后领任务，回讯、星图和任务页可独立进站，不提前发布或完成任务', () => {
    const { state, ctx, tasks, card, mail } = world()
    const last = state.exploredGalaxies.pop()!
    expect(card()).toBe('')
    expect(tasks()).not.toContain('进入空间站')
    state.exploredGalaxies.push(last)
    advanceStationMail(state, ctx)
    const before = structuredClone(state)
    expect(card()).toContain('来源总数 ' + STATION_SOURCE_SIZE)
    expect(card()).toContain('休眠中 ' + STATION_SOURCE_SIZE)
    expect(tasks()).toContain('第一条船')
    expect(tasks()).toContain('进入空间站')
    expect(tasks()).not.toMatch(/data-station-task-|◆ 寻找人类/)
    const reply = mail()
    expect(reply).toContain(L10N['ui.stationMail.002']!.zh)
    expect(reply).toContain('服务中心')
    expect(reply).toContain('进入空间站')
    const dispatchEvent = vi.fn()
    vi.stubGlobal('window', { dispatchEvent })
    StationReplyAction({ state, ctx }).props.onClick()
    expect(dispatchEvent.mock.calls[0]?.[0].type).toBe('whale-open-player-station')
    expect(state).toEqual(before)
    publishFindHumans(state)
    expect(tasks()).toContain('data-station-task-entry')
    expect(tasks()).toContain('data-station-task-map')
    expect(state.importantTasks[TASK_FIND_HUMANS].done).toBe(false)
  })

  it('已发现旧档缺星时保留古站，补扫后恢复全部入口，非开放主机不显示跳转', () => {
    const { state, ctx, card, tasks, mail, handbook } = world()
    const game = state.playerStation = createPlayerStationGame()
    game.discovered = true
    publishFindHumans(state)
    advanceStationMail(state, ctx)
    const last = state.exploredGalaxies.pop()!
    state.exploredGalaxies.push('unknown-galaxy', state.exploredGalaxies[0])
    for (const render of [card, tasks, mail]) {
      expect(render()).toContain('还有 1 个星系未探明')
      expect(render()).not.toContain('进入空间站')
    }
    state.exploredGalaxies.push(last)
    for (const render of [card, tasks, mail]) expect(render()).toContain('进入空间站')
    vi.stubGlobal('location', new URL('https://game.bajibaji.party/?station-preview=1'))
    for (const render of [card, tasks, mail, () => handbook('guide', '古代休眠站')]) {
      expect(render()).toContain('当前入口未开放')
      expect(render()).not.toContain('进入空间站')
    }
  })

  it('任务卡保留半图备料，古站读数不重复扣保护人口，指引跟随建站阶段', () => {
    const { state, tasks, card } = world()
    publishFindHumans(state)
    const last = state.exploredGalaxies.pop()!
    expect(tasks()).toContain('建站材料')
    expect(tasks()).not.toMatch(/完成方法未知|进入空间站/)
    state.exploredGalaxies.push(last)
    const game = state.playerStation = createPlayerStationGame()
    game.active = game.discovered = true
    expect(card()).toContain('批准主体施工')
    game.station.bodyApproved = true
    expect(card()).toContain('施工进度')
    game.station.built = true
    game.population.people[0].status = 'protected'
    expect(card()).toContain('休眠中 ' + (STATION_SOURCE_SIZE - 1))
    expect(card()).toContain('待接收 1')
    expect(card()).toContain('保护中 1')
    expect(tasks()).toContain('人口 → 接收居民')
    game.population.people[0].status = 'resident'
    state.importantTasks[TASK_FIND_HUMANS].done = true
    expect(tasks()).toContain('第一位居民已安置')
    expect(tasks()).toContain('data-station-task-entry')
  })

  it.each(['zh', 'en'] as const)('空间站经营操作可以按关键词在手册中检索 · %s', lang => {
    language = lang
    const { handbook } = world()
    const queries = lang === 'zh'
      ? [
        ['人口页', 'ui.stationGuide.015'],
        ['第二条研究线', 'ui.stationGuide.027'],
        ['重复建设', 'ui.stationGuide.032'],
        ['批量推进', 'ui.stationGuide.043'],
      ] as const
      : [
        ['Population panel', 'ui.stationGuide.015'],
        ['Second research line', 'ui.stationGuide.027'],
        ['Duplicate buildings', 'ui.stationGuide.032'],
        ['advances them in batches', 'ui.stationGuide.043'],
      ] as const
    for (const [query, id] of queries) expect(handbook('rules', query)).toContain(L10N[id]![lang])
  })
})
