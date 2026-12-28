import { describe, expect, it, vi } from 'vitest'
import { createInitialState } from '../src/state'
import { serializeSaveFile, loadSaveFile } from '../src/save'
import { bumpIronmanSeq, enterIronman } from '../src/ironman'
import { gameSaveMethods, gate, flush } from './helpers/save-shell'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

function fixture(save: (text: string) => Promise<boolean> = async () => true) {
  const state = createInitialState({ nowWallMs: 0, seed: 20261202 })
  state.wallet.isk = 1234567
  state.modeChosen = true
  let stored = serializeSaveFile(state)
  const write = vi.fn(async (text: string) => { const ok = await save(text); if (ok) stored = text; return ok })
  const notify = vi.fn(), noteFailure = vi.fn()
  const probe = gameSaveMethods(['resetGame', 'commitLoadedSave', 'createSaveSnapshot', 'persistSnapshot', 'persist', 'saveWriteState'], {
    createInitialState, serializeSaveFile, bumpIronmanSeq, enterIronman, canWriteSave: () => true,
    saveBridge: { save: write, ironmanLedger: async () => ({ ok: true, seq: 12 }) },
    requestPersistentStorage: vi.fn(), noteSaveWriteFailed: noteFailure, tr: (id: string) => id,
  })
  Object.assign(probe, { state, savePaused: false, saveUnavailable: false, loadResolving: false, reconnectResolving: false,
    offlineReport: { previous: true }, notify, winCache: { reset: vi.fn() } })
  const engine = probe as unknown as {
    state: typeof state; savePaused: boolean; saveUnavailable: boolean; loadResolving: boolean; reconnectResolving: boolean
    offlineReport: unknown; resetGame(ironman?: boolean): Promise<boolean>; persist(): Promise<boolean>
  }
  return { engine, write, notify, noteFailure, read: () => stored }
}

describe('重置档案等待保存回执', () => {
  it('新档落盘前保留当前进度，并发保存和重复重置不提交旧快照', async () => {
    const hold = gate(), entered = gate()
    const f = fixture(async () => { entered.release(); await hold.promise; return true })
    const original = f.engine.state, text = f.read()
    const reset = f.engine.resetGame()
    await entered.promise
    expect(f.engine.state).toBe(original)
    expect(f.read()).toBe(text)
    expect(f.notify).not.toHaveBeenCalled()
    expect(await f.engine.persist()).toBe(false)
    expect(await f.engine.resetGame()).toBe(false)
    expect(f.write).toHaveBeenCalledTimes(1)
    hold.release()
    expect(await reset).toBe(true)
    expect(f.engine.state).not.toBe(original)
    expect(f.engine.state.wallet.isk).toBe(0)
    expect(f.engine.state.onboarding.step).toBe(0)
    expect(loadSaveFile(f.read()).state.wallet.isk).toBe(0)
    expect(f.engine.offlineReport).toBeNull()
    expect(f.engine.loadResolving).toBe(false)
    expect(f.engine.reconnectResolving).toBe(false)
  })

  it.each(['false', 'throw'])('保存%s时重置失败，原内存与主档均不变', async mode => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const f = fixture(async () => { if (mode === 'throw') throw new Error('blocked'); return false })
      const original = f.engine.state, text = f.read(), report = f.engine.offlineReport
      expect(await f.engine.resetGame()).toBe(false)
      await flush()
      expect(f.engine.state).toBe(original)
      expect(f.read()).toBe(text)
      expect(f.engine.offlineReport).toBe(report)
      expect(f.engine.loadResolving).toBe(false)
      expect(f.engine.reconnectResolving).toBe(false)
      expect(f.noteFailure).toHaveBeenCalledOnce()
    } finally { error.mockRestore() }
  })

  it.each(['savePaused', 'saveUnavailable', 'loadResolving', 'reconnectResolving'] as const)('%s时不替换当前档也不提交新档', async field => {
    const f = fixture(), original = f.engine.state, text = f.read()
    f.engine[field] = true
    expect(await f.engine.resetGame()).toBe(false)
    expect(f.engine.state).toBe(original)
    expect(f.read()).toBe(text)
    expect(f.write).not.toHaveBeenCalled()
  })

  it('铁人新档沿用本机账本阈值，提交成功后才切入', async () => {
    const f = fixture()
    expect(await f.engine.resetGame(true)).toBe(true)
    const saved = loadSaveFile(f.read()).state
    expect(saved.ironman?.on).toBe(true)
    expect(saved.ironman?.seq).toBeGreaterThan(12)
    expect(f.engine.state.ironman?.seq).toBe(saved.ironman?.seq)
  })
})

describe('重置界面反馈', () => {
  function handler(resetGame: () => Promise<boolean>, confirmed = true, paused = false) {
    const source = ts.createSourceFile('App.tsx', readFileSync(resolve(__dirname, '../../../apps/desktop/src/renderer/src/App.tsx'), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
    const methods = new Map<string, string>()
    const find = (node: ts.Node): void => {
      if (ts.isFunctionDeclaration(node) && node.name && ['handleReset', 'handleSave', 'showSaveResult'].includes(node.name.text)) {
        methods.set(node.name.text, node.getText(source))
      }
      ts.forEachChild(node, find)
    }
    find(source)
    const toast = vi.fn(), confirm = vi.fn(() => confirmed)
    const js = ts.transpileModule([...methods.values(), 'globalThis.reset = handleReset', 'globalThis.save = handleSave'].join('\n'),
      { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText
    const context = { engine: { resetGame, persist: resetGame }, boundFilePaused: () => paused, showToast: toast,
      tr: (id: string) => id, window: { confirm }, reset: undefined, save: undefined }
    runInNewContext(js, context)
    return { invoke: context.reset as unknown as () => Promise<void>, save: context.save as unknown as () => Promise<void>, toast, confirm }
  }

  it('浏览器已保存但文件断连，手动保存和重置的最后一条提示均须说明文件未同步', async () => {
    const h = handler(async () => true, true, true)
    await h.save()
    expect(h.toast).toHaveBeenLastCalledWith('ui.saveGuard.029', true)
    await h.invoke()
    expect(h.toast).toHaveBeenLastCalledWith('ui.saveGuard.030', true)
    expect(h.toast.mock.calls.every(([, warning]) => warning === true)).toBe(true)
  })

  it('重置未返回时不提示成功，返回失败后仅提示失败', async () => {
    const hold = gate()
    const h = handler(async () => { await hold.promise; return false })
    const request = h.invoke()
    await flush()
    expect(h.toast).not.toHaveBeenCalled()
    hold.release()
    await request
    expect(h.toast.mock.calls).toEqual([['ui.App.055', true]])
  })

  it('成功回执后才提示已重置，取消确认不重置', async () => {
    const reset = vi.fn(async () => true)
    const canceled = handler(reset, false)
    await canceled.invoke()
    expect(reset).not.toHaveBeenCalled()
    const accepted = handler(reset)
    await accepted.invoke()
    expect(accepted.toast.mock.calls).toEqual([['ui.App.109', false]])
  })

  it('异常不误报成功', async () => {
    const h = handler(async () => { throw new Error('blocked') })
    await h.invoke()
    expect(h.toast.mock.calls).toEqual([['ui.App.055', true]])
  })
})
