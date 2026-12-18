import { useState, type KeyboardEvent } from 'react'
import type { Update } from '../App'
import type { PatchReport } from '../gear'
import { newId } from '../ids'
import type { PatchTarget } from '../patching'
import { findIn, type PickGroup } from '../picking'
import {
  backwards,
  choicesFor,
  clearPorts,
  findPorts,
  inTheWay,
  likelyCable,
  movePoint,
  movesFor,
  namesFor,
  newLines,
  nextName,
  patchNew,
  patchWith,
  pointsOn,
  portRun,
  portTitle,
  runText,
  targetId,
  type Choice,
  type Line,
} from '../rackPatch'
import { newCable, typeById } from '../show'
import { andList, found, makeAndModel, plural } from '../text'
import type { Rack, Show } from '../types'
import { CableTypeSelect, ColorSwatches } from './CableFields'
import { Dialog } from './Dialog'
import { PickerList, PickerSearch } from './PickerList'

// Where a patch starts from: two ports a line was drawn between, or the first thing typed.
export interface PatchStart {
  from?: PatchTarget
  to?: PatchTarget
  query?: string
}

interface Props {
  show: Show
  rack: Rack
  report: PatchReport
  start: PatchStart
  update: Update
  onClose: () => void
  // The last new one made here, for the next to carry on from.
  last: LastPatch | null
  // The cables it ended up with, and the new one if it was.
  onPatched: (cableIds: string[], made?: LastPatch) => void
}

export interface LastPatch {
  name: string
  typeId: string
  length: number | null
}

type Step = 'from' | 'to' | 'cable'

const MOST_FOUND = 40

const names = (list: { cable: { name: string } }[]) => andList([...new Set(list.map((p) => p.cable.name || 'Unnamed'))])

