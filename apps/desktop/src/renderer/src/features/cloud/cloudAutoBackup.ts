import { useEffect, useState } from 'react'
import { CloudApiError, createCloudApi } from './api'
import { CLOUD_SESSION_CHANGE_EVENT, readCloudPreferences } from './preferences'

export const CLOUD_AUTO_BACKUP_CHANGE_EVENT = 'whale-cloud-auto-backup-change'
export const CLOUD_AUTO_BACKUP_STATE_EVENT = 'whale-cloud-auto-backup-state'
export const AUTO_BACKUP_INTERVALS = [
  { ms: 5 * 60_000, labelId: 'ui.cloud.144' },
  { ms: 15 * 60_000, labelId: 'ui.cloud.145' },
  { ms: 30 * 60_000, labelId: 'ui.cloud.146' },
  { ms: 60 * 60_000, labelId: 'ui.cloud.147' },
] as const
export const DEFAULT_AUTO_BACKUP_INTERVAL_MS = AUTO_BACKUP_INTERVALS[1].ms

export interface CloudAutoBackupSettings {
  enabled: boolean
  intervalMs: number
}

export type CloudAutoBackupStatus =
  | 'idle'
  | 'ready'
  | 'success'
  | 'manual'
  | 'conflict'
  | 'login'
  | 'paused'
  | 'error'

export interface CloudAutoBackupState {
  baselineVersion?: number
  lastSuccessAt?: number
  lastSuccessVersion?: number
  status: CloudAutoBackupStatus
  updatedAt: number
}

// Keep this feature boundary independent from the desktop game module. The
// controller only needs these three engine operations, and importing the full
// engine type makes the core test project type-check the renderer graph.
interface CloudAutoBackupEngine {
  subscribe(listener: () => void): () => void
  saveWriteState(): string
  exportCloudSave(): Promise<{ ok: boolean; text?: string }>
}

interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

interface EventTargetLike {
  addEventListener?: (name: string, listener: () => void) => void
  removeEventListener?: (name: string, listener: () => void) => void
}

const SETTINGS_KEY = 'whale.cloud.auto-backup.settings'
const STATE_PREFIX = 'whale.cloud.auto-backup.state:'
let operationLocked = false

function storage(): StorageLike | null {
  try { return (globalThis as { localStorage?: StorageLike }).localStorage ?? null } catch { return null }
}

function eventTarget(): EventTargetLike {
  return globalThis as typeof globalThis & EventTargetLike
}

function notify(name: string): void {
  try {
    const events = globalThis as typeof globalThis & { dispatchEvent?: (event: Event) => boolean }
    events.dispatchEvent?.(new Event(name))
  } catch { /* storage can be unavailable in private contexts */ }
}

function normalizeInterval(value: unknown): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : DEFAULT_AUTO_BACKUP_INTERVAL_MS
  return AUTO_BACKUP_INTERVALS.some(option => option.ms === n) ? n : DEFAULT_AUTO_BACKUP_INTERVAL_MS
}

export function readCloudAutoBackupSettings(store: StorageLike | null = storage()): CloudAutoBackupSettings {
  if (!store) return { enabled: false, intervalMs: DEFAULT_AUTO_BACKUP_INTERVAL_MS }
  try {
    const raw = store.getItem(SETTINGS_KEY)
    if (!raw) return { enabled: false, intervalMs: DEFAULT_AUTO_BACKUP_INTERVAL_MS }
    const value = JSON.parse(raw) as Partial<CloudAutoBackupSettings>
    return { enabled: value.enabled === true, intervalMs: normalizeInterval(value.intervalMs) }
  } catch {
    return { enabled: false, intervalMs: DEFAULT_AUTO_BACKUP_INTERVAL_MS }
  }
}

export function writeCloudAutoBackupSettings(next: CloudAutoBackupSettings, store: StorageLike | null = storage()): void {
  const value = { enabled: next.enabled === true, intervalMs: normalizeInterval(next.intervalMs) }
  try { store?.setItem(SETTINGS_KEY, JSON.stringify(value)) } catch { /* keep the in-memory game usable */ }
  notify(CLOUD_AUTO_BACKUP_CHANGE_EVENT)
}

