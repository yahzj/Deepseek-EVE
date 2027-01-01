const assert = require('node:assert/strict')
const { buildSimContext } = require('../../packages/data/src/index.ts')
const { loadSaveFile } = require('../../packages/core/src/save.ts')
const { commsGameClock } = require('../../packages/core/src/comms.ts')
const { TASK_FIND_HUMANS } = require('../../packages/core/src/onboarding.ts')
const { PlayerStationGameRuntime } = require('../../packages/core/src/playerStation/gameRuntime.ts')
const { STATION_STAGE_GOALS } = require('../../packages/core/src/playerStation/campaign.ts')
const { STATION_INDEPENDENCE_PROSPERITY } = require('../../packages/core/src/playerStation/prosperity.ts')
const { beforeArrival } = require('./fixture.ts')
const { sleep } = require('../wormhole-expedition-journey-shared.cjs')

const KEY = 'whale:idle:station-preview'
const TASKS = '.app-imp-quests'
const FIRST_TASK_CARD = '.app-win-body .wh-first-task'
const FIRST_TASK_REVIEW = '.app-win-body .wh-first-review'
const ENTRY = '[data-station-task-entry]'
const MAP = '[data-station-task-map]'
const START = '[data-station-bulk="start"]'
const STOP = '[data-station-bulk="stop"]'
const PROGRESS = '[data-station-progress]'
const CHRONICLE = '[data-station-chronicle]'
const DIALOG = '.sf-dialog[role="dialog"][aria-modal="true"]'
const FINALE = '[data-station-finale]'
const DISCOVERY = 'msg-station-discovery'
const RESIDENT = 'msg-station-resident'
const PRODUCTION = 'msg-station-production'
const INDEPENDENCE = 'msg-station-independence'
const MAIL = [DISCOVERY, RESIDENT, PRODUCTION, INDEPENDENCE]
const ctx = { ...buildSimContext(), stationPreview: true }

function assertManifest(state, shipId, status, trips) {
  assert.deepEqual(state.stationSupply, { shipId, status, trips })
  assert.notEqual(state.shipId, shipId)
  assert(state.fleet[shipId])
  const { shipLocks } = state.playerStation
  const delivery = state.playerStation.bodyFlights?.[0]
  if (status === 'stopped') {
    assert.equal(delivery, undefined)
    assert.equal(shipLocks[shipId], undefined)
  } else {
    assert.equal(delivery.phase, 'outbound')
    assert.equal(delivery.shipId, shipId)
    assert.equal(shipLocks[shipId], 'population')
    assert(Object.keys(delivery.cargo).length)
  }
}

function assertTransfer(previous, current, arrival) {
  const inbound = arrival ? previous.playerStation.bodyFlights[0].cargo : {}
  const outbound = current.playerStation.bodyFlights?.[0]?.cargo ?? {}
  const warehouse = previous.warehouse.items
  const stock = previous.playerStation.station.bodyMaterials
  const received = current.playerStation.station.bodyMaterials
  for (const id of Object.keys({ ...warehouse, ...current.warehouse.items, ...stock, ...received, ...inbound, ...outbound })) {
    assert.equal(current.warehouse.items[id] ?? 0, (warehouse[id] ?? 0) - (outbound[id] ?? 0), '原仓扣料不符 ' + id)
    assert.equal(received[id] ?? 0, (stock[id] ?? 0) + (inbound[id] ?? 0), '主体入账不符 ' + id)
  }
}

function assertMail(state, expected, read = false) {
  assert.deepEqual(MAIL.filter(id => state.commsDelivered?.[id] !== undefined), expected)
  for (const id of expected) {
    assert(!state.commsPopups?.includes(id), id + ' 不应进入弹窗队列')
    if (read) assert.equal(state.commsRead?.[id], true, id + ' 已读丢失')
  }
  return expected.map(id => state.commsDelivered[id])
}

// 对重开的旧档走正式规则，拒绝结果不会回灌到页面。
function rejectDuplicate(save) {
  const state = loadSaveFile(save).state
  const runtime = new PlayerStationGameRuntime(state, ctx)
  const before = structuredClone(state)
  assert.deepEqual(runtime.command('declare', {}), { ok: false, reason: 'completed' })
  assert.deepEqual(state, before, '重复确认改动了存档')
}

