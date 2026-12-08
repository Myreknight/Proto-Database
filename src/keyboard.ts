import type { KeyboardEvent } from 'react'

// Inputs you press rather than type in.
const PRESSED = ['checkbox', 'radio', 'button', 'submit', 'range', 'color']

const typedIn = (el: EventTarget | null) =>
  el instanceof HTMLSelectElement || (el instanceof HTMLInputElement && !PRESSED.includes(el.type))

// Whether a key press is going into a text field (where N is just a letter).
export function isTyping(target: EventTarget | null): boolean {
  return typedIn(target) || target instanceof HTMLTextAreaElement || (target instanceof HTMLElement && target.isContentEditable)
}

// For a form or a table: Enter moves to the next field (Shift+Enter, back), so it can be
// filled in without the mouse, and Escape leaves the field, so N starts a cable. A cable's
// channels have their own Enter (down the column), and notes take it as a new line.
export function fieldKeys(e: KeyboardEvent<HTMLElement>): void {
  const t = e.target as HTMLElement
  if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || t.closest('.tails, .dialog')) return
  if (e.key === 'Escape' && (t instanceof HTMLInputElement || isTyping(t))) {
    t.blur()
    return
  }
  if (e.key !== 'Enter' || !(typedIn(t) || t.getAttribute('role') === 'radio')) return
  const form = e.currentTarget
  const back = e.shiftKey
  const move = () => {
    const stops = [...form.querySelectorAll<HTMLElement>('input, select, textarea, [role="radio"][tabindex="0"]')].filter(
      (el) => !el.matches(':disabled, [type="color"], thead *, .pick *') && el.tabIndex >= 0 && el.offsetParent !== null,
    )
    const next = stops[stops.indexOf(t) + (back ? -1 : 1)]
    if (next) next.focus()
    else t.blur()
  }
  // A field with suggestions lets the browser take the Enter first (picking the highlighted
  // one), then moves on; anything else moves right away.
  if (t.hasAttribute('list')) {
    window.setTimeout(move, 0)
  } else {
    e.preventDefault()
    move()
  }
}
