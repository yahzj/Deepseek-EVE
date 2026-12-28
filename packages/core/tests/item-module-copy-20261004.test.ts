import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { ITEMS, MODULES, L10N, EN_ITEMS_ALL, EN_MODULES, EN_BLUEPRINTS, buildSimContext, l10nEntryText } from '@whale/data'
import * as core from '../src/index'
import { weightedSum } from '../src/equipment'
import { idLiteralsIn, stripComments } from '../../../tools/text-scan'
import { applyApprovedFleetModuleDelta } from './helpers/approved-fleet-delta-20261101'
import { APPROVED_NEW_FACTION_PLUG_IDS, APPROVED_WORK_BOOST_IDS, WORK_BOOST_COPY } from './helpers/approved-static-content-20261104'

function historical<T>(file: string, symbol: string, bindings: Record<string, unknown> = {}): T {
  const text = execFileSync('git', ['show', `d2ab64f1:${file}`], { encoding: 'utf8' })
  const ast = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
  const code = ast.statements.filter((s) => !ts.isImportDeclaration(s)).map((s) => s.getText(ast).replace(/^export\s+/, '')).join('\n') + `\nglobalThis.result = ${symbol}`
  const context = { ...bindings, result: undefined }
  runInNewContext(ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText, context)
  return context.result as T
}

