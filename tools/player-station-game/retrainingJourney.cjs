'use strict'

// 独立合成，起点为 expandedJourney 的扩建档。只向新建临时目录导出，不加载本机游戏进度。
require('tsx/cjs')
const fs = require('node:fs')
const path = require('node:path')
const { ANNOUNCEMENTS } = require('../../packages/data/src/index.ts')
const { publishFindHumans, advanceFindHumans, TASK_FIND_HUMANS } = require('../../packages/core/src/onboarding.ts')
const { settingsScript, staticServer } = require('../wormhole-expedition-journey-shared.cjs')
const assert = require('node:assert/strict')
const { expandedJourney } = require('./expandedJourney.ts')
const { loadSaveFile, serializeSaveFile } = require('../../packages/core/src/save.ts')
const { PlayerStationGameRuntime } = require('../../packages/core/src/playerStation/gameRuntime.ts')
const { STATION_GRID, workRemaining } = require('../../packages/core/src/playerStation/adjacency.ts')
const { playerStationPower } = require('../../packages/core/src/playerStation/runtime.ts')
const { CREW_SELECTION_MS } = require('../../packages/core/src/playerStation/crewSelection.ts')
const { CREW_QUALIFICATION_MS } = require('../../packages/core/src/playerStation/crew.ts')
const { PLAYER_FACILITIES, STATION_OUTPUT, STATION_BEDS, selectionMaxLevel } = require('../../packages/core/src/playerStation/rules.ts')

const base = path.resolve(__dirname, '../_ui-artifacts')
fs.mkdirSync(base, { recursive:true })
const output = fs.mkdtempSync(path.join(base, 'retraining-journey-'))
const saves = []
function capture(name) {
  const save = serializeSaveFile(r.state, Date.now())
  const copy = loadSaveFile(save).state
  assert.deepEqual(JSON.parse(JSON.stringify(copy.playerStation)), JSON.parse(JSON.stringify(r.g)))
  fs.writeFileSync(path.join(output, name + '.json'), save, { flag:'wx' })
  saves.push({ name,save })
  return save
}

