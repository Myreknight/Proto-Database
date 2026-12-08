import { useMemo, useState } from 'react'
import type { Update } from '../App'
import { cableTypesFromCsv, cableTypesToCsv, mergeCableTypes, parseLengths } from '../csv'
import { newId } from '../ids'
import { typeUsage } from '../show'
import { isRun, tailsFor } from '../tails'
import { found, plain, plural, repeated } from '../text'
import { CABLE_PARTS, type CableType, type Part, type Show } from '../types'
import { EditableTable } from './EditableTable'
import { DraftInput } from './Fields'

interface Props {
  show: Show
  update: Update
  onOpenTails: (typeId: string) => void
}

// The show's cable types. Tails are types too, but on a tab of their own (see TailsView).
export function CableTypesView({ show, update, onOpenTails }: Props) {
  const [query, setQuery] = useState('')
  const [part, setPart] = useState<Part | ''>('')
  const [notice, setNotice] = useState<string | null>(null)
  const [newTypeId, setNewTypeId] = useState<string | null>(null)

  const duplicates = useMemo(() => repeated(show.cableTypes.map((t) => t.name)), [show.cableTypes])

  const rows = show.cableTypes.filter(
    (t) => t.part !== 'Tail' && (!part || t.part === part) && found(query, [t.name, t.endA, t.endB, t.notes]),
  )

  const patchType = (id: string, changes: Partial<CableType>) =>
    update((s) => ({
      ...s,
      cableTypes: s.cableTypes.map((t) => (t.id === id ? { ...t, ...changes } : t)),
    }))

  const addType = () => {
    const type: CableType = {
      id: newId(),
      name: '',
      part: part || 'Cable',
      channels: 1,
      endA: '',
      endB: '',
      lengths: [],
      notes: '',
      tail: null,
    }
    update((s) => ({ ...s, cableTypes: [type, ...s.cableTypes] }))
    setNewTypeId(type.id)
    setQuery('')
  }

  const removeType = (type: CableType) => {
    if (!confirm(`Delete the cable type "${type.name || 'unnamed'}"?`)) return
    update((s) => ({ ...s, cableTypes: s.cableTypes.filter((t) => t.id !== type.id) }))
  }

  // Merges by name: matching names are updated in place (cables keep pointing at them),
  // new names are added, and types missing from the file are left alone.
  const importCsv = (text: string) => {
    const { types, warnings } = cableTypesFromCsv(text)
    if (types.length === 0) return `Nothing imported. ${warnings.join(' ')}`
    const { types: merged, updated, added } = mergeCableTypes(show.cableTypes, types)
    const kept = show.cableTypes.length - updated
    const tails = types.filter((t) => t.part === 'Tail').length
    update((s) => ({ ...s, cableTypes: merged }))
    return [
      `Imported ${plural(types.length, 'type')}: ${updated} updated, ${added} added.`,
      tails ? `${tails} of them ${tails === 1 ? 'is a tail' : 'are tails'}, on the Tails tab.` : '',
      kept ? `${plural(kept, "existing type wasn't", "existing types weren't")} in the file and ${kept === 1 ? 'was' : 'were'} kept.` : '',
      ...warnings,
    ]
      .filter(Boolean)
      .join(' ')
  }

  return (
    <EditableTable
      add="Add cable type"
      onAdd={addType}
      query={query}
      onQuery={setQuery}
      searchFor="Search names, connectors, notes…"
      filters={
        <select value={part} onChange={(e) => setPart(e.target.value as Part | '')}>
          <option value="">All parts</option>
          {CABLE_PARTS.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
      }
      onImport={importCsv}
      onExport={() => cableTypesToCsv(show.cableTypes.filter((t) => t.part !== 'Tail'))}
      show={show}
      what="Cable Types"
      notice={notice}
      onNotice={setNotice}
      legend={
        <>
          <strong>End A / End B</strong> are the connectors at each physical end. A Trunk has its
          multipin (or NL4/NL8) at both ends and takes tails, which are on the Tails tab. A cable's channels come from its
          tails, or from a fan that's part of it (“XLR3-M x8”).
        </>
      }
      head={
        <tr>
          <th>Name</th>
          <th>Part</th>
          <th>End A</th>
          <th>End B</th>
          <th className="num">Tails</th>
          <th>Standard lengths (ft)</th>
          <th>Notes</th>
          <th className="num">Used</th>
          <th />
        </tr>
      }
      empty={rows.length === 0 ? 'No cable types match.' : null}
    >
      {rows.map((t) => {
        const used = typeUsage(show, t.id)
        const fitting = tailsFor(show, t.id)
        const dup = duplicates.has(plain(t.name))
        return (
          <tr key={t.id}>
            <td>
              <input
                autoFocus={t.id === newTypeId}
                className={dup || !t.name.trim() ? 'name invalid' : 'name'}
                title={dup ? 'Another type has this name' : undefined}
                value={t.name}
                placeholder="Type name"
                onChange={(e) => patchType(t.id, { name: e.target.value })}
              />
            </td>
            <td>
              <select className="part" value={t.part} onChange={(e) => patchType(t.id, { part: e.target.value as Part })}>
                {CABLE_PARTS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </td>
            <td>
              <input className="end" value={t.endA} onChange={(e) => patchType(t.id, { endA: e.target.value })} />
            </td>
            <td>
              <input className="end" value={t.endB} onChange={(e) => patchType(t.id, { endB: e.target.value })} />
            </td>
            <td className="num">
              {isRun(t) && (fitting.length > 0 || t.part === 'Trunk') && (
                <button
                  className="link"
                  title={fitting.length ? `${fitting.map((x) => x.name).join('\n')}\n\nOpen on the Tails tab` : 'No tails fit it yet. Add one on the Tails tab'}
                  onClick={() => onOpenTails(t.id)}
                >
                  {fitting.length || <span className="warn">0</span>}
                </button>
              )}
            </td>
            <td>
              <DraftInput
                className="lengths"
                value={t.lengths.join(';')}
                onCommit={(v) => patchType(t.id, { lengths: parseLengths(v) })}
              />
            </td>
            <td>
              <input
                className="wide"
                value={t.notes}
                onChange={(e) => patchType(t.id, { notes: e.target.value })}
              />
            </td>
            <td className="num muted">{used || ''}</td>
            <td className="num">
              <button
                className="icon"
                disabled={used > 0}
                title={used ? `Used by ${plural(used, 'cable')}` : 'Delete type'}
                aria-label="Delete type"
                onClick={() => removeType(t)}
              >
                ×
              </button>
            </td>
          </tr>
        )
      })}
    </EditableTable>
  )
}
