import { classifyScope } from '../domain-scope-check'
import { isQuickTable } from '../data-quick-check'

const ranks = { 'T0-data': 0, 'T0-docs': 0, 'T0-style': 0, T1: 1, T2: 2 }
export type Tier = keyof typeof ranks
export type Options = { tier?: string; final?: boolean; station?: boolean; test?: string[] }

const rules = /^(?:AGENTS\.md|\.gitignore|\.github\/|docs\/(?:development-conventions(?:-changelog)?|catalog)\.md|tools\/(?:verification\/|(?:change-tier|domain-scope-check|exchange-pvp-acceptance|docs-index|[^/]+-guard|[^/]+-check)\.(?:ts|cjs|mjs)|player-station-game\/.*\.cjs))/
const config = /(?:^|\/)(?:package(?:-lock)?\.json|tsconfig[^/]*\.json|announcements\.ts)$/
const exchange = /^(?:apps\/desktop\/(?:src\/renderer\/src\/(?:features\/exchange\/|game\/audio\/|assets\/sfx\/exchange-|panels\/ActivityBar\.tsx)|tests\/exchange-)|tools\/exchange-|\.github\/workflows\/publish\.yml)/
const station = /^(?:tools\/player-station-game\/.*\.(?:cjs|ts)$|apps\/desktop\/src\/renderer\/src\/features\/stations\/|packages\/(?:core|data)\/src\/(?:playerStation|saveBodyFleet)|packages\/core\/tests\/(?:player-station-|station-))/
const save = /^packages\/core\/src\/(?:save|persistence\/|state\.ts|playerStation\/gameSave)/

export function tierOf(file: string): Tier {
  if (rules.test(file) || config.test(file)) return 'T2'
  if (isQuickTable(file)) return 'T0-data'
  if (/\.(md|mdx|txt)$/i.test(file)) return 'T0-docs'
  if (/\.(css|scss|less)$/i.test(file)) return 'T0-style'
  return 'T1'
}

export function plan(files: string[], options: Options, numeric = true) {
  const tiers = new Set(files.map(tierOf))
  const { byDomain } = classifyScope(files)
  const highRisk = byDomain.size > 1 || byDomain.has('市场与经济')
  const detected: Tier = tiers.has('T2') || highRisk ? 'T2'
    : tiers.has('T1') || tiers.size !== 1 || (tiers.has('T0-data') && (!numeric || files.length > 1)) ? 'T1'
    : tierOf(files[0])
  if (options.tier !== undefined && !Object.hasOwn(ranks, options.tier)) throw new Error('未知档位 ' + options.tier)
  const forced = options.tier as Tier | undefined
  const tier: Tier = options.final ? 'T2' : forced && ranks[forced] > ranks[detected] ? forced : detected
  const tests = [...new Set(options.test ?? [])]
  if (tests.some(t => !t || t.startsWith('-'))) throw new Error('--test 仅接受测试文件名或路径片段')
  const checks = new Set<string>()
  const add = (...names: string[]) => names.forEach(name => checks.add(name))
  if (files.some(f => f.startsWith('docs/') || f === 'AGENTS.md')) add('docs:index')
  if (tier === 'T0-data') add('data:quick')
  if (tier === 'T0-style') add('ui:rot-check')
  if (tier === 'T1' || tier === 'T2') {
    add('typecheck', 'content:check', 'l10n:check', 'ui:rot-check', 'boot:check')
    if (tier === 'T2') add('arch:guard', 'scope:check')
    if (files.some(f => exchange.test(f))) add('exchange:check')
    if (files.some(f => f.startsWith('apps/desktop/src/renderer/src/game/audio/'))) add('audio:check', 'audio:loop-check')
  }
  const browser = options.station || (options.final && files.some(f => station.test(f)))
  if (files.some(f => save.test(f)) || browser) add('save:migrate', 'save:roundtrip-audit')
  if (options.final) add('core', 'build')
  else if (tests.length) add('targeted')
  if (browser) add('station:build', 'station:fixture', 'station:transport', 'station:browser')
  return { detected, tier, tests: options.final ? [] : tests, checks: [...checks] }
}
