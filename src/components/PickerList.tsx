import type { ReactNode } from 'react'
import { listKeys, searchKeys, type FoundGroup } from '../picking'

// A dialog's search box and the list under it: type to filter, arrows to move, Enter to pick.

export function PickerSearch({
  value,
  onChange,
  placeholder,
  className = 'pp-search',
  enterPicks,
}: {
  value: string
  onChange: (value: string) => void
  placeholder: string
  className?: string
  enterPicks?: boolean
}) {
  return (
    <input
      className={className}
      type="search"
      autoFocus
      placeholder={placeholder}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      onKeyDown={(e) => searchKeys(e, enterPicks)}
    />
  )
}

export function PickerList<T>({
  groups,
  query,
  empty,
  hidden,
  children,
}: {
  groups: FoundGroup<T>[]
  query: string
  // What it says when there's nothing to list, and for a group waiting for a search.
  empty: string
  hidden: (n: number) => string
  children: (rows: T[]) => ReactNode
}) {
  return (
    <div className="pp-list" onKeyDown={listKeys}>
      {groups.length === 0 ? (
        <p className="muted small pad">{query.trim() ? `Nothing matches “${query}”.` : empty}</p>
      ) : (
        groups.map((g) => (
          <section key={g.title}>
            <h3>{g.title}</h3>
            {g.hidden > 0 ? <p className="muted small pad">{hidden(g.hidden)}</p> : children(g.rows)}
          </section>
        ))
      )}
    </div>
  )
}
