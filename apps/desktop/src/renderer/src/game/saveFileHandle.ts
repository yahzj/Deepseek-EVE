import { tr } from '../i18n/locale'
import { createSaveQueue } from '../../../shared/saveQueue'
import { stationBackupStamp } from '../../../shared/stationBackup'
import { preserveWebStation } from './stationBackup'

const DB_NAME = 'whale-idle'
const DB_VERSION = 1
const STORE = 'save-file'
const KEY = 'bound'

export const SAVE_FILE_NAME = '大鲸鱼-深空放置-save.json'

let handle: FileSystemFileHandle | null = null
let restored = false
let restoring: Promise<FileSystemFileHandle | null> | null = null
let writable = false
let paused = false
let generation = 0
const PAUSED_KEY = 'whale:idle:file-paused'
let fileOperations = createSaveQueue()
const pendingOriginals = new WeakMap<FileSystemFileHandle, string>()
const lastObserved = new WeakMap<FileSystemFileHandle, string>()
const activeWriters = new WeakMap<FileSystemFileHandle, { writer: FileSystemWritableFileStream; canceled: boolean }>()

function resetFileOperations(): void {
  fileOperations = createSaveQueue()
}

export function saveFileWriteToken(): number { return generation }
export function boundFilePaused(): boolean { return paused && (handle !== null || restoring !== null) }
export function pauseBoundFile(persist = true, resetQueue = false, cancelInFlight = false): void {
  writable = false
  paused = true
  if (cancelInFlight && handle) {
    const active = activeWriters.get(handle)
    if (active) {
      active.canceled = true
      void active.writer.abort().catch(() => {})
    }
  }
  generation++
  if (resetQueue) resetFileOperations()
  if (!persist) return
  try { window.localStorage.setItem(PAUSED_KEY, '1') }
  catch (err) { console.warn('本次文件写入已暂停，未能记录暂停状态。', err) }
}
function enableFile(): void {
  window.localStorage.removeItem(PAUSED_KEY)
  paused = false
  generation++
  writable = true
}

export function saveFileSupported(): boolean {
  return typeof window !== 'undefined' && typeof window.showSaveFilePicker === 'function'
}


function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let settled = false
    const settle = (fn: () => void): void => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      fn()
    }
    let req: IDBOpenDBRequest
    try {
      req = indexedDB.open(DB_NAME, DB_VERSION)
    } catch (err) {
      reject(err)
      return
    }
    const timer = window.setTimeout(() => settle(() => reject(new Error('indexedDB open timeout'))), 5000)
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE)
    }
    req.onsuccess = () => settle(() => {
      const db = req.result
      db.onversionchange = () => db.close()
      resolve(db)
    })
    req.onerror = () => settle(() => reject(req.error ?? new Error('indexedDB open failed')))
    req.onblocked = () => settle(() => reject(new Error('indexedDB open blocked')))
  })
}

async function idbGet<T>(key: string): Promise<T | null> {
  const db = await openDb()
  return await new Promise<T | null>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly')
    const req = tx.objectStore(STORE).get(key)
    req.onsuccess = () => resolve((req.result as T | undefined) ?? null)
    req.onerror = () => reject(req.error ?? new Error('indexedDB get failed'))
  })
}

async function idbPut(key: string, value: unknown): Promise<void> {
  const db = await openDb()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).put(value, key)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('indexedDB put failed'))
  })
}

async function idbDel(key: string): Promise<void> {
  const db = await openDb()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).delete(key)
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('indexedDB delete failed'))
  })
}


async function loadHandle(): Promise<FileSystemFileHandle | null> {
  if (!saveFileSupported()) return null
  if (restoring) return restoring
  if (restored) return handle
  const token = generation
  restoring = (async () => {
    try {
      const saved = await idbGet<FileSystemFileHandle>(KEY)
      if (token === generation || !restored) handle = saved
    } catch { if (!restored) handle = null }
    restored = true
    restoring = null
    return handle
  })()
  return restoring
}

async function queryPermission(h: FileSystemFileHandle): Promise<boolean> {
  try {
    if (typeof h.queryPermission !== 'function') return false
    return (await h.queryPermission({ mode: 'readwrite' })) === 'granted'
  } catch {
    return false
  }
}

