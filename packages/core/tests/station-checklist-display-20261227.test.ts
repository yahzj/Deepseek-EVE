import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { buildSimContext } from '../../data/src/context'
import { L10N, l10nEntryText } from '../../data/src/l10n/table'
import { PLAYER_STATION_TEXT_IDS } from '../../data/src/playerStationText'
import { createInitialState } from '../src/state'
import { createPlayerStationGame } from '../src/playerStation/gameSave'
import { PlayerStationGameRuntime } from '../src/playerStation/gameRuntime'
import { RESEARCH_OPTIONS } from '../src/playerStation/research'
import { stationChecklist } from '../../../apps/desktop/src/renderer/src/features/stations/stationFinaleFacts'
import { scienceText } from '../../../apps/desktop/src/renderer/src/features/stations/StationResearchGuide'

function text(key: string, params: Record<string, string | number> = {}) {
  const entry = L10N[PLAYER_STATION_TEXT_IDS[key] ?? key]
  return entry ? l10nEntryText(entry, 'zh').replace(/\{(p\d+)\}/g, (token, k) => String(params[k] ?? token)) : key
}

vi.mock('react', async importOriginal => {
  const react = await importOriginal<typeof import('react')>()
  return { ...react, useLayoutEffect: react.useEffect }
})
vi.mock('../../../apps/desktop/src/renderer/src/i18n/locale', () => ({ tr: text }))
vi.mock('../../../apps/desktop/src/renderer/src/features/stations/StationSections', async importOriginal => ({
  ...await importOriginal<object>(),
  useStationSections: () => ({ tab: 'construction', section: 'development', choices: {}, panel: { current: null } }),
}))

const ctx = buildSimContext()
function station(side = 4) {
  const state = createInitialState({ nowWallMs: 0, seed: 20261227 })
  state.exploredGalaxies = [...ctx.galaxies.keys()]
  const g = state.playerStation = createPlayerStationGame()
  g.active = g.discovered = g.station.built = true
  g.development.expanded = side >= 4
  if (side === 5) g.development.outer = true
  g.station.cells = (['power', 'life-support', 'service', 'research'] as const)
    .map((kind, cellIndex) => ({ kind, cellIndex, enabled: true }))
  return new PlayerStationGameRuntime(state, ctx)
}

describe('交班前核对的研究待办', () => {
  it('#237 主工位暂停火控，副工位暂停改装，显示课题名并保留原定位', () => {
    const runtime = station()
    const research = runtime.g.research
    research.projectId = 'mastery-fire'
    research.archives['station-joint'] = { completed: true, progressMs: 180 * 60000 }
    research.assignment = { cellIndex: 3, personIndex: 0, paused: true }
    research.parallel = { cellIndex: 3, personIndex: 1, projectId: 'station-refit', paused: true }
    const before = structuredClone(research)
    const rows = stationChecklist(runtime, text).problems.filter(row => row.target.tab === 'research')
    expect(rows).toEqual([
      { label: '舰队火控 · 已暂停，人员与进度保留', target: { tab: 'research', cellIndex: 3 } },
      { label: '战损修复技术 · 已暂停', target: { tab: 'research', projectId: 'station-refit', cellIndex: 3 } },
    ])
    expect(research).toEqual(before)
  })

  it('等待前置时显示课题和阻塞原因', () => {
    const runtime = station()
    runtime.g.research.projectId = 'station-battery'
    runtime.g.research.assignment = { cellIndex: 3, personIndex: 0, paused: false }
    expect(stationChecklist(runtime, text).problems.map(row => row.label)).toContain('应急储能 · 尚缺前置条件')
  })

  it('所有可派课题在目录、说明和副工位暂停待办中均能解析中文', () => {
    const runtime = station()
    for (const { id } of RESEARCH_OPTIONS) {
      runtime.g.research.parallel = { cellIndex: 3, personIndex: 1, projectId: id, paused: true }
      const row = stationChecklist(runtime, text).problems.find(row => row.target.projectId === id)
      const name = scienceText(text, id)
      expect(row?.label, id).toBe(`${name} · 已暂停`)
      for (const value of [name, scienceText(text, id, 'result')]) {
        expect(value, id).toMatch(/[\u3400-\u9fff]/)
        expect(value, id).not.toMatch(/ui\.|\{p\d+\}/)
      }
    }
  })
})

describe('扩建升级页', () => {
  it.each([3, 4, 5])('#081 边长为 %i 时选址、面积和下一级一致', async side => {
    const runtime = station(side)
    const props = { engine: { state: runtime.state, ctx } }
    const path = '../../../apps/desktop/src/renderer/src/features/stations/PlayerStationGamePage.tsx'
    const { PlayerStationGamePage } = await import(/* @vite-ignore */ path)
    const html = renderToStaticMarkup(createElement(PlayerStationGamePage as ComponentType<typeof props>, props))
    expect(html).toMatch(new RegExp(`wh-development-site[^>]*>${side}×${side}\\s*地块<select`))
    expect(html).toContain(`当前地块 ${side ** 2}`)
    if (side < 5) {
      expect(html).toContain(`站体扩建 · ${side}×${side} → ${side + 1}×${side + 1}`)
      expect(html).toContain(`可用面积 ${side ** 2} → ${(side + 1) ** 2} 格`)
    } else expect(html).not.toContain('站体扩建 ·')
  })

  it.each([3, 4, 5])('独立站内面板边长为 %i 时网格名称和地块编号一致', async side => {
    const props = { view: station(side).view(), text, onCommand: vi.fn(), onDeliver: vi.fn(), onRecover: vi.fn() }
    const path = '../../../apps/desktop/src/renderer/src/features/stations/PlayerStationPanel.tsx'
    const { PlayerStationPanel } = await import(/* @vite-ignore */ path)
    const html = renderToStaticMarkup(createElement(PlayerStationPanel as ComponentType<typeof props>, props))
    expect(html).toContain(`aria-label="${side}×${side} 地块"`)
    expect(html).toContain(`grid-template-columns:repeat(${side},`)
    const cells = Array.from(html.matchAll(/data-cell="(\d+)"/g), match => Number(match[1]))
    expect(cells.sort((a, b) => a - b)).toEqual(Array.from({ length: side ** 2 }, (_, i) => i))
  })
})
