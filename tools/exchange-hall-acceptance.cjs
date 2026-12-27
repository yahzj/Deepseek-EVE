const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const path = require('node:path')
const run = require('./exchange-pvp-acceptance.cjs')

async function inspect({ page, click, read, responses }) {
  const origin = process.env.WEBFIXTURE_URL
  const host = await fetch(origin + '/api/exchange/duel/bot', {
    method: 'POST',
    headers: { Authorization: 'Bearer token-2', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      code: 'XJZG', nonce: 'hall-offline', action: 'start', publish: true,
      qty: 2, votes: [3, 2, 0], insider: 2, roundLimit: 1,
    }),
  })
  assert.equal(host.status, 200)
  assert.ok((await host.json()).bot.challenge)
  const dismissTour = async () => {
    const close = page.locator('.ex-ob-x')
    await close.click()
    await close.waitFor({ state: 'hidden' })
  }
  const sizes = [[1540, 880], [1200, 640], [1000, 555], [950, 555]]
  async function measure(tag) {
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height })
      await page.waitForTimeout(100)
      assert.deepEqual(await read(tag + ' ' + width), [])
      const overflow = await page.evaluate(() =>
        [...document.querySelectorAll('.xd-hall,.xd-hall-row,.xd-dialog,.xd-modal-body,.xd-details,.xd-review-option,.xd-profile,.xd-leaders li')]
          .filter((el) => el.clientWidth && el.scrollWidth > el.clientWidth + 2)
          .map((el) => [el.className, el.clientWidth, el.scrollWidth]),
      )
      assert.deepEqual(overflow, [])
    }
  }
  await dismissTour()
  await click('托管与挑战')
  await page.locator('.xd-hall-row').waitFor()
  await dismissTour()
  await measure('挑战大厅')
  await click('布阵应战')
  const dialog = page.locator('dialog[open]')
  assert.match(await dialog.innerText(), /胜方拿回 4 股（含本金，净赢 2 股）/)
  await measure('应战确认')
  await click('确认并开战')
  await page.locator('.xd-vote-review').waitFor()
  assert.match(await dialog.innerText(), /这局能赢/)
  await measure('挪票复盘')
  await click('试试这套布阵')
  assert.equal(responses.filter(([,method,route]) => method === 'POST' && route === '/api/exchange/duel/join').length, 1)
  await click('战绩与股东')
  await page.locator('.xd-profile').waitFor()
  assert.match(await dialog.innerText(), /0胜 0平 1负/)
  assert.match(await dialog.innerText(), /8 股/)
  await measure('个人战绩和股东榜')
  await page.keyboard.press('Escape')
  await click('发布托管挑战')
  await page.locator('.xd-wizard').waitFor()
  await measure('托管设置')
}

async function main() {
  process.env.WEBFIXTURE = 'listed'
  const child = spawn('go', ['test', '-mod=readonly', '-count=1', '-v', '-run', '^TestPVPBrowserFixture$', './internal/exchange'], {
    cwd: process.env.EXCHANGE_GO_ROOT || path.resolve(__dirname, '../../deepseek-EVE-Background/exchange-server-go'),
    windowsHide: true,
    env: { ...process.env, WEBFIXTURE_HTML: '', WEBFIXTURE_TTL: '40s' },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  const url = await new Promise((resolve, reject) => {
    let output = ''
    child.once('error', reject)
    child.once('exit', () => reject(new Error(output)))
    child.stdout.on('data', (chunk) => {
      output += chunk
      const found = output.match(/WEBFIXTURE_URL=(http:\/\/127\.0\.0\.1:\d+)\s/)
      if (found) resolve(found[1])
    })
  })
  process.env.WEBFIXTURE_URL = url
  await run(inspect)
  console.log('挑战大厅合成账户联调通过')
}

main().catch((err) => {
  console.error(err)
  process.exitCode = 1
})
