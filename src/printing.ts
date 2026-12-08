import { useEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import { today } from './text'

// How a printout's pages are set up. Label sheets print edge to edge.
const page = (size: string, margin: string) => `@media print { @page { size: ${size}; margin: ${margin}; } }`
export const LETTER = page('letter', '0.5in')
export const LETTER_LANDSCAPE = page('letter landscape', '0.4in')

// Printing, and the date to put on it: stamped as it starts, whether from the button or ⌘P.
// `print` can be given something to change first.
export function usePrint() {
  const [date, setDate] = useState('')

  useEffect(() => {
    const stamp = () => flushSync(() => setDate(today()))
    window.addEventListener('beforeprint', stamp)
    return () => window.removeEventListener('beforeprint', stamp)
  }, [])

  const print = (change?: () => void) => {
    flushSync(() => {
      change?.()
      setDate(today())
    })
    window.print()
  }

  return { date, print }
}
