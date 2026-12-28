/** 独立合成门槛档，不读取或覆盖个人存档。 */
const fs = require('node:fs')
const path = require('node:path')
require('tsx/cjs')
const { gameFixture } = require('./fixture.ts')
const { loadSaveFile, serializeSaveFile } = require('../../packages/core/src/save.ts')
const { buildSimContext } = require('../../packages/data/src/context.ts')
const { startScan } = require('../../packages/core/src/explore.ts')
const { advanceGame } = require('../../packages/core/src/engine.ts')
const { PlayerStationGameRuntime } = require('../../packages/core/src/playerStation/gameRuntime.ts')
const assert = require('node:assert/strict')

const expanded = process.argv.includes('--expanded')
const output = path.resolve(__dirname, process.env.WHALE_STATION_FIXTURE_DIR ||
  '../_ui-artifacts/' + (expanded ? 'player-station-expanded-saves' : 'player-station-game-saves'))
fs.mkdirSync(output, { recursive: true })
function write(mode, save, date = '20261223') {
  const { state } = loadSaveFile(save)
  if (mode === 'growth') {
    assert(state.logs.some(log => log.kind === 'system' && log.text.startsWith('交班合成档 · 条件不足')), '成长档缺少交班反例说明')
  }
  if (mode === 'handover' || mode === 'completed') {
    const phases = state.logs.filter(log => log.kind === 'system' && log.text.startsWith('交班合成档'))
      .map(log => log.text.split('。')[0])
    const expected = ['交班合成档 · 准备前', '交班合成档 · 准备后']
    if (mode === 'completed') expected.push('交班合成档 · 已交班')
    assert.deepEqual(phases, expected, mode + ' 合成档系统日志不完整')
  }
  const file = path.join(output, `test-save-player-station-${mode}-${date}.json`)
  fs.writeFileSync(file, save, 'utf8')
  console.log(file)
}
for (const mode of ['unexplored', 'discovered', 'ready', 'crew', 'growth']) {
  write(mode, gameFixture(mode).save, ['crew', 'growth'].includes(mode) ? '20261201' : '20261121')
}
const ctx = { ...buildSimContext(), stationPreview: true }
const { state, save } = gameFixture('last-scan')
write('last-scan', save)
write('late-claim', gameFixture('late-claim').save)
assert(startScan(state, 'galaxy-vault', ctx).ok)
advanceGame(state, state.scanning.finishAtGameMs - state.gameMs, ctx)
assert.equal(state.exploredGalaxies.length, ctx.galaxies.size)
const runtime = new PlayerStationGameRuntime(state, ctx)
const shipId = Object.keys(state.fleet).find(id => state.fleet[id].defId === 'whale-king')
assert(shipId && runtime.command('activate', {}).ok && runtime.command('station', { kind: 'approve' }).ok)
write('dispatch', serializeSaveFile(state))
assert(runtime.command('delivery', { target: 'body', shipId, repeat: true }).ok)
const bedtime = Date.now() - 8 * 3600_000
write('overnight', serializeSaveFile({ ...state, savedAtWallMs: bedtime, logs: [] }, bedtime))
advanceGame(state, 8 * 3600_000, ctx)
assert(state.playerStation.station.built && state.stationSupply.trips === 6)
write('morning', serializeSaveFile(state))

if (expanded) {
  const { expandedJourney } = require('./expandedJourney.ts')
  expandedJourney(Date.now(), (mode, save) => write(mode, save))
  const sample = (mode, source, edit) => {
    const { state } = gameFixture(source)
    edit(new PlayerStationGameRuntime(state, ctx))
    write(mode, serializeSaveFile(state))
  }
  sample('wheel', 'wheel', () => {})
  sample('blackout', 'ready', r => {
    for (const cellIndex of [0, 8]) assert(r.command('station', { kind: 'toggle', cellIndex }).ok)
  })
  // 故障复现档单独构造九座电源，改建验收只补材料，不发人。
  sample('rebuild', 'ready', r => {
    r.g.population.people.forEach(p => { p.status = 'dormant'; p.receiveMs = 0 })
    r.g.station.cells.forEach(cell => { cell.kind = 'power' })
    for (const id of Object.keys(r.state.warehouse.items)) r.state.warehouse.items[id] = 9_000_000
  })

  const { completeHandover } = require('./handoverFixture.ts')
  const handover = gameFixture('handover')
  write('handover', handover.save, '20261228')
  completeHandover(new PlayerStationGameRuntime(handover.state, ctx)).then(() => {
    write('completed', serializeSaveFile(handover.state))
  }).catch(error => { console.error(error); process.exitCode = 1 })
}
