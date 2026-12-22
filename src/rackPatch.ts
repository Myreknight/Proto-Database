// Patching inside one rack, from its drawing or by typing: what each port has on it, finding
// ports, and drawing a new line with an interconnect that's there already or a new one. It all
// ends up as the cables' own From, To and Steck (see patching.ts), so every other tab agrees.

import { newId } from './ids'
import { gearLabel, gearPorts, steckFaces, type PatchPoint, type PatchReport } from './gear'
import { portWay } from './flow'
import { gearMatcher } from './match'
import { modelKey } from './models'
import { panelPlace } from './panels'
import { plugInto, steckPartner, unplugPoint, type End, type PatchTarget } from './patching'
import { findPort, leadingWords, portKey, textSeries } from './ports'
import { dropRoutes, inRackOrder } from './racking'
import { linkBeside, newCable, rackCables, setCableColor, steckMount, typeById } from './show'
import { compareText } from './sorting'
import { isSteck, genericIn, quarterRoom } from './stecks'
import { connectorsAt } from './tails'
import { makeAndModel, plain, sameText } from './text'
import type { Cable, Gear, Rack, Show } from './types'

export const portId = (p: { gearId: string; port: string }) => `${p.gearId}|${portKey(p.port)}`
export const targetId = (t: PatchTarget) => portId({ gearId: t.gear.id, port: t.port })

// What a port's called on screen: "Amp 1 · In A", "FOH Mult · #4 Main HL".
export const portTitle = (show: Show, t: PatchTarget) => `${gearLabel(t.gear)} · ${t.gear.panel ? panelPlace(show, t.gear, t.port) : t.port}`

// A unit's ports to patch on: its model's, or just the ones typed on cables if it lists none.
export function patchPorts(show: Show, report: PatchReport, g: Gear): string[] {
  const listed = gearPorts(show, g)
  if (listed.length) return listed
  const typed = (report.byGear.get(g.id) ?? []).flatMap((p) => p.port ?? [])
  return typed.filter((p, i) => typed.findIndex((x) => portKey(x) === portKey(p)) === i)
}

// What's plugged into a port, one per plug.
export const pointsOn = (report: PatchReport, t: PatchTarget): PatchPoint[] =>
  (report.byGear.get(t.gear.id) ?? []).filter(
    (p, i, all) => p.port != null && portKey(p.port) === portKey(t.port) && all.findIndex((x) => x.slot === p.slot) === i,
  )

// What's in the way of patching there. A steck quarter holds several, so nothing is.
export const inTheWay = (report: PatchReport, t: PatchTarget) => (isSteck(t.gear) ? [] : pointsOn(report, t))

const pointEnd = (p: PatchPoint): End => (p.field === 'from' || p.field === 'steckA' || p.field.startsWith('patchA') ? 'A' : 'B')
const pointConnector = (p: PatchPoint) => Number(p.field.split('-')[1] ?? 0)

// Every port in the rack, top to bottom.
export function rackPorts(show: Show, report: PatchReport, rack: Rack): PatchTarget[] {
  return inRackOrder(show, rack.id).flatMap((gear) => (gear.name.trim() ? patchPorts(show, report, gear).map((port) => ({ gear, port })) : []))
}