function stateKey(server: string, playerId: number): string {
  return `${STATE_PREFIX}${encodeURIComponent(server)}:${playerId}`
}

export function readCloudAutoBackupState(server: string, playerId: number, store: StorageLike | null = storage()): CloudAutoBackupState {
  const fallback: CloudAutoBackupState = { status: 'idle', updatedAt: 0 }
  if (!store || !server || !Number.isSafeInteger(playerId)) return fallback
  try {
    const raw = store.getItem(stateKey(server, playerId))
    if (!raw) return fallback
    const value = JSON.parse(raw) as Partial<CloudAutoBackupState>
    const statuses: CloudAutoBackupStatus[] = ['idle', 'ready', 'success', 'manual', 'conflict', 'login', 'paused', 'error']
    return {
      baselineVersion: typeof value.baselineVersion === 'number' && Number.isSafeInteger(value.baselineVersion) && value.baselineVersion >= 0 ? value.baselineVersion : undefined,
      lastSuccessAt: typeof value.lastSuccessAt === 'number' && Number.isFinite(value.lastSuccessAt) ? value.lastSuccessAt : undefined,
      lastSuccessVersion: typeof value.lastSuccessVersion === 'number' && Number.isSafeInteger(value.lastSuccessVersion) && value.lastSuccessVersion >= 0 ? value.lastSuccessVersion : undefined,
      status: statuses.includes(value.status as CloudAutoBackupStatus) ? value.status as CloudAutoBackupStatus : 'idle',
      updatedAt: typeof value.updatedAt === 'number' && Number.isFinite(value.updatedAt) ? value.updatedAt : 0,
    }
  } catch {
    return fallback
  }
}

function writeState(server: string, playerId: number, patch: Partial<CloudAutoBackupState>, store: StorageLike | null = storage()): CloudAutoBackupState {
  const current = readCloudAutoBackupState(server, playerId, store)
  const next: CloudAutoBackupState = { ...current, ...patch, updatedAt: Date.now() }
  try { store?.setItem(stateKey(server, playerId), JSON.stringify(next)) } catch { /* status is best effort */ }
  notify(CLOUD_AUTO_BACKUP_STATE_EVENT)
  return next
}

export function recordCloudAutoBackupBaseline(server: string, playerId: number, version: number, store: StorageLike | null = storage()): void {
  if (!Number.isSafeInteger(version) || version < 0) return
  writeState(server, playerId, { baselineVersion: version, status: 'ready' }, store)
}

export function tryAcquireCloudSaveOperation(): boolean {
  if (operationLocked) return false
  operationLocked = true
  return true
}

export function releaseCloudSaveOperation(): void {
  operationLocked = false
}

export function cloudAutoBackupGate(latestVersion: number, baselineVersion: number | undefined): 'manual' | 'conflict' | null {
  if (latestVersion > 0 && (baselineVersion === undefined || latestVersion !== baselineVersion)) {
    return baselineVersion === undefined ? 'manual' : 'conflict'
  }
  if (latestVersion === 0 && baselineVersion !== undefined && baselineVersion !== 0) return 'conflict'
  return null
}

export function useCloudAutoBackupSettings(): CloudAutoBackupSettings {
  const [settings, setSettings] = useState(readCloudAutoBackupSettings)
  useEffect(() => {
    const refresh = () => setSettings(readCloudAutoBackupSettings())
    const events = eventTarget()
    events.addEventListener?.(CLOUD_AUTO_BACKUP_CHANGE_EVENT, refresh)
    events.addEventListener?.('storage', refresh)
    return () => {
      events.removeEventListener?.(CLOUD_AUTO_BACKUP_CHANGE_EVENT, refresh)
      events.removeEventListener?.('storage', refresh)
    }
  }, [])
  return settings
}

