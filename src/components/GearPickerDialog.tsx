import { useState } from 'react'
import { categoryById, gearLabel, gearRu } from '../gear'
import { listKeys, usePicks } from '../picking'
import { isHalfWidth } from '../racking'
import { compareText } from '../sorting'
import { found, makeAndModel } from '../text'
import type { Gear, Rack, Show } from '../types'
import { Dialog } from './Dialog'
import { PickerSearch } from './PickerList'

interface Props {
  show: Show
  rack: Rack
  onAdd: (gearIds: string[]) => void
  onCancel: () => void
}

// Picks several pieces of gear to put in a rack: click to pick one, Shift-click to pick
// everything between, or click and drag down the list. From the keyboard, down goes into
// the list and Space or Enter picks.
export function GearPickerDialog({ show, rack, onAdd, onCancel }: Props) {
  const [query, setQuery] = useState('')
  const order = (g: Gear) => {
    const i = show.gearCategories.findIndex((c) => c.id === g.categoryId)
    return i < 0 ? show.gearCategories.length : i
  }
  const rows = show.gear
    .filter((g) => g.rackId !== rack.id && !g.steck)
    .filter((g) =>
      found(query, [g.name, g.manufacturer, g.model, categoryById(show, g.categoryId)?.name, show.racks.find((r) => r.id === g.rackId)?.name]),
    )
    .sort((a, b) => order(a) - order(b) || compareText(gearLabel(a), gearLabel(b)))

  const picks = usePicks(
    rows.map((g) => g.id),
    true,
  )

  const chosen = rows.filter((g) => picks.has(g.id)).map((g) => g.id)
  const name = rack.name || 'this rack'

  return (
    <Dialog
      title={`Add gear to ${name}`}
      className="picker-dialog"
      onClose={onCancel}
      onSubmit={() => chosen.length && onAdd(chosen)}
      actions={
        <>
          <button type="button" onClick={() => picks.set(rows.map((g) => g.id), true)} disabled={!rows.length}>
            Pick all{query.trim() ? ' shown' : ''}
          </button>
          <button type="button" onClick={picks.clear} disabled={!picks.size}>
            Clear
          </button>
          <span className="spacer" />
          <button type="button" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={!chosen.length}>
            Add {chosen.length || ''} to {name}
          </button>
        </>
      }
    >
      <p className="muted small">Click to pick, Shift-click to pick everything between, or click and drag down the list.</p>
      <PickerSearch
        className="picker-search"
        value={query}
        onChange={setQuery}
        placeholder="Search names, models, categories, racks…"
        enterPicks={false}
      />
      <ul className="picker-list" role="listbox" aria-multiselectable="true" onKeyDown={listKeys}>
        {rows.map((g, i) => {
          const ru = gearRu(show, g)
          const where = show.racks.find((r) => r.id === g.rackId)
          const model = g.name.trim() ? makeAndModel(g) : ''
          const showCategory = i === 0 || rows[i - 1].categoryId !== g.categoryId
          return (
            <li key={g.id} className="picker-group-wrap">
              {showCategory && <div className="picker-group">{categoryById(show, g.categoryId)?.name ?? 'Uncategorized'}</div>}
              <div
                role="option"
                aria-selected={picks.has(g.id)}
                className={picks.has(g.id) ? 'picker-row picked' : 'picker-row'}
                tabIndex={-1}
                {...picks.tick(g.id)}
                {...picks.row(g.id)}
                // Clicking leaves you in the search box.
                onMouseDown={(e) => e.preventDefault()}
                onKeyDown={(e) => {
                  if (e.key !== ' ' && e.key !== 'Enter') return
                  e.preventDefault()
                  picks.toggle(g.id, e.shiftKey)
                }}
              >
                <input type="checkbox" readOnly tabIndex={-1} checked={picks.has(g.id)} aria-hidden="true" />
                <span className="picker-name">
                  {gearLabel(g)}
                  {g.qty > 1 && ` ×${g.qty}`}
                </span>
                <span className="muted small picker-detail">
                  {[model, ru ? `${ru * g.qty}U${isHalfWidth(show, g) ? ' half' : ''}` : 'no rack size', where ? `in ${where.name || 'another rack'}` : '']
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </div>
            </li>
          )
        })}
      </ul>
      {rows.length === 0 && (
        <p className="muted small">{query.trim() ? `Nothing matches “${query}”.` : 'All the gear in the show is already in this rack.'}</p>
      )}
    </Dialog>
  )
}
