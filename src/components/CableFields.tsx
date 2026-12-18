import type { KeyboardEvent } from 'react'
import { CABLE_COLORS } from '../colors'
import { runTypes } from '../tails'
import type { Show } from '../types'

// Fields for a cable, wherever it's being edited.

// `next` puts it among the fields Enter goes through in a dialog.
export function CableTypeSelect({ show, value, onPick, next }: { show: Show; value: string; onPick: (typeId: string) => void; next?: boolean }) {
  const types = runTypes(show)
  return (
    <select value={value} data-next={next || undefined} aria-label="Type" onChange={(e) => onPick(e.target.value)}>
      {!types.some((t) => t.id === value) && <option value={value}>{show.cableTypes.find((t) => t.id === value)?.name ?? 'Missing type'}</option>}
      {(['Trunk', 'Cable'] as const).map((part) => (
        <optgroup key={part} label={part === 'Trunk' ? 'Trunks (take tails)' : 'Cables'}>
          {types
            .filter((t) => t.part === part)
            .map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
        </optgroup>
      ))}
    </select>
  )
}

// The color codes. One tab stop: arrow keys pick a color, like radio buttons.
export function ColorSwatches({ value, onPick }: { value: string | null; onPick: (color: string | null) => void }) {
  // The swatch that takes the tab stop: the color, or No color (a custom one that isn't one
  // of the swatches leaves it on No color).
  const at = value ? CABLE_COLORS.findIndex((c) => c.hex === value.toLowerCase()) + 1 : 0
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
    if (!step) return
    e.preventDefault()
    const count = CABLE_COLORS.length + 1
    const next = (Math.max(0, at) + step + count) % count
    onPick(next === 0 ? null : CABLE_COLORS[next - 1].hex)
    e.currentTarget.querySelector<HTMLElement>(`[data-swatch="${next}"]`)?.focus()
  }
  return (
    <div className="swatches" role="radiogroup" aria-label="Color code" onKeyDown={onKey}>
      <button
        type="button"
        className={value ? 'swatch none' : 'swatch none active'}
        title="No color"
        aria-label="No color"
        role="radio"
        aria-checked={!value}
        tabIndex={at === 0 ? 0 : -1}
        data-swatch={0}
        onClick={() => onPick(null)}
      />
      {CABLE_COLORS.map((col, i) => (
        <button
          type="button"
          key={col.hex}
          className={value?.toLowerCase() === col.hex ? 'swatch active' : 'swatch'}
          style={{ background: col.hex }}
          title={col.name}
          aria-label={col.name}
          role="radio"
          aria-checked={value?.toLowerCase() === col.hex}
          tabIndex={at === i + 1 ? 0 : -1}
          data-swatch={i + 1}
          onClick={() => onPick(col.hex)}
        />
      ))}
      <label className="swatch custom" title="Custom color">
        <input type="color" tabIndex={-1} aria-label="Custom color" value={value ?? '#cccccc'} onChange={(e) => onPick(e.target.value)} />
      </label>
    </div>
  )
}
