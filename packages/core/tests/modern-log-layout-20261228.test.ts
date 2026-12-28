import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const renderer = new URL('../../../apps/desktop/src/renderer/src/', import.meta.url)
const css = readFileSync(new URL('ui/layout-css/styles-modern.css', renderer), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').replace(/\( | \)/g, part => part.trim())
const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({ selector: selector.trim(), body }))
const desktop = '.app-root.is-layout-modern:not(.is-mobile-layout)'
const logOpen = ':has(> .app-log-dock > .app-log-side:not(.is-collapsed))'
const map = '.app-page-content[data-page="map"]:not(.is-win-hidden)'
const task = '.app-page-content[data-page="task"]:not(.is-win-hidden)'
const declarations = (selector: string) => rules.filter(rule => rule.selector === selector).map(rule => rule.body).join(' ')

describe('现代布局右侧事件日志', () => {
  it('仅可见星图和任务中心在桌面日志展开时让位，其他出港子页沿用浮层', () => {
    const inset = rules.filter(rule => rule.body.includes('--app-log-inset:'))
    expect(inset.map(rule => rule.selector)).toEqual([desktop + logOpen + ':has(' + map + ' .app-starmap, ' + task + ')'])
    expect(declarations(desktop + ' > .app-workspace')).toContain('var(--app-log-inset, 0px)')
    expect(declarations('.app-log-dock')).toContain('position: fixed')
    expect(declarations('.app-log-side.is-collapsed')).toContain('flex-basis: 0')
  })

  it('日志与留位共用宽度，超宽屏扣除居中留白', () => {
    const inset = rules.find(rule => rule.body.includes('--app-log-inset:'))?.body
    expect(inset).toContain('--app-log-width: clamp(')
    expect(inset).toContain('max(0px, var(--app-log-width) - max(0px, (100% - var(--app-max-w)) / 2))')
    expect(declarations('.app-log-side')).toContain('flex: 0 0 var(--app-log-width, 320px)')
  })

  it('星系操作按面板限高，手机只滚正文，进站和关闭固定在弹窗底部', () => {
    const mask = '.app-root.is-layout-modern:is(.is-mobile-layout, ' + logOpen + ') ' + map + ' .app-starmap-wrap > .app-comm-mask'
    expect(declarations(mask)).toContain('position: absolute')
    expect(declarations(mask + ' > .app-comm')).toContain('max-height: 100%')
    const phone = '.app-root.is-layout-modern.is-mobile-layout .app-starmap-wrap'
    expect(declarations(phone + ' > .app-comm-mask > .app-comm')).toContain('position: relative')
    expect(declarations(phone + ' .app-comm > :is(.app-comm-title, .app-comm-foot)')).toContain('flex: none')
    expect(declarations('.app-comm-body')).toContain('overflow-y: auto')
    expect(declarations(phone + ' .app-comm .app-galaxy-actions > [data-station-id] > button')).toContain('position: absolute')
  })
})
