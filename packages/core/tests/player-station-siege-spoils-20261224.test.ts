import { describe, expect, it, vi } from 'vitest'
import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { buildSimContext } from '../../data/src/context'
import { L10N, l10nEntryText } from '../../data/src/l10n/table'
import { PLAYER_STATION_TEXT_IDS } from '../../data/src/playerStationText'
import { createInitialState } from '../src/state'
import { PlayerStationGameRuntime } from '../src/playerStation/gameRuntime'
import { cleanPlayerStationGame, createPlayerStationGame } from '../src/playerStation/gameSave'
import { JOINT_MS, RISK_MS, SCOUT_MS } from '../src/playerStation/pirateDirectorIntel'
import {
  cleanSpoils, earnSpoils, newSpoils, ordinaryAmmoBudget, reconcileSpoils, spoilsCommand, spoilsNext, spoilsSettlement, spoilsView,
} from '../src/playerStation/siegeSpoils'

const ctx = buildSimContext()
const armor = 'part-armor-plate', chip = 'part-qchip'
const kinetic = 'ammo-kinetic-l', explosive = 'ammo-explosive-l', plasma = 'ammo-plasma-l'
const collect = { kind: 'spoils-collect' }
const price = (items: Record<string, number>) => Object.entries(items)
  .reduce((sum, [id, n]) => sum + ctx.marketGoods.get(id)!.basePrice * n, 0)

function fixture() {
  const state = createInitialState({ nowWallMs: 0, name: 'Fleet', seed: 20261224 })
  state.modeChosen = true
  state.onboarding.step = 99
  state.exploredGalaxies = [...ctx.galaxies.keys()]
  state.warehouse.items = {}
  const g = state.playerStation = createPlayerStationGame()
  g.active = g.discovered = g.station.built = true
  g.station.cells = (['power', 'life-support', 'service'] as const)
    .map((kind, cellIndex) => ({ kind, cellIndex, enabled: true }))
  const rt = new PlayerStationGameRuntime(state, ctx)
  const reload = () => { g.siege.spoils = cleanSpoils(JSON.parse(JSON.stringify(g.siege.spoils)), g) }
  return { rt, state, g, reload }
}

