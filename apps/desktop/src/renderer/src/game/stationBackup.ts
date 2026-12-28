import { stationBackupName, stationBackupStamp, stationBackupTime } from '../../../shared/stationBackup'

const PREFIX = 'whale:idle:station-v1:'

export function stationOriginalKey(name: string): string | null {
  return stationBackupTime(name) === undefined ? null : PREFIX + name
}

// 升级副本不占普通备份的轮换名额，空间不足时不借删除旧档重试。
export function preserveWebStation(text: string | null): string | false | undefined {
  if (text === null) return
  const stamp = stationBackupStamp(text)
  if (stamp === undefined) return
  try {
    const store = window.localStorage
    for (let i = 0; ; i++) {
      const name = stationBackupName(stamp, i, text), key = PREFIX + name
      const existing = store.getItem(key)
      if (existing === text) return name
      if (existing !== null) continue
      store.setItem(key, text)
      return store.getItem(key) === text ? name : false
    }
  } catch { return false }
}

export function webStationOriginals(): SaveBackupInfo[] {
  const store = window.localStorage
  const entries: SaveBackupInfo[] = []
  for (let i = 0; i < store.length; i++) {
    const key = store.key(i)
    if (!key?.startsWith(PREFIX)) continue
    const name = key.slice(PREFIX.length)
    const stamp = stationBackupTime(name)
    if (stamp === undefined) continue
    const text = store.getItem(key)
    if (text !== null) entries.push({ name, wallMs: stamp, savedAtWallMs: stamp, size: new TextEncoder().encode(text).length })
  }
  return entries.sort((a, b) => b.wallMs - a.wallMs)
}
