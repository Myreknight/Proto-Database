import { useEffect, useRef, useState, type MouseEvent, type PointerEvent, type RefObject } from 'react'
import type { DrawPort } from './drawing'
import type { Cord, Exit } from './flow'
import type { PatchPoint } from './gear'
import { isTyped } from './keyboard'
import { portId } from './rackPatch'

// Patching on a rack drawing: its ports as dots, the cables between them as lines, and
// drawing a new one. Drag from port to port, or click one and then the other.

export type PortSpot = Pick<DrawPort, 'gearId' | 'port'>

export interface Patching {
  cords: Cord[]
  exits: Exit[]
  // What's plugged into each port, by portId.
  use: Map<string, PatchPoint[]>
  // What to call a port.
  nameOf: (p: PortSpot) => string
  // The cables picked, by id.
  selected: string[]
  onSelect: (cableId: string | null, add: boolean) => void
  onConnect: (from: PortSpot, to: PortSpot) => void
  // A port clicked, then typing for the other.
  onType: (from: PortSpot, key: string) => void
  // One end of a picked cable dropped on another port.
  onMoveEnd: (cord: Cord, side: 'a' | 'b', to: PortSpot) => void
}

export interface Line {
  // The end that stays put, and the port it was pulled from (the same, for a new line).
  anchor: DrawPort
  from: DrawPort
  moving?: { cord: Cord; side: 'a' | 'b' }
  x: number
  y: number
  over: DrawPort | null
  startX: number
  startY: number
  moved: boolean
  // Started with a click, so it follows the pointer until the next one.
  clicked: boolean
}

// How near a port counts, in drawing units: to take hold of one, and to drop on one.
const GRAB = 0.45
const DROP = 0.9

const same = (a: PortSpot | null, b: PortSpot | null) => a?.gearId === b?.gearId && a?.port === b?.port

// Scrolls what the drawing's in when a line is pulled to its edge.
function scrollToward(svg: SVGSVGElement, x: number, y: number): boolean {
  const box = svg.closest<HTMLElement>('.flow-scroll')
  if (!box) return false
  const r = box.getBoundingClientRect()
  const toward = (at: number, lo: number, hi: number) => (at < lo + 36 ? -12 : at > hi - 36 ? 12 : 0)
  const was = [box.scrollLeft, box.scrollTop]
  box.scrollBy(toward(x, r.left, r.right), toward(y, r.top, r.bottom))
  return box.scrollLeft !== was[0] || box.scrollTop !== was[1]
}

