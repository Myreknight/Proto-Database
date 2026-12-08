import { useMemo, useState } from 'react'
import type { Update } from '../App'
import { mergeCableTypes, parseRu, tailsFromCsv, tailsToCsv } from '../csv'
import { newId } from '../ids'
import { missingStarters, typeById, typeUsage } from '../show'
import { compareText } from '../sorting'
import { fitTail, newTail, runTypes, tailChannels, tailsIn, unfitTail, withConnectors, withRu } from '../tails'
import { found, plain, plural, repeated, sameText } from '../text'
import type { CableType, Show, TailConnectors } from '../types'
import { EditableTable } from './EditableTable'
import { CountInput } from './Fields'

interface Props {
  show: Show
  update: Update
  // The cable type whose tails are showing, or '' for every tail.
  fits: string
  onFits: (typeId: string) => void
}

// Adds a cable type by name: type enough of it to tell it from the others and press Enter, or
// pick it from the list. Enter on an empty box moves on.
function FitInput({ types, empty, label, onAdd }: { types: CableType[]; empty: boolean; label: string; onAdd: (id: string) => void }) {
  const [draft, setDraft] = useState('')
  const [missed, setMissed] = useState(false)
  const commit = (text: string, guess: boolean) => {
    const typed = plain(text)
    const named = (t: CableType) => plain(t.name)
    const starts = types.filter((t) => named(t).startsWith(typed))
    const match = types.find((t) => named(t) === typed) ?? (guess && starts.length === 1 ? starts[0] : undefined)
    setMissed(!match && guess)
    if (!match) return
    onAdd(match.id)
    setDraft('')
  }
  return (
    <input
      className={missed || (empty && !draft) ? 'fit-add invalid' : 'fit-add'}
      list="run-types"
      value={draft}
      placeholder={empty ? 'Cable type…' : '+ Add'}
      aria-label={label}
      title={
        missed
          ? `No one cable type starts with “${draft.trim()}”`
          : empty
            ? 'No cable can pick this tail until it fits a cable type'
            : 'Add another cable type it fits'
      }
      onChange={(e) => {
        setDraft(e.target.value)
        setMissed(false)
        // Picking from the list replaces the text in one go; typing doesn't.
        const how = (e.nativeEvent as InputEvent).inputType
        if (!how || how === 'insertReplacementText') commit(e.target.value, false)
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Enter' || !draft.trim()) return
        e.preventDefault()
        e.stopPropagation()
        commit(draft, true)
      }}
      onBlur={() => draft.trim() && commit(draft, false)}
    />
  )
}

