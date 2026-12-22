import { patchReport, steckFaces, type PatchPoint } from './gear'
import { panelPlace } from './panels'
import { leadingWords, portKey } from './ports'
import { INCHES_PER_U, placedIn, rackProblems, topOf } from './racking'
import { steckMount } from './show'
import { connectorInfo, genericIn, STECK_QUARTERS } from './stecks'
import { makeAndModel } from './text'
import type { Gear, Rack, RackSide, Show } from './types'

// A rack drawing laid out in real inches (1U = 1.75 in, 19 in wide), so the same layout
// draws on screen, prints, and exports to SVG and DXF at true scale.

export interface DrawBox {
  x: number
  y: number
  w: number
  h: number
  // A unit seen from its mounted side, the back of a front-mounted unit seen from the rear,
  // or one slot of a steck rail.
  kind: 'unit' | 'back' | 'slot'
  gearId: string
  problem: string | null
  // Set on a unit seen from the rails it's mounted on (and its steck slots), so the
  // screen can drag it: where it sits now and how big it is.
  drag?: DragInfo
}

export interface DragInfo {
  side: RackSide
  bottom: number
  heightU: number
  half: boolean
}

// Where each view's rack sits in the drawing, for turning a pointer into a rack unit.
export interface DrawView {
  side: RackSide
  x: number
  top: number
  rows: number
}

export interface DrawText {
  x: number
  y: number
  size: number
  text: string
  anchor: 'start' | 'middle' | 'end'
  bold?: boolean
  muted?: boolean
  problem?: boolean
}

export interface DrawLine {
  x1: number
  y1: number
  x2: number
  y2: number
  // Rack frame, rack-unit rules, the over-the-top line; in flow diagrams, a cable (wire)
  // and a bundle line (bus).
  kind: 'frame' | 'rule' | 'limit' | 'wire' | 'bus'
  // A wire's cable color.
  color?: string | null
}

// A port to patch from, drawn when a drawing shows them: a dot, and which way a line leaves it.
export interface DrawPort {
  gearId: string
  port: string
  x: number
  y: number
  r: number
  dir: 'left' | 'right' | 'down'
  // Its name is written beside it, so it needn't be shown again on hovering.
  named: boolean
}

export interface Drawing {
  width: number
  height: number
  views: DrawView[]
  ports?: DrawPort[]
  boxes: DrawBox[]
  texts: DrawText[]
  lines: DrawLine[]
  // Where patch lines' routes are measured from (see routes.ts).
  origin?: { x: number; y: number }
}

const U = INCHES_PER_U
export const RACK_WIDTH_IN = 19
const BAY = RACK_WIDTH_IN
const LABEL = 1.6
const GAP = 4
const MARGIN = 1
// Room down either side of the rack to run patch lines in.
const SIDE = 3
const HEAD = 1.8
const TITLE_LINE = 1.3

// Rough width of text in inches at a font size, for trimming labels to fit a box.
const textWidth = (text: string, size: number) => text.length * size * 0.56

// Splits a label at the space or slash nearest its middle; one line if there's neither.
function wrapTwo(text: string): string[] {
  let best = -1
  for (let i = 1; i < text.length - 1; i++) {
    if ((text[i] === ' ' || text[i] === '/') && (best < 0 || Math.abs(i - text.length / 2) < Math.abs(best - text.length / 2))) best = i
  }
  if (best < 0) return [text]
  const cut = text[best] === '/' ? best + 1 : best
  return [text.slice(0, cut).trim(), text.slice(cut).trim()]
}

function fit(text: string, width: number, size: number): string {
  if (textWidth(text, size) <= width) return text
  let t = text
  while (t.length > 1 && textWidth(`${t}…`, size) > width) t = t.slice(0, -1)
  return t.length > 1 ? `${t.trimEnd()}…` : ''
}

const PORT_TEXT = 0.36
const PORT_ROW = 0.87