const layout = [
  1, 7, 13, 10, 19,
  8, 12, 2, 4, 16,
  14, 0, 5, 20, 6,
  21, 9, 3, 15, 22,
  23, 17, 11, 18, 24,
]
const spread = [
  1, 10, 4, 16, 7,
  0, 13, 2, 14, 5,
  8, 19, 11, 20, 12,
  21, 9, 3, 15, 22,
  23, 17, 6, 18, 24,
]
const power = [0, 5, 6], life = [1, 7, 8, 12, 13, 14], selection = [19, 20]
const jobs = [3,3,3,9,9,9,15,15,15,4,4,10,10,16,16,17,18]
let outer
const journey = expandedJourney(0, (name, data) => { if (name === 'outer') outer = data })
assert.equal(journey.populationView().residents, 230)
const ctx = journey.ctx
let r = new PlayerStationGameRuntime(loadSaveFile(outer).state, ctx)
// 扩建夹具省略了新手任务。普通模式通过既有任务入口进站。
publishFindHumans(r.state)
advanceFindHumans(r.state, { ...ctx, stationPreview:true })
assert.equal(r.state.importantTasks[TASK_FIND_HUMANS].done,true)
assert.equal(r.view().cellCount, 25)
console.log('参数', STATION_OUTPUT, STATION_BEDS, PLAYER_FACILITIES.selection.power, '宿主协同', r.host.adjacency?.()?.active)
const shipId = Object.keys(r.state.fleet).find(id => r.state.fleet[id].defId === 'whale-king')
function command(domain, action) {
  const result = r.command(domain, action)
  assert(result.ok, JSON.stringify({domain, action, result}))
}
function until(done) {
  for (let n = 0; n < 3000 && !done(); n++) {
    const ms = r.nextEventMs()
    assert(Number.isFinite(ms) && ms > 0, JSON.stringify(r.g.population.plan))
    r.advance(ms)
  }
  assert(done())
}
function reload() {
  const next = loadSaveFile(serializeSaveFile(r.state, 0)).state
  assert.deepEqual(JSON.parse(JSON.stringify(next.playerStation)), JSON.parse(JSON.stringify(r.g)))
  r = new PlayerStationGameRuntime(next, ctx)
}
function arrange(ids) {
  const order = []
  STATION_GRID.flat().forEach((id, i) => { order[id] = ids[i] })
  command('development', { kind: 'layout', order })
}
function build(facility, cellIndex, level) {
  if (!r.g.station.cells.some(c => c.cellIndex === cellIndex)) {
    command('station', { kind: 'build', facility, cellIndex })
    until(() => !r.g.station.projects.length)
  }
  const kind = facility === 'power' ? 'power-upgrade' : facility === 'life-support' ? 'life-upgrade' : 'install'
  while ((r.g.development.levels[cellIndex] ?? 1) < level) {
    command('development', { kind, cellIndex })
    until(() => !r.g.development.projects.length)
  }
  assert(r.g.station.cells.some(c => c.kind === facility && c.cellIndex === cellIndex))
}
function accept(target) {
  const count = target - r.populationView().residents
  assert(count > 0 && target <= r.view().power.populationCapacity)
  command('population', { kind: 'start', count, shipId })
  until(() => r.populationView().residents === target && !r.g.population.trip)
  assert(r.ready())
  reload()
  console.log('已接收并重读', r.populationView().residents, '容量', r.view().power.populationCapacity)
}
function measure(label) {
  const view = r.view()
  const ids = kind => view.cells.filter(c => c.kind === kind).map(c => c.cellIndex)
  const stress = damaged => playerStationPower(r.g.station, [], {
    ...r.host, workingCells: () => jobs, externalConstructionPower: () => 4,
    facilityState: i => ({...r.host.facilityState(i), damaged: i === damaged}),
  })
  const peak = stress(-1)
  const powerLoss = power.map(stress)
  const lifeLoss = ids('life-support').map(stress)
  assert.equal(peak.populationCapacity, view.power.populationCapacity)
  assert.equal(peak.onlineCells.size, view.cells.length)
  assert.equal(view.cells.reduce((n, c) => n + (c.populationCapacity ?? 0), 0), peak.populationCapacity)
  const times = ids('selection').map(id => workRemaining({progressMs: 0}, CREW_SELECTION_MS, r.factor(id, 'selection')) / 60000)
  const result = {label, buildings:view.cells.length, power:power.length, life:lifeLoss.length, selection:times.length,
    residents:r.populationView().residents, capacity:peak.populationCapacity, byCell:peak.capacityByCell,
    minLife:Math.min(...lifeLoss.map(p => p.populationCapacity)), supply:peak.supply, peak:peak.demand,
    minPower:Math.min(...powerLoss.map(p => p.supply)), lostExtra:Math.max(...powerLoss.map(p => view.cells.length-1-p.onlineCells.size)),
    selectionMinutes:times, qualificationMs:[10,16].map(id=>workRemaining({progressMs:0}, CREW_QUALIFICATION_MS, r.factor(id,'qualification')))}
  console.log(JSON.stringify(result))
  return result
}
for (const id of power) build('power', id, 4)
for (const [kind, id, level] of [['research',4,2],['refinery',3,3],['manufacturing',9,3],['manufacturing',15,3],
  ['training',10,2],['training',16,2],['shipyard',17,1],['berth',18,1]]) build(kind,id,level)
