import type { Update } from '../App'
import { colorName } from '../colors'
import type { Cord, Exit } from '../flow'
import { renameCableEverywhere, type PatchReport } from '../gear'
import { swapEnds } from '../patching'
import { common, MIXED } from '../picking'
import { looseEnds, portTitle, unplug } from '../rackPatch'
import { inRackOrder } from '../racking'
import { linkedCables, setCableColor, typeById, withType } from '../show'
import { plural } from '../text'
import type { Cable, Rack, Show } from '../types'
import { CableTypeSelect, ColorSwatches } from './CableFields'
import { DraftInput } from './Fields'

interface Props {
  show: Show
  rack: Rack
  report: PatchReport
  cords: Cord[]
  exits: Exit[]
  selected: Cable[]
  update: Update
  onSelect: (cableIds: string[]) => void
  onPatch: () => void
  onOpenCable: (id: string) => void
  // Running the picked lines without dragging them: down a side of the rack (in the
  // elevation), or back to how they hung.
  routing: { routed: boolean; onSide?: (side: 'left' | 'right') => void; onReset: () => void } | null
  // Units the elevation can't show, as they have no rack size or no spot.
  undrawn: number
}

// Beside a drawing being patched on: what's picked, to name, color, turn around or unplug.
export function PatchPanel({ show, rack, report, cords, exits, selected, update, onSelect, onPatch, onOpenCable, routing, undrawn }: Props) {
  const gear = inRackOrder(show, rack.id)
  const title = (end: { gearId: string; port: string }) => {
    const unit = gear.find((g) => g.id === end.gearId)
    return unit ? portTitle(show, { gear: unit, port: end.port }) : end.port
  }
  const isOn = (x: { cable: Cable }) => selected.some((c) => c.id === x.cable.id)
  const [ownCords, ownExits] = [cords.filter(isOn), exits.filter(isOn)]
  const unplugAll = () => update((s) => unplug(s, [...ownCords.flatMap((c) => [c.a.point, c.b.point]), ...ownExits.map((x) => x.point)]))
  const setColor = (color: string | null) => update((s) => selected.reduce((acc, c) => setCableColor(acc, c.id, color), s))
  const plugged = ownCords.length + ownExits.length > 0

  if (!selected.length) {
    const loose = looseEnds(show, rack)
    return (
      <aside className="patch-panel">
        <button className="primary" onClick={onPatch}>
          New patch…
        </button>
        <p className="muted small">
          Drag from one port to another, or click one, then the other. From the keyboard, start typing a port, like <strong>amp 1 a</strong>.
        </p>
        <p className="muted small">
          Click a line to name it, color it or unplug it, or drag it to run it another way. Shift-click picks several, and ⌘A all of them.
        </p>
        {undrawn > 0 && (
          <p className="warn small">
            ⚠ {plural(undrawn, 'unit')} with no rack size or spot {undrawn === 1 ? "isn't" : "aren't"} drawn here. Patch {undrawn === 1 ? 'it' : 'them'} in Flow, or by typing.
          </p>
        )}
        <h3>
          Not plugged in <span className="muted">({loose.length})</span>
        </h3>
        {loose.length === 0 ? (
          <p className="muted small">Every interconnect in this rack is plugged in at both ends.</p>
        ) : (
          <ul className="patch-loose">
            {loose.map(({ cable, text }) => (
              <li key={cable.id}>
                <button className="link" onClick={() => onSelect([cable.id])}>
                  {cable.color && <span className="dot" style={{ background: cable.color }} />}
                  {cable.name || 'Unnamed'}
                </button>
                <span className="muted small">{text}</span>
              </li>
            ))}
          </ul>
        )}
      </aside>
    )
  }

  const color = common(selected, (c) => c.color)
  const head = (text: string) => (
    <div className="patch-head">
      <h3>{text}</h3>
      <button className="icon" onClick={() => onSelect([])} aria-label="Let go of it" title="Let go (Esc)">
        ×
      </button>
    </div>
  )
  const colors = (
    <div className="field">
      <span>Color {color !== MIXED && color && <span className="muted">· {colorName(color)}</span>}</span>
      <ColorSwatches value={color === MIXED ? null : color} onPick={setColor} />
    </div>
  )

  const route = routing && (
    <div className="field">
      <span>Route</span>
      <div className="link-controls">
        {routing.onSide && (
          <>
            <button onClick={() => routing.onSide?.('left')} title="Down the left side of the rack">
              Left side
            </button>
            <button onClick={() => routing.onSide?.('right')} title="Down the right side of the rack">
              Right side
            </button>
          </>
        )}
        <button onClick={routing.onReset} disabled={!routing.routed} title="Back to hanging from port to port (or double-click the line)">
          Reset
        </button>
      </div>
      <small className="muted">Drag {selected.length > 1 ? 'any of them' : 'the line'}, or use the arrow keys.</small>
    </div>
  )

  if (selected.length > 1) {
    return (
      <aside className="patch-panel">
        {head(plural(selected.length, 'cable'))}
        <p className="muted small">{selected.map((c) => c.name || 'Unnamed').join(', ')}</p>
        {colors}
        {route}
        <div className="link-controls">
          <button onClick={unplugAll} disabled={!plugged}>
            Unplug all
          </button>
        </div>
      </aside>
    )
  }

  const [cable] = selected
  const path = linkedCables(show, cable).length
  const [main] = cable.segments
  const patch = (fn: (c: Cable, s: Show) => Cable) => update((s) => ({ ...s, cables: s.cables.map((c) => (c.id === cable.id ? fn(c, s) : c)) }))
  const issues = [...new Set([...ownCords.flatMap((c) => [c.a.point, c.b.point]), ...ownExits.map((x) => x.point)].flatMap((p) => report.byField.get(`${p?.cable.id}|${p?.field}`)?.issue ?? []))]
  const remove = () => {
    if (!confirm(`Delete ${cable.name || 'this cable'}?`)) return
    update((s) => ({ ...s, cables: s.cables.filter((c) => c.id !== cable.id) }))
    onSelect([])
  }

  return (
    <aside className="patch-panel">
      {head(cable.deployment === 'interconnect' ? 'Interconnect' : 'Cable')}
      <label className="field">
        <span>Name</span>
        <DraftInput value={cable.name} placeholder="Unnamed" onCommit={(name) => update((s) => renameCableEverywhere(s, cable.id, name))} />
      </label>
      <div className="row2">
        <label className="field">
          <span>Type</span>
          <CableTypeSelect show={show} value={cable.typeId} onPick={(typeId) => patch((c, s) => withType(s, c, typeId))} />
        </label>
        <label className="field">
          <span>Length (ft)</span>
          <DraftInput
            type="number"
            min={0}
            step="any"
            value={main?.length == null ? '' : String(main.length)}
            onCommit={(v) => patch((c) => ({ ...c, segments: c.segments.map((g, i) => (i ? g : { ...g, length: v === '' ? null : Math.max(0, Number(v)) })) }))}
          />
        </label>
      </div>
      {colors}
      {route}
      {path > 1 && <p className="muted small">Shared with {plural(path - 1, 'linked cable')}, and on their labels.</p>}

      {plugged ? (
        <ul className="patch-lines">
          {ownCords.map((c) => (
            <li key={c.key}>
              <span>
                {title(c.a)} <span className="muted">→</span> {title(c.b)}
              </span>
              {ownCords.length + ownExits.length > 1 && (
                <button className="small" onClick={() => update((s) => unplug(s, [c.a.point, c.b.point]))}>
                  Unplug
                </button>
              )}
            </li>
          ))}
          {ownExits.map((x, i) => (
            <li key={`x${i}`}>
              <span>
                {title(x)} <span className="muted">· {x.text}</span>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted small">Not patched to anything in this rack. Draw a line and pick it as a spare.</p>
      )}
      {issues.map((issue) => (
        <p key={issue} className="warn small">
          ⚠ {issue}
        </p>
      ))}
      {ownCords.length > 0 && <p className="muted small">Drag either end to another port to move it.</p>}

      <div className="link-controls">
        <button onClick={unplugAll} disabled={!plugged} title="It stays in the rack as a spare (Delete)">
          Unplug
        </button>
        <button onClick={() => update((s) => swapEnds(s, cable.id))} title="End A becomes End B">
          Swap ends
        </button>
        <button onClick={() => onOpenCable(cable.id)} title={`${typeById(show, cable.typeId)?.name ?? 'Cable'}: channels, notes and the rest`}>
          Open in Cables
        </button>
        <button className="danger" onClick={remove}>
          Delete
        </button>
      </div>
    </aside>
  )
}
