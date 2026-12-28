import { beforeAll, describe, expect, it } from 'vitest'
import { build } from 'esbuild'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import { buildSimContext, L10N } from '@whale/data'
import { createInitialState } from '../src/state'
import { addShipToFleet } from '../src/fleetBook'
import { startBattleFor, startFleetBattleFor, battleArcsFor } from '../src/combat'
import { pushBattleFx } from '../src/combatFx'
import { loadSaveFile, serializeSaveFile } from '../src/save'
import * as core from '../src/index'
import * as data from '@whale/data'

const root = new URL('../../../', import.meta.url)
let compiled = ''
beforeAll(async () => {
  const result = await build({
    entryPoints: [fileURLToPath(new URL('apps/desktop/src/renderer/src/features/combat/BattleScreen.tsx', root))],
    bundle: true, write: false, platform: 'node', format: 'cjs', jsx: 'transform',
    tsconfigRaw: { compilerOptions: { jsx: 'react' } },
    banner: { js: "var React = require('react');" }, external: ['react', 'lucide-react', '@carbon/icons-react', '@whale/core', '@whale/data'],
    plugins: [{ name: 'render-only-shell', setup(builder) {
      builder.onLoad({ filter: /[\\/]i18n[\\/]locale\.tsx$/ }, () => ({ loader: 'js', contents:
        'export const tr=globalThis.__tr; export const futureTr=tr; export const isEn=()=>false; export const cmdText=()=>""; export const mountNamesTextOf=(x)=>x??[]; export const logText=(x)=>x.text??"";' }))
      builder.onLoad({ filter: /[\\/]ui[\\/]Tooltip\.tsx$/ }, () => ({ loader: 'js', contents:
        'export const hoverTipProps=()=>({}); export const TIP_DELAY_MS=500;' }))
      builder.onLoad({ filter: /[\\/]features[\\/]combat[\\/]battleFit\.ts$/ }, () => ({ loader: 'js', contents: 'export const useBattleFit=()=>{};' }))
      // 渲染专项保留真实音效桥的Hook，不在Node夹具中加载Vite音频素材和浏览器播放器。
      builder.onLoad({ filter: /[\\/]game[\\/]audio[\\/]player\.ts$/ }, () => ({ loader: 'js', contents: 'export const playCue=()=>{};' }))
      builder.onLoad({ filter: /[\\/]game[\\/]audio[\\/]music\.ts$/ }, () => ({ loader: 'js', contents: 'export const rerollBgmVariant=()=>{};' }))
      builder.onLoad({ filter: /[\\/]game[\\/]audio[\\/]music\.ts$/ }, () => ({ loader: 'js', contents: 'export const rerollBgmVariant=()=>{};' }))
      builder.onLoad({ filter: /\.css$/ }, () => ({ loader: 'js', contents: '' }))
    } }],
  })
  compiled = result.outputFiles[0]!.text
})

