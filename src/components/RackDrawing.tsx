import { useMemo, useRef, useState, type MouseEvent, type PointerEvent } from 'react'
import { RACK_WIDTH_IN, type DragInfo, type Drawing, type DrawView } from '../drawing'
import { usePatchLine, type Patching } from '../patchLine'
import { INCHES_PER_U } from '../racking'
import type { FlowSpot, RackSide, RackSlot } from '../types'
import { PatchLayer } from './PatchLayer'

// Where a dragged unit would land: its bottom rack unit, rails and half.
export interface RackSpot {
  rackU: number
  rackSide: RackSide
  rackSlot: RackSlot | null
}

interface Props {
  drawing: Drawing
  label: string
  onOpenGear?: (id: string) => void
  // With these, units can be dragged to a new spot; checkDrop says what's wrong with one.
  onMove?: (gearId: string, spot: RackSpot) => void
  checkDrop?: (gearId: string, spot: RackSpot) => string | null
  // With this, a flow's boxes can be dragged: called as one moves, then once it's let go.
  onArrange?: (gearId: string, spot: FlowSpot, done: boolean) => void
  // With this, a drawing that shows ports can be patched on (see PatchLayer).
  patching?: Patching
  // Pixels per drawing unit, to draw at a readable size (scrolling if it's wide) instead of
  // fitting the width; or the least and the most, to fit the width between them.
  scale?: number | [least: number, most: number]
}

interface Drag {
  gearId: string
  info: DragInfo
  // Which of the unit's rack units was grabbed, counting down from its top.
  grabRow: number
  startX: number
  startY: number
  moved: boolean
  spot: RackSpot | null
  view: DrawView | null
}

// A flow box being dragged: where it was grabbed.
interface Slide {
  gearId: string
  dx: number
  dy: number
  startX: number
  startY: number
  at: FlowSpot | null
}

// Boxes line up on this, in drawing units.
const GRID = 0.5
const snap = (v: number) => Math.round(v / GRID) * GRID

const U = INCHES_PER_U

