import { useState } from 'react'
import type { Update } from '../App'
import { newId } from '../ids'
import { bundleFlags, bundleLengthMismatch, cableContents } from '../show'
import { nextSort, sortItems, type SortState, type SortValue } from '../sorting'
import { found, plural } from '../text'
import type { Bundle, Show } from '../types'
import { useViewSetting } from '../viewSettings'
import { BundlePane } from './BundlePane'
import { Search } from './Fields'
import { SortHeaders, type SortColumn } from './SortHeaders'

interface Props {
  show: Show
  update: Update
  selectedId: string | null
  onSelect: (id: string | null) => void
  onOpenCable: (id: string) => void
  onOpenPrint: () => void
}

type SortKey = 'name' | 'from' | 'to' | 'length' | 'cables' | 'flag' | 'contents'

const COLUMNS: SortColumn<SortKey>[] = [
  { key: 'name', label: 'Name' },
  { key: 'from', label: 'From' },
  { key: 'to', label: 'To' },
  { key: 'length', label: 'Length' },
  { key: 'cables', label: 'Cables', num: true },
  { key: 'flag', label: 'Flag' },
  { key: 'contents', label: 'Contents' },
]

const VIEW_KEY = 'proto-database:bundle-view'

export function BundlesView({ show, update, selectedId, onSelect, onOpenCable, onOpenPrint }: Props) {
  const [query, setQuery] = useState('')
  const [view, setView] = useViewSetting<{ sort: SortState<SortKey> }>(VIEW_KEY, { sort: null })
  const selected = show.bundles.find((b) => b.id === selectedId) ?? null


  const addBundle = () => {
    const bundle: Bundle = { id: newId(), name: '', from: '', to: '', length: null, notes: '' }
    update((s) => ({ ...s, bundles: [...s.bundles, bundle] }))
    onSelect(bundle.id)
  }

  const allRows = show.bundles
    .map((bundle) => {
      const cables = show.cables.filter((c) => c.bundleId === bundle.id)
      return {
        bundle,
        cables,
        contents: cableContents(show, cables),
        flagged: cables.filter((c) => bundleLengthMismatch(show, c)).length,
        flags: bundleFlags(show, bundle.id),
      }
    })
    .filter(({ bundle, cables }) => found(query, [bundle.name, bundle.from, bundle.to, ...cables.map((c) => c.name)]))

  type Row = (typeof allRows)[number]
  const sortValue = (row: Row, key: SortKey): SortValue => {
    switch (key) {
      case 'name':
        return row.bundle.name
      case 'from':
        return row.bundle.from
      case 'to':
        return row.bundle.to
      case 'length':
        return row.bundle.length
      case 'cables':
        return row.cables.length
      case 'flag':
        return row.flags.place ?? ''
      case 'contents':
        return row.contents
    }
  }
  const rows = sortItems(allRows, view.sort, sortValue)

  return (
    <div className={selected ? 'split' : 'split no-editor'}>
      <section className="pane">
        <div className="toolbar">
          <button className="primary" onClick={addBundle}>
            Add bundle
          </button>
          <Search value={query} onChange={setQuery} placeholder="Search bundles and their cables…" />
          <span className="spacer" />
          <button onClick={onOpenPrint} title="Opens the bundle sheets on the Print tab">
            Print bundle sheets…
          </button>
        </div>

        {show.bundles.length === 0 ? (
          <div className="empty">
            <p>No bundles yet.</p>
            <p className="muted">A bundle groups cables that run together along the same path.</p>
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
                {rows.map(({ bundle, cables, contents: summary, flagged, flags }) => (
                  <tr
                    key={bundle.id}
                    className={bundle.id === selectedId ? 'selected' : undefined}
                    onClick={() => onSelect(bundle.id)}
                  >
                    <td className="strong nowrap">{bundle.name || <span className="muted">Unnamed</span>}</td>
                    <td>{bundle.from}</td>
                    <td>{bundle.to}</td>
                    <td className="nowrap">
                      {bundle.length != null ? `${bundle.length}'` : ''}
                      {flagged > 0 && (
                        <span className="warn" title={`${plural(flagged, "cable length doesn't", "cable lengths don't")} match`}>
                          {' '}
                          ⚠ {flagged}
                        </span>
                      )}
                    </td>
                    <td className="num">{cables.length}</td>
                    <td className="nowrap">
                      {flags.flagged > 0 && (
                        <>
                          ⚑ {flags.place}{' '}
                          <span className="muted">
                            {flags.flagged}/{flags.total}
                          </span>
                        </>
                      )}
                      {flags.reversed.size > 0 && (
                        <span className="warn" title={`${flags.reversed.size} flagged at the opposite end`}>
                          {' '}
                          ⚠ {flags.reversed.size}
                        </span>
                      )}
                    </td>
                    <td className="muted clip wide-clip" title={summary}>
                      {summary}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {rows.length === 0 && <p className="muted pad">No bundles match “{query}”.</p>}
          </div>
        )}
      </section>

      {selected && (
        <BundlePane
          key={selected.id}
          show={show}
          bundle={selected}
          update={update}
          onClose={() => onSelect(null)}
          onOpenCable={onOpenCable}
        />
      )}
    </div>
  )
}
