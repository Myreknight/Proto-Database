import type { ReactNode } from 'react'
import { downloadCsv, pickCsv } from '../files'
import { fieldKeys } from '../keyboard'
import type { Show } from '../types'
import { Search } from './Fields'
import { Notice } from './Notice'

interface Props {
  // The Add button, with whatever goes before it.
  before?: ReactNode
  add: string
  onAdd: () => void
  query: string
  onQuery: (query: string) => void
  searchFor: string
  // After the search box, and before the CSV buttons.
  filters?: ReactNode
  actions?: ReactNode
  // Takes in a CSV, and says what came of it.
  onImport: (text: string) => string
  // Makes the CSV; null when there's nothing to put in it. Its file is named for `what` it is.
  onExport: (() => string) | null
  show: Show
  what: string
  notice: string | null
  onNotice: (text: string | null) => void
  legend: ReactNode
  className?: string
  head: ReactNode
  // Said under the table when no rows are showing.
  empty: string | null
  children: ReactNode
}

// A tab that's one table you type into: search it, add to it, and bring it in and out as a
// CSV. Enter moves from field to field.
export function EditableTable({
  before,
  add,
  onAdd,
  query,
  onQuery,
  searchFor,
  filters,
  actions,
  onImport,
  onExport,
  show,
  what,
  notice,
  onNotice,
  legend,
  className,
  head,
  empty,
  children,
}: Props) {
  const importCsv = async () => {
    const text = await pickCsv()
    if (text != null) onNotice(onImport(text))
  }

  return (
    <section className="pane">
      <div className="toolbar">
        {before}
        <button className="primary" onClick={onAdd}>
          {add}
        </button>
        <Search value={query} onChange={onQuery} placeholder={searchFor} />
        {filters}
        <span className="spacer" />
        {actions}
        <button onClick={importCsv}>Import CSV…</button>
        <button onClick={() => onExport && downloadCsv(show, what, onExport())} disabled={!onExport}>
          Export CSV
        </button>
      </div>
      <p className="legend muted small">{legend}</p>
      <Notice text={notice} onClose={() => onNotice(null)} />
      <div className="table-wrap">
        <table className={className ? `grid editable ${className}` : 'grid editable'} onKeyDown={fieldKeys}>
          <thead>{head}</thead>
          <tbody>{children}</tbody>
        </table>
        {empty && <p className="muted pad">{empty}</p>}
      </div>
    </section>
  )
}
