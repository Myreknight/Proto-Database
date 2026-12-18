import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { Update } from '../App'
import {
  addExtension,
  bundleById,
  bundleLengthMismatch,
  duplicateCable,
  ensureRack,
  joinBundle,
  joinRack,
  linkCable,
  linkedCables,
  matchChannels,
  matchNames,
  moveInLink,
  newCable,
  rackById,
  renameCable,
  setCableColor,
  setChannels,
  unlinkCable,
  steckMount,
  type TailField,
  typeById,
  visibleTails,
  withType,
} from '../show'
import { DEPLOYMENTS, type Cable, type Deployment, type Show } from '../types'
import { CABLE_COLORS, colorName } from '../colors'
import { categoryById, fieldKey, gearLabel, patchSeries, renamePanelLinks, type PatchPoint, type PatchReport } from '../gear'
import { fieldKeys } from '../keyboard'
import { panelAt, panelId, panelPlace, panelRack } from '../panels'
import { farEnd } from '../patching'
import { continueSeries, textSeries } from '../ports'
import { setPanelRack, setTail } from '../racking'
import { channelText, connectorsAt, runTypes, tailAt, tailsFor, tailSummary, takesTails, type End } from '../tails'
import { useViewSetting } from '../viewSettings'
import { Fold } from './Fold'
import { ExtensionDialog, PromptDialog } from './PromptDialog'
import { RackSelect } from './RackSelect'

interface Props {
  show: Show
  cable: Cable
  update: Update
  onClose: () => void
  onSelect: (id: string | null) => void
  onOpenGear: (id: string) => void
  onOpenTails: (typeId: string) => void
  patches: PatchReport
}

// Which of More details are open. They stay that way from cable to cable.
const FOLDS_KEY = 'proto-database:cable-folds'
const FOLDS = { color: false, linked: false, extensions: false, channels: false, notes: false }