interface PortSpots {
  dots: Pick<DrawPort, 'x' | 'y' | 'r' | 'named'>[]
  texts: { x: number; y: number; text: string; anchor: DrawText['anchor'] }[]
}

// Ports that go by the same words, next to each other: In A–D, Out A–D, Net 1–2.
function portGroups(ports: string[]): { from: number; count: number; text: string }[] {
  const groups: { from: number; count: number; text: string }[] = []
  ports.forEach((port, i) => {
    const last = groups[groups.length - 1]
    if (last && portKey(leadingWords(ports[last.from])) === portKey(leadingWords(port))) last.count++
    else groups.push({ from: i, count: 1, text: '' })
  })
  for (const g of groups) {
    const end = ports[g.from + g.count - 1]
    g.text = g.count > 1 ? `${ports[g.from]}–${end.slice(leadingWords(end).length).trim()}` : ports[g.from]
  }
  return groups
}

// Where a unit's ports go in the room under its name. Their names are over them, as lines hang
// down from them. Named, if that fits: a row for each
// group of them, or else one after another. If not, as dots with each group named over it;
// and past that, just as many rows of dots as makes them biggest.
function portSpots(ports: string[], names: string[], area: { x: number; y: number; w: number; h: number }): PortSpots {
  const groups = portGroups(ports)
  const cell = Math.min(2.4, Math.max(0.95, ...names.map((t) => textWidth(t, PORT_TEXT) + 0.4)))
  const perRow = Math.floor(area.w / cell)
  const mostRows = Math.floor(area.h / PORT_ROW + 0.01)
  const named = (rowOf: (i: number) => [row: number, col: number]): PortSpots => {
    const dots = names.map((_, i) => {
      const [row, col] = rowOf(i)
      return { x: area.x + (col + 0.5) * cell, y: area.y + row * PORT_ROW + 0.6, r: 0.2, named: true }
    })
    return { dots, texts: dots.map((d, i) => ({ x: d.x, y: d.y - 0.3, text: fit(names[i], cell - 0.1, PORT_TEXT), anchor: 'middle' })) }
  }
  if (groups.length <= mostRows && groups.every((g) => g.count <= perRow)) {
    return named((i) => {
      const row = groups.findLastIndex((g) => g.from <= i)
      return [row, i - groups[row].from]
    })
  }
  if (perRow > 0 && Math.ceil(ports.length / perRow) <= mostRows) return named((i) => [Math.floor(i / perRow), i % perRow])

  for (let pitch = 0.9; pitch >= 0.36; pitch -= 0.03) {
    const spots: PortSpots = { dots: [], texts: [] }
    let [row, x] = [0, 0]
    for (const g of groups) {
      const w = Math.max(g.count * pitch, textWidth(g.text, PORT_TEXT)) + 0.45
      if (x > 0 && x + w - 0.45 > area.w) [row, x] = [row + 1, 0]
      spots.texts.push({ x: area.x + x + pitch * 0.2, y: area.y + row * PORT_ROW + 0.3, text: g.text, anchor: 'start' })
      for (let i = 0; i < g.count; i++) {
        spots.dots.push({ x: area.x + x + (i + 0.5) * pitch, y: area.y + row * PORT_ROW + 0.6, r: Math.min(0.2, pitch * 0.34), named: false })
      }
      x += w
    }
    if (row < mostRows && groups.every((g) => g.count * pitch <= area.w)) return spots
  }

  const pitchOf = (r: number) => Math.min(area.w / Math.ceil(ports.length / r), area.h / r, 0.9)
  let rows = 1
  for (let r = 2; r <= Math.max(1, Math.floor(area.h / 0.2)); r++) if (pitchOf(r) > pitchOf(rows)) rows = r
  const pitch = pitchOf(rows)
  const across = Math.ceil(ports.length / rows)
  return {
    texts: [],
    dots: ports.map((_, i) => ({
      x: area.x + ((i % across) + 0.5) * pitch,
      y: area.y + (Math.floor(i / across) + 0.5) * pitch,
      r: Math.min(0.2, pitch * 0.34),
      named: false,
    })),
  }
}