// Drawing a line: what's being drawn, the port under the pointer, and what the drawing needs
// to listen for.
export function usePatchLine(svg: RefObject<SVGSVGElement | null>, ports: DrawPort[], patching: Patching | undefined) {
  const [line, setLine] = useState<Line | null>(null)
  const [hover, setHover] = useState<DrawPort | null>(null)
  const pointer = useRef({ x: 0, y: 0 })
  // A press that ended a line shouldn't also open what's under it.
  const quiet = useRef(false)

  const at = (client: { x: number; y: number }) => {
    const ctm = svg.current?.getScreenCTM()
    return ctm ? new DOMPoint(client.x, client.y).matrixTransform(ctm.inverse()) : null
  }
  const nearest = (pt: { x: number; y: number }, reach: number): DrawPort | null => {
    let best: DrawPort | null = null
    let far = reach
    for (const p of ports) {
      const d = Math.hypot(p.x - pt.x, p.y - pt.y)
      if (d <= far) [best, far] = [p, d]
    }
    return best
  }

  const follow = (l: Line, client: { x: number; y: number }): Line => {
    const pt = at(client)
    if (!pt) return l
    const over = nearest(pt, DROP)
    const moved = l.moved || Math.hypot(client.x - l.startX, client.y - l.startY) > 4
    return { ...l, x: pt.x, y: pt.y, moved, over: over && !same(over, l.anchor) && !same(over, l.from) ? over : null }
  }

  const drop = (l: Line) => {
    setLine(null)
    if (!l.over || !patching) return
    if (l.moving) patching.onMoveEnd(l.moving.cord, l.moving.side, l.over)
    else patching.onConnect(l.from, l.over)
  }

  // Pressing a port starts a line from it; or, on a picked cable's end, takes that end off.
  const grab = (e: PointerEvent) => {
    const pt = e.button === 0 && at({ x: e.clientX, y: e.clientY })
    const from = pt && nearest(pt, GRAB)
    if (!patching || !from) return
    e.stopPropagation()
    try {
      svg.current?.setPointerCapture(e.pointerId)
    } catch {
      // Not a capturable pointer; it still works inside the drawing.
    }
    pointer.current = { x: e.clientX, y: e.clientY }
    const find = (end: PortSpot) => ports.find((p) => portId(p) === portId(end))
    const held = patching.cords.flatMap((cord) =>
      (['a', 'b'] as const).flatMap((side) => {
        const anchor = find(side === 'a' ? cord.b : cord.a)
        return patching.selected.includes(cord.cable.id) && cord[side].point && portId(cord[side]) === portId(from) && anchor ? [{ cord, side, anchor }] : []
      }),
    )[0]
    setHover(null)
    setLine({
      anchor: held?.anchor ?? from,
      from,
      moving: held && { cord: held.cord, side: held.side },
      ...pt,
      x: pt.x,
      y: pt.y,
      over: null,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
      clicked: false,
    })
  }

  const onMove = (e: PointerEvent) => {
    if (!patching) return
    pointer.current = { x: e.clientX, y: e.clientY }
    if (line) {
      setLine(follow(line, pointer.current))
      return
    }
    const pt = at(pointer.current)
    const next = pt && nearest(pt, GRAB)
    if (!same(next, hover)) setHover(next)
  }

  const onUp = (e: PointerEvent) => {
    if (!line || line.clicked) return
    if (line.moved) {
      quiet.current = true
      drop(line)
      return
    }
    // Just a click: picks what's on the port, or starts a line from a free one.
    const here = patching?.use.get(portId(line.from)) ?? []
    const on = here.map((p) => p.cable.id)
    const trunk = patching?.cords.find((c) => [c.a, c.b].some((end) => !end.point && portId(end) === portId(line.from)))?.cable.id
    const all = [...new Set(trunk ? [...on, trunk] : on)]
    if (!all.length) {
      setLine({ ...line, clicked: true })
      return
    }
    setLine(null)
    // With several on it, each click picks the next.
    const now = all.findIndex((id) => patching?.selected.includes(id))
    patching?.onSelect(all[(now + 1) % all.length], e.shiftKey)
  }

  const cancel = () => setLine(null)

  const drawing = !!line
  const scroller = useRef<() => void>(() => {})
  const lineKey = useRef<(e: KeyboardEvent) => void>(() => {})
  useEffect(() => {
    lineKey.current = (e) => {
      const typed = isTyped(e)
      if (e.key !== 'Escape' && !typed) return
      e.preventDefault()
      e.stopPropagation()
      setLine(null)
      if (typed && line?.clicked) patching?.onType(line.from, e.key)
    }
    scroller.current = () => {
      if (line && svg.current && scrollToward(svg.current, pointer.current.x, pointer.current.y)) setLine(follow(line, pointer.current))
    }
  })
  useEffect(() => {
    if (!drawing) return
    let frame = requestAnimationFrame(function step() {
      scroller.current()
      frame = requestAnimationFrame(step)
    })
    const onKey = (e: KeyboardEvent) => lineKey.current(e)
    window.addEventListener('keydown', onKey, true)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [drawing])

  const handlers = patching && {
    // The click that ends a line, on a port or off one.
    onPointerDownCapture: (e: PointerEvent) => {
      quiet.current = false
      if (!line?.clicked) return
      e.stopPropagation()
      quiet.current = true
      drop(follow(line, { x: e.clientX, y: e.clientY }))
    },
    onPointerLeave: () => setHover(null),
    onClickCapture: (e: MouseEvent) => {
      if (quiet.current) e.stopPropagation()
      quiet.current = false
    },
    // Off the ports and cables: lets go of what's picked.
    onPointerDown: () => patching.onSelect(null, false),
  }

  return { line, hover, grab, onMove, onUp, cancel, handlers }
}
