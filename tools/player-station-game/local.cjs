/** 给生成器输出的合成档分配独立本机试玩地址。 */
const path = require('node:path')
const fs = require('node:fs')
const { staticServer, settingsScript } = require('../wormhole-expedition-journey-shared.cjs')
require('tsx/cjs')
const { ANNOUNCEMENTS } = require('../../packages/data/src')
const { loadSaveFile } = require('../../packages/core/src/save.ts')
const samples = path.resolve(__dirname, '../_ui-artifacts/player-station-expanded-saves')
const root = path.resolve(process.argv[2] ?? 'tools/_ui-artifacts/player-station-game-dist')

async function main() {
  const modes = ['wheel', 'residents-220', 'growth', 'handover', 'completed', 'blackout', 'crew', 'rebuild', 'ready', 'last-scan']
  for (const mode of modes) {
    const date = mode === 'handover' ? '20261228' : mode === 'ready' ? '20261121' : ['crew', 'growth'].includes(mode) ? '20261201' : '20261223'
    const content = fs.readFileSync(path.join(samples, 'test-save-player-station-' + mode + '-' + date + '.json'), 'utf8')
    loadSaveFile(content)
    const data = JSON.parse(content)
    data.state.logs = []
    data.state.commsPopups = []
    const settings = settingsScript(ANNOUNCEMENTS[0]?.id ?? '', undefined, { test: false, debug: false, layout: 'modern' })
    const initialize = "if(localStorage.getItem('whale:idle:save')===null){" + settings +
      ";const sample=" + JSON.stringify(data).replaceAll('<', '\\u003c') +
      ";sample.savedAtWallMs=sample.state.savedAtWallMs=Date.now();" +
      "localStorage.setItem('whale:idle:save',JSON.stringify(sample));localStorage.setItem('whale:idle:station-preview','1')}"
    const { url } = await staticServer(root, { initialize })
    console.log(mode, url)
  }
}
main().catch(error => { console.error(error); process.exit(1) })