// The ports some typing could mean, best first: the one it names outright ("amp 1 a" is
// Amp 1 · In A, as it would be in From or To), then ones whose words start with what's typed,
// in rack order with free ones first.
export function findPorts(show: Show, report: PatchReport, rack: Rack, query: string): PatchTarget[] {
  const all = rackPorts(show, report, rack)
  const words = plain(query).split(/[\s·•\-–—:/,]+/).filter(Boolean)
  if (!words.length) return all
  const hit = gearMatcher([...new Set(all.map((t) => t.gear))])(query)
  const named = hit?.rest ? findPort(patchPorts(show, report, hit.gear), hit.rest).port : null
  const squashed = words.join('')
  const scored = all.flatMap((t, i) => {
    if (hit && named && t.gear.id === hit.gear.id && t.port === named) return [{ t, i, score: 0 }]
    const own = plain(portTitle(show, t)).split(/[\s·#-]+/).filter(Boolean)
    const about = plain(makeAndModel(t.gear)).split(/\s+/)
    const starts = (list: string[], w: string) => list.some((x) => x.startsWith(w))
    const score = words.every((w) => starts(own, w)) ? 2 : own.join('').includes(squashed) ? 3 : words.every((w) => starts(own, w) || starts(about, w)) ? 4 : 0
    if (!score) return []
    return [{ t, i, score: score + (inTheWay(report, t).length ? 0.5 : 0) }]
  })
  return scored.sort((a, b) => a.score - b.score || a.i - b.i).map((s) => s.t)
}

// --- Several in a row --------------------------------------------------------------

// The ports from this one on: the ones after it that go by the same words (Omni Out 1, 2, 3),
// then the same ones on the next units of its model (Amp 1 In A–D, Amp 2 In A–D). A steck
// quarter comes up as many times as it has room for.
export function portRun(show: Show, report: PatchReport, rack: Rack, start: PatchTarget): PatchTarget[] {
  const inRack = inRackOrder(show, rack.id)
  const steck = isSteck(start.gear)
  const lead = portKey(leadingWords(start.port))
  const key = modelKey(start.gear.manufacturer, start.gear.model)
  const alike = start.gear.panel
    ? []
    : inRack
        .filter((g) => (steck ? isSteck(g) : !isSteck(g) && !g.panel && key && modelKey(g.manufacturer, g.model) === key))
        .filter((g) => compareText(g.name, start.gear.name) > 0)
        .sort((a, b) => compareText(a.name, b.name))
  return [start.gear, ...alike].flatMap((gear) => {
    const ports = patchPorts(show, report, gear)
    const from = gear.id === start.gear.id ? Math.max(0, ports.findIndex((p) => portKey(p) === portKey(start.port))) : 0
    return ports.slice(from).flatMap((port, i) => {
      if (!steck) return portKey(leadingWords(port)) === lead ? [{ gear, port }] : []
      const inside = pointsOn(report, { gear, port }).filter((p) => steckFaces(show, p).includes('inside')).length
      const room = quarterRoom(gear.steck!.ru) - genericIn(gear.steck!, port).size - inside
      return Array(Math.max(i === 0 && gear.id === start.gear.id ? 1 : 0, room)).fill({ gear, port })
    })
  })
}

// "Amp 1 · In A–D, Amp 2 · In A–D"
export function runText(show: Show, run: PatchTarget[]): string {
  const byGear = new Map<string, PatchTarget[]>()
  for (const t of run) byGear.set(t.gear.id, [...(byGear.get(t.gear.id) ?? []), t])
  return [...byGear.values()]
    .map((list) => {
      const [first, last] = [list[0], list[list.length - 1]]
      return first.port === last.port ? portTitle(show, first) : `${gearLabel(first.gear)} · ${first.port}–${last.port.slice(leadingWords(last.port).length).trim()}`
    })
    .join(', ')
}

// --- What to patch it with -----------------------------------------------------------

// Which connector of a cable's end, and what it would be plugged into.
interface Plug {
  end: End
  connector: number
  target: PatchTarget
}

export interface Choice {
  cable: Cable
  // It's on one of the ports already, with the other end free; not plugged in at all; or
  // patched somewhere it would come out of.
  kind: 'half' | 'spare' | 'patched'
  plugs: Plug[]
  // What to say about it: which channels, and where it is now.
  detail: string
}

const ENDS: End[] = ['A', 'B']
const otherEnd = (end: End): End => (end === 'A' ? 'B' : 'A')

// What one connector of a cable's end is plugged into, as its cable says it.
function plugText(show: Show, cable: Cable, end: End, connector: number): string {
  const count = connectorsAt(show, cable, end).length
  const steck = end === 'A' ? cable.steckA : cable.steckB
  if (steck) return (end === 'A' ? cable.steckAAt : cable.steckBAt).trim() || 'a steck'
  const cell = (cable.tails[connector]?.[end === 'A' ? 'patchA' : 'patchB'] ?? '').trim()
  return cell || (count === 1 ? (end === 'A' ? cable.from : cable.to).trim() : '')
}

// This rack's interconnects for a line between two ports (or runs of them): ones already on
// either port first, then spares, then ones patched elsewhere. A multi-channel one uses its
// next free channels, and for a run it needs that many in a row.
export function choicesFor(show: Show, report: PatchReport, rack: Rack, from: PatchTarget[], to: PatchTarget[]): Choice[] {
  const n = from.length
  const plugged = (c: Cable, end: End, i: number, t: PatchTarget) => pointsOn(report, t).some((p) => p.slot === `${c.id}|${end}${i}` || (p.cable.id === c.id && p.field === `steck${end}`))
  const order = { half: 0, spare: 1, patched: 2 }
  const choices = rackCables(show, rack.id).flatMap((cable): Choice[] => {
    if ([...from, ...to].some((t) => t.gear.panel?.cableId === cable.id)) return []
    const count = { A: connectorsAt(show, cable, 'A').length, B: connectorsAt(show, cable, 'B').length }
    const text = (end: End, i: number) => plugText(show, cable, end, i)
    const fan = count.A > 1 || count.B > 1
    const label = (end: End, i: number) => (count[end] > 1 ? `End ${end} #${i + 1}` : `End ${end}`)
    if (n === 1) {
      for (const [mine, theirs] of [[from[0], to[0]], [to[0], from[0]]]) {
        for (const end of ENDS) {
          const i = Array.from({ length: count[end] }, (_, k) => k).find((k) => plugged(cable, end, k, mine))
          if (i === undefined) continue
          const there = otherEnd(end)
          const free = Array.from({ length: count[there] }, (_, k) => k).filter((k) => !text(there, k))
          const j = free.includes(i) ? i : free[0]
          if (j === undefined && count[there] > 1) return []
          const was = text(there, j ?? 0)
          if (j === undefined && plugged(cable, there, 0, theirs)) return []
          return [
            {
              cable,
              kind: j === undefined ? 'patched' : 'half',
              plugs: [{ end: there, connector: j ?? 0, target: theirs }],
              detail: j === undefined ? `${label(there, 0)} moves off ${was}` : `On ${portTitle(show, mine)} already. ${label(there, j)} is free`,
            },
          ]
        }
      }
    }
    // Channels free at both ends, side by side.
    const rows = fan ? (count.A > 1 && count.B > 1 ? Math.min(count.A, count.B) : 1) : 1
    const row = Array.from({ length: Math.max(0, rows - n + 1) }, (_, i) => i).find((i) =>
      Array.from({ length: n }, (_, k) => i + k).every((k) => !text('A', k) && !text('B', k)),
    )
    if (row !== undefined) {
      const which = rows > 1 ? (n > 1 ? `Channels ${row + 1}–${row + n}` : `Channel ${row + 1}`) : ''
      const plugs = from.flatMap((t, k): Plug[] => [
        { end: 'A', connector: row + k, target: t },
        { end: 'B', connector: row + k, target: to[k] },
      ])
      return [{ cable, kind: 'spare', plugs, detail: which ? `${which} free` : 'Not plugged in' }]
    }
    if (fan || n > 1) return []
    const now = [text('A', 0), text('B', 0)]
    return [
      {
        cable,
        kind: 'patched',
        plugs: [
          { end: 'A', connector: 0, target: from[0] },
          { end: 'B', connector: 0, target: to[0] },
        ],
        detail: now[0] && now[1] ? `${now[0]} → ${now[1]}` : now[0] ? `From ${now[0]}` : `To ${now[1]}`,
      },
    ]
  })
  return choices.sort((a, b) => order[a.kind] - order[b.kind] || compareText(a.cable.name, b.cable.name))
}

// Moving what's on one port over to the other.
export interface Move {
  point: PatchPoint
  to: PatchTarget
  // Where its other end is.
  far: string
}

export function movesFor(show: Show, report: PatchReport, from: PatchTarget, to: PatchTarget): Move[] {
  if (from.gear.panel?.cableId === to.gear.panel?.cableId && from.gear.panel) return []
  return pointsOn(report, from).flatMap((point) => {
    const onRail = point.field.startsWith('steck')
    // A cable from outside stays on the rails.
    if (onRail && point.cable.deployment !== 'interconnect' && !isSteck(to.gear)) return []
    if (to.gear.panel?.cableId === point.cable.id) return []
    const far = plugText(show, point.cable, otherEnd(pointEnd(point)), pointConnector(point))
    // It's the line that's there already.
    if (pointsOn(report, to).some((p) => p.cable.id === point.cable.id)) return []
    return [{ point, to, far }]
  })
}

export function movePoint(show: Show, point: PatchPoint, to: PatchTarget): Show {
  return plugInto(show, point.cable.id, pointEnd(point), to, pointConnector(point))
}

// Takes what's on some ports off them.
export const clearPorts = (show: Show, report: PatchReport, targets: PatchTarget[], keep?: Cable) =>
  unplug(show, targets.flatMap((t) => inTheWay(report, t)).filter((p) => p.cable.id !== keep?.id))

export const unplug = (show: Show, points: (PatchPoint | undefined)[]) => points.reduce<Show>((s, p) => (p ? unplugPoint(s, p) : s), show)

export function patchWith(show: Show, choice: Choice): Show {
  return choice.plugs.reduce((s, p) => plugInto(s, choice.cable.id, p.end, p.target, p.connector), choice.kind === 'half' ? show : dropRoutes(show, choice.cable.id))
}

// --- A new interconnect --------------------------------------------------------------

// A cable from outside that's on a steck quarter, for a new interconnect to carry on from.
export interface Meet {
  cable: Cable
  end: End
}

// The ones on a quarter with nothing meeting them inside yet.
export function meetsAt(show: Show, report: PatchReport, t: PatchTarget): Meet[] {
  if (!isSteck(t.gear)) return []
  return pointsOn(report, t)
    .filter((p) => p.field.startsWith('steck') && p.cable.deployment !== 'interconnect')
    .map((p) => ({ cable: p.cable, end: pointEnd(p) }))
    .filter((m) => !steckMount(show, m.cable, m.end).tail && !steckPartner(show, m.cable, m.end))
}

// Which way round a line goes: signal runs End A to End B, so on from a cable that ends at
// the steck, or into one that starts there; else from an output, or to an input.
export function backwards(show: Show, report: PatchReport, from: PatchTarget, to: PatchTarget): boolean {
  const [m, o] = [meetsAt(show, report, from)[0], meetsAt(show, report, to)[0]]
  if (m || o) return m ? m.end === 'A' : o.end === 'B'
  const [a, b] = [portWay(from.port), portWay(to.port)]
  return (a === 'in' && b !== 'in') || (b === 'out' && a !== 'out')
}

// A new line, and what the ports already say about it: the cable it meets at a steck, or the
// channel of the trunk behind a panel's connector.
export interface Line {
  from: PatchTarget
  to: PatchTarget
  name: string
  color: string | null
  meets: Meet | null
}

export function newLines(show: Show, report: PatchReport, from: PatchTarget[], to: PatchTarget[]): Line[] {
  const met = new Set<string>()
  const meetAt = (t: PatchTarget, end: End) => {
    const m = meetsAt(show, report, t).find((x) => x.end === end && !met.has(x.cable.id))
    if (m) met.add(m.cable.id)
    return m
  }
  const behind = (t: PatchTarget) => {
    const trunk = t.gear.panel && show.cables.find((c) => c.id === t.gear.panel!.cableId)
    return trunk ? { name: trunk.tails[Number(t.port) - 1]?.name.trim() ?? '', color: trunk.color } : undefined
  }
  return from.map((f, i) => {
    const meets = meetAt(f, 'B') ?? meetAt(to[i], 'A') ?? null
    const said = meets?.cable ?? behind(f) ?? behind(to[i])
    return { from: f, to: to[i], name: said?.name ?? '', color: said?.color ?? null, meets }
  })
}

// The type for a line between two ports: what's already patched to ports like them (the same
// words on the same model), or else what the port's name says it takes.
export function likelyCable(show: Show, report: PatchReport, from: PatchTarget, to: PatchTarget): { typeId: string; length: number | null } | null {
  const like = (t: PatchTarget) => {
    const key = modelKey(t.gear.manufacturer, t.gear.model)
    const lead = portKey(leadingWords(t.port))
    const units = show.gear.filter((g) => g.id === t.gear.id || (key && modelKey(g.manufacturer, g.model) === key))
    return new Set(
      units
        .flatMap((g) => report.byGear.get(g.id) ?? [])
        .filter((p) => p.port && portKey(leadingWords(p.port)) === lead && (lead || t.gear.id === p.gear.id) && p.cable.deployment === 'interconnect')
        .map((p) => p.cable),
    )
  }
  const [a, b] = [like(from), like(to)]
  const twin = [...a].findLast((c) => b.has(c)) ?? [...a, ...b].at(-1)
  if (twin && typeById(show, twin.typeId)) return { typeId: twin.typeId, length: twin.segments[0]?.length ?? null }
  const onPanel = ({ gear: { panel }, port }: PatchTarget) => {
    const cable = panel && show.cables.find((c) => c.id === panel.cableId)
    return cable ? connectorsAt(show, cable, panel.end)[Number(port) - 1]?.connector : ''
  }
  const words = `${from.port} ${to.port} ${onPanel(from)} ${onPanel(to)}`
  const kind = KINDS.find(([port]) => port.test(words))
  const type = kind && show.cableTypes.find((t) => t.part !== 'Tail' && t.part !== 'Adapter' && kind[1].test(`${t.name} ${t.endA}`))
  return type ? { typeId: type.id, length: null } : null
}

const KINDS: [RegExp, RegExp][] = [
  [/\b(net|lan|dante|avb|milan|ethercon|rj45|primary|secondary|pri|sec)\b/i, /ethercon|rj45|cat ?[56]/i],
  [/\bmadi\b/i, /madi/i],
  [/\b(word|wclk|wc)\b/i, /word clock/i],
  [/\bnl8\b/i, /^nl8/i],
  [/\b(nl4|speakon)\b/i, /^nl4/i],
  [/\b(sfp|fiber|fibre)\b/i, /lc duplex/i],
  [/\b(aes)\b/i, /aes/i],
  [/xlr3/i, /^xlr3 /i],
]

// What the next one's called: typed names count up ("AES 1" → AES 2), and one without a
// number gets one when there are several.
export const namesFor = (name: string, count: number) =>
  count === 1 || !name.trim() ? Array<string>(count).fill(name.trim()) : textSeries(/\d\s*$/.test(name) ? name.trim() : `${name.trim()} 1`, count)

// New interconnects in the rack, one for each line. One that meets a cable from outside is
// linked to it, so they share a color (and a name, if the show's linked cables do).
export function patchNew(show: Show, rack: Rack, lines: Line[], what: { typeId: string; length: number | null }, ids: string[]): Show {
  const made = lines.map((line, i) =>
    newCable(show, {
      id: ids[i],
      name: line.name,
      typeId: what.typeId,
      deployment: 'interconnect',
      rackId: rack.id,
      color: line.color,
      segments: [{ id: newId(), length: what.length, extension: false }],
    }),
  )
  return lines.reduce<Show>(
    (s, line, i) => {
      const id = ids[i]
      // Linked first, so the rail finds its partner is there already.
      const linked = line.meets ? linkBeside(s, id, line.meets.cable.id, line.meets.end === 'A' ? 'before' : 'after') : s
      const plugged = plugInto(plugInto(linked, id, 'A', line.from), id, 'B', line.to)
      return line.meets && line.meets.cable.color !== line.color ? setCableColor(plugged, id, line.color) : plugged
    },
    { ...show, cables: [...show.cables, ...made] },
  )
}

// A name that isn't used yet, counting on from the last one ("AES 3" after AES 2, or AES 2
// again if that was undone).
export function nextName(show: Show, last: string): string {
  if (!/\d\s*$/.test(last)) return ''
  return textSeries(last, 500).find((n) => !show.cables.some((c) => sameText(c.name, n))) ?? ''
}

// The interconnects in a rack with an end not plugged in.
export function looseEnds(show: Show, rack: Rack): { cable: Cable; text: string }[] {
  return rackCables(show, rack.id).flatMap((cable) => {
    const open = ENDS.filter((end) => connectorsAt(show, cable, end).every((_, i) => !plugText(show, cable, end, i)))
    if (!open.length) return []
    return [{ cable, text: open.length === 2 ? 'Neither end' : `End ${open[0]} free` }]
  })
}

