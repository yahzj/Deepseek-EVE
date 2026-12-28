import { describe, expect, it, vi } from 'vitest'
import { runSaveModule } from './helpers/save-shell'

interface FileApi {
  saveFileStatus(): Promise<{ supported: boolean; bound: boolean }>
  readFromBoundFile(): Promise<string | null>
  writeToBoundFile(text: string): Promise<boolean | null>
  bindSaveFile(text: string): Promise<{ ok: boolean; error?: string }>
}
interface BridgeApi { saveBridge: { save(text: string): Promise<boolean> } }

function storage() {
  const entries = new Map<string, string>()
  return { entries, api: {
    get length() { return entries.size }, key: (i: number) => [...entries.keys()][i] ?? null,
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, text: string) => { entries.set(key, text) },
    removeItem: (key: string) => { entries.delete(key) },
  } }
}

describe('浏览器保存能力独立降级', () => {
  it('没有文件选择器时不打开句柄数据库，仍可保存浏览器主档', async () => {
    const { entries, api: localStorage } = storage()
    const open = vi.fn(() => { throw new Error('句柄数据库不可用') })
    const globals = { window: { localStorage, setTimeout, clearTimeout }, indexedDB: { open } }
    const mocks = { '../i18n/locale': { tr: (id: string) => id } }
    const files = runSaveModule<FileApi>('apps/desktop/src/renderer/src/game/saveFileHandle.ts', mocks, globals)
    expect(await files.saveFileStatus()).toMatchObject({ supported: false, bound: false })
    expect(await files.readFromBoundFile()).toBeNull()
    expect(await files.writeToBoundFile('NEXT')).toBeNull()
    expect(await files.bindSaveFile('NEXT')).toMatchObject({ ok: false, error: 'ui.saveGuard.020' })
    const { saveBridge } = runSaveModule<BridgeApi>('apps/desktop/src/renderer/src/game/storage.ts', {
      ...mocks, './saveFileHandle': files, './saveWriter': { canWriteSave: () => true },
      './saveGuard': { noteSaveWriteFailed: vi.fn(), noteSaveFileWriteFailed: vi.fn() },
    }, globals)
    expect(await saveBridge.save('{"progress":123}')).toBe(true)
    expect(entries.get('whale:idle:save')).toBe('{"progress":123}')
    expect(open).not.toHaveBeenCalled()
  })

  it.each([false, true])('文件写入失败，浏览器写入失败=%s 时不混淆提示', async browserFails => {
    const { entries, api: localStorage } = storage()
    entries.set('whale:idle:save', 'OLD')
    if (browserFails) vi.spyOn(localStorage, 'setItem').mockImplementation(() => { throw new Error('quota') })
    const fileFailed = vi.fn(), saveFailed = vi.fn()
    const { saveBridge } = runSaveModule<BridgeApi>('apps/desktop/src/renderer/src/game/storage.ts', {
      '../i18n/locale': { tr: (id: string) => id }, './saveWriter': { canWriteSave: () => true },
      './saveGuard': { noteSaveFileWriteFailed: fileFailed, noteSaveWriteFailed: saveFailed },
      './saveFileHandle': { saveFileWriteToken: () => 0, writeToBoundFile: async () => false },
    }, { window: { localStorage } })
    expect(await saveBridge.save('{"progress":123}')).toBe(!browserFails)
    expect(entries.get('whale:idle:save')).toBe(browserFails ? 'OLD' : '{"progress":123}')
    expect(saveFailed).not.toHaveBeenCalled()
    expect(fileFailed).toHaveBeenCalledTimes(browserFails ? 0 : 1)
  })

  it('本地文件失败提示和全部保存失败提示分别去重', () => {
    const api = runSaveModule<{
      subscribeSaveAlert(listener: (message: string) => void): () => void
      noteSaveFileWriteFailed(): void
      noteSaveWriteFailed(): void
    }>('apps/desktop/src/renderer/src/game/saveGuard.ts', { '../i18n/locale': { tr: (id: string) => id } })
    const alert = vi.fn()
    api.subscribeSaveAlert(alert)
    api.noteSaveFileWriteFailed()
    api.noteSaveFileWriteFailed()
    api.noteSaveWriteFailed()
    api.noteSaveWriteFailed()
    expect(alert.mock.calls).toEqual([['ui.saveGuard.029'], ['ui.saveGuard.009']])
  })
})