describe('station siege supplies', () => {
  it('starts with an unarmed 80,000-round plan and preserves old authorization and balance on reload', () => {
    const { g, rt } = fixture()
    expect(g.siege).toMatchObject({ orders: { auto: false, expensive: false, budget: 80_000 }, remaining: 80_000 })
    expect(ordinaryAmmoBudget(rt, 80_000)).toEqual({ min: 560_000, max: 720_000 })
    expect(ordinaryAmmoBudget(rt, Number.MAX_SAFE_INTEGER)).toBeUndefined()
    for (const budget of [0, 31_000, 42_123]) {
      g.siege.orders = { ...g.siege.orders, auto: true, budget }
      g.siege.remaining = Math.floor(budget / 2)
      const restored = cleanPlayerStationGame(JSON.parse(JSON.stringify(g)))!
      expect(restored.siege.orders).toEqual(g.siege.orders)
      expect(restored.siege.remaining).toBe(g.siege.remaining)
    }
  })

  it.each([kinetic, explosive, plasma])('pays the exact catalog value of every possible pending count in %s and original materials', ammo => {
    for (let count = 1; count <= 40; count++) {
      const { rt, state, reload } = fixture()
      const wallet = structuredClone(state.wallet)
      for (let i = 0; i < count; i++) earnSpoils(rt, i)
      const view = spoilsSettlement(rt)
      const bill = view.options.find(o => o.id === ammo)!.bill
      const value = 32_000 * count
      expect(view).toMatchObject({ totalValue: 1_280_000, pendingValue: value, securedValue: value, netValue: value })
      expect(bill[ammo]).toBeGreaterThan(0)
      expect(Object.keys(bill).every(key => [armor, chip, ammo].includes(key))).toBe(true)
      expect(Object.values(bill).every(n => n > 0 && Number.isSafeInteger(n))).toBe(true)
      expect(bill[armor] ?? 0).toBeLessThanOrEqual(view.pendingGoods[armor])
      expect(bill[chip] ?? 0).toBeLessThanOrEqual(view.pendingGoods[chip])
      expect(price(bill)).toBe(value)
      if (count === 1) {
        expect(bill).toEqual(ammo === explosive ? { [ammo]: 4000 } : { [ammo]: ammo === kinetic ? 4500 : 3500, [armor]: 2 })
      }
      expect(spoilsCommand(rt, { ...collect, ammo })).toEqual({ ok: true })
      expect(state.warehouse.items).toEqual(bill)
      reload()
      for (let i = 0; i < count; i++) earnSpoils(rt, i)
      expect(spoilsCommand(rt, collect).ok).toBe(false)
      expect(spoilsCommand(rt, { ...collect, ammo: plasma }).ok).toBe(false)
      expect(spoilsSettlement(rt)).toMatchObject({ collectedValue: value, pendingValue: 0, netValue: value, options: [] })
      expect(price(state.warehouse.items)).toBe(value)
      expect(state.wallet).toEqual(wallet)
    }
  })

  it('combines partial claims without minting extra value or forgetting the real cost on reauthorization', () => {
    const { rt, state, g, reload } = fixture()
    g.siege.spent = { [kinetic]: 101, 'ammo-plasma-3': 5_000, 'repairkit-mil': 4, 'repairkit-civ': 1, 'drone-assault': 2 }
    const cost = price(g.siege.spent)
    expect(cost).toBeGreaterThan(1_280_000)
    expect(spoilsSettlement(rt)).toMatchObject({ spentValue: cost, netValue: -cost })
    for (const [last, action] of [[3, { ...collect, ammo: plasma }], [18, collect], [40, { ...collect, ammo: kinetic }]] as const) {
      for (let i = 0; i < last; i++) earnSpoils(rt, i)
      const netValue = 32_000 * last - cost
      expect(spoilsSettlement(rt).netValue).toBe(netValue)
      expect(spoilsCommand(rt, action).ok).toBe(true)
      reload()
      expect(price(state.warehouse.items)).toBe(32_000 * last)
      expect(spoilsSettlement(rt)).toMatchObject({ spentValue: cost, netValue, pending: 0, collected: last })
    }
    expect(rt.command('siege', { kind: 'orders', orders: { ...g.siege.orders, budget: 1 } }).ok).toBe(true)
    expect(spoilsSettlement(rt).netValue).toBe(1_280_000 - cost)
  })

  it('rejects fabricated orders and overflow on either part of the bill before paying anything', () => {
    const { rt, state } = fixture()
    earnSpoils(rt, 0)
    const give = vi.spyOn(rt.host, 'give')
    for (const ammo of [null, undefined, '', 1, [kinetic], {}, 'ammo-kinetic-2', 'ammo-plasma-3', armor, 'constructor', '__proto__']) {
      expect(spoilsCommand(rt, { ...collect, ammo })).toEqual({ ok: false, reason: 'invalid-action' })
    }
    const action = { ...collect, ammo: kinetic }
    expect(spoilsCommand(rt, { ...action, quantity: 9000 }).ok).toBe(false)
    expect(spoilsCommand(rt, { ...action, bill: { [kinetic]: 9000 } }).ok).toBe(false)
    for (const id of [armor, kinetic]) {
      state.warehouse.items = { [id]: Number.MAX_SAFE_INTEGER }
      expect(spoilsCommand(rt, action).ok).toBe(false)
      expect(state.warehouse.items).toEqual({ [id]: Number.MAX_SAFE_INTEGER })
      expect(spoilsView(rt).pending).toBe(1)
    }
    expect(give).not.toHaveBeenCalled()
    state.warehouse.items = {}
    expect(spoilsCommand(rt, action).ok).toBe(true)
    expect(give).toHaveBeenCalledTimes(1)
  })

  it('uses the same catalog for the orders estimate, the exchange and the actual cost', () => {
    const { state, g } = fixture()
    const marketGoods = new Map(ctx.marketGoods)
    marketGoods.set(kinetic, { ...marketGoods.get(kinetic)!, basePrice: 10 })
    const rt = new PlayerStationGameRuntime(state, { ...ctx, marketGoods })
    earnSpoils(rt, 0)
    g.siege.spent = { [kinetic]: 200 }
    expect(ordinaryAmmoBudget(rt, 100)).toEqual({ min: 800, max: 1000 })
    expect(spoilsSettlement(rt)).toMatchObject({ spentValue: 2000, netValue: 30_000 })
    expect(spoilsCommand(rt, { ...collect, ammo: kinetic }).ok).toBe(true)
    expect(state.warehouse.items).toEqual({ [kinetic]: 3200 })
  })

  it('does not pay above the cap or treat a missing catalog price as zero', () => {
    const { state, g } = fixture()
    const marketGoods = new Map(ctx.marketGoods)
    const rt = new PlayerStationGameRuntime(state, { ...ctx, marketGoods })
    earnSpoils(rt, 0)
    marketGoods.delete(kinetic)
    g.siege.spent = { [kinetic]: 1 }
    expect(spoilsSettlement(rt).spentValue).toBeUndefined()
    expect(spoilsSettlement(rt).netValue).toBeUndefined()
    expect(spoilsCommand(rt, { ...collect, ammo: kinetic }).ok).toBe(false)
    marketGoods.set(armor, { ...marketGoods.get(armor)!, basePrice: 251 })
    expect(spoilsCommand(rt, collect).ok).toBe(false)
    expect(spoilsCommand(rt, { ...collect, ammo: explosive }).ok).toBe(false)
    expect(spoilsView(rt).pending).toBe(1)
    expect(state.warehouse.items).toEqual({})
  })

  it('upgrades an older station and routes a manual claim across full station saves', () => {
    const { state, g } = fixture()
    const raw = JSON.parse(JSON.stringify(g))
    delete raw.siege
    state.playerStation = cleanPlayerStationGame(raw)!
    const before = new PlayerStationGameRuntime(state, ctx)
    expect(before.g.siege.spoils).toEqual(newSpoils())
    expect(before.command('siege', collect)).toEqual({ ok: false, reason: 'requirements' })
    before.g.frontier.serial = 1
    Object.assign(before.g.frontier.director, {
      sequence: 1, through: 1, scoutAt: SCOUT_MS, riskAt: RISK_MS, jointAt: JOINT_MS,
      lastAction: 12, lastRisk: 12, lastJoint: 12, repeats: 1,
    })
    Object.assign(before.g.siege.war, {
      sequence: 1, jointId: 1, outcome: 'held', round: 11, deployed: 906, relays: 3,
      tradeBlocked: true, cooldownUntil: 86_400_000, spent: [0, 1, 2],
    })
    earnSpoils(before, 0)
    earnSpoils(before, 2)
    before.advance(365 * 86_400_000)
    expect(state.warehouse.items).toEqual({})
    expect(spoilsView(before)).toMatchObject({ pending: 2, collected: 0 })
    const forged = structuredClone(before.g)
    forged.siege.spoils.batches[3] = 'pending'
    expect(() => cleanPlayerStationGame(forged)).toThrow()
    const orphaned = JSON.parse(JSON.stringify(before.g))
    delete orphaned.siege.war
    expect(() => cleanPlayerStationGame(orphaned)).toThrow()
    state.playerStation = cleanPlayerStationGame(JSON.parse(JSON.stringify(before.g)))!
    const active = new PlayerStationGameRuntime(state, ctx)
    expect(active.command('siege', { ...collect, ammo: kinetic })).toEqual({ ok: true })
    state.playerStation = cleanPlayerStationGame(JSON.parse(JSON.stringify(active.g)))!
    const after = new PlayerStationGameRuntime(state, ctx)
    earnSpoils(after, 2)
    expect(after.command('siege', collect).ok).toBe(false)
    expect(after.g.siege.war.spent).toEqual([0, 1, 2])
    expect(price(state.warehouse.items)).toBe(64_000)
    expect(state.warehouse.items[kinetic]).toBeGreaterThan(0)
    expect(after.g.campaign).toEqual(before.g.campaign)
  })

  it('credits only controlled batches and transfers the combined bill to the shared warehouse once', () => {
    const { rt, state, g, reload } = fixture()
    const give = vi.spyOn(rt.host, 'give')
    state.warehouse.items = { [armor]: 3, [chip]: 4 }
    const wallet = structuredClone(state.wallet), frontier = structuredClone(g.frontier)
    for (const id of [0, 11, 12, 12, 35, 36, 38, 39, 0]) earnSpoils(rt, id)
    expect(spoilsView(rt)).toMatchObject({
      pending: 7, collected: 0, trade: { pending: 2 }, supply: { pending: 1 }, near: { pending: 1 },
      final: { pending: 3 }, objectives: ['pending', 'unsecured', 'pending', 'pending'],
      perBatch: { [armor]: 100, [chip]: 10 }, pendingGoods: { [armor]: 700, [chip]: 70 },
    })
    reload()
    expect(state.warehouse.items).toEqual({ [armor]: 3, [chip]: 4 })
    expect(spoilsCommand(rt, collect)).toEqual({ ok: true })
    expect(give).toHaveBeenCalledWith({ [armor]: 700, [chip]: 70 })
    reload()
    for (const id of [0, 35, 36, 39]) earnSpoils(rt, id)
    expect(spoilsCommand(rt, collect)).toEqual({ ok: false, reason: 'requirements' })
    expect(give).toHaveBeenCalledTimes(1)
    expect(spoilsSettlement(rt)).toMatchObject({ pending: 0, collected: 7, collectedValue: 224_000 })
    expect(state.warehouse.items).toEqual({ [armor]: 703, [chip]: 74 })
    expect(state.wallet).toEqual(wallet)
    expect(g.frontier).toEqual(frontier)
  })

  it('caps the advance party, remaining depot, three fronts and four final objectives at the catalog prices', () => {
    const { rt, state, reload } = fixture()
    earnSpoils(rt, 12)
    expect(price(spoilsView(rt).pendingGoods)).toBe(32_000)
    expect(spoilsCommand(rt, collect)).toEqual({ ok: true })
    reload()
    for (let i = 12; i < 24; i++) earnSpoils(rt, i)
    expect(price(spoilsView(rt).pendingGoods)).toBe(352_000)
    for (let i = 35; i >= 0; i--) earnSpoils(rt, i)
    expect(spoilsCommand(rt, collect)).toEqual({ ok: true })
    expect(price(state.warehouse.items)).toBe(1_152_000)
    for (let i = 0; i < 40; i++) earnSpoils(rt, i)
    expect(price(spoilsView(rt).pendingGoods)).toBe(128_000)
    expect(spoilsCommand(rt, collect)).toEqual({ ok: true })
    reload()
    for (let i = -1; i <= 40; i++) earnSpoils(rt, i)
    expect(spoilsCommand(rt, collect).ok).toBe(false)
    expect(spoilsView(rt)).toMatchObject({ total: 40, secured: 40, pending: 0, collected: 40 })
    expect(state.warehouse.items).toEqual({ [armor]: 4000, [chip]: 400 })
    expect(price(state.warehouse.items)).toBe(1_280_000)
  })

  it('refuses invalid IDs, supplied quantities, fake claims and overflow without losing the batch', () => {
    const { rt, state, g } = fixture()
    for (const id of [-1, 40, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER]) earnSpoils(rt, id)
    expect(g.siege.spoils).toEqual(newSpoils())
    earnSpoils(rt, 37)
    for (const action of [{ ...collect, count: 99 }, { ...collect, batch: 37 }, { kind: 'spoils-first' }, {}]) {
      expect(spoilsCommand(rt, action)).toEqual({ ok: false, reason: 'invalid-action' })
    }
    state.warehouse.items[chip] = Number.MAX_SAFE_INTEGER - 9
    expect(spoilsCommand(rt, collect).ok).toBe(false)
    expect(state.warehouse.items).toEqual({ [chip]: Number.MAX_SAFE_INTEGER - 9 })
    expect(spoilsView(rt)).toMatchObject({ pending: 1, collected: 0 })
    state.warehouse.items[chip]--
    expect(spoilsCommand(rt, collect).ok).toBe(true)
    expect(state.warehouse.items).toEqual({ [armor]: 100, [chip]: Number.MAX_SAFE_INTEGER })
  })

  it('keeps pending goods through long absences and leaves future first-clear eligibility untouched', () => {
    const { rt, g, state, reload } = fixture()
    const campaign = structuredClone(g.campaign), crew = structuredClone(g.crew)
    const recipes = structuredClone(state.learnedRecipes)
    const blueprints = structuredClone(state.blueprintStock)
    const spent = structuredClone(state.spentOneTimeRecipes)
    g.siege.spoils = cleanSpoils(undefined, g)
    g.security.sources.slice(0, 2).forEach(source => { source.cleared = true })
    expect(spoilsView(rt).resolved).toBe(false)
    g.security.sources[2].cleared = true
    expect(spoilsView(rt).resolved).toBe(true)
    reconcileSpoils(rt)
    expect(g.siege.spoils).toEqual(newSpoils())
    g.security.sources.forEach(source => { source.cleared = false })
    g.siege.war.resolved = true
    earnSpoils(rt, 39)
    for (const days of [0, 1, 30, 365, 3650]) {
      g.security.clockMs = days * 86_400_000
      reconcileSpoils(rt)
      reload()
      expect(spoilsNext(rt)).toBe(Infinity)
      expect(spoilsView(rt)).toMatchObject({ pending: 1, collected: 0, resolved: true })
      expect(state.warehouse.items).toEqual({})
    }
    expect(spoilsCommand(rt, collect).ok).toBe(true)
    reconcileSpoils(rt)
    reload()
    expect(spoilsView(rt)).toMatchObject({ pending: 0, collected: 1, resolved: true })
    expect(state.warehouse.items).toEqual({ [armor]: 100, [chip]: 10 })
    expect(state.learnedRecipes).toEqual(recipes)
    expect(state.blueprintStock).toEqual(blueprints)
    expect(state.spentOneTimeRecipes).toEqual(spent)
    expect(g.campaign).toEqual(campaign)
    expect(g.crew).toEqual(crew)
  })

  it('validates all forty states, rejects partial or extended saves and detaches the restored ledger', () => {
    const { g } = fixture()
    const raw = newSpoils()
    raw.batches[39] = 'collected'
    const restored = cleanSpoils(raw, g)
    raw.batches[39] = 'pending'
    expect(restored.batches[39]).toBe('collected')
    for (const bad of [null, [], {}, { ...raw, count: 1 }, { batches: raw.batches.slice(1) },
      { batches: [...raw.batches, 'pending'] }, { batches: Array(40) }, { batches: Array(40).fill(1) },
      { batches: [...raw.batches.slice(1), 'claimed'] }]) {
      expect(() => cleanSpoils(bad, g)).toThrow()
    }
  })
})

