import type { L10nEntry } from '@whale/data'
import { execFileSync } from 'node:child_process'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { APPROVED_PLAYER_ZH } from '../fixtures/player-copy-20261223'

const snapshots = new Map<string, Record<string, L10nEntry>>()
const stationGuideCopy: Readonly<Record<string, L10nEntry>> = {
  'ui.Handbook.105': {
    zh: '探明全部星系后，打开「通讯」里的《穹顶墓园的回讯》，或在星图上点选穹顶墓园，选择「进入空间站」。「任务中心 → 重要任务」也有入口。',
    en: 'After charting every system, open A Reply from Vault Necropolis in Comms or select Vault Necropolis on the Star Map, then choose Enter Station. You can also enter from Task Center → Important tasks.',
  },
  'ui.Handbook.245': {
    zh: '探明全部星系，就能在穹顶墓园发现古代休眠站。站内的人类等待复苏。建好自己的空间站作为接收站后，可以接回居民，安排他们生产、科研或随舰出航。',
    en: 'Chart every system to discover the Ancient Hibernation Station in Vault Necropolis. Its occupants await revival. Build your own space station as a Receiving Station to welcome residents who can work in production, conduct research or join your crew.',
  },
  'ui.ImportantTasks.002': {
    zh: '人类失踪后，你从母港启航。在星图上逐个扫描未知信号，探明全部星系后就能找到人类的线索。',
    en: 'You set out from your home port after humanity vanished. Scan unknown signals on the Star Map. A lead will appear once you have charted every system.',
  },
  'ui.ImportantTasks.006': {
    zh: '已发现古代休眠站，安置第一位居民后完成任务。',
    en: 'Ancient Hibernation Station discovered. The task ends when your first resident settles in.',
  },
  'ui.ImportantTasks.007': { zh: '正在搜寻人类踪迹', en: 'Searching for signs of humanity' },
  'ui.ImportantTasks.008': { zh: ' · 星图已探明', en: ' · Map fully charted' },
}
function approvedTranslation(id: string, ref = 'af94a6af'): L10nEntry {
  if (!snapshots.has(ref)) {
    const scope = { exports: {} as { L10N: Record<string, L10nEntry> } }
    const source = execFileSync('git', ['show', `${ref}:packages/data/src/l10n/table.ts`], {
      encoding: 'utf8', windowsHide: true, maxBuffer: 8_000_000,
    })
    runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, scope)
    snapshots.set(ref, scope.exports.L10N)
  }
  const snapshot = snapshots.get(ref)!
  if (!snapshot[id]) throw new Error(`已批准翻译快照缺少${id}`)
  return snapshot[id]!
}

