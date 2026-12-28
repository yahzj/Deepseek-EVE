import { expect, it } from 'vitest'
import { buildSimContext } from '@whale/data'
import { gameFixture } from '../../../tools/player-station-game/fixture'
import { completeHandover } from '../../../tools/player-station-game/handoverFixture'
import { PlayerStationGameRuntime } from '../src/playerStation/gameRuntime'
import { stationCampaignView, STATION_STAGE_GOALS } from '../src/playerStation/campaign'
import { handoverView } from '../src/playerStation/handover'
import { STATION_INDEPENDENCE_PROSPERITY } from '../src/playerStation/prosperity'
import { loadSaveFile, serializeSaveFile } from '../src/save'

it('浏览器交班档在真实演练前保持待核对，演练、交班与重载保留物资及回执', async () => {
  const { save } = gameFixture('handover')
  const ctx = { ...buildSimContext(), stationPreview: true }
  const load = (file: string) => new PlayerStationGameRuntime(loadSaveFile(file).state, ctx)
  const rt = load(save)
  const { g, state } = rt
  const notes = (file: string) => loadSaveFile(file).state.logs
    .filter(log => log.kind === 'system' && log.text.startsWith('交班合成档')).map(log => log.text)
  const start = notes(save)
  expect(start).toEqual([
    expect.stringMatching(/准备前.*蓝图.*技能.*物资.*报价/),
    expect.stringMatching(/准备后.*尚无守城证明.*无损演练.*确认交班/),
  ])
  expect(g.campaign.achieved).toEqual(STATION_STAGE_GOALS)
  expect(stationCampaignView(g.campaign, rt.campaignHost)).toMatchObject({
    prosperity: STATION_INDEPENDENCE_PROSPERITY, canDeclare: false,
  })
  expect(handoverView(rt)).toMatchObject({
    life: true, production: true, association: true, guard: true, canDrill: true, defense: false, proof: undefined,
  })
  expect(rt.command('declare', {})).toEqual({ ok: false, reason: 'requirements' })
  const before = structuredClone(state)
  await completeHandover(rt)
  expect(state.gameMs).toBe(before.gameMs)
  expect(state.fleet).toEqual(before.fleet)
  expect(state.warehouse).toEqual(before.warehouse)
  expect(g.siege).toEqual(before.playerStation!.siege)
  expect(g.campaign.verification).toEqual(before.playerStation!.campaign.verification)
  const receipt = g.campaign.handover!.transfer!
  expect(receipt).toMatchObject({
    kind: 'drill', peaceful: true, callsign: g.association!.callsign, prosperity: STATION_INDEPENDENCE_PROSPERITY,
  })
  expect(receipt.deployed).toBeGreaterThanOrEqual(744)
  expect(receipt.destroyed).toBeGreaterThan(0)
  expect(receipt.ammo).toBeGreaterThan(0)
  const completed = serializeSaveFile(state)
  expect(notes(completed)).toEqual([...start, expect.stringMatching(/已交班.*片尾回放/)])
  const restored = load(completed)
  const web = load(serializeSaveFile({ ...state, logs: [] }))
  expect(web.state.logs).toEqual([])
  expect(web.g.campaign).toEqual(g.campaign)
  expect(restored.g.campaign).toEqual(g.campaign)
  expect(restored.command('declare', {})).toEqual({ ok: false, reason: 'completed' })
  expect(restored.g.campaign).toEqual(g.campaign)
}, 180_000)
