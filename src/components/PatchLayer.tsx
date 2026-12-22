import { memo, useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react'
import type { Drawing, DrawPort } from '../drawing'
import type { Cord } from '../flow'
import type { Bend, Line, Patching } from '../patchLine'
import { portId } from '../rackPatch'
import { cornersOf, layLines, middleOf, pathOf, stretches, type Stretch } from '../routes'

// What a drawing shows while it's being patched on (see patchLine.ts): the ports, the cables
// between them, and the line being drawn.

const WAY = { left: [-1, 0], right: [1, 0], down: [0, 1] } as const

// A line hangs from port to port in a rack, and leaves sideways from a flow's boxes.
function curve(a: Pick<DrawPort, 'x' | 'y' | 'dir'>, b: { x: number; y: number; dir?: DrawPort['dir'] }) {
  const far = Math.hypot(b.x - a.x, b.y - a.y)
  const reach = a.dir === 'down' ? Math.min(6, 0.7 + far * 0.3) : Math.max(1.5, Math.min(9, far * 0.45))
  const [ax, ay] = WAY[a.dir]
  const [bx, by] = b.dir ? WAY[b.dir] : a.dir === 'down' ? WAY.down : [0, 0]
  const c1 = { x: a.x + ax * reach, y: a.y + ay * reach }
  const c2 = { x: b.x + bx * reach, y: b.y + by * reach }
  return {
    d: `M${a.x} ${a.y}C${c1.x} ${c1.y} ${c2.x} ${c2.y} ${b.x} ${b.y}`,
    mid: { x: (a.x + 3 * c1.x + 3 * c2.x + b.x) / 8, y: (a.y + 3 * c1.y + 3 * c2.y + b.y) / 8 },
    turn: (Math.atan2(b.y + c2.y - c1.y - a.y, b.x + c2.x - c1.x - a.x) * 180) / Math.PI,
  }
}

const Cords = memo(function Cords({
  ports,
  patching,
  bend,
  hover,
  onGrab,
}: {
  ports: DrawPort[]
  patching: Patching
  bend: Bend | null
  hover: DrawPort | null
  onGrab: (e: PointerEvent, cord: Cord, held: Stretch | null) => void
}) {
  const byId = useMemo(() => new Map(ports.map((p) => [portId(p), p])), [ports])
  const on = hover && portId(hover)
  const { cords, exits, routes, selected, nameOf, onSelect } = patching
  const drawn = useMemo(() => {
    const found = cords.flatMap((cord) => {
      const [a, b] = [byId.get(portId(cord.a)), byId.get(portId(cord.b))]
      return a && b ? [{ cord, a, b, route: bend?.ids.includes(cord.cable.id) ? bend.route : routes[cord.cable.id] }] : []
    })
    // Lines that have been dragged run square, side by side where they share a run.
    const laid = layLines(found.flatMap(({ cord, a, b, route }) => (route ? [{ key: cord.key, a, b, route }] : [])))
    return found.map(({ cord, a, b }) => {
      const tracks = laid.get(cord.key)
      if (!tracks) return { cord, a, b, ...curve(a, b), held: [], apart: undefined }
      const corners = cornersOf({ a, b }, tracks)
      const { turn, ...mid } = middleOf(corners)
      return { cord, a, b, d: pathOf(corners), mid, turn, held: stretches({ a, b }, tracks), apart: tracks.apart }
    })
  }, [cords, byId, routes, bend])
  // What's picked is drawn over the rest. Dragged lines go over the others, with all their
  // edges behind them, so ones packed close together don't cover each other up.
  const isPicked = (cord: Cord) => selected.includes(cord.cable.id)
  const inOrder = [false, true].flatMap((top) => {
    const these = drawn.filter((x) => isPicked(x.cord) === top)
    const dragged = these.filter((x) => x.held.length)
    return [
      ...these.filter((x) => !x.held.length).map((x) => ({ ...x, part: 'all' as const })),
      ...dragged.map((x) => ({ ...x, part: 'edge' as const })),
      ...dragged.map((x) => ({ ...x, part: 'line' as const })),
    ]
  })
  return (
    <g className={selected.length ? 'rd-cords rd-some' : 'rd-cords'}>
      {exits.map((x, i) => {
        const p = byId.get(portId(x))
        if (!p || p.dir === 'down') return null
        const way = p.dir === 'left' ? -1 : 1
        return (
          <g
            key={`x${i}`}
            className={selected.includes(x.cable.id) ? 'rd-cord rd-out picked' : 'rd-cord rd-out'}
            onPointerDown={(e) => {
              e.stopPropagation()
              onSelect(x.cable.id, e.shiftKey)
            }}
          >
            <line className="rd-cord-line" x1={p.x} y1={p.y} x2={p.x + way * 0.9} y2={p.y} style={x.cable.color ? { stroke: x.cable.color } : undefined} />
            <text className="rd-text rd-muted" x={p.x + way * 1.1} y={p.y + 0.15} fontSize={0.4} textAnchor={way < 0 ? 'end' : 'start'}>
              {x.text.length > 34 ? `${x.text.slice(0, 33)}…` : x.text}
            </text>
          </g>
        )
      })}
      {inOrder.map(({ cord, a, b, d, mid, turn, held, apart, part }) => {
        if (part === 'edge') {
          return (
            <g key={`e${cord.key}`} className={isPicked(cord) ? 'rd-cord picked' : 'rd-cord'}>
              <path className="rd-cord-edge" d={d} />
            </g>
          )
        }
        const name = cord.cable.name.trim() || 'Unnamed'
        // Thinner where they're close together, so each can still be made out.
        const width = apart === undefined ? undefined : `${Math.max(0.06, Math.min(0.12, apart * 0.65)).toFixed(3)}px`
        const look = { stroke: cord.cable.color ?? undefined, '--cord': width } as CSSProperties
        const near = on === portId(a) || on === portId(b)
        return (
          <g key={cord.key} className={['rd-cord', isPicked(cord) ? 'picked' : '', near ? 'near' : ''].filter(Boolean).join(' ')} data-cord={cord.cable.id}>
            <title>{`${name}: ${nameOf(cord.a)} → ${nameOf(cord.b)}`}</title>
            {!held.length && <path className="rd-cord-hit" d={d} onPointerDown={(e) => onGrab(e, cord, null)} />}
            {part === 'all' && <path className="rd-cord-edge" d={d} />}
            <path className="rd-cord-line" d={d} style={look} />
            {held.map((s) => (
              <line key={`${s.axis}${s.i}`} className={`rd-cord-hit rd-${s.axis}`} x1={s.from.x} y1={s.from.y} x2={s.to.x} y2={s.to.y} onPointerDown={(e) => onGrab(e, cord, s)} />
            ))}
            {a.dir !== 'down' && (
              <>
                <path
                  className="rd-cord-way"
                  d="M-0.26 -0.2L0.26 0L-0.26 0.2Z"
                  transform={`translate(${mid.x} ${mid.y}) rotate(${turn})`}
                  style={cord.cable.color ? { fill: cord.cable.color } : undefined}
                />
                <text className="rd-text rd-muted" x={b.x + (b.dir === 'left' ? -0.5 : 0.5)} y={b.y - 0.2} fontSize={0.4} textAnchor={b.dir === 'left' ? 'end' : 'start'}>
                  {name}
                </text>
              </>
            )}
          </g>
        )
      })}
    </g>
  )
})

const Ports = memo(function Ports({ ports, patching, onGrab }: { ports: DrawPort[]; patching: Patching; onGrab: (e: PointerEvent) => void }) {
  // A trunk shows on its panel's connectors when it's drawn from there.
  const through = useMemo(() => {
    const map = new Map<string, Cord['cable']>()
    for (const cord of patching.cords) for (const end of [cord.a, cord.b]) if (!end.point) map.set(portId(end), cord.cable)
    for (const x of patching.exits) map.set(portId(x), x.cable)
    return map
  }, [patching.cords, patching.exits])
  return (
    <g className="rd-ports">
      {ports.map((p) => {
        const id = portId(p)
        const here = patching.use.get(id) ?? []
        const cable = here[0]?.cable ?? through.get(id)
        const picked = cable && (patching.selected.includes(cable.id) || here.some((x) => patching.selected.includes(x.cable.id)))
        return (
          <g key={id} className={['rd-port', cable ? 'used' : '', picked ? 'picked' : '', here.some((x) => x.issue) ? 'rd-problem' : ''].filter(Boolean).join(' ')} data-port={id}>
            <circle className="rd-port-hit" cx={p.x} cy={p.y} r={Math.max(p.r, 0.3)} onPointerDown={onGrab} />
            <circle className="rd-port-dot" cx={p.x} cy={p.y} r={p.r} style={cable?.color ? { fill: cable.color } : undefined} />
          </g>
        )
      })}
    </g>
  )
})

// A port's name and what's on it, beside the pointer.
function Tip({ drawing, port, lines }: { drawing: Drawing; port: DrawPort; lines: string[] }) {
  const size = 0.5
  const w = Math.max(...lines.map((t) => t.length)) * size * 0.58 + 0.6
  const h = lines.length * 0.72 + 0.35
  const x = Math.max(0.1, Math.min(drawing.width - w - 0.1, port.x - w / 2))
  const y = port.y - h - 0.5 < 0 ? port.y + 0.55 : port.y - h - 0.5
  return (
    <g className="rd-tip">
      <rect x={x} y={y} width={w} height={h} rx={0.15} />
      {lines.map((t, i) => (
        <text key={i} x={x + 0.3} y={y + 0.72 * (i + 1) - 0.1} fontSize={size} className={i ? 'rd-tip-more' : undefined}>
          {t}
        </text>
      ))}
    </g>
  )
}

export function PatchLayer({
  drawing,
  ports,
  patching,
  line,
  bend,
  hover,
  onGrab,
  onGrabCord,
  children,
}: {
  drawing: Drawing
  ports: DrawPort[]
  patching: Patching
  line: Line | null
  bend: Bend | null
  hover: DrawPort | null
  onGrab: (e: PointerEvent) => void
  onGrabCord: (e: PointerEvent, cord: Cord, held: Stretch | null) => void
  // The drawing's own names and numbers, which go over the lines so they can still be read.
  children: ReactNode
}) {
  // The same ones each time, so moving the pointer doesn't draw every port again.
  const latest = useRef({ onGrab, onGrabCord })
  useEffect(() => {
    latest.current = { onGrab, onGrabCord }
  })
  const [grab] = useState(() => (e: PointerEvent) => latest.current.onGrab(e))
  const [grabCord] = useState(() => (e: PointerEvent, cord: Cord, held: Stretch | null) => latest.current.onGrabCord(e, cord, held))

  const focus = line ? line.over : hover
  const tip = (p: DrawPort) => {
    const here = (patching.use.get(portId(p)) ?? []).map((x) => x.cable.name || 'Unnamed')
    const out = patching.exits.find((x) => portId(x) === portId(p))
    const what = out ? out.text : here.join(', ')
    return [patching.nameOf(p), line ? (what ? `Has ${what}` : line.moving ? 'Let go to move it here' : 'Let go to patch') : what || 'Free']
  }
  return (
    <>
      <Cords ports={ports} patching={patching} bend={bend} hover={line ? null : hover} onGrab={grabCord} />
      <g className="rd-over">{children}</g>
      <Ports ports={ports} patching={patching} onGrab={grab} />
      {line && (line.moved || line.clicked) && (
        <g className="rd-new-line">
          <path d={curve(line.anchor, line.over ?? line).d} />
          <circle cx={line.anchor.x} cy={line.anchor.y} r={line.anchor.r + 0.14} />
          {line.over && <circle cx={line.over.x} cy={line.over.y} r={line.over.r + 0.14} />}
        </g>
      )}
      {focus && !bend && <Tip drawing={drawing} port={focus} lines={tip(focus)} />}
    </>
  )
}