type Node = { type: unknown; props: Record<string, any>; children: unknown[] }
function nodes(value: unknown): Node[] {
  if (Array.isArray(value)) return value.flatMap(nodes)
  if (!value || typeof value !== 'object' || !('children' in value)) return []
  const node = value as Node
  return [node, ...node.children.flatMap(nodes)]
}
function harness() {
  const slots: any[] = []
  let index = 0, now = 1000
  const frames = new Map<number, () => void>()
  let frameId = 0
  const window = {
    requestAnimationFrame(fn: () => void) { frames.set(++frameId, fn); return frameId },
    cancelAnimationFrame(id: number) { frames.delete(id) },
    setInterval: () => 1, addEventListener: () => {},
  }
  const layoutEffects: Array<() => void> = []
  const effects: Array<() => void> = []
  function schedule(queue: Array<() => void>, fn: () => void, deps?: unknown[]) {
    const at = index++
    const prev = slots[at] as unknown[] | undefined
    if (!prev || !deps || deps.some((v, i) => !Object.is(v, prev[i]))) queue.push(fn)
    slots[at] = deps
  }
  const react = {
    memo: (component: unknown) => component,
    createElement: (type: unknown, props: Record<string, any> | null, ...children: unknown[]) => ({ type, props: props ?? {}, children }),
    useRef: (value: unknown) => { const at = index++; return slots[at] ??= { current: value } },
    useState: (value: unknown) => { const at = index++; if (!(at in slots)) slots[at] = value; return [slots[at], (v: unknown) => { slots[at] = v }] },
    useMemo: (fn: () => unknown) => { index++; return fn() },
    useEffect: (fn: () => void, deps?: unknown[]) => schedule(effects, fn, deps),
    useLayoutEffect: (fn: () => void, deps?: unknown[]) => schedule(layoutEffects, fn, deps),
  }
  const module = { exports: {} as { BattleScreen: (props: unknown) => unknown } }
  const realRequire = createRequire(import.meta.url)
  runInNewContext(compiled, { module, exports: module.exports,
    __tr: (id: string, params?: Record<string, unknown>) => (L10N[id]?.zh ?? id).replace(/\{(\w+)\}/g, (s, k) => String(params?.[k] ?? s)),
    performance: { now: () => now }, console, process, window, setTimeout: () => 1, clearTimeout: () => {},
    require: (id: string) => id === 'react' ? react : id === '@whale/core' ? core : id === '@whale/data' ? data
      : id === 'lucide-react' || id === '@carbon/icons-react' || id.endsWith('layoutIcons') ? new Proxy({}, { get: (_, key) => String(key) }) : realRequire(id),
  })
  const ctx = buildSimContext(), state = createInitialState({ nowWallMs: 0, seed: 19 })
  state.shipId = addShipToFleet(state, 'sh-nautilus')
  const engine = { state, ctx, wormholeSpeedActive: () => 1, wormholeSpeedOptions: () => [] }
  const open = (startMs: number) => {
    const b = startBattleFor(engine.state, ctx, state.shipId, 'ano-training', startMs, 1000)!
    b.lastTickGameMs = startMs + 1000
    engine.state.expedition = { ...engine.state.expedition, active: true, phase: 'battle', anomalyId: 'ano-training', battle: b }
    return b
  }
  const render = (visible = true, simulationPaused = false) => {
    index = 0
    now += 10
    layoutEffects.length = effects.length = 0
    const tree = nodes(module.exports.BattleScreen({ engine, visible, simulationPaused, onToast: () => {}, onClose: () => {} }))
    expect(tree.some(n => String(n.props.className ?? '').includes('app-battle-screen'))).toBe(visible)
    return tree
  }
  function element() {
    let transform = '', writes = 0
    return { get writes() { return writes }, style: {
      get transform() { return transform },
      set transform(value: string) { writes++; transform = value },
    } }
  }
  let detach = () => {}
  function mount(visible = true, paused = false, box = element()) {
    const tree = render(visible, paused)
    detach()
    const craft = element()
    const layer = tree.find(n => n.props.className === 'app-bts-drones')
    const wing = tree.find(n => String(n.props.className).startsWith('app-bts-wing '))
    const unit = tree.find(n => n.props.className === 'app-bts-drone')
    if (visible) {
      expect(layer).toBeDefined()
      expect(unit).toBeDefined()
      layer!.props.ref.current = box
      unit!.props.ref(craft)
    }
    detach = () => {
      if (layer) layer.props.ref.current = null
      unit?.props.ref(null)
    }
    for (const effect of [...layoutEffects, ...effects]) effect()
    return { box, craft, wing: wing?.props.className as string, svg: nodes(unit).filter(n => n.type === 'path') }
  }
  function frame(ms = 16) {
    now += ms
    expect(frames.size).toBe(1)
    const pending = [...frames.values()]
    frames.clear()
    for (const fn of pending) fn()
  }
  const bolts = (tree: Node[]) => tree.filter(n => String(n.props.className ?? '').split(' ').includes('app-bts-bolt'))
  return { engine, ctx, open, render, bolts, mount, frame }
}

