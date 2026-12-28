/**
 * 舰船图形总览页生成器（2026-09-16 立 · 三号）。
 *
 * 用途：把所有舰船的**战斗图形**渲染成一张静态 HTML 总览页（一族一节、逐艘一格），
 * 供**船长目测**或新人比对——不必凑齐舰队/进战斗，也不必逐艘进游戏找。
 * 起因：2026-09-16 船长报障「新增的舰船没有SVG图形」——那批船在存档里不易凑齐，
 * 逐艘进游戏看代价太高；本页是那次补图批顺手留下的**复用件**（每加一批船重跑一次即可）。
 *
 * 用法：`npm run art:ships`（或 `npx tsx tools/shipart-preview.ts`）
 * 产物：`tools/_ui-artifacts/shipart-preview.html`（gitignore 目录，浏览器直接打开）
 *
 * 检查：`npm run art:ships:check` 从实际舰船、物品和敌舰挂载表核对可渲染图形，不写预览页。
 * 缺图或任一类数据为空时退出码为 1。
 * ⚠ 本页只是**看形**（240×110 本地坐标 + 主轮廓/面板线/族色件三套类），
 * 不含战斗布局、引擎尾焰与体量阶梯 ⇒ **不代替真机验收**（观感审查权在船长）。
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import React, { type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { FOE_SHIPS, ITEMS, SHIPS } from '@whale/data'

const ROOT = process.cwd()
const CHECK_ONLY = process.argv.includes('--check')

function loadCombatArt() {
  // tsx 在仓库根目录使用经典 JSX，加载图形模块时需要 React。
  const runtime = globalThis as { React?: typeof React }
  const previous = runtime.React
  runtime.React = React
  try {
    const { SHIP_ART } = require('../apps/desktop/src/renderer/src/ui/shipArt') as typeof import('../apps/desktop/src/renderer/src/ui/shipArt')
    const { FOE_SHIP_ART } = require('../apps/desktop/src/renderer/src/ui/shipArtFoe') as typeof import('../apps/desktop/src/renderer/src/ui/shipArtFoe')
    const { DRONE_MODELS, DRONE_MODEL_FALLBACK } = require('../apps/desktop/src/renderer/src/features/combat/droneArt') as typeof import('../apps/desktop/src/renderer/src/features/combat/droneArt')
    return { SHIP_ART, FOE_SHIP_ART, DRONE_MODELS, DRONE_MODEL_FALLBACK }
  } finally {
    if (previous === undefined) delete runtime.React
    else runtime.React = previous
  }
}

const { SHIP_ART, FOE_SHIP_ART, DRONE_MODELS, DRONE_MODEL_FALLBACK } = loadCombatArt()

function renderShape(art: ReactNode): string | null {
  if (!art) return null
  const svg = renderToStaticMarkup(art)
  return /<(?:path|polyline|polygon|rect|circle|ellipse|line)\b/.test(svg) ? svg : null
}

/** 舰种族色（与 `ui/shipArt` 的 ROLE_ACCENT 同值；预览页只用于上色，不参与游戏逻辑） */
const ROLE_ACCENT: Record<string, string> = {
  armed: '#ff8373', // 掠食者武装
  industrial: '#5ee6c8', // 鲸盟采矿
  armored: '#cdd6e0', // 甲壳重装
  hauler: '#ffd166', // 货运
}
const ROLE_LABEL: Record<string, string> = {
  armed: '掠食者武装',
  industrial: '鲸盟采矿',
  armored: '甲壳重装',
  hauler: '货运',
}
/** 2026-09-16 补图批（页面上打 ★；此后新加的船改这张表或忽略即可） */
const NEW_BATCH = new Set([
  'sh-wh-a-frigate',
  'sh-wh-a-destroyer',
  'sh-wh-a-cruiser',
  'sh-wh-c-frigate',
  'sh-wh-c-destroyer',
  'sh-wh-c-cruiser',
  'sh-wh-d-frigate',
  'sh-wh-d-destroyer',
  'sh-wh-d-cruiser',
  'sh-wh-e-frigate',
  'sh-wh-e-destroyer',
  'sh-wh-e-carrier',
  'sh-wh-g-frigate',
  'sh-wh-g-destroyer',
  'sh-wh-g-cruiser',
  'sh-nautilus',
  'sh-megalodon',
  'sh-dunkleosteus',
])

