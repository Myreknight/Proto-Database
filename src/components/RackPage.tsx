import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Update } from '../App'
import { parseRu } from '../csv'
import { RACK_WIDTH_IN, rackDrawing } from '../drawing'
import { defaultListId, gearLabel, gearRu, newGear, patchReport, rackGear, rackRu, type PatchPoint } from '../gear'
import { flowBoard, flowSpot, flowSpots, keepFlow, rackCords, rackFlow } from '../flow'
import { fieldKeys, isTyped, isTyping } from '../keyboard'
import type { Patching } from '../patchLine'
import { movePoint, patchPorts, portId, portTitle, unplug } from '../rackPatch'
import { downloadRackDxf, downloadRackPdf, downloadRackSvg, type RackView } from '../rackExport'
import {
  inRackOrder,
  isHalfWidth,
  nudgeGear,
  placedIn,
  placeGear,
  rackProblems,
  setGearRack,
  routeLines,
  setRackPosition,
  topOf,
} from '../racking'
import {
  deleteRack,
  describeLength,
  joinRack,
  rackById,
  rackCables,
  rackDeleteMessage,
  typeById,
  updateRack,
  visibleTails,
} from '../show'
import { useViewSetting } from '../viewSettings'
import { steckEnds } from '../patching'
import { isSteck, newSteckGear, steckSummary } from '../stecks'
import { makeAndModel } from '../text'
import { nudge, shifted, sideRoute, within } from '../routes'
import type { FlowSpot, Gear, LineRoute, Rack, RackSide, RackSlot, Show } from '../types'
import { GearPickerDialog } from './GearPickerDialog'
import { PatchDialog, type LastPatch, type PatchStart } from './PatchDialog'
import { PatchPanel } from './PatchPanel'
import { SteckRail } from './SteckRail'
import { RackPanel } from './RackPanel'
import { RackDrawing, type RackSpot } from './RackDrawing'

interface Props {
  show: Show
  rack: Rack
  update: Update
  onClose: () => void
  onOpenCable: (id: string) => void
  onOpenGear: (id: string) => void
}

// Which drawing the rack page shows, remembered per viewer.
const VIEW_KEY = 'proto-database:rack-page-view'
const VIEW: { view: RackView; patch: boolean; zoom: number } = { view: 'elevation', patch: false, zoom: 1 }

// How far an arrow key moves a line.
const ARROWS: Partial<Record<string, [dx: number, dy: number]>> = { ArrowLeft: [-0.5, 0], ArrowRight: [0.5, 0], ArrowUp: [0, -0.5], ArrowDown: [0, 0.5] }

const ZOOMS = [0.5, 0.65, 0.8, 1, 1.25, 1.5, 2]

