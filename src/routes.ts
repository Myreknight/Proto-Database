import type { DrawPort, DrawView } from './drawing'
import type { LineRoute } from './types'

// The way a patch line takes, once it's been dragged. A route is where the line's upright
// runs are, with the level it crosses at between each: [x, y, x, y, x]. So [20] goes out to
// 20, up or down, and in. It says nothing of the ports, which the line always meets square,
// so it still fits when they move. A null at either end is a run straight off that port.

export type RouteEnd = Pick<DrawPort, 'x' | 'y' | 'dir'>

export interface RoutedLine {
  key: string
  a: RouteEnd
  b: RouteEnd
  route: LineRoute
}

// A line's runs and levels as drawn; there's always one more level than runs, as the first
// and last are the ports' own.
export interface Tracks {
  xs: number[]
  ys: number[]
  // How far it is from the line beside it, where it shares a run or level.
  apart?: number
}

export interface Point {
  x: number
  y: number
}

// A stretch of a line that can be dragged: a run (left and right) or a level (up and down).
export interface Stretch {
  axis: 'run' | 'level'
  i: number
  from: Point
  to: Point
}

const GRID = 0.25
const snap = (v: number) => Math.round(v / GRID) * GRID

// How far a line hangs under a port before it turns, and how far it comes out of a side one.
const HANG = 0.4
const STUB = 1
// Between lines in one run, and the most they spread to; those hanging under a row of ports
// have less room.
const LANE = 0.3
const SPREAD = 3
const HANG_SPREAD = 0.32
// Closer than this, two runs or levels are the same one.
const NEAR = 0.3

const hangs = (e: RouteEnd) => e.dir === 'down'
const levelAt = (e: RouteEnd) => (hangs(e) ? e.y + HANG : e.y)
const runAt = (e: RouteEnd) => (hangs(e) ? e.x : e.x + (e.dir === 'left' ? -STUB : STUB))

export function tracksOf({ a, b, route }: Omit<RoutedLine, 'key'>): Tracks {
  const runs = (route.length + 1) / 2
  return {
    xs: Array.from({ length: runs }, (_, i) => route[i * 2] ?? runAt(i ? b : a)),
    ys: [levelAt(a), ...Array.from({ length: runs - 1 }, (_, i) => route[i * 2 + 1] as number), levelAt(b)],
  }
}

// The stretches between the ports, in order; ones with no length are left out.
export function stretches({ a, b }: Pick<RoutedLine, 'a' | 'b'>, { xs, ys }: Tracks): Stretch[] {
  const all = ys.flatMap((y, i): Stretch[] => [
    { axis: 'level', i, from: { x: i ? xs[i - 1] : a.x, y }, to: { x: i < xs.length ? xs[i] : b.x, y } },
    ...(i < xs.length ? [{ axis: 'run' as const, i, from: { x: xs[i], y }, to: { x: xs[i], y: ys[i + 1] } }] : []),
  ])
  return all.filter((s) => Math.hypot(s.to.x - s.from.x, s.to.y - s.from.y) > 0.01)
}

// Every corner from port to port, with nothing in the middle of a straight stretch.
export function cornersOf(ends: Pick<RoutedLine, 'a' | 'b'>, tracks: Tracks): Point[] {
  const all = [ends.a, ...stretches(ends, tracks).flatMap((s) => [s.from, s.to]), ends.b].map(({ x, y }) => ({ x, y }))
  const out: Point[] = []
  for (const p of all) {
    const [before, last] = out.slice(-2).length === 2 ? out.slice(-2) : [null, out[out.length - 1]]
    if (last && Math.hypot(p.x - last.x, p.y - last.y) < 0.01) continue
    if (before && last && ((same(before.x, last.x) && same(last.x, p.x)) || (same(before.y, last.y) && same(last.y, p.y)))) out.pop()
    out.push(p)
  }
  return out
}

const same = (a: number, b: number) => Math.abs(a - b) < 0.01

// The corners as a line with its bends rounded off.
export function pathOf(points: Point[], radius = 0.45): string {
  const toward = (from: Point, to: Point, by: number): Point => {
    const far = Math.hypot(to.x - from.x, to.y - from.y) || 1
    return { x: from.x + ((to.x - from.x) * by) / far, y: from.y + ((to.y - from.y) * by) / far }
  }
  const at = (p: Point) => `${+p.x.toFixed(3)} ${+p.y.toFixed(3)}`
  return points
    .map((p, i) => {
      if (!i) return `M${at(p)}`
      const next = points[i + 1]
      if (!next) return `L${at(p)}`
      const r = Math.min(radius, Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y) / 2, Math.hypot(next.x - p.x, next.y - p.y) / 2)
      return `L${at(toward(p, points[i - 1], r))}Q${at(p)} ${at(toward(p, next, r))}`
    })
    .join('')
}

