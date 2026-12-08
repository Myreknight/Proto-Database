import { useMemo, useState } from 'react'
import type { Update } from '../App'
import { parseRu } from '../csv'
import { rackDrawing } from '../drawing'
import { defaultListId, gearLabel, gearRu, newGear, patchReport, rackGear, rackRu } from '../gear'
import { rackFlow } from '../flow'
import { fieldKeys } from '../keyboard'
import { downloadRackDxf, downloadRackPdf, downloadRackSvg, type RackView } from '../rackExport'
import {
  isHalfWidth,
  nudgeGear,
  placedIn,
  placeGear,
  rackProblems,
  setGearRack,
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
import type { Rack, RackSide, RackSlot, Show } from '../types'
import { GearPickerDialog } from './GearPickerDialog'
import { SteckRail } from './SteckRail'
import { RackPanel } from './RackPanel'
import { RackDrawing } from './RackDrawing'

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

export function RackPage({ show, rack, update, onClose, onOpenCable, onOpenGear }: Props) {
  const [picking, setPicking] = useState(false)
  const [{ view }, setView] = useViewSetting<{ view: RackView }>(VIEW_KEY, { view: 'elevation' })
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
  // Listed top to bottom by where they sit; gear with no spot yet comes last.
  const listed = [...gear].sort((a, b) => {
    const pa = placed.find((p) => p.gear.id === a.id)
    const pb = placed.find((p) => p.gear.id === b.id)
    if (!pa || !pb) return (pa ? 0 : 1) - (pb ? 0 : 1)
    return topOf(pb) - topOf(pa) || (pa.side === 'front' ? 0 : 1) - (pb.side === 'front' ? 0 : 1)
  })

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

      <div className={view === 'flow' ? 'rack-page-body wide' : 'rack-page-body'}>
        <div className="rack-layout">
          <div className="layout-head">
            <div className="segmented">
              <button className={view === 'elevation' ? 'active' : ''} onClick={() => setView({ view: 'elevation' })}>
                Elevation
              </button>
              <button className={view === 'flow' ? 'active' : ''} onClick={() => setView({ view: 'flow' })}>
                Flow
              </button>
            </div>
            {view === 'elevation' && (
              <span className={over || problems.size ? 'warn small' : 'muted small'}>
                {used}
                {rack.size ? ` of ${rack.size}` : ''}U used on the front
              </span>
            )}
          </div>
          {view === 'flow' ? (
            flow ? (
              <>
                <div className="flow-scroll">
                  <RackDrawing drawing={flow} label={`${rack.name} flow`} onOpenGear={openItem} scale={20} />
                </div>
                <p className="muted small">
                  How cables run in and out of the rack: between its gear, to its panels and steck slots, and out to each
                  bundle's line. Arrows run from each cable's End A to End B. Click a box to open that gear.
                </p>
              </>
            ) : (
              <p className="muted small">
                Nothing to draw yet. Link cable ends and patch cells to this rack's gear (start them with a gear name,
                like “Amp 1-A”), or mount cable ends on its steck rails.
              </p>
            )
          ) : placed.length > 0 || rack.size ? (
            <RackDrawing
              drawing={rackDrawing(show, rack)}
              label={`${rack.name} front and rear`}
              onOpenGear={openItem}
              onMove={(id, spot) => update((s) => setRackPosition(s, id, spot))}
              checkDrop={(id, spot) => rackProblems(setRackPosition(show, id, spot), rack).get(id) ?? null}
            />
          ) : (
            <p className="muted small">Set the rack's size and add gear with rack sizes to draw it.</p>
          )}
          {view === 'elevation' && (
            <p className="muted small">
              Drag a unit to move it; drop it in the other view to move it to those rails. U1 is at the bottom. From the
              rear, front-mounted gear shows as dashed backs and half-width gear swaps sides. Click a unit to open it.
            </p>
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
                      <div className="ru-controls">
                        <label className="ru-u">
                          <span className="muted small">Bottom U</span>
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={g.rackU ?? ''}
                            aria-label={`Bottom rack unit for ${label}`}
                            onChange={(e) => {
                              const u = Math.floor(Number(e.target.value))
                              move({ rackU: u >= 1 ? u : null })
                            }}
                          />
                        </label>
                        <button
                          className="icon"
                          disabled={g.rackU == null}
                          onClick={() => update((s) => nudgeGear(s, g.id, 1))}
                          aria-label={`Move ${label} up`}
                        >
                          ↑
                        </button>
                        <button
                          className="icon"
                          disabled={g.rackU == null || g.rackU <= 1}
                          onClick={() => update((s) => nudgeGear(s, g.id, -1))}
                          aria-label={`Move ${label} down`}
                        >
                          ↓
                        </button>
                        <select
                          value={g.rackSide}
                          aria-label={`Rails for ${label}`}
                          onChange={(e) => move({ rackSide: e.target.value as RackSide })}
                        >
                          <option value="front">Front</option>
                          <option value="rear">Rear</option>
                        </select>
                        {half && (
                          <select
                            value={g.rackSlot ?? 'left'}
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

          <h3>
            Interconnects <span className="muted">({cables.length})</span>
          </h3>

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
