import { useEffect, useRef } from 'react'
import alpha from '../../site/ALPHA.md?raw'
import tips from '../../site/TIPS.md?raw'
import { Markdown } from './Markdown'

// Pages to read in the app: the tips (opened with ? or the ? button), and the alpha note
// on keeping a show safe. They're the same files the public repo shows (site/TIPS.md and
// site/ALPHA.md), so the two never disagree; a page's # line is the dialog's title.
function page(source: string): { title: string; body: string } {
  const titled = source.match(/^#\s+(.*)\r?\n([\s\S]*)$/)
  return { title: titled?.[1].trim() ?? '', body: titled?.[2] ?? source }
}

const PAGES = { tips: page(tips), alpha: page(alpha) }

export type HelpPage = keyof typeof PAGES

export function HelpDialog({ show, onClose }: { show: HelpPage; onClose: () => void }) {
  const body = useRef<HTMLDivElement>(null)
  const { title, body: text } = PAGES[show]

  // Focus goes into the page, so the arrow keys and Space scroll it, and comes back to
  // where it was when it closes.
  useEffect(() => {
    const before = document.activeElement
    body.current?.focus()
    return () => {
      if (before instanceof HTMLElement) before.focus()
    }
  }, [])

  return (
    <div className="dialog-backdrop" onMouseDown={onClose}>
      <div
        className="dialog help-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === 'Escape' && onClose()}
      >
        <div className="help-head">
          <h2>{title}</h2>
          <button className="icon" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>
        <div className="help-body" ref={body} tabIndex={-1}>
          <Markdown source={text} idPrefix={`${show}-`} />
        </div>
      </div>
    </div>
  )
}