// Front and rear views side by side (or just the views asked for), U1 at the bottom.
// From the rear, front-mounted gear shows as its back and half-width gear swaps sides.
// Given what ports each unit has, it draws them too, for patching on screen: once each, on
// the rails the unit's mounted on (so the rear only shows if something's there).
export function rackDrawing(
  show: Show,
  rack: Rack,
  opts: { views?: RackSide[]; title?: string[]; portsOf?: (g: Gear) => string[] } = {},
): Drawing {
  const title = opts.title ?? []
  const placed = placedIn(show, rack.id)
  const { portsOf } = opts
  const views = opts.views ?? (portsOf && !placed.some((p) => p.side === 'rear') ? ['front'] : ['front', 'rear'])
  const ports: DrawPort[] = []
  const problems = rackProblems(show, rack)
  // What's patched to each steck's slots, by steck.
  const patches = placed.some((p) => p.gear.steck) ? patchReport(show) : null
  const steckIn = (gearId: string) => patches?.byGear.get(gearId) ?? []
  const rows = Math.max(rack.size ?? 0, ...placed.map(topOf), 1)
  const top = MARGIN + title.length * TITLE_LINE + HEAD
  const bayH = rows * U
  const viewW = LABEL + BAY
  const side = portsOf ? SIDE : 0
  const boxes: DrawBox[] = []
  const texts: DrawText[] = []
  const lines: DrawLine[] = []

  title.forEach((line, i) => {
    const size = i === 0 ? 1.0 : 0.7
    texts.push({ x: MARGIN, y: MARGIN + i * TITLE_LINE + size, size, text: line, anchor: 'start', bold: i === 0, muted: i > 0 })
  })

  const drawViews: DrawView[] = []
  views.forEach((view, vi) => {
    const x0 = MARGIN + side + vi * (viewW + GAP) + LABEL
    drawViews.push({ side: view, x: x0, top, rows })
    texts.push({ x: x0 + BAY / 2, y: top - 0.6, size: 0.9, text: view === 'front' ? 'FRONT' : 'REAR', anchor: 'middle', bold: true })

    for (let k = 1; k <= rows; k++) {
      const yTop = top + (rows - k) * U
      if (k < rows) lines.push({ x1: x0, y1: yTop + U, x2: x0 + BAY, y2: yTop + U, kind: 'rule' })
      texts.push({
        x: x0 - 0.35,
        y: yTop + U / 2 + 0.25,
        size: 0.7,
        text: String(k),
        anchor: 'end',
        muted: true,
        problem: !!rack.size && k > rack.size,
      })
    }
    lines.push(
      { x1: x0, y1: top, x2: x0 + BAY, y2: top, kind: 'frame' },
      { x1: x0, y1: top + bayH, x2: x0 + BAY, y2: top + bayH, kind: 'frame' },
      { x1: x0, y1: top, x2: x0, y2: top + bayH, kind: 'frame' },
      { x1: x0 + BAY, y1: top, x2: x0 + BAY, y2: top + bayH, kind: 'frame' },
    )
    if (rack.size && rows > rack.size) {
      const y = top + (rows - rack.size) * U
      lines.push({ x1: x0 - LABEL + 0.2, y1: y, x2: x0 + BAY, y2: y, kind: 'limit' })
    }

    // Rear-mounted gear draws over the backs of front-mounted gear it shares rows with.
    const shown = placed
      .filter((p) => view === 'rear' || p.side === 'front')
      .sort((a, b) => (a.side === view ? 1 : 0) - (b.side === view ? 1 : 0))
    // Where gear mounted on this view's rails sits, so backs it covers go unlabeled.
    const mounted = shown.filter((p) => p.side === view)
    const covered = (p: (typeof placed)[number]) =>
      mounted.some(
        (m) =>
          m.bottom < p.bottom + p.height &&
          p.bottom < m.bottom + m.height &&
          (m.slot == null || p.slot == null || m.slot === p.slot),
      )
    for (const p of shown) {
      const kind = p.side === view ? 'unit' : 'back'
      const slot = view === 'rear' && p.slot ? (p.slot === 'left' ? 'right' : 'left') : p.slot
      const x = x0 + (slot === 'right' ? BAY / 2 : 0)
      const w = slot ? BAY / 2 : BAY
      const y = top + (rows - topOf(p)) * U
      const h = p.height * U
      const drag = kind === 'unit' ? { side: p.side, bottom: p.bottom, heightU: p.height, half: !!p.slot } : undefined
      boxes.push({ x: x + 0.05, y: y + 0.04, w: w - 0.1, h: h - 0.08, kind, gearId: p.gear.id, problem: problems.get(p.gear.id) ?? null, drag })
      if (kind === 'back' && covered(p)) continue

      if (kind === 'unit' && p.gear.steck) {
        drawSteck(boxes, texts, { x, y, w, h }, p.gear, steckIn(p.gear.id), show, drag)
        if (portsOf) ports.push(...steckDots({ x, y, w, h }, p.gear))
        continue
      }

      if (kind === 'unit' && portsOf) {
        drawPorts(texts, ports, { x, y, w, h }, p.gear, portsOf(p.gear), show, `${p.height}U`)
        continue
      }

      const g = p.gear
      const named = !!g.name.trim()
      const name = named ? g.name.trim() : g.model.trim() || g.manufacturer.trim() || 'Unnamed'
      const model = named ? makeAndModel(g) : g.manufacturer.trim()
      const size = Math.min(0.8, h * 0.4)
      const pad = 0.4
      const ruText = g.qty > 1 ? `${g.qty}×${p.height / g.qty}U` : `${p.height}U`
      const ruSize = size * 0.85
      const room = w - pad * 2 - textWidth(ruText, ruSize) - 0.3
      const problem = !!problems.get(g.id)
      const muted = kind === 'back'
      texts.push({ x: x + w - pad, y: y + h / 2 + ruSize * 0.35, size: ruSize, text: ruText, anchor: 'end', muted: true, problem })
      if (model && h >= 2 * U) {
        texts.push({ x: x + pad, y: y + h / 2 - size * 0.2, size, text: fit(name, room, size), anchor: 'start', bold: !muted, muted, problem })
        texts.push({ x: x + pad, y: y + h / 2 + size * 1.0, size: size * 0.8, text: fit(model, room, size * 0.8), anchor: 'start', muted: true })
      } else {
        const both = model ? `${name} · ${model}` : name
        const text = textWidth(both, size) <= room ? both : fit(name, room, size)
        texts.push({ x: x + pad, y: y + h / 2 + size * 0.35, size, text, anchor: 'start', bold: !muted, muted, problem })
      }
    }
  })

  return {
    width: MARGIN * 2 + side * 2 + views.length * viewW + (views.length - 1) * GAP,
    origin: { x: MARGIN + side + LABEL, y: top + bayH },
    height: top + bayH + MARGIN,
    views: drawViews,
    ...(portsOf ? { ports } : {}),
    boxes,
    texts,
    lines,
  }
}

