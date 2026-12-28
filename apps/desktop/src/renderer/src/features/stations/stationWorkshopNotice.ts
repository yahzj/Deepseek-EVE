import { contractBlock, contractOffers } from '../../../../../../../packages/core/src/playerStation/contract'
import { contractSchedule } from '../../../../../../../packages/core/src/playerStation/contractModel'
import type { PlayerStationGameRuntime as Runtime } from '../../../../../../../packages/core/src/playerStation/gameRuntime'
import { residentView } from '../../../../../../../packages/core/src/playerStation/residentOrders'
import { workBlock, workStatus } from '../../../../../../../packages/core/src/playerStation/workshop'
import type { PlayerStationText as Text } from './PlayerStationPanel'
import { STATION_NUMBER as NUMBER } from './PlayerStationDetails'

export const blockLabels = { closed: 'ui.stationContract.038', risk: 'ui.stationAssociation.028',
  power: 'ui.playerStationGame.trade.reason.power', service: 'ui.playerStationGame.trade.reason.service',
  trade: 'ui.stationContract.039', paused: 'ui.stationContract.045' }

type Row = ReturnType<typeof residentView>[number]

export function residentStatus(runtime: Runtime, row: Row, text: Text, itemName: (id: string) => string) {
  const { order, spec, offer, needed, available } = row
  const { workers, working, progressMs } = workStatus(runtime.g, offer.key)
  const { paused } = order
  const blocked = workBlock(runtime, offer.key)
  const product = order.industry === 'refining' ? order.recipe : Object.keys(spec.output)[0]
  const missing = Object.keys(spec.input).find(key => spec.input[key] > available[key])
  const status = paused ? text('ui.playerStationGame.status.paused')
    : !needed ? text(row.stock >= order.target! ? 'ui.stationOrders.018' : 'ui.stationOrders.019')
    : !offer.count && missing ? text('ui.playerStationGame.industry.short', {
      p1: itemName(missing), p2: NUMBER.format(spec.input[missing] - available[missing]),
    }) : workers ? text('ui.stationOrders.017', { p1: workers, p2: working })
    : blocked === 'busy' ? text('ui.stationOrders.025') : blocked ? text(`ui.playerStationGame.status.${blocked}`) : text('ui.stationOrders.024')
  return { workers, working, progressMs, status, product }
}

// 只报一种当前可以处理的阻塞。等其他订单交班和备货已在途都不需要玩家干预。
export function blockedResident(runtime: Runtime, rows: Row[]) {
  return rows.find(({ order, needed, offer }) => {
    if (order.paused || !needed || workStatus(runtime.g, offer.key).workers) return false
    const reason = workBlock(runtime, offer.key)
    return !offer.count || reason && reason !== 'busy'
  })
}

export function workshopNotice(rt: Runtime, text: Text) {
  const { orders, contract, association, frontier } = rt.g
  if (frontier?.disruption?.service === 'industry') return
  if (orders?.list.length) {
    const row = blockedResident(rt, residentView(rt))
    if (row) {
      const { product, status } = residentStatus(rt, row, text, id => rt.host.itemName(id))
      const line = row.order.industry === 'refining' ? 'refinery' as const : 'manufacturing' as const
      const label = text('ui.stationOrders.016', { p1: row.order.id, p2: rt.host.itemName(product) })
      return { line, message: label + ' · ' + status }
    }
  }
  if (!contract || !association?.route || contract.paused || contractSchedule(contract, association.route).finished) return
  const reason = contractBlock(rt, contract)
  const label = text('ui.stationContract.001') + ' · '
  if (reason && reason !== 'closed' && reason !== 'trade') return { message: label + text(blockLabels[reason]) }
  const pending = contractOffers(rt).filter(o => o.count)
  if (pending.some(o => workStatus(rt.g, o.key).workers)) return
  for (const offer of pending) {
    const block = workBlock(rt, offer.key)
    if (block && block !== 'busy') return { message: label + text(`ui.playerStationGame.status.${block}`) }
  }
}
