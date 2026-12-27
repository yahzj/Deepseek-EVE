const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const esbuild = require('esbuild')
const root = path.resolve(__dirname, '..')
const renderer = path.join(root, 'apps/desktop/src/renderer/src')
const base = path.join(renderer, 'features/exchange')
const preview = process.argv.includes('--preview')
const layout = process.argv.includes('--classic')
  ? 'classic'
  : process.argv.includes('--modern') || process.env.EXCHANGE_LAYOUT === 'modern'
    ? 'modern'
    : process.env.EXCHANGE_LAYOUT === 'classic'
      ? 'classic'
      : ''

const fixture = `
import {HttpExchangeClient} from './http/HttpExchangeClient'
import {RendererTransport} from './http/RendererTransport'
const guest = Boolean(window.__guest)
const second=new URLSearchParams(location.search).get('player')==='2'
const transport=new RendererTransport({serverUrl:location.origin,allowAnonymous:guest,tokenProvider:()=>guest?null:second?'token-2':'token-1'})
const tag=document.getElementById('sample')
if(tag){
  const link=document.createElement('a')
  link.href=second?'/':'/?player=2'
  link.target='_blank'
  link.rel='noopener noreferrer'
  link.style.color='rgb(var(--wui-accent))'
  link.textContent=second?'打开一号账户':'打开二号账户'
  tag.append(second?' · 当前二号 · ':' · 当前一号 · ',link)
}
export function createExchangeClient(){
  const client=new HttpExchangeClient(transport,'/api/exchange',guest)
  window.__client=client
  return {client,error:null,source:{serverUrl:location.origin,auth:guest?'guest':'account'}}
}`

const source = `
import React from 'react'
import { createRoot } from 'react-dom/client'
import { ExchangePage } from './ExchangePage'
import { installUiSfx } from '../../game/audio/uiFeedback'
import { installSfxUnlock } from '../../game/audio/player'
installUiSfx()
installSfxUnlock()
window.__sounds=[]
const nativePlay=HTMLMediaElement.prototype.play
HTMLMediaElement.prototype.play=function(){
  const name=new URL(this.src,location.href).pathname.split('/').pop()
  const record={name,played:false}
  window.__sounds.push(record)
  const task=nativePlay.call(this)
  task.then(()=>record.played=true,()=>record.error=true)
  return task
}
const engine = {state:{wallet:{isk:100000000}},exchangeWalletDelta(delta){
  if (!Number.isSafeInteger(delta) || this.state.wallet.isk+delta<0) return false
  this.state.wallet.isk+=delta
  return true
}}
window.__fixtureEngine=engine
window.__toasts=[]
window.__root=createRoot(document.getElementById('root'))
let toastTimer
function notify(message,bad){
  window.__toasts.push({message,bad})
  const target=document.getElementById('preview-toast')
  if (!target)return
  target.textContent=message
  target.hidden=false
  window.clearTimeout(toastTimer)
  toastTimer=window.setTimeout(()=>{target.hidden=true},3500)
}
const page = <ExchangePage engine={engine} onToast={notify} onOpenSettings={()=>{window.__requireLogin=true}} />
window.__root.render(${layout ? `<div className="app-root is-layout-${layout}">{page}</div>` : 'page'})
`

