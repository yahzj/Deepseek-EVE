/** 正式本机构建的真实点击冒烟；只读合成档，不调用业务测试命令或虫洞step。 */
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const { isMainThread, workerData, parentPort } = require('node:worker_threads')
if (isMainThread) {
  require('./browserParallel.cjs').main(__filename).catch(error => { console.error(error); process.exitCode = 1 })
  return
}
const { CdpConnection, JourneyPage, settingsScript, sleep } = require('../wormhole-expedition-journey-shared.cjs')
require('tsx/cjs')
const { gameFixture } = require('./fixture.ts')
const { L10N } = require('../../packages/data/src/index.ts')
const { PLAYER_STATION_TEXT_IDS } = require('../../packages/data/src/playerStationText.ts')
const { loadSaveFile, serializeSaveFile } = require('../../packages/core/src/save.ts')
const { CREW_CHOICE_EVENTS, CREW_SKILLS, CREW_TRAITS } = require('../../packages/core/src/playerStation/crewContent.ts')
const { STATION_STAGE_GOALS } = require('../../packages/core/src/playerStation/campaign.ts')
const { PLAYER_FACILITIES } = require('../../packages/core/src/playerStation/rules.ts')
const { STATION_SOURCE_SIZE } = require('../../packages/core/src/playerStation/stationLimits.ts')
const { RESEARCH_OPTIONS, stationResearchCategory } = require('../../packages/core/src/playerStation/research.ts')
const { isMastery, isReview } = require('../../packages/core/src/playerStation/scienceCatalog.ts')
const { scienceText } = require('../../apps/desktop/src/renderer/src/features/stations/StationResearchGuide.ts')
const catalogProjects = RESEARCH_OPTIONS.filter(p => !isMastery(p.id) && !isReview(p.id))
const { previewSmoke, stationFinale, CHRONICLE, DIALOG } = require('./preview.cjs')

const { shard, profile, report } = workerData
const { layout, width } = shard
const { output: OUTPUT, suite } = report
const SAVE_KEY = 'whale:idle:save'
const MARKER = 'g[data-station-id="ancient-hibernation-station"]'
const CARD = 'section[data-station-id="ancient-hibernation-station"]'
const CONTENT = '.app-page-content[data-page="playerStation"]'
const PANEL = `${CONTENT} [role="tabpanel"]`
const DISPATCH = `${PANEL} .app-player-station-crew-dispatch`
const DECK = `${PANEL} [data-station-deck]`
const TABS = ['construction', 'population', 'production', 'research', 'crew', 'security']
const text = id => {
  const key = PLAYER_STATION_TEXT_IDS[id] ?? id
  assert(L10N[key]?.zh, `缺少文案:${id}:${key}`)
  return L10N[key].zh
}

function buttonDisabled(page, container, label) {
  return page.js(`(()=>{const button=[...document.querySelectorAll(${JSON.stringify(`${container} button`)})].find(el=>el.textContent.trim()===${JSON.stringify(label)});return button?.disabled ?? null})()`)
}

async function screenshot(page, name) {
  const image = await page.send('Page.captureScreenshot', { format: 'png' })
  const file = path.join(OUTPUT, `${name}.png`)
  await fs.writeFile(file, Buffer.from(image.data, 'base64'))
  return file
}

async function dismiss(page) {
  const flagship = '.app-modal-mask .app-modal-head:has(.app-report-title) > button'
  const stationResearch = '.app-station-research-modal .app-modal-head > button'
  const stationCrewCreate = '.app-station-crew-create-modal .app-modal-head > button'
  const stationChoice = '.app-station-choice-modal .app-modal-head > button'
  const mapComm = '.app-comm-mask .app-comm-foot button'
  const log = '.app-log-side:not(.is-collapsed) .app-log-head-right button'
  await page.js(`document.querySelector(${JSON.stringify(mapComm)})?.click()`)
  const popups = [stationResearch, stationCrewCreate, stationChoice, flagship, '.wh-lesson-dialog .ex-ob-actions > .ex-ob-btn.is-quiet',
    '.app-comm-pop .app-comms-eave-extra button', '.app-comm-mask .app-comm-foot button', '.app-modal-mask .app-comms-eave-extra button']
  const deadline = Date.now() + 20_000
  let quiet = 0
  while (Date.now() < deadline) {
    // 入侵警报期间游戏暂时隐藏通讯队列，警报退场后才有可点击的关闭按钮。
    const selector = await page.js(`(()=>{
      if (document.querySelector('.app-alarm') &&
          !document.querySelector('.app-station-research-modal, .app-station-crew-create-modal, .app-station-choice-modal')) return false
      let blocked = false
      for (const selector of ${JSON.stringify(quiet < 5 ? popups : [...popups, log])}) {
        const button = document.querySelector(selector)
        if (!button) continue
        if (selector === ${JSON.stringify(flagship)} &&
            button.closest('.app-modal-head').querySelector('.app-report-title').textContent.trim() !== ${JSON.stringify(text('ui.weekend.090'))}) continue
        const box = button.getBoundingClientRect()
        const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
        if (!button.disabled && button.contains(hit)) return selector
        blocked = true
      }
      return blocked ? false : null
    })()`)
    if (!selector) {
      if (selector === false) quiet = 0
      else if (quiet++ >= 15) return
      await sleep(100)
      continue
    }
    if (selector.startsWith('.app-comm-pop') && suite !== 'debug') {
      const subject = await page.js("document.querySelector('.app-comm-pop .app-comms-title')?.textContent.trim()")
      assert(!require('./preview.cjs').stationSubjects.includes(subject), '站内通讯不应弹窗 ' + subject)
    }
    try {
      await page.tap(selector, { timeout: 800 })
    } catch (error) {
      if ([stationResearch, stationCrewCreate, stationChoice, mapComm].includes(selector)) {
        const closed = await page.js(`(()=>{const button=document.querySelector(${JSON.stringify(selector)});if(!button||button.disabled)return false;button.click();return true})()`)
        if (closed) { quiet = 0; await sleep(120); continue }
      }
      // 活动提示可在命中检查和点击之间替换通讯弹窗。只对这里的收起操作重新识别顶层按钮。
      if (!/"reason":"(occluded|missing|replaced)"/.test(error.message)) throw error
      quiet = 0
      continue
    }
    if ([stationResearch, stationCrewCreate, stationChoice, mapComm].includes(selector) &&
        await page.js(`!!document.querySelector(${JSON.stringify(selector)})`)) {
      const closed = await page.js(`(()=>{const button=document.querySelector(${JSON.stringify(selector)});if(!button||button.disabled)return false;button.click();return true})()`)
      if (closed) { quiet = 0; await sleep(120); continue }
    }
    if (selector === flagship) console.log('已关闭活动提示', text('ui.weekend.090'))
    if (selector === log) return
    quiet = 0
  }
  const blocked = await page.js(`(()=>${JSON.stringify([...popups, log])}.map(selector=>{const button=document.querySelector(selector);if(!button)return null;const box=button.getBoundingClientRect();const hit=document.elementFromPoint(box.left+box.width/2,box.top+box.height/2);return {selector,box:box.toJSON(),hit:hit?.outerHTML?.slice(0,240),display:getComputedStyle(button).display}}).filter(Boolean))()`)
  assert.fail('弹窗或日志收起按钮持续被遮挡 ' + JSON.stringify(blocked))
}

