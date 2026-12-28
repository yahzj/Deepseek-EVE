import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { PLANET_TEXT_IDS, createInitialState } from '../src/index'
import { L10N, buildSimContext } from '@whale/data'
import { ROOT } from './helpers/save-shell'
import { isLocalDebugOrigin } from '../src/debugGate'

function gate(protocol: string, hostname: string, debug: string, test: string) {
  const source = readFileSync(resolve(ROOT, 'apps/desktop/src/renderer/src/game/debugFlag.ts'), 'utf8').replace(/^import.*$/gm, '')
  const scope = { exports: {} as Record<string, () => boolean>, isLocalDebugOrigin,
    location: { protocol, hostname }, localStorage: { getItem: (key: string) => key === 'whale-idle:debug' ? debug : key === 'whale-idle:planetary-test' ? test : null } }
  runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, scope)
  return scope.exports.planetaryEnabled!()
}
describe('星球本机门禁与界面双语', () => {
  it('自建站与官方 Pages 游戏路径都开放空间站与作业药，且不放开调试权限', () => {
    const source = readFileSync(resolve(ROOT, 'apps/desktop/src/renderer/src/game/debugFlag.ts'), 'utf8').replace(/^import.*$/gm, '')
    const location = new URL('https://game.bajibaji.party:7777/')
    const scope = { exports: {} as Record<string, () => boolean>, location, isLocalDebugOrigin, URLSearchParams }
    runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, scope)
    const api = scope.exports
    for (const url of ['https://game.bajibaji.party:7777/', 'https://yahzj.github.io/Deepseek-EVE/', 'https://yahzj.github.io/Deepseek-EVE/index.html']) {
      location.href = url
      for (const search of ['', '?station-preview=0', '?station-preview=1']) {
        location.search = search
        expect([api.initializeStationPreview(), api.stationPreviewEnabled()]).toEqual([true, true])
        expect([api.debugAllowed(), api.debugEnabled(), api.planetaryEnabled(), api.futureWormholeEnabled()]).toEqual([false, false, false, false])
      }
    }
    for (const origin of [
      'http://game.bajibaji.party:7777', 'https://game.bajibaji.party:8443', 'https://game.bajibaji.party.example:7777',
      'https://yahzj.github.io', 'https://yahzj.github.io/Deepseek-EVE-copy', 'https://example.github.io/Deepseek-EVE',
      'http://yahzj.github.io/Deepseek-EVE', 'https://yahzj.github.io.example/Deepseek-EVE',
    ]) {
      location.href = origin + '/?station-preview=1'
      expect([api.initializeStationPreview(), api.stationPreviewEnabled()]).toEqual([false, false])
    }
  })

  it('空间站独立开关只在回环地址生效，无法打开星球、调试菜单或未来虫洞', () => {
    const source = readFileSync(resolve(ROOT, 'apps/desktop/src/renderer/src/game/debugFlag.ts'), 'utf8').replace(/^import.*$/gm, '')
    const storage = new Map<string, string>()
    const location = { protocol: 'https:', hostname: 'localhost', search: '?station-preview=1' }
    const scope = { exports: {} as Record<string, () => boolean>, location, isLocalDebugOrigin, URLSearchParams,
      localStorage: { getItem: storage.get.bind(storage), setItem: storage.set.bind(storage), removeItem: storage.delete.bind(storage) } }
    runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, scope)
    const api = scope.exports
    expect(api.initializeStationPreview()).toBe(true)
    location.search = ''
    expect(api.stationPreviewEnabled()).toBe(true)
    expect([api.planetaryEnabled(), api.debugEnabled(), api.futureWormholeEnabled()]).toEqual([false, false, false])
    location.search = '?station-preview=1'
    for (const hostname of ['game.bajibaji.party', 'yahzj.github.io', '123.207.188.192', '192.168.0.1', 'localhost.example']) {
      location.hostname = hostname
      expect(api.initializeStationPreview()).toBe(false)
      expect(api.stationPreviewEnabled()).toBe(false)
    }
    location.hostname = '127.0.0.1'
    location.search = '?station-preview=0'
    expect(api.initializeStationPreview()).toBe(false)
    expect(storage.size).toBe(0)
    location.search = ''
    expect(api.stationPreviewEnabled()).toBe(false)
  })
  it.each([
    ['http:', '127.0.0.1', '1', '1', true], ['http:', 'localhost', '1', '', true],
    ['http:', 'localhost', 'true', '', true],
    ['http:', 'localhost', '', '1', false], ['https:', 'game.example.com', '1', '1', false],
    ['file:', '', '1', '1', false],
  ])('本机实验限定 %s/%s', (protocol, host, debug, test, expected) => {
    expect(gate(protocol as string, host as string, debug as string, test as string)).toBe(expected)
  })
  it('关闭时命令不改变新旧状态，未知调用无免费材料', () => {
    const source = readFileSync(resolve(ROOT, 'apps/desktop/src/renderer/src/game/planetaryCommands.ts'), 'utf8')
    const scope = { exports: {} as { runPlanetaryCommand: (state: unknown, ctx: unknown, action: string, args: unknown[]) => unknown },
      require: (name: string) => name === './debugFlag' ? { planetaryEnabled: () => false } : {} }
    runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, scope)
    const state = createInitialState({ seed: 7, nowWallMs: 0 }), before = structuredClone(state)
    expect(scope.exports.runPlanetaryCommand(state, buildSimContext(), 'discover', ['planet-prototype-small'])).toEqual({ ok: false, reason: 'entry-blocked' })
    expect(state).toEqual(before)
  })
  it('星系窗口由本机事件打开，不创建或跳转虚假一级页', () => {
    const app = readFileSync(resolve(ROOT, 'apps/desktop/src/renderer/src/App.tsx'), 'utf8')
    const shell = readFileSync(resolve(ROOT, 'apps/desktop/src/renderer/src/ui/AppShell.tsx'), 'utf8')
    expect(app).toContain('debugNavItems={DEBUG_NAV_ITEMS}')
    expect(app).toContain("window.addEventListener('whale-planetary-open', open)")
    expect(app).toContain("window.removeEventListener('whale-planetary-open', open)")
    expect(app).toContain('if (planetaryEnabled()) setPlanetOpen(true)')
    expect(shell.match(/onClick=\{\(\) => item\.onSelect \? item\.onSelect\(\) : changePage\(item\.key as PageKey\)\}/g)).toHaveLength(2)
    expect(shell).toContain("readDebugEnabled() ? DEBUG_NAV_ITEMS : []")
    expect(app).not.toContain("| 'stellar'")
  })
  it('面板使用的静态语义都有唯一表译文，未接上条目不伪装成未知', () => {
    const source = readFileSync(resolve(ROOT, 'apps/desktop/src/renderer/src/panels/PlanetaryPanel.tsx'), 'utf8')
    const ast = ts.createSourceFile('PlanetaryPanel.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
    const missing: string[] = []
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'pt'
        && node.arguments[0] && ts.isStringLiteral(node.arguments[0])) {
        const id = PLANET_TEXT_IDS[node.arguments[0].text]
        if (!id || !L10N[id]?.zh || !L10N[id]?.en) missing.push(node.arguments[0].text)
      }
      ts.forEachChild(node, visit)
    }
    visit(ast)
    expect([...new Set(missing)]).toEqual([])
    expect(source).not.toContain("tr('ui.planet.")
  })
})