interface Row {
  id: string
  name: string
  tier: number
  role: string
}

const ships = SHIPS.map(({ id, name, tier, role }) => ({ id, name, tier, role }))
const foes = FOE_SHIPS.map(({ id, name, family, hullClassTier }) => ({ id, name, fam: family, tier: hullClassTier }))
const ownDrones = new Set(ITEMS.filter(item => item.kind === 'drone').map(item => item.id))
const foeDrones = new Set(FOE_SHIPS.flatMap(ship => (ship.drones ?? []).map(slot => slot.drone.id)))
const droneItems = [...new Set([...ownDrones, ...foeDrones])].map(id => ({ id }))
const foeKeys = new Set(foes.filter(f => renderShape(FOE_SHIP_ART[f.id])).map(f => f.id))
const droneKeys = new Set(droneItems.filter(({ id }) => {
  const art = DRONE_MODELS[id]?.art
  return art !== DRONE_MODEL_FALLBACK.art && renderShape(art)
}).map(d => d.id))
const droneMissing = droneItems.filter(d => !droneKeys.has(d.id))

const FAM_LABEL: Record<string, string> = {
  A: '海盗',
  B: '拾荒',
  C: '异形',
  D: '守墓古舰',
  E: '泰坦巨构',
  G: '鱿烬亡军',
  H: '墨潮帮',
}

let missing = 0
const byRole = new Map<string, Row[]>()
for (const s of ships) {
  const list = byRole.get(s.role) ?? []
  list.push(s)
  byRole.set(s.role, list)
}

const sections: string[] = []
for (const role of ['armed', 'armored', 'hauler', 'industrial']) {
  const list = byRole.get(role)
  if (!list || list.length === 0) continue
  const cells = list.map((s) => {
    const inner = renderShape(SHIP_ART[s.id])
    if (!inner) {
      missing += 1
      return `<div class="cell is-miss"><div class="miss">缺形：${s.name}<span class="id">${s.id}</span></div></div>`
    }
    const star = NEW_BATCH.has(s.id) ? '<b class="star">★</b>' : ''
    return (
      `<div class="cell">` +
      `<svg viewBox="0 0 240 110" width="384" height="176" fill="none">` +
      `<g stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" style="color:${ROLE_ACCENT[role]}">${inner}</g>` +
      `</svg><div class="name">${star}${s.name}<span class="id">${s.id} · T${s.tier || '?'}</span></div></div>`
    )
  })
  sections.push(`<h2>${ROLE_LABEL[role] ?? role}（${list.length} 艘）</h2><div class="grid">${cells.join('')}</div>`)
}