/** 船长确认MK1改名及扫描叠加规则后，历史词条守恒只放行这些精确变化。 */
export function approvedMk1CopyDelta(id: string, entry: L10nEntry): L10nEntry {
  if (stationGuideCopy[id]) return stationGuideCopy[id]!
  const approvedZh = APPROVED_PLAYER_ZH[id]
  if (approvedZh !== undefined) {
    const previous = entry.enDeferred ? approvedTranslation(id) : entry
    return { ...previous, zh: approvedZh }
  }
  // 2026-11-02 船长批准精简配色选项与文案，及字体两档说明；精确保护当前中英文本。
  const approvedUiCopy: Readonly<Record<string, L10nEntry>> = {
    'ui.App.169': {
      zh: '{p1} · 构建 {p2} · {p3} · {p4} · 存档版本 {p5}',
      en: '{p1} · built {p2} · {p3} · {p4} · save version {p5}',
    },
    'ui.App.132': {
      zh: '深空为经典深色界面，高对比为近黑底加亮字，暖色偏暖且蓝光更少，纯黑夜间底为纯黑、字更柔和，色盲将识别色换为色觉安全色；即时生效，不写入存档。',
      en: 'Deep Space is the original dark interface; High contrast uses a near-black background with brighter text; Warm shifts the palette warm to cut blue light; Night black uses a pure black background with softer text; Color-blind swaps the identity colors for a color-vision-safe set. Applies instantly and is not stored in the save.',
    },
    'ui.App.134': { zh: '暖色', en: 'Warm' },
    'ui.App.136': { zh: '色盲', en: 'Color-blind safe' },
    'ui.App.180': { zh: '默认提供现代清晰字形，复古提供经典像素点阵。即时生效，不写入存档。', en: '', enDeferred: true },
  }
  if (approvedUiCopy[id]) return approvedUiCopy[id]!
  // 2026-10-19装备说明及百分号调整，仅放行已提交的十条精确文本。
  if (['mod.copy.054', 'mod.gravekeeperGear.006', 'ui.gravekeeperGear.008', 'ui.gravekeeper.003',
    'ui.alienLoot.002', 'ui.alienArmor.001', 'ui.alienArmor.002', 'ui.foeIntro.106', 'ui.shipInfo.047', 'ui.shipInfo.166'].includes(id)) {
    return approvedTranslation(id, '7c43bc2d')
  }
  // 2026-10-18 船长报障：扫描提示同步同类不叠加，仅放行这三条精确变化。
  if (id === 'ui.signalSpace.069') return {
    zh: '信号空间扫描范围 +{p1} 圈；同类舰船取最高，侦察舰与电子舰可相加',
    en: 'Signal Space scan range +{p1} rings; only the highest bonus in each ship class applies, and scout and EW bonuses add together',
  }
  if (id === 'ui.signalSpace.097') return {
    zh: '本队进入信号空间后的扫描范围：基础 1 圈 ＋ 编队里侦察舰/电子舰的加成；同类舰船取最高，侦察舰与电子舰可相加；空间内捞到的谜质装置「测绘仪」还能再 +圈',
    en: "The team's scan radius after entering: a base of 1 ring plus bonuses from scout and EW ships in the formation; only the highest bonus in each ship class applies, and scout and EW bonuses add together; the Enigma device Surveyor recovered inside adds one more ring",
  }
  if (id === 'ui.Wormhole.319') return {
    zh: '本队入洞后的扫描范围：基础 1 圈 ＋ 编队里侦察舰/电子舰的加成；同类舰船取最高，侦察舰与电子舰可相加；洞内捞到的谜质装置「测绘仪」还能再 +圈',
    en: "The team's scan radius after entering: a base of 1 ring plus bonuses from scout and EW ships in the formation; only the highest bonus in each ship class applies, and scout and EW bonuses add together; the Enigma device Surveyor recovered inside adds one more ring",
  }
  // 船长已批准完成旧待译项；固定已提交快照逐字保护，不拿当前表反向充当期望值。
  if (entry.enDeferred || ['mod.copy.070', 'ui.shipInfo.074', 'ui.shipInfo.167'].includes(id)) return approvedTranslation(id)
  const names = new Set(['core.consumable.001', 'core.consumable.002', 'core.consumable.003', 'core.consumable.013', 'core.consumable.015',
    'core.consumable.016', 'core.consumable.017', 'ui.boost.013', 'ui.ActivityBar.067'])
  if (id === 'core.consumable.002') return { ...entry, zh: '突触加速剂正在生效中（还剩 {p1} 分钟）：同一时间内只能生效一剂。', en: 'Synaptic Accelerant MK1 is active ({p1} minutes left): only one dose can be active at a time.' }
  if (id === 'core.consumable.003') return { ...entry, zh: '✦ 突触加速剂生效：未来 {p1} 小时内技能训练时长减半。', en: '✦ Synaptic Accelerant MK1 active: skill-training time is halved for the next {p1} hours.' }
  if (names.has(id)) return { ...entry,
    zh: entry.zh.replace('突触加速剂', '突触加速剂 MK1'),
    en: entry.en.replace('Synaptic Accelerant', 'Synaptic Accelerant MK1').replace('A Synaptic Accelerant MK1', 'Synaptic Accelerant MK1') }
  if (id === 'ui.shipInfo.125') return { ...entry,
    zh: '空间内扫描范围 +{p1} 圈；同类舰船取最高，侦察舰与电子舰可相加',
    en: 'Scan range inside the space +{p1} rings; only the highest bonus in each ship class applies, and scout and EW bonuses add together' }
  return entry
}
