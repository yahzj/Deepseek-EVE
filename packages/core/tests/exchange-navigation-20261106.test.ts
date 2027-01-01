import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ROOT } from './helpers/save-shell'
import { L10N } from '@whale/data'

describe('股市跨布局导航', () => {
  it('classic 与 modern 共用市场入口，股市作为市场内页签；交易所不可用时隐藏页签', () => {
    const app = readFileSync(resolve(ROOT, 'apps/desktop/src/renderer/src/App.tsx'), 'utf8')
    const market = readFileSync(resolve(ROOT, 'apps/desktop/src/renderer/src/features/market/MarketPage.tsx'), 'utf8')
    expect(app).not.toContain("{ key: 'exchange', label: 'ui.Handbook.424', icon: 'nav-exchange' }")
    expect(L10N['ui.Handbook.424']).toEqual({ zh: '股市', en: 'Stock Exchange' })
    expect(market).toContain("tr('ui.Handbook.424')")
    expect(market).toContain('exchangeOpen && exchangeAvailable')
    expect(app).toContain("const target = p === 'exchange' ? 'market' : p")
    expect(app).toContain('const PLAYER_STATION_NAV_ITEM')
    expect(app).toContain("const stationNavVisible = stationPreviewEnabled() && stationMapComplete(state, engine.ctx)")
  })
})