async function openMap(page) {
  await dismiss(page)
  await page.text('.app-nav-side', text('ui.App.001'))
  await page.wait('!!document.querySelector(".app-starmap")')
}

async function navState(page) {
  return page.js(`(()=>{const buttons=[...document.querySelectorAll('.app-nav-side .app-nav-item')];return {station:buttons.filter(b=>b.textContent.trim()===${JSON.stringify(text('ui.playerStationGame.pageTitle'))}).length,oldStellar:buttons.filter(b=>b.dataset.navPage==='stellar'||b.dataset.navPage==='planetary'||b.textContent.trim()==='星系').map(b=>b.textContent.trim())}})()`)
}

async function checkMarketNavigation(page) {
  const marketSections = '.app-mkt-sections [role="tab"]'
  const saved = await page.js(`localStorage.getItem(${JSON.stringify(SAVE_KEY)})`)
  assert(saved, '市场导航检查缺少临时存档')
  const marketSave = loadSaveFile(saved).state
  marketSave.importantTasks['first-produce'] = { done: true }
  const reload = async (nextSave) => {
    const old = await page.js('performance.timeOrigin')
    const injection = await page.send('Page.addScriptToEvaluateOnNewDocument', {
      source: `localStorage.setItem(${JSON.stringify(SAVE_KEY)}, ${JSON.stringify(nextSave)})`,
    })
    try {
      await page.send('Page.reload')
      await page.wait(`performance.timeOrigin!==${old}&&!!document.querySelector('.app-root')`, 30_000)
      await page.wait(`document.querySelector('.app-root').classList.contains('is-mobile-rot')===${page.touch}`)
      await dismiss(page)
    } finally {
      await page.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: injection.identifier })
    }
  }
  try {
    await reload(serializeSaveFile(marketSave, Date.now()))
    await page.text('.app-nav-side', text('ui.App.005'))
    await page.wait('document.querySelector("[data-page=market]") && document.querySelectorAll(".app-mkt-sections [role=tab]").length===2')
    const labels = await page.js(`([...document.querySelectorAll(${JSON.stringify(marketSections)} )].map(button => button.textContent.trim()))`)
    assert.deepEqual(labels, [text('ui.App.005'), text('ui.Handbook.424')], '股市没有归入市场页签')
    await page.tap(`${marketSections}:nth-child(2)`)
    await page.wait('!!document.querySelector(".app-mkt-exchange")')
    await page.tap(`${marketSections}:nth-child(1)`)
    await page.wait('!!document.querySelector(".app-mkt-split") && !document.querySelector(".app-mkt-exchange")')
    await checkRawIds(page)
  } finally {
    await reload(saved)
  }
}

async function openAncientCard(page) {
  await openMap(page)
  await page.wait(`!!document.querySelector(${JSON.stringify(MARKER)})`)
  await page.tap(MARKER)
  await page.wait(`!!document.querySelector(${JSON.stringify(CARD)})`)
  assert((await page.js('document.body.innerText')).includes('穹顶墓园'), '古站详情没有位于穹顶墓园')
}

async function checkRawIds(page) {
  const leaked = await page.js(String.raw`document.body.innerText.match(/(?:ui|core)\.(?:playerStation(?:Game)?|stationTransport|stationExpansion|stationMail)\.[A-Za-z0-9_.-]+/g)||[]`)
  assert.deepEqual(leaked, [], '可见界面泄漏本地化ID')
}

function assets(state) {
  return { warehouse: state.warehouse.items, fleet: JSON.parse(JSON.stringify(state.fleet)),
    people: state.playerStation?.population.people.filter(person => person.status !== 'dormant') ?? [], shipId: state.shipId }
}

function crewHasReward(team, reward) {
  return reward.kind === 'skill' ? team.opportunities.includes(reward.id) || team.skills.includes(reward.id) : team.traits.includes(reward.id)
}

async function persistAndRead(page) {
  // 唯一允许的写测试桥：正式存盘；绝不调用step或业务命令。
  const result = await page.command('persist')
  assert.equal(result.ok, true, '正式存盘失败')
  const saved = await page.js(`localStorage.getItem(${JSON.stringify(SAVE_KEY)})`)
  return loadSaveFile(saved).state
}

async function buildFromDeck(page, cell, facility) {
  const square = `${DECK} button[data-cell="${cell}"]`
  const modalChoices = '.app-station-choice-modal [data-station-choice]'
  const before = await page.snapshot()
  await page.tap(square + '[data-state="empty"]')
  await page.wait(`!!document.querySelector('${square}[aria-pressed="true"]') && !!document.querySelector('.app-station-choice-modal')`)
  await page.wait(`document.querySelectorAll('${modalChoices}').length===${Object.keys(PLAYER_FACILITIES).length}`)
  const choices = await page.js(`[...document.querySelectorAll('${modalChoices}')].map(option=>option.getAttribute('data-station-choice'))`)
  assert.deepEqual([...choices].sort(), Object.keys(PLAYER_FACILITIES).sort())

  // 空地直接打开建筑卡片，选择卡片立即登记施工。
  await page.tap(`${modalChoices}[data-station-choice="${facility}"]`)
  await page.wait(`!!document.querySelector('${square}[data-state="building"] progress') && !document.querySelector('.app-station-choice-modal')`)
  const started = await page.snapshot()
  assert.equal(started.playerStation.station.projects.at(-1).kind, facility, '建筑卡片选择没有登记施工')
  assert(started.playerStation.station.projects.length > before.playerStation.station.projects.length, '建筑卡片选择没有增加施工计划')
  await checkRawIds(page)
  return Object.keys(PLAYER_FACILITIES[facility].bill).length
}

