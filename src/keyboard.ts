import type { KeyboardEvent } from 'react'

// Inputs you press rather than type in.
const PRESSED = ['checkbox', 'radio', 'button', 'submit', 'range', 'color']

const typedIn = (el: EventTarget | null) =>
  el instanceof HTMLSelectElement || (el instanceof HTMLInputElement && !PRESSED.includes(el.type))

// A letter or a number, with nothing held down but Shift.
export const isTyped = (e: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey'>): boolean => !e.metaKey && !e.ctrlKey && !e.altKey && /^[\p{L}\p{N}]$/u.test(e.key)

// Whether a key press is going into a text field (where N is just a letter).
export function isTyping(target: EventTarget | null): boolean {
  return typedIn(target) || target instanceof HTMLTextAreaElement || (target instanceof HTMLElement && target.isContentEditable)
}

// What Enter stops at, in order: the fields you can see and change.
export const fieldsIn = (form: HTMLElement) =>
  [...form.querySelectorAll<HTMLElement>('input, select, textarea, [role="radio"][tabindex="0"]')].filter(
    (el) => !el.matches(':disabled, [type="color"], thead *, .pick *') && el.tabIndex >= 0 && el.offsetParent !== null,
  )

const follows = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)

// On a folded section's heading: ↑ and ↓ go to the other headings, and Shift+Enter back to
// the field above. Enter is the button's own: it opens the section (see Fold).
function headingKeys(e: KeyboardEvent<HTMLElement>, head: HTMLElement): void {
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.key]
  const heads = [...e.currentTarget.querySelectorAll<HTMLElement>('.fold-head')]
  const next = step
    ? heads[heads.indexOf(head) + step]
    : e.key === 'Enter' && e.shiftKey
      ? fieldsIn(e.currentTarget).findLast((el) => follows(el, head))
      : undefined
  if (!step && !next) return
  e.preventDefault()
  next?.focus()
}

// For a form or a table: Enter moves to the next field (Shift+Enter, back), so it can be
// filled in without the mouse, and Escape leaves the field, so N starts a cable. Folded
// sections are passed over, until they're all that's left. A cable's channels have their own
// Enter (down the column), and notes take it as a new line.
export function fieldKeys(e: KeyboardEvent<HTMLElement>): void {
  const t = e.target as HTMLElement
  if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || t.closest('.tails, .dialog')) return
  if (t.matches('.fold-head')) {
    headingKeys(e, t)
    return
  }
  if (e.key === 'Escape' && (t instanceof HTMLInputElement || isTyping(t))) {
    t.blur()
    return
  }
  if (e.key !== 'Enter' || !(typedIn(t) || t.getAttribute('role') === 'radio')) return
  const form = e.currentTarget
  const back = e.shiftKey
  const move = () => {
    const stops = fieldsIn(form)
    const next =
      stops[stops.indexOf(t) + (back ? -1 : 1)] ??
      (back ? undefined : [...form.querySelectorAll<HTMLElement>('.fold-head[aria-expanded="false"]')].find((head) => follows(t, head)))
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
