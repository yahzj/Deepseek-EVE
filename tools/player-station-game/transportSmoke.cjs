const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')

function transportSource(directory = process.env.WHALE_STATION_FIXTURE_DIR) {
  return path.resolve(__dirname, directory || '../_ui-artifacts/station-transport-20261228',
    'test-save-station-transport-20261228.json')
}

async function transportSmoke({ layout, width, page, boot, dismiss, text, report, screenshot, persistAndRead, checkRawIds }) {
  const { ANNOUNCEMENTS } = require('../../packages/data/src/index.ts')
  const { loadSaveFile, serializeSaveFile } = require('../../packages/core/src/save.ts')
  const source = transportSource()
  const { state } = loadSaveFile(await fs.readFile(source, 'utf8'))
  const auxiliary = ['sh-sailfish', 'sh-manatee']
  const activity = '[data-station-fleet="activity"]'
  const open = async () => {
    await page.text('.app-nav-side', text('ui.playerStationGame.pageTitle'))
    await dismiss(page)
    await page.tap('[data-station-section="logistics"]')
    await page.wait('!!document.querySelector(\'[data-station-panel="logistics"]\')')
    await dismiss(page)
  }
  await boot('transport', layout, width, true, true, {
    announcement: ANNOUNCEMENTS[0]?.id ?? '', save: serializeSaveFile(state, Date.now()),
  })
  await open()
  const fleetFirst = layout === 'modern'
  const main = () => page.tap('[data-station-bulk="fleet"]')
  if (fleetFirst) await main()
  for (const id of auxiliary) await page.tap('[data-station-dispatch="ships"] input[value="' + id + '"]')
  await page.tap('[data-station-bulk="start"]')
  if (!fleetFirst) await main()
  await page.wait('window.__whExpeditionTest.snapshot().playerStation.bodyFlights?.length===2')
  const shared = await persistAndRead(page)
  const loads = shared.transit.delivery.construction.loads
  assert.deepEqual(loads.map(row => row.shipId), [state.shipId, 'sh-flyingfish'])
  assert.deepEqual(shared.playerStation.bodyFlights.map(leg => leg.shipId).sort(), [...auxiliary].sort())
  assert.equal(new Set([...loads, ...shared.playerStation.bodyFlights].map(row => row.shipId)).size, 4)
  const fromStock = [...loads.map(row => row.loaded), ...shared.playerStation.bodyFlights.map(row => row.cargo)]
  for (const id of new Set(fromStock.flatMap(row => Object.keys(row)))) {
    assert.equal(shared.warehouse.items[id] ?? 0, state.warehouse.items[id] - fromStock.reduce((n, cargo) => n + (cargo[id] ?? 0), 0))
  }
  await checkRawIds(page)
  report.screenshots.push(await screenshot(page, layout + '-' + width + '-transport'))
  await page.send('Page.reload')
  await page.wait('!!window.__whExpeditionTest&&!!document.querySelector(".app-root")')
  await dismiss(page)
  const reloaded = await page.snapshot()
  assert.deepEqual(reloaded.transit.delivery.construction.loads, loads)
  assert.deepEqual(reloaded.warehouse.items, shared.warehouse.items)
  await open()
  await page.tap('[data-station-ship-stop="' + auxiliary[0] + '"]')
  const stopped = await page.snapshot()
  const plans = [stopped.stationSupply, ...stopped.stationSupply.others]
  assert.equal(plans.find(row => row.shipId === auxiliary[0]).status, 'stopping')
  assert.equal(plans.find(row => row.shipId === auxiliary[1]).status, 'running')
  assert.equal(stopped.transit.delivery.construction.repeat, true)
  await page.tap('[data-station-bulk="stop"]')
  const all = await page.snapshot()
  assert.equal(all.transit.delivery.construction.repeat, false)
  assert([all.stationSupply, ...all.stationSupply.others].every(row => row.status === 'stopping'))
  await page.tap(activity + ' [data-station-fleet="return"]')
  const returning = await persistAndRead(page)
  assert.equal(returning.transit.delivery.phase, 'to-station')
  assert.equal(returning.transit.delivery.construction.returnRequested, true)
  assert.deepEqual(returning.warehouse.items, shared.warehouse.items)
  assert.equal(returning.playerStation.bodyFlights.length, 2)
  await checkRawIds(page)
  report.screenshots.push(await screenshot(page, layout + '-' + width + '-return'))
  report.cases.push({ case: `${layout}-${width}-transport`, layout, width, source, fleetFirst, ships: 4, saved: true, reloaded: true, stopped: true, returning: true })
}

module.exports = { transportSmoke, transportSource }
