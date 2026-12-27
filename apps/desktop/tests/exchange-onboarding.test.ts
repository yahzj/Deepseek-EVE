import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { StockProTour, StockWelcome } from '../src/renderer/src/features/exchange/components/StockOnboarding'
import {
  ONBOARDING_KEYS,
  markOnboardingSeen,
  proTourDue,
  readOnboardingSeen,
  tourPlacement,
  welcomeTourDue,
  type ReadStore,
  type WriteStore,
} from '../src/renderer/src/features/exchange/onboarding'

function memoryStore(): ReadStore & WriteStore {
  const data = new Map<string, string>()
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value)
    },
  }
}

describe('股市新手引导状态', () => {
  it('默认未看过，分别记录欢迎引导与专业界面导览', () => {
    const store = memoryStore()
    expect(readOnboardingSeen(store)).toEqual({ welcome: false, pro: false })
    markOnboardingSeen('welcome', store)
    expect(readOnboardingSeen(store)).toEqual({ welcome: true, pro: false })
    markOnboardingSeen('pro', store)
    expect(readOnboardingSeen(store)).toEqual({ welcome: true, pro: true })
    expect(store.getItem(ONBOARDING_KEYS.welcome)).toBe('1')
    expect(store.getItem(ONBOARDING_KEYS.pro)).toBe('1')
  })

  it('存储不可用时不抛错且视为未看过', () => {
    const broken = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('blocked')
      },
    }
    expect(readOnboardingSeen(broken)).toEqual({ welcome: false, pro: false })
    expect(() => markOnboardingSeen('welcome', broken)).not.toThrow()
  })

  it('欢迎引导只在登录、就绪、未看过且当前没有引导时出现', () => {
    const base = { guest: false, ready: true, seen: false, active: false }
    expect(welcomeTourDue(base)).toBe(true)
    expect(welcomeTourDue({ ...base, guest: true })).toBe(false)
    expect(welcomeTourDue({ ...base, ready: false })).toBe(false)
    expect(welcomeTourDue({ ...base, seen: true })).toBe(false)
    expect(welcomeTourDue({ ...base, active: true })).toBe(false)
  })

  it('专业界面导览只在看过欢迎、已上市且切到专业界面时出现一次', () => {
    const base = {
      guest: false,
      ready: true,
      listed: true,
      mode: 'pro' as const,
      seenWelcome: true,
      idle: true,
      seen: false,
    }
    expect(proTourDue(base)).toBe(true)
    expect(proTourDue({ ...base, guest: true })).toBe(false)
    expect(proTourDue({ ...base, ready: false })).toBe(false)
    expect(proTourDue({ ...base, listed: false })).toBe(false)
    expect(proTourDue({ ...base, mode: 'simple' })).toBe(false)
    expect(proTourDue({ ...base, seenWelcome: false })).toBe(false)
    expect(proTourDue({ ...base, idle: false })).toBe(false)
    expect(proTourDue({ ...base, seen: true })).toBe(false)
  })
})

describe('专业界面导览气泡定位', () => {
  const view = { width: 950, height: 555 }
  const bubble = { width: 380, height: 160 }
  const box = (left: number, top: number, width: number, height: number) => ({
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
  })

  it('目标下方有空间时放在下面并高亮目标', () => {
    const result = tourPlacement(box(100, 60, 700, 40), bubble, view)
    expect(result.spot).toEqual({ left: 96, top: 56, width: 708, height: 48 })
    expect(result.bubble).toEqual({ left: 260, top: 116, below: true })
  })

  it('下方放不下就翻到目标上方', () => {
    const result = tourPlacement(box(100, 480, 700, 40), bubble, view)
    expect(result.bubble).toEqual({ left: 260, top: 304, below: false })
  })

  it('上下都放不下就贴底显示', () => {
    const result = tourPlacement(box(100, 120, 700, 30), { width: 380, height: 180 }, { width: 950, height: 300 })
    expect(result.bubble).toEqual({ left: 260, top: 108, below: false })
  })

  it('气泡水平方向贴着屏幕边缘时收回视口内', () => {
    expect(tourPlacement(box(0, 40, 40, 30), bubble, view).bubble.left).toBe(12)
    expect(tourPlacement(box(910, 40, 40, 30), bubble, view).bubble.left).toBe(558)
  })

  it('高亮框不会越出视口左上角', () => {
    const result = tourPlacement(box(-10, -5, 110, 25), bubble, view)
    expect(result.spot).toEqual({ left: 0, top: 0, width: 118, height: 33 })
  })

  it('找不到高亮目标时居中显示气泡，不画高亮框', () => {
    const result = tourPlacement(null, { width: 420, height: 200 }, view)
    expect(result.spot).toBeNull()
    expect(result.bubble).toEqual({ left: 265, top: 177.5, below: true })
  })
})

describe('股市新手引导界面', () => {
  const noop = (): void => {}

  it('欢迎引导第一步显示标题、步数和新手文案', () => {
    const html = renderToStaticMarkup(
      createElement(StockWelcome, {
        hasStock: false,
        onClose: noop,
        onDeposit: noop,
        onBuyStock: noop,
        onArena: noop,
      }),
    )
    expect(html).toContain('role="dialog"')
    expect(html).toContain('这里是玩家和玩家抢股票')
    expect(html).toContain('全服玩家共用同一个交易所')
    expect(html).toContain('1 / 5')
    expect(html).toContain('跳过')
    expect(html).toContain('下一步')
    expect(html).not.toContain('ui.stockWelcome.')
  })

  it('专业界面导览首步渲染高亮气泡与步骤内容', () => {
    const html = renderToStaticMarkup(createElement(StockProTour, { onDone: noop, onGoSpot: noop }))
    expect(html).toContain('专业界面导览')
    expect(html).toContain('顶上这两个按钮，来回切')
    expect(html).toContain('ex-ob-bubble')
    expect(html).not.toContain('ui.stockWelcome.')
  })
})