it('shows stock, controlled objectives and pending or collected quantities, disabling empty collection', async () => {
  const path = '../../../apps/desktop/src/renderer/src/features/stations/StationSpoils.tsx'
  const { StationSpoils } = await import(/* @vite-ignore */ path)
  const { rt } = fixture()
  const text = (id: string, params: Record<string, string | number> = {}) =>
    l10nEntryText(L10N[PLAYER_STATION_TEXT_IDS[id] ?? id], 'zh').replace(/\{(p\d+)\}/g, (_, key) => String(params[key]))
  const props = { runtime: rt, text, onCommand: () => {} }
  const panel = () => renderToStaticMarkup(createElement(StationSpoils as ComponentType<typeof props>, props))
  expect(panel()).toContain('disabled=""')
  expect(panel()).not.toContain('<select')
  rt.g.siege.spent = { 'ammo-kinetic-3': 1_000 }
  for (const id of [0, 12, 24, 39]) earnSpoils(rt, id)
  const pending = panel()
  expect(pending).not.toContain('disabled=""')
  expect(pending).toContain(text('ui.stationSpoils.002', { p1: 4, p2: 0 }))
  expect(pending).toContain(rt.host.itemName(armor) + ' × 400')
  expect(pending).toContain(rt.host.itemName(chip) + ' × 40')
  expect(pending.match(/<option /g)).toHaveLength(4)
  for (const id of [kinetic, explosive, plasma]) {
    expect(pending).toContain(text('ui.stationRearm.007', { p1: rt.host.itemName(id), p2: price({ [id]: 1 }) }))
  }
  expect(pending).toContain(text('ui.stationRearm.012', { p1: (128_000).toLocaleString() }))
  expect(pending).toContain((135_000).toLocaleString())
  expect(pending).toContain((-7_000).toLocaleString())
  expect(pending.split(text('ui.stationSpoils.018', { p1: 1, p2: 12 }))).toHaveLength(4)
  expect(pending).toContain(text('ui.stationSpoils.018', { p1: 1, p2: 4 }))
  expect(pending).toContain(text('ui.stationSpoils.016') + '</dt><dd>' + text('ui.stationSpoils.007'))
  expect(spoilsCommand(rt, { ...collect, ammo: explosive }).ok).toBe(true)
  const paid = panel()
  expect(paid).toContain('disabled=""')
  expect(paid).not.toContain('<select')
  expect(paid).not.toContain(rt.host.itemName(armor) + ' × 400')
  expect(paid).toContain((-7_000).toLocaleString())
  expect(paid).toContain(text('ui.stationSpoils.002', { p1: 0, p2: 4 }))
  expect(paid).toContain(text('ui.stationSpoils.016') + '</dt><dd>' + text('ui.stationSpoils.008'))
  expect(pending + paid).not.toMatch(/ui\.station(Spoils|Rearm)\.|undefined|NaN|\{p\d+\}/)
})
