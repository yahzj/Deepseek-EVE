const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { parseArgs } = require('node:util')
const { Worker } = require('node:worker_threads')
const { staticServer, stopOwned, removeProfile } = require('../wormhole-expedition-journey-shared.cjs')

const artifacts = path.resolve(__dirname, '../_ui-artifacts')
const profilePrefix = 'whale-player-station-game-'
const timeouts = { debug: 1_200_000, preview: 1_500_000, handover: 1_500_000, both: 2_700_000, supply: 840_000, transport: 840_000, all: 3_540_000 }
const arrays = ['cases', 'screenshots', 'consoleErrors', 'exceptions', 'failures']

function options(args, env = process.env) {
  const modes = ['preview', 'handover', 'debug', 'transport', 'supply', 'all']
  const { values } = parseArgs({ args, options: {
    ...Object.fromEntries(modes.map(name => [name, { type: 'boolean' }])),
    dist: { type: 'string' }, jobs: { type: 'string', default: '2' },
  } })
  const selected = modes.filter(key => values[key])
  assert(selected.length <= 1, '请选择一种冒烟模式')
  assert(/^[1-4]$/.test(values.jobs), '--jobs 只接受 1 到 4 的整数')
  const target = path.resolve(values.dist ?? env.WHALE_STATION_DIST ?? path.join(artifacts, 'player-station-game-dist'))
  return { suite: selected[0] ?? 'both', jobs: Number(values.jobs), target }
}

function matrix(suite) {
  assert(Object.hasOwn(timeouts, suite), '未知冒烟模式')
  const preview = ['preview', 'both', 'all', 'handover', 'supply'].includes(suite)
  const debug = ['debug', 'both', 'all'].includes(suite)
  const transport = suite === 'transport' || suite === 'all'
  return ['classic', 'modern'].flatMap(layout => [1366, 390].map(width => {
    const id = `${layout}-${width}`
    const names = []
    if (preview && suite !== 'supply') names.push('preview-growth')
    if (preview && suite !== 'handover' && suite !== 'supply') names.push('first-task-lesson', 'station-lesson')
    if (preview && suite !== 'handover') names.push('scan', 'switch', 'supply')
    if (preview && suite !== 'handover' && suite !== 'supply') names.push('resident')
    if (debug && width === 1366) names.push('unexplored-debug', 'discovered-debug')
    if (debug) names.push('ready-debug', 'wheel-debug', 'handover-debug', 'crew-debug', 'source-debug', 'discovered-normal')
    if (transport) names.push('transport')
    return { id, layout, width, preview, debug, transport, expected: names.map(name => id + '-' + name) }
  }))
}

function coverage(expected, cases) {
  const actual = cases.map(row => row?.case ?? null)
  const missing = expected.filter(key => !actual.includes(key))
  const unexpected = actual.filter(key => !expected.includes(key))
  const duplicates = actual.filter((key, i) => actual.indexOf(key) !== i)
  return { expected, actual, missing, unexpected, duplicates, complete: !missing.length && !unexpected.length && !duplicates.length }
}

function newReport({ target, suite, buildModified }, output) {
  return { target, output, suite, buildModified, started: new Date().toISOString(),
    cases: [], screenshots: [], consoleErrors: [], exceptions: [], failures: [], success: false }
}

function fail(report, error) {
  report.success = false
  report.error = [report.error, String(error?.stack ?? error)].filter(Boolean).join('\n')
}

