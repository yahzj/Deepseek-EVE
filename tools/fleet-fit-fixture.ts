import { addShipToFleet, COMMAND_SKILLS, exportFleetFitFile, loadSaveFile, serializeSaveFile } from '@whale/core'
import { buildSimContext } from '@whale/data'
import { blackMarketTestSave } from './black-market-test-fixture'

export function makeFleetFitFixture() {
  const state = loadSaveFile(blackMarketTestSave()).state
  state.fleet = {}
  const ids = Array.from({ length: 2 }, () => addShipToFleet(state, 'sh-shrike'))
  state.shipId = ids[0]!
  state.onboarding.step = 99
  state.preparationSquads = { combat: ids }
  state.moduleBay = { 'mod-turret-civ': 1, 'plug-shield-plate': 2 }
  state.fleet[ids[0]!]!.fitted.high = ['mod-turret-civ']
  state.fleet[ids[0]!]!.plugs = ['plug-shield-plate']
  for (const skill of COMMAND_SKILLS) state.skills.trained[skill.id] = 5
  const ctx = buildSimContext()
  const current = exportFleetFitFile(state, ctx)
  if (!current.ok) throw new Error('合成装配无法导出')
  const desired = structuredClone(current.file)
  desired.ships[0]!.plugs.push('plug-shield-plate')
  desired.ships[1]!.plugs.push('plug-shield-plate')
  desired.ships[1]!.fitted.high = ['mod-turret-civ']
  const short = structuredClone(desired)
  short.ships[0]!.fitted.high.push('mod-turret-civ')
  return { save: serializeSaveFile(state), ids, current: current.file, desired, short }
}