const html = `<!doctype html><meta charset="utf-8"><title>舰船战斗图形总览 · ${ships.length} 艘</title>
<style>
 body{background:#0b0f16;color:#dfe7f2;font:13px/1.5 "Microsoft YaHei",sans-serif;margin:0;padding:18px}
 h1{font-size:16px;margin:0 0 4px}
 h2{font-size:13px;color:#9fb4cc;margin:18px 0 8px;border-left:3px solid #2c3e55;padding-left:8px}
 p{color:#8fa3bb;margin:0 0 6px}
 .grid{display:grid;grid-template-columns:repeat(2,1fr);gap:12px}
 .cell{background:#111823;border:1px solid #1e2a3a;border-radius:6px;padding:6px;display:flex;flex-direction:column;align-items:center}
 .cell.is-miss{border-color:#5a2a2a}
 .name{margin-top:2px;font-weight:700} .id{color:#7f93aa;font-weight:400;margin-left:6px;font-size:11px}
 .star{color:#ffd166;margin-right:4px}
 .miss{color:#ff7b6b;padding:36px}
 table.foe{border-collapse:collapse;font-size:12px}
 table.foe th,table.foe td{border:1px solid #1e2a3a;padding:3px 8px;text-align:left}
 table.foe th{color:#9fb4cc;font-weight:400}
 .ok{color:#6fd39a} .no{color:#ff7b6b;font-weight:700}
 /* 与 styles.css 的 .shipart-* 同款（本页自带一份，独立于应用样式） */
 .shipart-panel{stroke-width:1;opacity:.4;fill:none}
 .shipart-acc{stroke-width:1.6;fill:none}
 .shipart-accf{fill:currentColor;stroke:none}
 .shipart-volt{stroke:#5fd0ff;stroke-width:1.4;fill:none;opacity:.85}
 .shipart-volt-g{stroke:#8dff9e;stroke-width:1.5;fill:none;opacity:.9}
 .shipart-volt-i{stroke:#8fc7ff;stroke-width:1.5;fill:none;opacity:.9}
 .shipart-fill-g{fill:#8dff9e;stroke:none;opacity:.9}
 .shipart-fill-i{fill:#8fc7ff;stroke:none;opacity:.9}
</style>
<h1>舰船战斗图形总览 · ${ships.length} 艘（240×110 本地坐标 · 舰首朝右）</h1>
<p>★ = 2026-09-16 补图批。只画形，不含战斗布局、引擎尾焰与体量阶梯；族色件为固定色（C 巢群磷光绿 / D 陵墓冷青），主轮廓随舰种族色。</p>
${sections.join('')}
<h1 style="margin-top:26px">敌舰逐舰形 · ${foes.length} 条（2026-09-26）</h1>
<p>取战斗画面的逐舰图形登记表，核对每艘敌舰的 SVG 图形。</p>
<table class="foe"><tr><th>族</th><th>档</th><th>舰级 id</th><th>名称</th><th>逐舰形</th></tr>
${foes
  .map(
    (f) =>
      `<tr><td>${f.fam} ${FAM_LABEL[f.fam] ?? ''}</td><td>T${f.tier}</td><td>${f.id}</td><td>${f.name}</td>` +
      `<td class="${foeKeys.has(f.id) ? 'ok' : 'no'}">${foeKeys.has(f.id) ? '有' : '缺'}</td></tr>`,
  )
  .join('')}
</table>
<h1 style="margin-top:26px">无人机机型 · ${droneItems.length} 型（2026-09-26）</h1>
<p>核对玩家无人机物品和敌舰实际挂载机型，灰色占位图不计入已登记图形。</p>
<table class="foe"><tr><th>机型 id</th><th>机体资产</th></tr>
${droneItems
  .map(
    (d) =>
      `<tr><td>${d.id}</td><td class="${droneKeys.has(d.id) ? 'ok' : 'no'}">${droneKeys.has(d.id) ? '有' : '缺'}</td></tr>`,
  )
  .join('')}
</table>`

const out = join(ROOT, 'tools', '_ui-artifacts', 'shipart-preview.html')
const foeMissing = foes.filter((f) => !foeKeys.has(f.id))
if (CHECK_ONLY) {
  const empty = [
    ['玩家舰', ships.length], ['敌舰', foes.length],
    ['玩家无人机', ownDrones.size], ['敌舰挂载无人机', foeDrones.size],
  ].filter(([, count]) => count === 0).map(([name]) => name)
  if (empty.length) {
    console.error(`图形检查数据为空：${empty.join('、')}`)
    process.exit(1)
  }
  const bad = missing + foeMissing.length + droneMissing.length
  console.log(
    `敌舰逐舰形：${foes.length - foeMissing.length}/${foes.length} 有条目；玩家舰缺形 ${missing} 艘；` +
      `无人机机体：${droneItems.length - droneMissing.length}/${droneItems.length} 型已登记（玩家 ${ownDrones.size} 型，敌舰挂载 ${foeDrones.size} 型）` +
      (foeMissing.length ? `；敌舰缺：${foeMissing.map((f) => `${f.name}(${f.id})`).join('、')}` : '') +
      (droneMissing.length ? `；无人机缺：${droneMissing.map((d) => d.id).join('、')}` : ''),
  )
  if (bad > 0) {
    console.error(
      `❌ 图形契约不过：玩家舰缺形 ${missing} 艘 · 敌舰缺逐舰形 ${foeMissing.length} 条 · 无人机缺机体 ${droneMissing.length} 型`,
    )
    process.exit(1)
  }
  console.log('✅ 图形契约通过：玩家舰与敌舰逐舰形、无人机机体表均无缺漏。')
  process.exit(0)
}
mkdirSync(dirname(out), { recursive: true })
writeFileSync(out, html, 'utf8')
console.log(
  `已写出舰船图形总览：${out}（${ships.length} 艘，缺形 ${missing} 艘；敌舰 ${foes.length} 条，缺逐舰形 ${foeMissing.length} 条；` +
    `无人机 ${droneItems.length} 型，缺机体 ${droneMissing.length} 型）`,
)
