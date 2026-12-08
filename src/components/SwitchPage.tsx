import { useMemo, type MouseEvent } from 'react'
import type { Update } from '../App'
import { useDraft } from '../drafts'
import { gearLabel, setModelField, type PatchPoint } from '../gear'
import { gearModelOf } from '../models'
import {
  parseVlanList,
  portFill,
  portSetup,
  setSwitchPorts,
  switchPortList,
  vlanColor,
  vlanListText,
} from '../network'
import { fieldKeys } from '../keyboard'
import { common, MIXED, usePicks } from '../picking'
import { rackById } from '../show'
import { buildLabelSvg, lengthText, loadLabelStyle, patchedText } from '../switchLabels'
import { makeAndModel, plural } from '../text'
import type { Gear, Show, SwitchLayout, SwitchPort } from '../types'
import { BatchSelect } from './BatchFields'
import { LengthInput } from './LengthInput'
import { TickAll, TickCell } from './Ticks'

interface Props {
  show: Show
  gear: Gear
  points: PatchPoint[]
  update: Update
  onClose: () => void
  onOpenGear: (id: string) => void
  onPrint: (id: string) => void
}

// Tagged VLANs typed as "10, 20-30": applied on Enter or on leaving the box; anything
// that doesn't read as VLAN numbers stays in the box, marked, until it does.
function TaggedInput({ value, disabled, onSet, label }: { value: number[] | typeof MIXED; disabled?: boolean; onSet: (ids: number[]) => void; label: string }) {
  const start = value === MIXED ? '' : vlanListText(value)
  const [draft, setDraft] = useDraft(start)
  const parsed = parseVlanList(draft)
  const commit = () => {
    if (parsed && draft !== start && !(value === MIXED && !draft.trim())) onSet(parsed)
  }
  return (
    <input
      className={parsed ? 'tagged-input' : 'tagged-input invalid'}
      value={draft}
      disabled={disabled}
      placeholder={value === MIXED ? 'Mixed' : disabled ? '—' : 'e.g. 10, 20-30'}
      aria-label={label}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
    />
  )
}