async function geometry(page) {
  return page.js(`(()=>{
    const root=document.querySelector('.app-root'),outer=document.querySelector(${JSON.stringify(CONTENT)}),panel=document.querySelector(${JSON.stringify(PANEL)});
    // Chrome 会给折叠清单中的子节点返回布局矩形。清单按钮在展开后单独验收。
    const controls=[...panel.querySelectorAll('button,input,select')].filter(el=>!el.closest('details:not([open])')&&el.getClientRects().length);
    const overflow=[...panel.querySelectorAll('*')].filter(el=>el.clientWidth>0&&el.scrollWidth>el.clientWidth+2&&getComputedStyle(el).overflowX!=='auto'&&getComputedStyle(el).overflowX!=='scroll').map(el=>({tag:el.tagName,class:el.className,width:el.clientWidth,scroll:el.scrollWidth})).slice(0,12);
    const before=panel.scrollTop;panel.scrollTop=panel.scrollHeight;const bottom=panel.scrollTop;panel.scrollTop=0;
    const last=controls.at(-1);let lastReachable=true;if(last){last.scrollIntoView({block:'nearest',inline:'nearest'});const a=last.getBoundingClientRect(),b=panel.getBoundingClientRect();lastReachable=a.left>=b.left-2&&a.right<=b.right+2&&a.top>=b.top-2&&a.bottom<=b.bottom+2}
    panel.scrollTop=before;
    const nav=document.querySelector('.app-nav-side'),navBox=nav.getBoundingClientRect(),rootBox=root.getBoundingClientRect();
    const navigation=[...nav.querySelectorAll('.app-nav-item')].map(el=>{const box=el.getBoundingClientRect(),x=(box.left+box.right)/2,y=(box.top+box.bottom)/2,hit=document.elementFromPoint(x,y);return {name:el.textContent.trim(),width:el.clientWidth,scroll:el.scrollWidth,reachable:box.left>=Math.max(navBox.left,rootBox.left)-2&&box.right<=Math.min(navBox.right,rootBox.right)+2&&box.top>=Math.max(navBox.top,rootBox.top)-2&&box.bottom<=Math.min(navBox.bottom,rootBox.bottom)+2&&!!hit&&(hit===el||el.contains(hit)),hit:hit?.outerHTML?.slice(0,180)}});
    const rootOverflow=[...root.querySelectorAll('*')].filter(el=>el.clientWidth>0&&el.scrollWidth>el.clientWidth+2&&!panel.contains(el)&&getComputedStyle(el).overflowX!=='auto'&&getComputedStyle(el).overflowX!=='scroll').map(el=>({tag:el.tagName,class:el.className,width:el.clientWidth,scroll:el.scrollWidth,overflowX:getComputedStyle(el).overflowX})).slice(0,12);
    return {rootWidth:root.clientWidth,rootScroll:root.scrollWidth,rootScrollLeft:root.scrollLeft,rootOverflow,navigation,documentWidth:document.documentElement.clientWidth,documentScroll:document.documentElement.scrollWidth,outerHeight:outer.clientHeight,outerScrollHeight:outer.scrollHeight,panelWidth:panel.clientWidth,panelScrollWidth:panel.scrollWidth,panelHeight:panel.clientHeight,panelScrollHeight:panel.scrollHeight,overflowY:getComputedStyle(panel).overflowY,bottom,lastReachable,overflow,rotated:root.classList.contains('is-mobile-rot'),viewport:{width:innerWidth,height:innerHeight}};
  })()`)
}