// A unit with its ports to patch: its name along the top, and a dot for each port under it.
function drawPorts(
  texts: DrawText[],
  ports: DrawPort[],
  area: { x: number; y: number; w: number; h: number },
  g: Gear,
  list: string[],
  show: Show,
  ru: string,
) {
  const size = 0.5
  const pad = 0.4
  const named = !!g.name.trim()
  const about = !named ? 'name it to patch it' : list.length ? makeAndModel(g) : `${makeAndModel(g)} · no ports listed`.replace(/^ · /, '')
  const name = fit(named ? g.name.trim() : makeAndModel(g) || 'Unnamed', area.w * 0.55, size)
  const y = area.y + 0.62
  texts.push({ x: area.x + pad, y, size, text: name, anchor: 'start', bold: true })
  const at = textWidth(name, size) * 1.08 + 0.4
  const room = area.w - pad * 2 - at - 1.2
  if (room > 1) texts.push({ x: area.x + pad + at, y, size: size * 0.8, text: fit(about, room, size * 0.8), anchor: 'start', muted: true })
  texts.push({ x: area.x + area.w - pad, y, size: size * 0.8, text: ru, anchor: 'end', muted: true })
  if (!named) return
  const labels = g.panel ? list.map((port) => panelPlace(show, g, port)) : list
  const spots = portSpots(list, labels, { x: area.x + pad, y: area.y + 0.76, w: area.w - pad * 2, h: area.h - 0.86 })
  ports.push(...spots.dots.map((spot, i) => ({ gearId: g.id, port: list[i], dir: 'down' as const, ...spot })))
  texts.push(...spots.texts.map((t) => ({ ...t, size: PORT_TEXT, muted: true })))
}

