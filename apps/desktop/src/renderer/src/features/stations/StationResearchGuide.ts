import { STATION_REFIT_TEXT_IDS } from '../../../../../../../packages/data/src/l10n/stationRefit'
import { STATION_ADVANCED_RESEARCH } from '../../../../../../../packages/core/src/playerStation/research'
import { SCIENCE_CATALOG } from '../../../../../../../packages/core/src/playerStation/scienceCatalog'

export function scienceText(text: (id: string) => string, projectId: string, field: 'name' | 'result' = 'name') {
  const index = SCIENCE_CATALOG.findIndex(project=>project.id===projectId)
  if(index>=0)return text('ui.stationScience.'+String(index*2+(field==='name'?1:2)).padStart(3,'0'))
  if (projectId === 'station-refit') return text(STATION_REFIT_TEXT_IDS[field])
  return STATION_ADVANCED_RESEARCH.some(p => p.id === projectId)
    ? text(`ui.playerStationGame.science.${field}.${projectId}`) : text(`ui.playerStation.science.${field}.${projectId}`)
}

export function researchDestination(projectId: string) {
  const extra=SCIENCE_CATALOG.find(p=>p.id===projectId)
  if(extra)return ['station-ammo','station-drones','station-mk2','station-twin-yard','station-kit','station-double-berth'].includes(projectId)
    ? 'production' : extra.category==='defense' && projectId!=='station-tutor' ? 'security' : extra.category==='engineering' ? 'construction' : 'research'
  switch (projectId) {
    case 'station-training': case 'station-simulation': return 'crew'
    case 'station-manufacturing': case 'station-equipment': case 'station-supplies': case 'station-refit': return 'production'
    case 'station-habitat': return 'population'
    case 'station-observation': case 'station-routing': case 'station-joint': case 'station-dispatch': return 'security'
    default: return 'construction'
  }
}
