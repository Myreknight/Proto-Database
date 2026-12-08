import { useEffect, useRef } from 'react'
import type { Picks } from '../picking'

// A checkbox over several others: ticked when they all are, dashed when some are.
export function TickSome({ done, of, label, onChange }: { done: number; of: number; label: string; onChange: (on: boolean) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  const all = of > 0 && done === of
  const some = done > 0 && !all
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = some
  }, [some])
  return (
    <input
      ref={ref}
      type="checkbox"
      checked={all}
      aria-label={label}
      onClick={(e) => e.stopPropagation()}
      onChange={() => onChange(!all)}
    />
  )
}

// Ticks all of a table's rows, or a group's.
export function TickAll({ picks, ids, label }: { picks: Picks; ids: string[]; label: string }) {
  return <TickSome done={ids.filter(picks.has).length} of={ids.length} label={label} onChange={(on) => picks.set(ids, on)} />
}

// The cell that ticks one row.
export function TickCell({ picks, id, label }: { picks: Picks; id: string; label: string }) {
  return (
    <td className="pick" {...picks.tick(id)}>
      <input type="checkbox" checked={picks.has(id)} aria-label={label} onChange={() => {}} />
    </td>
  )
}
