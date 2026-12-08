import { useState } from 'react'
import type { Update } from '../App'
import { gearLabel, type PatchReport } from '../gear'
import { panelPlace } from '../panels'
import type { PatchTarget } from '../patching'
import { plural } from '../text'
import type { Gear, Show } from '../types'
import { PortMap } from './PortMap'
import { PortPicker } from './PortPicker'

interface Props {
  show: Show
  panel: Gear
  report: PatchReport
  update: Update
  onOpenCable: (id: string) => void
}

// A panel on the rack page: opened up, its connectors and the interconnects plugged into them.
export function RackPanel({ show, panel, report, update, onOpenCable }: Props) {
  const [patching, setPatching] = useState<PatchTarget | null>(null)
  const points = report.byGear.get(panel.id) ?? []
  const issues = [...new Set(points.flatMap((p) => p.issue ?? []))]
  const ports = panel.panel?.ports ?? []
  const used = ports.filter((port) => points.some((p) => p.port === port)).length
  return (
    <details className="rack-panel">
      <summary>
        <strong>{gearLabel(panel)}</strong>
        <span className="muted small">
          {' '}
          · {panel.name ? `${panel.model} · ` : ''}
          {used} of {plural(ports.length, 'connector')} used
        </span>
        {issues.length > 0 && <span className="warn small"> ⚠ {issues.length}</span>}
      </summary>
      {panel.name ? (
        <PortMap
          show={show}
          gear={panel}
          points={points}
          label={(port) => panelPlace(show, panel, port)}
          onPick={setPatching}
          onOpenCable={onOpenCable}
        />
      ) : (
        <p className="muted small">Name its cable to plug interconnects into it.</p>
      )}
      {issues.map((issue) => (
        <p key={issue} className="warn small">
          ⚠ {issue}
        </p>
      ))}
      {patching && (
        <PortPicker
          show={show}
          report={report}
          target={patching}
          update={update}
          onClose={() => setPatching(null)}
          onOpenCable={onOpenCable}
        />
      )}
    </details>
  )
}
