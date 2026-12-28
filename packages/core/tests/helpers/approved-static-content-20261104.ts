/** 现行 faction-plugin-expansion 与 encrypted-container-research 设计批准的精确新增 ID。 */
export const APPROVED_NEW_FACTION_PLUG_IDS = [
  'plug-pirate-damage-management', 'plug-alien-nanobiomass', 'plug-gravekeeper-charge',
  'plug-titan-drone-command', 'plug-deadarmy-reinforced-hull',
] as const

export const APPROVED_FACTION_PLUG_IDS = [
  'plug-pirate-raider', 'plug-alien-shield-coating', 'plug-gravekeeper-capacitor',
  'plug-titan-compression', 'plug-deadarmy-printing', ...APPROVED_NEW_FACTION_PLUG_IDS,
] as const

export const APPROVED_ENCRYPTED_BOX_IDS = [
  'box-encrypted-a', 'box-encrypted-c', 'box-encrypted-d', 'box-encrypted-e', 'box-encrypted-g',
] as const

export const WORK_BOOST_COPY: Readonly<Record<string, { name: string; description: string }>> = {
  'work-boost-fire': { name: 'ui.workBoost.001', description: 'ui.workBoost.002' },
  'work-boost-guard': { name: 'ui.workBoost.003', description: 'ui.workBoost.004' },
  'work-boost-mining': { name: 'ui.workBoost.005', description: 'ui.workBoost.006' },
  'work-boost-salvage': { name: 'ui.workBoost.007', description: 'ui.workBoost.008' },
  'work-boost-industry': { name: 'ui.workBoost.009', description: 'ui.workBoost.010' },
}
export const APPROVED_WORK_BOOST_IDS = Object.keys(WORK_BOOST_COPY)
