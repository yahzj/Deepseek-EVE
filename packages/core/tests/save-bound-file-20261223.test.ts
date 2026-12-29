import { describe, expect, it, vi } from 'vitest'
import { flush, gate, runSaveModule } from './helpers/save-shell'

const SAVE = 'whale:idle:save', PAUSED = 'whale:idle:file-paused'
const BACKUP = 'whale:idle:backup:save-20261223-100000.json'
const before = '{"savedAtWallMs":100,"progress":1}', later = '{"savedAtWallMs":200,"progress":2}'
const next = '{"savedAtWallMs":300,"progress":3}'

interface Bridge {
  load(): Promise<string | null>
  save(text: string): Promise<boolean>
  saveFile: {
    status(): Promise<{ connected: boolean }>
    reconnect(): Promise<{ ok: boolean; token: number; text: string }>
    resume(token: number, expected: string): Promise<{ ok: boolean }>
  }
}

function browser() {
  const entries = new Map([[SAVE, before], [BACKUP, before]])
  const failures = new Set<string>()
  const localStorage = {
    get length() { return entries.size },
    key: (index: number) => [...entries.keys()][index] ?? null,
    getItem: (key: string) => entries.get(key) ?? null,
    removeItem: (key: string) => entries.delete(key),
    setItem(key: string, text: string) {
      if (failures.has(key)) throw Object.assign(new Error('quota'), { name: 'QuotaExceededError' })
      entries.set(key, text)
    },
  }
  let file = before, permitted = true, unavailable = false, blockWrite = false
  let releaseWrite: (() => void) | null = null
  const read = vi.fn(async () => file)
  const createWritable = vi.fn(async () => {
    let staged = ''
    return {
      write: async (text: string) => {
        staged = text
        if (blockWrite) await new Promise<void>(resolve => { releaseWrite = resolve })
      },
      close: async () => { file = staged },
      abort: async () => {},
    }
  })
  const handle = { name: 'synthetic.json', queryPermission: async () => permitted ? 'granted' : 'denied',
    getFile: async () => ({ size: file.length, text: read }), createWritable }
  function request(result: unknown) {
    const req: { result: unknown; onsuccess?: () => void } = { result }
    queueMicrotask(() => req.onsuccess?.())
    return req
  }
  const indexedDB = { open() {
    if (unavailable) throw new Error('blocked')
    return request({ transaction: () => ({ objectStore: () => ({ get: () => request(handle) }) }) })
  } }
  const locale = { '../i18n/locale': { tr: (id: string) => id } }
  function open() {
    const timers = new Map<number, () => void>()
    const window = { localStorage, showSaveFilePicker: async () => handle,
      setTimeout(fn: () => void, ms: number) { timers.set(ms, fn); return ms },
      clearTimeout(id: number) { timers.delete(id) } }
    const guard = runSaveModule<{ subscribeSaveAlert(cb: (id: string) => void): void }>(
      'apps/desktop/src/renderer/src/game/saveGuard.ts', locale)
    const { saveBridge } = runSaveModule<{ saveBridge: Bridge }>('apps/desktop/src/renderer/src/game/storage.ts',
      { ...locale, './saveWriter': { canWriteSave: () => true }, './saveGuard': guard }, { window, indexedDB })
    return { saveBridge, guard, expire: () => { expect(timers.has(4000)).toBe(true); timers.get(4000)!() } }
  }
  return { entries, failures, open, read, createWritable, file: () => file,
    change: (value: string) => { file = value }, revoke: () => { permitted = false },
    blockWrite: (blocked: boolean) => { blockWrite = blocked }, releaseWrite: () => { releaseWrite?.(); releaseWrite = null },
    blockDb: (blocked: boolean) => { unavailable = blocked } }
}

