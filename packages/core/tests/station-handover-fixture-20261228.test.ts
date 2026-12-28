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
  const restored = load(serializeSaveFile(state))
  expect(restored.g.campaign).toEqual(g.campaign)
  expect(restored.command('declare', {})).toEqual({ ok: false, reason: 'completed' })
  expect(restored.g.campaign).toEqual(g.campaign)
}, 180_000)
