const { spawnSync } = require('node:child_process')
const { existsSync, readFileSync } = require('node:fs')
const path = require('node:path')

const root = path.resolve(__dirname, '..')
const backend = path.resolve(process.env.EXCHANGE_GO_ROOT || path.join(root, '..', 'deepseek-EVE-Background', 'exchange-server-go'))
const names = [
  'TestExchangeAssetConservation',
  'TestExchangeSettlementIdempotency',
  'TestReferenceHistoryNeverTouchesLiveMarket',
  'TestPoolFractionalBuySellConservesAssetsAndReplaysOnce',
  'TestPoolTradeRollbackKeepsReserveAndAccountUnchanged',
  'TestBackfillReserveFundsAIFromSharesAndCash',
  'TestPoolFractionalHoldingsSurviveRestart',
  'TestPoolDeepLiquidityAndFractionalDuelFee',
  'TestDuelFeeRollsBackAndSurvivesRestart',
  'TestPoolHTTPContractAndReplay',
  'TestPoolMarketAcceptsLateGameWallet',
  'TestPoolStressAcrossTenHundredAndThousandPlayers',
  'TestExchangeZeroFees',
  'TestExchangeSameTierMatch',
  'TestExchangeSmallStakeBackfill',
  'TestExchangeBalancedAI',
  'TestExchangeTierQuoteProtection',
  'TestExchangeLegacyPoolRestart',
  'TestExchangeTopTierMovesBeforeAI',
  'TestExchangeNewcomerLiquidity',
  'TestExchangeBackfillBatch',
  'TestExchangeBackfillAtomic',
]
const mode = process.argv[2] || 'all'

function run(cwd, file, args) {
  const result = spawnSync(file, args, { cwd, encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024 })
  if (result.error) throw result.error
  if (result.stderr) process.stderr.write(result.stderr)
  if (result.status !== 0) {
    if (file === 'go') {
      for (const line of result.stdout.trim().split(/\r?\n/)) {
        try {
          const event = JSON.parse(line)
          if (event.Action === 'output') process.stderr.write(event.Output)
        } catch {
          process.stderr.write(line + '\n')
        }
      }
    } else process.stderr.write(result.stdout)
    throw new Error(`${file} 检查未通过，退出码 ${result.status}`)
  }
  return result.stdout
}

function ledger() {
  const mod = path.join(backend, 'go.mod')
  if (!existsSync(mod) || !/^module whale-server-go\s/m.test(readFileSync(mod, 'utf8'))) {
    throw new Error('请将 EXCHANGE_GO_ROOT 指向后台仓的 exchange-server-go。未执行资产与重复结算检查。')
  }
  const output = run(backend, 'go', ['test', '-mod=readonly', '-count=1', '-json', './internal/exchange', '-run', '^(' + names.join('|') + ')$'])
  const passed = new Set()
  for (const line of output.trim().split(/\r?\n/)) {
    const event = JSON.parse(line)
    if (event.Action === 'pass' && event.Test) passed.add(event.Test)
    if (event.Action === 'skip') throw new Error('用例被跳过 ' + event.Test)
  }
  for (const name of names) {
    if (!passed.has(name)) throw new Error('缺少通过记录 ' + name)
    console.log('通过', name)
  }
}

function audio() {
  const files = ['exchange-sfx.test.ts', 'exchange-duel.test.ts', 'exchange-reference-history.test.ts']
    .map(name => 'apps/desktop/tests/' + name)
  for (const file of files) {
    if (!existsSync(path.join(root, file))) throw new Error('缺少专项测试 ' + file)
  }
  const output = run(root, process.execPath, ['node_modules/vitest/vitest.mjs', 'run', ...files,
    '--maxWorkers', '1', '--minWorkers', '1', '--reporter=json'])
  const result = JSON.parse(output)
  for (const file of files) {
    const suite = result.testResults.find(r => r.name.replaceAll('\\', '/').endsWith(file))
    if (!suite?.assertionResults.length || suite.assertionResults.some(t => t.status !== 'passed')) {
      throw new Error('未全部执行通过 ' + file)
    }
    console.log('通过', file, suite.assertionResults.length, '项')
  }
}

try {
  if (!['all', 'audio', 'ledger'].includes(mode)) throw new Error('仅支持 all、audio、ledger')
  for (const [name, check] of [['ledger', ledger], ['audio', audio]]) {
    if (mode !== 'all' && mode !== name) continue
    try {
      check()
    } catch (err) {
      console.error(name, err.message)
      process.exitCode = 1
    }
  }
} catch (err) {
  console.error(err.message)
  process.exitCode = 1
}
