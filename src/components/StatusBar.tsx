import type { ReactNode } from 'react'

// Along the bottom of every tab: what's selected, the show, and the version.
export function StatusBar({ selected, showName, children }: { selected: string | null; showName: string; children?: ReactNode }) {
  return (
    <footer className="statusbar">
      {selected && (
        <span className="statusbar-selected">
          <span className="statusbar-label">Selected</span> {selected}
        </span>
      )}
      <span className="spacer" />
      <span className="statusbar-show">{showName || 'Untitled Show'}</span>
      <span className="statusbar-version">v{__APP_VERSION__}</span>
      {children}
    </footer>
  )
}