// The middle of the longest stretch, and which way it's going, for an arrow.
export function middleOf(points: Point[]): Point & { turn: number } {
  let best = { x: points[0].x, y: points[0].y, turn: 0 }
  let far = -1
  points.slice(1).forEach((p, i) => {
    const from = points[i]
    const long = Math.hypot(p.x - from.x, p.y - from.y)
    if (long <= far) return
    far = long
    best = { x: (from.x + p.x) / 2, y: (from.y + p.y) / 2, turn: (Math.atan2(p.y - from.y, p.x - from.x) * 180) / Math.PI }
  })
  return best
}

// --- Side by side ---

// One line's part in a run or level, the same whichever way round: where it is, how far along
// it goes, and which side each of its ends turns off to.
interface Part {
  line: RoutedLine
  list: number[]
  i: number
  ends: [{ along: number; side: number }, { along: number; side: number }]
  hanging: boolean
}

const span = (p: Part) => Math.abs(p.ends[0].along - p.ends[1].along)
const lo = (p: Part) => Math.min(p.ends[0].along, p.ends[1].along)
const hi = (p: Part) => Math.max(p.ends[0].along, p.ends[1].along)

// Which goes first, so lines nest instead of crossing: ones that turn back the way they came
// with the shortest inside, and ones that carry on through in step.
function inOrder(p: Part, q: Part): number {
  const kind = (x: Part) => (x.ends[0].side < 0 && x.ends[1].side < 0 ? -1 : x.ends[0].side > 0 && x.ends[1].side > 0 ? 1 : 0)
  const [k, l] = [kind(p), kind(q)]
  if (k !== l) return k - l
  const tie = p.line.a.x - q.line.a.x || p.line.a.y - q.line.a.y
  if (k) return (Math.abs(span(p) - span(q)) > 0.05 ? (span(q) - span(p)) * k : 0) || tie
  const [near, far] = p.ends[0].side < 0 ? p.ends : [p.ends[1], p.ends[0]]
  const [near2] = q.ends[0].side < 0 ? q.ends : [q.ends[1]]
  return (far.along > near.along ? near2.along - near.along : near.along - near2.along) || tie
}

// Lines that share a run or a level, set side by side.
export function layLines(lines: RoutedLine[]): Map<string, Tracks> {
  const drawn = new Map(lines.map((line) => [line.key, tracksOf(line)]))
  const parts = { runs: [] as Part[], levels: [] as Part[] }
  for (const line of lines) {
    const { a, b, route } = line
    const { xs, ys } = drawn.get(line.key)!
    xs.forEach((x, i) => {
      // A run straight off a port that hangs is under that port.
      if (route[i * 2] === null && hangs(i ? b : a)) return
      const [before, after] = [i ? xs[i - 1] : a.x, i < xs.length - 1 ? xs[i + 1] : b.x]
      parts.runs.push({ line, list: xs, i, hanging: false, ends: [{ along: ys[i], side: Math.sign(before - x) }, { along: ys[i + 1], side: Math.sign(after - x) }] })
    })
    ys.forEach((y, i) => {
      const end = i === 0 ? a : i === ys.length - 1 ? b : null
      // One into the side of a box has to meet its port.
      if (end && !hangs(end)) return
      const [before, after] = [i ? xs[i - 1] : a.x, i < xs.length ? xs[i] : b.x]
      if (Math.abs(before - after) < 0.01) return
      const [up, down] = [i ? ys[i - 1] : a.y, i < ys.length - 1 ? ys[i + 1] : b.y]
      parts.levels.push({ line, list: ys, i, hanging: !!end, ends: [{ along: before, side: Math.sign(up - y) }, { along: after, side: Math.sign(down - y) }] })
    })
  }
  const moves: [part: Part, by: number][] = []
  for (const all of [parts.runs, parts.levels]) {
    const left = new Set([...all].sort((p, q) => p.list[p.i] - q.list[q.i] || lo(p) - lo(q)))
    for (const first of left) {
      // Everything at the same place that runs alongside, however far that reaches.
      const beside = [first]
      left.delete(first)
      for (const p of beside) {
        for (const q of left) {
          if (Math.abs(q.list[q.i] - first.list[first.i]) > 0.12 || lo(q) > hi(p) + NEAR || hi(q) < lo(p) - NEAR) continue
          beside.push(q)
          left.delete(q)
        }
      }
      if (beside.length < 2) continue
      const pitch = Math.min(LANE, (beside.some((p) => p.hanging) ? HANG_SPREAD : SPREAD) / (beside.length - 1))
      beside.sort(inOrder).forEach((p, n) => moves.push([p, (n - (beside.length - 1) / 2) * pitch]))
      for (const p of beside) {
        const tracks = drawn.get(p.line.key)!
        tracks.apart = Math.min(tracks.apart ?? pitch, pitch)
      }
    }
  }
  for (const [p, by] of moves) p.list[p.i] += by
  return drawn
}

