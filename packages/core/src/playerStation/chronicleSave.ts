import type { StationCampaign } from './campaign'
import { checkTransfer } from './handoverRecord'
import { STATION_CHRONICLE_KINDS } from './chronicle'
import type { HandoverCell, StationChronicleEntry, StationFinaleSnapshot } from './chronicle'
import type { PlayerStationGame } from './gameTypes'
import { RESEARCH_OPTIONS, researchCompleted } from './research'
import { stationShape } from './adjacency'
import { PLAYER_FACILITIES, selectionMaxLevel } from './rules'
import { STATION_SECURITY_JOB_MS } from './security'
import { STATION_MAX_CELLS, STATION_MAX_PEOPLE } from './stationLimits'
import { STATION_GOAL_RESEARCH, STATION_GOAL_SOURCES } from './chronicle'
import type { PlayerFacilityKind } from './types'

function invalid(): never { throw new Error('Invalid station chronicle') }

function fields(value: unknown, keys: string) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || ![Object.prototype, null].includes(Object.getPrototypeOf(value))
    || Object.keys(value).some(key => !keys.split(' ').includes(key))) return invalid()
}
function integer(value: number, min = 0, max = Number.MAX_SAFE_INTEGER) {
  if (!Number.isSafeInteger(value) || value < min || value > max) return invalid()
}
function name(value: string) {
  if (typeof value !== 'string' || !value.trim() || value.length > 128 || /[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(value)) return invalid()
}
function identity(value: string) {
  name(value)
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_.:#-]*$/.test(value) || ['constructor', 'prototype'].includes(value)) return invalid()
}
function facility(value: PlayerFacilityKind) {
  if (typeof value !== 'string' || !Object.hasOwn(PLAYER_FACILITIES, value)) return invalid()
}
function roster(value: { team: string; ship?: string }) {
  name(value.team)
  if (value.ship !== undefined) name(value.ship)
}

function cleanEntry(entry: StationChronicleEntry): StationChronicleEntry {
  if (!entry || !STATION_CHRONICLE_KINDS.includes(entry.kind)) return invalid()
  const check = (keys = '') => fields(entry, 'kind clockMs ' + keys)
  integer(entry.clockMs)
  switch (entry.kind) {
    case 'power': case 'resident': check(); break
    case 'course':
      check('course')
      if (entry.course !== 'engineer' && entry.course !== 'researcher') return invalid()
      break
    case 'mining': case 'delivery': case 'stock':
      identity(entry.itemId)
      integer(entry.count, 1)
      if (entry.kind === 'mining') { check('ship itemId count'); name(entry.ship) }
      else if (entry.kind === 'delivery') {
        check('line itemId count')
        if (entry.line !== 'refinery' && entry.line !== 'manufacturing') return invalid()
      } else check('itemId count')
      break
    case 'repair': check('facility'); facility(entry.facility); break
    case 'batch': case 'moreBeds': check('count'); integer(entry.count, 2, STATION_MAX_PEOPLE); break
    case 'guard': case 'return': check('team ship'); roster(entry); break
    case 'clear':
      check('sourceId')
      if (!STATION_GOAL_SOURCES.some(id => id === entry.sourceId)) return invalid()
      break
  }
  return { ...entry }
}

function cleanCell(cell: HandoverCell, size: number) {
  fields(cell, 'position kind level status')
  integer(cell.position, 0, size - 1)
  integer(cell.level, 1, cell.kind === 'selection' ? selectionMaxLevel(size) : 4)
  facility(cell.kind)
  if (!['damaged', 'offline', 'idle', 'working'].includes(cell.status)) return invalid()
  return { ...cell }
}

function cleanHandover(value: StationFinaleSnapshot, entries: StationChronicleEntry[]): StationFinaleSnapshot {
  fields(value, 'clockMs entries residents size cells research guardMs defenses escorts crew focus transfer')
  const modern = value.transfer!==undefined
  if (modern) checkTransfer(value.transfer!,value.residents)
  integer(value.clockMs)
  integer(value.entries, 0, entries.length)
  integer(value.residents, 3, STATION_MAX_PEOPLE)
  integer(value.research, modern ? 0 : STATION_GOAL_RESEARCH.length)
  integer(value.guardMs, 0, value.clockMs)
  integer(value.defenses)
  integer(value.escorts, modern ? 0 : 1)
  if (!modern && value.guardMs < STATION_SECURITY_JOB_MS && !value.defenses) return invalid()
  if (!(modern ? [9,16,STATION_MAX_CELLS] : [16,STATION_MAX_CELLS]).includes(value.size)
    || !Array.isArray(value.cells) || value.cells.length > value.size) return invalid()
  const cells = Array.from(value.cells, cell => cleanCell(cell, value.size))
  if (new Set(cells.map(cell => cell.position)).size !== cells.length
    || (modern ? !['power','life-support','service','manufacturing'].every(kind =>
      cells.some(cell => cell.kind === kind && (kind==='manufacturing' ? cell.status!=='damaged' : cell.status==='idle' || cell.status==='working')))
      : !['power', 'life-support'].every(kind => cells.some(cell => cell.kind === kind && cell.level >= 2)))) return invalid()
  if (value.focus !== 'research' && value.focus !== 'industry') return invalid()
  if (entries.some((entry, i) => i < value.entries ? entry.clockMs > value.clockMs : entry.clockMs < value.clockMs)
    || value.focus === 'industry' && !entries.slice(0, value.entries).some(entry => entry.kind === 'delivery')) return invalid()
  const crew = value.crew
  if (crew !== undefined) {
    fields(crew, 'team ship growth activity skill')
    roster(crew)
    integer(crew.growth, 1, 72)
    if (!['idle', 'training', 'qualifying', 'mission', 'guard'].includes(crew.activity)) return invalid()
    if (crew.skill !== undefined) identity(crew.skill)
  }
  return { ...value, cells, ...(modern && {transfer:{...value.transfer!}}), ...(crew ? { crew: { ...crew } } : {}) }
}

export function cleanChronicleFields(raw: StationCampaign) {
  const fields: Pick<StationCampaign, 'chronicle' | 'receivingBatch' | 'handover'> = {}
  if (raw.chronicle !== undefined) {
    if (!Array.isArray(raw.chronicle) || raw.chronicle.length > STATION_CHRONICLE_KINDS.length) return invalid()
    const entries = Array.from(raw.chronicle, cleanEntry)
    if (new Set(entries.map(entry => entry.kind)).size !== entries.length
      || entries.some((entry, i) => i > 0 && entry.clockMs < entries[i - 1].clockMs)) return invalid()
    fields.chronicle = entries
  }
  if (raw.receivingBatch !== undefined) {
    integer(raw.receivingBatch, 2, STATION_MAX_PEOPLE)
    fields.receivingBatch = raw.receivingBatch
  }
  if (raw.handover !== undefined) {
    if (!raw.independent) return invalid()
    fields.handover = cleanHandover(raw.handover, fields.chronicle ?? [])
  }
  return fields
}

export function validateStationChronicle(g: PlayerStationGame) {
  const { chronicle, handover, receivingBatch } = g.campaign
  const check=g.campaign.verification, v=handover?.transfer
  if (check?.watch && (!g.siege.critical || check.watch.sequence!==g.siege.war.sequence ||
    Object.entries(check.watch.stock).some(([id,n])=>n>(g.siege.spent[id]??0)))) return invalid()
  if (check?.battle && (!g.siege.war.sequence || check.battle.destroyed>g.siege.destroyed ||
    Object.entries(check.battle.spent).some(([id,n])=>n>(g.siege.spent[id]??0)))) return invalid()
  if (v && (!g.association?.partner || g.association.callsign!==v.callsign || v.kind==='battle'&&
    (!check?.battle || v.deployed!==check.battle.deployed || v.destroyed!==check.battle.destroyed || v.ammo!==check.battle.ammo))) return invalid()
  const residents = g.population.people.filter(person => person.status === 'resident').length
  if (receivingBatch !== undefined && (g.population.trip?.phase !== 'receiving' || receivingBatch <= g.population.trip.people.length
    || receivingBatch > g.population.trip.people.length + residents)) return invalid()
  if (chronicle?.some(entry => entry.clockMs > g.station.clockMs
    || (entry.kind === 'moreBeds' || entry.kind === 'batch') && entry.count > residents
    || entry.kind === 'resident' && !residents
    || entry.kind === 'return' && !g.history.escortsReturned
    || entry.kind === 'delivery' && !(entry.line === 'refinery' ? g.history.refiningPeak : g.history.manufacturingPeak)
    || entry.kind === 'clear' && !STATION_GOAL_SOURCES.every(id => g.security.sources.some(source => source.id === id && source.cleared)))) return invalid()
  if (handover && (handover.clockMs > g.station.clockMs || handover.residents > residents || handover.guardMs > g.guardServiceMs
    || handover.size > stationShape(g.development)
    || handover.research > RESEARCH_OPTIONS.filter(p => researchCompleted(g.research, p.id)).length
    || handover.escorts > g.history.escortsReturned || handover.defenses > g.history.defensesWon
    || (handover.crew?.growth ?? 0) > g.history.crewGrowthPeak)) return invalid()
}
