// Tails: the fans and boxes that clip onto a cable's ends. Each is built once on the Tails
// tab (its connectors, and the cable types it fits) and picked on a cable's ends from there.
// A cable's channels come from its tails, so cable types don't need to know them.
//
// Tails are stored among the show's cable types, with part 'Tail', so the cables pointing at
// them by id (and older versions of the app) read them the way they always have.

import { newId } from './ids'
import { byName } from './sorting'
import { sameText } from './text'
import type { Cable, CableType, Show, Tail, TailConnectors, TailSpec } from './types'

// All these need of a show.
type Types = Pick<Show, 'cableTypes'>

export type End = 'A' | 'B'

// Far more than any real tail, so a typo can't ask for a million rows.
const MOST = 200

const whole = (n: unknown, fallback: number) => {
  const v = Math.floor(Number(n))
  return Number.isFinite(v) && v >= 1 ? Math.min(v, MOST) : fallback
}

const typeOf = (show: Types, id: string | null) => (id ? show.cableTypes.find((t) => t.id === id) : undefined)

// --- A tail's connectors ---------------------------------------------------------

// A connector and how many: "XLR3-M x8" and "8x XLR3-M" are eight XLR3-Ms, and
// "XLR3-F x19 (Box)" nineteen "XLR3-F (Box)"s. Null count when it doesn't say.
function readConnector(text: string): { count: number | null; connector: string } {
  const before = /^\s*(\d+)\s*x\s+(.+)$/i.exec(text)
  if (before) return { count: whole(before[1], 1), connector: before[2].trim() }
  // The x needs a space before it, or a connector's number or gender ("NL4x2", "XLR3-Mx8"),
  // so "Socapex 19-pin" isn't nineteen of something.
  const after = /(^|\s|[\dFMRP])x\s?(\d+)\b/.exec(text)
  if (!after) return { count: null, connector: text.trim() }
  const connector = text.replace(after[0], after[1]).replace(/\s+/g, ' ').trim()
  return { count: whole(after[2], 1), connector }
}

const countIn = (text: string) => readConnector(text).count ?? 1

const total = (list: TailConnectors[]) => list.reduce((n, c) => n + c.count * c.channels, 0)

export const tailChannels = (tail: CableType) => total(tail.tail?.connectors ?? [])

// "XLR3-M x19", "XLR3-F x8 + NL4 x2"
export function connectorsText(list: TailConnectors[]): string {
  return list
    .filter((c) => c.connector.trim())
    .map((c) => (c.count > 1 ? `${c.connector.trim()} x${c.count}` : c.connector.trim()))
    .join(' + ')
}

// "19 × XLR3-M", with the channels when a connector carries several ("2 × NL4 · 4 ch"), and
// a panel's size ("19 × XLR3-F · 2U panel").
export function tailSummary(tail: CableType): string {
  const list = tail.tail?.connectors ?? []
  const text = list.map((c) => `${c.count} × ${c.connector.trim() || '?'}`).join(' + ')
  const ru = tail.tail?.ru
  return [text, list.some((c) => c.channels > 1) && `${total(list)} ch`, ru && `${ru}U panel`].filter(Boolean).join(' · ')
}

// A tail with these connectors (its channel count and End B follow).
export function withConnectors(type: CableType, connectors: TailConnectors[]): CableType {
  return {
    ...type,
    channels: Math.max(1, total(connectors)),
    endB: connectorsText(connectors),
    tail: { connectors, fits: type.tail?.fits ?? [], ru: type.tail?.ru ?? null },
  }
}

// The tail's height in rack units, which makes it a panel (null: not one).
export const withRu = (type: CableType, ru: number | null): CableType => (type.tail ? { ...type, tail: { ...type.tail, ru } } : type)

// Goes on a cable type. The first one a tail fits also says what it plugs in with.
export function fitTail(show: Types, tail: CableType, typeId: string): CableType {
  const spec = tail.tail ?? { connectors: [], fits: [], ru: null }
  if (spec.fits.includes(typeId)) return tail
  return { ...tail, endA: tail.endA.trim() || (typeOf(show, typeId)?.endB ?? ''), tail: { ...spec, fits: [...spec.fits, typeId] } }
}

