import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode, type Ref } from 'react'

interface Props {
  title: string
  onClose: () => void
  // Makes it a form: Enter in a field, or a submit button, does this.
  onSubmit?: () => void
  // The buttons along the bottom.
  actions?: ReactNode
  // The top, when it's more than the title.
  head?: ReactNode
  className?: string
  children?: ReactNode
}

// What Tab stops at.
function stopsIn(box: HTMLElement): HTMLElement[] {
  return [...box.querySelectorAll<HTMLElement>('a[href], button, input, select, textarea, [tabindex]')].filter(
    (el) => el.tabIndex >= 0 && !el.matches(':disabled') && el.offsetParent !== null,
  )
}

// Every dialog: Escape or a click outside closes it, Tab stays inside it, and closing it
// goes back to where you were.
export function Dialog({ title, onClose, onSubmit, actions, head, className, children }: Props) {
  const box = useRef<HTMLElement>(null)
  // Noted before anything in here takes the focus.
  const [opener] = useState(() => document.activeElement)

  useEffect(() => {
    const el = box.current
    if (el && !el.contains(document.activeElement)) {
      const stops = stopsIn(el)
      const first = stops.find((s) => s.matches('input, select, textarea')) ?? stops[0] ?? el
      first.focus()
    }
    return () => {
      // Unless closing it has put the focus somewhere else.
      const lost = !document.activeElement || document.activeElement === document.body
      if (lost && opener instanceof HTMLElement && opener.isConnected) opener.focus()
    }
  }, [opener])

  const onKey = (e: KeyboardEvent | globalThis.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      onClose()
      return
    }
    if (e.key !== 'Tab' || !box.current) return
    const stops = stopsIn(box.current)
    const [from, to] = e.shiftKey ? [stops[0], stops[stops.length - 1]] : [stops[stops.length - 1], stops[0]]
    const at = document.activeElement
    if (to && (at === from || !stops.includes(at as HTMLElement))) {
      e.preventDefault()
      to.focus()
    }
  }

  // Deleting what had the focus leaves it outside the dialog, so listen there too.
  useEffect(() => {
    const lost = (e: globalThis.KeyboardEvent) => {
      if (!box.current?.contains(document.activeElement)) onKey(e)
    }
    document.addEventListener('keydown', lost)
    return () => document.removeEventListener('keydown', lost)
  })

  const shared = {
    className: className ? `dialog ${className}` : 'dialog',
    role: 'dialog',
    'aria-modal': true,
    'aria-label': title,
    tabIndex: -1,
    onKeyDown: onKey,
  }
  const inside = (
    <>
      {head ?? <h2>{title}</h2>}
      {children}
      {actions && <div className="dialog-actions">{actions}</div>}
    </>
  )

  return (
    <div
      className="dialog-backdrop"
      onMouseDown={(e) => {
        e.stopPropagation()
        if (e.target === e.currentTarget) onClose()
      }}
    >
      {onSubmit ? (
        <form
          {...shared}
          ref={box as Ref<HTMLFormElement>}
          onSubmit={(e: FormEvent) => {
            e.preventDefault()
            onSubmit()
          }}
        >
          {inside}
        </form>
      ) : (
        <div {...shared} ref={box as Ref<HTMLDivElement>}>
          {inside}
        </div>
      )}
    </div>
  )
}
