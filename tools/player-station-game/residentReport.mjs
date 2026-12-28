/** 仓库根目录运行。检查所有里程碑，生成便于读取的精简表和 8 小时样表。 */
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
const path = key => 'tools/_ui-artifacts/station-residents-' + key + '-20261223.json'
const read = file => JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
const write = (key, data) => writeFileSync(path(key), JSON.stringify(data, null, 2) + '\n')
const study = read(path('supply'))
const matrix = read(path('matrix'))
const { records } = read('tools/_ui-artifacts/station-residents-checkpoints-20261223/results.json')
assert.equal(Object.keys(records).length, 19)
assert(!Object.values(records).some(e => e.error))
assert(records['old-crew-20261201'].pending)
assert.equal(matrix.results.length, 36)
assert.equal(study.results.length, 13)
assert.equal(study.deliveryComparison.length, 6)
assert.equal(study.seed, matrix.seed)
assert.equal(matrix.journey.goals.length, 8)
assert(!matrix.natural.error && matrix.natural.visits > 0)
assert.equal(matrix.mismatch.length, 4)
assert(matrix.mismatch.every(e => e.blocked?.ok === false && e.after.people === 6))
const cadence = [0.25, 8, 12]
const routes = ['工业优先', '科研扩建优先', '舰员安全优先']
const origins = ['满料', '半仓补购', '市购', '自造']
const keys = ['resident','delivery','manufactured','expansion','team','qualified','guard','escort','goals','independent']
const labels = ['首人','首批交货','首批制造','首扩','建队','团队结训','守备满半小时','护航归来','八项齐','自主']
const rows = []
for (const origin of origins) for (const cadenceH of cadence) {
  const group = matrix.results.filter(r => r.origin === origin && r.cadenceH === cadenceH)
  for (const route of routes) {
    const r = group.find(e => e.route === route)
    assert(r && r.status === '完成', JSON.stringify({ origin, route, cadenceH, status: r?.status }))
    assert.equal(r.missing.length, 0)
    assert.equal(r.goals.length, 8)
    assert.equal(r.capH, 8)
    assert.equal(r.gameH, r.visits * Math.min(8, cadenceH))
    assert.equal(r.elapsedH, r.visits * cadenceH)
    assert.equal(r.activeVisits + r.waits, r.visits)
    assert.deepEqual(r.times.resident, group[0].times.resident)
    for (const k of keys) {
      const t = r.times[k]
      assert(t && t.gameH <= t.wallH && t.wallH <= t.seenWallH && t.seenWallH <= r.elapsedH)
    }
    const times = field => keys.map(k => r.times[k][field])
    rows.push({ 起点: origin, 回访间隔: cadenceH, 路线: route, 游戏: times('gameH'), 自然: times('wallH'),
      看到: times('seenWallH'), 有效回访: r.activeVisits, 空等: r.waits, 超上限: r.overflowH,
      续运指令数: r.events.filter(e => e.commands.includes('delivery')).length,
      采购支出: r.costs.outlay, 精炼批数: r.history.refiningPeak, 制造批数: r.history.manufacturingPeak })
  }
}
const comparison = cadence.map(cadenceH => {
  const old = study.deliveryComparison.filter(row => row.cadenceH === cadenceH).map(row =>
    [row.repeat ? '自动续运' : '逐趟下令', row.firstResidentGameH, row.firstResidentWallH, row.seenWallH, row.revisits])
  const now = matrix.supply.find(row => row.cadenceH === cadenceH)
  assert(now && now.status === '完成')
  const { gameH, wallH, seenWallH } = now.times.resident
  return { 回访间隔: cadenceH, 满料首人: [...old, ['自动续运并预排保障', gameH, wallH, seenWallH, now.activeVisits]] }
})
const summary = {
  说明: ['单位为小时。按回访间隔离线，每次最多推进八小时。看到指下次回访看见的时刻。有效回访有成功下令或采购，空等指未成功操作，均不计开局。',
    '首次交货取精炼或制造入仓的较早值。建队指成功创建，另列团队结训。稳定守备采用累计有效值守半小时。自主指正式宣告。',
    '矩阵按六人经营全程料单备料，四类起点均另带相同的矿石、少量生产矿物、装备、战备品和三艘副船。半仓逐项取半并补购。自造预置原矿物、购买缺图、主控单线换产。详见原始 JSON。',
    '原供料基线只计主体、三件保障和一人耗材。原脚本的十三例按游戏时长计，六例手动和自动对照才含离线上限。',
    '自然档只走现有资金采购和副船续运，不预装物资或模拟其他赚钱活动。调度程序耗时无法代替真人投入。'],
  供料列: ['方式','首人游戏','首人自然','看到','有效回访'],
  供料: comparison, 原勤调度八项游戏小时: matrix.journey.gameH,
  里程碑列: labels, 矩阵: rows, 自然衔接: matrix.natural, 错配: matrix.mismatch,
  两日交班: records.twoDays, 仓库争料: records.contention, 先清后守: records.security,
}
write('summary', summary)
write('sample', { ...matrix, source: path('matrix'),
  results: matrix.results.filter(r => r.cadenceH === 8 && (r.origin === '满料' || r.route === routes[0])) })
console.log(rows.length, '组已核对', path('summary'))
