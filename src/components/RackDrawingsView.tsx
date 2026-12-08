import { useEffect, useState } from 'react'
import { rackDrawing } from '../drawing'
import { rackFlow } from '../flow'
import { LETTER_LANDSCAPE, usePrint } from '../printing'
import {
  downloadRackDxf,
  downloadRackPdf,
  downloadRacksPdf,
  downloadRackSvg,
  loadRackPrint,
  rackParts,
  rackSummary,
  storeRackPrint,
} from '../rackExport'
import type { Rack, Show } from '../types'
import { PrintBar } from './PrintBar'
import { PrintHeader } from './PrintHeader'
import { RackDrawing } from './RackDrawing'

interface Props {
  show: Show
  onOpenGear: (id: string) => void
}

function RackSheet({
  show,
  rack,
  date,
  flows,
  onOpenGear,
}: {
  show: Show
  rack: Rack
  date: string
  flows: boolean
  onOpenGear: (id: string) => void
}) {
  const name = rack.name || 'Unnamed rack'
  const flow = flows ? rackFlow(show, rack) : null
  return (
    <section className="rack-sheet">
      <PrintHeader show={show} title={`Rack Drawing · ${name}`} meta={[rackSummary(show, rack), date]} />
      <div className="sheet-head screen-only">
        <h3>
          {name} <span className="muted">· {rackSummary(show, rack)}</span>
        </h3>
        <span className="spacer" />
        <button onClick={() => downloadRackPdf(show, rack, date)}>PDF</button>
        <button onClick={() => downloadRackSvg(show, rack, date)}>SVG</button>
        <button onClick={() => downloadRackDxf(show, rack, date)}>DXF</button>
      </div>
      <div className="sheet-body">
        <div className="sheet-drawing">
          <RackDrawing drawing={rackDrawing(show, rack)} label={`${name} front and rear`} onOpenGear={onOpenGear} />
        </div>
        <table className="grid pull sheet-parts">
          <thead>
            <tr>
              <th>U</th>
              <th>Side</th>
              <th>Gear</th>
              <th>Make / model</th>
              <th className="num">RU</th>
            </tr>
          </thead>
          <tbody>
            {rackParts(show, rack).map((row) => (
              <tr
                key={row.gearId}
                className={row.problem ? 'warn' : row.placed ? undefined : 'muted'}
                title={row.problem ?? undefined}
              >
                <td className="nowrap">{row.u}</td>
                <td className="nowrap">{row.side}</td>
                <td className={row.placed ? 'strong' : undefined}>
                  {row.problem && '⚠ '}
                  {row.gear}
                </td>
                <td>{row.model}</td>
                <td className="num">{row.ru}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {flow && (
        <div className="sheet-flow">
          <h4 className="flow-head">
            {show.name} · Rack Flow · {name}
          </h4>
          <RackDrawing drawing={flow} label={`${name} flow`} onOpenGear={onOpenGear} />
        </div>
      )}
    </section>
  )
}

export function RackDrawingsView({ show, onOpenGear }: Props) {
  const { date, print } = usePrint()
  // Whether each rack's flow page prints (and goes into the PDFs).
  const [flows, setFlows] = useState(() => loadRackPrint().flows)
  useEffect(() => storeRackPrint({ flows }), [flows])

  return (
    <section className="pane pull-view drawings-view">
      <style>{LETTER_LANDSCAPE}</style>
      <PrintBar
        onPrint={() => print()}
        disabled={show.racks.length === 0}
        actions={
          <button onClick={() => downloadRacksPdf(show)} disabled={show.racks.length === 0}>
            PDF of all racks
          </button>
        }
      >
        <label className="check inline">
          <input type="checkbox" checked={flows} onChange={(e) => setFlows(e.target.checked)} />
          Flow pages
        </label>
        <span className="muted">
          Each rack gets a landscape page with its parts list{flows ? ', then a page for its flow' : ''}. SVG and DXF
          export each rack's elevation at true scale, in inches.
        </span>
      </PrintBar>
      {show.racks.length === 0 ? (
        <div className="empty">
          <p>No racks yet.</p>
          <p className="muted">Add a rack and give its gear rack sizes to draw it.</p>
        </div>
      ) : (
        <div className="drawings-body">
          {show.racks.map((rack) => (
            <RackSheet key={rack.id} show={show} rack={rack} date={date} flows={flows} onOpenGear={onOpenGear} />
          ))}
        </div>
      )}
    </section>
  )
}