describe('物品装备说明双语与数据守恒', () => {
  it('英文覆盖名称仅采用后续已确认改名，其余保持改稿前定名', () => {
    const text = execFileSync('git', ['show', 'd2ab64f1:packages/data/src/l10n.ts'], { encoding: 'utf8' })
    const ast = ts.createSourceFile('l10n.ts', text, ts.ScriptTarget.Latest, true)
    for (const [symbol, live] of [['EN_ITEMS', EN_ITEMS_ALL], ['EN_MODULES', EN_MODULES]] as const) {
      const declaration = ast.statements.filter(ts.isVariableStatement).flatMap((s) => [...s.declarationList.declarations]).find((d) => d.name.getText(ast) === symbol)!
      if (!declaration.initializer || !ts.isObjectLiteralExpression(declaration.initializer)) throw new Error('英文表不是静态对象')
      for (const field of declaration.initializer.properties) {
        if (!ts.isPropertyAssignment(field) || !ts.isStringLiteral(field.name) || !ts.isObjectLiteralExpression(field.initializer)) continue
        const name = field.initializer.properties.find((p): p is ts.PropertyAssignment => ts.isPropertyAssignment(p) && p.name.getText(ast) === 'name')?.initializer
        if (name && ts.isStringLiteral(name)) {
          const renamed: Record<string, string> = { 'mat-wh-essence': 'Signal Enigma', 'synaptic-accelerant': 'Synaptic Accelerant MK1', 'mod-lair-blink-r': 'Short-Range Warp Device' }
          const fieldNames: Record<string, string> = { 'mod-shieldfield-2': 'mod.fleetSupport.001', 'mod-shieldfield-3': 'mod.fleetSupport.002' }
          if (fieldNames[field.name.text]) {
            const entry = L10N[fieldNames[field.name.text]!]!
            expect(entry.enDeferred).toBeUndefined()
            expect(entry.en).not.toBe('')
            expect(live[field.name.text]?.name).toBe(l10nEntryText(entry, 'en'))
            continue
          }
          const expected = renamed[field.name.text] ?? name.text
          expect(live[field.name.text]?.name, field.name.text).toBe(expected)
        }
      }
    }
  })
  it('111 种物品除 description、已确认的信号谜质改名和旗舰黑匣价值外所有字段逐项不变', () => {
    const before = historical<typeof ITEMS>('packages/data/src/items.ts', 'ITEMS')
    // 2026-10-06船长确认：两种旗舰黑匣基础价值下调，§21仅改信号谜质显示名。
    const adjusted = before.map(item => {
      if (item.id === 'synaptic-accelerant') return { ...item, name: '突触加速剂 MK1' }
      if (['blackbox-h', 'blackbox-r'].includes(item.id)) return { ...item, baseSellPriceIsk: 10_000_000 }
      return item.id === 'mat-wh-essence' ? { ...item, name: '信号谜质' } : item
    })
    const strip = (entries: typeof ITEMS) => entries.map(({ description: _description, ...rest }) => rest)
    const added = new Set(['ammo-kinetic-3', 'ammo-explosive-3', 'ammo-plasma-3', 'blackbox-c', 'blackbox-d', 'deep-space-probe', 'drone-jawclaw', 'drone-repair-mil',
      'invasion-beacon-r', 'invasion-beacon-c', 'invasion-beacon-h', 'invasion-beacon-d',
      ...APPROVED_WORK_BOOST_IDS,
      ...['a', 'c', 'd', 'e', 'g'].map(f => `box-encrypted-${f}`)])
    expect(ITEMS.filter(item => added.has(item.id)).map(item => item.id).sort()).toEqual([...added].sort())
    expect(strip(ITEMS.filter(item => !added.has(item.id)))).toEqual(strip(adjusted))
  })
  it('旧装备字段仅按已确认值调整，新增装备与五族插件另由专项约束', () => {
    const plugs = historical<typeof MODULES>('packages/data/src/plugs.ts', 'SHIP_PLUGS')
    const before = historical<typeof MODULES>('packages/data/src/modules.ts', 'MODULES', { SHIP_PLUGS: plugs })
    const strip = (entries: typeof MODULES) => entries.map(({ description: _description, ...rest }) => rest)
    const falloffChanges: Readonly<Record<string, number>> = {
      'mod-turret-civ': .3, 'mod-turret-kin-1': .3, 'mod-turret-kin-2': .3, 'mod-turret-kin-3': .3,
      'mod-pd-e': .3, 'mod-pd-e-2': .3, 'mod-pd-e-3': .3, 'mod-wh-e-pd': .3,
      'mod-lair-turret-a': .15, 'mod-wh-d-turret': .2,
    }
    const adjusted = before.map(mod => {
      // 2026-10-13船长确认：护盾直接调参及上一轮固定血量插件增量。
      const shieldChanges: Record<string, number> = { 'mod-shieldchg-1': .08, 'mod-shieldchg-2': .133, 'mod-shieldchg-3': .213 }
      if (shieldChanges[mod.id] !== undefined) return { ...mod, shieldPulsePct: shieldChanges[mod.id] }
      if (['mod-shieldfield-2', 'mod-shieldfield-3'].includes(mod.id)) return { ...mod, name: `护盾投送力场 MK${mod.id.slice(-1)}` }
      if (mod.id === 'plug-shield-plate') return { ...mod, shieldHpAdd: 120 }
      if (mod.id === 'plug-armor-plate') return { ...mod, armorHpAdd: 210 }
      if (mod.id === 'plug-hull-plate') return { ...mod, hullHpAdd: 120 }
      // 2026-10-12 船长明确只改玩家动能远端倍率，其他字段继续全值核对。
      if (falloffChanges[mod.id] !== undefined) return { ...mod, falloff: falloffChanges[mod.id] }
      if (mod.id === 'mod-wh-e-cpu') return { ...mod, reloadPenaltyPct: .05 }
      if (mod.id === 'mod-lair-blink-r') return { ...mod, name: '短距离跃迁装置', slot: 'support' as const, blink: { ...mod.blink!, cooldownMs: 16000 } }
      if (mod.id === 'mod-lair-laser-c') return { ...mod, maxRangeM: 2500, reloadMs: 3800, acidOnHit: { cutPct: .05, durationMs: 15000 } }
      if (mod.id === 'mod-wh-a-shield') return { ...mod, cpuUse: 36 }
      if (mod.id === 'mod-lair-armor-c') return { ...mod, repairArmorHp: 10, repairIntervalMs: 5000, repairFree: true, repairIgnoresCapacityAmp: true }
      if (mod.id === 'mod-lair-laser-r') return { ...mod, dmgMult: 2.1, maxRangeM: 6000 }
      return mod.id === 'mod-wh-a-hangar' ? { ...mod, droneCycleCutPct: .2 } : mod
    })
    applyApprovedFleetModuleDelta(adjusted)
    const newIds = new Set(['mod-drone-launch-1', 'mod-drone-launch-2', 'mod-drone-launch-3', 'mod-laser-calibration-2', 'mod-laser-calibration-3', 'mod-alien-acid-launcher', 'mod-alien-pressure-chamber',
      'mod-gravekeeper-rebirth', 'mod-gravekeeper-crisis', 'mod-gravekeeper-rail',
      'plug-pirate-raider', 'plug-alien-shield-coating', 'plug-gravekeeper-capacitor', 'plug-titan-compression', 'plug-deadarmy-printing',
      ...APPROVED_NEW_FACTION_PLUG_IDS])
    expect(MODULES.filter(mod => newIds.has(mod.id)).map(mod => mod.id).sort()).toEqual([...newIds].sort())
    expect(newIds.size).toBe(20)
    const current = strip(MODULES.filter(mod => !newIds.has(mod.id)))
    expect(current.map(mod => mod.id)).toEqual(adjusted.map(mod => mod.id))
    for (const expected of strip(adjusted)) {
      const actual = current.find(mod => mod.id === expected.id)
      if (expected.id === 'mod-lair-ecm-h') expect(actual, expected.id).toMatchObject(expected)
      else expect(actual, expected.id).toEqual(expected)
    }
  })
  it.each(ITEMS)('$id 物品说明中英唯一表接线一致，名称不变', (item) => {
    const pair = Object.entries(L10N).find(([id, entry]) => (id.startsWith('item.') || id === 'ui.stellar.002'
      || id === WORK_BOOST_COPY[item.id]?.description) && entry.zh === item.description)
    expect(pair, item.id).toBeDefined()
    const [id, entry] = pair!
    const expected = l10nEntryText(entry, 'en')
    expect(EN_ITEMS_ALL[item.id]?.description).toBe(expected)
    expect(buildSimContext('en').items.get(item.id)?.description).toBe(expected)
    if (entry.enDeferred === true) {
      expect(entry.en).toBe('')
      const backlog = readFileSync(new URL('../../../docs/l10n-pending.md', import.meta.url), 'utf8')
      expect(backlog).toContain(`| \`${id}\` |`)
      expect(expected).toBe(entry.zh)
    } else {
      expect(expected).not.toMatch(/[\u4e00-\u9fff]/)
    }
  })
  it.each(MODULES)('$id 装备说明中英唯一表接线一致', (module) => {
    const pair = Object.entries(L10N).find(([id, entry]) => id.startsWith('mod.') && entry.zh === module.description)
    expect(pair, module.id).toBeDefined()
    const [id, entry] = pair!
    const expected = l10nEntryText(entry, 'en')
    expect(buildSimContext('en').modules.get(module.id)?.description).toBe(expected)
    if (entry.enDeferred) {
      expect(entry.en).toBe('')
      expect(readFileSync(new URL('../../../docs/l10n-pending.md', import.meta.url), 'utf8')).toContain(`| \`${id}\` |`)
    } else {
      expect(EN_MODULES[module.id]?.description).toBe(expected)
      expect(expected).not.toMatch(/[\u4e00-\u9fff]/)
    }
  })
  it('本批说明无重复手写数字、跨件比较与推销承诺', () => {
    for (const entry of [...ITEMS, ...MODULES]) {
      let description = entry.description
      // 船长2026-10-09批准该说明明确每剂持续时间，仅为这一项核验后放行数字。
      if (entry.id === 'synaptic-accelerant') {
        expect(description).toBe(L10N['item.synaptic.001']!.zh)
        const hours = String(core.SYNAPTIC_ACCELERANT_MS / 3_600_000)
        expect(description.match(/[0-9]+/g)).toEqual([hours])
        expect(description).toContain(`每枚增加${hours}小时有效时间`)
        description = description.replace(hours, '')
      }
      expect(description, entry.id).not.toMatch(/[0-9]|全宇宙|必备|正解|一舱.*船|稳赚|比制式|比.*MK\d/)
    }
  })
  it('id 扫描认 item/mod，注释和动态模板不当静态引用', () => {
    const source = stripComments("// 'item.copy.999'\nL10N['item.copy.001'];L10N[\"mod.copy.001\"];tr('ui.x.001');`mod.copy.${n}`")
    expect(idLiteralsIn(source).map((entry) => entry.id)).toEqual(['item.copy.001', 'mod.copy.001', 'ui.x.001'])
  })
})