build('selection', selection[0], selectionMaxLevel(25))
arrange(layout)
for (const id of life.slice(0,3)) build('life-support', id, 4)
measure('三舱集中')
build('life-support', 12, 4)
arrange(spread)
measure('四舱分散')
accept(201)
arrange(layout)
const clustered = measure('四舱集中')
assert(clustered.capacity >= 230, '四舱集中容量不足 230')
accept(220)
accept(230)
verifyOutages(clustered)
build('life-support', 13, 4)
build('selection', selection[1], selectionMaxLevel(25))
reload()
const five = measure('五舱双选拔')
function verifyOutages(result) {
  const people = r.populationView().residents
  assert(!result.lostExtra && result.peak <= result.minPower, JSON.stringify(result))
  let blocked = 0, lowest = Infinity
  for (const cellIndex of [...power,...life.slice(0,result.life)]) {
    command('station', {kind:'toggle', cellIndex})
    const cap = r.view().power.populationCapacity
    lowest = Math.min(lowest, cap)
    if (cap < people) blocked++
    assert.equal(r.ready(), cap >= people)
    reload()
    assert.equal(r.ready(), cap >= people)
    assert.equal(r.populationView().residents, people)
    assert.equal(r.view().power.populationCapacity, cap)
    command('station', {kind:'toggle', cellIndex})
    assert(r.ready())
  }
  assert.equal(lowest, result.minLife)
  console.log('逐座停电重读通过', result.life + power.length, '居民', people, '容量不足次数', blocked)
}
assert(five.minLife >= 230)
verifyOutages(five)
accept(300)
capture('01-five-habitats')
verifyOutages(five)
build('life-support', 14, 4)
reload()
const six = measure('六舱双选拔')
assert(six.minLife >= 300)
verifyOutages(six)

const pilot = r.g.crew.teams[0]
if (pilot.growth < pilot.potential) {
  command('crew', { kind:'plan', teamId:pilot.id, course:'fire-control' })
  until(() => pilot.growth === pilot.potential)
}
assert.equal(r.crewView().teams[0].retireYield, 18)
const full = capture('02-retirement')
const retire = { kind:'reorganize', teamId:pilot.id, confirm:true }
command('crew', { ...retire, target:{attribute:'engineering',path:'specialist',quality:3} })
r.advance(25 * 60000)
const picking = r.crewView().teams[0].selectionView
assert(picking && picking.rounds === 1 && picking.best.length >= 2)
capture('03-selection')

r = new PlayerStationGameRuntime(loadSaveFile(full).state, ctx)
command('crew', retire)
const teamId = r.g.crew.teams[0].id
until(() => r.g.crew.teams[0].activity === 'idle')
command('crew',{kind:'plan',teamId,course:'fire-control'})
until(() => r.g.crew.teams[0].growth >= 24)
command('crew',{kind:'idle',teamId})
const team = r.crewView().teams[0]
const skill = r.crewView().skills.find(s => s.cost === 2 && !team.machineBlocks[s.id])
assert(skill)
command('crew',{kind:'exchange',skillId:skill.id})
capture('04-teaching')
command('crew',{kind:'teach',teamId,skillId:skill.id})
reload()
assert(r.g.crew.teams[0].skills.includes(skill.id))
console.log('训练机',skill.id,'硬盘余额',r.crewView().retraining.drives,'合成档目录',output)

// 每份档独占一个临时回环端口。只初始化空来源，重复打开接续试玩进度。
async function serve() {
  const dist = path.resolve(process.argv[3] || path.join(base, 'whale-retraining-20261224'))
  for (const {name,save} of saves) {
    const seed = settingsScript(ANNOUNCEMENTS[0]?.id ?? '',undefined,{debug:false,test:false,future:false,layout:'modern'})
    const initial = JSON.stringify(save).replaceAll('<','\\u003c')
    const initialize = `if(!localStorage.length){
      const file = JSON.parse(${initial})
      file.savedAtWallMs = Date.now()
      localStorage.setItem("whale:idle:save",JSON.stringify(file))
      localStorage.setItem("whale:idle:station-preview","1");
      ${seed}
    }`
    const { url } = await staticServer(dist, { initialize })
    console.log(name,url)
  }
}
if (process.argv[2] === '--serve') serve().catch(error => { console.error(error); process.exit(1) })