// A dot in the corner of each of a rail's quarters.
function steckDots(area: { x: number; y: number; w: number; h: number }, gear: Gear): DrawPort[] {
  const { left, cellW } = steckCells(area, gear)
  return STECK_QUARTERS.map((port, i) => ({ gearId: gear.id, port, x: left + (i + 1) * cellW - 0.42, y: area.y + 0.5, r: 0.2, dir: 'down', named: true }))
}

function steckCells(area: { x: number; w: number }, gear: Gear) {
  const nameW = gear.name.trim() ? Math.min(3, area.w * 0.16) : 0
  return { nameW, left: area.x + nameW + 0.2, cellW: (area.w - nameW - 0.4) / STECK_QUARTERS.length }
}

// A steck rail seen from its face: its four quarters, with the tail's cable name across a
// quarter a tail fills, or each connector's cable side by side (the cable outside the
// rail, else the interconnect inside), then any generic connectors by what they are. An
// empty quarter is left blank.
function drawSteck(
  boxes: DrawBox[],
  texts: DrawText[],
  area: { x: number; y: number; w: number; h: number },
  gear: Gear,
  points: PatchPoint[],
  show: Show,
  drag: DragInfo | undefined,
) {
  const railName = gear.name.trim()
  const { nameW, left, cellW } = steckCells(area, gear)
  if (railName) {
    const size = Math.min(0.55, area.h * 0.3)
    texts.push({ x: area.x + 0.3, y: area.y + area.h / 2 + size * 0.35, size, text: fit(railName, nameW - 0.4, size), anchor: 'start', bold: true })
  }
  const endOf = (pt: PatchPoint) => (pt.field === 'steckA' || pt.field === 'from' ? 'A' : 'B')
  STECK_QUARTERS.forEach((quarter, i) => {
    const cx = left + i * cellW
    const numSize = Math.min(0.4, area.h * 0.2)
    texts.push({ x: cx + 0.25, y: area.y + 0.25 + numSize, size: numSize, text: quarter, anchor: 'start', muted: true })
    const here = points.filter(
      (pt, k) => pt.port && portKey(pt.port) === portKey(quarter) && points.findIndex((x) => x.slot === pt.slot) === k,
    )
    const problem = here.find((pt) => pt.issue)?.issue ?? null
    const tail = here.find((pt) => pt.field.startsWith('steck') && steckMount(show, pt.cable, endOf(pt)).tail)
    const outside = here.filter((pt) => steckFaces(show, pt).includes('outside'))
    const inside = here.filter((pt) => steckFaces(show, pt).includes('inside'))
    const shown = tail ? [tail] : outside.length >= inside.length ? outside : inside
    const generic = genericIn(gear.steck!, quarter).list
    const cells: (PatchPoint | string)[] = [...shown, ...generic]
    if (!cells.length) {
      boxes.push({ x: cx + 0.08, y: area.y + 0.2, w: cellW - 0.16, h: area.h - 0.4, kind: 'slot', gearId: gear.id, problem, drag })
      return
    }
    const subW = cellW / cells.length
    cells.forEach((pt, k) => {
      const sx = cx + k * subW
      boxes.push({ x: sx + 0.08, y: area.y + 0.2, w: subW - 0.16, h: area.h - 0.4, kind: 'slot', gearId: gear.id, problem, drag })
      const size = Math.min(0.6, area.h * 0.28, subW * 0.17)
      const room = subW - 0.35
      const cy = area.y + area.h / 2
      // A generic connector, with no cable on it: just what it is.
      if (typeof pt === 'string') {
        const short = connectorInfo(pt).short
        texts.push({ x: sx + subW / 2, y: cy + size * 0.45, size: size * 0.8, text: fit(short, room, size * 0.8), anchor: 'middle', muted: true })
        return
      }
      const name = pt.cable.name.trim() || 'Unnamed'
      // A name too long for the cell wraps onto two lines ("CPU/Amp" over "1a.1").
      const lines = textWidth(name, size) > room ? wrapTwo(name) : [name]
      if (lines.length === 2) {
        const small = size * 0.85
        lines.forEach((line, li) =>
          texts.push({ x: sx + subW / 2, y: cy + (li - 0.5) * small * 1.05 + small * 0.2, size: small, text: fit(line, room, small), anchor: 'middle', bold: true, problem: !!problem }),
        )
      } else {
        texts.push({ x: sx + subW / 2, y: cy + size * 0.45, size, text: fit(name, room, size), anchor: 'middle', bold: true, problem: !!problem })
      }
      // What it is under the name, when there's room: the tail, or the connector.
      const mount = steckMount(show, pt.cable, endOf(pt))
      const detail = mount.tail?.name ?? connectorInfo(mount.connector).short
      if (detail && area.h >= (lines.length === 2 ? 3 : 1.5)) {
        const small = size * 0.7
        texts.push({ x: sx + subW / 2, y: area.y + area.h - 0.35, size: small, text: fit(detail, room, small), anchor: 'middle', muted: true })
      }
    })
  })
}

