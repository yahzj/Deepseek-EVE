import { afterEach, describe, expect, it, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { changes, fingerprint } from '../../../tools/verification/changes'
import { plan } from '../../../tools/verification/plan'
import { execute, verify } from '../../../tools/verification/run'
import { inspectData } from '../../../tools/data-quick-check'

const prefix = join(tmpdir(), 'whale-tier-')
const dirs: string[] = []
function temp() {
  const dir = mkdtempSync(prefix)
  dirs.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    if (!resolve(dir).startsWith(resolve(prefix)) || dirname(dir) !== tmpdir()) throw new Error(dir)
    rmSync(dir, { recursive: true, force: true })
  }
})

const table = 'packages/data/src/static/items.json'
const scope = 'packages/core/src/shipyard.ts'
const station = 'packages/core/src/playerStation/supply.ts'
describe('按实际影响安排检查', () => {
  it.each([
    [['README.md'], 'T0-docs'], [['docs/readme.md'], 'T0-docs'], [['x.css'], 'T0-style'],
    [[table], 'T0-data'], [[table, 'packages/data/src/static/market.json'], 'T1'],
    [['x.css', '文档.md'], 'T1'], [[station], 'T1'], [['other.xyz'], 'T1'],
    [[scope, station], 'T2'], [['tools/verification/changes.ts'], 'T2'],
    [['tools/domain-scope-check.ts'], 'T2'], [['tools/player-station-game/smoke.cjs'], 'T2'],
    [['packages/core/tsconfig.json'], 'T2'], [['AGENTS.md'], 'T2'],
  ] as [string[], string][])('%j 判为 %s', (files, expected) => {
    expect(plan(files, {}).tier).toBe(expected)
  })
  it('强制升档不能横跳或绕过快检，非数值变动升级', () => {
    expect(plan(['x.css'], { tier: 'T0-docs' }).checks).toEqual(['ui:rot-check'])
    expect(plan([table], {}, false).tier).toBe('T1')
    expect(plan([scope], { tier: 'T0-style' }).tier).toBe('T1')
    expect(plan(['x.md'], { tier: 'T2' }).checks).toContain('arch:guard')
    expect(() => plan([], { tier: 'constructor' })).toThrow()
  })
  it('开发只跑受影响专项，活动栏和音频仍触发既有合同', () => {
    const selection = plan([station], { test: ['station-body', 'station-body'] })
    expect(selection.tests).toEqual(['station-body'])
    expect(selection.checks).toContain('targeted')
    expect(selection.checks).not.toContain('core')
    expect(selection.checks).not.toContain('station:browser')
    expect(plan(['apps/desktop/src/renderer/src/panels/ActivityBar.tsx'], {}).checks).toContain('exchange:check')
    const audio = plan(['apps/desktop/src/renderer/src/game/audio/fx.ts'], {})
    expect(audio.checks).toEqual(expect.arrayContaining(['exchange:check', 'audio:check', 'audio:loop-check']))
    expect(() => plan([], { test: ['--passWithNoTests'] })).toThrow()
  })
  it('验收跑整库替代专项，浏览器只安排一次，干净树仍需整库和构建', () => {
    const all = plan([station, 'tools/player-station-game/preview.cjs'], { final: true, test: ['station-body'], station: true })
    expect(all.checks).toEqual(expect.arrayContaining(['arch:guard', 'scope:check', 'save:migrate', 'save:roundtrip-audit', 'core', 'build', 'station:browser']))
    expect(all.checks).not.toContain('targeted')
    expect(new Set(all.checks).size).toBe(all.checks.length)
    const other = plan([], { final: true }).checks
    expect(other).toEqual(expect.arrayContaining(['core', 'build']))
    expect(other).not.toContain('station:browser')
    expect(plan(['tools/player-station-game/README.md'], { final: true }).checks).not.toContain('station:browser')
    expect(plan(['tools/player-station-game/smoke.cjs'], { final: true }).checks).toContain('station:browser')
  })
})

function repo() {
  const root = temp()
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid',
    '-c', 'commit.gpgsign=false', ...args], { cwd: root, windowsHide: true, encoding: 'utf8' }).trim()
  const write = (path: string, body: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), body)
  }
  git('init', '-q', '-b', 'main')
  write('base.md', 'a')
  write(table, JSON.stringify({ groups: { raw: [{ id: 'ore', value: 2, slots: [1] }] } }))
  git('add', '.')
  git('commit', '-qm', 'base')
  git('switch', '-qc', 'work')
  return { root, git, write }
}