async function bundle() {
  const { outputFiles } = await esbuild.build({
    stdin: { contents: source, resolveDir: base, loader: 'tsx' },
    bundle: true,
    jsx: 'automatic',
    write: false,
    format: 'iife',
    outfile: '_fixture.js',
    define: { 'process.env.NODE_ENV': '"production"', 'import.meta.env.DEV': 'false' },
    loader: {
      '.woff2': 'dataurl',
      '.woff': 'dataurl',
      '.png': 'dataurl',
      '.svg': 'dataurl',
      '.webp': 'dataurl',
      '.mp3': 'dataurl',
    },
    plugins: [
      {
        name: 'synthetic',
        setup(b) {
          b.onLoad({ filter: /[\\/]audio[\\/]manifest\.ts$/ }, (a) => {
            const assets = fs
              .readdirSync(path.join(renderer, 'assets/sfx'))
              .filter((n) => /^exchange-[a-z-]+\.mp3$/.test(n))
            const content = fs
              .readFileSync(a.path, 'utf8')
              .replace(/import\.meta\.glob\([\s\S]*?\}\) as Globbed/g, (block) =>
                block.includes('sfx/')
                  ? JSON.stringify(
                      Object.fromEntries(
                        assets.map((n) => [
                          n,
                          preview
                            ? 'data:audio/mpeg;base64,' +
                              fs.readFileSync(path.join(renderer, 'assets/sfx', n)).toString('base64')
                            : '/sfx/' + n,
                        ]),
                      ),
                    )
                  : '{}',
              )
            return { contents: content, loader: 'ts' }
          })
          b.onResolve({ filter: /^\.\/factory$/ }, (a) =>
            path.basename(a.importer) === 'ExchangePage.tsx' ? { path: 'fixture', namespace: 'synthetic' } : null,
          )
          b.onLoad({ filter: /.*/, namespace: 'synthetic' }, () => ({
            contents: fixture,
            resolveDir: base,
            loader: 'ts',
          }))
        },
      },
    ],
  })
  const js = outputFiles.find((f) => f.path.endsWith('.js')).text
  const css = [
    fs.readFileSync(path.join(root, 'packages/ui/src/index.css'), 'utf8'),
    fs.readFileSync(path.join(renderer, 'styles.css'), 'utf8'),
    outputFiles.find((f) => f.path.endsWith('.css')).text,
    '#root{display:flex;flex-direction:column;box-sizing:border-box;height:100%;width:100%}',
    layout
      ? `#root>.app-root{flex:1;min-width:0;min-height:0;width:100%;height:100%;display:flex;flex-direction:column}.app-page-content{flex:1;min-width:0;min-height:0;display:flex;flex-direction:column}.app-page-content>.ex-page{flex:1;min-width:0;min-height:0}`
      : '',
  ].join('\n')
  return { js, css }
}
async function localPreview() {
  const { js, css } = await bundle()
  const goRoot = process.env.EXCHANGE_GO_ROOT || path.resolve(root, '../deepseek-EVE-Background/exchange-server-go')
  const mode = process.argv.includes('--open') ? 'open' : 'listed'
  const file = path.join(
    require('node:os').tmpdir(),
    '_whale-preview-' + require('node:crypto').randomUUID() + '.html',
  )
  const body =
    '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>夺股战 · 本地试玩</title><style>' +
    css +
    'body{display:flex;flex-direction:column;margin:0}#root{flex:1;min-height:0}#sample{padding:4px 12px;font-size:12px;color:rgb(var(--wui-text-dim));background:rgb(var(--wui-bg-panel))}#preview-toast{position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:50;padding:12px 22px;background:rgb(var(--wui-bg-deep));border:1px solid rgb(var(--wui-border-bright))}</style></head><body><div id="sample">本地试玩 · 合成账户 · 每轮 10 秒 · 关闭服务后不保留本次进度</div><div id="root"></div><div id="preview-toast" hidden role="status"></div><script>' +
    js.replace(/<\/script/gi, '<\\/script') +
    '</script></body></html>'
  fs.writeFileSync(file, body, { encoding: 'utf8', flag: 'wx' })
  const clean = () => fs.rmSync(file, { force: true })
  process.once('exit', clean)
  const child = spawn(
    'go',
    ['test', '-mod=readonly', '-v', '-count=1', '-run', '^TestPVPBrowserFixture$', './internal/exchange'],
    {
      cwd: goRoot,
      windowsHide: true,
      env: {
        ...process.env,
        WEBFIXTURE: mode,
        WEBFIXTURE_HTML: file,
        WEBFIXTURE_TTL: process.env.WEBFIXTURE_TTL || '8m',
      },
      stdio: ['ignore', 'pipe', 'inherit'],
    },
  )
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', (s) => {
    process.stdout.write(s)
    const url = s.match(/WEBFIXTURE_URL=(http:\/\/127\.0\.0\.1:\d+)/)
    if (url) {
      clean()
      console.log('用浏览器打开 ' + url[1] + '/ 进入独立试玩。')
    }
  })
  await new Promise((resolve, reject) => {
    child.once('error', reject)
    child.once('exit', (code) => (code === 0 ? resolve() : reject(Error('本机试玩已结束，退出码 ' + code))))
  })
}
async function run(runInteractions) {
  const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright')
  const url = process.env.WEBFIXTURE_URL || ''
  if (!/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(url))
    throw Error('请从本机 TestPVPBrowserFixture 复制 WEBFIXTURE_URL')
  const check = await fetch(url + '/fixture-check', { redirect: 'error' })
  assert.equal(check.status, 200)
  assert.equal(await check.text(), 'exchange-fixture:' + process.env.WEBFIXTURE)
  const { js, css } = await bundle()
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROME_BIN || undefined,
    args: ['--no-first-run', '--disable-background-networking', '--disable-default-apps', '--disable-extensions'],
  })
  const errors = [],
    responses = []
  try {
    const page = await browser.newPage({ viewport: { width: 1250, height: 700 }, locale: 'zh-CN' })
    page.setDefaultTimeout(5000)
    page.on('pageerror', (err) => errors.push(err.message))
    page.on('response', (r) => {
      if (r.url().includes('/api/exchange/'))
        responses.push([r.status(), r.request().method(), r.url().slice(url.length)])
    })
    await page.route('**/*', (route) => {
      const target = route.request().url()
      if (target === url + '/')
        return route.fulfill({
          contentType: 'text/html',
          body:
            '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>' +
            css +
            '</style></head><body><div id="root"></div></body></html>',
        })
      if (target.startsWith(url + '/api/exchange/')) return route.continue()
      if (target.startsWith(url + '/sfx/') && /^exchange-[a-z-]+\.mp3$/.test(path.basename(target)))
        return route.fulfill({
          path: path.join(renderer, 'assets/sfx', path.basename(target)),
          contentType: 'audio/mpeg',
        })
      return route.abort()
    })
    await page.goto(url + '/')
    await page.evaluate((g) => (window.__guest = g), process.env.WEBFIXTURE_GUEST === '1')
    await page.addScriptTag({ content: js })
    await page.waitForTimeout(450)
    const text = () => page.locator('body').innerText()
    const button = (name) => page.getByRole('button', { name, exact: true })
    const click = (name) => button(name).click()
    const read = async (tag) => {
      const overflow = await page.evaluate(() =>
        Array.from(
          document.querySelectorAll(
            '.ex-page,.pvs-bar,.pvs-stage,.pvs-nav,.ex-journey,.xd-arena,.xd-panel,.xd-stake,.xd-seat,.xd-agent,.xd-records,.xd-bot-grid,.xd-bot-run,.xd-nav',
          ),
        )
          .filter((el) => {
            if (!el.clientWidth) return false
            const s = getComputedStyle(el)
            return (
              (el.scrollWidth > el.clientWidth + 2 && !['auto', 'scroll'].includes(s.overflowX)) ||
              (el.scrollHeight > el.clientHeight + 2 && !['auto', 'scroll'].includes(s.overflowY))
            )
          })
          .map((el) => [el.className, el.clientWidth, el.scrollWidth, el.clientHeight, el.scrollHeight]),
      )
      console.log(tag, JSON.stringify(overflow))
      return overflow
    }
    try {
      await runInteractions({ page, button, click, text, read, responses, errors })
    } catch (err) {
      console.error((await text()).slice(0, 1100))
      console.error('lastResponses', responses.slice(-10))
      throw err
    } finally {
      console.log('toasts', JSON.stringify(await page.evaluate(() => window.__toasts)))
      console.log('pageErrors', JSON.stringify(errors))
      console.log('httpErrors', JSON.stringify(responses.filter((r) => r[0] >= 400)))
    }
    if (errors.length) throw Error('页面出现运行时错误')
    assert.deepEqual(
      responses.filter((r) => r[0] >= 400),
      [],
    )
  } finally {
    await browser.close()
  }
}