// A rack drawing on screen, themed with the app's colors. Clicking a unit opens it;
// dragging one (when onMove is given) moves it, snapping to rack units, to the other
// rails when dropped in the other view, and to whichever half for half-width gear. A flow's
// boxes go wherever they're dragged (onArrange).
export function RackDrawing({ drawing, label, onOpenGear, onMove, checkDrop, onArrange, patching, scale }: Props) {
  const svgRef = useRef<SVGSVGElement>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const [slide, setSlide] = useState<Slide | null>(null)
  const ports = useMemo(() => (patching ? (drawing.ports ?? []) : []), [patching, drawing.ports])

  const toDrawing = (e: { clientX: number; clientY: number }) => {
    const ctm = svgRef.current?.getScreenCTM()
    if (!ctm) return null
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse())
    return { x: p.x, y: p.y }
  }

  const patch = usePatchLine(svgRef, drawing, ports, patching)

  const capture = (e: PointerEvent) => {
    // Keeps the drag going if the pointer leaves the drawing; fine to go without.
    try {
      svgRef.current?.setPointerCapture(e.pointerId)
    } catch {
      // Not a capturable pointer.
    }
  }

  const startSlide = (e: PointerEvent<SVGRectElement>, gearId: string, box: FlowSpot) => {
    const pt = e.button === 0 && toDrawing(e)
    if (!pt) return
    capture(e)
    setSlide({ gearId, dx: pt.x - box.x, dy: pt.y - box.y, startX: e.clientX, startY: e.clientY, at: null })
  }

  const moveSlide = (e: PointerEvent) => {
    const pt = toDrawing(e)
    if (!slide || !pt || (!slide.at && Math.hypot(e.clientX - slide.startX, e.clientY - slide.startY) <= 4)) return
    const at = { x: Math.max(1, snap(pt.x - slide.dx)), y: Math.max(1, snap(pt.y - slide.dy)) }
    if (at.x === slide.at?.x && at.y === slide.at.y) return
    setSlide({ ...slide, at })
    onArrange?.(slide.gearId, at, false)
  }

  const endSlide = () => {
    if (!slide) return
    if (slide.at) onArrange?.(slide.gearId, slide.at, true)
    else onOpenGear?.(slide.gearId)
    setSlide(null)
  }

  const viewAt = (x: number) => drawing.views.find((v) => x >= v.x - 0.5 && x <= v.x + RACK_WIDTH_IN + 0.5) ?? null

  // The spot under the pointer, keeping the grabbed row under it.
  const spotAt = (pt: { x: number; y: number }, d: Pick<Drag, 'info' | 'grabRow'>): { spot: RackSpot; view: DrawView } | null => {
    const view = viewAt(pt.x)
    if (!view) return null
    const pointerU = view.rows - Math.floor((pt.y - view.top) / U)
    const top = Math.min(view.rows, pointerU + d.grabRow)
    const bottom = Math.max(1, top - d.info.heightU + 1)
    const rightHalf = pt.x > view.x + RACK_WIDTH_IN / 2
    // From the rear, the right half of the picture is the rack's left half.
    const slot = d.info.half ? ((view.side === 'front') === rightHalf ? 'right' : 'left') : null
    return { spot: { rackU: bottom, rackSide: view.side, rackSlot: slot }, view }
  }

  const start = (e: PointerEvent<SVGRectElement>, gearId: string, info: DragInfo) => {
    if (!onMove || e.button !== 0) return
    const pt = toDrawing(e)
    const view = pt && viewAt(pt.x)
    if (!pt || !view) return
    const pointerU = view.rows - Math.floor((pt.y - view.top) / U)
    const grabRow = Math.max(0, Math.min(info.heightU - 1, info.bottom + info.heightU - 1 - pointerU))
    capture(e)
    setDrag({ gearId, info, grabRow, startX: e.clientX, startY: e.clientY, moved: false, spot: null, view: null })
  }

  const move = (e: PointerEvent<SVGSVGElement>) => {
    if (!drag) return
    const moved = drag.moved || Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > 4
    const pt = toDrawing(e)
    const hit = moved && pt ? spotAt(pt, drag) : null
    setDrag({ ...drag, moved, spot: hit?.spot ?? null, view: hit?.view ?? null })
  }

  const end = () => {
    if (!drag) return
    if (!drag.moved) onOpenGear?.(drag.gearId)
    else if (drag.spot) onMove?.(drag.gearId, drag.spot)
    setDrag(null)
  }

  // The outline of where the dragged unit would land.
  const ghost = (() => {
    if (!drag?.spot || !drag.view) return null
    const { spot, view, info } = drag
    const drawnRight = info.half && (view.side === 'front' ? spot.rackSlot === 'right' : spot.rackSlot === 'left')
    const top = spot.rackU + info.heightU - 1
    return {
      x: view.x + (drawnRight ? RACK_WIDTH_IN / 2 : 0),
      y: view.top + (view.rows - top) * U,
      w: info.half ? RACK_WIDTH_IN / 2 : RACK_WIDTH_IN,
      h: info.heightU * U,
      problem: checkDrop?.(drag.gearId, spot) ?? null,
      text: `U${info.heightU > 1 ? `${top}–${spot.rackU}` : spot.rackU} · ${spot.rackSide}${spot.rackSlot ? ` ${spot.rackSlot}` : ''}`,
    }
  })()

  // A drag that didn't move anything, as it's locked, shouldn't open it either.
  const pressed = useRef({ x: 0, y: 0 })
  const open = (e: MouseEvent, gearId: string) => {
    if (Math.hypot(e.clientX - pressed.current.x, e.clientY - pressed.current.y) <= 4) onOpenGear?.(gearId)
  }

  const clickable = !!onOpenGear || !!onMove
  const texts = drawing.texts.map((t, i) => (
    <text
      key={`t${i}`}
      className={['rd-text', t.muted ? 'rd-muted' : '', t.problem ? 'rd-problem-text' : ''].filter(Boolean).join(' ')}
      x={t.x}
      y={t.y}
      fontSize={t.size}
      textAnchor={t.anchor}
      fontWeight={t.bold ? 700 : undefined}
    >
      {t.text}
    </text>
  ))

  return (
    <svg
      ref={svgRef}
      className={[
        'rack-drawing',
        onMove || onArrange || patching ? 'rd-draggable' : '',
        drag?.moved || slide?.at ? 'rd-dragging-on' : '',
        patch.line ? 'rd-drawing-line' : '',
        patch.bend ? 'rd-bending' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      viewBox={`0 0 ${drawing.width} ${drawing.height}`}
      style={scale ? { width: typeof scale === 'number' ? drawing.width * scale : `clamp(${drawing.width * scale[0]}px, 100%, ${drawing.width * scale[1]}px)`, maxWidth: 'none', maxHeight: 'none' } : undefined}
      role="img"
      aria-label={label}
      {...patch.handlers}
      onPointerMove={drag ? move : slide ? moveSlide : patch.onMove}
      onPointerUp={drag ? end : slide ? endSlide : patch.onUp}
      onPointerCancel={() => {
        setDrag(null)
        if (slide?.at) endSlide()
        else setSlide(null)
        patch.cancel()
      }}
    >
      {drawing.lines.map((l, i) => (
        <line
          key={`l${i}`}
          className={`rd-${l.kind}`}
          x1={l.x1}
          y1={l.y1}
          x2={l.x2}
          y2={l.y2}
          style={l.color ? { stroke: l.color } : undefined}
        />
      ))}
      {drawing.boxes.map((b, i) => (
        <rect
          key={`b${i}`}
          className={[
            'rd-box',
            `rd-${b.kind}`,
            b.problem ? 'rd-problem' : '',
            clickable ? 'rd-click' : '',
            (onMove && b.drag) || (onArrange && b.kind === 'unit') ? 'rd-grab' : '',
            slide?.at && slide.gearId === b.gearId ? 'rd-sliding' : '',
            drag?.moved && drag.gearId === b.gearId ? 'rd-lifted' : '',
          ]
            .filter(Boolean)
            .join(' ')}
          x={b.x}
          y={b.y}
          width={b.w}
          height={b.h}
          onPointerDown={
            onMove && b.drag
              ? (e) => start(e, b.gearId, b.drag!)
              : onArrange && b.kind === 'unit'
                ? (e) => startSlide(e, b.gearId, b)
                : (e) => (pressed.current = { x: e.clientX, y: e.clientY })
          }
          // Units that can't be dragged (backs seen from the rear) still open on click.
          onClick={onOpenGear && !(onMove && b.drag) && !(onArrange && b.kind === 'unit') ? (e) => open(e, b.gearId) : undefined}
        >
          {b.problem && <title>{b.problem}</title>}
        </rect>
      ))}
      {patching ? (
        <PatchLayer
          drawing={drawing}
          ports={ports}
          patching={patching}
          line={patch.line}
          bend={patch.bend}
          hover={patch.hover}
          onGrab={patch.grab}
          onGrabCord={patch.grabCord}
        >
          {texts}
        </PatchLayer>
      ) : (
        texts
      )}
      {ghost && (
        <g className={ghost.problem ? 'rd-ghost bad' : 'rd-ghost'}>
          <rect x={ghost.x + 0.05} y={ghost.y + 0.04} width={ghost.w - 0.1} height={ghost.h - 0.08} />
          <text x={ghost.x + ghost.w / 2} y={ghost.y + ghost.h / 2 + 0.25} fontSize={0.7} textAnchor="middle">
            {ghost.problem ?? ghost.text}
          </text>
        </g>
      )}
    </svg>
  )
}