export function CableEditor({ show, cable, update, onClose, onSelect, onOpenGear, onOpenTails, patches }: Props) {
  const [extending, setExtending] = useState(false)
  const [folds, setFolds] = useViewSetting(FOLDS_KEY, FOLDS)
  const fold = (key: keyof typeof FOLDS) => ({ open: folds[key], onToggle: () => setFolds((f) => ({ ...f, [key]: !f[key] })) })
  // Naming a rack: the interconnect's, or the one an end's panel is in.
  const [askingRack, setAskingRack] = useState<'cable' | End | null>(null)
  // Spreadsheet-style range in one channel column: anchor is where it started, focus where it ends.
  const [sel, setSel] = useState<{ field: TailField; anchor: number; focus: number } | null>(null)
  // Dragging the fill handle (the square at the selection's bottom corner): the cells it
  // starts from and the row it has reached.
  const [fill, setFill] = useState<{ field: TailField; lo: number; hi: number; to: number } | null>(null)
  // The names, as typing in the name starts, of the cables it renames.
  const namesAtFocus = useRef<Pick<Cable, 'id' | 'name'>[]>([])
  // A steck end just checked: its rail-and-slot field takes focus once it's drawn.
  const focusSteck = useRef<'A' | 'B' | null>(null)
  useEffect(() => {
    if (!focusSteck.current) return
    document.querySelector<HTMLInputElement>(`[aria-label="Steck rail and slot for End ${focusSteck.current}"]`)?.focus()
    focusSteck.current = null
  })
  const type = typeById(show, cable.typeId)
  const tails = visibleTails(show, cable)
  const types = runTypes(show)
  const fitting = tailsFor(show, cable.typeId)
  const lengthListId = `lengths-${cable.id}`
  // Ends and patch cells that start with a gear name link to that gear (and its port).
  const pointAt = (field: string) => patches.byField.get(fieldKey(cable.id, field))
  const linkedTo = (p: PatchPoint) =>
    [gearLabel(p.gear), p.gear.panel && p.port ? panelPlace(show, p.gear, p.port) : p.port].filter(Boolean).join(' · ')
  const openTitle = (p: PatchPoint) => (p.gear.panel || p.gear.steck ? 'Open its rack' : 'Open in Gear')
  const pointClass = (p: PatchPoint | undefined) => (p ? (p.issue ? 'linked port-issue' : 'linked') : '')
  const pointTitle = (p: PatchPoint | undefined) => {
    if (!p) return undefined
    if (p.issue) return `⚠ ${p.issue}`
    const category = categoryById(show, p.gear.categoryId)?.name
    return `Linked to ${linkedTo(p)}${category ? ` (${category})` : ''}`
  }

  const patch = (fn: (c: Cable, s: Show) => Cable) =>
    update((s) => ({ ...s, cables: s.cables.map((c) => (c.id === cable.id ? fn(c, s) : c)) }))

  const setCells = (field: TailField, rows: number[], values: string[]) => update((s) => setChannels(s, cable.id, field, rows, values))

  // After a change to what channels it has, they take the names its linked cables have.
  const sameNames = show.info.sameNames
  const withNames = (s: Show) => (s.info.sameNames ? matchChannels(s, cable.id) : s)

  // Switching to interconnect asks which rack it's in. The rack is kept if the cable
  // is switched away and back, so nothing is lost.
  const setDeployment = (deployment: Deployment) => {
    patch((c) =>
      deployment === 'bundled' ? { ...c, deployment } : { ...c, deployment, bundleId: null, flagEnd: null },
    )
    if (deployment === 'interconnect') setAskingRack('cable')
  }

  // Picks a rack by name, adding it to the show's racks if it's new.
  const setRackByName = (name: string) =>
    update((s) => {
      const { show: next, rackId } = ensureRack(s, name)
      if (askingRack === 'A' || askingRack === 'B') return setPanelRack(next, cable.id, askingRack, rackId)
      return { ...next, cables: next.cables.map((c) => (c.id === cable.id ? joinRack(c, rackId) : c)) }
    })

  // "End A · Amp Room": End A is always the cable's From, End B its To.
  const endLabel = (prefix: string, end: 'A' | 'B') => {
    const where = (end === 'A' ? cable.from : cable.to).trim()
    return where ? `${prefix} · ${where}` : prefix
  }

  const rack = rackById(show, cable.rackId)
  const rackNames = show.racks.map((r) => r.name).filter(Boolean)

  const setBundle = (bundleId: string | null) =>
    patch((c, s) => {
      const bundle = bundleById(s, bundleId)
      return bundle ? joinBundle(c, bundle) : { ...c, bundleId: null, flagEnd: null }
    })

  const mismatch = bundleLengthMismatch(show, cable)

  // Its own length goes with the details; pieces added to it are under Length extensions.
  const [main, ...extensions] = cable.segments

  const setSegmentLength = (segmentId: string, value: string) =>
    patch((c) => ({
      ...c,
      segments: c.segments.map((g) =>
        g.id === segmentId ? { ...g, length: value === '' ? null : Math.max(0, Number(value)) } : g,
      ),
    }))

  const removeSegment = (segmentId: string) =>
    patch((c) => ({ ...c, segments: c.segments.filter((g) => g.id !== segmentId) }))

  const focusTail = (field: TailField, index: number) =>
    document.querySelector<HTMLInputElement>(`[data-tail="${field}-${index}"]`)?.focus()

  // Patch cells follow the connectors on each end, not the channels, and fill from the
  // top: an NL8 with 2x NL4 on End A has Patch A cells on rows 1–2 only (one per NL4),
  // while 4x NL2 on End B fills rows 1–4. Names stay one per channel.
  const connectors = { patchA: connectorsAt(show, cable, 'A'), patchB: connectorsAt(show, cable, 'B') }
  const countA = connectors.patchA.length
  const countB = connectors.patchB.length
  const countOf = (field: TailField) => (field === 'patchA' ? countA : field === 'patchB' ? countB : tails.length)
  // The rows a column's cells sit on, from one row onward (optionally stopping at another).
  const cellRows = (field: TailField, from: number, to = countOf(field) - 1) => {
    const rows: number[] = []
    for (let r = from; r <= Math.min(to, countOf(field) - 1); r++) rows.push(r)
    return rows
  }
  // A cell's hint says which channels its connector carries, when that's several, and what
  // it is, on an end with more than one kind.
  // On a panel, the cable plugged into it, and where that goes.
  const patchHint = (field: 'patchA' | 'patchB', i: number, example: string) => {
    const on = connectors[field]
    const plugged = patches.byGear.get(panelId(cable.id, field === 'patchA' ? 'A' : 'B'))?.find((p) => p.port === `${i + 1}`)
    if (plugged) return [plugged.cable.name || 'Unnamed', farEnd(show, plugged)].filter(Boolean).join(' → ')
    const hint = [
      on.some((c) => c.connector !== on[0].connector) ? on[i].connector : '',
      on.length > 1 && on.some((c) => c.channels > 1) ? `Ch ${channelText(on[i])}` : '',
    ].filter(Boolean)
    return hint.length ? hint.join(' · ') : i === 0 ? example : ''
  }

  const range = sel ? { lo: Math.min(sel.anchor, sel.focus), hi: Math.max(sel.anchor, sel.focus) } : null
  const multi = !!range && range.hi > range.lo
  const inRange = (field: TailField, i: number) => !!sel && sel.field === field && !!range && i >= range.lo && i <= range.hi

  // Writes one value into every selected cell, or a list of values down from the top of the selection.
  const fillRange = (values: string[]) => {
    if (!sel || !range) return
    const selected = cellRows(sel.field, range.lo, range.hi)
    const rows = values.length === 1 ? selected : cellRows(sel.field, range.lo).slice(0, Math.max(selected.length, values.length))
    const list = values.length === 1 ? Array(rows.length).fill(values[0]) : values
    setCells(sel.field, rows, list)
  }

  // ⌘D: fills the selection down from its top cell, stepping through the unit's ports
  // ("SB-SL · In 1" → In 2, In 3…) or counting up ("Ch 1" → Ch 2…).
  const fillSeries = () => {
    if (!sel || !range) return
    const rows = cellRows(sel.field, range.lo, range.hi)
    if (rows.length < 2) return
    const values = patchSeries(show, cable, tails[rows[0]][sel.field], rows.length)
    setCells(sel.field, rows, values)
  }

  const rangeText = () =>
    sel && range ? cellRows(sel.field, range.lo, range.hi).map((r) => tails[r][sel.field]).join('\n') : ''

  const moveTo = (field: TailField, index: number, extend: boolean) => {
    if (index < 0 || index >= countOf(field)) return
    setSel((prev) =>
      extend && prev?.field === field ? { ...prev, focus: index } : { field, anchor: index, focus: index },
    )
    focusTail(field, index)
  }

  // What dragging the fill handle from rows lo–hi down to row `to` writes: the series
  // those cells start, carried on (counting up, stepping through a device's ports, or a
  // steady step between several), like a spreadsheet's fill handle.
  const fillValues = (field: TailField, lo: number, hi: number, to: number) => {
    const seeds = cellRows(field, lo, hi).map((r) => tails[r][field])
    const rows = cellRows(field, hi + 1, to)
    const single = field === 'name' ? textSeries : (text: string, n: number) => patchSeries(show, cable, text, n)
    return { rows, values: continueSeries(seeds, rows.length, single) }
  }

  // The lowest row in a column whose cell starts above the pointer.
  const rowAtPointer = (field: TailField, clientY: number, from: number) => {
    let row = from
    document.querySelectorAll<HTMLInputElement>(`[data-tail^="${field}-"]`).forEach((el) => {
      const i = Number(el.dataset.tail!.slice(field.length + 1))
      if (i > row && clientY >= el.getBoundingClientRect().top) row = i
    })
    return row
  }

  const fillHandle = (field: TailField) => (
    <span
      className="fill-handle"
      title="Drag down to fill: counts up, or steps through the device's ports"
      // Keeps focus (and the selection) in the cell while dragging.
      onMouseDown={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        if (e.button !== 0 || !range) return
        e.preventDefault()
        try {
          e.currentTarget.setPointerCapture(e.pointerId)
        } catch {
          // Not a capturable pointer.
        }
        setFill({ field, lo: range.lo, hi: range.hi, to: range.hi })
      }}
      onPointerMove={(e) => {
        if (!fill) return
        const to = rowAtPointer(fill.field, e.clientY, fill.hi)
        if (to !== fill.to) setFill({ ...fill, to })
      }}
      onPointerUp={() => {
        if (!fill) return
        if (fill.to > fill.hi) {
          const { rows, values } = fillValues(fill.field, fill.lo, fill.hi, fill.to)
          setCells(fill.field, rows, values)
          setSel({ field: fill.field, anchor: fill.lo, focus: fill.to })
        }
        setFill(null)
      }}
      onPointerCancel={() => setFill(null)}
    />
  )

  const tailInput = (field: TailField, i: number, placeholder: string) => {
    const point = field !== 'name' ? pointAt(`${field}-${i}`) : undefined
    // The handle sits on the selection's bottom cell, and stays put while it's dragged.
    const handle = fill ? fill.field === field && i === fill.hi : sel?.field === field && range?.hi === i
    const filling = !!fill && fill.field === field && i > fill.hi && i <= fill.to
    return (
      <>
        <input
          data-tail={`${field}-${i}`}
          className={[multi && inRange(field, i) ? 'in-range' : '', filling ? 'fill-preview' : '', pointClass(point)].filter(Boolean).join(' ') || undefined}
          title={pointTitle(point)}
          list={field !== 'name' ? 'patch-points' : undefined}
          value={tails[i][field]}
          placeholder={placeholder}
          onMouseDown={(e) => {
            // Shift-click extends down the column instead of selecting text.
            if (e.shiftKey && sel?.field === field) {
              e.preventDefault()
              moveTo(field, i, true)
            } else {
              setSel({ field, anchor: i, focus: i })
            }
          }}
          onFocus={() =>
            setSel((prev) =>
              prev?.field === field && i >= Math.min(prev.anchor, prev.focus) && i <= Math.max(prev.anchor, prev.focus)
                ? prev
                : { field, anchor: i, focus: i },
            )
          }
          onChange={(e) => {
            setSel({ field, anchor: i, focus: i })
            setCells(field, [i], [e.target.value])
          }}
          onPaste={(e) => {
            const lines = e.clipboardData.getData('text').split(/\r?\n/)
            if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop()
            if (!multi && lines.length < 2) return
            e.preventDefault()
            if (multi) fillRange(lines.map((l) => l.trim()))
            else setCells(field, cellRows(field, i), lines.map((l) => l.trim()))
          }}
          onCopy={(e) => {
            if (!multi) return
            e.preventDefault()
            e.clipboardData.setData('text/plain', rangeText())
          }}
          onCut={(e) => {
            if (!multi) return
            e.preventDefault()
            e.clipboardData.setData('text/plain', rangeText())
            fillRange([''])
          }}
          onKeyDown={(e) => {
            if (multi && (e.key === 'Delete' || e.key === 'Backspace')) {
              e.preventDefault()
              fillRange([''])
            } else if (multi && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'd') {
              e.preventDefault()
              fillSeries()
            } else if (e.key === 'Escape') {
              if (multi) setSel({ field, anchor: i, focus: i })
              else e.currentTarget.blur()
            } else if (e.shiftKey && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
              e.preventDefault()
              const from = sel?.field === field ? sel.focus : i
              moveTo(field, from + (e.key === 'ArrowDown' ? 1 : -1), true)
            } else if (e.key === 'Enter' || e.key === 'ArrowDown') {
              moveTo(field, i + 1, false)
            } else if (e.key === 'ArrowUp') {
              moveTo(field, i - 1, false)
            }
          }}
        />
        {handle && fillHandle(field)}
      </>
    )
  }

  // Under an end's From/To field: the gear (and port) it plugs into, if its text names one.
  const endGear = (field: 'from' | 'to') => {
    const p = pointAt(field)
    if (!p) return null
    const category = categoryById(show, p.gear.categoryId)?.name
    return (
      <>
        <button type="button" className="gear-link" onClick={() => onOpenGear(p.gear.id)} title={openTitle(p)}>
          Linked to {linkedTo(p)}
          {category && <span className="muted"> · {category}</span>}
        </button>
        {p.issue && <span className="flag small port-flag">⚠ {p.issue}</span>}
      </>
    )
  }

  // Counted on the Channels heading, so they show while it's folded.
  const patchIssues = tails.filter((_, i) => pointAt(`patchA-${i}`)?.issue || pointAt(`patchB-${i}`)?.issue).length

  const remove = () => {
    if (!confirm(`Delete ${cable.name || 'this cable'}?`)) return
    update((s) => ({ ...s, cables: s.cables.filter((c) => c.id !== cable.id) }))
    onClose()
  }

  const setColor = (color: string | null) => update((s) => setCableColor(s, cable.id, color))

  // The swatch that takes the tab stop: the cable's color, or No color (a custom color
  // that isn't one of the swatches leaves it on No color).
  const swatchIndex = cable.color ? CABLE_COLORS.findIndex((c) => c.hex === cable.color?.toLowerCase()) + 1 : 0
  const swatchKeys = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
    if (!step) return
    e.preventDefault()
    const count = CABLE_COLORS.length + 1
    const next = (Math.max(0, swatchIndex) + step + count) % count
    setColor(next === 0 ? null : CABLE_COLORS[next - 1].hex)
    e.currentTarget.querySelector<HTMLElement>(`[data-swatch="${next}"]`)?.focus()
  }

  // The path this cable is part of, and what it says about where each piece runs.
  const path = linkedCables(show, cable)
  const where = (c: typeof cable) => {
    const rackName = c.deployment === 'interconnect' ? rackById(show, c.rackId)?.name : undefined
    const bundleName = bundleById(show, c.bundleId)?.name
    return rackName ? `Rack · ${rackName}` : bundleName ? `Bundle · ${bundleName}` : [c.from, c.to].filter(Boolean).join(' → ')
  }
  const linkable = show.cables.filter((c) => c.id !== cable.id && !path.some((p) => p.id === c.id))

  // After some cables are renamed, what plugs into their panels goes along.
  const renamed = (was: Pick<Cable, 'id' | 'name'>[], next: Show) => was.reduce((s, c) => renamePanelLinks(s, c.id, c.name), next)

  // It takes this cable's name.
  const addLinked = (otherId: string) =>
    update((s) => renamed(s.cables.filter((c) => c.id === otherId || path.some((p) => p.id === c.id)), linkCable(s, cable.id, otherId)))

  // A fresh cable of the same type that joins this path, opened in the editor.
  const newLinked = () => {
    const created = newCable(show, { typeId: cable.typeId, name: cable.name, color: cable.color })
    update((s) => linkCable({ ...s, cables: [...s.cables, created] }, cable.id, created.id))
    onSelect(created.id)
  }

  const applyNameToLinked = () =>
    update((s) => {
      const ids = new Set(path.map((c) => c.id))
      const next = sameNames ? matchNames(s, cable.id) : { ...s, cables: s.cables.map((c) => (ids.has(c.id) ? { ...c, name: cable.name } : c)) }
      return renamed(s.cables.filter((c) => ids.has(c.id)), next)
    })

  const duplicate = () => {
    const copy = duplicateCable(cable)
    update((s) => ({ ...s, cables: [...s.cables, copy] }))
    onSelect(copy.id)
  }

  return (
    <aside className="editor">
      <div className="editor-head">
        <div>
          <span className="kicker">Cable editor</span>
          <h2>{cable.name || 'Unnamed cable'}</h2>
        </div>
        <button className="icon" onClick={onClose} aria-label="Close editor">
          ×
        </button>
      </div>

      <div className="editor-body" onKeyDown={fieldKeys}>
        <h3>Cable details</h3>
        <label className="field">
          <span>Cable name</span>
          <input
            autoFocus={!cable.name}
            value={cable.name}
            placeholder="e.g. Speaker Main"
            onFocus={() => (namesAtFocus.current = sameNames && path.length ? path : [cable])}
            onBlur={() => {
              const was = namesAtFocus.current
              namesAtFocus.current = []
              if (was.some((c) => c.id === cable.id && c.name.trim() !== cable.name.trim())) update((s) => renamed(was, s))
            }}
            onChange={(e) => update((s) => renameCable(s, cable.id, e.target.value))}
          />
        </label>

        <label className="field">
          <span>Type</span>
          <select value={cable.typeId} onChange={(e) => update((s) => withNames({ ...s, cables: s.cables.map((c) => (c.id === cable.id ? withType(s, c, e.target.value) : c)) }))}>
            {!type && <option value={cable.typeId}>Missing type</option>}
            {(['Trunk', 'Cable'] as const).map((part) => (
              <optgroup key={part} label={part === 'Trunk' ? 'Trunks (take tails)' : 'Cables'}>
                {types
                  .filter((t) => t.part === part)
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
          {type && (
            <small className="muted">
              {type.endA} → {type.endB}
            </small>
          )}
        </label>

        <div className="run-row">
          <label className="field">
            <span>Deployment</span>
            <select value={cable.deployment} onChange={(e) => setDeployment(e.target.value as Deployment)}>
              {DEPLOYMENTS.map((d) => (
                <option key={d} value={d}>
                  {d[0].toUpperCase() + d.slice(1)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>From (End A)</span>
            <input
              list="cable-ends"
              className={pointClass(pointAt('from')) || undefined}
              value={cable.from}
              title={cable.from || undefined}
              placeholder="e.g. Amp Room"
              onChange={(e) => patch((c) => ({ ...c, from: e.target.value }))}
            />
            {endGear('from')}
          </label>
          <label className="field">
            <span>To (End B)</span>
            <input
              list="cable-ends"
              className={pointClass(pointAt('to')) || undefined}
              value={cable.to}
              title={cable.to || undefined}
              placeholder="e.g. Box Boom HL"
              onChange={(e) => patch((c) => ({ ...c, to: e.target.value }))}
            />
            {endGear('to')}
          </label>
          {(['A', 'B'] as const).map((end) => {
            const key = end === 'A' ? 'steckA' : 'steckB'
            const atKey = end === 'A' ? 'steckAAt' : 'steckBAt'
            const point = pointAt(`steck${end}`)
            const steckRack = point ? rackById(show, point.gear.rackId) : undefined
            return (
              <div key={end} className={`steck-end end-${end}`}>
                <label className="check inline small" title="This end mounts in a steck; prints a steck label">
                  <input
                    type="checkbox"
                    aria-label={`Steck, End ${end}`}
                    checked={cable[key]}
                    onChange={(e) => {
                      const on = e.target.checked
                      patch((c) => ({ ...c, [key]: on }))
                      // Checking it opens the rail-and-slot field; go straight there.
                      if (on) focusSteck.current = end
                    }}
                  />
                  <span>Steck</span>
                </label>
                {cable[key] && (
                  <>
                    <input
                      // A tail fills a whole slot; an interconnect takes its inside, any
                      // other cable its outside.
                      list={
                        steckMount(show, cable, end).tail
                          ? 'steck-slots'
                          : cable.deployment === 'interconnect'
                            ? 'steck-slots-inside'
                            : 'steck-slots-outside'
                      }
                      className={pointClass(point) || undefined}
                      title={pointTitle(point) ?? 'Rail and quarter'}
                      value={cable[atKey]}
                      placeholder="e.g. SR 1 · 3"
                      aria-label={`Steck rail and slot for End ${end}`}
                      onChange={(e) => patch((c) => ({ ...c, [atKey]: e.target.value }))}
                    />
                    {point && (
                      <button type="button" className="gear-link" onClick={() => onOpenGear(point.gear.id)} title={openTitle(point)}>
                        {linkedTo(point)}
                        {steckRack && <span className="muted"> · {steckRack.name || 'Unnamed rack'}</span>}
                      </button>
                    )}
                    {point?.issue && <span className="flag small port-flag">⚠ {point.issue}</span>}
                  </>
                )}
              </div>
            )
          })}
        </div>

        {takesTails(show, cable) && (
          <>
            <div className="row2">
              {(['A', 'B'] as const).map((end) => {
                const tail = tailAt(show, cable, end)
                const label = endLabel(`End ${end} tail`, end)
                const racked = panelRack(show, cable, end)
                return (
                  <div key={end}>
                    <label className="field">
                      <span className="clip-label" title={label}>
                        {label}
                      </span>
                      <select value={tail?.id ?? ''} onChange={(e) => update((s) => withNames(setTail(s, cable.id, end, e.target.value || null)))}>
                        <option value="">None</option>
                        {/* One that's on already stays, even if it no longer fits. */}
                        {tail && !fitting.includes(tail) && <option value={tail.id}>{tail.name}</option>}
                        {fitting.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.name}
                          </option>
                        ))}
                      </select>
                      {tail && <small className="muted">{tailSummary(tail)}</small>}
                    </label>
                    {panelAt(show, cable, end) && (
                      <label className="field">
                        <span>
                          Panel's rack
                          {racked && (
                            <>
                              {' · '}
                              <button type="button" className="link small" onClick={() => onOpenGear(panelId(cable.id, end))}>
                                Open rack
                              </button>
                            </>
                          )}
                        </span>
                        <RackSelect
                          racks={show.racks}
                          value={racked?.id ?? null}
                          none="Not in a rack"
                          onPick={(rackId) => update((s) => setPanelRack(s, cable.id, end, rackId))}
                          onNew={() => setAskingRack(end)}
                        />
                      </label>
                    )}
                  </div>
                )
              })}
            </div>
            {!fitting.length && (
              <p className="muted small">
                No tails fit {type?.name || 'this type'} yet.{' '}
                <button type="button" className="link" onClick={() => onOpenTails(cable.typeId)}>
                  Add one on the Tails tab
                </button>
              </p>
            )}
          </>
        )}

        <div className="length-row">
          <label className="field">
            <span>Length</span>
            <div className="with-unit">
              <input
                type="number"
                min="0"
                step="any"
                list={lengthListId}
                value={main?.length ?? ''}
                onChange={(e) => main && setSegmentLength(main.id, e.target.value)}
              />
              <span className="muted">ft</span>
            </div>
          </label>
          {cable.deployment === 'interconnect' && (
            <label className="field">
              <span>Rack</span>
              <RackSelect
                racks={show.racks}
                value={cable.rackId}
                none={show.racks.length ? 'Choose…' : 'No racks yet'}
                onPick={(rackId) => patch((c) => joinRack(c, rackId))}
                onNew={() => setAskingRack('cable')}
              />
            </label>
          )}
          {cable.deployment === 'bundled' && (
            <label className="field">
              <span>Bundle</span>
              <select value={cable.bundleId ?? ''} onChange={(e) => setBundle(e.target.value || null)}>
                <option value="">{show.bundles.length ? 'Choose…' : 'No bundles yet'}</option>
                {show.bundles.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name || 'Unnamed bundle'}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <datalist id={lengthListId}>
          {type?.lengths.map((n) => <option key={n} value={n} />)}
        </datalist>
        {mismatch && (
          <p className="flag">
            ⚠ Doesn't match {mismatch.name || 'its bundle'}, which is {mismatch.length}'.
          </p>
        )}

        <h3>More details</h3>
        <div className="folds">
          <Fold
            title="Color code"
            note={
              cable.color ? (
                <>
                  <span className="dot" style={{ background: cable.color }} />
                  {colorName(cable.color)}
                </>
              ) : (
                'None'
              )
            }
            {...fold('color')}
          >
            {/* One tab stop: arrow keys pick a color, like radio buttons. */}
            <div className="swatches" role="radiogroup" aria-label="Color code" onKeyDown={swatchKeys}>
              <button
                className={cable.color ? 'swatch none' : 'swatch none active'}
                title="No color"
                aria-label="No color"
                role="radio"
                aria-checked={!cable.color}
                tabIndex={swatchIndex === 0 ? 0 : -1}
                data-swatch={0}
                onClick={() => setColor(null)}
              />
              {CABLE_COLORS.map((col, i) => (
                <button
                  key={col.hex}
                  className={cable.color?.toLowerCase() === col.hex ? 'swatch active' : 'swatch'}
                  style={{ background: col.hex }}
                  title={col.name}
                  aria-label={col.name}
                  role="radio"
                  aria-checked={cable.color?.toLowerCase() === col.hex}
                  tabIndex={swatchIndex === i + 1 ? 0 : -1}
                  data-swatch={i + 1}
                  onClick={() => setColor(col.hex)}
                />
              ))}
              <label className="swatch custom" title="Custom color">
                <input
                  type="color"
                  tabIndex={-1}
                  aria-label="Custom color"
                  value={cable.color ?? '#cccccc'}
                  onChange={(e) => setColor(e.target.value)}
                />
              </label>
            </div>
          </Fold>
          <Fold title="Linked cables" note={<span className="tally">{Math.max(0, path.length - 1)} linked</span>} {...fold('linked')}>
            {path.length > 0 ? (
              <>
                <p className="muted small">
                  {sameNames
                    ? 'One signal path. Cables in it share a name, a color, and channel names when they have as many channels.'
                    : "One signal path. Cables join with this cable's name and color; names can be changed, and the color stays shared."}
                </p>
                <ol className="link-path">
                  {path.map((c, i) => (
                    <li key={c.id} className={c.id === cable.id ? 'current' : undefined}>
                      <span className="num muted">{i + 1}</span>
                      <span className="link-name">
                        {c.color && <span className="dot" style={{ background: c.color }} />}
                        {c.id === cable.id ? (
                          <strong>{c.name || 'Unnamed'}</strong>
                        ) : (
                          <button className="link" onClick={() => onSelect(c.id)} title="Open this cable">
                            {c.name || 'Unnamed'}
                          </button>
                        )}
                        <span className="muted small">
                          {' · '}
                          {typeById(show, c.typeId)?.name ?? 'Missing type'}
                          {where(c) && ` · ${where(c)}`}
                        </span>
                      </span>
                      <span className="link-actions">
                        <button className="icon" disabled={i === 0} aria-label="Move earlier" title="Move earlier" onClick={() => update((s) => moveInLink(s, c.id, -1))}>
                          ↑
                        </button>
                        <button
                          className="icon"
                          disabled={i === path.length - 1}
                          aria-label="Move later"
                          title="Move later"
                          onClick={() => update((s) => moveInLink(s, c.id, 1))}
                        >
                          ↓
                        </button>
                        <button className="icon" aria-label={`Unlink ${c.name || 'cable'}`} title="Unlink" onClick={() => update((s) => unlinkCable(s, c.id))}>
                          ×
                        </button>
                      </span>
                    </li>
                  ))}
                </ol>
              </>
            ) : (
              <p className="muted small">Not linked. Link the cables that make one signal path, e.g. interconnect → bundled cable → interconnect.</p>
            )}
            <div className="link-controls">
              <select value="" onChange={(e) => e.target.value && addLinked(e.target.value)} disabled={linkable.length === 0}>
                <option value="">Add linked cable…</option>
                {linkable.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name || 'Unnamed'}
                    {c.linkId && linkedCables(show, c).length ? ' (leaves its current path)' : ''}
                  </option>
                ))}
              </select>
              <button onClick={newLinked}>+ New linked cable</button>
              {path.length > 0 && (!sameNames || matchNames(show, cable.id) !== show) && (
                <button
                  onClick={applyNameToLinked}
                  title={`Give every cable in this path this cable's name${sameNames ? ', and channel names' : ''}`}
                >
                  Apply name to linked
                </button>
              )}
            </div>
          </Fold>
          <Fold
            title="Length extensions"
            note={extensions.length ? extensions.map((g) => (g.length == null ? '+ ?' : `+ ${g.length}'`)).join(' ') : undefined}
            {...fold('extensions')}
          >
            {extensions.length > 0 && (
              <div className="segments">
                {extensions.map((g, i) => (
                  <div className="segment" key={g.id}>
                    <span className="segment-label">Extension {i + 1}</span>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      list={lengthListId}
                      aria-label={`Extension ${i + 1} length`}
                      value={g.length ?? ''}
                      placeholder="ft"
                      onChange={(e) => setSegmentLength(g.id, e.target.value)}
                    />
                    <span className="muted">ft</span>
                    <button className="icon" onClick={() => removeSegment(g.id)} aria-label="Remove extension">
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
            <button onClick={() => setExtending(true)}>Create extension</button>
          </Fold>
          <Fold
            title="Channels"
            note={
              <>
                {patchIssues > 0 && <span className="warn">⚠ {patchIssues} · </span>}
                <span className="tally">
                  {tails.filter((t) => t.name.trim()).length}/{tails.length} named
                </span>
              </>
            }
            {...fold('channels')}
          >
            <p className="muted small">
              A cable's channels come from its tails. Patch A is where each connector plugs in at End A (the From location), Patch B at End B (the To location),
              so each Patch column has one cell per connector on that end, filling from the top. It prints after the arrow on
              that end's labels. A cell that starts with a gear name, like “Amp 1-A”, links to that gear (marked in blue), and
              what follows is the port; amber means the gear has no such port or another cable is already on it.
              Paste a list into any column to fill the channels below it. Shift-click down a column to select
              several cells, then paste to fill them, press Delete to clear them, or press ⌘D to fill down from the top
              cell, counting up (“In 1”, “In 2”…) or through the gear's ports. Or drag the small square at the bottom
              corner of a cell or selection down the column to carry its series on, like a spreadsheet.
            </p>
            <table
              className="tails"
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setSel(null)
              }}
            >
              <thead>
                <tr>
                  <th />
                  <th>Name</th>
                  <th className="clip-label" title={endLabel('Patch A', 'A')}>
                    {endLabel('Patch A', 'A')}
                  </th>
                  <th className="clip-label" title={endLabel('Patch B', 'B')}>
                    {endLabel('Patch B', 'B')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {tails.map((t, i) => (
                  <tr key={t.number}>
                    <td className="num muted">{t.number}</td>
                    <td>{tailInput('name', i, i === 0 ? 'e.g. Main HL' : '')}</td>
                    <td>{i < countA && tailInput('patchA', i, patchHint('patchA', i, 'e.g. Amp 1-A'))}</td>
                    <td>{i < countB && tailInput('patchB', i, patchHint('patchB', i, 'e.g. AR133-1 - out'))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Fold>
          <Fold title="Notes" note={cable.notes.trim().split('\n')[0] || undefined} {...fold('notes')}>
            <textarea
              rows={3}
              aria-label="Notes"
              value={cable.notes}
              onChange={(e) => patch((c) => ({ ...c, notes: e.target.value }))}
            />
          </Fold>
        </div>
      </div>

      <div className="editor-foot">
        <button className="danger" onClick={remove}>
          Delete
        </button>
        <button onClick={duplicate}>Duplicate</button>
      </div>

      {askingRack && (
        <PromptDialog
          title="Rack name"
          detail={
            askingRack === 'cable'
              ? `Which rack does ${cable.name || 'this interconnect'} patch inside?`
              : `Which rack is the panel on End ${askingRack} in?`
          }
          label="Rack"
          initial={(askingRack === 'cable' ? rack : panelRack(show, cable, askingRack))?.name ?? ''}
          suggestions={rackNames}
          confirmLabel="Set rack"
          cancelLabel="Skip"
          onCancel={() => setAskingRack(null)}
          onConfirm={(name) => {
            setRackByName(name)
            setAskingRack(null)
          }}
        />
      )}

      {extending && (
        <ExtensionDialog
          detail={`Adds an extension piece of ${type?.name ?? 'this cable'} to ${cable.name || 'this cable'}.`}
          suggestions={type?.lengths ?? []}
          onCancel={() => setExtending(false)}
          onConfirm={(length) => {
            patch((c) => addExtension(c, length))
            setExtending(false)
          }}
        />
      )}
    </aside>
  )
}