// One network switch: its ports drawn the way the label prints them (click one to pick
// it, Shift-click for a run), and a table to set each port's VLANs, trunk or access, and
// colour. Several picked ports change together from the bar above the table.
export function SwitchPage({ show, gear, points, update, onClose, onOpenGear, onPrint }: Props) {
  const model = gearModelOf(show, gear)
  const layout = model?.switchLayout
  const ports = useMemo(() => switchPortList(show, gear), [show, gear])
  const picks = usePicks(ports)
  const style = useMemo(() => loadLabelStyle(), [])

  // Ports the model no longer lists drop out of the pick.
  const pickedPorts = ports.filter(picks.has)
  const pickedSetups = pickedPorts.map((p) => portSetup(gear, p))

  const setPorts = (list: string[], change: Partial<SwitchPort>) => update((s) => setSwitchPorts(s, gear.id, list, change))
  const setLayout = (changes: Partial<SwitchLayout>) =>
    layout && update((s) => setModelField(s, gear, { switchLayout: { ...layout, ...changes } }))

  const { svg, w, h } = buildLabelSvg(show, gear, style, { points, selected: new Set(pickedPorts), interactive: true, natural: true })
  const onDrawingClick = (e: MouseEvent<HTMLDivElement>) => {
    const port = (e.target as Element).closest('[data-port]')?.getAttribute('data-port')
    if (port) picks.toggle(port, e.shiftKey)
  }

  const vlans = show.info.vlans.map((v) => ({ value: String(v.id), label: v.name ? `${v.id} · ${v.name}` : `${v.id}` }))
  const rack = rackById(show, gear.rackId)
  const used = ports.filter((p) => gear.switchPorts[p]).length

  const bulkMode = common(pickedSetups, (p) => p.mode)
  const bulkVlan = common(pickedSetups, (p) => p.vlan)
  const bulkTagged = common(pickedSetups, (p) => vlanListText(p.tagged))
  const bulkColor = common(pickedSetups, (p) => p.color)

  return (
    <section className="pane switch-page">
      <div className="toolbar">
        <button onClick={onClose}>← Switches</button>
        <h2 className="switch-title">{gearLabel(gear)}</h2>
        <span className="muted">
          {[model && makeAndModel(model), rack?.name, `${ports.length} ports`, used ? `${used} set up` : '']
            .filter(Boolean)
            .join(' · ')}
        </span>
        <span className="spacer" />
        <button onClick={() => onOpenGear(gear.id)}>Open in Gear</button>
        <button className="primary" onClick={() => onPrint(gear.id)}>
          Print label…
        </button>
      </div>

      {ports.length === 0 ? (
        <div className="empty">
          <p>This switch's model has no ports listed yet.</p>
          <p className="muted">
            Give the model its ports on the Gear tab (like <code>1-24, SFP 25-28</code>), and they show up here.
          </p>
        </div>
      ) : (
        <div className="switch-body">
          <div className="switch-drawing" onClick={onDrawingClick}>
            <div
              className="switch-svg"
              style={{ maxWidth: `${Math.round(w * 4.2)}px`, aspectRatio: `${w} / ${h}` }}
              dangerouslySetInnerHTML={{ __html: svg }}
            />
            <p className="muted small">
              Click a port to pick it, Shift-click for a run.{' '}
              {style.size === 'fit'
                ? `It prints fitted to ${lengthText(style.areaW, style.units)} × ${lengthText(style.areaH, style.units)}`
                : 'This is the label at actual size, as it prints'}
              ; size and style are set on Print → Switch Labels.
            </p>
          </div>

          {picks.ready && pickedPorts.length > 0 && (
            <div className="batch-bar switch-batch" role="region" aria-label="Change the picked ports" onKeyDown={fieldKeys}>
              <div className="batch-count">
                <strong>{plural(pickedPorts.length, 'port')}</strong>
                <span className="muted small">{pickedPorts.length <= 4 ? pickedPorts.join(', ') : `${pickedPorts[0]} … ${pickedPorts[pickedPorts.length - 1]}`}</span>
              </div>
              <BatchSelect
                label="Mode"
                value={bulkMode}
                options={[
                  { value: 'access', label: 'Access' },
                  { value: 'trunk', label: 'Trunk' },
                ]}
                onSet={(mode) => setPorts(pickedPorts, { mode: mode as SwitchPort['mode'] })}
              />
              <BatchSelect
                label={bulkMode === 'trunk' ? 'Untagged VLAN' : 'VLAN'}
                value={String(bulkVlan)}
                options={vlans}
                onSet={(id) => setPorts(pickedPorts, { vlan: Number(id) })}
              />
              <label className="batch-field">
                <span className="muted small">Tagged VLANs</span>
                <TaggedInput
                  label="Tagged VLANs for the picked ports"
                  value={bulkTagged === MIXED ? MIXED : (parseVlanList(bulkTagged) ?? [])}
                  disabled={bulkMode === 'access'}
                  onSet={(tagged) => setPorts(pickedPorts, { tagged, mode: 'trunk' })}
                />
              </label>
              <label className="batch-field">
                <span className="muted small">Colour</span>
                <span className="batch-input">
                  <input
                    type="color"
                    value={bulkColor === MIXED || !bulkColor ? vlanColor(show, bulkVlan === MIXED ? 1 : bulkVlan) : bulkColor}
                    aria-label="Colour for the picked ports"
                    onChange={(e) => setPorts(pickedPorts, { color: e.target.value })}
                  />
                  <button
                    type="button"
                    className="small"
                    disabled={bulkColor === null}
                    title="Back to each port's VLAN colour"
                    onClick={() => setPorts(pickedPorts, { color: null })}
                  >
                    VLAN colour
                  </button>
                </span>
              </label>
              <span className="spacer" />
              <button onClick={() => picks.set(ports, true)}>All ports</button>
              <button onClick={picks.clear} title="Untick everything (Esc)">
                Clear
              </button>
            </div>
          )}

          <div className="table-wrap">
            <table className="grid switch-ports" onKeyDown={fieldKeys}>
              <thead>
                <tr>
                  <th className="pick">
                    <TickAll picks={picks} ids={ports} label="Pick every port" />
                  </th>
                  <th>Port</th>
                  <th>Mode</th>
                  <th>VLAN</th>
                  <th>Tagged (trunk)</th>
                  <th>Colour</th>
                  <th>Label text</th>
                </tr>
              </thead>
              <tbody>
                {ports.map((port) => {
                  const p = portSetup(gear, port)
                  const auto = patchedText(points, port, 'far')
                  return (
                    <tr key={port} className={picks.has(port) ? 'picked' : undefined} {...picks.row(port)}>
                      <TickCell picks={picks} id={port} label={`Pick port ${port}`} />
                      <td className="strong nowrap">
                        <span className="port-swatch" style={{ background: portFill(show, p) }} />
                        {port}
                      </td>
                      <td>
                        <select value={p.mode} aria-label={`Port ${port} mode`} onChange={(e) => setPorts([port], { mode: e.target.value as SwitchPort['mode'] })}>
                          <option value="access">Access</option>
                          <option value="trunk">Trunk</option>
                        </select>
                      </td>
                      <td>
                        <select
                          value={p.vlan}
                          aria-label={p.mode === 'trunk' ? `Port ${port} untagged VLAN` : `Port ${port} VLAN`}
                          title={p.mode === 'trunk' ? 'Untagged (native) VLAN' : undefined}
                          onChange={(e) => setPorts([port], { vlan: Number(e.target.value) })}
                        >
                          {vlans.map((v) => (
                            <option key={v.value} value={v.value}>
                              {v.label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        <TaggedInput
                          label={`Port ${port} tagged VLANs`}
                          value={p.tagged}
                          disabled={p.mode === 'access'}
                          onSet={(tagged) => setPorts([port], { tagged })}
                        />
                      </td>
                      <td className="nowrap">
                        <input
                          type="color"
                          value={p.color ?? vlanColor(show, p.vlan)}
                          aria-label={`Port ${port} colour`}
                          title={p.color ? 'Its own colour' : "Its VLAN's colour; pick one to give it its own"}
                          onChange={(e) => setPorts([port], { color: e.target.value })}
                        />
                        {p.color && (
                          <button className="icon" title="Back to its VLAN's colour" aria-label={`Port ${port}: back to its VLAN's colour`} onClick={() => setPorts([port], { color: null })}>
                            ×
                          </button>
                        )}
                      </td>
                      <td className="wide-cell">
                        <input
                          value={p.desc}
                          placeholder={auto || 'Nothing patched'}
                          title={auto ? `Leave blank to print what's patched here: ${auto}` : undefined}
                          aria-label={`Port ${port} label text`}
                          onChange={(e) => setPorts([port], { desc: e.target.value })}
                        />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>

          {model && layout && (
            <section className="switch-layout-settings">
              <h3>
                Front panel <span className="muted small">shared by every {makeAndModel(model)}</span>
              </h3>
              <div className="switch-layout-fields" onKeyDown={fieldKeys}>
                <label className="field">
                  <span>Rows</span>
                  <select value={layout.rows} onChange={(e) => setLayout({ rows: Number(e.target.value) === 2 ? 2 : 1 })}>
                    <option value={1}>1 row</option>
                    <option value={2}>2 rows (odd on top, even below)</option>
                  </select>
                </label>
                <label className="field" title="Ports drawn as SFP cages. Ports named SFP… are anyway.">
                  <span>SFP ports</span>
                  <input value={layout.sfp} placeholder="e.g. 25-28" onChange={(e) => setLayout({ sfp: e.target.value })} />
                </label>
                <label className="field">
                  <span>Wider gap before</span>
                  <input value={layout.gapBefore} placeholder="e.g. 25" onChange={(e) => setLayout({ gapBefore: e.target.value })} />
                </label>
                <label className="field">
                  <span>Gap ({style.units})</span>
                  <LengthInput mm={layout.gap} units={style.units} label="Gap" onSet={(gap) => setLayout({ gap })} />
                </label>
                <label className="field" title="0: never">
                  <span>Gap every N columns</span>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={layout.groupCols}
                    onChange={(e) => setLayout({ groupCols: Math.max(0, Math.floor(Number(e.target.value) || 0)) })}
                  />
                </label>
              </div>
            </section>
          )}
        </div>
      )}
    </section>
  )
}