// 目标、交班复核、演出和纪事共用挂在 app-root 下的弹窗。两条路径都走正式按钮。
function stationFinale({ page, text, checkRawIds, screenshot, report }) {
  const label = key => text('ui.playerStationGame.finale.' + key)
  const click = key => page.text(DIALOG, label(key))
  const visible = (selector, timeout) => page.wait(`!!document.querySelector(${JSON.stringify(selector)})?.getClientRects().length`, timeout)
  const closed = () => page.wait(`!document.querySelector('${DIALOG}') && !!document.querySelector('${CHRONICLE}[aria-expanded="false"]')`)
  const noDeclaration = async () => {
    assert.equal(await page.js(`document.querySelectorAll('${DIALOG} [data-station-declare]').length`), 0, '仍可发起交班')
  }

  const checks = ['life', 'production', 'association', 'guard', 'defense']
  const start = DIALOG + ' [data-station-drill="start"]'
  const proof = DIALOG + ' [data-station-proof="drill"].sf-ok'
  const reviewButton = DIALOG + ' [data-station-declare="review"]'
  const confirm = DIALOG + ' [data-station-declare="confirm"]'
  let drillProof
  const content = selector => page.js(`document.querySelector(${JSON.stringify(selector)})?.textContent.trim()`)
  async function pane(index) {
    const button = DIALOG + ' .sf-switch button:nth-child(' + index + ')'
    if (await page.js(`!!document.querySelector('${button}')?.getClientRects().length`)) {
      await page.tap(button)
      await visible(button + '[aria-pressed="true"]')
    }
  }

  async function readiness(fulfilled) {
    const rows = await page.js(`[...document.querySelectorAll('${DIALOG} [data-handover]')].map(row => ({
      key: row.dataset.handover, ready: row.classList.contains('sf-ok'), blocked: row.classList.contains('sf-warn')
    }))`)
    assert.deepEqual(rows.map(row => row.key), checks)
    assert(rows.every(row => row.ready !== row.blocked))
    const ready = rows.filter(row => row.ready).map(row => row.key)
    if (fulfilled) assert.deepEqual(ready, fulfilled, '交班条件与合成档不符')
    return ready
  }

  async function goals(eligible, fulfilled) {
    await page.tap(CHRONICLE)
    await visible(DIALOG + ' [data-station-handover]')
    const score = await page.js(`Number(document.querySelector('${DIALOG} [data-station-prosperity]').dataset.stationProsperity)`)
    const ready = await readiness(fulfilled)
    assert.equal(score >= STATION_INDEPENDENCE_PROSPERITY && ready.length === checks.length, eligible)
    if (fulfilled || eligible) assert.equal(score, STATION_INDEPENDENCE_PROSPERITY)
    assert.equal(await content(CHRONICLE + '[aria-expanded="true"]'), text('ui.stationFarewell.035'))
    if (eligible) await visible(reviewButton + ':enabled')
    else await noDeclaration()
    await pane(2)
    await visible(DIALOG + ' [data-goal]')
    const items = await page.js(`[...document.querySelectorAll('${DIALOG} [data-goal]')].map(el=>({
      id:el.dataset.goal,done:el.classList.contains('is-complete'),facts:el.querySelector('p')?.innerText.trim()
    }))`)
    assert.deepEqual(items.map(item => item.id), STATION_STAGE_GOALS)
    assert(items.every(item => item.facts), '目标缺少进度说明')
    const done = items.filter(item => item.done).length
    const progress = text('ui.stationFarewell.003').replace('{p1}', done).replace('{p2}', items.length)
    assert.equal(await content(DIALOG + ' .sf-pane:has(.sf-goals) > h3'), progress)
    if (fulfilled || eligible) assert.equal(done, STATION_STAGE_GOALS.length, '养成档成长纪事丢失')
    if (fulfilled || eligible) await pane(1)
    await checkRawIds(page)
    return progress
  }

  async function drill() {
    await goals(false, checks.slice(0, 4))
    await visible(start + ':enabled')
    assert.equal(await content(proof), undefined)
    await page.tap(start)
    await visible(DIALOG + ' [data-station-drill="cancel"]')
    await noDeclaration()
    const result = DIALOG + ' [data-station-drill-result]'
    await visible(result, 180_000)
    assert.equal(await page.js(`document.querySelector('${result}').dataset.stationDrillResult`), 'passed', await content(result))
    await visible(reviewButton + ':enabled')
    await readiness(checks)
    drillProof = await content(proof)
    assert(drillProof)
    await checkRawIds(page)
    await click('exit')
    await closed()
  }

  async function review() {
    const progress = await goals(true, checks)
    assert.equal(await content(proof), drillProof)
    await page.tap(reviewButton)
    await visible(confirm + ':enabled')
    await readiness(checks)
    assert.equal(await content(proof), drillProof)
    assert((await page.js(`document.querySelector('${DIALOG}').innerText`)).includes(label('confirm')))
    return progress
  }

  async function ledger(campaign) {
    await visible(DIALOG + ' ' + FINALE)
    await noDeclaration()
    assert.equal(await page.js(`document.querySelector('${CHRONICLE}').textContent.trim()`), label('open'))
    await pane(2)
    const entries = await page.js(`[...document.querySelectorAll('${DIALOG} [data-entry]')].map(el=>el.dataset.entry)`)
    assert.deepEqual(entries, campaign.chronicle.map(entry => entry.kind))
    assert(entries.length > 0, '养成档缺少交班纪事')
    await pane(1)
    await page.tap(FINALE + ' details summary')
    await visible(FINALE + ' details[open] > div')
    const transcript = await page.js(`[...document.querySelectorAll('${FINALE} details > div')].map(el=>
      [...el.children].map(line=>line.innerText.trim()))`)
    assert.equal(transcript.length, 5)
    assert(transcript.every(act => act.length === 3 && act.every(Boolean)), '交班记录缺少幕名、正文或附注')
    assert.equal(transcript[0][0], text('ui.stationMail.001'))
    assert.equal(transcript.at(-1)[0], text('ui.stationMail.007'))
    await checkRawIds(page)
    await page.tap(FINALE + ' details summary')
    return transcript
  }

  async function declare(before, name, watchAll = false) {
    const objectiveProgress = await review()
    const callsign = before.association.callsign
    assert(callsign && (await content(DIALOG + ' [data-station-handover] .sf-receipt')).includes(callsign))
    await page.tap(confirm)
    const scene = DIALOG + ' .sf-scene'
    await visible(scene + '[data-act="0"]')
    assert.equal(await page.js(`document.querySelector('${scene} progress').max`), 60)
    const facilities = await page.js(`[...document.querySelectorAll('${scene} [data-shot="cells"] [data-facility]')].map(el=>el.dataset.facility)`)
    assert.deepEqual([...facilities].sort(), before.station.cells.map(cell => cell.kind).sort())
    await click('pause')
    const elapsed = () => page.js(`document.querySelector('${scene} progress').value`)
    const paused = await elapsed()
    report.screenshots.push(await screenshot(page, name + '-film'))
    await sleep(200)
    assert.equal(await elapsed(), paused, '暂停后演出仍在推进')
    await checkRawIds(page)
    await click('resume')
    const captions = []
    if (watchAll) {
      for (let act = 0; act < 5; act++) {
        await visible(scene + `[data-act="${act}"]`)
        await checkRawIds(page)
        captions.push(await page.js(`document.querySelector('${DIALOG} .sf-caption').innerText`))
      }
      await visible(FINALE)
    } else {
      await click('read')
    }
    const transcript = await ledger(before.campaign)
    assert.equal(transcript[3][0], text('ui.stationFarewell.029'))
    assert.equal(transcript[3][2], drillProof)
    assert(transcript[4][2].includes(callsign))
    captions.forEach((caption, i) => assert(transcript[i].every(line => caption.includes(line)), '演出字幕与纪事不一致 ' + i))
    await click('free')
    await closed()
    await visible('[role="tabpanel"][id$="-construction-panel"] [data-station-deck]')
    return { objectiveProgress, facilities, transcript, actsWatched: captions.length, drillProof, callsign }
  }

  async function replay(campaign, film) {
    const snap = campaign.handover
    assert(snap && snap.entries > 0, '交班存档缺少快照')
    assert.equal(snap.entries, campaign.chronicle.length)
    const transfer = snap.transfer
    assert(transfer && transfer.kind === 'drill' && transfer.peaceful && transfer.callsign === film.callsign)
    assert.equal(transfer.prosperity, STATION_INDEPENDENCE_PROSPERITY)
    assert(transfer.deployed >= 744 && transfer.destroyed > 0 && transfer.destroyed <= transfer.deployed && transfer.ammo > 0)
    const figures = film.drillProof.replaceAll(',', '').match(/\d+/g).map(Number)
    assert.deepEqual(figures, [transfer.deployed, transfer.destroyed, transfer.ammo], '演练结果与交班快照不一致')
    assert.deepEqual(snap.cells.map(cell => cell.kind), film.facilities)
    await page.tap(CHRONICLE)
    assert.deepEqual(await ledger(campaign), film.transcript, '重读交班记录发生变化')
    await click('replay')
    await visible(DIALOG + ' .sf-scene[data-act="0"]')
    await click('still')
    await visible(DIALOG + ' .sf-scene[data-reduced="true"]')
    await click('skip')
    await visible(DIALOG + ' ' + FINALE)
    await noDeclaration()
    await checkRawIds(page)
  }

  return { goals, drill, review, declare, replay, closed, click }
}