// Cable colors are soft for the screen; on paper they're darkened so a wire stays visible.
export function wireColor(color: string | null | undefined): string {
  const m = color?.match(/^#?([0-9a-f]{6})$/i)
  if (!m) return '#333333'
  const v = parseInt(m[1], 16)
  const dark = (c: number) => Math.round(c * 0.62)
    .toString(16)
    .padStart(2, '0')
  return `#${dark((v >> 16) & 255)}${dark((v >> 8) & 255)}${dark(v & 255)}`
}

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const n = (v: number) => Number(v.toFixed(3))

// A standalone SVG in black and white, sized in inches so it imports at true scale.
export function drawingToSvg(d: Drawing): string {
  const out = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${n(d.width)}in" height="${n(d.height)}in" viewBox="0 0 ${n(d.width)} ${n(d.height)}" font-family="Helvetica, Arial, sans-serif">`,
    `<rect x="0" y="0" width="${n(d.width)}" height="${n(d.height)}" fill="#fff"/>`,
  ]
  for (const l of d.lines) {
    const style =
      l.kind === 'frame'
        ? 'stroke="#000" stroke-width="0.08"'
        : l.kind === 'limit'
          ? 'stroke="#c00" stroke-width="0.1"'
          : l.kind === 'wire'
            ? `stroke="${xml(wireColor(l.color))}" stroke-width="0.07" stroke-linecap="round"`
            : l.kind === 'bus'
              ? 'stroke="#000" stroke-width="0.2"'
              : 'stroke="#bbb" stroke-width="0.03"'
    out.push(`<line x1="${n(l.x1)}" y1="${n(l.y1)}" x2="${n(l.x2)}" y2="${n(l.y2)}" ${style}/>`)
  }
  for (const b of d.boxes) {
    const stroke = b.problem ? '#c00' : b.kind === 'back' ? '#888' : b.kind === 'slot' ? '#555' : '#000'
    const dash = b.kind === 'back' ? ' stroke-dasharray="0.3 0.2"' : ''
    const fill = b.kind === 'back' ? '#f2f2f2' : b.kind === 'slot' ? '#fafafa' : '#fff'
    out.push(
      `<rect x="${n(b.x)}" y="${n(b.y)}" width="${n(b.w)}" height="${n(b.h)}" fill="${fill}" stroke="${stroke}" stroke-width="${b.kind === 'slot' ? 0.04 : 0.06}"${dash}/>`,
    )
  }
  for (const t of d.texts) {
    const fill = t.problem ? '#c00' : t.muted ? '#666' : '#000'
    out.push(
      `<text x="${n(t.x)}" y="${n(t.y)}" font-size="${n(t.size)}" text-anchor="${t.anchor}" fill="${fill}"${t.bold ? ' font-weight="bold"' : ''}>${xml(t.text)}</text>`,
    )
  }
  out.push('</svg>')
  return out.join('\n')
}