// 一个槽位从启动到清理只负责一个布局和视口。按计划顺序汇总，避免完成次序改变报告。
async function runMatrix(config, execute, saveShard = async () => {}) {
  const { jobs, suite, output } = config
  assert(Number.isInteger(jobs) && jobs >= 1 && jobs <= 4, '并发数必须为 1 到 4 的整数')
  const plan = matrix(suite)
  const summary = newReport(config, output)
  const reports = []
  let next = 0
  async function slot() {
    while (next < plan.length) {
      const index = next++
      const shard = plan[index]
      const report = newReport(config, path.join(output, shard.id))
      reports[index] = report
      try { await execute(shard, report) } catch (error) { fail(report, error) }
      report.coverage = coverage(shard.expected, report.cases)
      if (!report.coverage.complete) report.failures.push({ check: 'coverage', shard: shard.id, ...report.coverage })
      report.success = report.success === true && !report.error && !report.failedCase &&
        !report.failures.length && !report.exceptions.length && !report.consoleErrors.length
      report.finished = new Date().toISOString()
      try { await saveShard(report) } catch (error) { fail(report, error) }
    }
  }
  await Promise.all(Array.from({ length: jobs }, slot))
  summary.jobs = jobs
  summary.url = reports[0].url
  summary.ownedPid = reports[0].ownedPid
  summary.shards = reports.map((report, index) => {
    const { id, layout, width } = plan[index]
    for (const key of arrays) summary[key].push(...report[key])
    if (report.saveTouches) (summary.saveTouches ??= []).push(...report.saveTouches)
    if (!report.success) {
      summary.failures.push({ shard: id, check: 'shard', case: report.failedCase, error: report.error })
      if (!summary.failedCase) {
        summary.failedCase = report.failedCase ?? id
        for (const key of ['body', 'geometry', 'panelAncestors']) summary[key] = report[key]
      }
      fail(summary, id + ' ' + (report.error || '分片验收失败'))
    }
    return { id, layout, width, output: report.output, report: path.join(report.output, 'report.json'),
      url: report.url, ownedPid: report.ownedPid, started: report.started, finished: report.finished,
      success: report.success, failedCase: report.failedCase, error: report.error, coverage: report.coverage }
  })
  summary.coverage = coverage(plan.flatMap(shard => shard.expected), summary.cases)
  summary.coverage.complete &&= reports.every(report => report.coverage.complete)
  summary.success = summary.coverage.complete && reports.every(report => report.success)
  summary.finished = new Date().toISOString()
  return summary
}

function monitor(child, worker, report) {
  let timer
  return new Promise((resolve, reject) => {
    let received = false
    timer = setTimeout(() => reject(new Error('浏览器分片超时')), timeouts[report.suite])
    child.once('error', reject)
    child.once('exit', (code, signal) => reject(new Error(`Chrome 提前退出 ${signal ?? code}`)))
    worker.once('error', reject)
    worker.once('message', result => {
      if (!arrays.every(key => Array.isArray(result?.[key]))) return reject(new Error('分片报告字段缺失'))
      Object.assign(report, result)
      received = true
    })
    worker.once('exit', code => {
      if (code !== 0) reject(new Error('分片线程退出码 ' + code))
      else if (!received) reject(new Error('分片线程未返回报告'))
      else resolve()
    })
  }).finally(() => clearTimeout(timer))
}

async function runBrowser(entry, shard, report, signal) {
  await fs.mkdir(report.output)
  signal.throwIfAborted()
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), profilePrefix))
  let hosted, child, worker
  try {
    hosted = await staticServer(report.target)
    report.url = hosted.url
    child = spawn(process.env.CHROME_PATH ?? 'C:/Program Files/Google/Chrome/Application/chrome.exe', [
      '--headless=new', '--no-sandbox', '--no-first-run', '--no-default-browser-check', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank',
    ], { windowsHide: true, stdio: 'ignore', signal })
    report.ownedPid = child.pid
    console.log(shard.id, '自建 Chrome PID', child.pid, '输出', report.output)
    worker = new Worker(entry, { workerData: { shard, profile, report } })
    await monitor(child, worker, report)
  } finally {
    const cleanup = await Promise.allSettled([worker?.terminate(), stopOwned(child),
      hosted && new Promise(resolve => hosted.server.close(resolve))])
    for (const result of cleanup) if (result.status === 'rejected') fail(report, result.reason)
    if (cleanup[1].status === 'fulfilled') await removeProfile(profile, profilePrefix)
  }
}

async function writeReport(report) {
  const file = path.join(report.output, 'report.json')
  await fs.writeFile(file, JSON.stringify(report, null, 2) + '\n')
  return file
}

async function main(entry) {
  const config = options(process.argv.slice(2))
  config.buildModified = (await fs.stat(path.join(config.target, 'index.html'))).mtime.toISOString()
  await fs.mkdir(artifacts, { recursive: true })
  config.output = path.join(artifacts, `player-station-game-smoke-${Date.now()}`)
  await fs.mkdir(config.output)
  const controller = new AbortController()
  const abort = () => controller.abort()
  process.once('SIGINT', abort)
  process.once('SIGTERM', abort)
  try {
    const report = await runMatrix(config, (shard, part) => runBrowser(entry, shard, part, controller.signal), writeReport)
    const file = await writeReport(report)
    if (report.success) console.log('正式空间站浏览器冒烟通过', report.cases.length, '组，截图', report.screenshots.length)
    console.log('报告', file)
    assert(report.success, report.error || '回归用例覆盖不完整')
  } finally {
    process.off('SIGINT', abort)
    process.off('SIGTERM', abort)
  }
}

module.exports = { options, matrix, runMatrix, monitor, main }
