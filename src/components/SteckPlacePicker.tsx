import { useState } from 'react'
import type { Update } from '../App'
import type { PatchReport } from '../gear'
import { placeEnd, steckEnds, steckPartner, type End } from '../patching'
import { findIn, type PickGroup } from '../picking'
import { portKey } from '../ports'
import { bundleById, rackById, steckMount, typeById } from '../show'
import { byName, compareText } from '../sorting'
import { connectorInfo, GENERIC_CONNECTORS, genericIn, setGeneric } from '../stecks'
import { found, plural, sameText } from '../text'
import type { Cable, Gear, Show } from '../types'
import { useViewSetting } from '../viewSettings'
import { Dialog } from './Dialog'
import { PickerList, PickerSearch } from './PickerList'

interface Props {
  show: Show
  report: PatchReport
  rail: Gear
  quarter: string
  update: Update
  onClose: () => void
}

interface Option {
  key: string
  cable: Cable
  end: End
  // Where it's placed now, if it is.
  at?: string
  here: boolean
}

// Whether placing an end brings the interconnect it's linked to there, remembered per viewer.
const PARTNER_KEY = 'proto-database:steck-bring-interconnect'

const byCable = (a: Option, b: Option) => byName(a.cable, b.cable) || compareText(a.end, b.end)

// Picking what goes in a rail's quarter: a generic connector (stays open, to add a few),
// or a cable end marked Steck. Ends not on a rail yet come first, this rack's own at the
// top (its interconnects, and cables whose end is at the rack's location); ends on other
// rails show up when you search, to move them.
export function SteckPlacePicker({ show, report, rail, quarter, update, onClose }: Props) {
  const [query, setQuery] = useState('')
  const [{ bring }, setView] = useViewSetting(PARTNER_KEY, { bring: true })
  const generic = genericIn(rail.steck!, quarter)
  const label = `${rail.name.trim()} · ${quarter}`
  const rack = rackById(show, rail.rackId)

  const options: Option[] = steckEnds(show, report).map(({ cable, end, on }) => ({
    key: `${cable.id}|${end}`,
    cable,
    end,
    at: on ? `${on.gear.name.trim()} · ${on.port ?? '?'}` : undefined,
    here: !!on && on.gear.id === rail.id && portKey(on.port ?? '') === portKey(quarter),
  }))
  const atRack = (o: Option) => {
    if (!rack) return false
    if (o.cable.deployment === 'interconnect') return o.cable.rackId === rack.id
    const place = o.end === 'A' ? o.cable.from : o.cable.to
    return [rack.location, rack.name].some((r) => r.trim() && sameText(place, r))
  }
  const waiting = options.filter((o) => !o.at)
  const groups: PickGroup<Option>[] = [
    { title: `For ${rack?.name || 'this rack'}`, rows: waiting.filter(atRack).sort(byCable) },
    { title: 'Not on a rail yet', rows: waiting.filter((o) => !atRack(o)).sort(byCable) },
    { title: 'On a rail', rows: options.filter((o) => o.at).sort(byCable), searchOnly: true },
  ]

  const matches = (o: Option) => {
    const c = o.cable
    const mount = steckMount(show, c, o.end)
    return found(query, [
      c.name,
      typeById(show, c.typeId)?.name,
      mount.tail?.name,
      mount.connector,
      c.from,
      c.to,
      o.at,
      bundleById(show, c.bundleId)?.name,
    ])
  }
  const shown = findIn(groups, query, matches)

  const pick = (o: Option) => {
    if (o.at && !o.here) {
      if (!confirm(`${o.cable.name || 'This cable'} End ${o.end} is already on ${o.at}. Do you want to move it to ${label}?`)) return
    }
    update((s) => placeEnd(s, o.cable.id, o.end, rail, quarter, bring))
    onClose()
  }

  // What it is, its bundle, and the linked cable that comes along to the same quarter (a
  // different cable, often with the same name).
  const detail = (o: Option) => {
    const mount = steckMount(show, o.cable, o.end)
    const partner = bring ? steckPartner(show, o.cable, o.end) : null
    const other = partner && (partner.cable.deployment === 'interconnect' ? 'its interconnect' : 'its linked cable')
    return [
      `End ${o.end}`,
      mount.tail?.name ?? connectorInfo(mount.connector).label,
      bundleById(show, o.cable.bundleId)?.name,
      partner && `+ ${other} (End ${partner.end})`,
    ]
      .filter(Boolean)
      .join(' · ')
  }

  // Generic connectors and the cable ends already here, for the line at the top.
  const inHere = [
    ...generic.list,
    ...options.filter((o) => o.here).map((o) => `${o.cable.name || 'Unnamed'} End ${o.end}`),
  ]

  return (
    <Dialog title={`Place in ${label}`} className="port-picker" onClose={onClose} actions={<button onClick={onClose}>Done</button>}>
      <p className="muted small">In it now: {inHere.length ? inHere.join(', ') : 'nothing yet'}</p>

      <h3>Generic connector</h3>
      <div className="pp-generic">
        {GENERIC_CONNECTORS.map((c) => (
          <button
            key={c}
            type="button"
            className="pp-option"
            onClick={() => update((s) => setGeneric(s, rail.id, quarter, (list) => [...list, c]))}
            title={`Add a ${c} with no cable on it yet`}
          >
            <span className="pp-option-now">{c}</span>
          </button>
        ))}
      </div>

      <h3>Cable ends marked Steck</h3>
      <label className="check inline small">
        <input type="checkbox" checked={bring} onChange={(e) => setView({ bring: e.target.checked })} />
        Bring the interconnect it's linked to along, inside the same quarter
      </label>
      <div className="pp-search-row">
        <PickerSearch value={query} onChange={setQuery} placeholder="Search cables, tails, connectors…" />
      </div>
      <PickerList
        groups={shown}
        query={query}
        empty="No cable ends are marked Steck yet. Tick Steck on an end in the cable editor, under From and To."
        hidden={(n) => `${plural(n, 'end')} already on a rail. Type to search them, to move one here.`}
      >
        {(rows) => (
          <div className="pp-cells pp-place">
            {rows.map((o) => (
              <button key={o.key} type="button" className="pp-option" disabled={o.here} onClick={() => pick(o)}>
                <span className="pp-option-now">
                  {o.cable.color && <span className="dot" style={{ background: o.cable.color }} />}
                  <strong>{o.cable.name || 'Unnamed'}</strong>
                </span>
                <span className="pp-option-label">{o.here ? `End ${o.end} · here` : o.at ? `End ${o.end} · on ${o.at}` : detail(o)}</span>
              </button>
            ))}
          </div>
        )}
      </PickerList>
    </Dialog>
  )
}