// DXF text is plain ASCII.
const ascii = (s: string) =>
  s
    .replace(/→/g, '->')
    .replace(/←/g, '<-')
    .replace(/[·•–—]/g, '-')
    .replace(/…/g, '...')
    .replace(/×/g, 'x')
    .replace(/[^\x20-\x7e]/g, '')

// An R12 DXF in inches (lines and text on layers), for Vectorworks or AutoCAD. DXF's Y
// axis points up, so the drawing is flipped to keep U1 at the bottom.
export function drawingToDxf(d: Drawing): string {
  const out: string[] = []
  const pair = (code: number, value: string | number) => out.push(String(code), typeof value === 'number' ? String(n(value)) : value)
  const line = (layer: string, x1: number, y1: number, x2: number, y2: number) => {
    pair(0, 'LINE')
    pair(8, layer)
    pair(10, x1)
    pair(20, d.height - y1)
    pair(30, 0)
    pair(11, x2)
    pair(21, d.height - y2)
    pair(31, 0)
  }
  pair(0, 'SECTION')
  pair(2, 'HEADER')
  pair(9, '$ACADVER')
  pair(1, 'AC1009')
  pair(0, 'ENDSEC')
  pair(0, 'SECTION')
  pair(2, 'ENTITIES')
  const layers: Record<DrawLine['kind'], string> = { frame: 'RACK', limit: 'OVER', rule: 'U-LINES', wire: 'CABLES', bus: 'BUNDLES' }
  for (const l of d.lines) line(layers[l.kind], l.x1, l.y1, l.x2, l.y2)
  for (const b of d.boxes) {
    const layer = b.kind === 'back' ? 'GEAR-BACKS' : b.kind === 'slot' ? 'STECK-SLOTS' : 'GEAR'
    line(layer, b.x, b.y, b.x + b.w, b.y)
    line(layer, b.x + b.w, b.y, b.x + b.w, b.y + b.h)
    line(layer, b.x + b.w, b.y + b.h, b.x, b.y + b.h)
    line(layer, b.x, b.y + b.h, b.x, b.y)
  }
  for (const t of d.texts) {
    const text = ascii(t.text)
    if (!text) continue
    pair(0, 'TEXT')
    pair(8, 'TEXT')
    pair(10, t.x)
    pair(20, d.height - t.y)
    pair(30, 0)
    pair(40, t.size * 0.7)
    pair(1, text)
    if (t.anchor !== 'start') {
      pair(72, t.anchor === 'middle' ? 1 : 2)
      pair(11, t.x)
      pair(21, d.height - t.y)
      pair(31, 0)
    }
  }
  pair(0, 'ENDSEC')
  pair(0, 'EOF')
  return out.join('\n') + '\n'
}
