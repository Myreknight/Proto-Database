// What came of an import, until it's dismissed.
export function Notice({ text, onClose }: { text: string | null; onClose: () => void }) {
  if (!text) return null
  return (
    <div className="notice">
      <span>{text}</span>
      <button className="icon" onClick={onClose} aria-label="Dismiss">
        ×
      </button>
    </div>
  )
}
