import { Dialog } from './Dialog'

// When the show kept in this browser can't be read. It stays as it is until you pick
// something to replace it, so reloading can try it again.
export function UnreadableDialog({ onSave, onOpen, onNew }: { onSave: () => void; onOpen: () => void; onNew: () => void }) {
  return (
    <Dialog
      title="Your show couldn't be read"
      className="unreadable-dialog"
      onClose={() => {}}
      actions={
        <>
          <button onClick={onNew}>Start a new show</button>
          <button onClick={onOpen}>Open show file…</button>
          <button className="primary" autoFocus onClick={onSave}>
            Save a copy
          </button>
        </>
      }
    >
      <p>It's still stored in this browser, and nothing in it has changed. Reload the page to try it again.</p>
      <p className="muted">
        If that doesn't work, save a copy so it can be repaired. Starting a new show or opening a file replaces it here, and
        downloads a copy of it first.
      </p>
    </Dialog>
  )
}
