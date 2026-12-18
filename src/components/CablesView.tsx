import { useMemo, useState } from 'react'
import type { Update } from '../App'
import type { PatchReport } from '../gear'
import {
  bundleById,
  bundleLengthMismatch,
  cableRack,
  linkedCables,
  describeLength,
  newCable,
  totalLength,
  typeById,
  visibleTails,
} from '../show'
import {
  compareValues,
  nextSort,
  sortItems,
  type SortState,
  type SortValue,
} from '../sorting'
import { isTrunkRun, tailAt } from '../tails'
import { found, plural } from '../text'
import type { Bundle, Cable, Rack, Show } from '../types'
import { useViewSetting } from '../viewSettings'
import { CableEditor } from './CableEditor'
import { Search } from './Fields'
import { FoldMark } from './Fold'
import { SortHeaders, type SortColumn } from './SortHeaders'

interface Props {
  show: Show
  update: Update
  selectedId: string | null
  onSelect: (id: string | null) => void
  onOpenBundle: (id: string) => void
  onOpenRack: (id: string) => void
  onOpenGear: (id: string) => void
  onOpenTails: (typeId: string) => void
  patches: PatchReport
}

type SortKey = 'name' | 'type' | 'tails' | 'deployment' | 'bundle' | 'from' | 'to' | 'length' | 'named'

interface ViewState {
  sort: SortState<SortKey>
  grouped: boolean
  // The groups folded away under their headings, by key (see buildGroups).
  folded: string[]
}

// What isn't in a bundle or a rack.
const REST = 'rest'

const COLUMNS: SortColumn<SortKey>[] = [
  { key: 'name', label: 'Name' },
  { key: 'type', label: 'Type' },
  { key: 'tails', label: 'Tails A / B' },
  { key: 'deployment', label: 'Deployment' },
  { key: 'bundle', label: 'Bundle / Rack' },
  { key: 'from', label: 'From' },
  { key: 'to', label: 'To' },
  { key: 'length', label: 'Length' },
  { key: 'named', label: 'Named', num: true },
]

const VIEW_KEY = 'proto-database:cable-view'

// A cell on one line, cut off with "…" when it doesn't fit; pointing at it shows the rest.
function Clip({ text }: { text: string }) {
  return text ? <td title={text}>{text}</td> : <td className="muted">—</td>
}

// With extensions, the whole length comes first, so it isn't what gets cut off.
function lengthText(cable: Cable): string {
  const total = cable.segments.length > 1 ? totalLength(cable) : null
  return total == null ? describeLength(cable) : `${total}' (${cable.segments.map((g) => g.length).join(' + ')})`
}