export function unfitTail(tail: CableType, typeId: string): CableType {
  return tail.tail ? { ...tail, tail: { ...tail.tail, fits: tail.tail.fits.filter((id) => id !== typeId) } } : tail
}

export function newTail(show: Types, fits: string[] = []): CableType {
  const blank: CableType = {
    id: newId(),
    name: '',
    part: 'Tail',
    channels: 1,
    endA: '',
    endB: '',
    lengths: [],
    notes: '',
    tail: { connectors: [{ count: 1, connector: '', channels: 1 }], fits: [], ru: null },
  }
  return fits.reduce((tail, id) => fitTail(show, tail, id), blank)
}

// --- Which tails go on what ------------------------------------------------------

export const tailsIn = (show: Types) => show.cableTypes.filter((t) => t.part === 'Tail')

// Cable types a tail can go on.
export const isRun = (t: CableType) => t.part === 'Cable' || t.part === 'Trunk'

export const runTypes = (show: Types) => show.cableTypes.filter(isRun).sort(byName)

// The tails that fit a cable type.
export function tailsFor(show: Types, typeId: string): CableType[] {
  return tailsIn(show)
    .filter((t) => t.tail?.fits.includes(typeId))
    .sort(byName)
}

// The tail on a cable's end.
export function tailAt(show: Types, cable: Cable, end: End): CableType | undefined {
  const type = typeOf(show, end === 'A' ? cable.tailATypeId : cable.tailBTypeId)
  return type?.part === 'Tail' ? type : undefined
}

export const hasTails = (show: Types, cable: Cable) => !!(tailAt(show, cable, 'A') || tailAt(show, cable, 'B'))

// Whether a cable has tail menus: it's a trunk, a tail fits its type, or it has one on.
export function takesTails(show: Types, cable: Cable): boolean {
  return typeOf(show, cable.typeId)?.part === 'Trunk' || hasTails(show, cable) || tailsFor(show, cable.typeId).length > 0
}

// Whether a cable is run as a trunk: one connector at each end, for a tail to clip onto.
export function isTrunkRun(show: Types, cable: Cable): boolean {
  return typeOf(show, cable.typeId)?.part === 'Trunk' || hasTails(show, cable)
}

// --- A cable's channels and connectors -------------------------------------------

// How many channels a cable has: what its tails carry (the bigger of the two), or the
// connectors on a fan that's part of it ("XLR3-M x8"). Anything else is one.
export function channelCount(show: Types, cable: Cable): number {
  const tails = (['A', 'B'] as const).flatMap((end) => tailAt(show, cable, end) ?? [])
  if (tails.length) return Math.max(1, ...tails.map(tailChannels))
  const type = typeOf(show, cable.typeId)
  return !type || type.part === 'Trunk' ? 1 : Math.max(countIn(type.endA), countIn(type.endB))
}

// One connector on a cable's end, and the channels it carries (the first one, from 0, and
// how many).
export interface EndConnector {
  connector: string
  first: number
  channels: number
}

// The connectors on a cable's end: its tail's, or its own.
export function connectorsAt(show: Types, cable: Cable, end: End): EndConnector[] {
  const list: EndConnector[] = []
  const tail = tailAt(show, cable, end)
  if (tail) {
    let first = 0
    for (const c of tail.tail?.connectors ?? []) {
      for (let i = 0; i < c.count; i++) {
        list.push({ connector: c.connector, first, channels: c.channels })
        first += c.channels
      }
    }
    return list
  }
  const type = typeOf(show, cable.typeId)
  const text = (end === 'A' ? type?.endA : type?.endB) ?? ''
  const channels = channelCount(show, cable)
  if (!type || isTrunkRun(show, cable)) return [{ connector: text, first: 0, channels }]
  const own = readConnector(text)
  const count = own.count ?? 1
  // A DB25 at one end of eight XLRs carries all eight.
  const each = channels % count === 0 ? channels / count : 1
  return Array.from({ length: count }, (_, i) => ({ connector: own.connector, first: i * each, channels: each }))
}

