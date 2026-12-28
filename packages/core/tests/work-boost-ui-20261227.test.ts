import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { describe, expect, it, vi } from 'vitest'
import { buildSimContext, L10N } from '@whale/data'
import { addWare, countWare } from '../src/inventory'
import { createInitialState } from '../src/state'
import * as model from '../src/workBoostModel'
import { workBoostCommand, workBoostView } from '../src/workBoostRuntime'
import { ROOT, gameSaveMethods } from './helpers/save-shell'

type Element = {
  type: string
  props: { disabled?: boolean; onClick(): void; onChange(event: { target: { value: string } }): void }
  text: string
}

// 按现有桌面模块测试方式载入面板和真实命令方法，替换渲染、通知及落盘。
function lab() {
  const ctx = { ...buildSimContext(), stationPreview: true }
  const state = createInitialState({ seed: 39, nowWallMs: 0 })
  const persist = vi.fn(), notify = vi.fn(), onToast = vi.fn()
  const engine = Object.assign(gameSaveMethods(['workBoostNow'], { workBoostCommand }), { ctx, state, notify, persist })
  const elements: Element[] = []
  const fields: string[] = []
  let cursor = 0
  const tr = (id: string, args?: Record<string, unknown>) =>
    L10N[id]!.zh.replace(/\{(p\d+)\}/g, (_, key) => String(args?.[key]))
  const mocks: Record<string, unknown> = {
    '@whale/core': { ...model, workBoostView },
    '../../i18n/locale': { tr, cmdText: (result: { errorId: string }) => tr(result.errorId) },
    '../../i18n/fmt': { fmtDuration: (ms: number) => String(ms) },
    react: { useState(initial: string) {
      const i = cursor++
      return [fields[i] ??= initial, (value: string) => { fields[i] = value }]
    } },
  }
  const file = resolve(ROOT, 'apps/desktop/src/renderer/src/features/industry/WorkBoostPanel.tsx')
  const js = ts.transpileModule(readFileSync(file, 'utf8'), { compilerOptions: {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React,
  } }).outputText
  const scope = {
    exports: {} as { WorkBoostPanel(props: object): string | null },
    require: (id: string) => mocks[id],
    React: { createElement(type: string, props: Element['props'], ...children: unknown[]) {
      const text = children.flat().filter(child => typeof child === 'string' || typeof child === 'number').join('')
      elements.push({ type, props, text })
      return text
    } },
  }
  runInNewContext(js, scope)
  const render = () => {
    elements.length = cursor = 0
    return scope.exports.WorkBoostPanel({ engine, onToast })
  }
  const button = (id: string) => elements.find(e => e.type === 'button' && e.text === tr(id))!.props
  const change = (type: string, index: number, value: string) =>
    elements.filter(e => e.type === type)[index].props.onChange({ target: { value } })
  return { ctx, state, elements, persist, notify, onToast, render, button, change, tr }
}

describe('实验室作业药面板', () => {
  it('遵守本机开关，五种药名和倍率随选择更新。失败不写盘', () => {
    const { ctx, state, render, button, change, elements, persist, notify, onToast, tr } = lab()
    ctx.stationPreview = false
    expect(render()).toBeNull()
    ctx.stationPreview = true
    expect(render()).toContain(tr('ui.workBoost.026'))
    expect(elements.filter(e => e.type === 'option')).toHaveLength(5)
    for (const key of model.WORK_BOOST_KEYS) {
      change('select', 0, key)
      const info = model.WORK_BOOSTS[key]
      expect(render()).toContain(tr(info.effectId) + ' ×' + info.rate.toFixed(2))
      expect(render()).toContain(ctx.items.get(info.itemId)!.description)
      expect(button('ui.workBoost.029').disabled).toBe(true)
    }
    const id = model.WORK_BOOSTS.industry.itemId
    addWare(state, id, 1)
    render()
    const click = button('ui.workBoost.029').onClick
    click()
    click()
    expect(onToast).toHaveBeenLastCalledWith(tr('ui.workBoost.019'), true)
    expect(notify).toHaveBeenCalledOnce()
    expect(persist).toHaveBeenCalledOnce()
    expect(state.workBoost?.active).toEqual({ key: 'industry', remainingMs: model.WORK_BOOST_MS })
    expect(countWare(state, id)).toBe(0)
  })
  it('未填和小数不可提交，可设保留量、替换和撤销，授权不扣库存', () => {
    const { state, render, button, change, persist, tr } = lab()
    const id = model.WORK_BOOSTS.mining.itemId
    addWare(state, id, 3)
    render()
    for (const value of ['', '-1', '0.3']) {
      change('input', 1, value)
      expect(render()).toContain(tr('ui.workBoost.018'))
      expect(button('ui.workBoost.033').disabled).toBe(true)
    }
    change('input', 0, '2')
    change('input', 1, '3')
    render()
    expect(button('ui.workBoost.033').disabled).toBe(false)
    button('ui.workBoost.033').onClick()
    expect(render()).toContain(tr('ui.workBoost.019'))
    expect(button('ui.workBoost.029').disabled).toBe(true)
    expect(state.workBoost?.renewal).toEqual({ key: 'mining', left: 2, reserve: 3 })
    change('select', 0, 'guard')
    render()
    button('ui.workBoost.037').onClick()
    expect(state.workBoost?.renewal?.key).toBe('guard')
    render()
    button('ui.workBoost.034').onClick()
    expect(persist).toHaveBeenCalledTimes(3)
    expect(state.workBoost).toBeUndefined()
    expect(countWare(state, id)).toBe(3)
  })
})
