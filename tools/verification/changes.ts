import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { lstatSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

export function git(root: string, ...args: string[]) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
}

export function paths(root: string, ...args: string[]) {
  return git(root, ...args, '-z', '--', '.', ':(exclude)content-csv/**').split('\0').filter(Boolean)
}

export function resolveCommit(root: string, ref: string) {
  if (!ref || ref.startsWith('-')) throw new Error('请提供有效的基线提交')
  return git(root, 'rev-parse', '--verify', '--end-of-options', ref + '^{commit}').trim()
}

const unique = (files: string[]) => [...new Set(files)].sort()

export function changes(root: string, ref?: string, integration = false) {
  const head = resolveCommit(root, 'HEAD')
  const diff = (from: string, ...to: string[]) => paths(root, 'diff', '--name-only', '--no-renames', from, ...to)
  const local = unique([...diff(head), ...paths(root, 'diff', '--name-only', '--cached', '--no-renames'),
    ...paths(root, 'ls-files', '--others', '--exclude-standard')])
  let base = ref === undefined ? head : resolveCommit(root, ref)
  if (ref === undefined && (integration || !local.length) &&
      git(root, 'branch', '--list', '--format=%(refname)', 'main').trim()) {
    base = git(root, 'merge-base', head, 'refs/heads/main').trim()
  }
  const files = base === head ? local : unique([...diff(base, head), ...local])
  return { head, base, local, files }
}

export type Changes = ReturnType<typeof changes>

export function fingerprint(root: string, change: Changes) {
  const hash = createHash('sha256')
  hash.update(JSON.stringify([change, process.version, process.platform, process.arch, process.env.npm_config_user_agent, process.env.NODE_ENV, process.env.NODE_OPTIONS]))
  for (const name of [...change.local, 'node_modules/.package-lock.json']) {
    const file = join(root, name)
    const info = lstatSync(file, { throwIfNoEntry: false })
    hash.update(JSON.stringify([name, info?.mode]))
    if (!info) continue
    if (!info.isFile()) return undefined
    hash.update(createHash('sha256').update(readFileSync(file)).digest())
  }
  return hash.digest('hex')
}
