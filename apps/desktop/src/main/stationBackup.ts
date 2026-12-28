import { promises as fs } from 'node:fs'
import { join } from 'node:path'
import { stationBackupName, stationBackupStamp } from '../shared/stationBackup'
import { atomicSaveWrite } from './atomicSaveWrite'

async function readExisting(path: string) {
  try { return await fs.readFile(path, 'utf8') }
  catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw err
  }
}

export async function preserveStationText(dir: string, text: string) {
  const stamp = stationBackupStamp(text)
  if (stamp === undefined) return
  for (let i = 0; ; i++) {
    const name = stationBackupName(stamp, i, text)
    const path = join(dir, name)
    const existing = await readExisting(path)
    if (existing === text) return name
    if (existing !== null) continue
    try { await atomicSaveWrite(path, text, true) }
    catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') throw err
    }
    if (await readExisting(path) !== text) throw new Error('Station backup verification failed')
    return name
  }
}

export async function readProtectedSave(dir: string, file: string) {
  const text = await readExisting(file)
  if (text !== null && await preserveStationText(dir, text)) return text.replace(/^\uFEFF/, '')
  return text
}