// --- Changing one ---

// Whether one run can join two ports: not if it'd have to come back through a box.
function oneRun(a: RouteEnd, b: RouteEnd, x: number): boolean {
  const clear = (e: RouteEnd) => hangs(e) || (e.dir === 'right' ? x > e.x : x < e.x)
  return clear(a) && clear(b)
}

// A line pulled from one place to another. One that hasn't a route yet gets a run where it's
// pulled to, or a level if it's mostly pulled up or down.
export function pull(line: Pick<RoutedLine, 'a' | 'b'> & { route?: LineRoute }, held: Pick<Stretch, 'axis' | 'i'> | null, from: Point, to: Point): LineRoute {
  const { a, b, route } = line
  if (!route || !held) {
    const x = snap(to.x)
    return Math.abs(to.x - from.x) >= Math.abs(to.y - from.y) && oneRun(a, b, x) ? [x] : [null, snap(to.y), null]
  }
  const { xs, ys } = tracksOf({ a, b, route })
  const next = [...route]
  const moveRun = (i: number) => {
    next[i * 2] = snap(xs[i] + to.x - from.x)
    return next
  }
  if (held.axis === 'run') return moveRun(held.i)
  const y = snap(ys[held.i] + to.y - from.y)
  // Off a port's own level, the line first goes straight up or down from the port. The stub
  // out of a box's side only goes with its run.
  if (held.i === 0) return route[0] === null ? moveRun(0) : [null, y, ...next]
  if (held.i === ys.length - 1) return route[route.length - 1] === null ? moveRun(xs.length - 1) : [...next, y, null]
  next[held.i * 2 - 1] = y
  return next
}

// Moved by the arrow keys.
export function nudge(line: Pick<RoutedLine, 'a' | 'b'> & { route?: LineRoute }, dx: number, dy: number): LineRoute {
  const { a, b, route } = line
  const middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
  if (!route) return pull(line, null, middle, { x: middle.x + dx, y: middle.y + dy })
  return route.map((v, i) => (v === null ? v : v + (i % 2 ? dy : dx)))
}

// Without the jogs that have been pulled flat; nothing if that leaves it running straight.
export function settle({ a, b, route }: Omit<RoutedLine, 'key'>): LineRoute | null {
  let next = route
  for (let again = true; again; ) {
    again = false
    const { xs, ys } = tracksOf({ a, b, route: next })
    for (let i = 0; i < xs.length - 1; i++) {
      // Two runs in line are one, and so are two levels.
      if (Math.abs(xs[i] - xs[i + 1]) < NEAR) next = [...next.slice(0, i * 2), next[i * 2] ?? next[i * 2 + 2], ...next.slice(i * 2 + 3)]
      else if (i === 0 && Math.abs(ys[0] - ys[1]) < NEAR) next = next.slice(2)
      else if (i === xs.length - 2 && Math.abs(ys[i + 1] - ys[i + 2]) < NEAR) next = next.slice(0, -2)
      else if (i > 0 && Math.abs(ys[i] - ys[i + 1]) < NEAR) next = [...next.slice(0, i * 2), ...next.slice(i * 2 + 2)]
      else continue
      again = true
      break
    }
  }
  return next.length === 1 && next[0] === null ? null : next
}

// Kept inside the drawing.
export const within = (route: LineRoute, width: number, height: number): LineRoute =>
  route.map((v, i) => (v === null ? v : Math.max(0.4, Math.min((i % 2 ? height : width) - 0.4, v))))

// Down one side of the rack: beside the view both ports are in, or between the two views.
export const SIDE_LEFT = 2.4
export const SIDE_RIGHT = 1.4
export function sideRoute(views: DrawView[], width: number, a: RouteEnd, b: RouteEnd, side: 'left' | 'right'): LineRoute {
  const viewOf = (e: RouteEnd) => views.findLast((v) => e.x >= v.x) ?? views[0]
  const [from, to] = [viewOf(a), viewOf(b)].sort((v, w) => v.x - w.x)
  return [from === to && side === 'left' ? from.x - SIDE_LEFT : from.x + width + SIDE_RIGHT]
}

// Moved from the drawing's own measurements to the ones it's kept in, or back.
export const shifted = (route: LineRoute, by: Point): LineRoute => route.map((v, i) => (v === null ? v : Math.round((v + (i % 2 ? by.y : by.x)) * 100) / 100))

// Whether something read from a file is a route.
export const isRoute = (v: unknown): v is LineRoute =>
  Array.isArray(v) &&
  v.length % 2 === 1 &&
  !(v.length === 1 && v[0] === null) &&
  v.every((n, i) => Number.isFinite(n) || (n === null && (i === 0 || i === v.length - 1)))
