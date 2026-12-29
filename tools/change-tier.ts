/**
 * npm run tier 预览，npm run verify 执行。可传 --base <提交>、--tier=T2、--test <专项>。
 * --final 保留整库与构建，空间站按变更范围或 --station 追加，--force 禁用结果复用。
 */
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { changes, fingerprint } from './verification/changes'
import { plan, tierOf } from './verification/plan'
import { previous, runner, verify } from './verification/run'
import { inspectData, isQuickTable, printData } from './data-quick-check'

async function main() {
  const { values } = parseArgs({ options: {
    run: { type: 'boolean' }, base: { type: 'string' }, tier: { type: 'string' },
    final: { type: 'boolean' }, station: { type: 'boolean' }, force: { type: 'boolean' },
    jobs: { type: 'string' }, test: { type: 'string', multiple: true },
  } })
  const root = process.cwd()
  const jobs = Number(values.jobs ?? 2)
  if (!Number.isInteger(jobs) || jobs < 1 || jobs > 4) throw new Error('--jobs 只接受 1 至 4')
  const collect = () => changes(root, values.base, values.final)
  const initial = collect()
  const { base, head, files } = initial
  const key = fingerprint(root, initial)
  console.log('比较 ' + base.slice(0, 9) + ' → ' + head.slice(0, 9) + '，含工作区变更')
  if (!files.length && !values.final && !values.station && !values.test && !values.tier) {
    console.log('范围内没有变更。核对已合入批次时请用 --base 指定合入前提交。')
    return
  }
  let audit: ReturnType<typeof inspectData> | undefined
  const quick = files.length === 1 && isQuickTable(files[0])
  if (quick && !values.final) {
    try { audit = inspectData(root, base, files[0]) }
    catch { console.log('无法比对完整单表，转为 T1 检查') }
    if (audit) printData(audit)
  }
  const result = plan(files, values, !quick || audit?.warnings.length === 0)
  const { tier, detected, checks } = result
  console.log('档位 ' + tier + '（自动判定 ' + detected + '，只允许升档）')
  console.log('变更 ' + files.length + ' 个文件')
  for (const file of files.slice(0, 6)) console.log('  [' + tierOf(file) + '] ' + file)
  if (files.length > 6) console.log('  … 另有 ' + (files.length - 6) + ' 个')
  const file = join(root, 'tools/_ui-artifacts/verify/last.json')
  const snapshot = () => fingerprint(root, collect())
  console.log('计划 ' + (checks.join('、') || '无需自动检查'))
  if (checks.includes('station:browser')) console.log('浏览器全套 60 组，最多 ' + jobs + ' 路，已包含教程分卡、交班和单船续运')
  if (result.tests.length) console.log('专项 ' + result.tests.join('、'))
  if (!values.final && !result.tests.length && (tier === 'T1' || tier === 'T2'))
    console.log('受影响专项可用 --test 指定。最终验收和发布前用 --final 执行整库与构建。')
  if (audit?.errors.length) throw new Error('请先修复数据快检错误')
  if (!checks.length) return
  const force = !!(values.force || process.env.CI)
  if (!values.run) {
    const passed = force ? [] : previous(file, key).filter(name => checks.includes(name))
    if (passed.length) console.log('可复用 ' + passed.join('、'))
    return
  }
  const invoke = runner(root, base, jobs, result.tests)
  const counts = await verify(checks, file, snapshot, async name => {
    if (name === 'data:quick') console.log('✓ 单表快检通过')
    else await invoke(name)
  }, force, key)
  console.log('✓ ' + tier + ' 验证通过，执行 ' + counts.executed + ' 项，复用 ' + counts.reused + ' 项')
}

main().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
