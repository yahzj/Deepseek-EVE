const STATION_ORIGINAL = /^save-station-(?:v1|crew|operations|frontier|siege|handover|workshop|science|recovery)-(\d{1,16})(?:-\d+)?\.json$/

function originalKind(station: {
  version?: number
  workshopVersion?: number
  scienceVersion?: number
  recoveryVersion?: number
  active?: boolean
  campaign?: { verification?: unknown }
  siege?: unknown
  frontier?: unknown
  crew?: { version?: number; careerVersion?: number; teams?: unknown[] }
  development?: { version?: number; costVersion?: number }
} | undefined) {
  if (station?.version === 1) return 'v1'
  if (station?.version !== 2) return
  if (station.crew?.version === 1 && station.crew.careerVersion === undefined &&
      Array.isArray(station.crew.teams) && station.crew.teams.length) return 'crew'
  if (station.development?.version === 1 && station.development.costVersion === undefined) return 'operations'
  if (station.development?.costVersion === 2 && station.frontier === undefined) return 'frontier'
  if (station.frontier!==undefined && station.siege===undefined) return 'siege'
  if (station.siege!==undefined && station.campaign?.verification===undefined) return 'handover'
  if (station.campaign?.verification !== undefined && station.workshopVersion === undefined) return 'workshop'
  if (station.active && station.workshopVersion === 1 && station.scienceVersion === undefined) return 'science'
  if (station.active && station.scienceVersion === 1 && station.recoveryVersion === undefined) return 'recovery'
}

export function stationBackupStamp(text: string | null): number | undefined {
  if (!text || !text.includes('playerStation') && !text.includes('\\u')) return undefined
  try {
    const file = JSON.parse(text.replace(/^\uFEFF/, ''))
    const station = file?.state?.playerStation
    if (!originalKind(station)) return undefined
    return Number.isSafeInteger(file.savedAtWallMs) && file.savedAtWallMs > 0 ? file.savedAtWallMs : 0
  } catch { return undefined }
}

export function stationBackupName(stamp: number, index: number, text?: string): string {
  const type = text ? originalKind(JSON.parse(text.replace(/^\uFEFF/, '')).state.playerStation) ?? 'v1' : 'v1'
  return `save-station-${type}-${stamp}${index ? '-' + index : ''}.json`
}
export function stationBackupTime(name: string): number | undefined {
  const match = STATION_ORIGINAL.exec(name)
  return match ? Number(match[1]) : undefined
}