export function RackPage({ show, rack, update, onClose, onOpenCable, onOpenGear }: Props) {
  const [picking, setPicking] = useState(false)
  const [{ view, patch, zoom }, setView] = useViewSetting(VIEW_KEY, VIEW)
  const flow = useMemo(() => (view === 'flow' ? rackFlow(show, rack) : null), [view, show, rack])
  const cables = rackCables(show, rack.id)
  const others = show.cables.filter((c) => !cables.includes(c))
  const gear = rackGear(show, rack.id)
  const otherGear = show.gear.filter((g) => g.rackId !== rack.id && !isSteck(g))
  const used = rackRu(show, rack.id)
  const placed = placedIn(show, rack.id)
  const problems = rackProblems(show, rack)
  const over = rack.size != null && placed.some((p) => topOf(p) > rack.size!)
  // This rack's steck rails, and how many cable ends marked Steck aren't on any rail yet.
  const stecks = gear.filter(isSteck)
  const panels = gear.filter((g) => g.panel)
  const report = useMemo(() => patchReport(show), [show])
  const waiting = steckEnds(show, report).filter((e) => !e.on).length
  const listed = useMemo(() => inRackOrder(show, rack.id), [show, rack.id])

  // --- Patching on the drawing ---

  const [picked, setPicked] = useState<string[]>([])
  const [starting, setStarting] = useState<PatchStart | null>(null)
  const [lastMade, setLastMade] = useState<LastPatch | null>(null)
  const selected = useMemo(() => show.cables.filter((c) => picked.includes(c.id)), [show.cables, picked])
  const lines = useMemo(() => rackCords(show, rack), [show, rack])
  const portsOf = useCallback((g: Gear) => patchPorts(show, report, g), [show, report])

  const ports = useMemo((): Omit<Patching, 'routes' | 'onRoute'> => {
    const target = (p: { gearId: string; port: string }) => ({ gear: listed.find((g) => g.id === p.gearId)!, port: p.port })
    const use = new Map<string, PatchPoint[]>()
    for (const g of listed) {
      for (const p of report.byGear.get(g.id) ?? []) {
        if (!p.port) continue
        const id = portId({ gearId: g.id, port: p.port })
        const here = use.get(id) ?? []
        if (!here.some((x) => x.slot === p.slot)) use.set(id, [...here, p])
      }
    }
    return {
      ...lines,
      use,
      nameOf: (p) => portTitle(show, target(p)),
      selected: picked,
      onSelect: (id, add) =>
        setPicked((was) => (id === null ? [] : !add ? [id] : was.includes(id) ? was.filter((x) => x !== id) : [...was, id])),
      onConnect: (from, to) => setStarting({ from: target(from), to: target(to) }),
      onType: (from, key) => setStarting({ from: target(from), query: key }),
      onMoveEnd: (cord, side, to) => {
        const { point } = cord[side]
        if (point) update((s) => movePoint(s, point, target(to)))
      },
    }
  }, [listed, report, lines, show, picked, update, setStarting])

  const unplugPicked = useCallback(() => {
    const isPicked = (x: { cable: { id: string } }) => picked.includes(x.cable.id)
    update((s) => unplug(s, [...lines.cords.filter(isPicked).flatMap((c) => [c.a.point, c.b.point]), ...lines.exits.filter(isPicked).map((x) => x.point)]))
  }, [update, lines, picked])

  // --- The flow's boxes ---

  // Until they've been moved, they stay where they were first laid out while you patch, rather
  // than jumping about with every line. Tidy up lays them out again.
  const [tidied, setTidied] = useState(0)
  const heldFor = view === 'flow' && patch ? `${rack.id} ${tidied}` : ''
  const [held, setHeld] = useState<{ for: string; at: Record<string, FlowSpot> }>({ for: '', at: {} })
  if (heldFor && held.for !== heldFor) setHeld({ for: heldFor, at: flowSpots(flowBoard(show, rack, portsOf, { at: {} })) })
  const arranged = Object.keys(rack.flow.at).length > 0
  const at = arranged ? rack.flow.at : held.at

  const drawable = placed.length > 0 || !!rack.size
  const drawing = useMemo(() => {
    if (view === 'elevation') return drawable ? rackDrawing(show, rack, patch ? { portsOf } : {}) : null
    return patch && listed.length ? flowBoard(show, rack, portsOf, { at }) : flow
  }, [view, patch, drawable, rack, show, portsOf, listed.length, at, flow])

  // A box being dragged takes its lines with it.
  const [sliding, setSliding] = useState<{ id: string; spot: FlowSpot } | null>(null)
  const flowDrawn = useMemo(() => {
    if (view !== 'flow' || !drawing || !sliding) return drawing
    const moved = { at: { ...flowSpots(drawing), [sliding.id]: sliding.spot }, settle: false }
    return patch ? flowBoard(show, rack, portsOf, moved) : rackFlow(show, rack, moved)
  }, [view, drawing, sliding, patch, show, rack, portsOf])

  const slideBox = (id: string, box: FlowSpot, done: boolean) => {
    const spot = flowSpot(box)
    setSliding(done ? null : { id, spot })
    if (done && drawing) update((s) => keepFlow(s, rack.id, { ...flowSpots(drawing), [id]: spot }))
  }

  // Locked, the boxes stay just as they're drawn now.
  const lockFlow = (locked: boolean) =>
    update((s) => {
      const kept = locked && drawing ? keepFlow(s, rack.id, flowSpots(drawing)) : s
      return { ...kept, racks: kept.racks.map((r) => (r.id === rack.id ? { ...r, flow: { ...r.flow, locked } } : r)) }
    })

  const tidy = () => {
    update((s) => updateRack(s, rack.id, { flow: { ...rack.flow, at: {}, lines: {} } }))
    setTidied((n) => n + 1)
  }

  // --- The way its lines run ---

  const keptRoutes = view === 'flow' ? rack.flow.lines : rack.lines
  const origin = drawing?.origin
  const routes = useMemo(
    () => Object.fromEntries(Object.entries(origin ? keptRoutes : {}).map(([id, route]) => [id, shifted(route, origin!)])),
    [keptRoutes, origin],
  )
  // In the flow, the boxes stay as they are around lines that have been run between them.
  const run = useCallback(
    (changes: Record<string, LineRoute | null>) => {
      if (!drawing?.origin) return
      const { x, y } = drawing.origin
      const back = Object.entries(changes).map(([id, route]) => [id, route && shifted(within(route, drawing.width, drawing.height), { x: -x, y: -y })] as const)
      update((s) => routeLines(view === 'flow' ? keepFlow(s, rack.id, flowSpots(drawing)) : s, rack.id, view, Object.fromEntries(back)))
    },
    [drawing, view, rack.id, update],
  )
  const patching = useMemo(
    (): Patching => ({ ...ports, routes, onRoute: (ids, route) => run(Object.fromEntries(ids.map((id) => [id, route]))) }),
    [ports, routes, run],
  )

  // The picked lines and the ports they're between, to run them without dragging.
  const pickedLines = useMemo(() => {
    const find = (end: { gearId: string; port: string }) => drawing?.ports?.find((p) => portId(p) === portId(end))
    return lines.cords.flatMap((c) => {
      const [a, b] = picked.includes(c.cable.id) ? [find(c.a), find(c.b)] : []
      return a && b ? [{ id: c.cable.id, a, b, route: routes[c.cable.id] as LineRoute | undefined }] : []
    })
  }, [drawing, lines, picked, routes])
  const runPicked = useCallback(
    (way: (line: (typeof pickedLines)[number]) => LineRoute | null) => run(Object.fromEntries(pickedLines.map((l) => [l.id, way(l)]))),
    [run, pickedLines],
  )

  useEffect(() => {
    // P turns patching on. Then any letter or number starts typing a port (N too, so it isn't
    // a new cable here). ⌘A picks every line; arrows move the way the picked ones run, Delete
    // unplugs them, and Esc lets go of them.
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || document.querySelector('.dialog-backdrop, .rd-drawing-line, .rd-bending')) return
      const all = patch && (e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'a'
      if (!all && (e.metaKey || e.ctrlKey || e.altKey)) return
      const arrow = patch && pickedLines.length > 0 && !(e.target as Element).closest?.('[role="radio"]') && ARROWS[e.key]
      const act = all
        ? () => setPicked([...new Set(lines.cords.map((c) => c.cable.id))])
        : arrow
          ? () => runPicked((l) => nudge(l, ...arrow))
          : !patch
            ? e.key.toLowerCase() === 'p' && (() => setView((v) => ({ ...v, patch: true })))
            : isTyped(e)
              ? () => setStarting({ query: e.key })
              : picked.length > 0 && (e.key === 'Delete' || e.key === 'Backspace')
                ? unplugPicked
                : picked.length > 0 && e.key === 'Escape' && (() => setPicked([]))
      if (!act || (e.repeat && !arrow)) return
      e.preventDefault()
      e.stopPropagation()
      act()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [patch, picked, lines, pickedLines, runPicked, setView, unplugPicked])

  const step = (by: 1 | -1) => setView((v) => ({ ...v, zoom: ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, ZOOMS.indexOf(v.zoom) + by))] ?? 1 }))

  const patchRack = (changes: Partial<Omit<Rack, 'id'>>) => update((s) => updateRack(s, rack.id, changes))

  // Adding makes the cable an interconnect in this rack; removing leaves it an
  // interconnect with no rack, so it still shows up as needing one.
  const setCableRack = (cableId: string, join: boolean) =>
    update((s) => ({
      ...s,
      cables: s.cables.map((c) => (c.id !== cableId ? c : join ? joinRack(c, rack.id) : { ...c, rackId: null })),
    }))

  // A new unit in this rack, opened in the Gear tab to fill in.
  const addNewGear = () => {
    const unit = newGear({ rackId: rack.id, listId: defaultListId(show) })
    update((s) => ({ ...s, gear: [...s.gear, unit] }))
    onOpenGear(unit.id)
  }

  // Goes to a steck rail on this page, ready to name.
  const showSteck = (id: string) =>
    window.requestAnimationFrame(() => {
      const editor = document.getElementById(`steck-${id}`)
      editor?.scrollIntoView({ block: 'nearest' })
      editor?.querySelector<HTMLInputElement>('.sb-name')?.focus()
    })

  // A new steck rail goes in at the top of the rack's free space.
  const addSteck = () => {
    const steck = newSteckGear(show, rack.id)
    update((s) => placeGear({ ...s, gear: [...s.gear, steck] }, steck.id))
    showSteck(steck.id)
  }

  // Clicking a unit opens it in Gear, and a panel its cable; clicking a steck rail goes to it here.
  const openItem = (id: string) => {
    const item = gear.find((g) => g.id === id)
    if (item?.panel) onOpenCable(item.panel.cableId)
    else if (item?.steck) showSteck(id)
    else onOpenGear(id)
  }

  // Dragging gear around the rack, unless it's locked.
  const moving = rack.locked
    ? {}
    : {
        onMove: (id: string, spot: RackSpot) => update((s) => setRackPosition(s, id, spot)),
        checkDrop: (id: string, spot: RackSpot) => rackProblems(setRackPosition(show, id, spot), rack).get(id) ?? null,
      }

  const remove = () => {
    if (!confirm(rackDeleteMessage(show, rack))) return
    update((s) => deleteRack(s, rack.id))
    onClose()
  }

  // A rack's own page: the layout drawn front and rear on one side; its gear, steck
  // rails and interconnects on the other.
  return (
    <section className="pane rack-page" onKeyDown={fieldKeys}>
      <div className="toolbar rack-page-bar">
        <button onClick={onClose}>‹ All racks</button>
        <input
          className="rack-title"
          autoFocus={!rack.name}
          value={rack.name}
          placeholder="Rack name, e.g. Amp Rack 1"
          aria-label="Rack name"
          onChange={(e) => patchRack({ name: e.target.value })}
        />
        <label className="inline-select">
          <span className="muted">Location</span>
          <input
            list="locations"
            value={rack.location}
            placeholder="e.g. Amp Room"
            onChange={(e) => patchRack({ location: e.target.value })}
          />
        </label>
        <label className="inline-select" title="Rack units. 1U is 1.75 in.">
          <span className="muted">Size</span>
          <input
            type="number"
            min="1"
            step="1"
            className={over ? 'rack-size invalid' : 'rack-size'}
            value={rack.size ?? ''}
            placeholder="12"
            onChange={(e) => patchRack({ size: parseRu(e.target.value) })}
          />
          <span className="muted">U</span>
        </label>
        <span className="spacer" />
        <button
          onClick={() => downloadRackPdf(show, rack)}
          title="Elevation with the parts list (and the flow, if Flow pages is on in Print → Rack Drawings), on landscape letter pages"
        >
          PDF
        </button>
        <button
          onClick={() => downloadRackSvg(show, rack, undefined, view)}
          disabled={view === 'flow' && !flow}
          title={`The ${view === 'flow' ? 'flow' : 'front and rear elevation'} as SVG`}
        >
          SVG
        </button>
        <button
          onClick={() => downloadRackDxf(show, rack, undefined, view)}
          disabled={view === 'flow' && !flow}
          title={`The ${view === 'flow' ? 'flow' : 'front and rear elevation'} as DXF, for CAD`}
        >
          DXF
        </button>
        <button className="danger" onClick={remove}>
          Delete rack
        </button>
      </div>

      <div className={view === 'flow' || patch ? 'rack-page-body wide' : 'rack-page-body'}>
        <div className="rack-layout">
          <div className="layout-head">
            <div className="segmented">
              <button className={view === 'elevation' ? 'active' : ''} onClick={() => setView((v) => ({ ...v, view: 'elevation' }))}>
                Elevation
              </button>
              <button className={view === 'flow' ? 'active' : ''} onClick={() => setView((v) => ({ ...v, view: 'flow' }))}>
                Flow
              </button>
            </div>
            <button
              className={patch ? 'toggle on' : 'toggle'}
              aria-pressed={patch}
              onClick={() => setView((v) => ({ ...v, patch: !v.patch }))}
              title={patch ? 'Hide the ports and go back to the plain drawing' : 'Show every port, and draw lines between them (P)'}
            >
              Patch
              {!patch && <kbd className="key">P</kbd>}
            </button>
            {view === 'elevation' ? (
              <button
                className={rack.locked ? 'toggle on' : 'toggle'}
                aria-pressed={rack.locked}
                onClick={() => patchRack({ locked: !rack.locked })}
                title={rack.locked ? 'Let the gear move again' : 'Keep the gear in the rack units it’s in, so nothing moves by mistake'}
              >
                {rack.locked ? 'Gear locked' : 'Lock gear'}
              </button>
            ) : (
              <>
                <button
                  className={rack.flow.locked ? 'toggle on' : 'toggle'}
                  aria-pressed={rack.flow.locked}
                  disabled={!drawing}
                  onClick={() => lockFlow(!rack.flow.locked)}
                  title={rack.flow.locked ? 'Let the boxes move again' : 'Keep the boxes where they are, so nothing moves by mistake'}
                >
                  {rack.flow.locked ? 'Boxes locked' : 'Lock boxes'}
                </button>
                <button disabled={rack.flow.locked || !drawing || (!patch && !arranged && !Object.keys(rack.flow.lines).length)} onClick={tidy} title="Lay the boxes out again, left to right by what feeds what">
                  Tidy up
                </button>
              </>
            )}
            {(patch || view === 'flow') && (
              <span className="zoom">
                <button className="icon" disabled={zoom <= ZOOMS[0]} onClick={() => step(-1)} aria-label="Smaller" title="Smaller">
                  −
                </button>
                <button className="icon" disabled={zoom >= ZOOMS[ZOOMS.length - 1]} onClick={() => step(1)} aria-label="Bigger" title="Bigger">
                  +
                </button>
              </span>
            )}
            {view === 'elevation' && (
              <span className={over || problems.size ? 'warn small' : 'muted small'}>
                {used}
                {rack.size ? ` of ${rack.size}` : ''}U used on the front
              </span>
            )}
          </div>
          {!drawing || !flowDrawn ? (
            <p className="muted small">
              {view === 'elevation'
                ? "Set the rack's size and add gear with rack sizes to draw it."
                : patch
                  ? 'Add gear to the rack to patch it.'
                  : "Nothing to draw yet. Turn on Patch to draw lines between this rack's gear, or link cable ends to it by typing a gear name (“Amp 1-A”)."}
            </p>
          ) : patch ? (
            <div className="patch-work">
              <div className="flow-scroll">
                <RackDrawing
                  drawing={flowDrawn}
                  label={`${rack.name} ${view === 'flow' ? 'flow' : 'elevation'}, to patch`}
                  scale={view === 'flow' ? [16 * zoom, 20 * zoom] : (flowDrawn.views.length > 1 ? 26 : 34) * zoom}
                  patching={patching}
                  {...(view === 'flow' ? { onArrange: rack.flow.locked ? undefined : slideBox } : moving)}
                />
              </div>
              <PatchPanel
                show={show}
                rack={rack}
                report={report}
                cords={lines.cords}
                exits={lines.exits}
                selected={selected}
                update={update}
                onSelect={setPicked}
                onPatch={() => setStarting({})}
                routing={
                  pickedLines.length > 0
                    ? {
                        routed: pickedLines.some((l) => l.route),
                        onSide: view === 'elevation' ? (side) => runPicked((l) => sideRoute(flowDrawn.views, RACK_WIDTH_IN, l.a, l.b, side)) : undefined,
                        onReset: () => runPicked(() => null),
                      }
                    : null
                }
                onOpenCable={onOpenCable}
                undrawn={view === 'elevation' ? listed.filter((g) => !placed.some((p) => p.gear.id === g.id)).length : 0}
              />
            </div>
          ) : view === 'flow' ? (
            <>
              <div className="flow-scroll">
                <RackDrawing
                  drawing={flowDrawn}
                  label={`${rack.name} flow`}
                  onOpenGear={openItem}
                  scale={20 * zoom}
                  onArrange={rack.flow.locked ? undefined : slideBox}
                />
              </div>
              <p className="muted small">
                How cables run in and out of the rack: between its gear, to its panels and steck slots, and out to each bundle's
                line. Arrows run from each cable's End A to End B. {rack.flow.locked ? 'Click' : 'Drag a box to move it; click'} one to
                open that gear.
              </p>
            </>
          ) : (
            <>
              <RackDrawing drawing={flowDrawn} label={`${rack.name} front and rear`} onOpenGear={openItem} {...moving} />
              <p className="muted small">
                {rack.locked
                  ? 'The gear is locked in place. '
                  : 'Drag a unit to move it; drop it in the other view to move it to those rails. '}
                U1 is at the bottom. From the rear, front-mounted gear shows as dashed backs and half-width gear swaps sides. Click a
                unit to open it.
              </p>
            </>
          )}
          {starting && (
            <PatchDialog
              show={show}
              rack={rack}
              report={report}
              start={starting}
              last={lastMade}
              update={update}
              onClose={() => setStarting(null)}
              onPatched={(ids, made) => {
                setPicked(ids)
                if (made) setLastMade(made)
              }}
            />
          )}
        </div>

        <div className="rack-contents">
          <h3>
            In this rack <span className="muted">({gear.reduce((n, g) => n + g.qty, 0)})</span>
          </h3>
          {gear.length === 0 ? (
            <p className="muted small">No gear in this rack yet.</p>
          ) : (
            <ol className="rack-units">
              {listed.map((g) => {
                const p = placed.find((x) => x.gear.id === g.id)
                const ru = gearRu(show, g)
                const half = isHalfWidth(show, g)
                const problem = problems.get(g.id)
                const detail = g.steck
                  ? steckSummary(g.steck)
                  : [
                      g.name.trim() ? makeAndModel(g) : '',
                      ru ? `${ru * g.qty}U${half ? ' half' : ''}` : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')
                const label = `${gearLabel(g)}${g.qty > 1 ? ` ×${g.qty}` : ''}`
                const move = (changes: Parameters<typeof setRackPosition>[2]) =>
                  update((s) => setRackPosition(s, g.id, changes))
                return (
                  <li key={g.id} className={problem ? 'rack-unit problem' : 'rack-unit'}>
                    <div className="ru-head">
                      <span className="ru-pos">{p ? (p.height > 1 ? `U${topOf(p)}–${p.bottom}` : `U${p.bottom}`) : '—'}</span>
                      <span className="link-name">
                        <button
                          className="link"
                          onClick={() => openItem(g.id)}
                          title={g.steck ? 'Go to this steck' : g.panel ? 'Open its cable' : 'Open in Gear'}
                        >
                          {label}
                        </button>
                        {detail && <span className="muted small"> · {detail}</span>}
                      </span>
                      <button
                        className="icon"
                        title="Take out of this rack"
                        onClick={() => update((s) => setGearRack(s, g.id, null))}
                        aria-label={`Take ${label} out of rack`}
                      >
                        ×
                      </button>
                    </div>
                    {ru ? (
                      <div className="ru-controls" title={rack.locked && g.rackU != null ? 'The gear is locked in place: Lock gear, over the drawing' : undefined}>
                        <label className="ru-u">
                          <span className="muted small">Bottom U</span>
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={g.rackU ?? ''}
                            disabled={rack.locked && g.rackU != null}
                            aria-label={`Bottom rack unit for ${label}`}
                            onChange={(e) => {
                              const u = Math.floor(Number(e.target.value))
                              move({ rackU: u >= 1 ? u : null })
                            }}
                          />
                        </label>
                        <button
                          className="icon"
                          disabled={rack.locked || g.rackU == null}
                          onClick={() => update((s) => nudgeGear(s, g.id, 1))}
                          aria-label={`Move ${label} up`}
                        >
                          ↑
                        </button>
                        <button
                          className="icon"
                          disabled={rack.locked || g.rackU == null || g.rackU <= 1}
                          onClick={() => update((s) => nudgeGear(s, g.id, -1))}
                          aria-label={`Move ${label} down`}
                        >
                          ↓
                        </button>
                        <select
                          value={g.rackSide}
                          disabled={rack.locked && g.rackU != null}
                          aria-label={`Rails for ${label}`}
                          onChange={(e) => move({ rackSide: e.target.value as RackSide })}
                        >
                          <option value="front">Front</option>
                          <option value="rear">Rear</option>
                        </select>
                        {half && (
                          <select
                            value={g.rackSlot ?? 'left'}
                            disabled={rack.locked && g.rackU != null}
                            aria-label={`Which half for ${label}`}
                            onChange={(e) => move({ rackSlot: e.target.value as RackSlot })}
                          >
                            <option value="left">Left half</option>
                            <option value="right">Right half</option>
                          </select>
                        )}
                        {g.rackU == null && (
                          <button className="small" onClick={() => update((s) => placeGear(s, g.id))}>
                            Place
                          </button>
                        )}
                      </div>
                    ) : (
                      <p className="muted small ru-note">No rack size yet, so it isn't drawn. Set its RU on the unit.</p>
                    )}
                    {problem && <p className="warn small ru-note">⚠ {problem}</p>}
                  </li>
                )
              })}
            </ol>
          )}
          <div className="link-controls">
            <button
              className="primary"
              onClick={() => setPicking(true)}
              disabled={otherGear.length === 0}
              title="Pick several: click, Shift-click a range, or drag down the list"
            >
              Add gear…
            </button>
            <button onClick={addNewGear}>+ New gear</button>
            <button onClick={addSteck}>+ Add steck rail</button>
          </div>
          {picking && (
            <GearPickerDialog
              show={show}
              rack={rack}
              onCancel={() => setPicking(false)}
              onAdd={(ids) => {
                // Placed one after another, top down, in the order they were listed.
                update((s) => ids.reduce((acc, id) => setGearRack(acc, id, rack.id), s))
                setPicking(false)
              }}
            />
          )}

          <div className="section-head">
            <h3>
              Steck rails <span className="muted">({stecks.length})</span>
            </h3>
            <button onClick={addSteck}>+ Add steck rail</button>
          </div>
          <p className="muted small">
            {stecks.length === 0
              ? "Steck rails are where this rack's cables meet the ones that run out to the rest of the world. Add a rail, give it a size, and place cable ends marked Steck in its four quarters."
              : 'Place cable ends marked Steck in each quarter. A tail fills a quarter; connectors share one, two per rack unit of rail (an NL8 takes two spaces).'}
            {waiting > 0 && ` ${waiting} end${waiting === 1 ? ' is' : 's are'} marked Steck and not on a rail yet.`}
          </p>
          {stecks.map((steck) => (
            <SteckRail key={steck.id} show={show} steck={steck} report={report} update={update} onOpenCable={onOpenCable} />
          ))}

          {panels.length > 0 && (
            <>
              <h3>
                Panels <span className="muted">({panels.length})</span>
              </h3>
              <p className="muted small">Open one to plug interconnects into its connectors.</p>
              {panels.map((panel) => (
                <RackPanel key={panel.id} show={show} panel={panel} report={report} update={update} onOpenCable={onOpenCable} />
              ))}
            </>
          )}

          <div className="section-head">
            <h3>
              Interconnects <span className="muted">({cables.length})</span>
            </h3>
            <button onClick={() => setStarting({})} title="Patch two of this rack's ports together">
              New patch…
            </button>
          </div>

          {cables.length === 0 ? (
            <p className="muted">No interconnects in this rack yet.</p>
          ) : (
            <div className="bundle-cables">
              {cables.map((cable) => {
                const type = typeById(show, cable.typeId)
                const tails = visibleTails(show, cable)
                const named = tails.filter((t) => t.name.trim()).length
                const route = [cable.from, cable.to].filter(Boolean).join(' → ')
                return (
                  <div key={cable.id} className="bundle-cable">
                    <div className="bc-head">
                      <button className="link" onClick={() => onOpenCable(cable.id)} title="Open in Cables">
                        {cable.color && <span className="dot" style={{ background: cable.color }} />}
                        {cable.name || 'Unnamed'}
                      </button>
                      <span className="spacer" />
                      <span className="nowrap">{describeLength(cable) || 'No length'}</span>
                      <button
                        className="icon"
                        title="Remove from rack"
                        aria-label={`Remove ${cable.name || 'cable'} from rack`}
                        onClick={() => setCableRack(cable.id, false)}
                      >
                        ×
                      </button>
                    </div>
                    <div className="muted small">
                      {type?.name ?? 'Missing type'}
                      {route && ` · ${route}`}
                      {tails.length > 1 && ` · ${named}/${tails.length} channels named`}
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          <select
            className="add-to-bundle"
            value=""
            onChange={(e) => e.target.value && setCableRack(e.target.value, true)}
            disabled={others.length === 0}
          >
            <option value="">Add interconnect to rack…</option>
            {others.map((c) => {
              const current = c.deployment === 'interconnect' ? rackById(show, c.rackId) : undefined
              const note =
                c.deployment !== 'interconnect'
                  ? ' (becomes an interconnect)'
                  : current
                    ? ` (moves from ${current.name || 'another rack'})`
                    : ' (no rack yet)'
              return (
                <option key={c.id} value={c.id}>
                  {c.name || 'Unnamed'}
                  {note}
                </option>
              )
            })}
          </select>

          <label className="field">
            <span>Notes</span>
            <textarea rows={3} value={rack.notes} onChange={(e) => patchRack({ notes: e.target.value })} />
          </label>
        </div>
      </div>

    </section>
  )
}