// 旋转布局下，祖先的 overflow 轴与屏幕轴并不一致。只按视口取候选点，由浏览器实际命中判定裁切和遮挡。
async function rotatedTap(page, selector, { timeout = 20_000, trace, mouse = false } = {}) {
  const end = Date.now() + timeout
  let result
  do {
    result = await page.js(`(async()=>{
      const el=document.querySelector(${JSON.stringify(selector)})
      if(!el)return {reason:'missing'}
      if(el.closest(':disabled,[aria-disabled="true"],[inert]'))return {reason:'disabled'}
      const panel=el.closest('.app-settings-list')
      const sample=()=>{
        const {x,y,width,height}=el.getBoundingClientRect()
        const active=document.activeElement
        const focus=active?.id||active?.tagName
        return {x,y,width,height,scrollTop:panel?.scrollTop,focus}
      }
      const before=sample()
      el.scrollIntoView({block:panel?'center':'nearest',inline:'nearest',behavior:'instant'})
      // 让合成线程提交滚动位置。连续几帧位置和焦点都不再变化，才重新命中测试。
      let last=sample(),stable=0,changes=0
      const required=panel?5:2
      for(let frame=0;frame<24&&stable<required;frame++){
        await new Promise(resolve=>requestAnimationFrame(resolve))
        if(!el.isConnected)return {reason:'replaced'}
        const now=sample()
        if(JSON.stringify(last)===JSON.stringify(now))stable++
        else{changes++;stable=0}
        last=now
      }
      if(stable<required)return {reason:'moving',before,last}
      if(el.closest(':disabled,[aria-disabled="true"],[inert]'))return {reason:'disabled'}
      const box=el.getBoundingClientRect()
      const left=Math.max(0,box.left),right=Math.min(innerWidth,box.right)
      const top=Math.max(0,box.top),bottom=Math.min(innerHeight,box.bottom)
      if(right-left<1||bottom-top<1)return {reason:'outside viewport',rect:box.toJSON()}
      const fractions=[.5,.25,.75,.1,.9]
      for(const fy of fractions)for(const fx of fractions){
        const x=left+(right-left)*fx,y=top+(bottom-top)*fy
        const hit=document.elementFromPoint(x,y)
        if(hit && (hit===el||el.contains(hit)))return {point:{x,y},before,last,changes}
      }
      return {reason:'occluded',rect:box.toJSON()}
    })()`)
    if (result.point) {
      if (trace) Object.assign(trace, result)
      if (mouse) {
        await page.send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...result.point })
        await page.send('Input.dispatchMouseEvent', { type: 'mousePressed', ...result.point, button: 'left', clickCount: 1 })
        await page.send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...result.point, button: 'left', clickCount: 1 })
      } else {
        await page.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [result.point] })
        await sleep(60)
        await page.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      }
      await sleep(120)
      return
    }
    await sleep(100)
  } while (Date.now() < end)
  assert.fail('旋转触屏控件不可达 ' + selector + ' ' + JSON.stringify(result))
}

