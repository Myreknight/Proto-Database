import { useEffect, useId, useRef, type ReactNode } from 'react'
import { fieldsIn } from '../keyboard'

// The arrow beside anything that folds: it points down while it's open.
export function FoldMark({ open }: { open: boolean }) {
  return (
    <svg className={open ? 'fold-mark open' : 'fold-mark'} viewBox="0 0 6 10" width="6" height="10" aria-hidden="true">
      <path d="m1 1 4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  )
}

// A section that folds away under its heading, which says what's inside while it's shut.
// Opened from the keyboard, it goes straight to its first field; ↑ and ↓ move between
// headings (see fieldKeys).
export function Fold({
  title,
  note,
  open,
  onToggle,
  children,
}: {
  title: string
  note?: ReactNode
  open: boolean
  onToggle: () => void
  children: ReactNode
}) {
  const id = useId()
  const body = useRef<HTMLDivElement>(null)
  const goIn = useRef(false)

  useEffect(() => {
    if (!open || !goIn.current || !body.current) return
    goIn.current = false
    const first = fieldsIn(body.current)[0] ?? body.current.querySelector('button')
    first?.focus()
  }, [open])

  return (
    <section className={open ? 'fold open' : 'fold'}>
      <button
        type="button"
        className="fold-head"
        aria-expanded={open}
        aria-controls={id}
        onClick={(e) => {
          // A click that came from a key has no click count.
          goIn.current = !open && e.detail === 0
          onToggle()
        }}
      >
        <FoldMark open={open} />
        <span className="fold-title">{title}</span>
        {note != null && <span className="fold-note">{note}</span>}
      </button>
      <div id={id} ref={body} className="fold-body" hidden={!open}>
        {open && children}
      </div>
    </section>
  )
}
