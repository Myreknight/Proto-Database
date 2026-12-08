// The show kept in this browser. There's one, which every tab with the app open here reads
// and saves whole, so a tab picks up what the others save (changedElsewhere) before it can
// save over it.

import { newShow, normalizeShow } from './show'
import type { Show } from './types'

const KEY = 'proto-database:show'

export interface StoredShow {
  show: Show
  // What's kept, when it can't be read; `show` is then a new one, and storing anything
  // would replace it.
  unreadable: string | null
}

// What this tab last read or saved.
let last: { text: string; show: Show } | null = null

function read(): string | null {
  try {
    return localStorage.getItem(KEY)
  } catch {
    // Storage blocked: there's nothing to read.
    return null
  }
}

function parse(text: string): StoredShow {
  try {
    return { show: normalizeShow(JSON.parse(text)), unreadable: null }
  } catch {
    return { show: newShow(), unreadable: text }
  }
}

export function loadStoredShow(): StoredShow {
  const text = read()
  if (!text) return { show: newShow(), unreadable: null }
  const stored = parse(text)
  last = { text, show: stored.show }
  return stored
}

// Keeps the show in this browser. False when it couldn't (storage full or blocked).
export function storeShow(show: Show): boolean {
  // Saving what was only read would set off tabs running different versions of the app,
  // each saving its own reading of it.
  if (show === last?.show) return true
  try {
    const text = JSON.stringify(show)
    localStorage.setItem(KEY, text)
    last = { text, show }
    return true
  } catch {
    return false
  }
}

// The show as another tab has saved it, when that's not what this one has.
export function changedElsewhere(show: Show): StoredShow | null {
  const text = read()
  if (!text || text === last?.text) return null
  const stored = parse(text)
  if (stored.unreadable === null) stored.show = reuse(show, stored.show)
  last = { text, show: stored.show }
  return stored
}

type Fields = Record<string, unknown>

// `next`, made from the parts of `was` that haven't changed, so undo doesn't end up holding
// a whole copy of the show for every change. Things in lists go by id.
function reuse<T>(was: unknown, next: T): T {
  if (!was || !next || typeof was !== 'object' || typeof next !== 'object') return next
  if (Array.isArray(was) !== Array.isArray(next)) return next
  if (Array.isArray(was) && Array.isArray(next)) {
    const byId = new Map(was.map((v) => [v?.id, v]))
    const list = next.map((v, i) => reuse(v?.id === undefined ? was[i] : byId.get(v.id), v))
    return (list.length === was.length && list.every((v, i) => v === was[i]) ? was : list) as T
  }
  const [a, b] = [was as Fields, next as Fields]
  const keys = Object.keys(b)
  const made = Object.fromEntries(keys.map((k) => [k, reuse(a[k], b[k])]))
  return (keys.length === Object.keys(a).length && keys.every((k) => made[k] === a[k]) ? a : made) as T
}