// 只在本次试玩的页面实例上适配，覆盖 text、页签及弹层内部调用的 tap。
async function previewSmoke(options) {
  const { page } = options
  const original = page.tap
  const own = Object.hasOwn(page, 'tap')
  page.tap = async (selector, settings) => {
    if (page.touch && await page.js("!!document.querySelector('.app-root.is-mobile-rot')")) {
      // 任务页入口在旋转层内，Chrome 触屏模拟会出现元素命中检查通过但触摸事件没有落到按钮。保持真实 DOM 点击链，改用同坐标的鼠标输入。
      const adjusted = selector === ENTRY ? { ...(settings ?? {}), mouse: true } : settings
      return rotatedTap(page, selector, adjusted)
    }
    return original.call(page, selector, settings)
  }
  try {
    await runPreview(options)
  } finally {
    if (own) page.tap = original
    else delete page.tap
  }
}

async function runPreview({ layout, width, handoverOnly, supplyOnly, page, boot, navigate, dismiss, openMap, openAncientCard, navState, checkRawIds, checkTabs,
  buttonDisabled, text, assets, screenshot, report, MARKER, CARD, CONTENT, PANEL, SAVE_KEY }) {

  const finale = stationFinale({ page, text, checkRawIds, screenshot, report })
  const count = selector => page.js(`document.querySelectorAll(${JSON.stringify(selector)}).length`)
  const waitFor = selector => page.wait(`!!document.querySelector(${JSON.stringify(selector)})?.getClientRects().length`)
  const includes = (selector, value) => page.wait(`document.querySelector(${JSON.stringify(selector)})?.innerText.includes(${JSON.stringify(value)})`)
  const local = `localStorage.getItem(${JSON.stringify(SAVE_KEY)})`

  async function isolation(enabled, stationVisible = enabled) {
    assert.equal(await page.js('location.hostname'), '127.0.0.1')
    assert.equal(await page.js(`localStorage.getItem('${KEY}')`), enabled ? '1' : null)
    const otherFlags = await page.js(`['whale-idle:debug','whale-idle:wh-expedition-test','whale-idle:future-wormhole']
      .filter(key=>localStorage.getItem(key)==='1')`)
    assert.deepEqual(otherFlags, [])
    assert.equal(await page.js('!!(window.__whExpeditionTest || window.__whalePlanetaryTest)'), false)
    // 空间站已进入正式主导航。预览开启且成长档完成星图扫描时显示入口，关闭预览时仍隐藏。
    assert.deepEqual(await navState(page), { station: stationVisible ? 1 : 0, oldStellar: [] })
    assert.equal(await count('.app-debug-wrap,.app-debug-pop,[data-nav-page="industryHud"],[data-page="industryHud"],[data-page="planetary"],[data-page="stellar"]'), 0)
    assert.equal(await buttonDisabled(page, '.app-nav-side', text('ui.hud.101')), null)
    assert.equal(await buttonDisabled(page, '.app-header', text('ui.App.058')), null)
    await checkRawIds(page)
  }

  async function reopen(layout, flag) {
    await navigate(layout, flag)
    await dismiss(page)
    await isolation(flag !== false)
  }

  async function savePage() {
    await dismiss(page)
    await page.text('.app-header', text('ui.App.010'))
    await page.tap('#settings-tab-account')
    await waitFor('#settings-panel-account')
    const selector = '#settings-panel-account button[data-wh-station-save]'
    const stamp = await page.js(`(()=>{
      const buttons=[...document.querySelectorAll('#settings-panel-account button')]
        .filter(b=>b.textContent.trim()===${JSON.stringify(text('ui.App.063'))})
      if(buttons.length!==1)throw Error('未能唯一定位保存按钮')
      const el=buttons[0]
      el.dataset.whStationSave=''
      for(const type of ['touchstart','touchend','touchcancel','click']){
        el.addEventListener(type,event=>{
          if(event.isTrusted)el.dataset.whStationSave+=' '+type
        },{capture:true,passive:true})
      }
      return JSON.parse(${local}).savedAtWallMs
    })()`)
    const updated = `JSON.parse(${local}).savedAtWallMs > ${stamp}`
    const events = `document.querySelector('${selector}')?.dataset.whStationSave`
    for (let attempt = 1; attempt <= 2; attempt++) {
      const trace = { attempt, stamp }
      if (page.touch) (report.saveTouches ??= []).push(trace)
      await page.tap(selector, { trace })
      trace.events = await page.js(events)
      if (!trace.events?.includes('click')) {
        await sleep(700)
        trace.events = await page.js(events)
      }
      if (trace.events?.includes('click')) break
      // 仅在没有收到可信点击、也没有新存盘时重试一次。业务按钮绝不重发。
      assert(attempt === 1 && !(await page.js(updated)), '保存未收到真实点击 ' + JSON.stringify(trace))
    }
    await page.wait(updated)
    await page.tap('.app-settings-foot button.is-primary')
    const save = await page.js(local)
    assert.deepEqual(JSON.parse(save).state.logs, [], '正式网页存档不应写入运行日志')
    return { save, state: loadSaveFile(save).state }
  }

  // 未读角标占用第一个 span，两种布局的导航名称都在最后一个 span。
  async function nav(labelId) {
    await dismiss(page)
    const label = text(labelId)
    const found = await page.js(`(()=>{
      const buttons=[...document.querySelectorAll('.app-nav-side .app-nav-item')]
      const el=buttons.find(b=>b.lastElementChild?.textContent.trim()===${JSON.stringify(label)})
      if(!el)return false
      document.querySelector('[data-wh-journey-action]')?.removeAttribute('data-wh-journey-action')
      el.setAttribute('data-wh-journey-action','1')
      return true
    })()`)
    assert(found, '导航缺失 ' + label)
    await page.tap('[data-wh-journey-action]')
    await page.wait(`document.querySelector('[data-wh-journey-action]')?.classList.contains('is-active')`)
  }

  async function tasks() {
    await nav('ui.App.008')
    await page.text('.app-task-tabs', text('ui.Expedition.302'))
    await page.wait(`!!document.querySelector('${TASKS}')`)
    await firstTaskLesson()
  }

  async function firstTaskLesson() {
    const marker = 'whale:station-smoke:first-task-lesson'
    if (await page.js(`sessionStorage.getItem(${JSON.stringify(marker)}) === '1'`)) return
    const inlineCard = `${FIRST_TASK_CARD}:has(.wh-lesson-inline)`
    const resumeCard = `${FIRST_TASK_CARD}:has(.wh-first-resume button)`
    const taskId = await page.js(`document.querySelector(${JSON.stringify(inlineCard)})?.dataset.firstTask ?? document.querySelector(${JSON.stringify(resumeCard)})?.dataset.firstTask ?? ''`)
    assert(taskId, '任务页没有可教学的第一次任务卡片')
    const card = `${FIRST_TASK_CARD}[data-first-task=${JSON.stringify(taskId)}]`
    const inline = `${card} .wh-lesson-inline`
    const resume = `${card} .wh-first-resume button`
    if (!await page.js(`!!document.querySelector(${JSON.stringify(inline)})`)) {
      if (await page.js(`!!document.querySelector(${JSON.stringify(resume)})`)) await page.tap(resume)
    }
    await page.wait(`!!document.querySelector(${JSON.stringify(inline)})`)
    const counter = () => page.js(`document.querySelector(${JSON.stringify(inline + ' .ex-ob-count')})?.textContent.trim() ?? ''`)
    const first = await counter()
    assert(/^1 \/ \d+$/.test(first), '新手教学没有从第一步开始 ' + first)
    const total = Number(first.split('/')[1])
    assert(total >= 2, '新手教学步骤不足 ' + first)
    await page.tap(`${inline} .ex-ob-nav button.is-primary`)
    await page.wait(`document.querySelector(${JSON.stringify(inline + ' .ex-ob-count')})?.textContent.trim()==='2 / ${total}'`)
    await page.tap(`${inline} .ex-ob-nav .ex-ob-btn:not(.is-primary)`)
    await page.wait(`document.querySelector(${JSON.stringify(inline + ' .ex-ob-count')})?.textContent.trim()==='1 / ${total}'`)
    await page.tap(`${inline} .ex-ob-actions > .ex-ob-btn.is-quiet`)
    await page.wait(`!document.querySelector(${JSON.stringify(inline)}) && !!document.querySelector(${JSON.stringify(resume)})`)
    await page.tap(resume)
    await page.wait(`document.querySelector(${JSON.stringify(inline + ' .ex-ob-count')})?.textContent.trim()==='1 / ${total}'`)
    for (let step = 1; step < total; step++) {
      await page.tap(`${inline} .ex-ob-nav button.is-primary`)
      if (step + 1 < total) await page.wait(`document.querySelector(${JSON.stringify(inline + ' .ex-ob-count')})?.textContent.trim()==='${step + 1} / ${total}'`)
    }
    await page.tap(`${inline} .ex-ob-nav button.is-primary`)
    await page.wait(`!document.querySelector(${JSON.stringify(inline)}) && !!document.querySelector(${JSON.stringify(resume)})`)
    const review = FIRST_TASK_REVIEW
    if (await page.js(`!!document.querySelector(${JSON.stringify(review)})`)) {
      await page.tap(`${review} summary`)
      const replay = `${review} > div button`
      await page.wait(`!!document.querySelector(${JSON.stringify(replay)})`)
      await page.tap(replay)
      await page.wait(`!!document.querySelector('.wh-lesson-dialog[role="dialog"]')`)
      assert(await page.js(`document.querySelector('.wh-lesson-dialog .ex-ob-count')?.textContent.trim()==='1 / 3'`), '已完成教学回看未从第一步开始')
      for (const type of ['rawKeyDown', 'keyUp']) {
        await page.send('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 })
      }
      await page.wait(`!document.querySelector('.wh-lesson-dialog[role="dialog"]')`)
    }
    await page.js(`sessionStorage.setItem(${JSON.stringify(marker)}, '1')`)
    report.cases.push({ case: `${layout}-${width}-first-task-lesson`, first, total, replay: !!await page.js(`!!document.querySelector(${JSON.stringify(review)})`) })
  }

  async function stationLesson() {
    const marker = 'whale:station-smoke:station-lesson'
    if (await page.js(`sessionStorage.getItem(${JSON.stringify(marker)}) === '1'`)) return
    const dialog = '.wh-lesson-dialog[role="dialog"]'
    const trigger = '[data-station-lesson]'
    await waitFor(trigger)
    if (!await page.js(`!!document.querySelector(${JSON.stringify(dialog)})`)) await page.tap(trigger)
    await page.wait(`!!document.querySelector(${JSON.stringify(dialog)})`)
    const first = await page.js(`document.querySelector(${JSON.stringify(dialog + ' .ex-ob-count')})?.textContent.trim() ?? ''`)
    assert.equal(first, '1 / 1', '空间站教程没有按当前目标分卡')
    await page.tap(`${dialog} .ex-ob-actions > .ex-ob-btn.is-quiet`)
    await page.wait(`!document.querySelector(${JSON.stringify(dialog)})`)
    await page.tap(trigger)
    await page.wait(`!!document.querySelector(${JSON.stringify(dialog)})`)
    assert.equal(await page.js(`document.querySelector(${JSON.stringify(dialog + ' .ex-ob-count')})?.textContent.trim()`), '1 / 1', '空间站教程无法重看当前卡')
    await page.tap(`${dialog} .ex-ob-actions > .ex-ob-btn.is-quiet`)
    await page.wait(`!document.querySelector(${JSON.stringify(dialog)})`)
    await page.js(`sessionStorage.setItem(${JSON.stringify(marker)}, '1')`)
    report.cases.push({ case: `${layout}-${width}-station-lesson`, first, steps: 1, replay: true })
  }

  async function enterFromTasks() {
    await tasks()
    await page.tap(ENTRY)
    await waitFor(PANEL)
    await isolation(true)
    if (!supplyOnly) await stationLesson()
  }

  async function enterFromCard() {
    await page.text(CARD, text('ui.playerStationGame.enter'))
    await waitFor(CONTENT)
    await isolation(true)
  }

  async function readMail(ids, stamps, fromFinale = false) {
    if (fromFinale) await finale.click('original')
    else await nav('ui.App.009')
    const rows = '.app-comms-list .app-comms-item'
    await waitFor(rows)
    for (const [index, id] of ids.entries()) {
      const { subject, body } = ctx.commsMessages.get(id)
      const subjects = await page.js(`[...document.querySelectorAll('${rows} .app-comms-subject')].map(e=>e.textContent.trim())`)
      assert.equal(subjects.filter(s => s === subject).length, 1, id + ' 通讯缺失或重复')
      const row = `${rows}:nth-child(${subjects.indexOf(subject) + 1})`
      const time = commsGameClock(stamps[index])
      assert.equal(await page.js(`document.querySelector('${row} .app-comms-time')?.textContent.trim()`), time, id + ' 投递时间不符')
      await page.tap(row)
      await includes('.app-comms-device .app-comms-title', subject)
      await includes('.app-comms-device .app-comms-head-time', time)
      for (const paragraph of body) await includes('.app-comms-device .app-comms-screen', paragraph)
    }
    await checkRawIds(page)
  }

  async function progress(status, trips) {
    await dismiss(page)
    await page.tap('[data-station-section="logistics"]')
    await includes(PROGRESS, text(status === 'stopping' ? 'ui.stationTransport.017' : `ui.playerStationGame.supply.${status}`))
    await includes(PROGRESS + ' strong', text('ui.stationTransport.026').replace('{p1}', '').replace('{p2}', String(trips)).trim())
    assert.equal(await count(STOP), Number(status === 'running'))
    await checkRawIds(page)
  }

  async function lastScan(layout, width, late) {
    const fixture = await boot(late ? 'late-claim' : 'last-scan', layout, width, false, true)
    await isolation(true, false)
    await tasks()
    if (!late) {
      await includes(TASKS, '19/20')
      await page.tap(TASKS + ' details summary')
      await waitFor(TASKS + ' details table tbody tr')
    }
    assert.equal(await count(`${ENTRY},${MAP},${CONTENT}`), 0)
    await openMap(page)
    assert.equal(await count(`${MARKER},${CARD}`), 0)
    const before = (await savePage()).state
    assert.equal(before.exploredGalaxies.length, 19)
    assert(!before.playerStation?.discovered && !before.playerStation?.active)
    assertMail(before, [])
    assert.equal(await count('.app-map-dot.is-frontier'), 1)
    await page.tap('.app-map-dot.is-frontier')
    await page.tap('.app-map-scan-row button')
    await waitFor(MARKER)
    await tasks()
    if (late) {
      assert.equal(await count(ENTRY), 0)
      await page.text('.app-win-body .app-station-actions', text('ui.FirstTasks.037'))
      await dismiss(page)
    }
    await includes(TASKS, '20/20')
    await includes(TASKS, text('ui.ImportantTasks.009'))
    await page.tap(MAP)
    await waitFor(CARD)
    await waitFor(MARKER)
    await enterFromCard()
    const discovered = (await savePage()).state
    assert.equal(discovered.exploredGalaxies.length, 20)
    assert.equal(discovered.importantTasks[TASK_FIND_HUMANS].done, false)
    assert(discovered.playerStation.discovered && !discovered.playerStation.active)
    assertMail(discovered, [DISCOVERY])
    assert.equal(fixture.state.importantTasks['first-ship'].done, !late)
    assert.equal(discovered.importantTasks['first-ship'].done, true)
    report.cases.push({ case: `${layout}-${width}-scan`, late, taskMap: true, mapEntry: true, blockedAt19: true })
    return discovered
  }

  async function switchOff(layout, width) {
    await reopen(layout, false)
    await tasks()
    await includes(TASKS, '20/20')
    assert.equal(await count(`${ENTRY},${MAP},${CONTENT}`), 0)
    await openAncientCard(page)
    assert.equal(await count(CARD + ' button'), 0)
    await navigate(layout)
    await dismiss(page)
    await isolation(false)
    await tasks()
    assert.equal(await count(`${ENTRY},${MAP},${CONTENT}`), 0)
    await reopen(layout, true)
    await tasks()
    await page.tap(ENTRY)
    await waitFor(CONTENT)
    report.cases.push({ case: `${layout}-${width}-switch`, disabledAfterReopen: true, noDebug: true })
  }

  async function supply(layout, width, discovered) {
    await dismiss(page)
    const lessonDialog = '.wh-lesson-dialog[role="dialog"]'
    if (await page.js(`!!document.querySelector(${JSON.stringify(lessonDialog)})`)) {
      await page.tap(`${lessonDialog} .ex-ob-actions > .ex-ob-btn.is-quiet`)
      await page.wait(`!document.querySelector(${JSON.stringify(lessonDialog)})`)
    }
    const activateLabel = text('ui.playerStationGame.activate')
    await page.wait(`!![...document.querySelectorAll(${JSON.stringify(CONTENT + ' button')})].find(button=>button.textContent.trim()===${JSON.stringify(activateLabel)})`)
    await page.js(`(()=>{document.querySelector('[data-wh-journey-action]')?.removeAttribute('data-wh-journey-action');const el=[...document.querySelectorAll(${JSON.stringify(CONTENT + ' button')})].find(button=>button.textContent.trim()===${JSON.stringify(activateLabel)});if(!el)throw Error('按钮不存在');el.setAttribute('data-wh-journey-action','1')})()`)
    await page.tap('[data-wh-journey-action]')
    await waitFor(PANEL)
    await dismiss(page)
    await page.text(PANEL, text('ui.playerStation.approve'))
    await dismiss(page)
    await page.tap('[data-station-section="logistics"]')
    const choice = '[data-station-dispatch="ships"] input[value="whale-king"]'
    assert.equal(await count(START + ':disabled'), 1)
    await page.tap(choice)
    await waitFor(START + ':enabled')
    const shipId = await page.js(`document.querySelector('${choice}').value`)
    assert(discovered.fleet[shipId] && shipId !== discovered.shipId)
    await page.tap(START)
    await progress('running', 0)
    const first = await savePage()
    assertManifest(first.state, shipId, 'running', 0)
    assertTransfer(discovered, first.state, false)
    await reopen(layout)
    await enterFromTasks()
    await progress('running', 0)
    const resumed = await savePage()
    assertManifest(resumed.state, shipId, 'running', 0)
    assert.deepEqual(resumed.state.playerStation.bodyFlights[0].cargo, first.state.playerStation.bodyFlights[0].cargo)
    assert.deepEqual(resumed.state.warehouse.items, first.state.warehouse.items)

    await boot('first-arrival', layout, width, false, true, beforeArrival(resumed.save, 'delivery'))
    await enterFromTasks()
    await progress('running', 1)
    const second = (await savePage()).state
    assertManifest(second, shipId, 'running', 1)
    assertTransfer(first.state, second, true)
    await page.tap(STOP)
    await progress('stopping', 1)
    const stopping = await savePage()
    assertManifest(stopping.state, shipId, 'stopping', 1)
    await reopen(layout)
    await enterFromTasks()
    await progress('stopping', 1)
    const restored = await savePage()
    for (const state of [stopping.state, restored.state]) {
      assertManifest(state, shipId, 'stopping', 1)
      assert.deepEqual(state.playerStation.bodyFlights[0].cargo, second.playerStation.bodyFlights[0].cargo)
      assert.deepEqual(state.playerStation.station.bodyMaterials, second.playerStation.station.bodyMaterials)
      assert.deepEqual(state.warehouse.items, second.warehouse.items)
    }
    await boot('second-arrival', layout, width, false, true, beforeArrival(restored.save, 'delivery'))
    await enterFromTasks()
    await progress('stopped', 2)
    await page.tap(choice)
    await waitFor(START + ':enabled')
    report.screenshots.push(await screenshot(page, `${layout}-${width}-supply-stopped`))
    const stopped = await savePage()
    assertManifest(stopped.state, shipId, 'stopped', 2)
    assertTransfer(second, stopped.state, true)
    await reopen(layout)
    await enterFromTasks()
    await progress('stopped', 2)
    const final = await savePage()
    assertManifest(final.state, shipId, 'stopped', 2)
    assertTransfer(second, final.state, true)
    report.cases.push({ case: `${layout}-${width}-supply`, shipId, trips: 2, cargoConserved: true, stopAfterArrival: true })
    return final.save
  }

  async function resident(layout, width, save) {
    const pending = beforeArrival(save, 'resident')
    assertMail(pending.state, [DISCOVERY])
    assert.equal(pending.state.importantTasks[TASK_FIND_HUMANS].done, false)
    await boot('first-resident', layout, width, false, true, pending)
    await tasks()
    await waitFor(TASKS + ' .app-imp-card.is-done')
    const ids = [DISCOVERY, RESIDENT]
    const settled = (await savePage()).state
    assert.equal(settled.playerStation.population.people.filter(person => person.status === 'resident').length, 1)
    assert.equal(settled.importantTasks[TASK_FIND_HUMANS].done, true)
    const stamps = assertMail(settled, ids)
    await readMail(ids, stamps)
    assert.deepEqual(assertMail((await savePage()).state, ids, true), stamps)
    await reopen(layout)
    assert.deepEqual(assertMail((await savePage()).state, ids, true), stamps)
    await readMail(ids, stamps)
    const restored = (await savePage()).state
    assert.deepEqual(assertMail(restored, ids, true), stamps)
    report.cases.push({ case: `${layout}-${width}-resident`, messages: ids, taskDone: true, stamps })
  }

  async function independence(layout, width) {
    // 没有 stationSupply 的旧版全图起点，由既有正式养成流程生成。
    const fixture = await boot('growth', layout, width, false, true)
    assert.equal(fixture.state.stationSupply, undefined)
    await isolation(true)
    await openAncientCard(page)
    await enterFromCard()
    await waitFor(CHRONICLE)
    const tabs = await checkTabs(layout, width, 'preview-')
    await page.text(CONTENT + ' .wh-station-tabs[role="tablist"]', text('ui.playerStationGame.tab.construction'))
    await finale.goals(false, ['life'])
    assert.equal(await count(DIALOG + ' [data-station-drill="start"]:disabled'), 1)
    await finale.click('exit')
    await finale.closed()
    const blocked = (await savePage()).state
    assert.deepEqual(blocked.playerStation.campaign.achieved, STATION_STAGE_GOALS)
    assert(!blocked.playerStation.campaign.independent && !blocked.playerStation.campaign.handover)
    const negative = new PlayerStationGameRuntime(blocked, ctx)
    assert.deepEqual(negative.command('declare', {}), { ok: false, reason: 'requirements' })
    await boot('handover', layout, width, false, true)
    await isolation(true)
    await openAncientCard(page)
    await enterFromCard()
    await dismiss(page)
    const initial = (await savePage()).state
    await finale.drill()
    await finale.review()
    await finale.click('later')
    await finale.closed()
    const before = (await savePage()).state
    assert.deepEqual(assets(before), assets(initial), '无损演练改变了玩家资产')
    assert.deepEqual(before.playerStation.campaign.verification, initial.playerStation.campaign.verification)
    assert.deepEqual(before.playerStation.campaign.achieved, STATION_STAGE_GOALS)
    assert.equal(before.playerStation.campaign.independent, false)
    assert.equal(before.playerStation.campaign.handover, undefined)
    assert.equal(await count(FINALE), 0)
    assertMail(before, [DISCOVERY, RESIDENT, PRODUCTION])
    const film = await finale.declare(before.playerStation, `preview-${layout}-${width}`, layout === 'classic' && width === 1366)
    const declared = await savePage()
    assert.equal(declared.state.playerStation.campaign.independent, true)
    assert.deepEqual(declared.state.playerStation.campaign.achieved, STATION_STAGE_GOALS)
    assert.deepEqual(assets(declared.state), assets(before))
    const stamps = assertMail(declared.state, MAIL)
    await page.tap(CHRONICLE)
    await waitFor(FINALE)
    await readMail(MAIL, stamps, true)
    assert.deepEqual(assertMail((await savePage()).state, MAIL, true), stamps)
    await reopen(layout)
    await openAncientCard(page)
    await enterFromCard()
    await waitFor(CHRONICLE)
    const restored = await savePage()
    assert.deepEqual(restored.state.playerStation.campaign, declared.state.playerStation.campaign)
    assert.deepEqual(assets(restored.state), assets(before))
    assert.deepEqual(assertMail(restored.state, MAIL, true), stamps)
    rejectDuplicate(restored.save)
    await finale.replay(restored.state.playerStation.campaign, film)
    report.screenshots.push(await screenshot(page, `preview-${layout}-${width}-independent-reloaded`))
    await readMail(MAIL, stamps, true)
    const reviewed = (await savePage()).state
    assert.deepEqual(reviewed.playerStation.campaign, declared.state.playerStation.campaign)
    assert.deepEqual(assets(reviewed), assets(before))
    assert.deepEqual(assertMail(reviewed, MAIL, true), stamps)
    report.cases.push({ case: `${layout}-${width}-preview-growth`, tabs, messages: MAIL, stamps, film, growthBlocked: true, assetsConserved: true, duplicateRejected: true })
  }

  if (!supplyOnly) await independence(layout, width)
  if (handoverOnly) return
  const discovered = await lastScan(layout, width, width === 390)
  await switchOff(layout, width)
  const save = await supply(layout, width, discovered)
  if (!supplyOnly) await resident(layout, width, save)
}

module.exports = { previewSmoke, stationFinale, CHRONICLE, DIALOG, stationSubjects: MAIL.map(id => ctx.commsMessages.get(id).subject) }
