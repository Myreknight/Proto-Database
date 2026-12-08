import { useState, type ReactNode } from 'react'
import { newId } from '../ids'
import { Dialog } from './Dialog'

interface Named {
  id: string
  name: string
}

interface Props<T extends Named> {
  title: string
  intro: ReactNode
  // What one is called ("category").
  word: string
  items: T[]
  // Shown when there are none.
  empty?: string
  placeholder: string
  used: (id: string) => number
  // "Used by 3 gear entries", for the delete button of one in use.
  usedText: (n: number) => string
  onChange: (fn: (list: Named[]) => Named[]) => void
  onRemove: (item: T, used: number) => void
  onClose: () => void
}

// Rename, reorder, add and delete the things on a list.
export function NamedListDialog<T extends Named>({
  title,
  intro,
  word,
  items,
  empty,
  placeholder,
  used,
  usedText,
  onChange,
  onRemove,
  onClose,
}: Props<T>) {
  const [draft, setDraft] = useState('')

  const move = (index: number, step: -1 | 1) =>
    onChange((list) => {
      const next = [...list]
      const other = index + step
      if (other < 0 || other >= next.length) return list
      ;[next[index], next[other]] = [next[other], next[index]]
      return next
    })

  const add = () => {
    const name = draft.trim()
    if (!name) return
    onChange((list) => [...list, { id: newId(), name }])
    setDraft('')
  }

  return (
    <Dialog
      title={title}
      className="categories-dialog"
      onClose={onClose}
      actions={
        <button className="primary" onClick={onClose}>
          Done
        </button>
      }
    >
      <p className="muted">{intro}</p>
      <ul className="category-list">
        {items.map((item, i) => {
          const n = used(item.id)
          return (
            <li key={item.id}>
              <input
                className={item.name.trim() ? undefined : 'invalid'}
                value={item.name}
                aria-label={`${word[0].toUpperCase()}${word.slice(1)} name`}
                onChange={(e) => onChange((list) => list.map((x) => (x.id === item.id ? { ...x, name: e.target.value } : x)))}
              />
              <span className="muted small num">{n || ''}</span>
              <button className="icon" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up">
                ↑
              </button>
              <button className="icon" disabled={i === items.length - 1} onClick={() => move(i, 1)} aria-label="Move down">
                ↓
              </button>
              <button
                className="icon"
                onClick={() => onRemove(item, n)}
                title={n ? usedText(n) : `Delete ${word}`}
                aria-label={`Delete ${item.name || word}`}
              >
                ×
              </button>
            </li>
          )
        })}
      </ul>
      {items.length === 0 && empty && <p className="muted small">{empty}</p>}
      <form
        className="category-add"
        onSubmit={(e) => {
          e.preventDefault()
          add()
        }}
      >
        <input autoFocus value={draft} placeholder={placeholder} onChange={(e) => setDraft(e.target.value)} />
        <button type="submit" disabled={!draft.trim()}>
          Add
        </button>
      </form>
    </Dialog>
  )
}