describe('浏览器主档和绑定文件的提交边界', () => {
  it('重置主档写不下时不打开文件写流，保留原档与唯一备份；恢复空间后能继续保存', async () => {
    const b = browser(), { saveBridge } = b.open()
    expect(await saveBridge.load()).toBe(before)
    b.failures.add(SAVE)
    expect(await saveBridge.save(next)).toBe(false)
    expect(b.createWritable).not.toHaveBeenCalled()
    expect(b.file()).toBe(before)
    expect(b.entries.get(SAVE)).toBe(before)
    expect(b.entries.get(BACKUP)).toBe(before)
    expect(await b.open().saveBridge.load()).toBe(before)
    b.failures.clear()
    expect(await saveBridge.save(next)).toBe(true)
    expect(b.file()).toBe(next)
    expect(b.entries.get(SAVE)).toBe(next)
  })

  it.each([false, true])('超时的读取迟到后仍要重连，刷新也不覆盖原文件，暂停标记写入失败=%s', async denied => {
    const b = browser(), { saveBridge, guard, expire } = b.open(), entered = gate(), wait = gate()
    if (denied) b.failures.add(PAUSED)
    b.change(later)
    b.read.mockImplementationOnce(async () => { entered.release(); await wait.promise; return later })
    const load = saveBridge.load()
    await entered.promise
    expire()
    expect(await load).toBe(before)
    const alert = vi.fn()
    guard.subscribeSaveAlert(alert)
    expect(alert).toHaveBeenCalledWith('ui.saveGuard.031')
    wait.release()
    await flush()
    expect((await saveBridge.saveFile.status()).connected).toBe(false)
    expect(await saveBridge.save(next)).toBe(true)
    const reopened = b.open().saveBridge
    expect(await reopened.load()).toBe(next)
    expect(await reopened.save(next)).toBe(true)
    expect(b.file()).toBe(later)
    expect(b.createWritable).not.toHaveBeenCalled()
    const file = await reopened.saveFile.reconnect()
    expect(file.text).toBe(later)
    expect((await reopened.saveFile.status()).connected).toBe(false)
  })

  it('同一文件在另一浏览器占用时，读取超时不会永久堵住云档写入', async () => {
    const b = browser(), { saveBridge, expire } = b.open()
    b.read.mockImplementationOnce(async () => await new Promise<string>(() => {}))
    const load = saveBridge.load()
    await flush()
    expire()
    expect(await load).toBe(before)
    await expect(saveBridge.save(next)).resolves.toBe(true)
    expect(b.entries.get(SAVE)).toBe(next)
  })

  it('同一文件在另一浏览器占用时，写入超时会释放云档下载并保留浏览器主档', async () => {
    const b = browser(), { saveBridge, guard, expire } = b.open(), alert = vi.fn()
    guard.subscribeSaveAlert(alert)
    expect(await saveBridge.load()).toBe(before)
    b.blockWrite(true)
    const saving = saveBridge.save(next)
    await flush()
    expect(b.createWritable).toHaveBeenCalled()
    expire()
    await expect(saving).resolves.toBe(true)
    expect(b.entries.get(SAVE)).toBe(next)
    expect(b.file()).toBe(before)
    expect(b.entries.get(PAUSED)).toBe('1')
    expect(alert).toHaveBeenCalledWith('ui.saveGuard.032')
    b.releaseWrite()
    await flush()
    expect(b.file()).toBe(before)
  })

  it('另一浏览器先改动同一文件时，写前校验拒绝覆盖并暂停文件写入', async () => {
    const b = browser(), { saveBridge, guard } = b.open(), alert = vi.fn()
    guard.subscribeSaveAlert(alert)
    expect(await saveBridge.load()).toBe(before)
    b.change(later)
    await expect(saveBridge.save(next)).resolves.toBe(true)
    expect(b.entries.get(SAVE)).toBe(next)
    expect(b.file()).toBe(later)
    expect(b.entries.get(PAUSED)).toBe('1')
    expect(alert).toHaveBeenCalledWith('ui.saveGuard.029')
  })

  it('恢复文件句柄失败后先用浏览器，恢复访问时保留两份不同的进度', async () => {
    const b = browser()
    b.change(later)
    b.blockDb(true)
    const first = b.open().saveBridge
    expect(await first.load()).toBe(before)
    expect(await first.save(next)).toBe(true)
    b.blockDb(false)
    const second = b.open().saveBridge
    expect(await second.load()).toBe(next)
    expect(await second.save(next)).toBe(true)
    expect(b.file()).toBe(later)
    expect(b.createWritable).not.toHaveBeenCalled()
  })

  it.each(['权限撤销', '写流失败'])('%s时浏览器仍成功，文件暂停并提醒一次', async mode => {
    const b = browser(), { saveBridge, guard } = b.open(), alert = vi.fn()
    guard.subscribeSaveAlert(alert)
    await saveBridge.load()
    if (mode === '权限撤销') b.revoke()
    else b.createWritable.mockRejectedValueOnce(new Error('disk full'))
    expect(await saveBridge.save(later)).toBe(true)
    expect(await saveBridge.save(next)).toBe(true)
    expect(b.entries.get(SAVE)).toBe(next)
    expect(b.file()).toBe(before)
    expect(b.entries.get(PAUSED)).toBe('1')
    expect(alert.mock.calls).toEqual([['ui.saveGuard.029']])
    expect((await saveBridge.saveFile.status()).connected).toBe(false)
    expect(await b.open().saveBridge.load()).toBe(next)
  })
})