export async function saveFileStatus(): Promise<SaveFileStatus> {
  const supported = saveFileSupported()
  const h = await loadHandle()
  if (!h) return { supported, bound: false, connected: false, name: null }
  return { supported, bound: true, connected: writable && await queryPermission(h), name: h.name ?? null }
}

export async function bindSaveFile(currentSave: string | null): Promise<{ ok: boolean; canceled?: boolean; name?: string; error?: string }> {
  if (!saveFileSupported()) return { ok: false, error: tr('ui.saveGuard.020') }
  try {
    pauseBoundFile()
    const token = generation
    const picked = await window.showSaveFilePicker!({
      suggestedName: SAVE_FILE_NAME,
      types: [{ description: tr('ui.saveGuard.026'), accept: { 'application/json': ['.json'] } }],
    })
    if (token !== generation) return { ok: false, error: tr('ui.saveReconnect.009') }
    handle = picked
    restored = true
    await idbPut(KEY, picked)
    if (typeof picked.requestPermission === 'function') {
      try {
        if (await picked.requestPermission({ mode: 'readwrite' }) !== 'granted') return { ok: false, error: tr('ui.saveGuard.019') }
      } catch {
        return { ok: false, error: tr('ui.saveGuard.019') }
      }
    }
    await fileOperations(async () => {
      if (token !== generation || picked !== handle) throw new Error(tr('ui.saveReconnect.009'))
      await readHandle(picked, token)
      if (token !== generation || picked !== handle) throw new Error(tr('ui.saveReconnect.009'))
      if (currentSave !== null) await writeHandle(picked, currentSave)
      if (token !== generation || picked !== handle) throw new Error(tr('ui.saveReconnect.009'))
      enableFile()
    })
    return { ok: true, name: picked.name ?? null }
  } catch (err) {
    if ((err as { name?: string } | null)?.name === 'AbortError') return { ok: false, canceled: true }
    return { ok: false, error: String(err) }
  }
}

export async function reconnectSaveFile(): Promise<SaveFileReconnectResult> {
  try {
    pauseBoundFile()
    const token = generation
    const h = await loadHandle()
    if (!h) return { ok: false, error: tr('ui.saveGuard.014') }
    if (typeof h.requestPermission === 'function') {
      const state = await h.requestPermission({ mode: 'readwrite' })
      if (state !== 'granted') return { ok: false, error: tr('ui.saveGuard.019') }
    }
    const text = await fileOperations(() => readHandle(h, token))
    if (token !== generation || h !== handle) return { ok: false }
    return { ok: true, name: h.name, text, token }
  } catch (err) {
    return { ok: false, error: String(err) }
  }
}

export async function unbindSaveFile(): Promise<{ ok: boolean; error?: string }> {
  writable = false
  paused = false
  generation++
  resetFileOperations()
  handle = null
  restored = true
  try {
    await idbDel(KEY)
    window.localStorage.removeItem(PAUSED_KEY)
    return { ok: true }
  } catch (err) {
    return { ok: false, error: String(err) }
  }
}

export async function writeToBoundFile(text: string, token = generation): Promise<boolean | null> {
  const h = handle
  if (!h || !writable || token !== generation) return null
  const permitted = await queryPermission(h)
  if (token !== generation || h !== handle) return null
  if (!permitted) { pauseBoundFile(); return false }
  return fileOperations(async () => {
    if (!writable || token !== generation || h !== handle) return null
    try { await writeHandle(h, text); return true } catch {
      if (token === generation && h === handle) pauseBoundFile()
      return false
    }
  })
}

