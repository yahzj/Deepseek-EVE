import type { StationCrew } from '../../../../../../../packages/core/src/playerStation/crew'
import { L10N } from '../../../../../../../packages/data/src/l10n/table'

type StationText = (id: string, params: { p1: string }) => string
const numbered = 'ui.stationCrewBook.588'

// 历史纪事只记录名称，按中英文默认格式整串核对，保留其他队名。
export function crewLabel(text: StationText, name: string, serial = /[1-9]\d*/.exec(name)?.[0]): string {
  if (!serial) return name
  const { zh, en } = L10N[numbered]!
  if (name !== zh.replace('{p1}', serial) && name !== en.replace('{p1}', serial)) return name
  return text(numbered, { p1: serial })
}

export function crewForDisplay(text: StationText, crew?: StationCrew) {
  // 重组会更换队伍 id，但沿用初建时的队名。
  const origins = new Map<string, string>()
  for (const entry of crew?.retraining?.history ?? []) {
    origins.set(entry.successor, origins.get(entry.id) ?? entry.id)
  }
  return <T extends { id: string; name: string }>(team: T): T => {
    const serial = /^crew-([1-9]\d*)$/.exec(origins.get(team.id) ?? team.id)?.[1]
    if (!serial) return team
    const name = crewLabel(text, team.name, serial)
    return name === team.name ? team : { ...team, name }
  }
}

export function crewNameMap(text: StationText, crew: StationCrew) {
  const display = crewForDisplay(text, crew)
  return new Map(crew.teams.map(team => [team.id, display(team).name]))
}