// The show's tails: the fans, boxes and panels that clip onto cable ends. Each says which
// cable types it fits and what's on it, and a cable picks from the ones that fit it.
export function TailsView({ show, update, fits, onFits }: Props) {
  const [query, setQuery] = useState('')
  const [notice, setNotice] = useState<string | null>(null)
  const [newTailId, setNewTailId] = useState<string | null>(null)

  const tails = tailsIn(show)
  const runs = runTypes(show)

  const starters = useMemo(() => missingStarters({ cableTypes: show.cableTypes }), [show.cableTypes])
  const starterTails = tailsIn({ cableTypes: starters }).length

  const taken = useMemo(() => repeated(show.cableTypes.map((t) => t.name)), [show.cableTypes])

  const filterType = typeById(show, fits || null)
  const fitNames = (t: CableType) => (t.tail?.fits ?? []).flatMap((id) => typeById(show, id)?.name ?? [])
  const rows = tails.filter((t) => {
    if (filterType && !t.tail?.fits.includes(filterType.id) && t.id !== newTailId) return false
    return found(query, [t.name, t.endA, t.endB, t.notes, t.tail?.ru ? 'panel' : '', ...fitNames(t)])
  })

  const patch = (id: string, fn: (t: CableType, s: Show) => CableType) =>
    update((s) => ({ ...s, cableTypes: s.cableTypes.map((t) => (t.id === id ? fn(t, s) : t)) }))

  const setGroup = (id: string, at: number, changes: Partial<TailConnectors>) =>
    patch(id, (t) => withConnectors(t, (t.tail?.connectors ?? []).map((c, i) => (i === at ? { ...c, ...changes } : c))))

  // A new tail goes first, so it's in view; it fits the cable type that's showing.
  const add = () => {
    const tail = newTail(show, filterType ? [filterType.id] : [])
    update((s) => ({ ...s, cableTypes: [tail, ...s.cableTypes] }))
    setNewTailId(tail.id)
    setQuery('')
  }

  const duplicate = (tail: CableType) => {
    const copy: CableType = { ...tail, id: newId(), name: tail.name ? `${tail.name} copy` : '' }
    update((s) => ({ ...s, cableTypes: s.cableTypes.flatMap((t) => (t.id === tail.id ? [t, copy] : [t])) }))
    setNewTailId(copy.id)
  }

  const remove = (tail: CableType) => {
    if (!confirm(`Delete the tail "${tail.name || 'unnamed'}"?`)) return
    update((s) => ({ ...s, cableTypes: s.cableTypes.filter((t) => t.id !== tail.id) }))
  }

  const addStarters = () => {
    update((s) => ({ ...s, cableTypes: [...s.cableTypes, ...starters] }))
    const types = starters.length - starterTails
    setNotice(`Added ${plural(starterTails, 'starter tail')}${types ? ` and ${plural(types, 'cable type')}` : ''}.`)
  }

  const importCsv = (text: string) => {
    const { tails: list, warnings } = tailsFromCsv(text, show.cableTypes)
    if (!list.length) return `Nothing imported. ${warnings.join(' ')}`
    // A tail can't take over a cable type's name: cables would lose their type.
    const clash = list.filter((t) => show.cableTypes.some((c) => c.part !== 'Tail' && sameText(c.name, t.name)))
    const { types, updated, added } = mergeCableTypes(show.cableTypes, list.filter((t) => !clash.includes(t)))
    update((s) => ({ ...s, cableTypes: types }))
    return [
      `Imported ${plural(updated + added, 'tail')}: ${updated} updated, ${added} added.`,
      ...clash.map((t) => `"${t.name}" is a cable type's name, so it was skipped.`),
      ...warnings,
    ].join(' ')
  }

  return (
    <>
      <EditableTable
        add="Add tail"
        onAdd={add}
        query={query}
        onQuery={setQuery}
        searchFor="Search names, connectors, notes…"
        filters={
          <select value={filterType ? fits : ''} onChange={(e) => onFits(e.target.value)} aria-label="Show tails that fit">
            <option value="">All cable types</option>
            {runs
              .filter((t) => t.part === 'Trunk' || t.id === fits || tails.some((x) => x.tail?.fits.includes(t.id)))
              .map((t) => (
                <option key={t.id} value={t.id}>
                  Fits {t.name || 'unnamed'}
                </option>
              ))}
          </select>
        }
        actions={
          starterTails > 0 && (
            <button onClick={addStarters} title={`Adds ${plural(starterTails, 'tail')} from the starter list. The ones you have stay as they are.`}>
              Update from starter list
            </button>
          )
        }
        onImport={importCsv}
        onExport={() => tailsToCsv(show)}
        show={show}
        what="Tails"
        notice={notice}
        onNotice={setNotice}
        legend={
          <>
            A tail is a fan, box or panel that goes on a cable's end. Say which cable types it <strong>fits</strong> and what's on it.
            Cables of those types can pick it for either end, and take their channels from it. A panel that mounts in a rack needs a{' '}
            <strong>Panel RU</strong> too; pick its rack on the cable.
          </>
        }
        className="tail-types"
        head={
          <tr>
            <th>Name</th>
            <th>Fits</th>
            <th title="How many connectors, which kind, and how many channels each one carries">Tails</th>
            <th className="num" title="How many channels a cable gets from it">
              Ch
            </th>
            <th title="The connector that plugs into the cable">Plugs in with</th>
            <th className="num" title="For a panel that mounts in a rack: how many rack units tall. Blank for a fan or a box.">
              Panel RU
            </th>
            <th>Notes</th>
            <th className="num">Used</th>
            <th />
          </tr>
        }
        empty={
          rows.length ? null : !tails.length ? 'No tails yet.' : filterType && !query.trim() ? `No tails fit ${filterType.name} yet.` : 'No tails match.'
        }
      >
        {rows.map((t) => {
          const used = typeUsage(show, t.id)
          const dup = taken.has(plain(t.name))
          const name = t.name.trim() || 'this tail'
          const on = t.tail?.connectors ?? []
          const fitting = (t.tail?.fits ?? []).flatMap((id) => typeById(show, id) ?? [])
          return (
            <tr key={t.id}>
              <td>
                <input
                  autoFocus={t.id === newTailId}
                  className={dup || !t.name.trim() ? 'name invalid' : 'name'}
                  title={dup ? 'Another tail or cable type has this name' : undefined}
                  value={t.name}
                  placeholder="e.g. 19pr XLR-F Floor Box"
                  aria-label="Tail name"
                  onChange={(e) => patch(t.id, (x) => ({ ...x, name: e.target.value }))}
                />
              </td>
              <td>
                <div className="tail-fits">
                  {fitting.map((f) => (
                    <span key={f.id} className="fit-chip">
                      {f.name || 'Unnamed'}
                      <button
                        className="icon"
                        aria-label={`${name} doesn't fit ${f.name}`}
                        title="Take it off"
                        onClick={() => patch(t.id, (x) => unfitTail(x, f.id))}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                  <FitInput
                    types={runs.filter((x) => !fitting.includes(x))}
                    empty={!fitting.length}
                    label={`Add a cable type ${name} fits`}
                    onAdd={(id) => patch(t.id, (x, s) => fitTail(s, x, id))}
                  />
                </div>
              </td>
              <td>
                {on.map((c, i) => (
                  <div key={i} className="tail-connectors">
                    <CountInput value={c.count} label="How many" onSet={(count) => setGroup(t.id, i, { count })} />
                    <span className="muted">×</span>
                    <input
                      className="end"
                      list="tail-connectors"
                      value={c.connector}
                      placeholder="e.g. XLR3-F"
                      aria-label="Connector"
                      onChange={(e) => setGroup(t.id, i, { connector: e.target.value })}
                    />
                    <CountInput value={c.channels} label="Channels on each one" onSet={(channels) => setGroup(t.id, i, { channels })} />
                    <span className="muted small">ch each</span>
                    {on.length > 1 && (
                      <button
                        className="icon take-off"
                        aria-label={`Take ${c.connector || 'these connectors'} off ${name}`}
                        title="Take these off"
                        onClick={() => patch(t.id, (x) => withConnectors(x, (x.tail?.connectors ?? []).filter((_, k) => k !== i)))}
                      >
                        ×
                      </button>
                    )}
                    {i === on.length - 1 && (
                      <button
                        className="icon add-kind"
                        aria-label={`Add another kind of connector to ${name}`}
                        title="Add another kind of connector"
                        onClick={() =>
                          patch(t.id, (x) => withConnectors(x, [...(x.tail?.connectors ?? []), { count: 1, connector: '', channels: 1 }]))
                        }
                      >
                        +
                      </button>
                    )}
                  </div>
                ))}
              </td>
              <td className="num strong">{tailChannels(t)}</td>
              <td>
                <input
                  className="end"
                  value={t.endA}
                  aria-label="Plugs in with"
                  onChange={(e) => patch(t.id, (x) => ({ ...x, endA: e.target.value }))}
                />
              </td>
              <td className="num">
                <input
                  className="count-input"
                  type="number"
                  min="1"
                  aria-label={`Rack units tall, if ${name} is a panel`}
                  value={t.tail?.ru ?? ''}
                  onChange={(e) => patch(t.id, (x) => withRu(x, parseRu(e.target.value)))}
                />
              </td>
              <td>
                <input
                  className="wide"
                  value={t.notes}
                  aria-label="Notes"
                  onChange={(e) => patch(t.id, (x) => ({ ...x, notes: e.target.value }))}
                />
              </td>
              <td className="num muted">{used || ''}</td>
              <td className="num nowrap">
                <button className="icon" title="Duplicate" aria-label={`Duplicate ${name}`} onClick={() => duplicate(t)}>
                  ⧉
                </button>
                <button
                  className="icon"
                  disabled={used > 0}
                  title={used ? `On ${plural(used, 'cable')}` : 'Delete tail'}
                  aria-label={`Delete ${name}`}
                  onClick={() => remove(t)}
                >
                  ×
                </button>
              </td>
            </tr>
          )
        })}
      </EditableTable>

      {/* Cable types a tail can fit, trunks first. */}
      <datalist id="run-types">
        {[...runs].sort((a, b) => Number(b.part === 'Trunk') - Number(a.part === 'Trunk')).map((t) => (
          <option key={t.id} value={t.name} />
        ))}
      </datalist>
      {/* Connectors already on a tail, to pick from. */}
      <datalist id="tail-connectors">
        {[...new Set(tails.flatMap((t) => t.tail?.connectors.map((c) => c.connector.trim()) ?? []))]
          .filter(Boolean)
          .sort(compareText)
          .map((c) => (
            <option key={c} value={c} />
          ))}
      </datalist>
    </>
  )
}