// How a connector's channels read: "3", or "3–4" when it carries two.
export const channelText = (c: EndConnector) => (c.channels > 1 ? `${c.first + 1}–${c.first + c.channels}` : `${c.first + 1}`)

// What to call a connector among the others on its end: by its channel ("#3 Main HL"), or
// when it carries several, "Connector 2".
export function connectorPlace(connectors: EndConnector[], index: number, channels: Tail[]): string {
  const c = connectors[index]
  if (c.channels > 1) return `Connector ${index + 1}`
  const name = channels[c.first]?.name.trim()
  return `#${c.first + 1}${name ? ` ${name}` : ''}`
}

// --- Reading shows and lists from before tails were their own thing --------------

// A tail's connectors, read from its End B and channel count: "NL4 x2" over 4 channels is
// two NL4s carrying 2 each.
export function connectorsFromText(endB: string, channels: number): TailConnectors[] {
  const parts = endB
    .split(/\s*[+,;]\s*/)
    .filter((p) => p.trim())
    .map(readConnector)
  // With no count written, it's one connector per channel.
  const list =
    parts.length > 1
      ? parts.map((p) => ({ count: p.count ?? 1, connector: p.connector, channels: 1 }))
      : [{ count: parts[0]?.count ?? whole(channels, 1), connector: parts[0]?.connector ?? '', channels: 1 }]
  const n = total(list)
  return channels > n && channels % n === 0 ? list.map((c) => ({ ...c, channels: channels / n })) : list
}

// Reads a tail from a saved show; null for any other part. `fits` is undefined for one
// saved before tails listed what they fit (see fitsFromBefore).
export function normalizeTail(
  type: Partial<CableType>,
): { connectors: TailConnectors[]; fits: string[] | undefined; ru: number | null } | null {
  if (type.part !== 'Tail') return null
  const raw: Partial<TailSpec> = type.tail && typeof type.tail === 'object' ? type.tail : {}
  const connectors = Array.isArray(raw.connectors)
    ? raw.connectors
        .filter((c) => c && typeof c === 'object')
        .map((c) => ({
          count: whole(c.count, 1),
          connector: typeof c.connector === 'string' ? c.connector : '',
          channels: whole(c.channels, 1),
        }))
    : []
  return {
    connectors: connectors.length ? connectors : connectorsFromText(type.endB ?? '', whole(type.channels, 1)),
    fits: Array.isArray(raw.fits) ? raw.fits.filter((id) => typeof id === 'string') : undefined,
    ru: typeof raw.ru === 'number' && raw.ru > 0 ? raw.ru : null,
  }
}

// The cable types a tail used to be offered on, before it listed them: trunks with as many
// channels and the same connector, or failing that just as many channels.
export function fitsFromBefore(tail: CableType, types: CableType[]): string[] {
  const plugs = (t: CableType, trunk: CableType) => sameText(t.endA, trunk.endA) || sameText(t.endA, trunk.endB)
  return types
    .filter((trunk) => {
      if (trunk.part !== 'Trunk' || trunk.channels !== tail.channels) return false
      const better = types.some((t) => t.part === 'Tail' && t.channels === trunk.channels && plugs(t, trunk))
      return plugs(tail, trunk) || !better
    })
    .map((trunk) => trunk.id)
}

// Older versions of the app, which a show may still be opened in, go by a trunk's own
// channel count. Nothing here does.
export function withTrunkChannels(types: CableType[]): CableType[] {
  return types.map((trunk) => {
    const fitting = trunk.part === 'Trunk' ? types.filter((t) => t.tail?.fits.includes(trunk.id)) : []
    return fitting.length ? { ...trunk, channels: Math.max(...fitting.map(tailChannels)) } : trunk
  })
}