it('提交后从合入基线找回变更，覆盖改名两端、暂存、工作区与中文新文件', () => {
  const { root, write, git } = repo()
  git('mv', 'base.md', '改名.md')
  write(station, 'a')
  git('add', '.')
  git('commit', '-qm', 'feature')
  const auto = changes(root)
  expect(auto.base).toEqual(git('rev-parse', 'main'))
  expect(auto.files).toEqual(['base.md', station, '改名.md'])
  write(scope, 'stage')
  git('add', scope)
  write('改名.md', 'work')
  write('有 空格.md', 'aaa')
  const all = changes(root, 'main')
  expect(changes(root, undefined, true)).toEqual(all)
  expect(all.files).toEqual(['base.md', scope, station, '改名.md', '有 空格.md'].sort())
  const key = fingerprint(root, all)
  write('有 空格.md', 'bbb')
  expect(fingerprint(root, changes(root, 'main'))).not.toBe(key)
  expect(() => changes(root, 'badref')).toThrow()
  expect(() => changes(root, '--help')).toThrow()
}, 20000)

it('数据快检从指定提交读取旧表，识别物品 id、嵌套数量和新增字段', () => {
  const { root, git, write } = repo()
  const set = (value: unknown) => write(table, JSON.stringify({ groups: { raw: [value] } }))
  set({ id: 'ore', value: 2, slots: [3] })
  git('commit', '-qam', 'numbers')
  const check = () => inspectData(root, changes(root, 'main').base, table)
  expect(check()).toMatchObject({ notes: ['ore.slots [1] → [3]'], warnings: [], errors: [] })
  set({ id: 'ore', value: 2, slots: [3], added: true })
  expect(check().warnings.length).toBeGreaterThan(0)
  set({ id: 'other', value: 2, slots: [3] })
  expect(check().warnings.length).toBeGreaterThan(0)
}, 20000)

it('只复用同输入的成功静态检查，强制重跑、失败、变更和验收项目均不跳过', async () => {
  const file = join(temp(), 'last.json')
  let key = 'v1'
  const run = vi.fn(async (_name: string) => {})
  const doIt = (force = false) => verify(['typecheck', 'core', 'build'], file, () => key, run, force)
  await doIt()
  expect(await doIt()).toEqual({ executed: 2, reused: 1 })
  expect(run.mock.calls.slice(-2)).toEqual([['core'], ['build']])
  key = 'v2'
  expect((await doIt()).reused).toBe(0)
  run.mockRejectedValueOnce(new Error('broken'))
  await expect(doIt(true)).rejects.toThrow('broken')
  expect((await doIt()).reused).toBe(0)
  run.mockImplementationOnce(async () => { key = 'v3' })
  await expect(doIt()).rejects.toThrow('发生变化')
  expect((await doIt()).reused).toBe(0)
})

it('合入后兼容性回归保护实际工作区哈希，源码被改写时不写入通过缓存', async () => {
  const { root, git, write } = repo()
  const source = 'apps/desktop/src/renderer/src/features/combat/useBattleLifecycle.tsx'
  write(source, 'before\n')
  git('add', source)
  git('commit', '-qm', 'compatibility source')
  const key = fingerprint(root, changes(root, 'main'))
  const cache = join(temp(), 'last.json')
  const run = vi.fn(async (name: string) => {
    expect(name).toBe('targeted')
    write(source, 'after\n')
  })

  await expect(verify(['targeted'], cache, () => fingerprint(root, changes(root, 'main')), run, true, key))
    .rejects.toThrow('工作区哈希发生变化')
  expect(run).toHaveBeenCalledWith('targeted')
  expect(JSON.parse(readFileSync(cache, 'utf8'))).toEqual({})
})

it('浏览器与整库独立运行，前置失败不能继续同一分支，等待另一分支收尾后才返回失败', async () => {
  const ran: string[] = []
  await expect(execute(['core', 'build', 'station:build', 'station:browser'], async name => {
    ran.push(name)
    if (name === 'station:build') throw new Error('web failed')
  })).rejects.toThrow('web failed')
  expect(ran).toEqual(['core', 'station:build', 'build'])
})