export function CablesView({ show, update, selectedId, onSelect, onOpenBundle, onOpenRack, onOpenGear, onOpenTails, patches }: Props) {
  const [query, setQuery] = useState('')
  const [view, setView] = useViewSetting<ViewState>(VIEW_KEY, { sort: null, grouped: true, folded: [] })
  const selected = show.cables.find((c) => c.id === selectedId) ?? null

  const setFolded = (key: string, fold: boolean) =>
    setView((v) => ({ ...v, folded: fold ? [...v.folded, key] : v.folded.filter((k) => k !== key) }))

  // Opening a cable from anywhere, or moving it to another group, opens the group it's in.
  // You can still fold that group afterwards.
  const selectedIn = selected && (bundleById(show, selected.bundleId)?.id ?? cableRack(show, selected)?.id ?? REST)
  const shownAt = selected && `${selected.id} ${selectedIn}`
  const [lastShownAt, setLastShownAt] = useState<string | null>(null)
  if (shownAt !== lastShownAt) {
    setLastShownAt(shownAt)
    if (selectedIn && view.folded.includes(selectedIn)) setFolded(selectedIn, false)
  }

  const rows = useMemo(() => {
    return show.cables
      .map((cable) => {
        const type = typeById(show, cable.typeId)
        const tails = visibleTails(show, cable)
        const tailA = tailAt(show, cable, 'A')
        const tailB = tailAt(show, cable, 'B')
        return {
          cable,
          type,
          tails,
          named: tails.filter((t) => t.name.trim()).length,
          bundle: bundleById(show, cable.bundleId),
          rack: cableRack(show, cable),
          path: linkedCables(show, cable),
          tailsText: isTrunkRun(show, cable) && (tailA || tailB) ? `${tailA?.name ?? '—'} / ${tailB?.name ?? '—'}` : '',
        }
      })
      .filter(({ cable, type, tails, bundle, rack }) =>
        found(query, [
          cable.name,
          type?.name,
          cable.from,
          cable.to,
          cable.deployment,
          rack?.name,
          bundle?.name,
          ...tails.map((t) => t.name),
        ]),
      )
  }, [show, query])

  type Row = (typeof rows)[number]

  const sortValue = (row: Row, key: SortKey): SortValue => {
    switch (key) {
      case 'name':
        return row.cable.name
      case 'type':
        return row.type?.name ?? ''
      case 'tails':
        return row.tailsText
      case 'deployment':
        return row.cable.deployment
      case 'bundle':
        return row.bundle?.name ?? row.rack?.name ?? ''
      case 'from':
        return row.cable.from
      case 'to':
        return row.cable.to
      case 'length':
        return totalLength(row.cable)
      case 'named':
        return row.named
    }
  }

  const sortRows = (list: Row[]) => sortItems(list, view.sort, sortValue)

  // Bundles, then racks (each in their own order, or by name when sorting on that
  // column), then everything that's in neither.
  type Group = { key: string; bundle: Bundle | null; rack: Rack | null; rows: Row[] }
  const buildGroups = (): Group[] => {
    if (!view.grouped) return [{ key: 'all', bundle: null, rack: null, rows: sortRows(rows) }]
    const byName = <T extends { name: string }>(list: T[]) => {
      if (view.sort?.key !== 'bundle') return list
      const dir = view.sort.dir
      return [...list].sort((a, b) => compareValues(a.name, b.name, dir))
    }
    const bundles = byName(show.bundles.filter((b) => rows.some((r) => r.bundle?.id === b.id)))
    const racks = byName(show.racks.filter((k) => rows.some((r) => r.rack?.id === k.id)))
    const list: Group[] = [
      ...bundles.map((bundle) => ({
        key: bundle.id,
        bundle,
        rack: null,
        rows: sortRows(rows.filter((r) => r.bundle?.id === bundle.id)),
      })),
      ...racks.map((rack) => ({
        key: rack.id,
        bundle: null,
        rack,
        rows: sortRows(rows.filter((r) => r.rack?.id === rack.id)),
      })),
    ]
    const rest = rows.filter((r) => !r.bundle && !r.rack)
    if (rest.length) list.push({ key: REST, bundle: null, rack: null, rows: sortRows(rest) })
    return list
  }
  const groups = buildGroups()

  // Group rows only help once at least one bundle or rack is in use.
  const showGroupRows = view.grouped && groups.some((g) => g.bundle || g.rack)
  // A search shows what it finds, folded or not.
  const searching = query.trim() !== ''

  const toggleSort = (key: SortKey) => setView((v) => ({ ...v, sort: nextSort(v.sort, key) }))

  const addCable = () => {
    const cable = newCable(show)
    update((s) => ({ ...s, cables: [...s.cables, cable] }))
    onSelect(cable.id)
  }

  return (
    <div className={selected ? 'split' : 'split no-editor'}>
      <section className="pane">
        <div className="toolbar">
          <button className="primary" onClick={addCable} title="Add a cable (press N from anywhere)">
            Add cable <kbd className="key">N</kbd>
          </button>
          <Search value={query} onChange={setQuery} placeholder="Search names, tails, types, locations…" />
          <label className="check inline">
            <input
              type="checkbox"
              checked={view.grouped}
              onChange={(e) => setView((v) => ({ ...v, grouped: e.target.checked }))}
            />
            Group by bundle &amp; rack
          </label>
        </div>

        {show.cables.length === 0 ? (
          <div className="empty">
            <p>No cables yet.</p>
            <p className="muted">
              Add a cable, give it a name and type, then name its channels. A multipair trunk gets a tail
              (a fan or a box) on each end.
            </p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="grid one-line">
              <thead>
                <SortHeaders columns={COLUMNS} sort={view.sort} onSort={toggleSort} />
              </thead>
              {groups.map(({ key, bundle, rack, rows: groupRows }) => {
                const flagged = groupRows.filter((r) => bundleLengthMismatch(show, r.cable)).length
                const open = bundle ? () => onOpenBundle(bundle.id) : rack ? () => onOpenRack(rack.id) : undefined
                const count = groupRows.length
                const name = bundle
                  ? bundle.name || 'Unnamed bundle'
                  : rack
                    ? `Rack · ${rack.name || 'Unnamed rack'}`
                    : 'Not in a bundle or rack'
                const folded = showGroupRows && !searching && view.folded.includes(key)
                return (
                  <tbody key={key}>
                    {showGroupRows && (
                      <tr
                        className={open ? 'group-row clickable' : 'group-row'}
                        onClick={open}
                        title={bundle ? 'Open bundle' : rack ? 'Open rack' : undefined}
                      >
                        <td colSpan={COLUMNS.length}>
                          <button
                            className="icon group-fold"
                            aria-expanded={!folded}
                            aria-label={`Cables in ${name}`}
                            title={searching ? 'Groups stay open while you search' : folded ? 'Show these cables' : 'Fold these cables away'}
                            disabled={searching}
                            onClick={(e) => {
                              // The rest of the row opens the bundle or rack.
                              e.stopPropagation()
                              setFolded(key, !folded)
                            }}
                          >
                            <FoldMark open={!folded} />
                          </button>
                          <strong>{name}</strong>
                          <span className="muted">
                            {' · '}
                            <span className="tally">{plural(count, rack ? 'interconnect' : 'cable')}</span>
                            {bundle?.length != null && ` · ${bundle.length}'`}
                            {bundle && (bundle.from || bundle.to) && ` · ${[bundle.from, bundle.to].filter(Boolean).join(' → ')}`}
                            {rack?.location && ` · ${rack.location}`}
                          </span>
                          {flagged > 0 && <span className="warn"> · ⚠ {plural(flagged, 'length')} off</span>}
                        </td>
                      </tr>
                    )}
                    {!folded && groupRows.map(({ cable, type, tails, named, bundle: cableBundle, rack: cableRackRow, path, tailsText }) => {
                      const mismatch = bundleLengthMismatch(show, cable)
                      return (
                        <tr
                          key={cable.id}
                          className={cable.id === selectedId ? 'selected' : undefined}
                          onClick={() => onSelect(cable.id)}
                        >
                          <td className="strong" title={cable.name || undefined}>
                            {cable.color && <span className="dot" style={{ background: cable.color }} />}
                            {cable.name || <span className="muted">Unnamed</span>}
                            {path.length > 0 && (
                              <span
                                className="link-mark"
                                title={`Linked path: ${path.map((c) => c.name || 'Unnamed').join(' → ')}`}
                              >
                                🔗
                              </span>
                            )}
                          </td>
                          {type ? <Clip text={type.name} /> : <td className="warn">Missing type</td>}
                          <Clip text={tailsText} />
                          <td>
                            <span className={`pill ${cable.deployment}`}>{cable.deployment}</span>
                          </td>
                          <Clip text={cableBundle?.name ?? cableRackRow?.name ?? ''} />
                          <Clip text={cable.from} />
                          <Clip text={cable.to} />
                          <td
                            className={mismatch ? 'warn' : undefined}
                            title={mismatch ? `Bundle ${mismatch.name} is ${mismatch.length}'` : lengthText(cable) || undefined}
                          >
                            {mismatch && '⚠ '}
                            {lengthText(cable)}
                          </td>
                          <td className="num muted tally">
                            {named}/{tails.length}
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                )
              })}
            </table>
            {rows.length === 0 ? (
              <p className="muted pad">No cables match “{query}”.</p>
            ) : (
              <p className="table-count">
                <strong>
                  {rows.length < show.cables.length ? `${rows.length} of ` : ''}
                  {plural(show.cables.length, 'cable')}
                </strong>
                {showGroupRows && ` / ${plural(groups.length, 'group')}`}
              </p>
            )}
          </div>
        )}
      </section>

      {selected && (
        <CableEditor
          key={selected.id}
          show={show}
          cable={selected}
          update={update}
          onClose={() => onSelect(null)}
          onSelect={onSelect}
          onOpenGear={onOpenGear}
          onOpenTails={onOpenTails}
          patches={patches}
        />
      )}
    </div>
  )
}