type Row = { k: string; v: unknown }
const language = { value: 'zh' as 'zh' | 'en' }
const code = ['primitives', 'shipLines', 'moduleEffects', 'moduleLines', 'cards'].map(name => {
  const file = new URL(`../../../apps/desktop/src/renderer/src/features/ships/info/${name}.tsx`, import.meta.url)
  const source = ts.createSourceFile(name + '.tsx', readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  return source.statements.filter(node => !ts.isImportDeclaration(node) && !ts.isExportDeclaration(node)).map(node => node.getText(source)).join('\n')
}).join('\n')
const bindings = {
  ...core, exports: {},
  React: { createElement: (type: string, props: object, ...children: unknown[]) => ({ type, props, children }) },
  tr: (id: string, params?: Record<string, string | number>) => (L10N[id] ? l10nEntryText(L10N[id]!, language.value) : id).replace(/\{(\w+)\}/g, (m, key: string) => String(params?.[key] ?? m)),
  kindTextOfItem: (item: (typeof ITEMS)[number]) => item.kind,
  slotText: (slot: string) => slot, rackText: (rack: string) => rack,
  shipRoleText: () => '', shipTierText: () => '',
  MODULE_SUBS: [], moduleSubKeyOf: () => '', subText: () => '',
}
runInNewContext(ts.transpileModule(code, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React } }).outputText, bindings)
const display = bindings.exports as { itemInfoLines: (item: (typeof ITEMS)[number]) => Row[]; moduleInfoLines: (module: (typeof MODULES)[number], engine?: unknown, shipId?: string, ordinal?: number) => Row[]; moduleShortEffect: (module: (typeof MODULES)[number]) => string; fittedSpeedLine: (spec: core.UnitSpec, balance: core.BattleBalance) => Row }
const subSource = ts.createSourceFile('itemSubs.ts', readFileSync(new URL('../../../apps/desktop/src/renderer/src/ui/itemSubs.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true)
const subCode = subSource.statements.filter(node => !ts.isImportDeclaration(node)).map(node => node.getText(subSource)).join('\n')
const subBindings = { ...core, exports: {}, tr: bindings.tr }
runInNewContext(ts.transpileModule(subCode, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText, subBindings)
const filters = subBindings.exports as { moduleSubKeyOf: (slot: core.ModuleSlot, id: string) => string }
function textOf(value: unknown): string {
  if (Array.isArray(value)) return value.map(textOf).join('')
  if (value && typeof value === 'object' && 'children' in value) return textOf((value as { children: unknown[] }).children)
  return typeof value === 'string' || typeof value === 'number' ? String(value) : ''
}
describe('真实参数行承接说明数字', () => {
  it.each(['zh', 'en'] as const)('%s 锁定阵列只显示全队增伤，不再显示共享衰减或上限', locale => {
    language.value = locale
    const ctx = buildSimContext(locale)
    for (const [id, bonus] of [['mod-lock-1', '8%'], ['mod-lock-2', '12%'], ['mod-lock-3', '20%'], ['mod-wh-d-lock', '30%']] as const) {
      const mod = ctx.modules.get(id)!
      const short = display.moduleShortEffect(mod)
      expect(short).toContain(locale === 'zh' ? `全队增伤${bonus}` : `Fleet damage bonus ${bonus}`)
      expect(short).not.toMatch(/本舰增伤|共享增伤|\{p\d+\}/)
      const rows = display.moduleInfoLines(mod)
      const stack = textOf(rows.find(row => row.k === l10nEntryText(L10N['ui.shipInfo.076']!, locale))!.v)
      expect(stack).toContain(locale === 'zh' ? '全队取存活提供舰中的最高值' : "the highest surviving ship's bonus at full strength")
      expect(stack).not.toMatch(/50%|15%|丧钟共享/)
      expect(mod.description).toContain(locale === 'zh' ? '全队使用最高一份增伤，不相加' : 'Only the strongest fleet bonus applies.')
    }
  })
  it.each(['zh', 'en'] as const)('%s 支援件与插件递减卡面读取真实折权值，例外保持原标签', locale => {
    language.value = locale
    const ctx = buildSimContext(), state = core.createInitialState({ nowWallMs: 0 })
    const uid = state.shipId
    state.fleet[uid]!.fitted = { high: [], mid: [], low: ['mod-wh-g-ballistic', 'mod-wh-g-ballistic'] }
    state.fleet[uid]!.plugs = ['plug-titan-compression', 'plug-titan-compression']
    const engine = { state, ctx }
    const stack = (id: string) => textOf(display.moduleInfoLines(ctx.modules.get(id)!).find(row => row.k === L10N['ui.shipInfo.076']![locale])!.v)
    for (const id of ['mod-stab-kin-3', 'mod-rof-3', 'mod-wh-d-loader', 'mod-wh-d-steady', 'mod-wh-g-ballistic',
      'plug-shield-plate', 'plug-armor-plate', 'plug-hull-plate', 'plug-firepower', 'plug-sight', 'plug-rangefinder', 'plug-thruster', 'plug-titan-compression']) {
      expect(stack(id), id).toBe(L10N['ui.shipInfo.079']![locale])
      expect(display.moduleShortEffect(ctx.modules.get(id)!), id).toContain(L10N['ui.shipInfo.179']![locale])
    }
    expect(stack('plug-cpu-core')).toBe(L10N['ui.shipInfo.077']![locale])
    for (const id of ['plug-target-beacon', 'plug-concealment']) expect(stack(id)).toBe(L10N['ui.shipInfo.254']![locale])
    const fitted = (id: string) => textOf(display.moduleInfoLines(ctx.modules.get(id)!, engine, uid, 2)
      .find(row => row.k === L10N['ui.shipInfo.222']![locale])!.v)
    const ballistic = fitted('mod-wh-g-ballistic')
    expect(ballistic).toContain(L10N['ui.shipInfo.071']![locale])
    expect(ballistic).toContain(L10N['ui.shipInfo.082']![locale])
    expect(ballistic).not.toContain(L10N['ui.shipInfo.069']![locale])
    const compression = fitted('plug-titan-compression')
    expect(compression).toContain(L10N['ui.Handbook.010']![locale])
    expect(compression).not.toContain(L10N['ui.Handbook.030']![locale])
    expect(compression).toContain('m³')
    expect(compression).toContain('m/s')
    expect(compression).not.toMatch(/ui\.[a-zA-Z]|\{p\d+\}/)
  })
  it('真实候选提示同型号不漏计，替换时排除原槽，捕获网不误写最长', () => {
    language.value = 'zh'
    const file = 'FitPage.tsx'
    const ast = ts.createSourceFile(file, readFileSync(new URL('../../../apps/desktop/src/renderer/src/pages/FitPage.tsx', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
    let label: ts.FunctionDeclaration | undefined
    const visit = (node: ts.Node): void => {
      if (ts.isFunctionDeclaration(node) && node.name?.text === 'fitOptionLabel') label = node
      ts.forEachChild(node, visit)
    }
    visit(ast)
    expect(label).toBeDefined()
    const ctx = buildSimContext(), state = core.createInitialState({ nowWallMs: 0 })
    const fitted: core.FittedModules = { high: [], mid: ['mod-lair-blink-r', null], low: [] }
    const local = { ...core, state, engine: { ctx }, fitted, pickBay: { rack: 'mid', index: 1 }, tr: bindings.tr,
      moduleShortEffect: () => '', stealthTraitNote: () => '', result: undefined as unknown }
    runInNewContext(ts.transpileModule(`${label!.getText(ast)}\nglobalThis.result=fitOptionLabel`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } }).outputText, local)
    const text = local.result as (m: (typeof MODULES)[number]) => string
    expect(text(ctx.modules.get('mod-lair-blink-r')!)).toContain('同类第 2 件')
    expect(text(ctx.modules.get('mod-lair-blink-r')!)).toContain('不叠加')
    local.pickBay.index = 0
    expect(text(ctx.modules.get('mod-lair-blink-r')!)).not.toContain('同类第')
    fitted.high = ['mod-lair-web-h', null]
    local.pickBay = { rack: 'high', index: 1 }
    expect(text(ctx.modules.get('mod-lair-web-h')!)).toContain('取最快一台')
    expect(text(ctx.modules.get('mod-dc-3')!)).toContain('同舰仅限一件')
  })
  it.each(['zh', 'en'] as const)('%s 新装备分类、特殊叠加、酸蚀与磁轨说明均读实际参数', locale => {
    language.value = locale
    const mod = (id: string) => MODULES.find(m => m.id === id)!
    const rows = (id: string) => display.moduleInfoLines(mod(id))
    const stack = (id: string) => textOf(rows(id).find(row => row.k === L10N['ui.shipInfo.076']![locale])!.v)
    expect(filters.moduleSubKeyOf('support', 'mod-lair-blink-r')).toBe('support-combat')
    expect(stack('mod-lair-blink-r')).toBe(L10N['ui.shipInfo.251']![locale])
    expect(rows('mod-lair-blink-r').filter(row => row.k === L10N['ui.moduleSpecs.005']![locale])).toHaveLength(1)
    expect(rows('mod-lair-blink-r').some(row => row.k === L10N['ui.shipInfo.020']![locale])).toBe(false)
    expect(display.moduleShortEffect(mod('mod-lair-blink-r'))).toContain('16')
    expect(stack('mod-dc-3')).toBe(L10N['ui.shipInfo.252']![locale])
    expect(stack('mod-gravekeeper-rebirth')).toBe(L10N['ui.shipInfo.252']![locale])
    for (const id of ['mod-lair-laser-c', 'mod-drone-deck-1']) expect(stack(id)).toBe(L10N['ui.shipInfo.253']![locale])
    for (const m of MODULES.filter(m => m.slot === 'plug' && ((m.midSlotsAdd ?? 0) > 0 || (m.lowSlotsAdd ?? 0) > 0))) {
      expect(stack(m.id)).toBe(L10N['ui.shipInfo.255']![locale])
    }
    for (const m of MODULES.filter(m => m.targetWeightMul !== undefined)) expect(stack(m.id)).toBe(L10N['ui.shipInfo.254']![locale])
    const acid = textOf(rows('mod-lair-laser-c').find(row => row.k === L10N['ui.alienLoot.001']![locale])!.v)
    expect(acid).toContain('5%')
    expect(acid).toContain('15')
    expect(rows('mod-lair-laser-c').map(row => textOf(row.v)).join('|')).toContain('2.5 km')
    expect(rows('mod-lair-laser-c').map(row => textOf(row.v)).join('|')).toContain('3.8')
    const launcher = textOf(rows('mod-alien-acid-launcher').find(row => row.k === L10N['ui.alienLoot.001']![locale])!.v)
    expect(launcher).toContain('10%')
    const rail = textOf(rows('mod-gravekeeper-rail').find(row => row.k === L10N['ui.gravekeeperGear.007']![locale])!.v)
    expect(rail).toMatch(locale === 'zh' ? /本炮单发伤害/ : /this cannon’s damage per shot/)
    expect(rail).toContain('30%')
    expect(rail).toContain('10%')
    expect(rail).toContain('5')
    expect(rail).not.toMatch(/百分点|percentage points|\{p\d+\}/)
    expect(L10N['ui.shipInfo.047']![locale]).not.toMatch(/炸到自己|damages itself/)
  })
  it('无人机启动提示保留多装递减、不误套全队60%封顶；电子压制提示保持', () => {
    language.value = 'zh'
    for (const id of ['mod-drone-launch-1', 'mod-drone-launch-2', 'mod-drone-launch-3']) {
      const text = display.moduleInfoLines(MODULES.find(mod => mod.id === id)!).map(row => `${row.k}${textOf(row.v)}`).join('|')
      expect(text).toContain('无人机启动时间')
      expect(text).toContain('多装递减')
      expect(text).not.toMatch(/60%|上限|封顶|首次出击/)
    }
    const ecm = MODULES.find(mod => mod.id === 'mod-lair-ecm-h')!
    expect(ecm).toBeDefined()
    expect(display.moduleInfoLines(ecm).map(row => textOf(row.v)).join('|')).toContain('+40')
    expect(display.moduleInfoLines(ecm).map(row => textOf(row.v)).join('|')).toContain('强度相加')
  })
  it.each(['zh', 'en'] as const)('%s 全目录的速度加成只显示一次，不把非推进器误称加力推进', locale => {
    language.value = locale
    const speedModules = MODULES.filter(module => (module.speedBonusPct ?? 0) > 0)
    expect(speedModules.filter(module => module.slot !== 'propulsion').map(module => module.id)).toEqual(['mod-alien-pressure-chamber', 'mod-wh-c-pulse', 'mod-wh-c-frame'])
    expect(filters.moduleSubKeyOf('armor', 'mod-wh-c-frame')).toBe('armor')
    expect(filters.moduleSubKeyOf('support', 'mod-wh-c-pulse')).toBe('support-aux')
    for (const module of speedModules) {
      const rows = display.moduleInfoLines(module)
      const afterburner = rows.filter(row => row.k === L10N['ui.shipInfo.020']![locale])
      const speed = rows.filter(row => row.k === L10N['ui.shipInfo.075']![locale])
      expect(afterburner, module.id).toHaveLength(module.slot === 'propulsion' ? 1 : 0)
      if (module.speedRamp) {
        expect(speed, module.id).toHaveLength(0)
        const ramp = rows.find(row => row.k === l10nEntryText(L10N['ui.alienLoot.003']!, locale))!
        expect(ramp).toBeDefined()
        const expectedRamp = locale === 'zh' ? '+5% → +35%，60秒达到峰值' : '+5% → +35%, reaches peak in 60 s'
        expect(textOf(ramp.v)).toContain(expectedRamp)
        expect(display.moduleShortEffect(module)).toContain(expectedRamp)
        expect(rows.map(row => textOf(row.v)).join('|')).not.toMatch(/点火|冷却|burning|cooldown/i)
        expect(display.moduleShortEffect(module)).not.toMatch(/点火|冷却|burning|cooldown/i)
        continue
      }
      expect(speed, module.id).toHaveLength(module.slot === 'propulsion' ? 0 : 1)
      const value = textOf((speed[0] ?? afterburner[0])!.v)
      const pct = `${Math.round(module.speedBonusPct! * 100)}%`
      expect(value, module.id).toContain(pct)
      expect(display.moduleShortEffect(module), module.id).toContain(pct)
      expect(textOf(rows[0]!.v), module.id).toBe(`${module.slot}（${module.rack}）`)
      if (module.slot === 'propulsion') {
        expect(value, module.id).toMatch(locale === 'zh' ? /点火/ : /burning/)
        const cycle = core.thrusterCycleSeconds(core.DEFAULT_BALANCE.battle, core.thrusterCycleOfModule(module))
        const period = L10N['ui.shipInfo.183']![locale].replace('{p1}', String(cycle.boost)).replace('{p2}', String(cycle.cooldown))
        expect(display.moduleShortEffect(module), module.id).toContain(period)
        expect(filters.moduleSubKeyOf(module.slot, module.id)).toBe('prop')
      } else {
        const expected = l10nEntryText(L10N['ui.shipInfo.256']!, locale).replace('{p1}', pct)
        expect(value, module.id).toBe(expected)
        expect(display.moduleShortEffect(module), module.id).toContain(expected)
        expect(rows.map(row => textOf(row.v)).join('|'), module.id).not.toMatch(/点火|冷却|burn|cooldown/i)
        expect(display.moduleShortEffect(module), module.id).not.toMatch(/点火|冷却|burn|cooldown/i)
      }
    }
  })
  it.each(['zh', 'en'] as const)('%s 非推进器装后机动包含持续收益且没有点火尾注，混装推进器仍显示周期', locale => {
    language.value = locale
    const ctx = buildSimContext(), state = core.createInitialState({ nowWallMs: 0 })
    state.fleet[state.shipId]!.fitted = { high: [], mid: [], low: ['mod-wh-c-pulse', 'mod-wh-c-frame'] }
    const spec = core.createPlayerSpec(state, ctx, state.shipId)!
    const text = textOf(display.fittedSpeedLine(spec, ctx.balance.battle).v)
    const expected = Math.round(spec.speedMps * (1 + weightedSum([.1, .05])))
    expect(text).toBe(`${expected} m/s`)
    expect(text).not.toMatch(/点火|冷却|burn|cooldown/i)
    state.fleet[state.shipId]!.fitted.mid = ['mod-mwd-1']
    const mixed = core.createPlayerSpec(state, ctx, state.shipId)!
    const mixedText = textOf(display.fittedSpeedLine(mixed, ctx.balance.battle).v)
    expect(mixedText).toContain(`${expected} m/s`)
    expect(mixedText).toMatch(locale === 'zh' ? /点火/ : /burn/)
  })
  it('中英已装周期与负面值均从真实核心读取，不漏槽或保留最大值旧提示', () => {
    const ctx = buildSimContext()
    const state = core.createInitialState({ nowWallMs: 0, seed: 12 })
    const uid = core.addShipToFleet(state, 'sh-megalodon')
    state.shipId = uid
    state.fleet[uid]!.fitted = { high: ['mod-shieldfield-2'], mid: ['mod-prop-3', 'mod-prop-3'], low: ['mod-wh-e-cpu', 'mod-wh-e-cpu', 'mod-wh-a-coat', 'mod-wh-a-coat'] }
    const engine = { state, ctx }
    for (const locale of ['zh', 'en'] as const) {
      language.value = locale
      const rows = display.moduleInfoLines(ctx.modules.get('mod-shieldfield-2')!, engine, uid)
      const cycle = rows.find(row => row.k === L10N['ui.equipmentPenalty.001']![locale])!
      const mod = ctx.modules.get('mod-shieldfield-2')!
      expect(textOf(cycle.v)).toContain(String(core.equipmentCycleMsOf(state, ctx, uid, mod.shieldFieldMs!) / 1000))
      for (const [id, ordinal] of [['mod-prop-3', 2], ['mod-wh-a-coat', 2], ['mod-wh-e-cpu', 2]] as const) {
        const values = display.moduleInfoLines(ctx.modules.get(id)!, engine, uid, ordinal).map(row => textOf(row.v)).join('|')
        expect(values).not.toMatch(/\{p\d+\}|只取最重|heaviest of several|下限 0|floor 0/)
        if (id === 'mod-wh-a-coat') expect(values).toContain('11%')
        if (id === 'mod-wh-e-cpu') expect(values).toContain('5%')
      }
    }
  })
  it('护盾力场费用与结算常量同源，装备/图纸中英都排除自身', () => {
    for (const locale of ['zh', 'en'] as const) {
      language.value = locale
      for (const tier of [2, 3]) {
        const id = `mod-shieldfield-${tier}`
        const rows = display.moduleInfoLines(MODULES.find(module => module.id === id)!).map(row => textOf(row.v)).join('|')
        expect(rows).toContain(`${(core.SHIELD_FIELD_COST_PCT * 100).toFixed(1)}%`)
        expect(rows).toContain(locale === 'zh' ? '最多2艘缺盾队友' : 'up to 2 shield-depleted allies')
        expect(rows).toContain(locale === 'zh' ? '不恢复自身' : 'does not repair self')
        expect(rows).not.toMatch(/\{p\d\}/)
        const bp = `bp-shieldfield-${tier}`
        expect(L10N['mod.fleetSupport.003']!.enDeferred).toBeUndefined()
        expect(L10N['mod.fleetSupport.003']!.en).not.toBe('')
        expect(buildSimContext(locale).blueprints.get(bp)!.description).toBe(l10nEntryText(L10N['mod.fleetSupport.003']!, locale))
        expect(EN_BLUEPRINTS[bp]!.description).toBe(l10nEntryText(L10N['mod.fleetSupport.003']!, 'en'))
      }
    }
  })
  it('加速剂/燃料/发射器和货柜的中英行从实际单点取值', () => {
    for (const locale of ['zh', 'en'] as const) {
      language.value = locale
      const rowsOf = (id: string) => display.itemInfoLines(ITEMS.find((item) => item.id === id)!).map((row) => textOf(row.v)).join('|')
      expect(rowsOf('synaptic-accelerant')).toContain(String(core.SYNAPTIC_ACCELERANT_MS / 3_600_000))
      expect(rowsOf('synaptic-accelerant')).toContain(`×${core.SYNAPTIC_ACCELERANT_MUL}`)
      expect(rowsOf('jump-fuel')).toContain(`×${core.JUMP_FUEL_SPEED_MUL}`)
      expect(rowsOf('invasion-beacon')).toContain(String(core.HIGH_SEC_PENALTY))
      expect(rowsOf('box-relic-a')).toContain('3 × 2')
      expect(rowsOf('box-bp-shallow')).toContain('2 × 1')
    }
  })
  it('护盾投射量、掠袭机库容量和墨潮电子舱下限仍显示', () => {
    language.value = 'zh'
    const rowsOf = (id: string) => display.moduleInfoLines(MODULES.find((module) => module.id === id)!).map((row) => textOf(row.v)).join('|')
    expect(rowsOf('mod-drone-shield-2')).toContain('70%')
    expect(rowsOf('mod-drone-shield-3')).toContain('100%')
    expect(rowsOf('mod-wh-a-hangar')).toContain('40')
    expect(rowsOf('mod-lair-ecm-h')).toContain('+40')
    expect(rowsOf('mod-lair-beam-r')).toContain('3 发')
    expect(rowsOf('mod-lair-beam-r')).toContain('0.1 秒')
    expect(rowsOf('mod-lair-blink-r')).toContain('2000 m')
    expect(rowsOf('mod-lair-blink-r')).toContain('16 秒')
    expect(rowsOf('mod-lair-laser-r')).toContain('0.6')
    expect(rowsOf('mod-shieldchg-2')).toContain('13.3%')
    expect(rowsOf('mod-shieldfield-3')).toContain(String(MODULES.find(mod => mod.id === 'mod-shieldfield-3')!.shieldFieldMs! / 1000))
    expect(rowsOf('plug-rangefinder')).toContain('20%')
  })
  it('充能和力场比例在中英短行及详情中直接显示1位小数，装后不再另行折算', () => {
    const ctx = buildSimContext()
    const state = core.createInitialState({ nowWallMs: 0, seed: 1013 })
    const uid = core.addShipToFleet(state, 'sh-megalodon')
    state.shipId = uid
    state.skills.trained['shield-operation'] = 5
    state.fleet[uid]!.plugs = ['plug-shield-plate']
    state.fleet[uid]!.fitted = { high: ['mod-shieldfield-2'], mid: ['mod-shield-ext-3'], low: [] }
    for (const locale of ['zh', 'en'] as const) {
      language.value = locale
      for (const [id, percentage] of [['mod-shieldchg-1', '8.0%'], ['mod-shieldchg-2', '13.3%'],
        ['mod-shieldchg-3', '21.3%'], ['mod-shieldfield-2', '10.0%'], ['mod-shieldfield-3', '10.0%']] as const) {
        const mod = ctx.modules.get(id)!
        const before = structuredClone(state)
        const plain = display.moduleInfoLines(mod).map(row => textOf(row.v)).join('|')
        const fitted = display.moduleInfoLines(mod, { state, ctx }, uid).map(row => textOf(row.v)).join('|')
        for (const text of [plain, fitted, display.moduleShortEffect(mod)]) {
          expect(text, `${locale}:${id}`).toContain(percentage)
          expect(text).not.toMatch(/\d+\.\d{2,}%|\{p\d+\}/)
        }
        if (mod.shieldFieldPct) {
          const mechanism = display.moduleInfoLines(mod, { state, ctx }, uid).find(row => row.k === L10N['ui.moduleSpecs.003']![locale])!
          expect(textOf(mechanism.v).match(/10\.0%/g)).toHaveLength(2)
        }
        const decayed = display.moduleInfoLines(mod, { state, ctx }, uid, 2).find(row => row.k === L10N['ui.shipInfo.222']![locale])!
        const effective = (core.stackWeight(2) * (mod.shieldPulsePct ?? mod.shieldFieldPct ?? 0) * 100).toFixed(1)
        expect(textOf(decayed.v)).toContain(`${effective}%`)
        expect(textOf(decayed.v)).toContain(percentage)
        expect(state).toEqual(before)
      }
    }
  })
  it.each(MODULES)('$id 详情参数行标签不重名，避免新行重复旧行', (module) => {
    language.value = 'zh'
    const keys = display.moduleInfoLines(module).map((row) => row.k)
    expect(new Set(keys).size, `${module.id}: ${keys.join(', ')}`).toBe(keys.length)
  })
})
