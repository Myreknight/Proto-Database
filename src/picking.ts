// Picking things: ticking rows, and the searchable lists in dialogs.

import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent, type PointerEvent } from 'react'
import { isTyping } from './keyboard'

// --- Ticking rows ----------------------------------------------------------------

export interface Picks {
  size: number
  // Whether to show what can be done with them. Not while the first ones are still being
  // dragged over: that would move the rows out from under the pointer.
  ready: boolean
  has: (id: string) => boolean
  set: (ids: string[], on: boolean) => void
  clear: () => void
  // Ticks or unticks one; with Shift, everything from the last one to it.
  toggle: (id: string, shift: boolean) => void
  // For what's clicked to tick a row, and the row itself (which a drag passes over).
  tick: (id: string) => { onPointerDown: (e: PointerEvent) => void; onClick: (e: MouseEvent) => void }
  row: (id: string) => { onPointerEnter: () => void }
}

// Rows ticked to do something to several at once: click one, Shift-click for everything
// between, or click and drag down the list. `order` is the rows as they're showing. Esc
// unticks them all, outside a dialog.
export function usePicks(order: string[], inDialog = false): Picks {
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set())
  // The last one ticked, for Shift-click.
  const anchor = useRef<string | null>(null)
  // A drag: where it started, whether it's ticking or unticking, and if it's left that row.
  const drag = useRef<{ id: string; on: boolean; moved: boolean } | null>(null)
  const [starting, setStarting] = useState(false)

  const clear = () => {
    setPicked(new Set())
    anchor.current = null
  }

  useEffect(() => {
    const stop = () => {
      setStarting(false)
      // Once the click that ends the drag has been and gone.
      setTimeout(() => (drag.current = null))
    }
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)
    return () => {
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
    }
  }, [])

  const any = picked.size > 0
  useEffect(() => {
    if (inDialog || !any) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isTyping(e.target)) clear()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [inDialog, any])

  const set = (ids: string[], on: boolean) =>
    setPicked((prev) => {
      const next = new Set(prev)
      for (const id of ids) {
        if (on) next.add(id)
        else next.delete(id)
      }
      return next
    })

  const between = (a: string | null, b: string) => {
    const [from, to] = [a == null ? -1 : order.indexOf(a), order.indexOf(b)]
    return from < 0 || to < 0 ? [b] : order.slice(Math.min(from, to), Math.max(from, to) + 1)
  }

  const toggle = (id: string, shift: boolean) => {
    set(shift ? between(anchor.current, id) : [id], !picked.has(id))
    anchor.current = id
  }

  return {
    size: picked.size,
    ready: any && !starting,
    has: (id) => picked.has(id),
    set,
    clear,
    toggle,
    tick: (id) => ({
      onPointerDown: (e) => {
        if (e.button === 0 && e.pointerType !== 'touch' && !e.shiftKey) drag.current = { id, on: !picked.has(id), moved: false }
      },
      onClick: (e) => {
        e.stopPropagation()
        // Dragging back to the row it started on isn't a click.
        if (!drag.current?.moved) toggle(id, e.shiftKey)
      },
    }),
    row: (id) => ({
      onPointerEnter: () => {
        const d = drag.current
        if (!d || (d.id === id && !d.moved)) return
        d.moved = true
        if (!any) setStarting(true)
        set(between(d.id, id), d.on)
        anchor.current = id
      },
    }),
  }
}

// What the ticked ones all have, or MIXED if it's not the same.
export const MIXED = '__mixed'

export function common<T, V>(list: T[], get: (item: T) => V): V | typeof MIXED {
  if (!list.length) return MIXED
  const first = get(list[0])
  return list.every((item) => get(item) === first) ? first : MIXED
}

// --- Searchable lists ------------------------------------------------------------

export interface PickGroup<T> {
  title: string
  rows: T[]
  // Listed only while searching, so they don't bury the rest.
  searchOnly?: boolean
}

export interface FoundGroup<T> {
  title: string
  rows: T[]
  // How many are waiting for a search.
  hidden: number
}

// The groups with anything in them for this search.
export function findIn<T>(groups: PickGroup<T>[], query: string, matches: (row: T) => boolean): FoundGroup<T>[] {
  const searching = !!query.trim()
  return groups
    .map(({ title, rows, searchOnly }) =>
      searchOnly && !searching ? { title, rows: [], hidden: rows.length } : { title, rows: searching ? rows.filter(matches) : rows, hidden: 0 },
    )
    .filter((g) => g.rows.length > 0 || g.hidden > 0)
}

const optionsBy = (el: HTMLElement) => [
  ...(el.closest('.dialog')?.querySelectorAll<HTMLElement>('.pp-list .pp-option:not(:disabled), .picker-row') ?? []),
]

// In a list's search box: down goes into the list, and Enter takes the first one.
export function searchKeys(e: ReactKeyboardEvent<HTMLInputElement>, enterPicks = true): void {
  if (e.key !== 'ArrowDown' && !(e.key === 'Enter' && enterPicks)) return
  e.preventDefault()
  const first = optionsBy(e.currentTarget)[0]
  if (e.key === 'Enter') first?.click()
  else first?.focus()
}

// In the list: up and down move along it, and up from the top goes back to the search box.
export function listKeys(e: ReactKeyboardEvent<HTMLElement>): void {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
  const options = optionsBy(e.currentTarget)
  const at = options.indexOf(e.target as HTMLElement)
  if (at < 0) return
  e.preventDefault()
  const next = at + (e.key === 'ArrowDown' ? 1 : -1)
  if (next < 0) e.currentTarget.closest('.dialog')?.querySelector<HTMLElement>('input[type=search]')?.focus()
  else options[Math.min(next, options.length - 1)].focus()
}