async function accept({ page, button, click, read, responses }) {
  const expectSound = async (name) =>
    page.waitForFunction((n) => window.__sounds.some((r) => r.name === n && r.played), 'exchange-' + name + '.mp3')
  for (const [width, height] of [
    [1540, 880],
    [1200, 640],
    [1000, 555],
    [950, 555],
  ]) {
    await page.setViewportSize({ width, height })
    await page.waitForTimeout(100)
    assert.deepEqual(await read(width + 'x' + height), [])
  }
  await page.setViewportSize({ width: 1250, height: 700 })
  if (process.env.WEBFIXTURE_GUEST === '1') {
    assert.equal(await page.locator('.ex-journey').count(), 0)
    await click('专业交易')
    await click('登录后买卖')
    assert.equal(await page.evaluate(() => window.__requireLogin), true)
    assert.equal(
      responses.some((r) => r[1] !== 'GET' || /\/(account|orders|duel|trades\/mine)\b/.test(r[2])),
      false,
    )
    return
  }
  if (process.env.WEBFIXTURE === 'open') {
    await button('去申购新股').waitFor()
    await click('去申购')
    await page.getByRole('button', { name: '提交申购', exact: true }).waitFor()
    assert.match(await page.locator('.ex-journey').innerText(), /提交申购/)
    await click('提交申购')
    await click('确认申购')
    await button('撤回申购').waitFor()
    assert.match(await page.locator('.ex-journey').innerText(), /等待配股/)
    await page.waitForFunction(() => document.querySelector('.pvs-account')?.textContent.includes('99,950,000'))
    await click('撤回申购')
    await click('确认撤回')
    await button('提交申购').waitFor()
    await page.waitForFunction(() => document.querySelector('.pvs-account')?.textContent.includes('100,000,000'))
    return
  }
  await click('按当前布票继续')
  await button('确认并匹配').waitFor()
  await click('股市指南')
  await page.keyboard.press('Escape')
  for (const [index, [qty, sound]] of [
    ['1', 'bet'],
    ['10', 'allin'],
  ].entries()) {
    await page.locator('input[aria-label="本局押股"]').fill(qty)
    await click('匹配对手')
    if (index === 0) {
      await page
        .locator('dialog[open]')
        .getByRole('button', { name: '确认并匹配', exact: true })
        .click()
    }
    await expectSound(sound)
    await click('撤回报名')
    await button('撤回报名').last().click()
    await button('匹配对手').waitFor()
  }
  await click('专业交易')
  for (const op of ['入金', '出金']) {
    await click(op)
    await page.locator('#ex-cashier-amount').fill('1000')
    await page.waitForTimeout(160)
    await page.locator('[data-sfx$="-confirm"]').last().click()
    await page.locator('#ex-cashier-amount').waitFor({ state: 'detached' })
  }
  assert.equal(await page.evaluate(() => window.__fixtureEngine.state.wallet.isk), 100000000)
  for (const d of ['deposit', 'withdraw']) {
    await expectSound(d)
    await expectSound(d + '-confirm')
  }
  for (const name of [
    '持仓与委托',
    '新股申购',
    '融资融券',
    '多空合约',
    '夺股托管',
    '自动交易',
    '企业财报',
    '理财与基金',
    '现货',
  ]) {
    await click(name)
    await page.waitForTimeout(190)
    assert.deepEqual(await read(name), [])
  }
  await page.setViewportSize({ width: 950, height: 555 })
  await click('买卖报价')
  await page.locator('.pvs-depth.is-ask button').first().click()
  assert.equal(await button('玩家委托').getAttribute('aria-pressed'), 'true')
  assert.equal(await page.locator('.pvs-ticket input').first().inputValue(), '50500')
  await click('行情图')
  await page.setViewportSize({ width: 1250, height: 700 })
  for (const buy of [true, false]) {
    if (!buy) await click('卖出持股')
    await page
      .locator('.pvs-ticket input')
      .first()
      .fill(buy ? '50500' : '52500')
    await click(buy ? '核对买单' : '核对卖单')
    await page.waitForFunction(
      () => /00:0[4-9]/.test(document.querySelector('.ex-round-badge-group')?.innerText || ''),
      null,
      { timeout: 15000 },
    )
    await click('确认委托')
    await expectSound(buy ? 'buy' : 'sell')
    if (buy)
      await page.waitForFunction(
        () => document.querySelector('.pvs-ticket')?.textContent.includes('持有 11 股'),
        null,
        { timeout: 22000 },
      )
  }
  await click('查看委托')
  await click('撤回剩余委托')
  await button('撤回剩余委托').waitFor({ state: 'detached' })
  await click('回到夺股战')
  await button('匹配对手').waitFor()
  const sounds = await page.evaluate(() => window.__sounds.filter((s) => s.played).map((s) => s.name))
  assert.equal(new Set(sounds).size, 8)
  assert.equal(sounds.length, 8)
  console.log('原始音效播放成功', sounds)
}

module.exports = run
if (require.main === module)
  (preview ? localPreview() : run(accept)).catch((err) => {
    console.error(err)
    process.exitCode = 1
  })
