import { useDraft } from '../drafts'
import { MIXED } from '../picking'

// The fields in the bar that changes several ticked things at once.

// A text box that changes every ticked one when you press Enter (or click Set).
export function BatchText({
  label,
  value,
  list,
  type = 'text',
  clearAfter,
  placeholder,
  onSet,
}: {
  label: string
  value: string | typeof MIXED
  list?: string
  type?: 'text' | 'number'
  clearAfter?: boolean
  placeholder?: string
  onSet: (value: string) => void
}) {
  const start = value === MIXED ? '' : value
  const [draft, setDraft] = useDraft(start)
  const dirty = clearAfter ? draft.trim() !== '' : draft !== start
  const set = () => {
    if (!dirty) return
    onSet(draft)
    if (clearAfter) setDraft('')
  }
  return (
    <label className="batch-field">
      <span className="muted small">{label}</span>
      <span className="batch-input">
        <input
          type={type}
          min={type === 'number' ? 1 : undefined}
          list={list}
          value={draft}
          placeholder={value === MIXED ? 'Mixed' : placeholder}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              e.stopPropagation()
              set()
            }
          }}
        />
        {dirty && (
          <button type="button" className="small" onClick={set}>
            Set
          </button>
        )}
      </span>
    </label>
  )
}

// A menu that changes every ticked one as soon as you pick.
export function BatchSelect({
  label,
  value,
  options,
  onSet,
}: {
  label: string
  value: string | typeof MIXED
  options: { value: string; label: string }[]
  onSet: (value: string) => void
}) {
  return (
    <label className="batch-field">
      <span className="muted small">{label}</span>
      <select value={value} onChange={(e) => onSet(e.target.value)}>
        {value === MIXED && (
          <option value={MIXED} disabled>
            Mixed
          </option>
        )}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  )
}
