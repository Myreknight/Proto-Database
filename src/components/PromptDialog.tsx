import { useState } from 'react'
import { Dialog } from './Dialog'

interface Props {
  title: string
  detail: string
  label: string
  initial?: string
  suggestions?: string[]
  // Takes a number over 0 and nothing else.
  number?: boolean
  // Shown after each suggestion: ' for feet.
  unit?: string
  confirmLabel: string
  cancelLabel?: string
  onConfirm: (value: string) => void
  onCancel: () => void
}

// Asks for one thing, e.g. which rack an interconnect lives in.
export function PromptDialog({
  title,
  detail,
  label,
  initial = '',
  suggestions = [],
  number,
  unit = '',
  confirmLabel,
  cancelLabel = 'Cancel',
  onConfirm,
  onCancel,
}: Props) {
  const [value, setValue] = useState(initial)
  const valid = !number || Number(value) > 0

  return (
    <Dialog
      title={title}
      onClose={onCancel}
      onSubmit={() => valid && onConfirm(value.trim())}
      actions={
        <>
          <button type="button" onClick={onCancel}>
            {cancelLabel}
          </button>
          <button type="submit" className="primary" disabled={!valid}>
            {confirmLabel}
          </button>
        </>
      }
    >
      <p className="muted">{detail}</p>
      <label className="field">
        <span>{label}</span>
        <input
          autoFocus
          {...(number ? { type: 'number', min: 0, step: 'any' } : { list: 'prompt-suggestions' })}
          value={value}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setValue(e.target.value)}
        />
      </label>
      {!number && (
        <datalist id="prompt-suggestions">
          {suggestions.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      )}
      {suggestions.length > 0 && (
        <div className="chips">
          {suggestions.map((s) => (
            <button type="button" key={s} className="chip" onClick={() => setValue(s)}>
              {s}
              {unit}
            </button>
          ))}
        </div>
      )}
    </Dialog>
  )
}

// Asks how long an extension is.
export function ExtensionDialog({
  detail,
  suggestions,
  onConfirm,
  onCancel,
}: {
  detail: string
  suggestions: number[]
  onConfirm: (length: number) => void
  onCancel: () => void
}) {
  return (
    <PromptDialog
      title="Create extension"
      detail={detail}
      label="Length (ft)"
      number
      unit="'"
      suggestions={suggestions.map(String)}
      confirmLabel="Create extension"
      onConfirm={(value) => onConfirm(Number(value))}
      onCancel={onCancel}
    />
  )
}
