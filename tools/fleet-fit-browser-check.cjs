/** 舰队装配文件专项：node tools/fleet-fit-browser-check.cjs。
 * 输入：最新 apps/desktop/out/renderer 构建；独立合成夹具，不读个人档。
 * 输出：tools/_ui-artifacts/fleet-fit 的合成档、导入 JSON、实际下载、截图和读数。
 * 自有无头 Chrome，检查双布局×桌面/窄屏，文件下载/导入/缺货/插件确认/保存重载。
 * 几何与功能取证不替代桌面外壳或船长观感验收。
 */
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { spawn } = require('node:child_process')
const { SAVE_KEY, sleep, settingsScript, CdpConnection, JourneyPage, staticServer, stopOwned, removeProfile } = require('./wormhole-expedition-journey-shared.cjs')
const { dismissOverlays } = require('./wormhole-expedition-template-ui.cjs')
require('tsx/cjs')
const { makeFleetFitFixture } = require('./fleet-fit-fixture.ts')
const data = require('../packages/data/src/index.ts')
const root = path.resolve(__dirname, '..')
const output = path.join(root, 'tools/_ui-artifacts/fleet-fit')

async function main() {
  fs.mkdirSync(output, { recursive: true })
  const fixture = makeFleetFitFixture()
  fs.writeFileSync(path.join(output, 'test-save-fleet-fit.json'), fixture.save)
  for (const kind of ['desired', 'short']) fs.writeFileSync(path.join(output, `${kind}.json`), JSON.stringify(fixture[kind], null, 2))
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'whale-fleet-fit-'))
  let child, hosted, socket, timer, page, targetCase
  const rows = []
  try {
    hosted = await staticServer(path.join(root, 'apps/desktop/out/renderer'))
    child = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--no-first-run', '--remote-debugging-port=0', `--user-data-dir=${profile}`, 'about:blank'], { windowsHide: true, stdio: 'ignore' })
    child.on('error', error => console.error(error))
    assert(Number.isInteger(child.pid))
    console.log('自有 Chrome PID', child.pid)
    timer = setTimeout(() => { if (child.exitCode === null && child.signalCode === null) child.kill() }, 240000)
    let debug
    for (let i = 0; i < 100; i++) { try { debug = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8'); break } catch { await sleep(100) } }
    assert(debug, '自有浏览器未启动')
    const target = await (await fetch(`http://127.0.0.1:${debug.split('\n')[0]}/json/new?about:blank`, { method: 'PUT' })).json()
    socket = new WebSocket(target.webSocketDebuggerUrl)
    await new Promise(resolve => socket.addEventListener('open', resolve, { once: true }))
    const connection = new CdpConnection(socket)
    page = new JourneyPage(connection.send.bind(connection))
    await page.send('Page.enable')
    await page.send('Runtime.enable')
    await page.send('DOM.enable')
    const navigate = async () => {
      await page.wait('!!document.querySelector(".app-root")')
      await dismissOverlays(page)
      await page.js(`(document.querySelector('[data-nav-page="ship"]')??[...document.querySelectorAll('.app-nav-item')].find(b=>b.textContent.trim()==='舰船')).click()`)
      await page.wait('!!document.querySelector(".app-fleet-presets")')
    }
    const importFile = async name => {
      const document = await page.send('DOM.getDocument')
      const input = await page.send('DOM.querySelector', { nodeId: document.root.nodeId, selector: '.app-fleet-presets input[type=file]' })
      await page.send('DOM.setFileInputFiles', { nodeId: input.nodeId, files: [path.join(output, `${name}.json`)] })
      await page.wait('!!document.querySelector(".app-fleet-fit-dialog")')
    }
    const saved = () => page.js(`JSON.parse(localStorage.getItem(${JSON.stringify(SAVE_KEY)})).state`)
    for (const layout of ['classic', 'modern']) for (const [width, height] of [[1366, 768], [390, 844]]) {
      targetCase = `${layout}-${width}`
      await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 500 })
      await page.send('Emulation.setTouchEmulationEnabled', { enabled: width < 500 })
      page.touch = width < 500
      const initialization = await page.send('Page.addScriptToEvaluateOnNewDocument', { source: settingsScript(data.ANNOUNCEMENTS[0].id, fixture.save, { layout, debug: false, test: false }) })
      await page.send('Page.navigate', { url: hosted.url })
      await navigate()
      await page.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: initialization.identifier })
      const destination = path.join(output, targetCase)
      fs.mkdirSync(destination, { recursive: true })
      await page.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: destination })
      const downloaded = path.join(destination, 'whale-fleet-fit.json')
      fs.rmSync(downloaded, { force: true })
      await page.tap('[aria-label="导出舰队装配"]')
      let actual
      for (let i = 0; i < 80; i++) { try { actual = JSON.parse(fs.readFileSync(downloaded, 'utf8')); break } catch { await sleep(100) } }
      assert.deepEqual(actual, fixture.current, '真实下载与当前舰队不一致')
      const baseline = (await saved()).fleet
      await importFile('short')
      assert.equal(await page.js(`document.querySelector('.app-fleet-fit-actions .is-primary').disabled`), true)
      assert(await page.js(`document.querySelector('.app-fleet-fit-issues').textContent.includes('缺少')`))
      assert.deepEqual((await saved()).fleet, baseline, '预览不得修改舰队')
      await page.tap('.app-fleet-fit-head button')
      await importFile('desired')
      assert.equal(await page.js(`document.querySelector('.app-fleet-fit-actions .is-primary').disabled`), true)
      assert(await page.js(`document.querySelector('.app-fleet-fit-plugs').textContent.includes('插件安装后无法拆卸')`))
      assert.equal(await page.js(`document.querySelectorAll('.app-fleet-fit-plugs li').length`), 2)
      const geometry = await page.js(`(()=>{const d=document.querySelector('.app-fleet-fit-dialog'),r=d.getBoundingClientRect(),controls=[...d.querySelectorAll('button,select,input')].filter(el=>el.getClientRects().length).map(el=>{const b=el.getBoundingClientRect();return {tag:el.tagName,left:b.left,right:b.right,top:b.top,bottom:b.bottom}});return {x:r.x,y:r.y,width:r.width,height:r.height,overflow:d.scrollWidth>d.clientWidth+1,controlsOutside:controls.filter(b=>b.left< -1||b.top< -1||b.right>innerWidth+1||b.bottom>innerHeight+1),root:document.querySelector('.app-root').className}})()`)
      assert(!geometry.overflow && !geometry.controlsOutside.length, JSON.stringify(geometry))
      await page.tap('.app-fleet-fit-contents summary')
      const image = await page.send('Page.captureScreenshot', { format: 'png' })
      fs.writeFileSync(path.join(output, `${targetCase}.png`), Buffer.from(image.data, 'base64'))
      await page.tap('.app-fleet-fit-plugs input')
      await page.wait(`!document.querySelector('.app-fleet-fit-actions .is-primary').disabled`)
      await page.tap('.app-fleet-fit-actions .is-primary')
      await page.wait('!document.querySelector(".app-fleet-fit-dialog")')
      await page.wait(`JSON.parse(localStorage.getItem(${JSON.stringify(SAVE_KEY)})).state.fleet[${JSON.stringify(fixture.ids[1])}].plugs?.length===1`)
      const applied = await saved()
      assert.deepEqual(applied.fleet[fixture.ids[0]].plugs, ['plug-shield-plate', 'plug-shield-plate'])
      assert.equal(applied.fleet[fixture.ids[1]].fitted.high[0], 'mod-turret-civ')
      assert.equal(applied.moduleBay['plug-shield-plate'], undefined)
      await page.send('Page.reload')
      await navigate()
      assert.deepEqual((await saved()).fleet, applied.fleet, '重载丢装配')
      rows.push({ targetCase, download: true, import: true, shortageBlocked: true, pluginConsent: true, applyAndReload: true, geometry })
      console.log(JSON.stringify(rows.at(-1)))
    }
    assert.equal(connection.errors.length, 0, JSON.stringify(connection.errors))
    fs.writeFileSync(path.join(output, 'readings.json'), JSON.stringify({ rows }, null, 2))
    fs.rmSync(path.join(output, 'failure.json'), { force: true })
    fs.rmSync(path.join(output, 'failure.png'), { force: true })
  } catch (error) {
    fs.writeFileSync(path.join(output, 'failure.json'), JSON.stringify({ targetCase, rows, error: String(error) }, null, 2))
    if (page) try { const image = await page.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(path.join(output, 'failure.png'), Buffer.from(image.data, 'base64')) } catch {}
    throw error
  } finally {
    clearTimeout(timer)
    socket?.close()
    await stopOwned(child)
    if (hosted) await new Promise(resolve => hosted.server.close(resolve))
    await removeProfile(profile, 'whale-fleet-fit-')
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
