import { useState } from 'react'

// What's typed in a box before it's applied. It starts over when the value changes from
// somewhere else (a new selection, an undo).
export function useDraft(value: string) {
  const [draft, setDraft] = useState(value)
  const [was, setWas] = useState(value)
  if (was !== value) {
    setWas(value)
    setDraft(value)
  }
  return [draft, setDraft] as const
}
