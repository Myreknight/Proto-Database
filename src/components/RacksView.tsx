import { useState } from 'react'
import type { Update } from '../App'
import { newId } from '../ids'
import { rackGear } from '../gear'
import { looseCount } from '../panels'
import { frontRowsUsed, rackProblems } from '../racking'
import { addRack, rackCables, typeById } from '../show'
import { nextSort, sortItems, type SortState, type SortValue } from '../sorting'
import { andList, found, plural } from '../text'
import type { Rack, Show } from '../types'
import { useViewSetting } from '../viewSettings'
import { Search } from './Fields'
import { RackPage } from './RackPage'
import { SortHeaders, type SortColumn } from './SortHeaders'

interface Props {
  show: Show
  update: Update
  selectedId: string | null
  onSelect: (id: string | null) => void
  onOpenCable: (id: string) => void
  onOpenGear: (id: string) => void
  onOpenPrint: () => void
}

type SortKey = 'name' | 'location' | 'gear' | 'ru' | 'cables' | 'contents'

const COLUMNS: SortColumn<SortKey>[] = [
  { key: 'name', label: 'Rack' },
  { key: 'location', label: 'Location' },
  { key: 'gear', label: 'Gear', num: true },
  { key: 'ru', label: 'RU', num: true },
  { key: 'cables', label: 'Interconnects', num: true },
  { key: 'contents', label: 'Contents' },
]

const VIEW_KEY = 'proto-database:rack-view'

// "3× IEC C14-C13 Jumper, Cat6 RJ45 Patch" — what's in a rack at a glance.
function contents(show: Show, rack: Rack): string {
  const counts = new Map<string, number>()
  for (const c of rackCables(show, rack.id)) {
    const name = typeById(show, c.typeId)?.name ?? 'Missing type'
    counts.set(name, (counts.get(name) ?? 0) + 1)
  }
  return [...counts].map(([name, n]) => (n > 1 ? `${n}× ${name}` : name)).join(', ')
}

export function RacksView({ show, update, selectedId, onSelect, onOpenCable, onOpenGear, onOpenPrint }: Props) {
  const [query, setQuery] = useState('')
  const [view, setView] = useViewSetting<{ sort: SortState<SortKey> }>(VIEW_KEY, { sort: null })
  const selected = show.racks.find((r) => r.id === selectedId) ?? null
  const unracked = show.cables.filter((c) => c.deployment === 'interconnect' && !show.racks.some((r) => r.id === c.rackId)).length
  const loose = looseCount(show)

  // The rack's case goes on the gear list with it.
  const addNewRack = () => {
    const id = newId()
    update((s) => addRack(s, { id }).show)
    onSelect(id)
  }

  const allRows = show.racks
    .map((rack) => ({
      rack,
      cables: rackCables(show, rack.id),
      gear: rackGear(show, rack.id),
      ru: frontRowsUsed(show, rack.id),
      problems: rackProblems(show, rack).size,
      contents: contents(show, rack),
    }))
    .filter(({ rack, cables, gear }) =>
      found(query, [rack.name, rack.location, ...cables.map((c) => c.name), ...gear.flatMap((g) => [g.name, g.model])]),
    )

  type Row = (typeof allRows)[number]
  const sortValue = (row: Row, key: SortKey): SortValue => {
    switch (key) {
      case 'name':
        return row.rack.name
      case 'location':
        return row.rack.location
      case 'gear':
        return row.gear.reduce((n, g) => n + g.qty, 0)
      case 'ru':
        return row.ru
      case 'cables':
        return row.cables.length
      case 'contents':
        return row.contents
    }
  }
  const rows = sortItems(allRows, view.sort, sortValue)

  // An open rack gets the whole tab.
  if (selected) {
    return (
      <RackPage
        key={selected.id}
        show={show}
        rack={selected}
        update={update}
        onClose={() => onSelect(null)}
        onOpenCable={onOpenCable}
        onOpenGear={onOpenGear}
      />
    )
  }

  return (
    <div className="split no-editor">
      <section className="pane">
        <div className="toolbar">
          <button className="primary" onClick={addNewRack}>
            Add rack
          </button>
          <Search value={query} onChange={setQuery} placeholder="Search racks, their gear and interconnects…" />
          {unracked + loose > 0 && (
            <span className="warn small">
              ⚠ {andList([unracked ? plural(unracked, 'interconnect') : '', loose ? plural(loose, 'panel') : ''].filter(Boolean))}{' '}
              {unracked + loose === 1 ? "isn't" : "aren't"} in a rack
            </span>
          )}
          <span className="spacer" />
          <button onClick={onOpenPrint} title="Opens the rack drawings on the Print tab">
            Print rack drawings…
          </button>
        </div>

        {show.racks.length === 0 ? (
          <div className="empty">
            <p>No racks yet.</p>
            <p className="muted">
              Add a rack here, set a cable's deployment to Interconnect and name its rack when asked, or
              pick a rack for gear in the Gear tab.
            </p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="grid">
              <thead>
                <SortHeaders
                  columns={COLUMNS}
                  sort={view.sort}
                  onSort={(key) => setView((v) => ({ ...v, sort: nextSort(v.sort, key) }))}
                />
              </thead>
              <tbody>
                {rows.map(({ rack, cables, gear, ru, problems, contents: summary }) => (
                  <tr
                    key={rack.id}
                    className="clickable"
                    onClick={() => onSelect(rack.id)}
                  >
                    <td className="strong nowrap">{rack.name || <span className="muted">Unnamed</span>}</td>
                    <td>{rack.location}</td>
                    <td className="num">{gear.reduce((n, g) => n + g.qty, 0) || ''}</td>
                    <td
                      className={problems ? 'num nowrap warn' : 'num nowrap'}
                      title={problems ? `${plural(problems, 'unit')} overlapping or above the top of the rack` : undefined}
                    >
                      {problems > 0 && '⚠ '}
                      {ru || rack.size ? `${ru}${rack.size ? ` / ${rack.size}` : ''}U` : ''}
                    </td>
                    <td className="num">{cables.length}</td>
                    <td className="muted clip wide-clip" title={summary}>
                      {summary}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length === 0 && <p className="muted pad">No racks match “{query}”.</p>}
          </div>
        )}
      </section>
    </div>
  )
}