export function useCloudAutoBackupState(server: string, playerId: number | undefined): CloudAutoBackupState {
  const read = () => playerId === undefined ? { status: 'idle' as const, updatedAt: 0 } : readCloudAutoBackupState(server, playerId)
  const [state, setState] = useState(read)
  useEffect(() => {
    const refresh = () => setState(read())
    refresh()
    const events = eventTarget()
    events.addEventListener?.(CLOUD_AUTO_BACKUP_STATE_EVENT, refresh)
    events.addEventListener?.(CLOUD_SESSION_CHANGE_EVENT, refresh)
    return () => {
      events.removeEventListener?.(CLOUD_AUTO_BACKUP_STATE_EVENT, refresh)
      events.removeEventListener?.(CLOUD_SESSION_CHANGE_EVENT, refresh)
    }
  }, [server, playerId])
  return state
}

export class CloudAutoBackupController {
  private timer: ReturnType<typeof setTimeout> | null = null
  private dirty = true
  private generation = 0
  private stopped = false
  private readonly unsubscribeEngine: () => void
  private readonly refresh = () => this.schedule()

  constructor(private readonly engine: CloudAutoBackupEngine) {
    this.unsubscribeEngine = engine.subscribe(() => {
      this.dirty = true
      this.generation += 1
    })
  }

  start(): void {
    this.stopped = false
    const events = eventTarget()
    events.addEventListener?.(CLOUD_AUTO_BACKUP_CHANGE_EVENT, this.refresh)
    events.addEventListener?.(CLOUD_SESSION_CHANGE_EVENT, this.refresh)
    this.schedule()
  }

  stop(): void {
    this.stopped = true
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
    const events = eventTarget()
    events.removeEventListener?.(CLOUD_AUTO_BACKUP_CHANGE_EVENT, this.refresh)
    events.removeEventListener?.(CLOUD_SESSION_CHANGE_EVENT, this.refresh)
    this.unsubscribeEngine()
  }

  private schedule(): void {
    if (this.stopped) return
    if (this.timer !== null) clearTimeout(this.timer)
    const settings = readCloudAutoBackupSettings()
    if (!settings.enabled) return
    this.timer = setTimeout(() => {
      this.timer = null
      void this.run().finally(() => this.schedule())
    }, settings.intervalMs)
  }

  private async run(): Promise<void> {
    const settings = readCloudAutoBackupSettings()
    if (!settings.enabled || !this.dirty || this.engine.saveWriteState() !== 'ok') return
    const preferences = readCloudPreferences()
    const session = preferences.session
    if (!session) return
    const currentState = readCloudAutoBackupState(preferences.server, session.playerId)
    if (currentState.status === 'manual' || currentState.status === 'conflict') return
    if (!tryAcquireCloudSaveOperation()) return
    const startedGeneration = this.generation
    try {
      const api = createCloudApi({ server: preferences.server, token: session.token })
      const latest = await api.saveLatest()
      const baseline = readCloudAutoBackupState(preferences.server, session.playerId).baselineVersion
      const gate = cloudAutoBackupGate(latest.version, baseline)
      if (gate !== null) {
        writeState(preferences.server, session.playerId, { status: gate })
        return
      }
      const snapshot = await this.engine.exportCloudSave()
      if (!snapshot.ok || snapshot.text === undefined || this.engine.saveWriteState() !== 'ok') {
        writeState(preferences.server, session.playerId, { status: 'paused' })
        return
      }
      const uploaded = await api.uploadSave(snapshot.text, latest.version)
      writeState(preferences.server, session.playerId, {
        baselineVersion: uploaded.version,
        lastSuccessAt: Date.now(),
        lastSuccessVersion: uploaded.version,
        status: 'success',
      })
      if (this.generation === startedGeneration) this.dirty = false
    } catch (error) {
      if (error instanceof CloudApiError && error.status === 409) {
        writeState(preferences.server, session.playerId, { status: 'conflict' })
      } else if (error instanceof CloudApiError && error.status === 401) {
        writeState(preferences.server, session.playerId, { status: 'login' })
      } else {
        writeState(preferences.server, session.playerId, { status: 'error' })
      }
    } finally {
      releaseCloudSaveOperation()
    }
  }
}
