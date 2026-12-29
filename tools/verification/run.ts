import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { availableParallelism } from 'node:os'

const reusable = new Set(['docs:index', 'typecheck', 'content:check', 'l10n:check', 'ui:rot-check', 'boot:check', 'arch:guard', 'scope:check'])

export function previous(file: string, key?: string): string[] {
  if (!key) return []
  try {
    const result = JSON.parse(readFileSync(file, 'utf8'))
    return result.key === key && Array.isArray(result.passed)
      ? result.passed.filter((s: unknown) => typeof s === 'string' && reusable.has(s)) : []
  } catch { return [] }
}

export function assertWorkspaceStable(snapshot: () => string | undefined, expected: string | undefined, phase: string) {
  if (snapshot() !== expected) {
    throw new Error(`验证期间工作区哈希发生变化（${phase}），请重新验证`)
  }
}

export async function execute(checks: string[], run: (name: string) => Promise<void>,
    guard?: (phase: string) => void) {
  const checkedRun = async (name: string) => {
    guard?.(`开始 ${name}`)
    await run(name)
    guard?.(`结束 ${name}`)
  }
  const branch = async (list: string[]) => {
    for (const name of list) await checkedRun(name)
  }
  const late = (name: string) => name === 'core' || name === 'build' || name.startsWith('station:')
  await branch(checks.filter(name => !late(name)))
  const settled = await Promise.allSettled([
    branch(checks.filter(name => name === 'core' || name === 'build')),
    branch(checks.filter(name => name.startsWith('station:'))),
  ])
  for (const result of settled) if (result.status === 'rejected') throw result.reason
}

export async function verify(checks: string[], file: string, snapshot: () => string | undefined,
    run: (name: string) => Promise<void>, force: boolean, key = snapshot()) {
  const passed = new Set(force ? [] : previous(file, key))
  const pending = checks.filter(name => !passed.has(name))
  const reused = checks.filter(name => passed.has(name))
  if (reused.length) console.log('本工作区同一版本已通过，复用 ' + reused.join('、'))
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, '{}')
  const guard = (phase: string) => assertWorkspaceStable(snapshot, key, phase)
  guard('整批开始')
  await execute(pending, run, guard)
  guard('整批结束')
  if (key) writeFileSync(file, JSON.stringify({ key, passed: [...new Set([...passed, ...pending.filter(name => reusable.has(name))])] }))
  return { executed: pending.length, reused: reused.length }
}

export function runner(root: string, base: string, jobs: number, tests: string[]) {
  const npmCli = process.env.npm_execpath || join(dirname(process.execPath), 'node_modules/npm/bin/npm-cli.js')
  let output = ''
  return async (name: string) => {
    const started = Date.now()
    if (name === 'station:build') output = mkdtempSync(join(root, 'tools/_ui-artifacts/verify/station-'))
    const dist = join(output, 'web')
    const station = 'tools/player-station-game/'
    const nodeTasks: Record<string, string[]> = {
      'station:build': ['node_modules/vite/bin/vite.js', 'build', '--config', station + 'vite.config.ts', '--outDir', dist],
      'station:fixture': ['-r', 'tsx/cjs', station + 'generate-transport.ts'],
      'station:transport': ['-r', 'tsx/cjs', station + 'generate-transport.ts', '--smoke'],
      'station:browser': [station + 'smoke.cjs', '--dist', dist, '--all', '--jobs=' + jobs],
      targeted: [join(root, 'node_modules/vitest/vitest.mjs'), 'run', ...tests, '--maxWorkers=4', '--minWorkers=1'],
    }
    const args = name === 'core' ? ['test', '-w', '@whale/core', '--', '--maxWorkers=' + Math.min(8, availableParallelism()), '--minWorkers=1']
      : name === 'docs:index' ? [name, '--', '--check']
      : name === 'scope:check' ? [name, '--', '--base=' + base]
      : [name]
    const invocation = nodeTasks[name] ? [process.execPath, ...nodeTasks[name]]
      : existsSync(npmCli) ? [process.execPath, npmCli, 'run', ...args] : ['npm', 'run', ...args]
    console.log('\n▶ ' + (nodeTasks[name] ? 'node ' + nodeTasks[name].join(' ') : 'npm run ' + args.join(' ')))
    await new Promise<void>((resolve, reject) => {
      const child = spawn(invocation[0], invocation.slice(1), {
        cwd: name === 'targeted' ? join(root, 'packages/core') : root, windowsHide: true, stdio: 'inherit',
        env: name.startsWith('station:') ? { ...process.env, WHALE_STATION_FIXTURE_DIR: output } : process.env,
      })
      child.on('error', reject)
      child.on('close', (code, signal) => code === 0 ? resolve() : reject(new Error(name + ' 失败，退出状态 ' + (code ?? signal))))
    })
    console.log('✓ ' + name + ' 通过，用时 ' + ((Date.now() - started) / 1000).toFixed(1) + ' 秒')
  }
}
