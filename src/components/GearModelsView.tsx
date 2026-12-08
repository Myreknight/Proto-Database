import { useState, type ReactNode } from 'react'
import type { Update } from '../App'
import { gearModelsFromCsv, parseRu } from '../csv'
import {
  addUnitsOfModel,
  applyStarterModels,
  categoryById,
  gearModelsToCsv,
  mergeGearModels,
  modelKey,
  renameGearModel,
  starterChanges,
} from '../gear'
import { newModel } from '../models'
import { defaultLayout } from '../network'
import { expandPorts } from '../ports'
import { found, makeAndModel, plural } from '../text'
import type { GearModel, Show } from '../types'
import { AddFromModelDialog } from './AddFromModelDialog'
import { EditableTable } from './EditableTable'
import { DraftInput } from './Fields'

interface Props {
  show: Show
  update: Update
  toolbar: ReactNode
  // After gear of a model is added: show it in Units.
  onAdded: (gearId: string) => void
}

// The model library: what every unit of a model shares.
export function GearModelsView({ show, update, toolbar, onAdded }: Props) {
  const [query, setQuery] = useState('')
  const [notice, setNotice] = useState<string | null>(null)
  const [newModelId, setNewModelId] = useState<string | null>(null)
  const [adding, setAdding] = useState<GearModel | null>(null)
  const starter = starterChanges(show)

  const units = new Map<string, number>()
  for (const g of show.gear) {
    const key = modelKey(g.manufacturer, g.model)
    if (key) units.set(key, (units.get(key) ?? 0) + 1)
  }
  const keyCounts = new Map<string, number>()
  for (const m of show.gearModels) {
    const key = modelKey(m.manufacturer, m.model)
    if (key) keyCounts.set(key, (keyCounts.get(key) ?? 0) + 1)
  }

  const rows = show.gearModels.filter((m) =>
    found(query, [m.manufacturer, m.model, m.ports, m.notes, categoryById(show, m.categoryId)?.name]),
  )

  const patchModel = (id: string, changes: Partial<GearModel>) =>
    update((s) => ({ ...s, gearModels: s.gearModels.map((m) => (m.id === id ? { ...m, ...changes } : m)) }))

  const addModel = () => {
    const model = newModel()
    update((s) => ({ ...s, gearModels: [model, ...s.gearModels] }))
    setNewModelId(model.id)
    setQuery('')
  }

  const removeModel = (m: GearModel) => {
    const n = units.get(modelKey(m.manufacturer, m.model) ?? '') ?? 0
    const name = makeAndModel(m) || 'this model'
    const msg = n
      ? `Delete ${name}? Its ${plural(n, 'unit keeps its', 'units keep their')} make and model but ${n === 1 ? 'loses' : 'lose'} the shared ports.`
      : `Delete ${name}?`
    if (!confirm(msg)) return
    update((s) => ({ ...s, gearModels: s.gearModels.filter((x) => x.id !== m.id) }))
  }

  // Merges by manufacturer and model: matches are updated, new models added, and models
  // missing from the file are left alone.
  const importCsv = (text: string) => {
    const { rows: incoming, warnings } = gearModelsFromCsv(text)
    if (incoming.length === 0) return `Nothing imported. ${warnings.join(' ')}`
    const result = mergeGearModels(show, incoming, 'replace')
    update(() => result.show)
    return [
      `Imported ${plural(incoming.length, 'model')}: ${result.updated} updated, ${result.added} added.`,
      result.newCategories.length ? `New categories: ${result.newCategories.join(', ')}.` : '',
      ...warnings,
    ]
      .filter(Boolean)
      .join(' ')
  }

  const addStarters = () => {
    const result = applyStarterModels(show)
    update(() => result.show)
    setNotice(
      [
        result.added ? `Added ${plural(result.added, 'starter model')}.` : '',
        result.updated ? `Filled blanks in ${plural(result.updated, 'model')}.` : '',
      ]
        .filter(Boolean)
        .join(' '),
    )
  }

  return (
    <>
      <EditableTable
        before={toolbar}
        add="Add model"
        onAdd={addModel}
        query={query}
        onQuery={setQuery}
        searchFor="Search models, makers, ports…"
        actions={
            starter.missing + starter.fills > 0 && (
            <button
              onClick={addStarters}
              title={`Adds ${plural(starter.missing, 'model')} from the starter list and fills blank rack sizes, ports and categories in ${starter.fills} more. Nothing you've entered is overwritten.`}
            >
              Update from starter list
            </button>
          )
        }
        onImport={importCsv}
        onExport={show.gearModels.length ? () => gearModelsToCsv(show) : null}
        show={show}
        what="Gear Models"
        notice={notice}
        onNotice={setNotice}
        legend={
          <>
            Every unit with the same manufacturer and model shares that model's rack size (RU, 1U = 1.75 in), width and ports. Type a
            model on a unit and it picks up the maker and category from here. Ports are ranges like <strong>In A-D, Out 1-4, Net Pri</strong>; put a name in
            quotes (<strong>"In 1-8"</strong>) to keep it as one port. A <strong>Steck</strong> model is a steck rail or panel:
            its ports are the slots tail connectors mount in. Starter port lists are drafts: check them against the
            spec sheet.
          </>
        }
        className="models"
        head={
          <tr>
            <th>Manufacturer</th>
            <th>Model</th>
            <th>Category</th>
            <th className="num">RU</th>
            <th title="Half the rack's width, so two sit side by side">Half</th>
            <th title="Card slots this model has, e.g. SD In 1-7, SD Out 1-7">Slots</th>
            <th title="If it's a card: the kind of slot it fits (SD In, RY, HY…)">Card for</th>
            <th title="A network switch: its units get a page on the Network tab for VLAN port labels">Switch</th>
            <th>Ports</th>
            <th>Notes</th>
            <th className="num">Units</th>
            <th />
          </tr>
        }
        empty={rows.length ? null : show.gearModels.length ? `No models match “${query}”.` : 'No models yet.'}
      >
        {rows.map((m) => {
          const key = modelKey(m.manufacturer, m.model)
          const used = key ? (units.get(key) ?? 0) : 0
          const dup = !!key && (keyCounts.get(key) ?? 0) > 1
          const count = expandPorts(m.ports).length
          return (
            <tr key={m.id}>
              <td>
                <DraftInput
                  className="end"
                  autoFocus={m.id === newModelId}
                  value={m.manufacturer}
                  placeholder="Manufacturer"
                  onCommit={(v) => update((s) => renameGearModel(s, m.id, v, m.model))}
                />
              </td>
              <td>
                <DraftInput
                  className={dup || !m.model.trim() ? 'end invalid' : 'end'}
                  value={m.model}
                  placeholder="Model"
                  onCommit={(v) => update((s) => renameGearModel(s, m.id, m.manufacturer, v))}
                />
                {dup && <span className="warn small"> Listed twice</span>}
              </td>
              <td>
                <select value={m.categoryId ?? ''} onChange={(e) => patchModel(m.id, { categoryId: e.target.value || null })}>
                  <option value="">Uncategorized</option>
                  {show.gearCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name || 'Unnamed category'}
                    </option>
                  ))}
                </select>
              </td>
              <td className="num">
                <input
                  className="narrow"
                  type="number"
                  min="0"
                  step="1"
                  value={m.ru ?? ''}
                  aria-label="Rack units"
                  onChange={(e) => patchModel(m.id, { ru: parseRu(e.target.value) })}
                />
              </td>
              <td className="center">
                <input
                  type="checkbox"
                  checked={m.halfWidth}
                  aria-label="Half width"
                  onChange={(e) => patchModel(m.id, { halfWidth: e.target.checked })}
                />
              </td>
              <td>
                <input
                  className="slots"
                  value={m.slots}
                  aria-label="Card slots"
                  onChange={(e) => patchModel(m.id, { slots: e.target.value })}
                />
              </td>
              <td>
                <input
                  className="card-for"
                  value={m.card}
                  aria-label="Card for which slots"
                  title={m.card.trim() ? (m.cardNumbering === 'continue' ? 'Ports count on through the slots' : 'Ports named by slot') : undefined}
                  onChange={(e) => patchModel(m.id, { card: e.target.value })}
                />
              </td>
              <td className="center">
                <input
                  type="checkbox"
                  checked={!!m.switchLayout}
                  aria-label="Network switch"
                  onChange={(e) =>
                    patchModel(m.id, { switchLayout: e.target.checked ? defaultLayout(expandPorts(m.ports)) : null })
                  }
                />
              </td>
              <td>
                <input
                  className="ports"
                  value={m.ports}
                  title={count ? plural(count, 'port') : undefined}
                  onChange={(e) => patchModel(m.id, { ports: e.target.value })}
                />
              </td>
              <td>
                <input className="notes" value={m.notes} onChange={(e) => patchModel(m.id, { notes: e.target.value })} />
              </td>
              <td className="num muted">{used || ''}</td>
              <td className="num nowrap">
                <button
                  className="small add-unit"
                  disabled={!m.model.trim()}
                  title="Add gear of this model to the show"
                  onClick={() => setAdding(m)}
                >
                  Add
                </button>
                <button
                  className="icon"
                  title="Delete model"
                  aria-label={`Delete ${m.model || 'model'}`}
                  onClick={() => removeModel(m)}
                >
                  ×
                </button>
              </td>
            </tr>
          )
        })}
      </EditableTable>
      {adding && (
        <AddFromModelDialog
          show={show}
          model={adding}
          onCancel={() => setAdding(null)}
          onAdd={(opts) => {
            const result = addUnitsOfModel(show, adding, opts)
            update(() => result.show)
            setAdding(null)
            onAdded(result.gearId)
          }}
        />
      )}
    </>
  )
}