async function writeHandle(h: FileSystemFileHandle, text: string, token = generation): Promise<void> {
  const expected = lastObserved.get(h)
  if (expected !== undefined) {
    const current = await readHandle(h, token)
    if (current !== expected) throw new Error(tr('ui.saveReconnect.009'))
  }
  const original = pendingOriginals.get(h)
  if (original && preserveWebStation(original) === false) throw new Error(tr('ui.storage.002'))
  const w = await h.createWritable()
  const active = { writer: w, canceled: false }
  activeWriters.set(h, active)
  if (token !== generation || h !== handle) {
    await w.abort().catch(() => {})
    if (activeWriters.get(h) === active) activeWriters.delete(h)
    throw new Error(tr('ui.saveReconnect.009'))
  }
  try {
    await w.write(text)
    if (h !== handle || active.canceled) {
      await w.abort().catch(() => {})
      throw new Error(tr('ui.saveReconnect.009'))
    }
    await w.close()
    if (h !== handle || active.canceled) throw new Error(tr('ui.saveReconnect.009'))
    lastObserved.set(h, text)
    rememberOriginal(h, text)
  } catch (err) {
    await w.abort().catch(() => {})
    throw err
  } finally {
    if (activeWriters.get(h) === active) activeWriters.delete(h)
  }
}
function rememberOriginal(h: FileSystemFileHandle, text: string) {
  if (stationBackupStamp(text) === undefined) pendingOriginals.delete(h)
  else pendingOriginals.set(h, text)
}
async function readHandle(h: FileSystemFileHandle, token = generation): Promise<string> {
  const file = await h.getFile()
  if (token !== generation || h !== handle) throw new Error(tr('ui.saveReconnect.009'))
  if (file.size > 10 * 1024 * 1024) throw new Error(tr('ui.storage.006'))
  const raw = typeof file.arrayBuffer === 'function'
    ? new TextDecoder('utf-8', { ignoreBOM: true }).decode(await file.arrayBuffer()) : await file.text()
  if (token !== generation || h !== handle) throw new Error(tr('ui.saveReconnect.009'))
  rememberOriginal(h, raw)
  const text = raw.replace(/^\uFEFF/, '')
  lastObserved.set(h, text)
  return text
}

export async function checkReconnectFile(token: number, expected: string, replacement?: string): Promise<SaveFileReconnectResult> {
  return fileOperations(async () => {
    if (token !== generation || !handle) return { ok: false }
    const target = handle
    try {
      if (!(await queryPermission(target))) return { ok: false, error: tr('ui.saveGuard.019') }
      const text = await readHandle(target, token)
      if (token !== generation || target !== handle) return { ok: false, error: tr('ui.saveReconnect.009') }
      if (text !== expected) return { ok: false, changed: true, text, token, name: target.name }
      const original = pendingOriginals.get(target)
      if (original && preserveWebStation(original) === false) return { ok: false, error: tr('ui.storage.002') }
      if (replacement !== undefined) {
        await writeHandle(target, replacement, token)
        if (token !== generation || target !== handle) return { ok: false, error: tr('ui.saveReconnect.009') }
        enableFile()
      }
      return { ok: true, text, token, name: target.name }
    } catch (err) { return { ok: false, error: String(err) } }
  })
}
export async function resumeEquivalentFile(token: number, expected: string): Promise<SaveFileReconnectResult> {
  return fileOperations(async () => {
    if (token !== generation || !handle) return { ok: false }
    const target = handle
    try {
      if (!(await queryPermission(target))) return { ok: false, error: tr('ui.saveGuard.019') }
      const text = await readHandle(target, token)
      if (token !== generation || target !== handle) return { ok: false, error: tr('ui.saveReconnect.009') }
      if (text !== expected) return { ok: false, changed: true, text, token, name: target.name }
      const original = pendingOriginals.get(target)
      if (original && preserveWebStation(original) === false) return { ok: false, error: tr('ui.storage.002') }
      enableFile()
      return { ok: true }
    } catch (err) { return { ok: false, error: String(err) } }
  })
}

export async function readFromBoundFile(persistPause = true): Promise<string | null> {
  const token = generation
  const h = await loadHandle()
  if (!h || token !== generation || h !== handle) return null
  if (paused || window.localStorage.getItem(PAUSED_KEY) === '1') {
    paused = true
    return null
  }
  const permitted = await queryPermission(h)
  if (token !== generation || h !== handle) return null
  if (!permitted) { pauseBoundFile(persistPause); return null }
  try {
    const text = await fileOperations(() => readHandle(h, token))
    if (token !== generation || h !== handle) return null
    writable = true
    return text.length > 0 ? pendingOriginals.get(h) ?? text : null
  } catch {
    if (token === generation && h === handle) pauseBoundFile(persistPause)
    return null
  }
}