async function main() {
  let socket, page, connection, injection
  let currentCase = 'startup'
  let marketNavigationChecked = false
  try {
    let portFile
    for (let n = 0; n < 100; n++) {
      try { portFile = await fs.readFile(path.join(profile, 'DevToolsActivePort'), 'utf8'); break } catch { await sleep(100) }
    }
    assert(portFile, '自建Chrome未启动调试端口')
    const target = await (await fetch(`http://127.0.0.1:${portFile.split('\n')[0]}/json/new?about:blank`, { method: 'PUT' })).json()
    socket = new WebSocket(target.webSocketDebuggerUrl)
    await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, { once: true }); socket.addEventListener('error', reject, { once: true }) })
    connection = new CdpConnection(socket)
    page = new JourneyPage(connection.send.bind(connection))
    socket.addEventListener('message', event => {
      const message = JSON.parse(String(event.data))
      if (message.method === 'Runtime.consoleAPICalled' && message.params.type === 'error') {
        report.consoleErrors.push({ case: currentCase, text: message.params.args.map(arg => arg.value ?? arg.description).join(' ') })
      }
    })
    await page.send('Page.enable')
    await page.send('Runtime.enable')
    const desktopUa = await page.js('navigator.userAgent')
    const navigate = async (layout, preview, debug = false) => {
      const old = await page.js('performance.timeOrigin')
      const url = report.url + (preview == null ? '' : '?station-preview=' + Number(preview))
      await page.send('Page.navigate', { url })
      await page.wait(`performance.timeOrigin!==${old}&&!!document.querySelector('.app-root.is-layout-${layout}')${debug ? '&&!!window.__whExpeditionTest' : ''}`, 30_000)
      await page.wait(`document.querySelector('.app-root').classList.contains('is-mobile-rot')===${page.touch}`)
    }
    const boot = async (mode, layout, width, debug = true, preview, synthetic) => {
      currentCase = `${layout}-${width}-${mode}-${debug ? 'debug' : preview ? 'preview' : 'normal'}`
      console.log('开始', currentCase)
      const fixture = synthetic ?? gameFixture(mode)
      page.touch = width < 500
      await page.send('Emulation.setUserAgentOverride', { userAgent: page.touch
        ? 'Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36'
        : desktopUa })
      await page.send('Emulation.setTouchEmulationEnabled', { enabled: page.touch, maxTouchPoints: page.touch ? 5 : 1 })
      await page.send('Emulation.setDeviceMetricsOverride', { width, height: width < 500 ? 844 : 768, screenWidth: width, screenHeight: width < 500 ? 844 : 768,
        deviceScaleFactor: 1, mobile: width < 500, screenOrientation: width < 500 ? { type: 'portraitPrimary', angle: 0 } : { type: 'landscapePrimary', angle: 90 } })
      if (injection) await page.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: injection })
      injection = (await page.send('Page.addScriptToEvaluateOnNewDocument', {
        source: `localStorage.clear();${settingsScript(fixture.announcement, fixture.save, { debug, test: debug, layout, future: false })}`,
      })).identifier
      await navigate(layout, preview, debug)
      await page.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: injection }); injection = null
      await dismiss(page)
      if (!marketNavigationChecked) {
        await checkMarketNavigation(page)
        marketNavigationChecked = true
      }
      return fixture
    }

    const checkTabs = async (layout, width, prefix = '') => {
      assert.equal(await page.js(`document.querySelectorAll(${JSON.stringify(CONTENT + ' [role="tab"][data-station-tab]')}).length`), 6)
      const tabs = []
      for (const tab of TABS) {
        await dismiss(page)
        await page.text(`${CONTENT} .wh-station-tabs[role="tablist"]`, text(`ui.playerStationGame.tab.${tab}`))
        await page.wait(`document.querySelector(${JSON.stringify(CONTENT + ' [role="tab"][data-station-tab][aria-selected="true"]')})?.textContent.trim()===${JSON.stringify(text(`ui.playerStationGame.tab.${tab}`))}`)
        const actual = await page.js(`(()=>{
          const selected=document.querySelector('${CONTENT} [role="tab"][data-station-tab][aria-selected="true"]')
          const panel=document.querySelector('${PANEL}')
          return panel?.id===selected?.getAttribute('aria-controls') && panel?.getAttribute('aria-labelledby')===selected?.id &&
            panel?.innerText.trim() ? panel.id : ''
        })()`)
        assert(actual.endsWith('-' + tab + '-panel'), '未显示对应页签内容 ' + tab)
        await checkRawIds(page)
        const inspect = async (expanded = false) => {
          const reading = await geometry(page)
          const checks = {
            panelHasHeight: reading.panelHeight > 0,
            secondaryScroll: reading.overflowY === 'auto',
            panelNoHorizontalOverflow: reading.panelScrollWidth <= reading.panelWidth + 2,
            rootNoHorizontalOverflow: reading.rootScroll <= reading.rootWidth + 2,
            primaryNoVerticalOverflow: reading.outerScrollHeight <= reading.outerHeight + 2,
            lastControlReachable: reading.lastReachable,
            descendantsNoHorizontalOverflow: reading.overflow.length === 0,
            modernNavigationReachable: layout !== 'modern' || reading.navigation.every(button => button.reachable && button.scroll <= button.width + 2),
          }
          for (const [check, passed] of Object.entries(checks)) if (!passed) report.failures.push({ case: currentCase, tab, expanded, check, reading })
          return reading
        }
        const reading = await inspect()
        report.screenshots.push(await screenshot(page, `${prefix}${layout}-${width}-${tab}`))
        if (tab === 'research') {
          const research = PANEL + ' .app-player-station-research'
          const catalog = research + ' > details'
          await page.tap('[data-station-section="catalog"]')
          await page.wait(`!!document.querySelector('${catalog}[open] button')`)
          assert.equal(await page.js(`document.querySelectorAll('${catalog} button').length`), catalogProjects.length)
          const catalogTabs = '.wh-catalog-group [role="tab"]'
          for (const [index, group] of ['engineering', 'industry', 'defense'].entries()) {
            await page.tap(`${catalogTabs}:nth-child(${index + 2})`)
            await page.wait(`!!document.querySelector('[data-research-group="${group}"]')`)
          }
          reading.catalog = await inspect(true)
          await checkRawIds(page)
          const targetProject = catalogProjects.findLast(p => stationResearchCategory(p.id) === 'defense')
          await page.tap(`${research} [data-research-catalog=${JSON.stringify(targetProject.id)}]`)
          const targetName = scienceText(text, targetProject.id)
          await page.wait(`document.querySelector('.app-station-research-modal .app-report-title')?.textContent.includes(${JSON.stringify(targetName)})`)
          report.screenshots.push(await screenshot(page, `${prefix}${layout}-${width}-research-catalog-modal`))
          await page.tap('.app-station-research-modal .app-modal-head .app-btn')
          await page.wait('!document.querySelector(".app-station-research-modal")')
          await page.tap('[data-station-section="mastery"]')
          await page.wait('!!document.querySelector(".wh-science-directions [data-study-key]")')
          await page.tap('.wh-science-directions [data-study-key]:not(:disabled)')
          await page.wait('!!document.querySelector(".app-station-research-modal")')
          report.screenshots.push(await screenshot(page, `${prefix}${layout}-${width}-research-mastery-modal`))
          await page.tap('.app-station-research-modal .app-modal-head .app-btn')
          await page.wait('!document.querySelector(".app-station-research-modal")')
        }
        tabs.push({ tab, ...reading })
      }
      assert(tabs.some(tab => tab.bottom > 0 || tab.catalog?.bottom > 0),
        '未覆盖真实二级滚动 ' + JSON.stringify(tabs.map(t => [t.tab, t.bottom, t.catalog?.bottom])))
      return tabs
    }

    if (shard.preview) {
      await previewSmoke({ layout, width, handoverOnly: suite === 'handover', supplyOnly: suite === 'supply',
        page, boot, navigate, dismiss, openMap, openAncientCard, navState, checkRawIds, checkTabs,
        buttonDisabled, text, assets, screenshot, report, MARKER, CARD, CONTENT, PANEL, SAVE_KEY })
    }

    if (shard.debug && width === 1366) {
      await boot('unexplored', layout, 1366)
      await openMap(page)
      assert.equal(await page.js(`document.querySelectorAll(${JSON.stringify(MARKER)}).length`), 0, '未全探索泄漏古站标记')
      assert.equal(await page.js(`document.querySelectorAll(${JSON.stringify(CARD)}).length`), 0)
      await checkRawIds(page)
      report.cases.push({ case: currentCase, markerAbsent: true })

      await boot('discovered', layout, 1366)
      const nav = await navState(page)
      assert.equal(nav.station, 1, '调试空间站导航缺失')
      assert.deepEqual(nav.oldStellar, [], '旧stellar调试导航仍存在')
      await openAncientCard(page)
      await checkRawIds(page)
      report.screenshots.push(await screenshot(page, `${layout}-grave-card`))
      await page.text(CARD, text('ui.playerStationGame.enter'))
      await page.wait(`!!document.querySelector(${JSON.stringify(CONTENT)})`)
      const before = await page.snapshot()
      assert.equal(before.playerStation?.active ?? false, false)
      await page.text(CONTENT, text('ui.playerStationGame.activate'))
      await page.wait(`!!document.querySelector(${JSON.stringify(PANEL)})`)
      await dismiss(page)
      const activated = await page.snapshot()
      assert.equal(activated.playerStation.active, true)
      assert.equal(await page.js(`!!document.querySelector(${JSON.stringify(CHRONICLE)})`), false, '未建成主体不显示养成目标')
      assert.deepEqual(assets(activated), assets(before), '激活凭空改变物资、舰船或人口')
      assert.equal(activated.playerStation.population.people.length, STATION_SOURCE_SIZE)
      assert(activated.playerStation.population.people.every(person => person.status === 'dormant'), '激活凭空复苏人口')
      await page.text(PANEL, text('ui.playerStation.approve'))
      await page.wait('window.__whExpeditionTest.snapshot().playerStation.station.bodyApproved')
      await dismiss(page)
      const approved = await page.snapshot()
      assert.deepEqual(assets(approved), assets(activated), '批准主体提前扣料或发放资产')
      await page.tap('[data-station-section="logistics"]')
      await page.tap('[data-station-dispatch="ships"] input')
      await page.tap('[data-station-single="ships"]')
      await page.wait('!!window.__whExpeditionTest.snapshot().playerStation.bodyFlights?.[0]')
      const transported = await page.snapshot(), delivery = transported.playerStation.bodyFlights?.[0]
      assert.equal(delivery.phase, 'outbound')
      assert.notEqual(delivery.shipId, transported.shipId)
      assert(approved.fleet[delivery.shipId], '运输未绑定原有副船')
      assert.equal(transported.playerStation.shipLocks[delivery.shipId], 'population')
      assert(Object.keys(delivery.cargo).length > 0, '航单无实际物资')
      for (const id of new Set([...Object.keys(approved.warehouse.items), ...Object.keys(transported.warehouse.items)])) {
        assert.equal(transported.warehouse.items[id] ?? 0, (approved.warehouse.items[id] ?? 0) - (delivery.cargo[id] ?? 0), `原仓扣料不守恒:${id}`)
      }
      assert.deepEqual(transported.fleet, approved.fleet, '运输复制或改写原舰船')
      assert.deepEqual(transported.playerStation.population.people, approved.playerStation.population.people)
      const saved = await persistAndRead(page)
      assert.equal(saved.playerStation.bodyFlights?.[0].shipId, delivery.shipId)
      assert.deepEqual(saved.playerStation.bodyFlights?.[0].cargo, delivery.cargo)
      assert.equal(saved.playerStation.shipLocks[delivery.shipId], 'population')
      assert.deepEqual(saved.warehouse.items, transported.warehouse.items)
      await page.send('Page.reload')
      await page.wait('!!window.__whExpeditionTest&&!!document.querySelector(".app-root")')
      await dismiss(page)
      const reloaded = await page.snapshot()
      assert.deepEqual(reloaded.playerStation.bodyFlights?.[0].cargo, delivery.cargo)
      assert.equal(reloaded.playerStation.bodyFlights?.[0].shipId, delivery.shipId)
      assert.equal(reloaded.playerStation.shipLocks[delivery.shipId], 'population')
      await page.text('.app-nav-side', text('ui.playerStationGame.pageTitle'))
      await page.wait(`!!document.querySelector(${JSON.stringify(PANEL)})`)
      await checkRawIds(page)
      report.screenshots.push(await screenshot(page, `${layout}-body-delivery-reloaded`))
      report.cases.push({ case: currentCase, nav, markerCardEntry: true, activationNoAssets: true, approvalNoAssets: true,
        delivery: { shipId: delivery.shipId, cargo: delivery.cargo }, warehouseConserved: true, originalShipLocked: true, savedAndReloaded: true })
    }

    if (shard.debug) {
      const openStation = async () => {
        const visible = `!!document.querySelector(${JSON.stringify(PANEL)})?.getClientRects().length`
        for (let attempt = 0; attempt < 3; attempt++) {
          await dismiss(page)
          try {
            await page.text('.app-nav-side', text('ui.playerStationGame.pageTitle'))
            await page.wait(visible, 5_000)
            await dismiss(page)
            return
          } catch (error) {
            if (attempt === 2) throw error
            await dismiss(page)
          }
        }
      }
      const populationSelects = async () => {
        await page.text(`${CONTENT} .wh-station-tabs[role="tablist"]`, text('ui.playerStationGame.tab.population'))
        await page.tap('[data-station-section="reception"]')
        await page.wait(`!!document.querySelector('${PANEL}[data-station-panel="reception"] .app-player-station-population')`)
        const marked = await page.js(`(()=>{const mode=document.querySelector(${JSON.stringify(`${PANEL}[data-station-panel="reception"] .app-player-station-population select`)});const ship=document.querySelector(${JSON.stringify(`${PANEL}[data-station-panel="reception"] .app-player-station-population .app-station-choice-trigger`)});if(!mode||!ship)return false;mode.setAttribute('data-station-select-probe','mode');ship.setAttribute('data-station-select-probe','ship');return {mode:{value:mode.value,options:mode.options.length},ship:{value:ship.textContent.trim()}}})()`)
        assert(marked && marked.mode && marked.ship, '接手居民选择控件缺失')
        const change = async (selector, label) => {
          if (label === '转运副船') {
            const before = await page.js(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});return {value:el?.textContent.trim()}})()`)
            await page.tap(selector)
            await page.wait('!!document.querySelector(".app-station-choice-modal")')
            const options = await page.js('[...document.querySelectorAll(".app-station-choice-modal [data-station-choice]:not(:disabled)")].map(el=>el.dataset.stationChoice)')
            assert(options.length > 1, `${label} 没有可切换选项`)
            const next = options[1]
            await page.tap(`[data-station-choice=${JSON.stringify(next)}]`)
            await page.wait('!document.querySelector(".app-station-choice-modal")')
            const after = await page.js(`document.querySelector(${JSON.stringify(selector)})?.textContent.trim()`)
            return { from: before.value, to: after }
          }
          const state = await page.js(`(()=>{const el=document.querySelector(${JSON.stringify(selector)});return {value:el?.value,values:[...el?.options??[]].filter(option=>!option.disabled).map(option=>option.value)}})()`)
          assert(state.value && state.values.length > 1, `${label} 没有可切换选项`)
          const next = state.values.find(value => value !== state.value)
          assert(next, `${label} 没有其他选项`)
          const index = state.values.indexOf(next)
          if (page.touch) {
            await page.tap(selector)
            await page.wait('!!document.querySelector(".app-mob-sel")')
            await page.tap(`.app-mob-sel .app-mob-sel-opt:nth-child(${index + 1})`)
          } else {
            await page.js(`document.querySelector(${JSON.stringify(selector)}).focus()`)
            const press = async (key, windowsVirtualKeyCode) => {
              for (const type of ['rawKeyDown', 'keyUp']) {
                await page.send('Input.dispatchKeyEvent', { type, key, code: key, windowsVirtualKeyCode })
              }
            }
            await press('Home', 36)
            for (let i = 0; i < index; i++) await press('ArrowDown', 40)
          }
          await page.wait(`document.querySelector(${JSON.stringify(selector)})?.value===${JSON.stringify(next)}`)
          return { from: state.value, to: next }
        }
        const mode = await change('[data-station-select-probe="mode"]', '接手方式')
        const ship = await change('[data-station-select-probe="ship"]', '转运副船')
        await checkRawIds(page)
        return { mode, ship, touch: page.touch }
      }
      await boot('ready', layout, width)
      await openStation()
      const hudLabels = await page.js(`[...document.querySelectorAll('.app-player-station-hud dt')].map(dt=>dt.textContent.trim())`)
      assert.deepEqual(hudLabels, [text('ui.playerStation.supply'), text('ui.playerStation.demand'),
        text('ui.playerStation.engineersAvailable'), text('ui.playerStationGame.warning.title')], '页头状态读数不完整')
      const tabLabels = await page.js(`[...document.querySelectorAll(${JSON.stringify(CONTENT + ' [role="tab"][data-station-tab]')})].map(tab=>tab.textContent.trim())`)
      assert.deepEqual(tabLabels, TABS.map(tab => text(`ui.playerStationGame.tab.${tab}`)), '页签待办标记污染了页签文案')
      assert.equal(await page.js(`!!document.querySelector('${PANEL}[data-station-panel="deck"] [data-station-deck]')?.getClientRects().length &&
        !!document.querySelector('[data-station-section="logistics"][aria-selected="false"]') && !document.querySelector('${PANEL} .wh-logistics')?.getClientRects().length`),
        true, '建成后应默认显示站内布局并收起运输区')
      await page.tap('[data-station-section="logistics"]')
      await page.wait(`!!document.querySelector('${PANEL}[data-station-panel="logistics"] .wh-logistics .app-station-choice-trigger')?.getClientRects().length`)
      await checkRawIds(page)
      await page.tap('[data-station-section="deck"]')
      await page.wait(`!!document.querySelector('${DECK}')?.getClientRects().length && !document.querySelector('${PANEL} .wh-logistics')?.getClientRects().length`)
      const finale = stationFinale({ page, text, checkRawIds, screenshot, report })
      await finale.goals(false)
      const industryLabel = text('ui.playerStationGame.goals.industry')
      const productionLabel = text('ui.playerStationGame.tab.production')
      await page.tap(`${DIALOG} [data-goal="industry"] button[aria-label=${JSON.stringify(`${industryLabel} · ${productionLabel}`)}]`)
      await finale.closed()
      await page.wait(`document.activeElement===document.querySelector('${PANEL}[data-station-panel="refinery"]') &&
        !!document.querySelector('${PANEL} [id$="-refinery"]')?.getClientRects().length &&
        document.querySelector('${CONTENT} [role="tab"][data-station-tab][aria-selected="true"]')?.textContent.trim()===${JSON.stringify(productionLabel)}`)
      assert.equal(await page.js(`document.querySelector(${JSON.stringify(PANEL)}).scrollTop`), 0, '从发展目标跳转后保留了上一页的滚动位置')
      const tabs = await checkTabs(layout, width)
      const populationSelection = await populationSelects()
      report.cases.push({ case: currentCase, tabs, earlyDeclarationDisabled: true, goalLinkFocusAndScroll: true, populationSelection })

      await boot('wheel', layout, width)
      await openStation()
      const beforeConstruction = await page.snapshot()
      assert.deepEqual(beforeConstruction.playerStation.station.projects, [])
      const lifeRows = await buildFromDeck(page, 1, 'life-support')
      const serviceRows = await buildFromDeck(page, 2, 'service')
      const underConstruction = await persistAndRead(page)
      const projects = state => state.playerStation.station.projects.map(({ cellIndex, kind }) => ({ cellIndex, kind }))
      assert.deepEqual(projects(underConstruction), [{ cellIndex: 1, kind: 'life-support' }, { cellIndex: 2, kind: 'service' }])
      for (const id of new Set([...Object.keys(beforeConstruction.warehouse.items), ...Object.keys(underConstruction.warehouse.items)])) {
        const cost = (PLAYER_FACILITIES['life-support'].bill[id] ?? 0) + (PLAYER_FACILITIES.service.bill[id] ?? 0)
        assert.equal(underConstruction.warehouse.items[id] ?? 0, (beforeConstruction.warehouse.items[id] ?? 0) - cost, id)
      }
      await page.reload()
      await dismiss(page)
      await openStation()
      assert.deepEqual(projects(await page.snapshot()), projects(underConstruction))
      assert.deepEqual(await page.js(`[...document.querySelectorAll('${DECK} [data-state="building"]')].map(el=>Number(el.dataset.cell))`), [1, 2])
      await checkRawIds(page)
      report.screenshots.push(await screenshot(page, `${layout}-${width}-deck-concurrent-reloaded`))
      report.cases.push({ case: currentCase, facilities: Object.keys(PLAYER_FACILITIES).length, preview: page.touch ? 'touch' : 'mouse',
        lifeRows, serviceRows, projects: projects(underConstruction), warehouseConserved: true, savedAndReloaded: true })

      const handoverFixture = await boot('handover', layout, width)
      await openStation()
      const beforeDrill = await page.snapshot()
      await finale.drill()
      const beforeDeclaration = await page.snapshot()
      assert.deepEqual(assets(beforeDeclaration), assets(beforeDrill), '无损演练改变了玩家资产')
      assert.deepEqual(beforeDeclaration.playerStation.campaign.verification, beforeDrill.playerStation.campaign.verification)
      assert.equal(beforeDeclaration.playerStation.campaign.handover, undefined)
      assert.deepEqual(beforeDeclaration.playerStation.campaign.achieved, STATION_STAGE_GOALS)
      assert.equal(beforeDeclaration.playerStation.campaign.independent, false)
      const film = await finale.declare(beforeDeclaration.playerStation, `${layout}-${width}`)
      const declared = await page.snapshot()
      assert.equal(declared.playerStation.campaign.independent, true)
      assert.deepEqual(assets(declared), assets(beforeDeclaration), '确认自主改动了原有资产')
      const afterDeclaration = await persistAndRead(page)
      assert.equal(afterDeclaration.playerStation.campaign.independent, true)
      assert.deepEqual(afterDeclaration.playerStation.campaign.achieved, STATION_STAGE_GOALS)
      assert.deepEqual(assets(afterDeclaration), assets(beforeDeclaration), '保存自主据点后原有资产不一致')
      await page.reload()
      await dismiss(page)
      await openStation()
      const reloadedDeclaration = await page.snapshot()
      await finale.replay(reloadedDeclaration.playerStation.campaign, film)
      assert.deepEqual(reloadedDeclaration.playerStation.campaign, afterDeclaration.playerStation.campaign)
      assert.deepEqual(assets(reloadedDeclaration), assets(beforeDeclaration))
      await checkRawIds(page)
      report.screenshots.push(await screenshot(page, `${layout}-${width}-independent-reloaded`))
      report.cases.push({ case: currentCase, objectiveProgress: film.objectiveProgress, film, deliveries: handoverFixture.deliveries, elapsedMs: handoverFixture.elapsedMs,
        independentlyDeclared: true, assetsConserved: true, savedAndReloaded: true })

      const crewFixture = await boot('crew', layout, width)
      const openCrew = async () => {
        await openStation()
        await page.text(`${CONTENT} .wh-station-tabs[role="tablist"]`, text('ui.playerStationGame.tab.crew'))
      }
      const initialTeam = crewFixture.state.playerStation.crew.teams[0]
      const pending = initialTeam.pending
      const event = CREW_CHOICE_EVENTS.find(entry => entry.id === pending.eventId)
      await openCrew()
      await page.wait(`!!document.querySelector('${CONTENT} [data-station-section="seats"][aria-selected="true"]') &&
        !!document.querySelector('${DISPATCH}')?.getClientRects().length`)
      const pendingBadge = crewFixture.state.playerStation.crew.teams.filter(team => team.pending).length
      assert.equal(await page.js(`document.querySelector(${JSON.stringify(CONTENT + ' [role="tab"][data-station-tab][aria-selected="true"]')})?.dataset.badge ?? null`),
        pendingBadge ? String(pendingBadge) : null, '舰员页签待回复标记与运行状态不一致')
      assert.deepEqual((await page.snapshot()).playerStation.crew.teams[0].pending, pending)
      const shown = await page.js(`(()=>{
        const dispatch=document.querySelector(${JSON.stringify(DISPATCH)}),crew=dispatch.closest('.wh-crew');
        const buttons=[...dispatch.querySelectorAll('button')];
        const seats=crew.querySelector('.wh-crew-seats');
        return { text:dispatch.innerText, top:seats.firstElementChild===dispatch &&
            !document.querySelector('.app-station-crew-create-modal'),
          buttons:buttons.map(b=>({text:b.innerText,title:b.title,width:b.clientWidth,scrollWidth:b.scrollWidth,height:b.offsetHeight})) };
      })()`)
      assert(shown.top, `待回复通讯没有显示在舰位区首位 ${JSON.stringify(shown)}`)
      assert(shown.text.includes(initialTeam.name) && shown.text.includes(text(event.descId)))
      assert.equal(shown.buttons.length, 2)
      for (const [index, reward] of pending.options.entries()) {
        const item = (reward.kind === 'skill' ? CREW_SKILLS : CREW_TRAITS).find(entry => entry.id === reward.id)
        const button = shown.buttons[index]
        assert(button.text.includes(text(item.nameId)) && button.text.includes(text(item.descId)))
        assert.equal(button.title, '', '结果仍依赖悬停')
        assert(button.height >= 44 && button.scrollWidth <= button.width + 2, '选项过小或内容横向裁切')
      }
      await checkRawIds(page)
      report.screenshots.push(await screenshot(page, `${layout}-${width}-crew-pending`))
      const choice = width < 500 ? 1 : 0
      await page.tap(`${DISPATCH} .app-player-station-crew-options > button:nth-child(${choice + 1})`)
      await page.wait(`!document.querySelector(${JSON.stringify(DISPATCH)})`)
      const pendingRemaining = (await page.snapshot()).playerStation.crew.teams.filter(team => team.pending).length
      assert.equal(await page.js(`document.querySelector(${JSON.stringify(CONTENT + ' [role="tab"][data-station-tab][aria-selected="true"]')})?.dataset.badge ?? null`),
        pendingRemaining ? String(pendingRemaining) : null, '回复通讯后页签待办标记未随真实命令更新')
      const savedCrew = (await persistAndRead(page)).playerStation.crew
      const savedTeam = savedCrew.teams[0]
      assert.equal(savedTeam.pending, undefined)
      assert(crewHasReward(savedTeam, pending.options[choice]))
      assert(!crewHasReward(savedTeam, pending.options[1 - choice]))
      assert.equal(savedTeam.skills.length, initialTeam.skills.length, '回复不应免费学会技能')
      assert.equal(savedTeam.eventCount, initialTeam.eventCount, '回复不应重复计事件')
      await page.reload()
      await dismiss(page)
      await openCrew()
      await page.tap('[data-station-section="seats"]')
      await page.wait(`!!document.querySelector('${PANEL}[data-station-panel="seats"] [data-crew-seat]')?.getClientRects().length`)
      assert.equal(await page.js(`document.querySelectorAll(${JSON.stringify(DISPATCH)}).length`), 0)
      const reloadedTeam = (await page.snapshot()).playerStation.crew.teams[0]
      assert.equal(reloadedTeam.pending, undefined)
      assert(crewHasReward(reloadedTeam, pending.options[choice]))
      assert(!crewHasReward(reloadedTeam, pending.options[1 - choice]))
      await page.tap('[data-station-section="roster"]')
      await page.wait(`!!document.querySelector('${PANEL}[data-station-panel="roster"] .wh-crew-roster')?.getClientRects().length`)
      await page.tap(`${CONTENT} .wh-crew > header button.app-btn.is-primary`)
      await page.wait('!!document.querySelector(".app-station-crew-create-modal")')
      assert.equal(await page.js('!!document.querySelector(".app-station-crew-create-modal select:not([hidden])")'), false,
        '组建团队弹窗仍显示等级下拉框')
      report.screenshots.push(await screenshot(page, `${layout}-${width}-crew-create-modal`))
      await page.tap('.app-station-crew-create-modal .app-modal-head .app-btn')
      await page.wait('!document.querySelector(".app-station-crew-create-modal")')
      await page.wait(`!!document.querySelector('${CONTENT} [data-station-section="roster"][aria-selected="true"]')`)
      await page.tap('[data-station-section="skills"]')
      await page.js(`document.querySelector('[data-station-section="skills"]')?.click()`)
      await sleep(500)
      const skillNavigation = await page.js(`(()=>({sections:[...document.querySelectorAll('${CONTENT} [data-station-section]')].map(el=>({key:el.dataset.stationSection,selected:el.getAttribute('aria-selected'),display:getComputedStyle(el).display,rect:!!el.getClientRects().length})),service:[...document.querySelectorAll('${CONTENT} .app-player-station-crew-service')].map(el=>({rect:!!el.getClientRects().length,hidden:el.closest('[hidden]')?.getAttribute('class')??null}))}))()`)
      assert(skillNavigation.sections.some(entry => entry.key === 'skills' && entry.selected === 'true') &&
        skillNavigation.service.some(entry => entry.rect), `技能子页未切换 ${JSON.stringify(skillNavigation)}`)
      await page.tap(`${PANEL}[data-station-panel="skills"] .app-player-station-crew-service .app-station-choice-trigger`)
      await page.wait('!!document.querySelector(".app-station-choice-modal")')
      await page.tap('.app-station-choice-modal .app-modal-head .app-btn')
      await page.wait('!document.querySelector(".app-station-choice-modal")')
      report.cases.push({ case: currentCase, crewDispatch: { outcomesVisibleWithoutHover: true, geometry: shown.buttons,
        choice, eventId: event.id, selectedReward: pending.options[choice], savedAndReloaded: true,
        createTeamModal: true, trainerSkillModal: true } })

      const sourceFixture = await boot('source', layout, width)
      const sourceLoaded = loadSaveFile(sourceFixture.save).state
      assert.deepEqual(sourceLoaded.playerStation.sourceShips, [sourceFixture.shipId])
      assert.equal(sourceLoaded.playerStation.shipLocks[sourceFixture.shipId], 'population')
      assert.equal(sourceLoaded.playerStation.population.people[0].status, 'protected')
      await fs.writeFile(path.join(OUTPUT, `${layout}-${width}-source-save.json`), sourceFixture.save)
      await page.text('.app-nav-side', text('ui.playerStationGame.pageTitle'))
      await page.wait(`!!document.querySelector(${JSON.stringify(PANEL)})`)
      await dismiss(page)
      await page.text(`${CONTENT} .wh-station-tabs[role="tablist"]`, text('ui.playerStationGame.tab.population'))
      await page.wait(`!!document.querySelector(${JSON.stringify(PANEL + ' .app-player-station-population')})`)
      await checkRawIds(page)
      const beforeReturn = await page.snapshot()
      assert.deepEqual(beforeReturn.playerStation.sourceShips, [sourceFixture.shipId])
      assert.equal(beforeReturn.playerStation.population.plan.stopped, false)
      const returnInPopulation = await page.js(`!![...document.querySelectorAll(${JSON.stringify(PANEL + ' button')})].find(button=>button.textContent.trim()===${JSON.stringify(text('ui.playerStationGame.returnSourceShip'))})`)
      report.screenshots.push(await screenshot(page, `${layout}-${width}-source-population`))
      if (!returnInPopulation) {
        report.failures.push({ case: currentCase, check: 'populationReturnEntryPresent', actualTab: 'construction' })
        await page.text(`${CONTENT} .wh-station-tabs[role="tablist"]`, text('ui.playerStationGame.tab.construction'))
      }
      report.screenshots.push(await screenshot(page, `${layout}-${width}-source-before-return`))
      await page.text(PANEL, text('ui.playerStationGame.returnSourceShip'))
      await page.wait('window.__whExpeditionTest.snapshot().playerStation.delivery?.target==="return"')
      const returning = await page.snapshot(), returnTrip = returning.playerStation.delivery
      assert.equal(returnTrip.shipId, sourceFixture.shipId)
      assert.equal(returnTrip.durationMs, 120_000)
      assert.deepEqual(returnTrip.cargo, {})
      assert(returnTrip.progressMs < returnTrip.durationMs)
      assert.equal(returning.playerStation.shipLocks[sourceFixture.shipId], 'population')
      assert.equal(returning.playerStation.sourceShips?.includes(sourceFixture.shipId) ?? false, false)
      assert.equal(returning.playerStation.population.plan, undefined)
      assert.deepEqual(assets(returning), assets(beforeReturn), '来源船返回改变原仓、真实舰船或人口')
      const returnSaved = await persistAndRead(page)
      assert.equal(returnSaved.playerStation.delivery.target, 'return')
      assert.equal(returnSaved.playerStation.delivery.shipId, sourceFixture.shipId)
      assert.equal(returnSaved.playerStation.delivery.durationMs, 120_000)
      assert.equal(returnSaved.playerStation.shipLocks[sourceFixture.shipId], 'population')
      await fs.writeFile(path.join(OUTPUT, `${layout}-${width}-return-save.json`), await page.js(`localStorage.getItem(${JSON.stringify(SAVE_KEY)})`))
      await checkRawIds(page)
      report.screenshots.push(await screenshot(page, `${layout}-${width}-source-return-started`))
      report.cases.push({ case: currentCase, sourceReturn: { entryTab: returnInPopulation ? 'population' : 'construction', shipId: sourceFixture.shipId,
        target: returnTrip.target, durationMs: returnTrip.durationMs, lockRetained: true, assetsUnchanged: true, sourceAndReturnLoadValidated: true, waitedForArrival: false } })

      await boot('discovered', layout, width, false)
      const hidden = await navState(page)
      assert.equal(hidden.station, 0, '调试关闭仍显示空间站导航')
      assert.deepEqual(hidden.oldStellar, [])
      await openAncientCard(page)
      assert.equal(await page.js(`document.querySelector(${JSON.stringify(CARD)})?.querySelectorAll('button').length`), 0, '调试关闭仍显示进入按钮')
      await checkRawIds(page)
      report.screenshots.push(await screenshot(page, `${layout}-${width}-debug-off-card`))
      report.cases.push({ case: currentCase, navAbsent: true, entryAbsent: true, discoveredMarkerAndCardRemain: true })
    }

    if (shard.transport) {
      currentCase = shard.id + '-transport'
      const { transportSmoke } = require('./transportSmoke.cjs')
      await transportSmoke({ layout, width, page, boot, dismiss, text, report, screenshot, persistAndRead, checkRawIds })
    }

    report.exceptions = connection.errors
    assert.deepEqual(report.exceptions, [], '浏览器未捕获异常')
    assert.deepEqual(report.consoleErrors, [], '浏览器console.error')
    assert.equal(report.failures.length, 0, `界面断言失败${report.failures.length}项，逐项见report.failures`)
    report.success = true
    console.log(shard.id, '完成', report.cases.length, '组，截图', report.screenshots.length)
  } catch (error) {
    report.failedCase = currentCase
    report.error = String(error.stack ?? error)
    report.exceptions = connection?.errors ?? []
    if (page) {
      report.body = await page.js('document.body.innerText').catch(() => '')
      report.geometry = await geometry(page).catch(() => null)
      report.panelAncestors = await page.js(`(()=>{const rows=[];for(let el=document.querySelector(${JSON.stringify(PANEL)});el;el=el.parentElement){const css=getComputedStyle(el),rect=el.getBoundingClientRect();rows.push({tag:el.tagName,class:el.className,width:el.clientWidth,height:el.clientHeight,scrollHeight:el.scrollHeight,display:css.display,flex:css.flex,overflow:css.overflow,rect:rect.toJSON()})}return rows})()`).catch(() => [])
      report.screenshots.push(await screenshot(page, 'failure').catch(() => ''))
    }
    throw error
  } finally {
    socket?.close()
    parentPort.postMessage(report)
  }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