// Patching two ports in a rack together: which two (typed, or from a line drawn between
// them), then a new interconnect or one that's there already. All from the keyboard: type a
// port and Enter, type the other and Enter, then Enter through the new one's fields.
export function PatchDialog({ show, rack, report, start, last, update, onClose, onPatched }: Props) {
  // Signal runs from End A to End B, so an input goes second whichever was picked first.
  const order = (a: PatchTarget, b: PatchTarget) => (backwards(show, report, a, b) ? { from: b, to: a } : { from: a, to: b })
  const [ends, setEnds] = useState<{ from: PatchTarget | null; to: PatchTarget | null }>(() =>
    start.from && start.to ? order(start.from, start.to) : { from: start.from ?? null, to: start.to ?? null },
  )
  // The port it was started from: what's on it can be moved to the other one.
  const [first, setFirst] = useState(start.from ?? null)
  const [step, setStep] = useState<Step>(!ends.from ? 'from' : !ends.to ? 'to' : 'cable')
  const [query, setQuery] = useState(start.query ?? '')
  const [wanted, setWanted] = useState(1)
  const [replace, setReplace] = useState(false)
  // What's been typed or picked for a new one; until then, it's what the ports suggest.
  const [name, setName] = useState<string | null>(null)
  const [typeId, setTypeId] = useState<string | null>(null)
  const [length, setLength] = useState<string | null>(null)
  const [color, setColor] = useState<string | null | undefined>(undefined)
  const [linked, setLinked] = useState(true)
  const { from, to } = ends

  const pick = (t: PatchTarget) => {
    setQuery('')
    const other = step === 'from' ? to : from
    if (!first || !other) setFirst(t)
    if (!other) {
      setEnds(step === 'from' ? { from: t, to: null } : { from: null, to: t })
      setStep(step === 'from' ? 'to' : 'from')
      return
    }
    setEnds(step === 'from' ? order(t, other) : order(other, t))
    setStep('cable')
  }

  const finish = (ids: string[], made?: LastPatch) => {
    onPatched(ids, made)
    onClose()
  }

  // --- Finding a port ---

  const other = step === 'from' ? to : from
  const matches = step === 'cable' ? [] : findPorts(show, report, rack, query).filter((t) => !other || targetId(t) !== targetId(other))
  const portGroups = (): { title: string; rows: PatchTarget[]; hidden: number }[] => {
    if (query.trim()) return matches.length ? [{ title: `Ports in ${rack.name || 'this rack'}`, rows: matches.slice(0, MOST_FOUND), hidden: 0 }] : []
    return [...new Set(matches.map((t) => t.gear))].map((gear) => ({
      title: [gear.name.trim(), makeAndModel(gear)].filter(Boolean).join(' · '),
      rows: matches.filter((t) => t.gear === gear),
      hidden: 0,
    }))
  }

  const endRow = (side: 'from' | 'to') => {
    const t = ends[side]
    const label = side === 'from' ? 'From (End A)' : 'To (End B)'
    return (
      <div className="pd-end">
        <span className="pd-label">{label}</span>
        {step === side ? (
          <PickerSearch key={side} value={query} onChange={setQuery} placeholder={t ? portTitle(show, t) : 'Type a port, e.g. amp 1 a'} />
        ) : (
          <button
            type="button"
            className="pd-port"
            onClick={() => {
              setQuery('')
              setStep(side)
            }}
            title="Pick a different port"
          >
            {t ? portTitle(show, t) : 'Pick a port'}
          </button>
        )}
      </div>
    )
  }

  // --- What to patch it with ---

  const ready = step === 'cable' && from && to
  const runs = ready ? { from: portRun(show, report, rack, from), to: portRun(show, report, rack, to) } : { from: [], to: [] }
  const most = Math.max(1, Math.min(runs.from.length, runs.to.length))
  const count = Math.min(wanted, most)
  const fromRun = runs.from.slice(0, count)
  const toRun = runs.to.slice(0, count)
  const busy = [...fromRun, ...toRun].filter((t) => inTheWay(report, t).length)

  const said = newLines(show, report, fromRun, toRun)
  const meets = said.flatMap((l) => l.meets ?? [])
  const follows = linked && meets.length > 0
  // Linked cables may have to share a name.
  const nameKept = follows && show.info.sameNames
  // It carries on from the cable it meets, so it's the same type.
  const likely = meets.length ? { typeId: meets[0].cable.typeId, length: null } : ready ? likelyCable(show, report, from, to) : null
  const lastHere = last && typeById(show, last.typeId) ? last : null
  const kind = {
    typeId: typeId ?? likely?.typeId ?? lastHere?.typeId ?? newCable(show).typeId,
    length: likely?.length ?? (!likely || likely.typeId === lastHere?.typeId ? (lastHere?.length ?? null) : null),
  }
  const feet = length ?? (kind.length == null ? '' : String(kind.length))
  const fromPorts = said.some((l) => l.name)
  const suggested = fromPorts ? (count === 1 ? said[0].name : '') : nextName(show, lastHere?.name ?? '')
  const typed = name ?? suggested
  const newNames = nameKept || (name === null && fromPorts) ? said.map((l) => l.name) : namesFor(typed, count)
  const lines: Line[] = said.map((l, i) => ({ ...l, name: newNames[i], color: color === undefined ? l.color : color, meets: follows ? l.meets : null }))

  const create = () => {
    if (!ready) return
    const ids = lines.map(() => newId())
    const made = { typeId: kind.typeId, length: feet.trim() === '' ? null : Math.max(0, Number(feet)) }
    update((s) => patchNew(replace ? clearPorts(s, report, [...fromRun, ...toRun]) : s, rack, lines, made, ids))
    finish(ids, { name: lines[lines.length - 1].name, ...made })
  }

  const take = (choice: Choice) => {
    update((s) => patchWith(replace ? clearPorts(s, report, [...fromRun, ...toRun], choice.cable) : s, choice))
    finish([choice.cable.id])
  }

  const target = first && from && to && (targetId(first) === targetId(from) ? to : from)
  const moves = ready && first && target && count === 1 ? movesFor(show, report, first, target) : []
  const choices = ready ? choicesFor(show, report, rack, fromRun, toRun) : []
  const half = choices.filter((c) => c.kind === 'half')
  const groups: PickGroup<Choice>[] = [
    { title: 'Spare in this rack', rows: choices.filter((c) => c.kind === 'spare') },
    { title: 'Patched already', rows: choices.filter((c) => c.kind === 'patched'), searchOnly: true },
  ]
  const search = name ?? ''
  const shown = findIn(groups, search, (c) => found(search, [c.cable.name, typeById(show, c.cable.typeId)?.name]))

  const option = (c: Choice, auto = false) => (
    <button key={c.cable.id} type="button" className="pp-option pd-option" autoFocus={auto} onClick={() => take(c)}>
      <span className="pd-option-name">
        {c.cable.color && <span className="dot" style={{ background: c.cable.color }} />}
        <strong>{c.cable.name || 'Unnamed'}</strong> <span className="muted small">{typeById(show, c.cable.typeId)?.name}</span>
      </span>
      <span className="muted small">{c.kind === 'patched' ? `Comes off ${c.detail}`.replace('Comes off From', 'Comes off').replace('Comes off To', 'Comes off') : c.detail}</span>
    </button>
  )

  // Enter goes from field to field, and the last one patches. With ⌘ it patches from anywhere.
  const onKey = (e: KeyboardEvent<HTMLElement>) => {
    const t = e.target as HTMLElement
    if (e.key === 'Backspace' && !query && step !== 'cable' && other && t.matches('.pp-search')) {
      e.preventDefault()
      setStep(step === 'to' ? 'from' : 'to')
      return
    }
    if (e.key !== 'Enter' || step !== 'cable') return
    if (e.metaKey || e.ctrlKey) {
      e.preventDefault()
      create()
      return
    }
    const fields = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-next]:not(:disabled)')]
    const at = fields.indexOf(t)
    if (at < 0 || (at === fields.length - 1 && !e.shiftKey)) return
    e.preventDefault()
    const next = fields[at + (e.shiftKey ? -1 : 1)]
    next?.focus()
    if (next instanceof HTMLInputElement) next.select()
  }

  // Up and down go between the name and the ones that are there already.
  const onArrows = (e: KeyboardEvent<HTMLElement>) => {
    if (step !== 'cable' || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return
    const stops = [...e.currentTarget.querySelectorAll<HTMLElement>('.pd-option, .pd-name input:not(:disabled)')]
    const at = stops.indexOf(e.target as HTMLElement)
    if (at < 0) return
    e.preventDefault()
    e.stopPropagation()
    stops[at + (e.key === 'ArrowDown' ? 1 : -1)]?.focus()
  }

  const lengthList = typeById(show, kind.typeId)?.lengths ?? []

  return (
    <Dialog
      title={`Patch in ${rack.name || 'this rack'}`}
      className="port-picker patch-dialog"
      onClose={onClose}
      onSubmit={create}
      actions={
        <>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={!ready}>
            {count > 1 ? `Patch ${count} new` : 'Patch new'}
          </button>
        </>
      }
    >
      <div className="pd-body" onKeyDownCapture={onArrows} onKeyDown={onKey}>
        <div className="pd-ends">
          {endRow('from')}
          {endRow('to')}
          {ready && (
            <button type="button" className="pd-swap" onClick={() => setEnds({ from: to, to: from })} title="Swap which end is which">
              ⇅ Swap
            </button>
          )}
        </div>

        {step !== 'cable' && (
          <PickerList groups={portGroups()} query={query} empty="Nothing in this rack has ports yet. List them on its gear’s models." hidden={() => ''}>
            {(rows) =>
              rows.map((t) => {
                const on = pointsOn(report, t)
                return (
                  <button key={targetId(t)} type="button" className={on.length ? 'pp-option pd-option' : 'pp-option pd-option free'} onClick={() => pick(t)}>
                    <strong>{query.trim() ? portTitle(show, t) : portTitle(show, t).split(' · ').slice(1).join(' · ')}</strong>
                    <span className={on.length ? 'small' : 'muted small'}>{on.length ? names(on) : 'Free'}</span>
                  </button>
                )
              })
            }
          </PickerList>
        )}

        {ready && (
          <>
            {most > 1 && (
              <div className="pd-run">
                <label className="pp-run">
                  Patch
                  <input data-next type="number" min={1} max={most} value={count} onFocus={(e) => e.currentTarget.select()} onChange={(e) => setWanted(Math.max(1, Math.min(most, Math.floor(Number(e.target.value) || 1))))} />
                  in a row
                </label>
                <span className="muted small">{count > 1 ? `${runText(show, fromRun)} to ${runText(show, toRun)}` : `Up to ${most} from these two ports`}</span>
              </div>
            )}

            {busy.length > 0 && (
              <div className="pd-busy">
                <p className="warn small">
                  ⚠{' '}
                  {busy.length === 1
                    ? `${portTitle(show, busy[0])} has ${names(inTheWay(report, busy[0]))} on it. A second one makes it a Y.`
                    : `${plural(busy.length, 'port')} already ${busy.length === 1 ? 'has' : 'have'} something on them. Seconds make them Ys.`}
                </p>
                <label className="check">
                  <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
                  Unplug what’s there first
                </label>
              </div>
            )}

            {(moves.length > 0 || half.length > 0) && (
              <div className="pd-likely">
                {moves.map((m, i) => (
                  <button
                    key={m.point.slot}
                    type="button"
                    className="pp-option pd-option"
                    autoFocus={i === 0}
                    onClick={() => {
                      update((s) => movePoint(s, m.point, m.to))
                      finish([m.point.cable.id])
                    }}
                  >
                    <span className="pd-option-name">
                      {m.point.cable.color && <span className="dot" style={{ background: m.point.cable.color }} />}
                      Move <strong>{m.point.cable.name || 'Unnamed'}</strong>
                    </span>
                    <span className="muted small">
                      To {portTitle(show, m.to)}
                      {m.far && `, still on ${m.far}`}
                    </span>
                  </button>
                ))}
                {half.map((c, i) => option(c, !moves.length && i === 0))}
              </div>
            )}

            <fieldset className="pd-new">
              <legend>New interconnect{count > 1 ? 's' : ''}</legend>
              <label className="field pd-name">
                <span>Name</span>
                <input
                  data-next
                  autoFocus={!moves.length && !half.length}
                  value={nameKept ? said.map((l) => l.name).join(', ') : typed}
                  disabled={nameKept}
                  placeholder={fromPorts ? andList(said.map((l) => l.name || 'Unnamed').slice(0, 3)) : count > 1 ? 'e.g. AES, for AES 1, AES 2…' : 'e.g. AES 1'}
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => setName(e.target.value)}
                />
                {count > 1 && newNames.some(Boolean) && (
                  <small className="muted">
                    {newNames[0]} to {newNames[newNames.length - 1]}
                  </small>
                )}
              </label>
              <label className="field">
                <span>Type</span>
                <CableTypeSelect show={show} value={kind.typeId} onPick={setTypeId} next />
              </label>
              <label className="field pd-length">
                <span>Length (ft)</span>
                <input data-next type="number" min={0} step="any" list="patch-lengths" value={feet} onFocus={(e) => e.currentTarget.select()} onChange={(e) => setLength(e.target.value)} />
                <datalist id="patch-lengths">
                  {lengthList.map((n) => (
                    <option key={n} value={n} />
                  ))}
                </datalist>
              </label>
              <div className="field pd-color">
                <span>Color</span>
                <ColorSwatches value={color === undefined ? (said[0]?.color ?? null) : color} onPick={setColor} />
              </div>
              {meets.length > 0 && (
                <label className="check pd-link">
                  <input type="checkbox" checked={linked} onChange={(e) => setLinked(e.target.checked)} />
                  <span>
                    Link to {names(meets)} outside, so {show.info.sameNames ? 'the name and color match' : 'the color matches'}
                  </span>
                </label>
              )}
            </fieldset>

            <PickerList
              groups={shown}
              query={search}
              empty="No spare interconnects in this rack."
              hidden={(n) => `${plural(n, 'interconnect')} in use. Type a name above to find one.`}
            >
              {(rows) => rows.map((c) => option(c))}
            </PickerList>
          </>
        )}
      </div>
    </Dialog>
  )
}
