import type { Rack } from '../types'

const NEW = '__new'

// A menu of the show's racks, or a new one.
export function RackSelect({
  racks,
  value,
  none,
  onPick,
  onNew,
}: {
  racks: Rack[]
  value: string | null
  // What no rack reads as.
  none: string
  onPick: (rackId: string | null) => void
  onNew: () => void
}) {
  return (
    <select value={value ?? ''} onChange={(e) => (e.target.value === NEW ? onNew() : onPick(e.target.value || null))}>
      <option value="">{none}</option>
      {racks.map((r) => (
        <option key={r.id} value={r.id}>
          {r.name || 'Unnamed rack'}
        </option>
      ))}
      <option value={NEW}>+ New rack…</option>
    </select>
  )
}