describe('实际战场渲染链换场与读档', () => {
  it('同一组件旧游标999→新场seq0仍产生弹道，旧弹道不串场', () => {
    const h = harness(), old = h.open(0)
    old.fxSeq = 999
    pushBattleFx(old, { atMs: 1000, side: 'me', tag: 'player', to: 'foe-0', type: 'kinetic', src: 'turret', hit: true })
    const oldTree = h.render()
    expect(h.bolts(oldTree)).toHaveLength(1)
    const fresh = h.open(5000)
    pushBattleFx(fresh, { atMs: 6000, side: 'me', tag: 'player', to: 'foe-0', type: 'plasma', src: 'laser', hit: true })
    const shots = h.bolts(h.render())
    expect(shots).toHaveLength(1)
    expect(shots[0]!.props.className).toContain('is-plasma')
    expect(shots[0]!.props.className).not.toContain('is-kinetic')
  })
  it('同场重载序号重排后继续产生新弹道，陈旧历史不重放', () => {
    const h = harness(), b = h.open(0)
    b.fxSeq = 999
    pushBattleFx(b, { atMs: 1000, side: 'me', tag: 'player', to: 'foe-0', type: 'kinetic', src: 'turret', hit: true })
    expect(h.bolts(h.render())).toHaveLength(1)
    h.engine.state = loadSaveFile(serializeSaveFile(h.engine.state, 0)).state
    const back = h.engine.state.expedition.battle!
    back.lastTickGameMs = 2000
    pushBattleFx(back, { atMs: 2000, side: 'foe', tag: 'foe-0', to: 'player', type: 'explosive', src: 'turret', hit: true })
    const shots = h.bolts(h.render())
    expect(shots).toHaveLength(1)
    expect(shots[0]!.props.className).toContain('is-explosive')
  })
  it('新机未放飞不画机群，出击数由真实core视图提供', () => {
    const h = harness()
    h.engine.state.fleet[h.engine.state.shipId]!.droneLoad = { 'drone-scout': 2 }
    const b = h.open(0)
    const view = battleArcsFor(h.engine.state, h.ctx)!
    expect(view.myUnits[0]!.drones[0]).toMatchObject({ count: 2, deployed: 0 })
    expect(h.render().filter(n => n.props.className === 'app-bts-drone')).toHaveLength(0)
    for (const pool of Object.values(b.dronePools!)) pool.launched = true
    expect(battleArcsFor(h.engine.state, h.ctx)!.myUnits[0]!.drones[0]!.deployed).toBe(2)
    expect(h.render().filter(n => n.props.className === 'app-bts-drone')).toHaveLength(2)
  })
  it('同场最小化再展开，静止母舰和常驻哨戒机在重挂首帧归位，后续同值不重写', () => {
    const h = harness()
    h.engine.state.fleet[h.engine.state.shipId]!.droneLoad = { 'drone-sentry': 1 }
    const b = h.open(0)
    for (const pool of Object.values(b.dronePools!)) pool.launched = true
    const first = h.mount()
    h.frame()
    expect(first.box.style.transform).toMatch(/^translate3d\(/)
    expect(first.craft.style.transform).toContain('translate3d(30.0px, -22.0px, 0)')
    for (const paused of [false, true]) {
      h.mount(false, paused)
      h.frame(2000)
      const back = h.mount(true, paused)
      expect(back.box.style.transform).toBe(first.box.style.transform)
      expect(back.craft.style.transform).toBe(first.craft.style.transform)
      h.frame()
      expect([back.box.writes, back.craft.writes]).toEqual([1, 1])
    }
  })
  it('容器保留，单架哨戒机同键换节点也写入位置', () => {
    const h = harness()
    h.engine.state.fleet[h.engine.state.shipId]!.droneLoad = { 'drone-sentry': 1 }
    const b = h.open(0)
    for (const pool of Object.values(b.dronePools!)) pool.launched = true
    const first = h.mount()
    h.frame()
    const next = h.mount(true, false, first.box)
    expect(next.craft.style.transform).toBe(first.craft.style.transform)
    h.frame()
    expect([first.box.writes, first.craft.writes, next.craft.writes]).toEqual([1, 1, 1])
  })
  it('飞行途中暂停重挂保留出击位置，恢复后续飞，最小化期间自然过期的出击不重播', () => {
    const h = harness()
    h.engine.state.fleet[h.engine.state.shipId]!.droneLoad = { 'drone-scout': 1 }
    const b = h.open(0)
    for (const pool of Object.values(b.dronePools!)) pool.launched = true
    pushBattleFx(b, { atMs: 1000, side: 'me', tag: 'player', to: 'foe-0', type: 'kinetic', src: 'drone', artId: 'drone-scout', hit: true })
    h.mount()
    h.frame(110)
    const paused = h.mount(true, true)
    expect(paused.craft.style.transform).toMatch(/^translate3d\(/)
    h.frame(3000)
    const back = h.mount(true, true)
    expect(back.wing).toContain('is-out')
    expect(back.craft.style.transform).toBe(paused.craft.style.transform)
    const resumed = h.mount()
    h.frame(100)
    expect(resumed.craft.style.transform).not.toBe('')
    expect(resumed.craft.style.transform).not.toBe(paused.craft.style.transform)
    h.mount(false)
    h.frame(2000)
    expect(h.mount().wing).toContain('is-deck')
  })
  it('只有敌方墨潮重袭机时使用实机轮廓，重挂恢复容器和敌机坐标', () => {
    const h = harness(), b = h.open(0)
    const tag = Object.values(b.units).find(u => u.side === 'foe')!.tag
    const artId = 'foe-drone-h-heavy'
    b.foeDronePools = { [tag]: [{ artId, s: 1, a: 1, h: 1, evasion: 0, alive: true }] }
    pushBattleFx(b, { atMs: 1000, side: 'foe', tag, to: 'player', type: 'explosive', src: 'drone', artId, hit: true })
    const first = h.mount()
    h.frame(600)
    expect(first.svg.some(n => n.props.d.includes('L-1 -8'))).toBe(true)
    h.mount(false)
    h.frame(20)
    const back = h.mount()
    h.frame()
    expect(first.craft.style.transform).toContain('scaleX(-1)')
    expect(back.box.style.transform).toBe(first.box.style.transform)
    expect(back.craft.style.transform).toBe(first.craft.style.transform)
  })
  it('密集模式玩家容器按舰体定宽，不被更宽血条撑偏锚点', () => {
    const h = harness(), state = h.engine.state
    const ids = [state.shipId, ...Array.from({ length: 4 }, () => addShipToFleet(state, 'sh-falconet'))]
    const battle = startFleetBattleFor(state, h.ctx, ids, 'ano-training')!
    battle.lastTickGameMs = 1000
    state.expedition = { ...state.expedition, active: true, phase: 'battle', anomalyId: 'ano-training', battle }
    const columns = h.render().filter(node => String(node.props.className ?? '').split(' ').includes('is-me')
      && typeof node.props['data-tag'] === 'string')
    expect(columns).toHaveLength(ids.length)
    for (const column of columns) {
      const sprite = column.children.find(child => child && typeof child === 'object'
        && 'props' in child && typeof (child as Node).props.size === 'number') as Node
      expect(sprite).toBeDefined()
      expect(column.props.style.width).toBe(sprite.props.size)
    }
  })
  it('紧凑界面保持同源演出单点，复位在舰位计算之前', () => {
    const source = readFileSync(new URL('apps/desktop/src/renderer/src/features/combat/BattleScreen.tsx', root), 'utf8')
    expect(source.indexOf('battleFxArrivals(fxCursorRef.current, battle)')).toBeLessThan(source.indexOf('const foeAliveTags'))
    expect(source).toContain('droneSortieRef.current.clear()')
    expect(source).toContain('blinkRef.current.clear()')
    expect(source).toContain('popupsRef.current = []')
    expect(source).not.toContain('{arcs.me.map((w, wi) => (')
  })
})
