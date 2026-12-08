import { useState, type InputHTMLAttributes } from 'react'

// The search box at the top of a tab.
export function Search({ value, onChange, placeholder }: { value: string; onChange: (value: string) => void; placeholder: string }) {
  return <input className="search" type="search" placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
}

interface DraftProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> {
  value: string
  onCommit: (value: string) => void
  // Whether what's typed will do. If it won't, it's marked, and put back on leaving.
  valid?: (value: string) => boolean
}

// A field that changes when you leave it, rather than as you type.
export function DraftInput({ value, onCommit, valid, className, ...rest }: DraftProps) {
  const [draft, setDraft] = useState<string | null>(null)
  const ok = draft == null || !valid || valid(draft)
  return (
    <input
      {...rest}
      className={ok ? className : `${className ?? ''} invalid`}
      value={draft ?? value}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft != null && draft !== value && ok) onCommit(draft)
        setDraft(null)
      }}
    />
  )
}

// A count that can be cleared while typing; it's put back if it's left empty.
export function CountInput({ value, label, onSet }: { value: number; label: string; onSet: (n: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <input
      className="count-input"
      type="number"
      min="1"
      max="200"
      aria-label={label}
      title={label}
      value={draft ?? value}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => {
        setDraft(e.target.value)
        const n = Math.floor(Number(e.target.value))
        if (n >= 1 && n <= 200) onSet(n)
      }}
      onBlur={() => setDraft(null)}
    />
  )
}
